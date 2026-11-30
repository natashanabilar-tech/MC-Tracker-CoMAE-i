# MC Tracker: standalone website

MC Tracker for Bahagian Inovasi Pendidikan, CoMAE-i, UniSZA, as a normal website with real logins and a real database. It no longer needs claude.ai.

- **Website**: plain HTML, CSS and JavaScript in the `website` folder. No build step. It runs on Netlify, GitHub Pages, or any web server, including UniSZA's.
- **Database, logins and file storage**: [Supabase](https://supabase.com). The free plan is enough to start.

Everything from the claude.ai tracker is included: the MC workflow from DCI upload to Offered, roles, self-registration with approval, pre-approved developers with the starting password 123456, co-developers, withdraw and delete, the 🔔 task bell, BR02 import, the BR04 audit (on hold for now), the approval letter PDF, and Excel and PDF export.

```
mc-tracker/
├── website/                          ← this is the folder you put online
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   └── config.js                     ← the only file you edit (2 lines)
├── supabase/
│   ├── 01_setup.sql                  ← creates the database (run once)
│   └── 02_import_existing_data.sql   ← PRIVATE: your 59 developers + 2 MCs (optional)
└── README.md
```

---

## Setup in 5 steps (about 20 minutes)

### Step 1. Create the Supabase project

1. Go to <https://supabase.com> and sign up (signing in with GitHub or Google works).
2. Click **New project**. Name it `mc-tracker`, set a database password and save it somewhere safe, then choose the region **Southeast Asia (Singapore)**.
3. Wait about 2 minutes for the project to be ready.

### Step 2. Create the database

1. In the left menu, open **SQL Editor** and click **New query**.
2. Open `supabase/01_setup.sql` on your computer (Notepad is fine), copy **all** of it, paste it in, and click **Run**. You should see "Success. No rows returned".
3. *(Optional, to bring over your current people and MCs)* Click **New query** again, paste all of `supabase/02_import_existing_data.sql`, and click **Run**. This adds the 59 pre-approved developers from SENARAI_STATUS_PEMBANGUNAN_MOOC_MC_2026 and your 2 MC records.

### Step 3. Turn off email confirmation

The tracker uses CoMAEi approval instead of confirmation emails.

1. In the left menu, go to **Authentication** and then **Sign In / Providers** (on some screens it is under **Providers > Email**).
2. Turn **Confirm email** **OFF** and click **Save**.
3. Leave **Allow new users to sign up** ON, because registration and the first sign-in with 123456 both need it.

### Step 4. Connect the website to Supabase

1. In Supabase, click **Connect** at the top, or go to **Project Settings > API**.
2. Copy the **Project URL** (it looks like `https://abcdefghij.supabase.co`).
3. Copy the **anon public** key, or the **publishable** key (`sb_publishable_...`).
4. Open `website/config.js` in Notepad and paste both values between the quotes:

   ```js
   window.MC_CONFIG = {
     SUPABASE_URL: "https://abcdefghij.supabase.co",
     SUPABASE_ANON_KEY: "eyJhbGciOi...your key..."
   };
   ```

   This key is designed to be public, so it is fine in the website. **Never** paste the `service_role` or `secret` key here.

### Step 5. Put it online (Netlify drag and drop)

1. Go to <https://app.netlify.com/drop>.
2. Drag the **`website` folder** (not the whole `mc-tracker` folder) onto the page.
3. Netlify gives you a link such as `https://something.netlify.app`. Open it.
4. **Sign up first, before anyone else.** The first account created becomes the CoMAEi admin. Use `nurshazwaniza@unisza.edu.my` so your imported developer record and MCs link to you.

To update the site later, open your site in Netlify, go to **Deploys**, and drag the `website` folder onto it again.

---

## How people sign in

| Who | First time | After that |
|---|---|---|
| **Pre-approved developer** (imported, added by CoMAEi, or added from a pasted list) | Email + **123456**, then they must choose their own password | Email + their own password |
| **Self-registered** developer, champion or TDA | Clicks **Register (pendaftaran awal)**, then waits | Signs in once CoMAEi approves them on the Users page |
| **Forgot password** | CoMAEi opens **Users** and clicks **Reset password**. That person signs in with 123456 and chooses a new password. | |

Sign-in is by **email**, not by short usernames. Eleven accounts in the claude.ai tracker had no email, so they were not imported. Add them on the **Users** page with their UniSZA email: Mohamad Izzuddin bin Ropien, Natasha Nabila binti Rahim, Noor Izdihar binti Ibrahim, Muhamad Ammar Haziq bin Mohd Azman, Prof. Madya Dr. Azrul Amri bin Jamal, Dr. Mohd Salami bin Ibrahim, Siti Nurul Jannah Mohd Razali, Rohaida binti Ruslan (all admins), and the test developer accounts DR NUR SHARAFATUL AFENDI, mohd Irfan and DR NUR.

To add many developers at once, go to **Users > Add a list of pre-approved developers**, then copy the email, name and faculty columns from Excel and paste them in.

---

## Putting it inside your new software website

Pick one way.

**A. Link or button (simplest).** Add a link to your Netlify address (or your own domain, see below).

```html
<a href="https://your-mc-tracker.netlify.app" target="_blank">Open MC Tracker</a>
```

**B. Embed it in a page (iframe).**

```html
<iframe src="https://your-mc-tracker.netlify.app"
        style="width:100%;height:90vh;border:0;border-radius:12px"
        title="MC Tracker"></iframe>
```

This works in Chrome, Edge and Firefox. Safari sometimes blocks sign-in inside an iframe from another domain. If that happens, use option A or C.

**C. Host the files on the software website itself (best).** Copy the 4 files in `website/` into a folder on that site, for example `/mc-tracker/`, and open `https://your-site/mc-tracker/`. Any web server works (Apache, Nginx, IIS, a PHP host or UniSZA's server), because these are ordinary static files with no PHP or Node needed. The data stays in Supabase either way.

**Own address.** In Netlify, go to **Domain management > Add a domain** to use something like `mctracker.unisza.edu.my`. The UniSZA IT team adds one DNS record that Netlify shows you.

---

## Putting the code on GitHub

1. Create a **private** repository on GitHub, for example `mc-tracker`.
2. Upload the `website` folder, the `supabase/01_setup.sql` file and this README (**Add file > Upload files**).
3. **Do not upload `02_import_existing_data.sql`**, because it contains staff names and emails. The included `.gitignore` leaves it out if you use Git.
4. *(Optional)* In Netlify, go to **Add new site > Import from Git** and choose the repository, with publish directory `website`. Each change on GitHub then updates the site automatically.

---

## Good to know

- **Security.** Access rules live in the database, not just the screen. A developer can only read their own MCs, a TDA their faculty's MCs, a champion the MCs they audit, and CoMAEi everything. Only CoMAEi can move an MC through the stages (accept, start development, submit to JK, offered). Others can only resubmit a returned DCI, withdraw, or finish an audit. Uploaded files are private and open through short-lived links.
- **The starting password 123456 is known to everyone.** Someone who knows a pre-approved person's email could sign in as them before that person does. Ask pre-approved developers to sign in and change their password soon.
- **Champion names** are hidden on screen for roles that shouldn't see them, but they are stored in the MC record that the champion and faculty can read. This is the same as before.
- **Emails are recorded, not sent**, as in the claude.ai version (see **Emails & reminders**).
- **Files.** Up to 50 MB each. The free Supabase plan has 1 GB of file storage and 500 MB of database, which is plenty for many years of MC records.
- **Free plan pause.** Supabase pauses free projects after 7 days with no use. Opening the site wakes it, but the first load can take a minute. The Pro plan (about USD 25 a month) never pauses and adds daily backups.
- **Backups.** Admins can download every MC with **Dashboard > ⬇ Excel**. In Supabase, go to **Database > Backups** (Pro), or use **Table Editor > Export to CSV**.
- **Live updates.** Changes by other people usually appear within seconds. If live updates are blocked on a network, the page still refreshes when you switch tabs or every minute.
- **Re-running the setup.** You can run `01_setup.sql` again safely after an update. It doesn't delete data.
