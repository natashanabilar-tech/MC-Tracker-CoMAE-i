-- =====================================================================
-- MC Tracker · CoMAE-i, UniSZA
-- Database setup for Supabase.
--
-- HOW TO USE: open your Supabase project, go to "SQL Editor",
-- click "New query", paste ALL of this file, then click "Run".
-- It is safe to run again later (it updates what is already there).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Tables ----------------------------------------------------

-- One row per person who has signed in at least once.
create table if not exists public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  email           text not null unique,
  name            text not null default '',
  roles           text[] not null default '{}',
  faculty         text not null default '',
  active          boolean not null default false,
  pending         boolean not null default true,
  rejected        boolean not null default false,
  must_change     boolean not null default false,
  self_registered boolean not null default false,
  pre_approved    boolean not null default false,
  created_at      timestamptz not null default now(),
  reviewed_by     text,
  reviewed_at     timestamptz
);

-- Pre-approved people (added by CoMAEi, or imported from a list).
-- They sign in the first time with the starting password 123456,
-- and are then asked to choose their own password.
create table if not exists public.invites (
  email      text primary key,
  name       text not null default '',
  roles      text[] not null default '{developer}',
  faculty    text not null default '',
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  created_by text
);

-- One row per MC. The whole MC record is kept in "data" (JSON).
create table if not exists public.mcs (
  id         text primary key,
  data       jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- App settings: 'settings' (audit on/off) and 'checklist' (BR04 items).
create table if not exists public.config (
  key        text primary key,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------- Helper functions -----------------------------------------

create or replace function public.norm_name(x text) returns text
language sql immutable as $$
  select trim(regexp_replace(lower(coalesce(x,'')), '[^a-z0-9]+', ' ', 'g'))
$$;

create or replace function public.my_email() returns text
language sql stable security definer set search_path = public as $$
  select email from public.profiles where id = auth.uid()
$$;

create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles
                where id = auth.uid() and active and not pending)
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles
                where id = auth.uid() and active and not pending and 'admin' = any(roles))
$$;

-- Who can see an MC (any of the person's roles counts):
--  admin: everything · developer: own MCs (lead, co-developer or uploader)
--  TDA / coordinator: own faculty · champion: MCs they are assigned to audit
create or replace function public.can_view_mc(d jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active and not p.pending and (
      'admin' = any(p.roles)
      or d->>'uploadedUser' = p.email
      or ('developer' = any(p.roles) and (
            d->>'developerUser' = p.email
         or coalesce(d->'coDevelopers','[]'::jsonb) @> jsonb_build_array(jsonb_build_object('user', p.email))
         or (coalesce(d->>'developerUser','') = '' and norm_name(d->>'developer') = norm_name(p.name))
         or exists (select 1 from jsonb_array_elements(coalesce(d->'coDevelopers','[]'::jsonb)) c
                    where coalesce(c->>'user','') = '' and norm_name(c->>'name') = norm_name(p.name))
      ))
      or (('tda' = any(p.roles) or 'coordinator' = any(p.roles))
          and p.faculty <> '' and d->>'faculty' = p.faculty)
      or ('champion' = any(p.roles)
          and jsonb_path_exists(d, '$.audit[*].champions[*] ? (@.user == $e)', jsonb_build_object('e', p.email)))
    )
  )
$$;

-- ---------- New sign-ups ----------------------------------------------
-- Runs whenever a new login account is created.
--  * The very first account becomes the CoMAEi admin.
--  * A pre-approved (invited) email is activated straight away and must
--    change the starting password.
--  * Anyone else waits for CoMAEi approval, and can only ask for the
--    Developer, Champion or TDA role.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inv  public.invites%rowtype;
  n    int;
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  em   text := lower(new.email);
  req  text[];
begin
  select count(*) into n from public.profiles;
  select * into inv from public.invites where email = em;

  if n = 0 then
    insert into public.profiles(id,email,name,roles,faculty,active,pending)
    values (new.id, em, coalesce(nullif(meta->>'name',''), nullif(inv.name,''), em),
            array(select r from (select distinct r from unnest('{admin}'::text[] || coalesce(inv.roles,'{}')) r) x order by r <> 'admin', r),
            coalesce(nullif(meta->>'faculty',''), inv.faculty, ''), true, false);
    delete from public.invites where email = em;
  elsif found then
    insert into public.profiles(id,email,name,roles,faculty,active,pending,must_change,pre_approved)
    values (new.id, em, coalesce(nullif(inv.name,''), em), inv.roles, inv.faculty,
            inv.active, false, true, true);
    delete from public.invites where email = em;
  else
    select coalesce(array_agg(r), '{}') into req
      from jsonb_array_elements_text(coalesce(meta->'roles','[]'::jsonb)) r
     where r in ('developer','champion','tda');
    insert into public.profiles(id,email,name,roles,faculty,active,pending,self_registered)
    values (new.id, em, coalesce(nullif(meta->>'name',''), em),
            case when cardinality(req) = 0 then '{developer}' else req end,
            coalesce(meta->>'faculty',''), false, true, true);
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Functions the website calls ---------------------------------

-- Has anyone set up the system yet? (shows the first-time admin screen)
create or replace function public.app_has_users() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles)
$$;

-- Is this email pre-approved and not signed in yet?
create or replace function public.invite_check(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.invites where email = lower(trim(p_email)) and active)
     and not exists(select 1 from public.profiles where email = lower(trim(p_email)))
$$;

-- The signed-in person has chosen their own password.
create or replace function public.password_changed() returns void
language sql security definer set search_path = public as $$
  update public.profiles set must_change = false where id = auth.uid()
$$;

-- CoMAEi resets someone's password back to the starting password 123456.
create or replace function public.admin_reset_password(p_email text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then
    raise exception 'Only CoMAEi / Admin can reset passwords' using errcode = '42501';
  end if;
  update auth.users set encrypted_password = extensions.crypt('123456', extensions.gen_salt('bf')),
                        updated_at = now()
   where lower(email) = lower(p_email);
  update public.profiles set must_change = true where email = lower(p_email);
end $$;

revoke execute on function public.admin_reset_password(text) from anon;

-- ---------- Workflow guard on MCs ---------------------------------------
-- Non-admins can only move an MC between the stages they are allowed to.
create or replace function public.mcs_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare os text; ns text;
begin
  new.updated_at := now();
  if auth.uid() is null or public.is_admin() then return new; end if;
  ns := new.data->>'status';
  if tg_op = 'INSERT' then
    if ns is distinct from 'submitted_comaei' or new.data->>'uploadedUser' is distinct from public.my_email() then
      raise exception 'A new MC must be submitted to CoMAEi by the person uploading it' using errcode = '42501';
    end if;
    return new;
  end if;
  new.id := old.id;
  os := old.data->>'status';
  if os is distinct from ns and not (
       (os = 'returned_to_faculty' and ns = 'submitted_comaei')
    or (ns = 'withdrawn' and os not in ('offered','withdrawn'))
    or (os = 'in_audit' and ns = 'pending_jk_approval')
  ) then
    raise exception 'Only CoMAEi can move this MC from % to %', os, ns using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists mcs_guard on public.mcs;
create trigger mcs_guard before insert or update on public.mcs
  for each row execute function public.mcs_guard();

-- ---------- Row level security (who can read and change what) ----------

alter table public.profiles enable row level security;
alter table public.invites  enable row level security;
alter table public.mcs      enable row level security;
alter table public.config   enable row level security;

drop policy if exists profiles_read   on public.profiles;
drop policy if exists profiles_admin  on public.profiles;
create policy profiles_read  on public.profiles for select using (id = auth.uid() or public.is_active());
create policy profiles_admin on public.profiles for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists invites_read  on public.invites;
drop policy if exists invites_admin on public.invites;
create policy invites_read  on public.invites for select using (public.is_active());
create policy invites_admin on public.invites for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists mcs_read   on public.mcs;
drop policy if exists mcs_insert on public.mcs;
drop policy if exists mcs_update on public.mcs;
drop policy if exists mcs_delete on public.mcs;
create policy mcs_read   on public.mcs for select using (public.can_view_mc(data));
create policy mcs_insert on public.mcs for insert with check (public.is_active() and public.can_view_mc(data));
create policy mcs_update on public.mcs for update using (public.can_view_mc(data)) with check (public.is_active());
create policy mcs_delete on public.mcs for delete using (
  public.is_admin() or (
    public.is_active()
    and (data->>'uploadedUser' = public.my_email() or data->>'developerUser' = public.my_email())
    and data->>'status' in ('submitted_comaei','returned_to_faculty')));

drop policy if exists config_read  on public.config;
drop policy if exists config_admin on public.config;
create policy config_read  on public.config for select using (public.is_active());
create policy config_admin on public.config for all using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.profiles, public.invites, public.mcs, public.config to authenticated;

-- ---------- File storage (DCI files, approval letters, materials) -------

insert into storage.buckets (id, name, public)
values ('mc-files', 'mc-files', false)
on conflict (id) do nothing;

drop policy if exists mcfiles_read   on storage.objects;
drop policy if exists mcfiles_upload on storage.objects;
drop policy if exists mcfiles_delete on storage.objects;
create policy mcfiles_read   on storage.objects for select to authenticated
  using (bucket_id = 'mc-files' and public.is_active());
create policy mcfiles_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'mc-files' and public.is_active());
create policy mcfiles_delete on storage.objects for delete to authenticated
  using (bucket_id = 'mc-files' and (public.is_admin() or owner = auth.uid()));

-- ---------- Live updates ------------------------------------------------
do $$ begin
  begin alter publication supabase_realtime add table public.mcs;      exception when others then null; end;
  begin alter publication supabase_realtime add table public.profiles; exception when others then null; end;
  begin alter publication supabase_realtime add table public.invites;  exception when others then null; end;
  begin alter publication supabase_realtime add table public.config;   exception when others then null; end;
end $$;

-- ---------- Starting settings ------------------------------------------
-- The champion audit starts ON HOLD, as in the current tracker.
insert into public.config(key, data) values ('settings', '{"auditEnabled": false}')
on conflict (key) do nothing;

-- The review checklist (38 BR04 Quality Stage 1 Appraisal items).
insert into public.config(key, data) values ('checklist', '{"items": [{"active": true, "id": "br1_1", "order": 0, "section": "Course Design & Mapping", "text": "Course Thumbnail Appropriate"}, {"active": true, "id": "br1_2", "order": 1, "section": "Course Design & Mapping", "text": "Blurb Clear & Engaging"}, {"active": true, "id": "br1_3", "order": 2, "section": "Course Design & Mapping", "text": "Preview Video Content Appropriate"}, {"active": true, "id": "br1_4", "order": 3, "section": "Course Design & Mapping", "text": "Preview Video Duration Suitable"}, {"active": true, "id": "br1_5", "order": 4, "section": "Course Design & Mapping", "text": "Synopsis Displayed"}, {"active": true, "id": "br1_6", "order": 5, "section": "Course Design & Mapping", "text": "Learning Outcomes Displayed"}, {"active": true, "id": "br1_7", "order": 6, "section": "Course Design & Mapping", "text": "Offering Date Displayed"}, {"active": true, "id": "br1_8", "order": 7, "section": "Course Design & Mapping", "text": "Offering Duration Displayed"}, {"active": true, "id": "br1_9", "order": 8, "section": "Course Design & Mapping", "text": "Developer Profile Displayed"}, {"active": true, "id": "br2_1", "order": 9, "section": "Landing Page", "text": "Instructor Introduction Provided"}, {"active": true, "id": "br2_2", "order": 10, "section": "Landing Page", "text": "Instructor Contact Provided"}, {"active": true, "id": "br2_3", "order": 11, "section": "Landing Page", "text": "Homepage Synopsis Displayed"}, {"active": true, "id": "br2_4", "order": 12, "section": "Landing Page", "text": "Homepage Learning Outcomes Displayed"}, {"active": true, "id": "br2_5", "order": 13, "section": "Landing Page", "text": "Micro-Credential Stack Model Explained"}, {"active": true, "id": "br2_6", "order": 14, "section": "Landing Page", "text": "Learning Navigation Clear"}, {"active": true, "id": "br2_7", "order": 15, "section": "Landing Page", "text": "Introduction Activity Provided"}, {"active": true, "id": "br2_8", "order": 16, "section": "Landing Page", "text": "Course Overview Provided"}, {"active": true, "id": "br3_1", "order": 17, "section": "Homepage", "text": "Video Duration ≤15 Minutes"}, {"active": true, "id": "br3_2", "order": 18, "section": "Homepage", "text": "Slide Font Readable"}, {"active": true, "id": "br3_3", "order": 19, "section": "Homepage", "text": "Colour Contrast Appropriate"}, {"active": true, "id": "br3_4", "order": 20, "section": "Homepage", "text": "Media Size & Resolution Appropriate"}, {"active": true, "id": "br3_5", "order": 21, "section": "Homepage", "text": "External Links Functional"}, {"active": true, "id": "br3_6", "order": 22, "section": "Homepage", "text": "Activity Instructions Clear"}, {"active": true, "id": "br3_7", "order": 23, "section": "Homepage", "text": "Activities Interactive & Engaging"}, {"active": true, "id": "br3_8", "order": 24, "section": "Homepage", "text": "Assessment Instructions Clear"}, {"active": true, "id": "br3_9", "order": 25, "section": "Homepage", "text": "Assessment Time Allocation Suitable"}, {"active": true, "id": "br3_10", "order": 26, "section": "Homepage", "text": "Minimum Two Supporting References"}, {"active": true, "id": "br3_11", "order": 27, "section": "Homepage", "text": "References Formatted Correctly"}, {"active": true, "id": "br3_12", "order": 28, "section": "Homepage", "text": "PdP-Activity-Assessment Aligned"}, {"active": true, "id": "br4_1", "order": 29, "section": "Course Content Quality", "text": "Activity Completion has been setup"}, {"active": true, "id": "br4_2", "order": 30, "section": "Course Content Quality", "text": "Digital Badge has been setup"}, {"active": true, "id": "br4_3", "order": 31, "section": "Course Content Quality", "text": "Micro Certificate has been setup"}, {"active": true, "id": "br4_4", "order": 32, "section": "Course Content Quality", "text": "Macro Certificate has been setup"}, {"active": true, "id": "br5_1", "order": 33, "section": "Completion & Certification", "text": "Copyright Compliance Checked"}, {"active": true, "id": "br5_2", "order": 34, "section": "Completion & Certification", "text": "Plagiarism Checked"}, {"active": true, "id": "br5_3", "order": 35, "section": "Completion & Certification", "text": "Student Feedback Enabled"}, {"active": true, "id": "br5_4", "order": 36, "section": "Completion & Certification", "text": "Next Module Navigation Provided"}, {"active": true, "id": "br5_5", "order": 37, "section": "Completion & Certification", "text": "Comments on Final Compliance"}], "mode": "simple", "version": 7}'::jsonb)
on conflict (key) do nothing;
