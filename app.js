/* =====================================================================
   MC Tracker · Bahagian Inovasi Pendidikan, CoMAE-i, UniSZA
   Standalone website version (Supabase backend).
   You normally don't need to edit this file. Settings live in config.js.
   ===================================================================== */
(function () {
  const ROLES = {
    admin: "CoMAEi / Admin",
    tda: "Faculty TDA",
    coordinator: "Faculty Innovation Coordinator",
    developer: "Developer",
    champion: "Champion",
  };
  const STAGES = [
    { k: "submitted_comaei", l: "Submitted to CoMAEi" },
    { k: "received", l: "Received" },
    { k: "in_development", l: "In development" },
    { k: "in_audit", l: "In audit" },
    { k: "pending_jk_approval", l: "Pending JK approval" },
    { k: "offered", l: "Offered" },
  ];
  const STATUS_LABEL = {
    returned_to_faculty: "Returned to faculty",
    withdrawn: "Withdrawn",
  };
  STAGES.forEach((s) => (STATUS_LABEL[s.k] = s.l));
  const STAGE_INDEX = { returned_to_faculty: 0 };
  STAGES.forEach((s, i) => (STAGE_INDEX[s.k] = i));
  const MC_TYPES = {
    academic: "Academic",
    standalone: "Standalone",
    industry: "Industry",
  };
  const VERDICT = {
    approve: "Approve",
    minor_correction: "Minor correction",
    major_correction: "Major correction",
  };
  const ANS = {
    met: "Met",
    not_met: "Not met",
    not_applicable: "Not applicable",
  };
  const DAY = 864e5;

  let settings = { auditEnabled: false },
    noStore = false,
    sb = null,
    authChecked = false,
    hasUsers = true,
    savedIds = new Set(),
    mcs = {},
    checklist = { items: [], version: 0 },
    loaded = false,
    loadErr = "",
    readOnly = false;
  let filter = { status: "", faculty: "", q: "" },
    confirmDelete = null,
    ui = {};
  const ls = {
    get(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? d : v;
      } catch (e) {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, v);
      } catch (e) {}
    },
  };
  let session = ls.get("mct_user", ""),
    role = ls.get("mct_role_" + session, "admin"),
    users = {},
    me = null;
  const FACULTIES = [
    "Pusat Pengajian Siswazah",
    "Fakulti Pengajian Kontemporari Islam",
    "Fakulti Bahasa dan Komunikasi",
    "Fakulti Rekabentuk Inovatif dan Teknologi",
    "Fakulti Perniagaan dan Pengurusan",
    "Fakulti Undang-Undang dan Hubungan Antarabangsa",
    "Fakulti Sains Sosial Gunaan",
    "Fakulti Biosumber dan Industri Makanan",
    "Fakulti Informatik dan Komputeran",
    "Fakulti Perubatan",
    "Fakulti Sains Kesihatan",
    "Fakulti Farmasi",
    "Fakulti Pengajian Umum dan Pendidikan Lanjutan",
    "Fakulti Perubatan Veterinar",
    "Pusat Asasi Sains dan Perubatan UniSZA",
  ];

  const $ = (s) => document.querySelector(s);
  const esc = (v) =>
    String(v == null ? "" : v).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const now = () => new Date().toISOString();
  const fmt = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    return isNaN(d)
      ? esc(iso)
      : d.toLocaleString("en-MY", {
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
  };
  const fmtD = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    return isNaN(d)
      ? esc(iso)
      : d.toLocaleDateString("en-MY", {
          day: "numeric",
          month: "short",
          year: "numeric",
        });
  };
  const rid = () =>
    Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  const actor = () => (me ? me.name : "Unknown") + " (" + ROLES[role] + ")";
  const normName = (x) =>
    String(x || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const userList = () =>
    Object.values(users)
      .filter((u) => u.active !== false)
      .sort((a, b) => a.name.localeCompare(b.name));
  const usersWith = (r) =>
    userList().filter((u) => (u.roles || []).includes(r));
  const findUserByName = (n, r) => {
    const k = normName(n);
    return usersWith(r).find((u) => normName(u.name) === k) || null;
  };
  function parseCoDevs(txt) {
    return String(txt || "")
      .split(/\n|;/)
      .map((x) => x.trim())
      .filter(Boolean)
      .map((n) => {
        const du = findUserByName(n, "developer");
        return du
          ? { name: du.name, user: du.username }
          : { name: n, user: null };
      });
  }
  const coDevText = (mc) =>
    (mc.coDevelopers || []).map((c) => c.name).join(", ");
  function canView(mc) {
    if (!me) return false;
    if (role === "admin") return true;
    const u = me.username;
    if (role === "developer")
      return (
        mc.developerUser === u ||
        mc.uploadedUser === u ||
        (mc.coDevelopers || []).some(
          (c) =>
            c.user === u || (!c.user && normName(c.name) === normName(me.name)),
        ) ||
        (!mc.developerUser && normName(mc.developer) === normName(me.name))
      );
    if (role === "tda" || role === "coordinator")
      return (
        (!!me.faculty && mc.faculty === me.faculty) || mc.uploadedUser === u
      );
    if (role === "champion")
      return (mc.audit || []).some((r) =>
        (r.champions || []).some((c) => c.user === u),
      );
    return false;
  }
  const visibleMCs = () => Object.values(mcs).filter(canView);

  function facultySelect(id, cur, allowBlank) {
    const opts = FACULTIES.slice();
    if (cur && !opts.includes(cur)) opts.unshift(cur);
    return `<select id="${id}">${allowBlank ? `<option value="">— None —</option>` : `<option value="" disabled ${cur ? "" : "selected"}>Choose faculty</option>`}${opts.map((f) => `<option ${f === cur ? "selected" : ""}>${esc(f)}</option>`).join("")}</select>`;
  }
  const safeUrl = (u) =>
    typeof u === "string" && u.startsWith("https://") ? u : null;
  function toast(m, cls) {
    const t = $("#toast");
    t.textContent = m;
    t.className = "toast " + (cls || "");
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (t.hidden = true), 2600);
  }

  function pct(mc) {
    const c = mc.components || [];
    const t = c.reduce((a, x) => a + (+x.target || 0), 0);
    if (!t) return 0;
    const s = c.reduce(
      (a, x) => a + Math.min(+x.current || 0, +x.target || 0),
      0,
    );
    return Math.min(100, Math.floor((s / t) * 100));
  }
  function lastActivity(mc) {
    return mc.lastProgressAt || mc.devStartedAt || mc.uploadedAt;
  }
  function reminderDue(mc) {
    if (mc.status !== "in_development") return false;
    const base = new Date(lastActivity(mc)).getTime();
    const lr = mc.lastReminderAt ? new Date(mc.lastReminderAt).getTime() : 0;
    const t = Date.now();
    return t - base >= 7 * DAY && t - Math.max(lr, base) >= 7 * DAY;
  }
  const pcls = (p) =>
    p >= 100 ? "p-done" : p >= 75 ? "p-high" : p >= 25 ? "p-mid" : "p-low";
  function ring(p, size) {
    const r = size / 2 - 7,
      c = 2 * Math.PI * r,
      col =
        p >= 100
          ? "var(--good)"
          : p >= 75
            ? "var(--accent)"
            : p >= 25
              ? "var(--warn)"
              : "var(--bad)";
    return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${p}% complete"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--line)" stroke-width="8"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${col}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${(c * p) / 100} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/><text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" font-size="${size / 4.6}">${p}%</text></svg>`;
  }
  function confetti() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cv = $("#confetti");
    cv.hidden = false;
    const W = (cv.width = innerWidth),
      H = (cv.height = innerHeight),
      x = cv.getContext("2d");
    const cs = getComputedStyle(document.documentElement);
    const cols = [
      "--violet",
      "--sky",
      "--warn",
      "--accent",
      "--pink",
      "--good",
    ].map((v) => cs.getPropertyValue(v).trim());
    const ps = Array.from({ length: 140 }, () => ({
      x: W / 2 + (Math.random() - 0.5) * 200,
      y: H * 0.35,
      vx: (Math.random() - 0.5) * 12,
      vy: -Math.random() * 12 - 4,
      s: 4 + Math.random() * 5,
      c: cols[(Math.random() * 6) | 0],
      r: Math.random() * 6,
    }));
    let f = 0;
    (function tick() {
      x.clearRect(0, 0, W, H);
      ps.forEach((p) => {
        p.vy += 0.35;
        p.x += p.vx;
        p.y += p.vy;
        p.r += 0.2;
        x.save();
        x.translate(p.x, p.y);
        x.rotate(p.r);
        x.fillStyle = p.c;
        x.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6);
        x.restore();
      });
      if (++f < 110) requestAnimationFrame(tick);
      else {
        x.clearRect(0, 0, W, H);
        cv.hidden = true;
      }
    })();
  }
  const MAT_KIND = {
    tla: "Teaching & learning activities",
    assessment: "Assessments",
  };
  function matState(m) {
    if (m.check && m.check.status === "available") return "ok";
    if (m.check && m.check.status === "missing") return "bad";
    if (m.link && (m.link.url || m.link.path)) return "sub";
    return "none";
  }
  function matSummary(mc) {
    const ms = mc.materials || [];
    const c = { total: ms.length, ok: 0, sub: 0, bad: 0, none: 0 };
    ms.forEach((m) => c[matState(m)]++);
    return c;
  }
  function normUrl(u) {
    u = (u || "").trim();
    if (!u) return "";
    if (!/^[a-z]+:\/\//i.test(u)) u = "https://" + u;
    return /^https:\/\//i.test(u) ? u : null;
  }
  const canSeeNames = () => role === "admin" || role === "developer";
  const isAdmin = () => role === "admin";
  const auditOn = () => !!settings.auditEnabled;
  const matsReady = (mc) => {
    const sm = matSummary(mc);
    return sm.total > 0 && sm.ok === sm.total;
  };
  function verifyForm(mc, ro) {
    const sm = matSummary(mc);
    const ok = matsReady(mc);
    return `<form data-form="verifyjk" data-id="${esc(mc.id)}" class="stack"><div class="eyebrow">Verify and submit to JK MOOC/MC · audit stage is on hold</div>
  ${ok ? `<div class="notice good">All ${sm.total} course materials are checked as available.</div>` : `<div class="notice bad">${sm.total ? `Only ${sm.ok} of ${sm.total} course materials are checked as available. Check every material link under Course materials first.` : "No course materials are listed yet. Import or add the course mapping and check every material first."}</div>`}
  <label class="row" style="gap:6px"><input type="checkbox" id="vj_ok" style="width:auto" ${ok ? "" : "disabled"}> I have verified that all materials are ready and complete.</label>
  <label class="field"><span>Note for the record (optional)</span><input id="vj_note"></label>
  <div class="err" id="vj_err"></div><div><button class="primary" ${ro || !ok ? "disabled" : ""}>Submit to JK MOOC/MC for approval</button></div></form>`;
  }
  const curRound = (mc) =>
    mc.audit && mc.audit.length ? mc.audit[mc.audit.length - 1] : null;
  function champLabel(r, slot) {
    const c = (r.champions || []).find((x) => x.slot === slot);
    if (!c) return "Champion " + slot;
    return canSeeNames()
      ? "Champion " +
          slot +
          ": " +
          c.name +
          (c.faculty ? " · " + c.faculty : "")
      : "Champion " + slot;
  }

  /* writes: one at a time per MC doc */
  const chains = {};
  const NO_ACCESS =
    "Not saved: you don't have permission to make this change. Ask CoMAEi if you think you should.";
  function saveFail(e, what) {
    const msg = (e && e.message) || "";
    const denied =
      e && (e.code === "42501" || /row-level security|permission/i.test(msg));
    showErr(
      /^(Only CoMAEi|A new MC)/.test(msg)
        ? "Not saved: " + msg + "."
        : denied
          ? NO_ACCESS
          : `Couldn't save ${what}. Check your connection and try again.`,
    );
  }
  function showErr(m) {
    const t = $("#toast");
    t.textContent = m;
    t.className = "toast bad";
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (t.hidden = true), 7000);
  }
  const inflight = {};
  function saveMC(mc) {
    const prev = mcs[mc.id];
    mcs[mc.id] = mc;
    inflight[mc.id] = (inflight[mc.id] || 0) + 1;
    render();
    const p = (chains[mc.id] || Promise.resolve())
      .then(async () => {
        const data = JSON.parse(JSON.stringify(mc));
        delete data.id;
        const q = savedIds.has(mc.id)
          ? sb.from("mcs").update({ data }).eq("id", mc.id).select("id")
          : sb.from("mcs").insert({ id: mc.id, data }).select("id");
        const { data: rows, error } = await q;
        if (error) throw error;
        if (!rows || !rows.length) throw { code: "42501" };
        savedIds.add(mc.id);
      })
      .catch((e) => {
        if (prev) mcs[mc.id] = prev;
        else delete mcs[mc.id];
        saveFail(e, "the MC");
        render();
      })
      .finally(() => {
        inflight[mc.id]--;
      });
    chains[mc.id] = p;
    return p;
  }
  function logH(mc, action, from, to) {
    (mc.history = mc.history || []).push({
      at: now(),
      by: actor(),
      action,
      from: from || null,
      to: to || null,
    });
  }
  function setStatus(mc, to, action) {
    const from = mc.status;
    mc.status = to;
    logH(mc, action, from, to);
  }
  function email(mc, to, subject, body) {
    (mc.emails = mc.emails || []).push({
      at: now(),
      to,
      subject,
      body: body || "",
    });
  }

  async function uploadFile(input) {
    const f = input && input.files && input.files[0];
    if (!f) return null;
    if (f.size > 50 * 1024 * 1024) {
      toast(
        "That file is bigger than 50 MB, so only its name was saved. Share a link instead.",
      );
      return { name: f.name, path: null };
    }
    const {
      data: { session },
    } = await sb.auth.getSession();
    if (!session) {
      toast("Sila login Supabase dulu sebelum upload.");
      return { name: f.name, path: null };
    }
    const path =
      new Date().getFullYear() +
      "/" +
      rid() +
      "/" +
      (f.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-90) || "file");
    try {
      const { error } = await sb.storage
        .from("mc-files")
        .upload(path, f, { contentType: f.type || undefined, upsert: false });
      if (error) throw error;
      return { name: f.name, path };
    } catch (e) {
      console.error("Upload error:", e);
      toast("Upload gagal: " + (e.message || "unknown"));
      return { name: f.name, path: null };
    }
  }
  function fileLink(f) {
    if (!f) return "<span class='muted'>No file</span>";
    if (f.path)
      return `<a href="#" data-act="file" data-path="${esc(f.path)}">${esc(f.name)}</a>`;
    const u = safeUrl(f.url);
    return u
      ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(f.name)}</a>`
      : `${esc(f.name)} <span class="muted">(name only)</span>`;
  }

  /* ---------- routing & render ---------- */
  function route() {
    return (location.hash || "#dashboard").slice(1);
  }
  function render() {
    const r = route();
    document
      .querySelectorAll("#tabs a")
      .forEach((a) =>
        a.classList.toggle(
          "on",
          a.dataset.tab === r ||
            (r.startsWith("mc-") && a.dataset.tab === "dashboard"),
        ),
      );
    const app = $("#app");
    const keep = render.last === r ? snapshotForm() : {};
    render.last = r;
    let html = "";
    renderWho();
    {
      const np = Object.values(users).filter((u) => u.pending).length;
      const ut = document.querySelector('#tabs a[data-tab="users"]');
      if (ut) ut.textContent = np ? `Users (${np} new)` : "Users";
    }
    document.querySelectorAll("#tabs a").forEach((a) => {
      const t = a.dataset.tab;
      a.hidden =
        !me ||
        ((t === "checklist" || t === "outbox" || t === "users") &&
          role !== "admin") ||
        (t === "new" && role === "champion");
    });
    if (!authChecked) {
      app.innerHTML = `<div class="card empty">Loading MC Tracker…</div>`;
      return;
    }
    if (noStore) {
      app.innerHTML = `<section class="card login stack" style="max-width:600px"><div class="eyebrow">MC Tracker · setup needed</div><h2>Connect MC Tracker to its database</h2><p>This website isn't connected to a database yet, so nobody can sign in.</p><p class="muted" style="margin:0">Open <span class="mono">config.js</span>, paste your Supabase Project URL and anon (publishable) key, and upload the website again. The README file has the steps.</p></section>`;
      return;
    }
    if (me && !loaded && !loadErr) {
      app.innerHTML = `<div class="card empty">Loading MC records…</div>`;
      return;
    }
    if (!me) {
      app.innerHTML =
        (loadErr ? `<div class="notice bad">${esc(loadErr)}</div>` : "") +
        viewLogin();
      restoreForm(keep);
      return;
    }
    if (loadErr) html += `<div class="notice bad">${esc(loadErr)}</div>`;
    if (readOnly)
      html += `<div class="notice bad"><strong>View only.</strong> Your claude.ai account can open MC Tracker but can't save changes, so approvals, uploads and edits won't be kept. Ask the owner (CoMAEi) to invite your email as an <strong>Editor</strong> in the artifact's Share menu, then reload.</div>`;
    if (r === "new") html += viewNew();
    else if (r === "checklist" && isAdmin()) html += viewChecklist();
    else if (r === "outbox" && isAdmin()) html += viewOutbox();
    else if (r === "users" && isAdmin()) html += viewUsers();
    else if (r === "tasks") html += viewTasks();
    else if (r.startsWith("mc-") && mcs[r.slice(3)] && canView(mcs[r.slice(3)]))
      html += viewMC(mcs[r.slice(3)]);
    else if (r.startsWith("mc-") && mcs[r.slice(3)])
      html += `<div class="card empty">You don't have access to this MC with your current role. <a href="#dashboard">Back to dashboard</a></div>`;
    else if (r.startsWith("mc-"))
      html += `<div class="card empty">This MC no longer exists. <a href="#dashboard">Back to dashboard</a></div>`;
    else html += viewDashboard();
    app.innerHTML = html;
    restoreForm(keep);
    if (r === "new") toggleMeet();
    if (r === "dashboard" || r === "") countUp();
  }
  /* keep typed values across live re-renders */
  const ownerKey = (el) => {
    const f = el.closest("form,[data-id],[data-u],[data-iid]");
    return f
      ? [
          f.dataset.form || "",
          f.dataset.id || "",
          f.dataset.u || "",
          f.dataset.iid || "",
        ].join("|")
      : "";
  };
  function snapshotForm() {
    const o = {};
    document.querySelectorAll("#app [id]").forEach((el) => {
      const k = ownerKey(el);
      if (el.type === "file") {
        if (el.files && el.files[0]) o[el.id] = { f: el.files[0], k };
        return;
      }
      if (el.type === "radio" || el.type === "checkbox")
        o[el.id] = { c: el.checked, k };
      else if ("value" in el && el.tagName !== "BUTTON")
        o[el.id] = { v: el.value, k };
    });
    const a = document.activeElement;
    o.__focus = a && a.id;
    return o;
  }
  function restoreForm(o) {
    for (const id in o) {
      if (id === "__focus") continue;
      const el = document.getElementById(id);
      if (!el) continue;
      if (ownerKey(el) !== o[id].k) continue;
      if ("f" in o[id]) {
        try {
          const dt = new DataTransfer();
          dt.items.add(o[id].f);
          el.files = dt.files;
        } catch (_) {}
        continue;
      }
      if ("c" in o[id]) el.checked = o[id].c;
      else if (el.dataset.fresh !== "1") {
        if (
          el.tagName === "SELECT" &&
          ![...el.options].some((x) => x.value === o[id].v)
        )
          continue;
        el.value = o[id].v;
      }
    }
    if (o.__focus) {
      const f = document.getElementById(o.__focus);
      if (f) f.focus();
    }
  }

  /* ---------- dashboard ---------- */
  function pendingTasks() {
    if (!me) return [];
    const T = [];
    const add = (id, stage, text, href) =>
      T.push({
        id,
        stage,
        text,
        href: href || "#mc-" + id,
        title: id && mcs[id] ? mcs[id].title : "",
      });
    const vis = visibleMCs();
    const u = me.username;
    if (role === "admin") {
      Object.values(users)
        .filter((x) => x.pending)
        .forEach((x) =>
          add(
            null,
            "received",
            `Approve registration: ${x.name} (${(x.roles || []).map((k) => ROLES[k]).join(", ")})`,
            "#users",
          ),
        );
      vis.forEach((m) => {
        const r = curRound(m);
        if (m.status === "submitted_comaei")
          add(m.id, m.status, "Check the DCI MC: accept or return it");
        if (m.status === "received")
          add(m.id, m.status, "Assign the developer and set up components");
        if (m.status === "in_development") {
          const sm = matSummary(m);
          if (sm.sub)
            add(
              m.id,
              m.status,
              `Check ${sm.sub} submitted material link${sm.sub > 1 ? "s" : ""}`,
            );
          if (reminderDue(m))
            add(m.id, m.status, "No progress for 7+ days: send a reminder");
          if (auditOn() && (pct(m) >= 100 || m.completedAt))
            add(m.id, m.status, "Development complete: send to audit");
          if (!auditOn() && matsReady(m))
            add(
              m.id,
              m.status,
              "All materials available: verify and submit to JK MOOC/MC",
            );
        }
        if (m.status === "in_audit" && !auditOn())
          add(
            m.id,
            m.status,
            "Audit on hold: verify materials and submit to JK MOOC/MC",
          );
        if (m.status === "in_audit" && r && auditOn()) {
          if (r.outcome === "needs_rework")
            add(
              m.id,
              m.status,
              "Champions asked for corrections: return for rework",
            );
          const nl = (r.champions || []).filter((c) => !c.user).length;
          if (nl)
            add(
              m.id,
              m.status,
              `${nl} champion${nl > 1 ? "s" : ""} not linked to a user account`,
            );
        }
        if (m.status === "pending_jk_approval") {
          if (!m.approval)
            add(m.id, m.status, "Record the JK MOOC/MC decision");
          else if (/^Approved/.test(m.approval.decision))
            add(m.id, m.status, "Mark the MC offered");
        }
      });
    }
    if (role === "champion" && auditOn())
      vis.forEach((m) => {
        const r = curRound(m);
        if (m.status !== "in_audit" || !r) return;
        (r.champions || [])
          .filter((c) => c.user === u && !(r.submissions || {})[c.slot])
          .forEach((c) =>
            add(
              m.id,
              "in_audit",
              `Complete your BR04 review as Champion ${c.slot}`,
            ),
          );
      });
    if (role === "developer")
      vis.forEach((m) => {
        if (m.status === "returned_to_faculty")
          add(
            m.id,
            m.status,
            "Returned by CoMAEi: correct and upload the DCI MC again",
          );
        if (m.status === "in_development") {
          const r = curRound(m);
          if (r && r.outcome === "rework")
            add(
              m.id,
              m.status,
              "Corrections requested by champions: rework the MC",
            );
          const sm = matSummary(m);
          if (sm.bad)
            add(
              m.id,
              m.status,
              `${sm.bad} material${sm.bad > 1 ? "s" : ""} marked not available: submit a new link`,
            );
          if (sm.none)
            add(
              m.id,
              m.status,
              `Submit links for ${sm.none} material${sm.none > 1 ? "s" : ""}`,
            );
        }
      });
    if (role === "tda" || role === "coordinator")
      vis.forEach((m) => {
        if (m.status === "returned_to_faculty")
          add(
            m.id,
            m.status,
            "Returned by CoMAEi: correct and upload the DCI MC again",
          );
      });
    return T;
  }
  function tasksList(T, max) {
    return T.length
      ? `<div class="stack" style="gap:6px">${T.slice(0, max || T.length)
          .map(
            (t) =>
              `<a class="task st-${esc(t.stage)}" href="${esc(t.href)}"><span class="dot"></span><span style="min-width:0"><strong>${esc(t.text)}</strong>${t.title ? `<span class="tp" style="display:block">${esc(t.title)}</span>` : ""}</span><span aria-hidden="true">›</span></a>`,
          )
          .join("")}</div>`
      : `<p class="muted" style="margin:0">Nothing is waiting for you. 🎉</p>`;
  }
  function viewTasks() {
    const T = pendingTasks();
    return `<section class="card stack" style="max-width:820px"><div><div class="eyebrow">${esc(ROLES[role])}</div><h2>My pending tasks <span class="muted mono">${T.length}</span></h2><p class="muted" style="margin:0">Everything waiting for you in your current role. It updates live as work moves on.</p></div>${tasksList(T)}</section>`;
  }
  function renderWho() {
    const w = $("#who");
    if (!me) {
      w.innerHTML = "";
      return;
    }
    const rs = me.roles || [];
    const nT = pendingTasks().length;
    w.innerHTML =
      `<a class="bell ${nT ? "on" : ""}" href="#tasks" title="My pending tasks" aria-label="${nT} pending tasks">🔔${nT ? `<span class="badge">${nT}</span>` : ""}</a>` +
      `<span class="me">${esc(me.name)}</span>${rs.length > 1 ? `<label for="roleSel">as</label><select id="roleSel">${rs.map((k) => `<option value="${k}" ${k === role ? "selected" : ""}>${esc(ROLES[k] || k)}</option>`).join("")}</select>` : `<span class="pill s-in_audit">${esc(ROLES[role])}</span>`}<button class="small" data-act="logout">Sign out</button>`;
  }
  function viewLogin() {
    if (!hasUsers)
      return `<section class="card login stack"><div><div class="eyebrow">First-time setup</div><h2>Create the CoMAEi admin account</h2><p class="muted" style="margin:0">Nobody has signed up yet. The first account becomes the CoMAEi / Admin.</p></div>
    <form data-form="bootstrap" class="stack"><label class="field"><span>Full name</span><input id="bs_n" autocomplete="name"></label><label class="field"><span>Email</span><input id="bs_u" type="email" autocomplete="username" autocapitalize="none"></label><label class="field"><span>Password (at least 6 characters)</span><input id="bs_p" type="password" autocomplete="new-password"></label><div class="err" id="bs_err"></div><button class="primary">Create admin and sign in</button></form></section>`;
    const st = ui.login || {};
    if (st.register)
      return `<section class="card login stack" style="max-width:560px"><div><div class="eyebrow">Pendaftaran awal</div><h2>Register for MC Tracker</h2><p class="muted" style="margin:0">For developers, champions and faculty TDA. CoMAEi checks and approves each registration before you can sign in.</p></div>
    <form data-form="register" class="stack"><label class="field"><span>Full name (as in UniSZA records)</span><input id="rg_n" autocomplete="name"></label>
    <div class="grid2"><label class="field"><span>Email (your UniSZA email is best)</span><input id="rg_u" type="email" autocomplete="username" autocapitalize="none" placeholder="e.g. name@unisza.edu.my"></label><label class="field"><span>Faculty / PTj</span>${facultySelect("rg_f", "", true)}</label></div>
    <div class="field"><span>Role (tick all that apply)</span><div class="cbrow">${["developer", "champion", "tda"].map((k) => `<label><input type="checkbox" id="rg_${k}">${esc(ROLES[k])}</label>`).join("")}</div></div>
    <div class="grid2"><label class="field"><span>Password (at least 6 characters)</span><input id="rg_p1" type="password" autocomplete="new-password"></label><label class="field"><span>Type it again</span><input id="rg_p2" type="password" autocomplete="new-password"></label></div>
    <div class="err" id="rg_err"></div><div class="row"><button class="primary">Submit registration</button><button type="button" data-act="loginback">Back to sign in</button></div></form></section>`;
    if (st.registered)
      return `<section class="card login stack"><div class="notice good"><strong>Registration received.</strong> CoMAEi will review it. You can sign in with your email and password once it's approved.</div><button data-act="loginback">Back to sign in</button></section>`;
    if (st.setFor) {
      const u = st.user || { name: "" };
      return `<section class="card login stack"><div><div class="eyebrow">Welcome, ${esc(u.name)}</div><h2>Set your password</h2><p class="muted">You signed in with the starting password. Please choose your own password to continue.</p></div>
    <form data-form="setpw" class="stack"><label class="field"><span>New password (at least 6 characters)</span><input id="sp_1" type="password" autocomplete="new-password"></label><label class="field"><span>Type it again</span><input id="sp_2" type="password" autocomplete="new-password"></label><div class="err" id="sp_err"></div><div class="row"><button class="primary">Save and sign in</button><button type="button" data-act="loginback">Back</button></div></form></section>`;
    }
    return `<section class="card login stack"><div><div class="eyebrow">Bahagian Inovasi Pendidikan · CoMAE-i</div><h2>Sign in to MC Tracker</h2></div>
  ${st.msg ? `<div class="notice bad">${esc(st.msg)}</div>` : ""}
  <form data-form="login" class="stack"><label class="field"><span>Email</span><input id="li_u" type="email" autocomplete="username" autocapitalize="none"></label><label class="field"><span>Password</span><input id="li_p" type="password" autocomplete="current-password"></label><div class="err" id="li_err"></div><button class="primary">Sign in</button></form>
  <p class="tp muted" style="margin:0">Pre-approved developers: sign in the first time with your email and the starting password <strong>123456</strong>. Forgot your password? Ask CoMAEi to reset it.</p>
  <div class="notice info row" style="justify-content:space-between"><span>New developer, champion or TDA?</span><button class="small primary" data-act="register">Register (pendaftaran awal)</button></div></section>`;
  }
  function rolesBoxes(prefix, cur) {
    return `<div class="cbrow">${Object.entries(ROLES)
      .map(
        ([k, v]) =>
          `<label><input type="checkbox" id="${prefix}_${k}" ${cur.includes(k) ? "checked" : ""}>${esc(v)}</label>`,
      )
      .join("")}</div>`;
  }
  function viewUsers() {
    const pend = Object.values(users)
      .filter((u) => u.pending)
      .sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
    const list = Object.values(users)
      .filter((u) => !u.pending)
      .sort((a, b) => a.name.localeCompare(b.name));
    const pendHtml = pend.length
      ? `<section class="card stack next st-pending_jk_approval"><div class="eyebrow">Pendaftaran awal</div><h2>${pend.length} registration${pend.length > 1 ? "s" : ""} waiting for approval</h2>
    <div class="tablewrap"><table><thead><tr><th>Name</th><th>Email</th><th>Roles asked for</th><th>Faculty</th><th>Registered</th><th></th></tr></thead><tbody>${pend.map((u) => `<tr><td><strong>${esc(u.name)}</strong></td><td class="mono">${esc(u.username)}</td><td><div class="rolechips">${(u.roles || []).map((k) => `<span class="pill s-received">${esc(ROLES[k] || k)}</span>`).join("")}</div></td><td>${esc(u.faculty || "—")}</td><td class="muted">${fmt(u.createdAt)}</td><td><div class="row" style="gap:4px;flex-wrap:nowrap"><button class="small primary" data-act="uapprove" data-u="${esc(u.username)}">Approve</button><button class="small" data-act="useredit" data-u="${esc(u.username)}">Edit</button><button class="small danger" data-act="ureject" data-u="${esc(u.username)}">Reject</button></div></td></tr>`).join("")}</tbody></table></div>
    ${
      pend.some((u) => ui.editUser === u.username)
        ? (() => {
            const u = users[ui.editUser];
            return `<form data-form="useredit" data-u="${esc(u.username)}" class="stack"><div class="grid2"><label class="field"><span>Full name</span><input id="ue_n" value="${esc(u.name)}"></label><label class="field"><span>Faculty</span>${facultySelect("ue_f", u.faculty || "", true)}</label></div>${rolesBoxes("ue", u.roles || [])}<label class="row" style="gap:6px"><input type="checkbox" id="ue_a" style="width:auto"> Approve now (can sign in)</label><div class="row"><button class="small primary">Save</button><button type="button" class="small" data-act="usercancel">Cancel</button></div></form>`;
          })()
        : ""
    }</section>`
      : "";
    return (
      pendHtml +
      `<section class="card stack"><div><h2>Users <span class="muted mono">${list.length}</span></h2><p class="muted">Each person signs in with their email and password. Their role decides what they see. Developers see their own MCs, TDA and Innovation Coordinators see their faculty, champions see the MCs assigned to them, and CoMAEi / Admin sees everything.</p></div>
  <div class="tablewrap"><table><thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Faculty</th><th>Sign-in</th><th></th></tr></thead><tbody>${list
    .map((u) =>
      ui.editUser === u.username
        ? `<tr><td colspan="6"><form data-form="useredit" data-u="${esc(u.username)}" class="stack"><div class="grid2"><label class="field"><span>Full name</span><input id="ue_n" value="${esc(u.name)}"></label><label class="field"><span>Faculty</span>${facultySelect("ue_f", u.faculty || "", true)}</label></div>${rolesBoxes("ue", u.roles || [])}<label class="row" style="gap:6px"><input type="checkbox" id="ue_a" style="width:auto" ${u.active !== false ? "checked" : ""}> Active (can sign in)</label><div class="row"><button class="small primary">Save</button><button type="button" class="small" data-act="usercancel">Cancel</button></div></form></td></tr>`
        : `<tr style="${u.active === false ? "opacity:.55" : ""}"><td><strong>${esc(u.name)}</strong></td><td class="mono">${esc(u.username)}</td><td><div class="rolechips">${(u.roles || []).map((k) => `<span class="pill s-${k === "admin" ? "in_audit" : k === "developer" ? "in_development" : k === "champion" ? "pending_jk_approval" : "received"}">${esc(ROLES[k] || k)}</span>`).join("")}</div></td><td>${esc(u.faculty || "—")}</td><td>${u.rejected ? `<span class="chip c-bad">Rejected</span>` : u.active === false ? `<span class="chip c-none">Inactive</span>` : u.invited ? `<span class="chip c-none" title="Pre-approved. First sign-in uses 123456">Not signed in yet</span>` : u.mustChange ? `<span class="chip c-sub" title="Still on the starting password">Starting password</span>` : `<span class="chip c-ok">Password set</span>`}</td><td><div class="row" style="gap:4px;flex-wrap:nowrap"><button class="small" data-act="useredit" data-u="${esc(u.username)}">Edit</button>${!u.invited ? `<button class="small" data-act="userreset" data-u="${esc(u.username)}">Reset password</button>` : ""}</div></td></tr>`,
    )
    .join("")}</tbody></table></div></section>
  <section class="card stack" style="max-width:760px"><h3>Add a user</h3><form data-form="useradd" class="stack"><div class="grid2"><label class="field"><span>Full name</span><input id="ua_n"></label><label class="field"><span>Email</span><input id="ua_u" type="email" autocapitalize="none"></label></div><label class="field"><span>Faculty</span>${facultySelect("ua_f", "", true)}</label>${rolesBoxes("ua", [])}<p class="tp muted" style="margin:0">The new user is pre-approved. They sign in the first time with their email and the starting password <strong>123456</strong>, then choose their own password.</p><div class="err" id="ua_err"></div><div><button class="primary">Add user</button></div></form></section>
  <section class="card stack" style="max-width:760px"><h3>Add a list of pre-approved developers</h3><p class="muted" style="margin:0">Paste one person per line: <span class="mono">email, full name, faculty</span> (faculty is optional). You can copy the three columns straight from Excel. Everyone gets the Developer role and the starting password 123456.</p>
  <form data-form="bulkadd" class="stack"><textarea id="bk_t" style="min-height:120px" placeholder="name@unisza.edu.my, Dr. Ahmad bin Ali, Fakulti Perubatan"></textarea><div class="err" id="bk_err"></div><div><button class="primary">Add these people</button></div></form></section>`
    );
  }
  async function saveUser(u) {
    const prev = users[u.username];
    users[u.username] = u;
    render();
    try {
      let r;
      if (u.invited)
        r = await sb
          .from("invites")
          .upsert({
            email: u.username,
            name: u.name,
            roles: u.roles,
            faculty: u.faculty || "",
            active: u.active !== false,
            created_by: u.createdBy || null,
          })
          .select("email");
      else
        r = await sb
          .from("profiles")
          .update({
            name: u.name,
            roles: u.roles,
            faculty: u.faculty || "",
            active: u.active !== false,
            pending: !!u.pending,
            rejected: !!u.rejected,
            reviewed_by: u.reviewedBy || null,
            reviewed_at: u.reviewedAt || null,
          })
          .eq("id", u.id)
          .select("id");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      return true;
    } catch (e) {
      if (prev) users[u.username] = prev;
      else delete users[u.username];
      saveFail(e, "the user");
      render();
      return false;
    }
  }
  function signIn(u) {
    setTimeout(() => {
      const n = pendingTasks().length;
      if (n) toast(`🔔 You have ${n} pending task${n > 1 ? "s" : ""}`);
    }, 400);
    me = u;
    session = u.username;
    ls.set("mct_user", u.username);
    const pref = ls.get("mct_role_" + u.username, "");
    role = (u.roles || []).includes(pref)
      ? pref
      : (u.roles || [])[0] || "developer";
    ls.set("mct_role_" + (me ? me.username : ""), role);
    ui.login = null;
    if (!location.hash || location.hash === "#") location.hash = "dashboard";
    render();
  }
  const ICONS = ["⇪", "✓", "✎", "☑", "★", "◉"];
  function viewDashboard() {
    const all = visibleMCs();
    const counts = {};
    STAGES.forEach((s) => (counts[s.k] = 0));
    let returned = 0;
    all.forEach((m) => {
      if (m.status === "returned_to_faculty") {
        counts.submitted_comaei++;
        returned++;
      } else counts[m.status] = (counts[m.status] || 0) + 1;
    });
    let pipe =
      `<div class="pipe">` +
      STAGES.map(
        (s, i) =>
          `<button class="stage st-${s.k} ${filter.status === s.k ? "on" : ""}" data-act="fstage" data-k="${s.k}" title="Show only ${s.l}"><span class="ico" aria-hidden="true">${ICONS[i]}</span><div class="n">STAGE ${i + 1}</div><div class="c" data-count="${counts[s.k] || 0}">${counts[s.k] || 0}</div><div class="l">${s.l}${s.k === "in_audit" && !auditOn() ? ' <span class="pill s-withdrawn">On hold</span>' : ""}</div>${s.k === "submitted_comaei" && returned ? `<div class="x">${returned} returned to faculty</div>` : ""}</button>`,
      ).join("") +
      `</div>`;
    const due = all.filter(reminderDue);
    const faculties = [
      ...new Set(all.map((m) => m.faculty).filter(Boolean)),
    ].sort();
    const stageOf = (m) =>
      m.status === "returned_to_faculty" ? "submitted_comaei" : m.status;
    const nWd = all.filter((m) => m.status === "withdrawn").length;
    let rows = all
      .filter((m) => {
        if (filter.status && stageOf(m) !== filter.status) return false;
        if (filter.faculty && m.faculty !== filter.faculty) return false;
        if (filter.q) {
          const q = filter.q.toLowerCase();
          if (
            ![m.title, m.developer, m.faculty, coDevText(m)]
              .join(" ")
              .toLowerCase()
              .includes(q)
          )
            return false;
        }
        return true;
      })
      .sort((a, b) =>
        (lastActivity(b) || "").localeCompare(lastActivity(a) || ""),
      );
    ui.lastRows = rows.map((m) => m.id);
    const view = ui.view || ls.get("mct_view", "board");
    const bar = (p) =>
      `<div class="row" style="flex-wrap:nowrap"><div class="bar" style="flex:1"><i class="${pcls(p)}" style="width:${p}%"></i></div><span class="mono">${p}%</span></div>`;
    let body;
    if (!rows.length)
      body = all.length
        ? `<div class="empty">No MC matches these filters.</div>`
        : `<div class="empty">No MCs yet. Start by <a href="#new">uploading an approved DCI MC</a>.</div>`;
    else if (view === "board") {
      const cols =
        filter.status === "withdrawn"
          ? [{ k: "withdrawn", l: "Withdrawn" }]
          : filter.status
            ? STAGES.filter((s) => s.k === filter.status)
            : STAGES;
      body =
        `<div class="board">` +
        cols
          .map((s) => {
            const list = rows.filter((m) => stageOf(m) === s.k);
            return `<div class="col st-${s.k}"><h3><span>${s.l}</span><span class="mono">${list.length}</span></h3>${
              list
                .map((m) => {
                  const p = pct(m);
                  return `<button class="mcard st-${s.k}" data-act="open" data-id="${esc(m.id)}"><strong>${esc(m.title)}</strong><span class="meta">${esc(m.faculty)} · ${esc(m.developer || "—")}${(m.coDevelopers || []).length ? ` +${m.coDevelopers.length}` : ""}</span>${m.status === "returned_to_faculty" ? `<span class="pill s-returned_to_faculty">Returned to faculty</span>` : ""}${reminderDue(m) ? `<span class="flag">⏰ No update for 7+ days</span>` : ""}${
                    (m.materials || []).length
                      ? (() => {
                          const sm = matSummary(m);
                          return `<span class="meta">📎 Materials ${sm.ok}/${sm.total} available${sm.bad ? ` · <span style="color:var(--bad)">${sm.bad} missing</span>` : ""}</span>`;
                        })()
                      : ""
                  }${["in_development", "in_audit"].includes(m.status) ? bar(p) : `<span class="meta">${esc(MC_TYPES[m.mcType] || "")} · ${fmtD(lastActivity(m))}</span>`}</button>`;
                })
                .join("") ||
              `<span class="meta muted" style="font-size:.78rem;padding:4px">Nothing here</span>`
            }</div>`;
          })
          .join("") +
        `</div>`;
    } else {
      body =
        `<div class="tablewrap"><table><thead><tr><th>MC title</th><th>Faculty</th><th>Developer</th><th>Type</th><th>Status</th><th>Progress</th><th>Last update</th></tr></thead><tbody>` +
        rows
          .map(
            (m) =>
              `<tr class="click st-${esc(stageOf(m))}" data-act="open" data-id="${esc(m.id)}"><td><strong>${esc(m.title)}</strong>${reminderDue(m) ? `<div class="flag">⏰ No progress update for 7+ days</div>` : ""}</td><td>${esc(m.faculty)}</td><td>${esc(m.developer || "—")}</td><td>${esc(MC_TYPES[m.mcType] || m.mcType)}</td><td><span class="pill s-${esc(m.status)}">${esc(STATUS_LABEL[m.status] || m.status)}</span></td><td class="num">${bar(pct(m))}</td><td class="muted">${fmtD(lastActivity(m))}</td></tr>`,
          )
          .join("") +
        `</tbody></table></div>`;
    }
    /* faculty chart */
    const facStats = faculties
      .map((f) => {
        const ms = all.filter((m) => m.faculty === f);
        return {
          f,
          n: ms.length,
          by: STAGES.map((s) => ms.filter((m) => stageOf(m) === s.k).length),
        };
      })
      .sort((a, b) => b.n - a.n);
    const maxN = Math.max(1, ...facStats.map((x) => x.n));
    const chart = facStats.length
      ? `<section class="card stack"><div class="row" style="justify-content:space-between"><h2>MCs by faculty</h2><div class="legend">${STAGES.map((s) => `<span class="st-${s.k}">${s.l}</span>`).join("")}</div></div>
    <div>${facStats.map((x) => `<button class="facrow ${filter.faculty === x.f ? "on" : ""}" data-act="ffac" data-f="${esc(x.f)}" title="Show only ${esc(x.f)}"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.f)}</span><div class="stack-bar" style="width:${Math.max(8, (x.n / maxN) * 100)}%">${x.by.map((c, i) => (c ? `<i class="st-${STAGES[i].k}" style="width:${(c / x.n) * 100}%" title="${STAGES[i].l}: ${c}"></i>` : "")).join("")}</div><span class="mono">${x.n}</span></button>`).join("")}</div></section>`
      : "";
    const myT = pendingTasks();
    const taskCard = myT.length
      ? `<section class="card stack"><div class="row" style="justify-content:space-between"><h2>🔔 My pending tasks <span class="muted mono">${myT.length}</span></h2>${myT.length > 5 ? `<a href="#tasks">See all ${myT.length}</a>` : ""}</div>${tasksList(myT, 5)}</section>`
      : "";
    return `${taskCard}${pipe}
  ${isAdmin() && Object.values(users).some((u) => u.pending) ? `<div class="notice info"><strong>New registrations are waiting for approval.</strong> <a href="#users">Review them on the Users page</a></div>` : ""}
  ${due.length && isAdmin() ? `<div class="notice"><strong>⏰ ${due.length} MC${due.length > 1 ? "s" : ""} in development with no progress logged for 7+ days.</strong> A weekly reminder is due. <a href="#outbox">Review reminders</a></div>` : ""}
  <section class="card stack">
    <div class="row" style="justify-content:space-between"><h2>All MCs <span class="muted mono">${rows.length}/${all.length}</span></h2>
    <div class="row">
      <div class="seg" role="group" aria-label="View"><button class="${view === "board" ? "on" : ""}" data-act="view" data-v="board">Board</button><button class="${view === "table" ? "on" : ""}" data-act="view" data-v="table">Table</button></div>
      <input id="fq" placeholder="Search title, developer, faculty" style="width:220px" value="${esc(filter.q)}" data-fresh="1">
      <select id="ffac" style="width:auto" data-fresh="1"><option value="">All faculties</option>${faculties.map((f) => `<option ${f === filter.faculty ? "selected" : ""}>${esc(f)}</option>`).join("")}</select>
      ${filter.status || filter.faculty || filter.q ? `<button class="small" data-act="fclear">Clear filters</button>` : ""}
      ${rows.length ? `<span class="row" style="gap:4px"><button class="small" data-act="exp" data-f="xlsx" data-all="1">⬇ Excel (${rows.length})</button><button class="small" data-act="exp" data-f="pdf" data-all="1">⬇ PDF (${rows.length})</button></span>` : ""}
    </div></div>
    ${nWd ? `<div class="tp"><button class="small" data-act="fstage" data-k="withdrawn">${filter.status === "withdrawn" ? "Hide" : "Show"} ${nWd} withdrawn MC${nWd > 1 ? "s" : ""}</button></div>` : ""}
    ${body}
  </section>
  ${chart}`;
  }

  /* ---------- new MC ---------- */
  function viewNew() {
    if (role === "champion")
      return `<div class="card">Champions don't upload DCI MCs. Switch "Acting as" to a TDA, developer, faculty Innovation Coordinator or CoMAEi.</div>`;
    const facs = [
      ...new Set(
        Object.values(mcs)
          .map((m) => m.faculty)
          .filter(Boolean),
      ),
    ];
    return `<section class="card stack" style="max-width:720px">
  <div><div class="eyebrow">Step 1 · App starts here</div><h2>Upload an approved DCI MC</h2>
  <p class="muted">Faculty steps (BR01 to BR03, faculty review, endorsement) happen outside the app. Upload once the DCI MC is approved by the faculty.</p></div>
  <form data-form="create" class="stack">
    <label class="field"><span>MC title</span><input id="n_title" required></label>
    <div class="grid2">
      <label class="field"><span>Faculty</span>${facultySelect("n_fac", (me && me.faculty) || "", false)}</label>
      <label class="field"><span>Ketua developer (lead)</span><input id="n_dev" list="devlist" value="${role === "developer" && me ? esc(me.name) : ""}" required><datalist id="devlist">${usersWith(
        "developer",
      )
        .map((u) => `<option value="${esc(u.name)}">`)
        .join("")}</datalist></label>
    </div>
    <div class="grid2">
      <label class="field"><span>MC type</span><select id="n_type">${Object.entries(
        MC_TYPES,
      )
        .map(([k, v]) => `<option value="${k}">${v}</option>`)
        .join("")}</select></label>
      <label class="field"><span>DCI MC file</span><input id="n_file" type="file"></label>
    </div>
    <label class="field"><span>Other developers (one name per line, optional)</span><textarea id="n_co" placeholder="Dr. Ahmad bin Ali&#10;Pn. Siti binti Omar"></textarea></label>
    <label class="field" style="max-width:220px"><span>Total credit (kredit)</span><input id="n_cr" type="number" min="0" step="0.5" placeholder="e.g. 1"></label>
    <label class="field" id="n_meet_w"><span>Tarikh Mesyuarat Akademik peringkat fakulti (required for Academic MC)</span><input id="n_meet" type="date"></label>
    <p class="tp muted" id="n_meet_h" style="margin:-4px 0 0">For an Academic MC, this date confirms the MC was presented at the faculty academic meeting.</p>
    <p class="muted" style="margin:0">Uploaded by: <strong>${esc(actor())}</strong>. CoMAEi will be notified.</p>
    <div class="err" id="n_err"></div>
    <div><button class="primary" type="submit" ${readOnly ? "disabled" : ""}>Submit to CoMAEi</button></div>
  </form></section>`;
  }

  /* ---------- MC detail ---------- */
  function stepper(mc) {
    const ci = STAGE_INDEX[mc.status];
    return (
      `<div class="steps">` +
      STAGES.map(
        (s, i) =>
          `<div class="step st-${s.k} ${i < ci || mc.status === "offered" ? "done" : i === ci ? "cur" : ""}" ${s.k === "in_audit" && !auditOn() ? 'style="opacity:.5"' : ""}>${i + 1}. ${s.l}${s.k === "in_audit" && !auditOn() ? " (on hold)" : ""}</div>`,
      ).join("") +
      `</div>`
    );
  }
  function viewMC(mc) {
    const p = pct(mc);
    let h = `<div><a href="#dashboard">← All MCs</a></div>
  <section class="card st-${esc(mc.status)}" style="border-top:5px solid var(--sc)">
    <div class="row" style="justify-content:space-between;align-items:center">
      ${ring(p, 84)}
      <div style="min-width:0;flex:1 1 240px"><div class="eyebrow">${esc(MC_TYPES[mc.mcType] || mc.mcType)} MC · ${esc(mc.faculty)}</div><h2 style="font-size:1.4rem">${esc(mc.title)}</h2></div>
      <span class="pill s-${esc(mc.status)}">${esc(STATUS_LABEL[mc.status])}</span>
    </div>
    ${stepper(mc)}
  </section>`;
    h += nextStep(mc);
    h += `<div class="grid2">
    <section class="card stack"><h3>Details</h3>
      <div class="tl"><span class="muted">Ketua developer</span><span>${esc(mc.developer || "—")}</span></div>
      <div class="tl"><span class="muted">Other developers</span><span>${ui.coEdit === mc.id ? `<span class="stack" style="gap:6px"><textarea id="co_${esc(mc.id)}" placeholder="One name per line">${esc((mc.coDevelopers || []).map((c) => c.name).join("\n"))}</textarea><span class="row" style="gap:6px"><button class="small primary" data-act="cosave" data-id="${esc(mc.id)}">Save</button><button class="small" data-act="cocancel">Cancel</button></span></span>` : `${(mc.coDevelopers || []).length ? mc.coDevelopers.map((c) => esc(c.name) + (c.user ? ` <span class="chip c-ok" title="Registered user, can see this MC">user</span>` : "")).join("<br>") : `<span class="muted">None</span>`}${canEditCo(mc) ? `<div><button class="small" data-act="coedit" data-id="${esc(mc.id)}" style="margin-top:4px">${(mc.coDevelopers || []).length ? "Edit" : "Add names"}</button></div>` : ""}`}</span></div>
      <div class="tl"><span class="muted">Total credit</span><span>${isAdmin() && !readOnly ? `<span class="row" style="gap:6px;flex-wrap:nowrap"><input id="cr_${esc(mc.id)}" type="number" min="0" step="0.5" value="${mc.credit == null ? "" : esc(mc.credit)}" style="width:90px" aria-label="Total credit"><button class="small" data-act="savecredit" data-id="${esc(mc.id)}">Save</button></span>` : mc.credit == null ? `<span class="muted">Not set</span>` : esc(mc.credit)}</span></div>
      <div class="tl"><span class="muted">Record</span><span class="row" style="gap:6px"><button class="small" data-act="exp" data-f="xlsx" data-id="${esc(mc.id)}">⬇ Excel</button><button class="small" data-act="exp" data-f="pdf" data-id="${esc(mc.id)}">⬇ PDF</button></span></div>
      <div class="tl"><span class="muted">DCI MC file</span><span>${fileLink(mc.dci)}</span></div>
      ${mc.mcType === "academic" ? `<div class="tl"><span class="muted">Faculty academic meeting</span><span>${mc.facultyMeetingDate ? fmtD(mc.facultyMeetingDate) : `<span class="muted">Not recorded</span>`}</span></div>` : ""}
      <div class="tl"><span class="muted">Uploaded by</span><span>${esc(mc.uploadedBy || "—")} · ${esc(ROLES[mc.uploadedRole] || mc.uploadedRole || "")}<br><span class="muted">${fmt(mc.uploadedAt)}</span></span></div>
      ${mc.completedAt ? `<div class="tl"><span class="muted">Development complete</span><span>${fmt(mc.completedAt)}</span></div>` : ""}
      ${mc.offeredAt ? `<div class="tl"><span class="muted">Offered</span><span>${fmt(mc.offeredAt)} by ${esc(mc.offeredBy)}</span></div>` : ""}
      ${ownerBlock(mc)}
    </section>
    <section class="card stack"><div class="row" style="justify-content:space-between"><h3>Development progress</h3><span class="mono">${p}%</span></div>
      <div class="bar"><i class="${pcls(p)}" style="width:${p}%"></i></div>
      ${(mc.components || []).length ? `<div class="tablewrap"><table><thead><tr><th>Component</th><th>Done</th><th>Target</th></tr></thead><tbody>${mc.components.map((c) => `<tr><td>${esc(c.label)}</td><td class="num">${+c.current || 0}</td><td class="num">${+c.target || 0}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">Components are set when CoMAEi assigns the developer.</p>`}
      <p class="muted" style="margin:0">Last progress logged: ${fmt(mc.lastProgressAt)}${mc.lastMilestone ? ` · Milestone reached: ${mc.lastMilestone}%` : ""}</p>
      ${
        (mc.progressLog || []).length
          ? `<details><summary>Progress log (${mc.progressLog.length})</summary><div class="timeline">${mc.progressLog
              .slice()
              .reverse()
              .map(
                (x) =>
                  `<div class="tl"><span class="muted">${fmt(x.at)}</span><span>${esc(x.label)}: <strong>${+x.count}</strong> · ${esc(x.by)}</span></div>`,
              )
              .join("")}</div></details>`
          : ""
      }
    </section></div>`;
    if (STAGE_INDEX[mc.status] >= 2 || (mc.materials || []).length)
      h += materialsSection(mc);
    if ((mc.returns || []).length)
      h += `<section class="card stack"><h3>Returned to faculty</h3>${mc.returns
        .slice()
        .reverse()
        .map(
          (r) =>
            `<div class="notice bad"><div class="muted">${fmt(r.at)} · ${esc(r.by)}</div>${esc(r.comment)}</div>`,
        )
        .join("")}</section>`;
    if ((mc.audit || []).length) h += auditHistory(mc);
    if (mc.approval)
      h += `<section class="card stack"><h3>Mesyuarat JK MOOC/MC UniSZA</h3><div class="tl"><span class="muted">Meeting date</span><span>${fmtD(mc.approval.meetingDate)}</span></div><div class="tl"><span class="muted">Decision</span><span>${esc(mc.approval.decision)}</span></div><div class="tl"><span class="muted">Approval letter</span><span>${fileLink(mc.approval.letter)}</span></div><div class="tl"><span class="muted">Recorded</span><span>${fmt(mc.approval.at)} by ${esc(mc.approval.by)}</span></div>${/^Approved/.test(mc.approval.decision || "") ? `<div class="tl"><span class="muted">Generate</span><span><button class="small primary" data-act="letter" data-id="${esc(mc.id)}">📝 Generate approval letter (PDF)</button></span></div>` : ""}</section>`;
    h += `<section class="card stack"><h3>Activity</h3><div class="timeline">${
      (mc.history || [])
        .slice()
        .reverse()
        .map(
          (x) =>
            `<div class="tl"><span class="muted">${fmt(x.at)}</span><span>${esc(x.action)}${x.to && x.from !== x.to ? ` <span class="pill s-${esc(x.to)}">${esc(STATUS_LABEL[x.to] || x.to)}</span>` : ""}<br><span class="muted">${esc(x.by)}</span></span></div>`,
        )
        .join("") || "<span class='muted'>No activity yet.</span>"
    }</div>
  ${
    (mc.emails || []).length
      ? `<details><summary>Emails for this MC (${mc.emails.length})</summary><div class="timeline">${mc.emails
          .slice()
          .reverse()
          .map(
            (e) =>
              `<div class="tl"><span class="muted">${fmt(e.at)}</span><span><strong>${esc(e.subject)}</strong><br>To: ${esc(canSeeNames() ? e.to : String(e.to).replace(/[^,]*\((Champion \d)\)/g, "$1"))}${e.body ? `<br><span class="muted">${esc(e.body)}</span>` : ""}</span></div>`,
          )
          .join("")}</div></details>`
      : ""
  }</section>`;
    return h;
  }
  const KIND3 = {
    material: "Learning materials (PdP)",
    activity: "Activities",
    assessment: "Assessments",
  };
  const kindOf = (m) => (m.kind === "tla" ? "activity" : m.kind);
  function groupByTopic(ms) {
    const mods = [];
    const mi = {};
    ms.forEach((m) => {
      const mk = m.module || "";
      if (!(mk in mi)) {
        mi[mk] = mods.length;
        mods.push({ module: mk, mlo: m.mlo || "", topics: [], ti: {} });
      }
      const M = mods[mi[mk]];
      if (!M.mlo && m.mlo) M.mlo = m.mlo;
      const tk = m.topic || "";
      if (!(tk in M.ti)) {
        M.ti[tk] = M.topics.length;
        M.topics.push({ topic: tk, slt: 0, items: [] });
      }
      const T = M.topics[M.ti[tk]];
      T.items.push(m);
      if (m.slt) T.slt = Math.max(T.slt, +m.slt || 0);
    });
    return mods;
  }
  function materialsSection(mc) {
    const ms = mc.materials || [];
    const sm = matSummary(mc);
    const ro = readOnly;
    const editable = mc.status === "in_development" && !ro;
    const canPlan = editable && (isAdmin() || role === "developer");
    const canLink = editable && (isAdmin() || role === "developer");
    const canCheck =
      isAdmin() && !ro && ["in_development", "in_audit"].includes(mc.status);
    const w = (n) => (sm.total ? (n / sm.total) * 100 : 0);
    const chip = {
      none: `<span class="chip c-none">Not submitted</span>`,
      sub: `<span class="chip c-sub">⏳ Awaiting CoMAEi check</span>`,
      ok: `<span class="chip c-ok">✓ Available</span>`,
      bad: `<span class="chip c-bad">✕ Not available</span>`,
    };
    const row = (m) => {
      const st = matState(m);
      const u = m.link && safeUrl(m.link.url);
      const fp = m.link && m.link.path;
      const has = !!(u || fp);
      const id = esc(m.id);
      let linkCell = has
        ? `${u ? `<a class="mlink" href="${esc(u)}" target="_blank" rel="noopener">${esc(m.link.name || m.link.url)}</a>` : `<a class="mlink" href="#" data-act="file" data-path="${esc(fp)}">📎 ${esc(m.link.name || "Uploaded file")}</a>`}<div class="tp">Submitted ${fmt(m.link.at)} · ${esc(m.link.by)}</div>`
        : `<span class="muted">No link yet</span>`;
      if (canLink && (st !== "ok" || ui.relink === m.id))
        linkCell += `<div class="row" style="margin-top:6px"><input id="ml_${id}" placeholder="Paste link (Google Drive, YouTube, LMS…)" style="flex:1 1 200px"><button class="small primary" data-act="matlink" data-id="${esc(mc.id)}" data-m="${id}">${has ? "Replace link" : "Submit link"}</button>${sb ? `<label class="btn small" style="padding:3px 8px;font-size:.8rem">Upload file<input type="file" id="mf_${id}" data-matfile="${id}" data-id="${esc(mc.id)}" hidden></label>` : ""}</div>`;
      else if (canLink && st === "ok")
        linkCell += `<div><button class="small" data-act="matrelink" data-m="${id}" style="margin-top:6px">Change link</button></div>`;
      let checkCell = chip[st];
      if (m.check)
        checkCell += `<div class="tp">${esc(m.check.by)} · ${fmtD(m.check.at)}</div>${m.check.comment ? `<div class="tp" style="color:var(--bad)">${esc(m.check.comment)}</div>` : ""}`;
      if (canCheck && has && st !== "sub" && ui.recheck !== m.id)
        checkCell += `<div><button class="small" data-act="xrecheck" data-m="${id}" style="margin-top:6px">Change check</button></div>`;
      else if (canCheck && has)
        checkCell += `<div class="stack" style="margin-top:6px;gap:6px"><div class="row" style="gap:6px"><button class="small" style="color:var(--good);border-color:var(--good)" data-act="matok" data-id="${esc(mc.id)}" data-m="${id}">✓ Available</button><button class="small danger" data-act="matbad" data-id="${esc(mc.id)}" data-m="${id}">✕ Not available</button></div><input id="mc_${id}" placeholder="What is missing? (needed for Not available)"></div>`;
      return `<div class="mrow"><div><div class="t">${esc(m.title)}</div>${m.detail ? `<div class="tp">${esc(m.detail)}</div>` : ""}${canPlan ? `<button class="small" data-act="matdel" data-id="${esc(mc.id)}" data-m="${id}" style="margin-top:6px" aria-label="Remove ${esc(m.title)}">Remove</button>` : ""}</div><div>${linkCell}</div><div>${checkCell}</div></div>`;
    };
    const mods = groupByTopic(ms);
    const nTopics = mods.reduce(
      (a, M) => a + M.topics.filter((t) => t.topic).length,
      0,
    );
    const totalSLT = mods.reduce(
      (a, M) => a + M.topics.reduce((b, t) => b + t.slt, 0),
      0,
    );
    let h = `<section class="card stack st-in_development" style="border-top:5px solid var(--sc)"><div class="row" style="justify-content:space-between"><div><div class="eyebrow">Development · course mapping by topic</div><h3>Course materials</h3></div>
    <div class="row" style="gap:6px"><span class="chip c-ok">${sm.ok} available</span><span class="chip c-sub">${sm.sub} to check</span><span class="chip c-bad">${sm.bad} not available</span><span class="chip c-none">${sm.none} not submitted</span></div></div>
    <p class="muted" style="margin:0">Each topic in the course mapping lists its learning materials, activities and assessments. The developer submits a link for each one, and CoMAEi opens it and marks whether it is available.${mods.length ? ` <strong>${mods.filter((M) => M.module).length} module${mods.filter((M) => M.module).length === 1 ? "" : "s"} · ${nTopics} topic${nTopics === 1 ? "" : "s"} · ${sm.total} item${sm.total === 1 ? "" : "s"}${totalSLT ? ` · ${Math.round(totalSLT * 10) / 10} SLT hours` : ""}</strong>` : ""}</p>
    ${sm.total ? `<div class="mstat" title="${sm.ok} of ${sm.total} available"><i class="m-ok" style="width:${w(sm.ok)}%"></i><i class="m-sub" style="width:${w(sm.sub)}%"></i><i class="m-bad" style="width:${w(sm.bad)}%"></i></div>` : ""}`;
    mods.forEach((M, mi) => {
      const mItems = M.topics.flatMap((t) => t.items);
      const mOk = mItems.filter((x) => matState(x) === "ok").length;
      h += `<details class="module" open><summary><span class="modtitle">${esc(M.module || "Other items")}</span> <span class="mono muted">${mOk}/${mItems.length} available</span></summary>${M.mlo ? `<p class="tp" style="margin:4px 0 0"><strong>MLO:</strong> ${esc(M.mlo)}</p>` : ""}`;
      M.topics.forEach((T, ti) => {
        const ok = T.items.filter((x) => matState(x) === "ok").length;
        const p = T.items.length ? Math.round((ok / T.items.length) * 100) : 0;
        h += `<div class="topic"><div class="topichead"><div style="min-width:0"><div class="eyebrow">Topic</div><strong>${esc(T.topic || "Course-level items")}</strong></div><div class="row" style="gap:8px">${T.slt ? `<span class="chip c-none">SLT ${Math.round(T.slt * 10) / 10} h</span>` : ""}<span class="chip ${ok === T.items.length ? "c-ok" : "c-sub"}">${ok}/${T.items.length}</span><div class="bar" style="width:80px"><i class="${pcls(p)}" style="width:${p}%"></i></div></div></div>`;
        ["material", "activity", "assessment"].forEach((k) => {
          const list = T.items.filter((m) => kindOf(m) === k);
          if (!list.length) return;
          h += `<div class="kindhead k-${k}"><span>${KIND3[k]}</span><span class="mono">${list.filter((m) => matState(m) === "ok").length}/${list.length}</span></div>${list.map(row).join("")}`;
        });
        h += `</div>`;
      });
      h += `</details>`;
    });
    if (!ms.length && !canPlan)
      h += `<p class="muted">No course mapping yet. The developer or CoMAEi imports it or adds topics during development.</p>`;
    if (canPlan) {
      const modList = [...new Set(ms.map((m) => m.module).filter(Boolean))],
        topList = [...new Set(ms.map((m) => m.topic).filter(Boolean))];
      h += `<div class="importbox stack"><div class="row" style="justify-content:space-between"><div><strong>Import course mapping (BR02)</strong><div class="tp">Upload the MC Excel file. The BR02_Mapping sheet is read topic by topic.</div></div><label class="btn primary" style="background:var(--accent);color:var(--accent-ink);border-color:var(--accent)">Choose .xlsx file<input type="file" id="imp_file" accept=".xlsx,.xls" data-import="${esc(mc.id)}" hidden></label></div>
      ${ui.imp && ui.imp.mc === mc.id ? impPreview(ui.imp) : ""}</div>
    <details id="ma_det" ${ui.matOpen || !ms.length ? "open" : ""}><summary>Add an item by hand</summary><div class="stack" style="margin-top:8px">
    <div class="grid2"><label class="field"><span>Module</span><input id="ma_mod" list="modlist" placeholder="e.g. Module 1: Introduction"><datalist id="modlist">${modList.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></label>
    <label class="field"><span>Topic</span><input id="ma_t" list="toplist" placeholder="e.g. Qubits"><datalist id="toplist">${topList.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></label></div>
    <div class="grid2"><label class="field"><span>Type</span><select id="ma_k"><option value="material">Learning material (PdP)</option><option value="activity">Activity</option><option value="assessment">Assessment</option></select></label>
    <label class="field"><span>Details (optional)</span><input id="ma_d" placeholder="e.g. 10 minutes · Asynchronous"></label></div>
    <label class="field"><span>Item name (one per line to add several)</span><textarea id="ma_n" placeholder="Slide&#10;Video&#10;Forum Discussion"></textarea></label>
    <div class="err" id="ma_err"></div><div><button class="primary" data-act="matadd" data-id="${esc(mc.id)}">Add to topic</button></div></div></details>`;
    }
    return h + `</section>`;
  }
  function impPreview(imp) {
    if (imp.error) return `<div class="notice bad">${esc(imp.error)}</div>`;
    const mods = groupByTopic(imp.items);
    return `<div class="notice info stack"><div><strong>Found in ${esc(imp.file)}:</strong> ${mods.filter((M) => M.module).length} modules, ${mods.reduce((a, M) => a + M.topics.filter((t) => t.topic).length, 0)} topics, ${imp.items.length} items (${imp.items.filter((i) => i.kind === "material").length} materials, ${imp.items.filter((i) => i.kind === "activity").length} activities, ${imp.items.filter((i) => i.kind === "assessment").length} assessments).</div>
  <div class="tablewrap" style="max-height:260px;overflow:auto"><table><thead><tr><th>Module</th><th>Topic</th><th>Type</th><th>Item</th><th>Details</th></tr></thead><tbody>${imp.items.map((i) => `<tr><td>${esc(i.module)}</td><td>${esc(i.topic || "Course-level")}</td><td>${esc(KIND3[i.kind])}</td><td>${esc(i.title)}</td><td class="muted">${esc(i.detail)}</td></tr>`).join("")}</tbody></table></div>
  ${imp.credit != null ? `<div>Credit hour from BR01: <strong>${esc(imp.credit)}</strong></div>` : ""}
  <div class="row"><button class="primary" data-act="matimport" data-id="${esc(imp.mc)}">Add these ${imp.items.length} items</button><button data-act="matimpcancel">Cancel</button>${imp.existing ? `<span class="tp">Items already listed stay; these are added after them.</span>` : ""}</div></div>`;
  }
  function readCredit(wb) {
    const name = wb.SheetNames.find((n) => /BR01/i.test(n));
    if (!name) return null;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], {
      header: 1,
      raw: true,
      defval: null,
    });
    for (const r of rows) {
      if (!r) continue;
      const i = r.findIndex(
        (c) =>
          typeof c === "string" && /credit\s*hour|jam\s*kredit|kredit/i.test(c),
      );
      if (i >= 0) {
        for (let j = i + 1; j < r.length; j++) {
          const v = parseFloat(r[j]);
          if (!isNaN(v)) return v;
        }
      }
    }
    return null;
  }
  /* ---- export ---- */
  function loadScript(src) {
    return new Promise((res, rej) => {
      const sc = document.createElement("script");
      sc.src = src;
      sc.onload = res;
      sc.onerror = rej;
      document.head.appendChild(sc);
    });
  }
  let pdfReady = null;
  function loadPDF() {
    if (window.jspdf && window.jspdf.jsPDF.API.autoTable)
      return Promise.resolve();
    if (pdfReady) return pdfReady;
    pdfReady = loadScript(
      "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
    )
      .then(() =>
        loadScript(
          "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js",
        ),
      )
      .catch((e) => {
        pdfReady = null;
        throw e;
      });
    return pdfReady;
  }
  const STATE_TXT = {
    ok: "Available",
    sub: "Awaiting check",
    bad: "Not available",
    none: "Not submitted",
  };
  function sltOf(mc) {
    return groupByTopic(mc.materials || []).reduce(
      (a, M) => a + M.topics.reduce((b, t) => b + t.slt, 0),
      0,
    );
  }
  function recordRows(mc) {
    return (mc.materials || []).map((m) => {
      const st = matState(m);
      return {
        module: m.module || "",
        mlo: m.mlo || "",
        topic: m.topic || "Course-level",
        type: KIND3[kindOf(m)] || "",
        item: m.title || "",
        detail: m.detail || "",
        slt: m.slt ? Math.round(m.slt * 100) / 100 : "",
        link:
          m.link && safeUrl(m.link.url)
            ? m.link.url
            : m.link && m.link.path
              ? "(uploaded file) " + (m.link.name || "")
              : "",
        linkName: m.link ? m.link.name || "" : "",
        submitted: m.link
          ? `${m.link.by || ""} ${m.link.at ? fmtD(m.link.at) : ""}`.trim()
          : "",
        status: STATE_TXT[st],
        checked: m.check
          ? `${m.check.by || ""} ${fmtD(m.check.at)}`.trim()
          : "",
        comment: (m.check && m.check.comment) || "",
      };
    });
  }
  const maskTo = (t) =>
    canSeeNames()
      ? String(t || "")
      : String(t || "").replace(/[^,]*\((Champion \d)\)/g, "$1");
  const champName = (r, c) =>
    canSeeNames()
      ? `Champion ${c.slot}: ${c.name}${c.faculty ? " (" + c.faculty + ")" : ""}`
      : `Champion ${c.slot}`;
  function detailPairs(mc) {
    const g = groupByTopic(mc.materials || []);
    const sm = matSummary(mc);
    const ap = mc.approval;
    const p = [
      ["MC title", mc.title],
      ["Faculty / PTj", mc.faculty],
      ["MC type", MC_TYPES[mc.mcType] || mc.mcType],
      ["Ketua developer", mc.developer || "—"],
      ["Other developers", coDevText(mc) || "—"],
      ["Total credit", mc.credit == null ? "Not set" : String(mc.credit)],
      [
        "Total SLT",
        sltOf(mc) ? Math.round(sltOf(mc) * 10) / 10 + " hours" : "—",
      ],
      ["Current process", STATUS_LABEL[mc.status] || mc.status],
      ["Development progress", pct(mc) + "%"],
      ["Modules", String(g.filter((M) => M.module).length)],
      [
        "Topics",
        String(
          g.reduce((a, M) => a + M.topics.filter((t) => t.topic).length, 0),
        ),
      ],
      ["Listed materials", `${sm.total} (${sm.ok} available)`],
    ];
    p.push(
      [
        "JK MOOC/MC approval date",
        ap && ap.meetingDate ? fmtD(ap.meetingDate) : "Not yet",
      ],
      ["JK MOOC/MC decision", ap ? ap.decision : "Not yet"],
    );
    if (mc.offeredAt) p.push(["Offered", fmtD(mc.offeredAt)]);
    return p;
  }
  const LIK = {
    1: "1 - Fundamental error",
    2: "2 - Major error",
    3: "3 - Noticeable errors",
    4: "4 - Minor polish",
    5: "5 - High quality work",
    6: "6 - Exceptional piece of art",
    nd: "Not done",
  };
  const isBr = (r) => r && r.mode === "br04";
  const ansLabel = (r, a) => (isBr(r) ? LIK[a.v] || "—" : ANS[a.v] || "—");
  const needsFix = (r, a) =>
    !!a && (isBr(r) ? a.v === "nd" || +a.v <= 4 : a.v === "not_met");
  const brCls = (v) =>
    v === "nd" || +v <= 2 ? "v-not_met" : +v <= 4 ? "v-mid" : "v-met";
  function brDecision(answers) {
    let maj = 0,
      min = 0;
    Object.values(answers).forEach((a) => {
      if (a.v === "nd" || +a.v <= 2) maj++;
      else if (+a.v <= 4) min++;
    });
    return maj ? "major_correction" : min ? "minor_correction" : "approve";
  }
  const BR04_SECTIONS = [
    [
      "Course Design & Mapping",
      [
        "Course Thumbnail Appropriate",
        "Blurb Clear & Engaging",
        "Preview Video Content Appropriate",
        "Preview Video Duration Suitable",
        "Synopsis Displayed",
        "Learning Outcomes Displayed",
        "Offering Date Displayed",
        "Offering Duration Displayed",
        "Developer Profile Displayed",
      ],
    ],
    [
      "Landing Page",
      [
        "Instructor Introduction Provided",
        "Instructor Contact Provided",
        "Homepage Synopsis Displayed",
        "Homepage Learning Outcomes Displayed",
        "Micro-Credential Stack Model Explained",
        "Learning Navigation Clear",
        "Introduction Activity Provided",
        "Course Overview Provided",
      ],
    ],
    [
      "Homepage",
      [
        "Video Duration ≤15 Minutes",
        "Slide Font Readable",
        "Colour Contrast Appropriate",
        "Media Size & Resolution Appropriate",
        "External Links Functional",
        "Activity Instructions Clear",
        "Activities Interactive & Engaging",
        "Assessment Instructions Clear",
        "Assessment Time Allocation Suitable",
        "Minimum Two Supporting References",
        "References Formatted Correctly",
        "PdP-Activity-Assessment Aligned",
      ],
    ],
    [
      "Course Content Quality",
      [
        "Activity Completion has been setup",
        "Digital Badge has been setup",
        "Micro Certificate has been setup",
        "Macro Certificate has been setup",
      ],
    ],
    [
      "Completion & Certification",
      [
        "Copyright Compliance Checked",
        "Plagiarism Checked",
        "Student Feedback Enabled",
        "Next Module Navigation Provided",
        "Comments on Final Compliance",
      ],
    ],
  ];
  function br04Items() {
    let o = 0;
    return BR04_SECTIONS.flatMap(([sec, its], si) =>
      its.map((t, i) => ({
        id: "br" + (si + 1) + "_" + (i + 1),
        section: sec,
        text: t,
        active: true,
        order: o++,
      })),
    );
  }
  function auditRows(mc) {
    const out = [];
    (mc.audit || []).forEach((r) => {
      (r.champions || []).forEach((c) => {
        const sub = (r.submissions || {})[c.slot];
        if (!sub) {
          out.push({
            round: r.n,
            champ: champName(r, c),
            section: "",
            item: "(not submitted)",
            ans: "",
            comment: "",
            verdict: "",
            feedback: "",
            at: "",
          });
          return;
        }
        (r.checklist || []).forEach((it) => {
          const a = (sub.answers || {})[it.id] || {};
          out.push({
            round: r.n,
            champ: champName(r, c),
            section: it.section,
            item: it.text,
            ans: ansLabel(r, a) === "—" ? "" : ansLabel(r, a),
            comment: a.c || "",
            verdict: VERDICT[sub.verdict] || "",
            feedback: sub.feedback || "",
            at: fmt(sub.at),
          });
        });
      });
    });
    return out;
  }
  function stamp() {
    const d = new Date();
    return (
      d.getFullYear() +
      String(d.getMonth() + 1).padStart(2, "0") +
      String(d.getDate()).padStart(2, "0")
    );
  }
  const fileBase = (list) =>
    list.length === 1
      ? "MC_Record_" +
        list[0].title
          .replace(/[^A-Za-z0-9]+/g, "_")
          .replace(/^_|_$/g, "")
          .slice(0, 60)
      : "MC_Records_" + list.length + "_MCs";
  async function deliver(filename, data) {
    try {
      const url = URL.createObjectURL(data);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast("Saved " + filename, "good");
    } catch (e) {
      toast("Couldn't save the file.");
    }
  }
  async function exportRecords(list, fmt, btn) {
    const old = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Preparing…";
    try {
      if (fmt === "xlsx") await exportXLSX(list);
      else await exportPDF(list);
    } catch (e) {
      toast(
        "The export library couldn't load. Check your connection and try again.",
      );
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  }
  async function exportXLSX(list) {
    await loadXLSX();
    const wb = XLSX.utils.book_new();
    const sum = [
      [
        "MC title",
        "Faculty",
        "MC type",
        "Ketua developer",
        "Other developers",
        "Current process",
        "Total credit",
        "Total SLT (hours)",
        "Modules",
        "Topics",
        "Listed materials",
        "Available",
        "JK MOOC/MC approval date",
        "JK MOOC/MC decision",
      ],
    ];
    list.forEach((mc) => {
      const sm = matSummary(mc);
      const g = groupByTopic(mc.materials || []);
      const ap = mc.approval;
      sum.push([
        mc.title,
        mc.faculty,
        MC_TYPES[mc.mcType] || mc.mcType,
        mc.developer || "",
        coDevText(mc),
        STATUS_LABEL[mc.status] || mc.status,
        mc.credit == null ? "" : mc.credit,
        Math.round(sltOf(mc) * 10) / 10 || "",
        g.filter((M) => M.module).length,
        g.reduce((a, M) => a + M.topics.filter((t) => t.topic).length, 0),
        sm.total,
        sm.ok,
        ap && ap.meetingDate ? fmtD(ap.meetingDate) : "",
        ap ? ap.decision : "",
      ]);
    });
    const ws1 = XLSX.utils.aoa_to_sheet(sum);
    ws1["!cols"] = [
      { wch: 40 },
      { wch: 34 },
      { wch: 12 },
      { wch: 28 },
      { wch: 40 },
      { wch: 20 },
      { wch: 12 },
      { wch: 14 },
      { wch: 9 },
      { wch: 8 },
      { wch: 15 },
      { wch: 10 },
      { wch: 22 },
      { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, ws1, "Summary");
    const head = [
      "MC title",
      "Total credit",
      "Module",
      "MLO",
      "Topic",
      "Type",
      "Item",
      "Details",
      "Topic SLT",
      "Material link",
      "Submitted by",
      "Check status",
      "Checked by",
      "CoMAEi comment",
    ];
    const aoa = [head];
    const links = [];
    list.forEach((mc) => {
      const rs = recordRows(mc);
      if (!rs.length)
        aoa.push([
          mc.title,
          mc.credit == null ? "" : mc.credit,
          "",
          "",
          "",
          "",
          "(no course mapping yet)",
          "",
          "",
          "",
          "",
          "",
          "",
          "",
        ]);
      rs.forEach((r) => {
        if (r.link) links.push({ r: aoa.length, url: r.link });
        aoa.push([
          mc.title,
          mc.credit == null ? "" : mc.credit,
          r.module,
          r.mlo,
          r.topic,
          r.type,
          r.item,
          r.detail,
          r.slt,
          r.link,
          r.submitted,
          r.status,
          r.checked,
          r.comment,
        ]);
      });
    });
    const ws2 = XLSX.utils.aoa_to_sheet(aoa);
    links.forEach((l) => {
      const ref = XLSX.utils.encode_cell({ r: l.r, c: 9 });
      if (ws2[ref]) ws2[ref].l = { Target: l.url };
    });
    ws2["!cols"] = [
      { wch: 36 },
      { wch: 8 },
      { wch: 34 },
      { wch: 40 },
      { wch: 30 },
      { wch: 22 },
      { wch: 26 },
      { wch: 22 },
      { wch: 9 },
      { wch: 48 },
      { wch: 30 },
      { wch: 15 },
      { wch: 30 },
      { wch: 30 },
    ];
    ws2["!autofilter"] = {
      ref: XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: { r: aoa.length - 1, c: head.length - 1 },
      }),
    };
    XLSX.utils.book_append_sheet(wb, ws2, "Modules & materials");
    const add = (name, head, rows, cols) => {
      const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
      ws["!cols"] = cols.map((w) => ({ wch: w }));
      if (rows.length)
        ws["!autofilter"] = {
          ref: XLSX.utils.encode_range({
            s: { r: 0, c: 0 },
            e: { r: rows.length, c: head.length - 1 },
          }),
        };
      XLSX.utils.book_append_sheet(wb, ws, name);
    };
    add(
      "MC details",
      ["MC title", "Field", "Value"],
      list.flatMap((mc) => detailPairs(mc).map(([k, v]) => [mc.title, k, v])),
      [36, 26, 60],
    );
    const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    await deliver(
      fileBase(list) + "_" + stamp() + ".xlsx",
      new Blob([out], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );
  }
  async function approvalLetter(mc) {
    await loadPDF();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const san = (x) =>
      String(x == null ? "" : x)
        .replace(/[‘’]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/[^\x00-\xFF–—•]/g, "");
    const tx = doc.text.bind(doc);
    doc.text = (t, ...r) => tx(Array.isArray(t) ? t.map(san) : san(t), ...r);
    const W = doc.internal.pageSize.getWidth(),
      L = 60,
      R = W - 60,
      teal = [11, 107, 92];
    const ap = mc.approval;
    const MS = [
      "Januari",
      "Februari",
      "Mac",
      "April",
      "Mei",
      "Jun",
      "Julai",
      "Ogos",
      "September",
      "Oktober",
      "November",
      "Disember",
    ];
    const dm = (d) => {
      if (!d) return "-";
      const x = new Date(d);
      return isNaN(x)
        ? d
        : x.getDate() + " " + MS[x.getMonth()] + " " + x.getFullYear();
    };
    doc.setFillColor(...teal);
    doc.rect(0, 0, W, 8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(...teal);
    doc.text("BAHAGIAN INOVASI PENDIDIKAN, CoMAE-i", W / 2, 50, {
      align: "center",
    });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(60);
    doc.text("Universiti Sultan Zainal Abidin (UniSZA)", W / 2, 65, {
      align: "center",
    });
    doc.setDrawColor(...teal);
    doc.setLineWidth(1);
    doc.line(L, 78, R, 78);
    doc.setTextColor(20);
    let y = 102;
    doc.text(
      "Ruj. Kami : CoMAEi/JKMOOC-MC/" + String(mc.id).toUpperCase(),
      L,
      y,
    );
    doc.text("Tarikh : " + dm(new Date()), R, y, { align: "right" });
    y += 30;
    const to = [
      mc.developer,
      ...(mc.coDevelopers || []).map((c) => c.name),
    ].filter(Boolean);
    doc.setFont("helvetica", "bold");
    to.forEach((n) => {
      doc.text(n, L, y);
      y += 14;
    });
    doc.setFont("helvetica", "normal");
    doc.text(mc.faculty || "", L, y);
    y += 14;
    doc.text("Universiti Sultan Zainal Abidin", L, y);
    y += 26;
    doc.text("Tuan/Puan,", L, y);
    y += 24;
    doc.setFont("helvetica", "bold");
    const title = doc.splitTextToSize(
      "MAKLUMAN KEPUTUSAN MESYUARAT JAWATANKUASA MOOC/MC UniSZA: " +
        mc.title.toUpperCase(),
      R - L,
    );
    doc.text(title, L, y);
    y += title.length * 14 + 10;
    doc.setFont("helvetica", "normal");
    const para = (t) => {
      const ls = doc.splitTextToSize(t, R - L);
      doc.text(ls, L, y, { align: "justify", maxWidth: R - L });
      y += ls.length * 14 + 10;
    };
    para("Dengan segala hormatnya perkara di atas adalah dirujuk.");
    para(
      `2.  Sukacita dimaklumkan bahawa Mesyuarat Jawatankuasa MOOC/MC UniSZA yang bersidang pada ${dm(ap.meetingDate)} telah membuat keputusan ${/amend/i.test(ap.decision) ? "MELULUSKAN DENGAN PINDAAN" : "MELULUSKAN"} cadangan micro-credential berikut:`,
    );
    doc.autoTable({
      startY: y,
      theme: "grid",
      body: [
        ["Tajuk MC", mc.title],
        ["Kategori", MC_TYPES[mc.mcType] || mc.mcType || "-"],
        ["Fakulti / PTj", mc.faculty || "-"],
        ["Ketua pembangun", mc.developer || "-"],
        ["Pembangun lain", coDevText(mc) || "-"],
        [
          "Jumlah kredit",
          mc.credit == null || mc.credit === "" ? "-" : String(mc.credit),
        ],
        ["Tarikh mesyuarat JK", dm(ap.meetingDate)],
        [
          "Keputusan",
          /amend/i.test(ap.decision)
            ? "Diluluskan dengan pindaan"
            : /^Approved/.test(ap.decision)
              ? "Diluluskan"
              : ap.decision,
        ],
      ].map((r) => r.map(san)),
      styles: { fontSize: 10, cellPadding: 5, textColor: 20 },
      columnStyles: {
        0: { fontStyle: "bold", cellWidth: 140, fillColor: [240, 246, 244] },
      },
      margin: { left: L, right: W - R },
    });
    y = doc.lastAutoTable.finalY + 20;
    if (/amend/i.test(ap.decision))
      para(
        "3.  Tuan/Puan diminta membuat pindaan seperti yang diputuskan oleh mesyuarat sebelum MC ini ditawarkan.",
      );
    para(
      `${/amend/i.test(ap.decision) ? "4" : "3"}.  Tuan/Puan boleh berhubung dengan Bahagian Inovasi Pendidikan, CoMAE-i untuk urusan penawaran MC ini. Kerjasama dan komitmen tuan/puan dalam pembangunan MC ini amatlah dihargai.`,
    );
    y += 4;
    doc.text("Sekian, terima kasih.", L, y);
    y += 40;
    doc.text("Yang menjalankan amanah,", L, y);
    y += 60;
    doc.line(L, y, L + 200, y);
    y += 14;
    doc.text("(Tandatangan dan cop)", L, y);
    y += 14;
    doc.text("Bahagian Inovasi Pendidikan, CoMAE-i", L, y);
    const H = doc.internal.pageSize.getHeight();
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(
      doc.splitTextToSize(
        "Dijana oleh MC Tracker pada " +
          fmt(now()) +
          ". Rekod keputusan: " +
          fmt(ap.at) +
          " oleh " +
          (ap.by || "-") +
          ".",
        R - L,
      ),
      L,
      H - 36,
    );
    await deliver(
      "Surat_Kelulusan_" +
        mc.title
          .replace(/[^A-Za-z0-9]+/g, "_")
          .replace(/^_|_$/g, "")
          .slice(0, 60) +
        ".pdf",
      doc.output("blob"),
    );
  }
  async function exportPDF(list) {
    await loadPDF();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({
      orientation: "landscape",
      unit: "pt",
      format: "a4",
    });
    const san = (x) =>
      String(x == null ? "" : x)
        .replace(/→/g, "->")
        .replace(/[✓✔]/g, "")
        .replace(/[✕✗]/g, "")
        .replace(/≤/g, "<=")
        .replace(/≥/g, ">=")
        .replace(/[‘’]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/[^\x00-\xFF\u2013\u2014\u2022\u20AC]/g, "");
    const at = doc.autoTable.bind(doc);
    doc.autoTable = (o) => {
      const u = o.didParseCell;
      o.didParseCell = (d) => {
        d.cell.text = (d.cell.text || []).map(san);
        if (u) u(d);
      };
      return at(o);
    };
    const tx = doc.text.bind(doc);
    doc.text = (t, ...r) => tx(Array.isArray(t) ? t.map(san) : san(t), ...r);
    const W = doc.internal.pageSize.getWidth();
    const teal = [11, 107, 92];
    list.forEach((mc, i) => {
      if (i) doc.addPage();
      const sm = matSummary(mc);
      doc.setFillColor(...teal);
      doc.rect(0, 0, W, 6, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(90);
      doc.text(
        "MC Tracker · Bahagian Inovasi Pendidikan, CoMAE-i, UniSZA · MC record",
        40,
        30,
      );
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.setTextColor(20);
      doc.text(doc.splitTextToSize(mc.title, W - 80), 40, 52);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(40);
      const meta = detailPairs(mc).slice(1);
      const H = (t) => {
        let y = doc.lastAutoTable.finalY + 20;
        if (y > doc.internal.pageSize.getHeight() - 70) {
          doc.addPage();
          y = 40;
        }
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.setTextColor(...teal);
        doc.text(t, 40, y);
        return y + 6;
      };
      const T = (t, head, body, cs) => {
        const y = H(t);
        doc.autoTable({
          startY: y,
          head: [head],
          body: body.length ? body : [["None", ...head.slice(1).map(() => "")]],
          styles: {
            fontSize: 7.5,
            cellPadding: 3,
            overflow: "linebreak",
            valign: "top",
          },
          headStyles: { fillColor: teal, textColor: 255 },
          alternateRowStyles: { fillColor: [240, 246, 244] },
          columnStyles: cs || {},
          margin: { left: 40, right: 40 },
        });
      };
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(...teal);
      doc.text("1. MC details", 40, 72);
      doc.autoTable({
        startY: 78,
        body: meta,
        theme: "plain",
        styles: { fontSize: 9, cellPadding: 2 },
        columnStyles: {
          0: { fontStyle: "bold", cellWidth: 150, textColor: 90 },
        },
        margin: { left: 40, right: 40 },
      });
      const rs = recordRows(mc);
      doc.autoTable({
        startY: H("2. Modules and listed materials"),
        head: [
          [
            "Module",
            "Topic",
            "Type",
            "Item",
            "Details",
            "SLT",
            "Material link",
            "Status",
            "Checked by / comment",
          ],
        ],
        body: rs.length
          ? rs.map((r) => [
              r.module,
              r.topic,
              r.type.replace(" (PdP)", ""),
              r.item,
              r.detail,
              r.slt,
              r.link || "—",
              r.status,
              [r.checked, r.comment].filter(Boolean).join("\n"),
            ])
          : [["No course mapping yet", "", "", "", "", "", "", "", ""]],
        styles: {
          fontSize: 7.5,
          cellPadding: 3,
          overflow: "linebreak",
          valign: "top",
        },
        headStyles: { fillColor: teal, textColor: 255 },
        alternateRowStyles: { fillColor: [240, 246, 244] },
        columnStyles: {
          0: { cellWidth: 105 },
          1: { cellWidth: 95 },
          2: { cellWidth: 62 },
          3: { cellWidth: 80 },
          4: { cellWidth: 65 },
          5: { cellWidth: 30 },
          6: { cellWidth: 150, textColor: [11, 90, 160] },
          7: { cellWidth: 62 },
          8: { cellWidth: "auto" },
        },
        didParseCell: (d) => {
          if (d.section === "body" && d.column.index === 7) {
            const v = d.cell.raw;
            d.cell.styles.textColor =
              v === "Available"
                ? [44, 122, 63]
                : v === "Not available"
                  ? [179, 55, 44]
                  : v === "Awaiting check"
                    ? [167, 101, 6]
                    : [110, 110, 110];
            d.cell.styles.fontStyle = "bold";
          }
        },
        didDrawCell: (d) => {
          if (
            d.section === "body" &&
            d.column.index === 6 &&
            /^https:\/\//.test(d.cell.raw)
          )
            doc.link(d.cell.x, d.cell.y, d.cell.width, d.cell.height, {
              url: d.cell.raw,
            });
        },
        margin: { left: 40, right: 40 },
      });
    });
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text(
        `Exported ${fmt(now())} by ${me ? me.name : ""} · Page ${i} of ${n}`,
        40,
        doc.internal.pageSize.getHeight() - 20,
      );
    }
    await deliver(fileBase(list) + "_" + stamp() + ".pdf", doc.output("blob"));
  }
  /* ---- BR02 course mapping parser ---- */
  let xlsxReady = null;
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve();
    if (xlsxReady) return xlsxReady;
    xlsxReady = new Promise((res, rej) => {
      const sc = document.createElement("script");
      sc.src =
        "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
      sc.onload = res;
      sc.onerror = () => {
        xlsxReady = null;
        rej(new Error("load"));
      };
      document.head.appendChild(sc);
    });
    return xlsxReady;
  }
  function parseMapping(wb) {
    const name =
      wb.SheetNames.find((n) => /BR02/i.test(n)) ||
      wb.SheetNames.find((n) => /mapping/i.test(n));
    if (!name) throw new Error("No BR02_Mapping sheet was found in this file.");
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], {
      header: 1,
      raw: true,
      defval: null,
    });
    const hi = rows.findIndex(
      (r) =>
        r && r.some((c) => typeof c === "string" && /^\s*topics\s*$/i.test(c)),
    );
    if (hi < 0) throw new Error("The BR02 sheet has no 'Topics' header row.");
    const H = rows[hi].map((c) =>
      c == null ? "" : String(c).replace(/\s+/g, " ").trim(),
    );
    const find = (re, from = 0) => {
      for (let i = from; i < H.length; i++) if (re.test(H[i])) return i;
      return -1;
    };
    const C = {
      no: find(/^no$/i),
      mod: find(/^modul/i),
      mlo: find(/^mlo/i),
      topic: find(/^topics$/i),
      sync: find(/^sync?h?ronous lecture|^syncrhonous lecture/i),
      slt: find(/^total slt$/i),
    };
    const mats = [1, 2, 3]
      .map((n) => find(new RegExp("other\\s*learning materials\\s*" + n, "i")))
      .filter((i) => i >= 0);
    const acts = [1, 2, 3]
      .map((n) => find(new RegExp("^activity\\s*" + n + "$", "i")))
      .filter((i) => i >= 0);
    const asm = find(/^assessment$/i);
    const truthy = (v) =>
      v === true ||
      /^(true|yes|1|x|✓)$/i.test(String(v == null ? "" : v).trim());
    const str = (v) => (v == null ? "" : String(v).trim());
    const empty = (v) => {
      const s = str(v);
      return !s || s === "0" || /^false$/i.test(s);
    };
    const mode = (i) => {
      const s = truthy(rows.r[i + 1]),
        a = truthy(rows.r[i + 2]);
      return s && a
        ? "Synchronous & asynchronous"
        : s
          ? "Synchronous"
          : a
            ? "Asynchronous"
            : "";
    };
    const items = [];
    let curNo = null,
      curMod = "",
      curMlo = "";
    const modByNo = {};
    for (let r = hi + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      rows.r = row;
      const clean = (v) => (empty(v) ? "" : str(v));
      const no = str(row[C.no]);
      const mod = clean(row[C.mod]);
      const mlo = C.mlo >= 0 ? clean(row[C.mlo]) : "";
      if (mod) {
        curMod = mod;
        curMlo = mlo;
        if (no) modByNo[no] = { mod, mlo };
      } else if (no && no !== curNo) {
        const k = modByNo[no];
        curMod = k ? k.mod : "Module " + no;
        curMlo = k ? k.mlo : "";
      }
      if (no) curNo = no;
      const topic = clean(row[C.topic]);
      const slt = C.slt >= 0 ? +row[C.slt] || 0 : 0;
      if (!topic && !mod && !modByNo[no]) continue;
      const base = {
        module: curMod || (no ? "Module " + no : ""),
        mlo: curMlo,
        topic,
        slt,
      };
      const push = (kind, title, detail) =>
        items.push({ ...base, kind, title, detail });
      if (C.sync >= 0 && !empty(row[C.sync]))
        push(
          "material",
          "Synchronous lecture",
          str(row[C.sync]) === "true" || row[C.sync] === true
            ? ""
            : str(row[C.sync]),
        );
      mats.forEach((i) => {
        if (empty(row[i])) return;
        const pg = str(row[i + 1]),
          mn = str(row[i + 2]);
        push(
          "material",
          str(row[i]),
          [
            pg && pg !== "0" ? pg + " pages" : "",
            mn && mn !== "0" ? mn + " minutes" : "",
          ]
            .filter(Boolean)
            .join(" · "),
        );
      });
      acts.forEach((i) => {
        if (empty(row[i])) return;
        push("activity", str(row[i]), mode(i));
      });
      if (asm >= 0 && !empty(row[asm]))
        push("assessment", str(row[asm]), mode(asm));
    }
    if (!items.length)
      throw new Error(
        "No topics with materials, activities or assessments were found in the BR02 sheet.",
      );
    return items;
  }
  const EARLY = ["submitted_comaei", "returned_to_faculty"];
  const canEditCo = (mc) =>
    !readOnly &&
    mc.status !== "withdrawn" &&
    (isAdmin() ||
      (!!me &&
        role === "developer" &&
        (mc.developerUser === me.username ||
          (!mc.developerUser &&
            normName(mc.developer) === normName(me.name)))) ||
      (!!me && mc.uploadedUser === me.username && role !== "champion"));
  const isOwner = (mc) =>
    !!me &&
    (mc.uploadedUser === me.username || mc.developerUser === me.username) &&
    role !== "champion";
  function ownerBlock(mc) {
    if (readOnly) return "";
    let h = "";
    const id = esc(mc.id);
    if (isAdmin()) {
      if (mc.status === "withdrawn")
        h += `<div class="row"><button class="small" data-act="restore" data-id="${id}">Restore to ${esc(STATUS_LABEL[mc.withdrawnFrom] || "previous stage")}</button></div>`;
      return h + deleteBlock(mc);
    }
    if (!isOwner(mc) || mc.status === "withdrawn" || mc.status === "offered")
      return "";
    if (EARLY.includes(mc.status))
      return deleteBlock(
        mc,
        "Delete my submission…",
        "Delete this submission? CoMAEi hasn't accepted it yet, so it will be removed completely. This can't be undone.",
      );
    return ui.wd === mc.id
      ? `<form data-form="withdraw" data-id="${id}" class="notice bad stack"><strong>Withdraw this MC?</strong><span class="tp">CoMAEi has already accepted it, so it is kept on record as Withdrawn, with your reason. CoMAEi can restore it.</span><label class="field"><span>Reason (required)</span><textarea id="wd_r"></textarea></label><div class="err" id="wd_err"></div><div class="row"><button class="danger">Withdraw MC</button><button type="button" data-act="wdcancel">Keep it</button></div></form>`
      : `<div><button class="small danger" data-act="wdask" data-id="${id}">Withdraw this MC…</button></div>`;
  }
  function deleteBlock(mc, label, msg) {
    return confirmDelete === mc.id
      ? `<div class="notice bad stack">${msg || "Delete this MC and all its records and uploads? This can't be undone."}<div class="row"><button class="danger" data-act="del" data-id="${esc(mc.id)}">Delete MC</button><button data-act="delcancel">Keep it</button></div></div>`
      : `<div><button class="small danger" data-act="delask" data-id="${esc(mc.id)}">${label || "Delete MC…"}</button></div>`;
  }
  function who(r) {
    return `<span class="muted">Action for ${r}</span>`;
  }
  function nextStep(mc) {
    const ro = readOnly ? "disabled" : "";
    const id = esc(mc.id);
    const box = (title, body) =>
      `<section class="card next stack st-${esc(mc.status)}"><div class="eyebrow">Next step</div><h3>${title}</h3>${body}</section>`;
    switch (mc.status) {
      case "submitted_comaei":
        if (!isAdmin())
          return box(
            "Waiting for CoMAEi to check the DCI MC",
            who("CoMAEi / Admin"),
          );
        return box(
          "Check the DCI MC",
          `<p class="muted" style="margin:0">Accept it if complete, or return it to the faculty with what is missing.</p>
      <form data-form="receive" data-id="${id}" class="row"><button class="primary" ${ro}>Accept DCI MC</button></form>
      <form data-form="return" data-id="${id}" class="stack"><label class="field"><span>Return comment (required): what is incomplete?</span><textarea id="ret_c"></textarea></label><div class="err" id="ret_err"></div><div><button class="danger" ${ro}>Return to faculty</button></div></form>`,
        );
      case "returned_to_faculty": {
        const last = (mc.returns || []).slice(-1)[0];
        const canUp = ["tda", "coordinator", "developer", "admin"].includes(
          role,
        );
        return box(
          "Correct and upload the DCI MC again",
          `<div class="notice bad">${esc(last && last.comment)}</div>${canUp ? `<form data-form="reupload" data-id="${id}" class="stack"><label class="field"><span>Corrected DCI MC file</span><input id="ru_file" type="file"></label><div><button class="primary" ${ro}>Resubmit to CoMAEi</button></div></form>` : who("the uploader (TDA, developer or Innovation Coordinator)")}`,
        );
      }
      case "received":
        if (!isAdmin())
          return box(
            "Waiting for CoMAEi to assign the developer and components",
            who("CoMAEi / Admin"),
          );
        ui.comps =
          ui.comps && ui.compsFor === mc.id
            ? ui.comps
            : [
                { label: "Video", target: 2 },
                { label: "", target: 1 },
              ];
        ui.compsFor = mc.id;
        return box(
          "Assign developer and set up components",
          `<form data-form="assign" data-id="${id}" class="stack">
      <label class="field"><span>Developer</span><input id="as_dev" list="devlist2" value="${esc(mc.developer || "")}"><datalist id="devlist2">${usersWith(
        "developer",
      )
        .map((u) => `<option value="${esc(u.name)}">`)
        .join("")}</datalist></label>
      <div class="eyebrow">Components (label and planned quantity)</div>
      ${ui.comps.map((c, i) => `<div class="row"><input id="cl_${i}" placeholder="e.g. Video, Quiz, Notes" value="${esc(c.label)}" style="flex:1 1 200px"><input id="ct_${i}" type="number" min="1" value="${+c.target || 1}" style="width:90px" aria-label="Target count"><button type="button" class="small" data-act="comprm" data-i="${i}">Remove</button></div>`).join("")}
      <div><button type="button" class="small" data-act="compadd">Add component</button></div>
      <div class="err" id="as_err"></div><div><button class="primary" ${ro}>Start development</button></div></form>`,
        );
      case "in_development": {
        const r = curRound(mc);
        const rework = r && r.outcome === "rework";
        let b = "";
        if (rework) {
          b += `<div class="notice">Returned for correction after audit round ${r.n}. See the champions' not-met items below.</div>`;
        }
        if (isAdmin()) {
          b += `<form data-form="progress" data-id="${id}" class="stack"><div class="eyebrow">Log progress (absolute counts as reported)</div>
        ${(mc.components || []).map((c, i) => `<div class="row"><span style="flex:1 1 160px">${esc(c.label)}</span><span class="stepper"><button type="button" data-act="pgstep" data-t="pg_${i}" data-d="-1" aria-label="Less">−</button><input id="pg_${i}" type="number" min="0" value="${+c.current || 0}" aria-label="${esc(c.label)} done"><button type="button" data-act="pgstep" data-t="pg_${i}" data-d="1" aria-label="More">+</button></span><span class="muted">of ${+c.target}</span></div>`).join("")}
        <div class="row"><button class="primary" ${ro}>Save progress</button><span class="muted">New overall: <span class="preview" id="pg_prev">${pct(mc)}%</span></span></div></form>`;
        }
        if (!mc.completedAt && (isAdmin() || role === "developer"))
          b += `<form data-form="complete" data-id="${id}"><button ${ro}>Mark development complete${isAdmin() ? " (on developer's behalf)" : ""}</button></form>`;
        if (isAdmin() && !auditOn()) b += verifyForm(mc, ro);
        if (isAdmin() && auditOn()) {
          const prev = r ? r.champions || [] : [];
          const ok = pct(mc) >= 100;
          b += `<form data-form="audit" data-id="${id}" class="stack"><div class="eyebrow">Send to audit${r ? ` · round ${r.n + 1}` : ""}</div>
        ${[1, 2]
          .map((s) => {
            const c = prev.find((x) => x.slot === s) || {};
            return `<div class="row"><strong style="width:95px">Champion ${s}</strong><input id="ch${s}_n" list="chlist" placeholder="Name" value="${esc(c.name || "")}" style="flex:1 1 160px"><input id="ch${s}_f" placeholder="Faculty" value="${esc(c.faculty || "")}" style="flex:1 1 140px"></div>`;
          })
          .join("")}
        ${(() => {
          const sm = matSummary(mc);
          return sm.total && sm.ok < sm.total
            ? `<div class="notice">Only ${sm.ok} of ${sm.total} course materials are checked as available.</div>`
            : "";
        })()}
        <datalist id="chlist">${usersWith("champion")
          .map((u) => `<option value="${esc(u.name)}">`)
          .join("")}</datalist>
        ${ok ? "" : `<label class="row" style="gap:6px"><input type="checkbox" id="au_force" style="width:auto"> Progress is ${pct(mc)}%. CoMAEi decides it is ready anyway.</label>`}
        <div class="err" id="au_err"></div><div><button class="primary" ${ro}>Send to audit</button></div></form>`;
        }
        if (!b)
          b = `<p class="muted" style="margin:0">Development is under way. CoMAEi logs progress as the developer reports it.</p>`;
        return box(
          rework ? "Rework, then send for a new audit round" : "Develop the MC",
          b,
        );
      }
      case "in_audit": {
        const r = curRound(mc);
        const subs = r.submissions || {};
        const done = [1, 2].filter((s) => subs[s]);
        let b = `<p class="muted" style="margin:0">Round ${r.n} · ${done.length} of 2 champions submitted.</p>`;
        if (!auditOn()) {
          b =
            `<div class="notice">The audit stage is on hold. ${isAdmin() ? "This MC was sent to audit before it was paused. You can verify the materials and submit it straight to JK MOOC/MC." : "CoMAEi will verify the materials and submit it to JK MOOC/MC."}</div>` +
            (isAdmin() ? verifyForm(mc, ro) : "");
          return box("Audit on hold", b);
        }
        if (r.outcome === "needs_rework" && isAdmin())
          b += `<div class="notice">At least one champion asked for corrections.</div><form data-form="rework" data-id="${esc(mc.id)}"><button class="primary" ${ro}>Return to developer for rework</button></form>`;
        if (role === "champion") {
          const mine = (r.champions || [])
            .filter((c) => c.user === me.username)
            .map((c) => c.slot);
          const open = (
            mine.length
              ? mine
              : [1, 2].filter(
                  (s) =>
                    !(r.champions || []).find((c) => c.slot === s && c.user),
                )
          ).filter((s) => !subs[s]);
          b += open.length
            ? auditForm(mc, r, open)
            : `<p>Both champions have submitted.</p>`;
        } else if (isAdmin()) {
          b += `<details><summary>Replace a champion</summary><form data-form="replace" data-id="${esc(mc.id)}" class="stack"><div class="row"><select id="rp_s" style="width:auto">${[
            1, 2,
          ]
            .filter((s) => !subs[s])
            .map((s) => `<option value="${s}">Champion ${s}</option>`)
            .join(
              "",
            )}</select><input id="rp_n" list="chlist" placeholder="New champion name" style="flex:1 1 160px"><input id="rp_f" placeholder="Faculty" style="flex:1 1 140px"></div><div><button ${ro}>Replace</button></div></form></details>`;
        } else b += who("the two champions");
        if (isAdmin()) {
          const missing = (r.champions || []).filter((c) => !c.user);
          if (missing.length)
            b += `<div class="notice">${missing.map((c) => "Champion " + c.slot).join(" and ")} ${missing.length > 1 ? "are" : "is"} not linked to a user account, so they can't sign in to see this MC. Replace them with a name from the Users list.</div>`;
        }
        return box("Champion audit by checklist", b);
      }
      case "pending_jk_approval":
        if (!isAdmin())
          return box(
            "Waiting for the Mesyuarat JK MOOC/MC UniSZA decision",
            who("CoMAEi / Admin"),
          );
        return box(
          "Record the JK MOOC/MC decision",
          `<form data-form="approval" data-id="${esc(mc.id)}" class="stack"><div class="grid2"><label class="field"><span>Meeting date</span><input id="jk_d" type="date"></label><label class="field"><span>Decision</span><select id="jk_dec"><option>Approved</option><option>Approved with amendments</option><option>Not approved</option></select></label></div><label class="field"><span>Approval letter</span><input id="jk_f" type="file"></label><div class="err" id="jk_err"></div><div><button class="primary" ${ro}>Record decision</button></div></form>`,
        );
      case "withdrawn":
        return box(
          "Withdrawn",
          `<div class="notice">${esc(mc.withdrawReason || "")}</div><p class="muted" style="margin:0">Withdrawn ${fmt(mc.withdrawnAt)} by ${esc(mc.withdrawnBy || "")}, at stage "${esc(STATUS_LABEL[mc.withdrawnFrom] || "")}".</p>`,
        );
      case "offered":
        return box(
          "Offered",
          `<p style="margin:0">This MC is offered. No further steps.</p>`,
        );
    }
    return "";
  }
  function frozenItems(r) {
    return r.checklist || [];
  }
  function auditForm(mc, r, open) {
    const items = frozenItems(r);
    let sec = "";
    if (isBr(r))
      return `<form data-form="submitaudit" data-id="${esc(mc.id)}" class="stack">
  <label class="field" ${open.length === 1 ? "hidden" : ""}><span>You are submitting as</span><select id="sa_slot" style="width:auto">${open.map((s) => `<option value="${s}">Champion ${s}</option>`).join("")}</select></label>
  <div class="notice info stack" style="gap:4px"><strong>BR04 Quality Stage 1 Appraisal · 6-point scale</strong><span class="tp"><b class="v-not_met">1 Fundamental error · 2 Major error</b> = Major correction (re-checked by reviewer) &nbsp; <b class="v-mid">3 Noticeable errors · 4 Minor polish</b> = Minor correction (developer remediates) &nbsp; <b class="v-met">5 High quality · 6 Exceptional</b> = Pass to proceed. A comment is needed for any rating of 4 or below, or Not done.</span></div>
  <label class="field" style="max-width:420px"><span>Your field of expertise</span><input id="sa_exp"></label>
  <div>${items
    .map((it) => {
      const head =
        it.section !== sec
          ? ((sec = it.section), `<div class="sec">${esc(it.section)}</div>`)
          : "";
      return (
        head +
        `<div class="chk"><div>${esc(it.text)}</div><div class="opts lik">${["1", "2", "3", "4", "5", "6", "nd"].map((k) => `<label class="${brCls(k)}" title="${esc(LIK[k])}"><input type="radio" name="a_${esc(it.id)}" id="a_${esc(it.id)}_${k}" value="${k}">${k === "nd" ? "Not done" : k}</label>`).join("")}</div><textarea id="c_${esc(it.id)}" placeholder="Comment (required for 4 or below, or Not done)"></textarea></div>`
      );
    })
    .join("")}</div>
  <div class="notice" id="sa_dec">Decision so far: rate every item to see the decision.</div>
  <label class="field"><span>Overall feedback (required for a correction decision)</span><textarea id="sa_fb"></textarea></label>
  <div class="err" id="sa_err"></div><div><button class="primary" ${readOnly ? "disabled" : ""}>Submit appraisal</button></div></form>`;
    return `<form data-form="submitaudit" data-id="${esc(mc.id)}" class="stack">
  <label class="field" ${open.length === 1 ? "hidden" : ""}><span>You are submitting as</span><select id="sa_slot" style="width:auto">${open.map((s) => `<option value="${s}">Champion ${s}</option>`).join("")}</select></label>
  <div>${
    items
      .map((it) => {
        const head =
          it.section !== sec
            ? ((sec = it.section), `<div class="sec">${esc(it.section)}</div>`)
            : "";
        return (
          head +
          `<div class="chk"><div>${esc(it.text)}</div><div class="opts">${Object.entries(
            ANS,
          )
            .map(
              ([k, v]) =>
                `<label><input type="radio" name="a_${esc(it.id)}" id="a_${esc(it.id)}_${k}" value="${k}">${v}</label>`,
            )
            .join(
              "",
            )}</div><textarea id="c_${esc(it.id)}" placeholder="Comment (required if not met)"></textarea></div>`
        );
      })
      .join("") || "<p class='muted'>This round has no checklist items.</p>"
  }</div>
  <div class="field"><span>Verdict</span><div class="row">${Object.entries(
    VERDICT,
  )
    .map(
      ([k, v]) =>
        `<label class="row" style="gap:4px"><input type="radio" name="verdict" id="vd_${k}" value="${k}" style="width:auto">${v}</label>`,
    )
    .join("")}</div></div>
  <label class="field"><span>Overall feedback (required unless approving)</span><textarea id="sa_fb"></textarea></label>
  <div class="err" id="sa_err"></div><div><button class="primary" ${readOnly ? "disabled" : ""}>Submit audit</button></div></form>`;
  }
  function auditHistory(mc) {
    return `<section class="card stack"><h3>Audit rounds</h3>${mc.audit
      .slice()
      .reverse()
      .map((r) => {
        const subs = r.submissions || {};
        return `<details ${r === curRound(mc) ? "open" : ""}><summary>Round ${r.n} · started ${fmtD(r.startedAt)} · ${isBr(r) ? "BR04 appraisal" : "checklist"} v${r.checklistVersion || "?"}${r.outcome === "approved" ? " · both approved" : r.outcome === "rework" || r.outcome === "needs_rework" ? " · corrections requested" : ""}</summary>
    ${(r.replaced || []).length && canSeeNames() ? `<p class="muted">Replaced: ${r.replaced.map((x) => esc(x.name) + " (Champion " + x.slot + ", " + fmtD(x.replacedAt) + ")").join(", ")}</p>` : ""}
    <div class="grid2" style="margin-top:8px">${[1, 2]
      .map((s) => {
        const sub = subs[s];
        if (!sub)
          return `<div class="card"><strong>${esc(champLabel(r, s))}</strong><p class="muted">Not submitted yet.</p></div>`;
        let sec = "";
        return `<div class="card stack"><div><strong>${esc(champLabel(r, s))}</strong><div class="muted">${fmt(sub.at)}</div></div><div>${isBr(r) ? "BR04 decision" : "Verdict"}: <strong>${esc(VERDICT[sub.verdict])}</strong>${isBr(r) && sub.expertise ? `<div class="tp">Field of expertise: ${esc(sub.expertise)}</div>` : ""}</div>${sub.feedback ? `<div class="notice">${esc(sub.feedback)}</div>` : ""}
      <div>${frozenItems(r)
        .map((it) => {
          const a = (sub.answers || {})[it.id] || {};
          const head =
            it.section !== sec
              ? ((sec = it.section),
                `<div class="sec">${esc(it.section)}</div>`)
              : "";
          return (
            head +
            `<div style="padding:4px 0;border-bottom:1px solid var(--line)"><span class="${isBr(r) ? brCls(a.v) : "v-" + esc(a.v)}">${esc(ansLabel(r, a))}</span> · ${esc(it.text)}${a.c ? `<div class="muted">${esc(a.c)}</div>` : ""}</div>`
          );
        })
        .join("")}</div></div>`;
      })
      .join("")}</div></details>`;
      })
      .join("")}</section>`;
  }

  /* ---------- checklist ---------- */
  function viewChecklist() {
    const items = (checklist.items || [])
      .slice()
      .sort((a, b) => a.order - b.order);
    const ed = isAdmin() && !readOnly;
    let sec = "";
    return `<section class="card stack" style="max-width:860px"><div><div class="eyebrow">Version ${checklist.version || 0}${checklist.updatedAt ? " · updated " + fmtD(checklist.updatedAt) : ""}</div><h2>Review checklist</h2>
  <p class="muted">Champions complete this checklist in each audit round. The version in force when a round starts is frozen for that round, so edits here only affect new rounds.</p></div>
  <div class="notice ${auditOn() ? "good" : "bad"} row" style="justify-content:space-between"><span><strong>Champion audit stage: ${auditOn() ? "ON" : "ON HOLD"}.</strong> ${auditOn() ? "MCs go from development to the champions' review, then to JK MOOC/MC." : "MCs skip the champions. CoMAEi verifies that all materials are available, then submits straight to JK MOOC/MC. The checklist below is kept for when the audit is switched on."}</span>${ed ? `<button class="small ${auditOn() ? "" : "primary"}" data-act="toggleaudit">${auditOn() ? "Put audit on hold" : "Switch audit on"}</button>` : ""}</div>
  <div class="notice ${checklist.mode === "br04" ? "good" : "info"} row" style="justify-content:space-between"><span>${checklist.mode === "br04" ? "<strong>Format: BR04 Quality Appraisal.</strong> Champions rate each item 1 to 6 or Not done, and the decision is worked out automatically." : "<strong>Format: simple checklist.</strong> Champions mark each item Met, Not met or Not applicable, and choose a verdict."}</span>
    ${ed ? `<span class="row" style="gap:6px">${checklist.mode !== "br04" ? `<button class="small primary" data-act="loadbr04">${ui.br04Ask ? "Click again to replace the items" : "Use BR04 Quality Appraisal"}</button>` : `<button class="small" data-act="loadbr04">${ui.br04Ask ? "Click again to reset to BR04 items" : "Reset to BR04 items"}</button><button class="small" data-act="modesimple">Switch to simple checklist</button>`}</span>` : ""}</div>
  ${ed ? "" : `<div class="notice info">Only CoMAEi / Admin can edit the checklist.</div>`}
  <div>${
    items
      .map((it, i) => {
        const head =
          it.section !== sec
            ? ((sec = it.section), `<div class="sec">${esc(it.section)}</div>`)
            : "";
        return (
          head +
          (ui.editItem === it.id && ed
            ? `<form data-form="itemedit" data-iid="${esc(it.id)}" class="row" style="padding:6px 0"><input id="ie_s" value="${esc(it.section)}" style="width:140px"><input id="ie_t" value="${esc(it.text)}" style="flex:1 1 240px"><button class="small primary">Save</button><button type="button" class="small" data-act="itemcancel">Cancel</button></form>`
            : `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line);${it.active ? "" : "opacity:.55"}"><span style="flex:1 1 240px;min-width:0">${esc(it.text)}${it.active ? "" : " <span class='pill s-returned_to_faculty'>Deactivated</span>"}</span>${ed ? `<span class="row" style="gap:4px"><button class="small" data-act="itemup" data-iid="${esc(it.id)}" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button><button class="small" data-act="itemdown" data-iid="${esc(it.id)}" ${i === items.length - 1 ? "disabled" : ""} aria-label="Move down">↓</button><button class="small" data-act="itemedit" data-iid="${esc(it.id)}">Edit</button><button class="small" data-act="itemtoggle" data-iid="${esc(it.id)}">${it.active ? "Deactivate" : "Activate"}</button></span>` : ""}</div>`)
        );
      })
      .join("") ||
    "<p class='muted'>No items yet. Add the first checklist item below.</p>"
  }</div>
  ${ed ? `<form data-form="itemadd" class="row"><input id="ia_s" placeholder="Section (e.g. Content)" list="seclist" style="width:180px"><datalist id="seclist">${[...new Set(items.map((i) => i.section))].map((s) => `<option value="${esc(s)}">`).join("")}</datalist><input id="ia_t" placeholder="Checklist item" style="flex:1 1 260px"><button class="primary">Add item</button></form>` : ""}
  </section>`;
  }
  async function saveChecklist(items, mode) {
    checklist = {
      items,
      mode: mode || checklist.mode || "simple",
      version: (checklist.version || 0) + 1,
      updatedAt: now(),
      updatedBy: actor(),
    };
    render();
    const { error } = await sb
      .from("config")
      .upsert({ key: "checklist", data: checklist, updated_at: now() });
    if (error) saveFail(error, "the checklist");
  }

  /* ---------- outbox ---------- */
  function viewOutbox() {
    const all = visibleMCs();
    const due = all.filter(reminderDue);
    const em = [];
    all.forEach((m) =>
      (m.emails || []).forEach((e) => em.push({ ...e, mc: m })),
    );
    em.sort((a, b) => b.at.localeCompare(a.at));
    return `<section class="card stack"><h2>Weekly progress reminders due</h2>
  <p class="muted">MCs in development with no progress logged in the last 7 days. Each reminder repeats at most once every 7 days until progress is updated.</p>
  ${due.length ? `<div class="tablewrap"><table><thead><tr><th>MC</th><th>Developer</th><th>Progress</th><th>Last update</th><th></th></tr></thead><tbody>${due.map((m) => `<tr><td><a href="#mc-${esc(m.id)}">${esc(m.title)}</a></td><td>${esc(m.developer)}</td><td class="mono">${pct(m)}%</td><td>${fmtD(lastActivity(m))}</td><td>${isAdmin() && !readOnly ? `<button class="small" data-act="remind" data-id="${esc(m.id)}">Record reminder sent</button>` : ""}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">No reminders due.</p>`}
  </section>
  <section class="card stack"><h2>Email log <span class="muted mono">${em.length}</span></h2>
  <p class="muted">Every notification the workflow sends, with recipients and time. In this version emails are recorded here, not sent.</p>
  ${
    em.length
      ? `<div class="timeline">${em
          .slice(0, 200)
          .map(
            (e) =>
              `<div class="tl"><span class="muted">${fmt(e.at)}</span><span><strong>${esc(e.subject)}</strong> · <a href="#mc-${esc(e.mc.id)}">${esc(e.mc.title)}</a><br>To: ${esc(e.to)}</span></div>`,
          )
          .join("")}</div>`
      : `<p class="muted">No emails yet.</p>`
  }</section>`;
  }

  /* ---------- actions ---------- */
  const val = (id) => {
    const e = document.getElementById(id);
    return e ? e.value.trim() : "";
  };
  const setErr = (id, m) => {
    const e = document.getElementById(id);
    if (e) e.textContent = m;
    return false;
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-act]");
    if (!t) return;
    const a = t.dataset.act;
    if (a === "file") {
      e.preventDefault();
      openFile(t.dataset.path);
      return;
    }
    if (a === "open") {
      location.hash = "mc-" + t.dataset.id;
      return;
    }
    if (a === "fstage") {
      filter.status = filter.status === t.dataset.k ? "" : t.dataset.k;
      render();
      return;
    }
    if (a === "savecredit") {
      const mc = clone(mcs[t.dataset.id]);
      const v = val("cr_" + mc.id);
      mc.credit = v === "" ? null : +v;
      logH(mc, "Total credit set to " + (v || "—"));
      saveMC(mc);
      toast("Credit saved");
      return;
    }
    if (a === "letter") {
      const mc = mcs[t.dataset.id];
      if (!mc || !canView(mc) || !mc.approval) return;
      const o = t.textContent;
      t.disabled = true;
      t.textContent = "Preparing…";
      approvalLetter(mc)
        .catch(() =>
          toast(
            "The PDF library couldn't load. Check your connection and try again.",
          ),
        )
        .finally(() => {
          t.disabled = false;
          t.textContent = o;
        });
      return;
    }
    if (a === "exp") {
      const ids = t.dataset.all ? ui.lastRows || [] : [t.dataset.id];
      const list = ids.map((i) => mcs[i]).filter((m) => m && canView(m));
      if (list.length) exportRecords(list, t.dataset.f, t);
      return;
    }
    if (a === "logout") {
      me = null;
      session = "";
      ui = {};
      mcs = {};
      users = {};
      savedIds = new Set();
      loaded = false;
      unsubscribe();
      sb.auth.signOut().finally(render);
      render();
      return;
    }
    if (a === "loginback") {
      const was = ui.login && ui.login.setFor;
      ui.login = null;
      if (was) sb.auth.signOut();
      render();
      return;
    }
    if (a === "register") {
      ui.login = { register: true };
      render();
      return;
    }
    if (a === "uapprove" || a === "ureject") {
      const u = { ...users[t.dataset.u] };
      if (!u.username) return;
      u.pending = false;
      u.reviewedBy = actor();
      u.reviewedAt = now();
      if (a === "uapprove") {
        u.active = true;
        u.rejected = false;
      } else {
        u.active = false;
        u.rejected = true;
      }
      saveUser(u).then((ok) => {
        if (ok)
          toast(
            a === "uapprove" ? u.name + " approved" : "Registration rejected",
            a === "uapprove" ? "good" : "",
          );
      });
      return;
    }
    if (a === "useredit") {
      ui.editUser = t.dataset.u;
      render();
      return;
    }
    if (a === "usercancel") {
      ui.editUser = null;
      render();
      return;
    }
    if (a === "userreset") {
      if (ui.resetAsk !== t.dataset.u) {
        ui.resetAsk = t.dataset.u;
        t.textContent = "Click again to confirm";
        return;
      }
      ui.resetAsk = null;
      sb.rpc("admin_reset_password", { p_email: t.dataset.u }).then(
        ({ error }) => {
          if (error) saveFail(error, "the password reset");
          else {
            toast(
              "Password reset to 123456. They choose a new one at next sign-in.",
            );
            scheduleReload();
          }
        },
      );
      return;
    }
    if (a === "view") {
      ui.view = t.dataset.v;
      ls.set("mct_view", ui.view);
      render();
      return;
    }
    if (a === "ffac") {
      filter.faculty = filter.faculty === t.dataset.f ? "" : t.dataset.f;
      render();
      return;
    }
    if (a === "pgstep") {
      const el = document.getElementById(t.dataset.t);
      if (el) {
        el.value = Math.max(0, (parseInt(el.value, 10) || 0) + +t.dataset.d);
        previewPg();
      }
      return;
    }
    if (a === "xrecheck") {
      ui.recheck = t.dataset.m;
      render();
      return;
    }
    if (a === "matrelink") {
      ui.relink = t.dataset.m;
      render();
      return;
    }
    if (a && a.startsWith("mat")) {
      matAction(a, t);
      return;
    }
    if (a === "fclear") {
      filter = { status: "", faculty: "", q: "" };
      render();
      return;
    }
    if (a === "delask") {
      confirmDelete = t.dataset.id;
      render();
      return;
    }
    if (a === "delcancel") {
      confirmDelete = null;
      render();
      return;
    }
    if (a === "coedit") {
      ui.coEdit = t.dataset.id;
      render();
      return;
    }
    if (a === "cocancel") {
      ui.coEdit = null;
      render();
      return;
    }
    if (a === "cosave") {
      const mc = clone(mcs[t.dataset.id]);
      if (!canEditCo(mc)) return;
      mc.coDevelopers = parseCoDevs(val("co_" + mc.id));
      ui.coEdit = null;
      logH(mc, "Other developers updated: " + (coDevText(mc) || "none"));
      saveMC(mc);
      toast("Developers saved");
      return;
    }
    if (a === "wdask") {
      ui.wd = t.dataset.id;
      render();
      return;
    }
    if (a === "wdcancel") {
      ui.wd = null;
      render();
      return;
    }
    if (a === "restore") {
      const mc = clone(mcs[t.dataset.id]);
      const to = mc.withdrawnFrom || "received";
      setStatus(mc, to, "Restored by CoMAEi after withdrawal");
      mc.withdrawnFrom = null;
      saveMC(mc);
      toast("MC restored");
      return;
    }
    if (a === "del") {
      const id = t.dataset.id;
      const mc = mcs[id];
      if (!mc || !(isAdmin() || (isOwner(mc) && EARLY.includes(mc.status)))) {
        toast("You can't delete this MC.");
        return;
      }
      confirmDelete = null;
      delete mcs[id];
      location.hash = "dashboard";
      render();
      const ids = [
        mc && mc.dci && mc.dci.path,
        mc && mc.approval && mc.approval.letter && mc.approval.letter.path,
        ...((mc && mc.materials) || []).map((x) => x.link && x.link.path),
      ].filter(Boolean);
      (chains[id] || Promise.resolve())
        .then(async () => {
          const { data, error } = await sb
            .from("mcs")
            .delete()
            .eq("id", id)
            .select("id");
          if (error || !data || !data.length) throw error || { code: "42501" };
          savedIds.delete(id);
          if (ids.length)
            await sb.storage
              .from("mc-files")
              .remove(ids)
              .catch(() => {});
          toast("MC deleted");
        })
        .catch((e) => {
          mcs[id] = mc;
          saveFail(e, "the deletion");
          render();
        });
      return;
    }
    if (a === "compadd") {
      readComps();
      ui.comps.push({ label: "", target: 1 });
      render();
      return;
    }
    if (a === "comprm") {
      readComps();
      ui.comps.splice(+t.dataset.i, 1);
      if (!ui.comps.length) ui.comps.push({ label: "", target: 1 });
      render();
      return;
    }
    if (a === "remind") {
      const mc = clone(mcs[t.dataset.id]);
      mc.lastReminderAt = now();
      email(
        mc,
        `${mc.developer} (developer), faculty TDA, CoMAEi (cc)`,
        `Reminder: no progress update for 7 days · ${mc.title}`,
        `Current progress ${pct(mc)}%. Last update ${fmtD(lastActivity(mc))}.`,
      );
      logH(mc, "Weekly progress reminder sent");
      saveMC(mc);
      toast("Reminder recorded");
      return;
    }
    const items = (checklist.items || [])
      .slice()
      .sort((x, y) => x.order - y.order);
    const idx = items.findIndex((i) => i.id === t.dataset.iid);
    if (a === "itemedit") {
      ui.editItem = t.dataset.iid;
      render();
      return;
    }
    if (a === "toggleaudit") {
      if (!isAdmin()) return;
      const n = {
        ...settings,
        auditEnabled: !auditOn(),
        updatedAt: now(),
        updatedBy: actor(),
      };
      settings = n;
      render();
      sb.from("config")
        .upsert({ key: "settings", data: n, updated_at: now() })
        .then(({ error }) => {
          if (error) saveFail(error, "the setting");
          else
            toast(
              n.auditEnabled
                ? "Audit stage switched on"
                : "Audit stage on hold",
            );
        });
      return;
    }
    if (a === "loadbr04") {
      if (!ui.br04Ask) {
        ui.br04Ask = true;
        render();
        return;
      }
      ui.br04Ask = false;
      saveChecklist(br04Items(), "br04");
      toast("BR04 Quality Appraisal items loaded", "good");
      return;
    }
    if (a === "modesimple") {
      saveChecklist(items, "simple");
      toast("Switched to the simple checklist");
      return;
    }
    if (a === "itemcancel") {
      ui.editItem = null;
      render();
      return;
    }
    if (a === "itemtoggle" && idx >= 0) {
      items[idx] = { ...items[idx], active: !items[idx].active };
      saveChecklist(items);
      return;
    }
    if ((a === "itemup" || a === "itemdown") && idx >= 0) {
      const j = a === "itemup" ? idx - 1 : idx + 1;
      if (j < 0 || j >= items.length) return;
      [items[idx], items[j]] = [items[j], items[idx]];
      items.forEach((it, k) => (it.order = k));
      saveChecklist(items);
      return;
    }
  });
  function matAction(a, t) {
    if (readOnly) {
      toast("You can't change records on this link.");
      return;
    }
    const mc = clone(mcs[t.dataset.id]);
    if (!mc) return;
    mc.materials = mc.materials || [];
    const m = mc.materials.find((x) => x.id === t.dataset.m);
    if (a === "matimpcancel") {
      ui.imp = null;
      render();
      return;
    }
    if (a === "matimport") {
      if (!ui.imp || ui.imp.mc !== mc.id) return;
      if (ui.imp.credit != null && mc.credit == null) {
        mc.credit = ui.imp.credit;
        logH(mc, "Total credit set from BR01: " + ui.imp.credit);
      }
      const its = ui.imp.items.map((i) => ({
        id: rid(),
        ...i,
        link: null,
        check: null,
        addedBy: actor(),
        addedAt: now(),
      }));
      mc.materials.push(...its);
      logH(
        mc,
        `Course mapping imported from ${ui.imp.file}: ${its.length} items`,
      );
      ui.imp = null;
      saveMC(mc);
      toast(`${its.length} items added by topic`, "good");
      return;
    }
    if (a === "matadd") {
      const kind = val("ma_k"),
        topic = val("ma_t"),
        module = val("ma_mod"),
        detail = val("ma_d");
      const lines = val("ma_n")
        .split(/\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (!lines.length)
        return setErr("ma_err", "Type at least one item name.");
      if (!topic)
        return setErr("ma_err", "Enter the topic this item belongs to.");
      const prev = mc.materials.find((x) => x.module === module && x.mlo);
      lines.forEach((nm) =>
        mc.materials.push({
          id: rid(),
          kind,
          module,
          mlo: prev ? prev.mlo : "",
          topic,
          title: nm,
          detail,
          link: null,
          check: null,
          addedBy: actor(),
          addedAt: now(),
        }),
      );
      logH(
        mc,
        `${lines.length} item${lines.length > 1 ? "s" : ""} added to topic ${topic}`,
      );
      const el = document.getElementById("ma_n");
      if (el) el.value = "";
      saveMC(mc);
      toast("Added to topic");
      return;
    }
    if (!m) return;
    if (a === "matdel") {
      mc.materials = mc.materials.filter((x) => x.id !== m.id);
      logH(mc, `Material removed: ${m.title}`);
      saveMC(mc);
      return;
    }
    if (a === "matlink") {
      const raw = val("ml_" + m.id);
      const u = normUrl(raw);
      if (u === null) {
        toast("Use a secure link that starts with https://");
        return;
      }
      if (!u) {
        toast("Paste a link first");
        return;
      }
      {
        const el = document.getElementById("ml_" + m.id);
        if (el) el.value = "";
      }
      m.link = { url: u, name: "", by: actor(), at: now() };
      m.check = null;
      ui.relink = null;
      logH(mc, `Link submitted for ${m.title}`);
      email(
        mc,
        "CoMAEi",
        `Material link submitted · ${m.title} · ${mc.title}`,
        u,
      );
      saveMC(mc);
      toast("Link submitted for checking");
      return;
    }
    if (a === "matok") {
      ui.recheck = null;
      m.check = {
        status: "available",
        comment: val("mc_" + m.id),
        by: actor(),
        at: now(),
      };
      logH(mc, `Material checked, available: ${m.title}`);
      saveMC(mc);
      const sm = matSummary(mc);
      if (sm.ok === sm.total) {
        setTimeout(confetti, 50);
        toast("🎉 All materials available", "good");
      } else toast("Marked available");
      return;
    }
    if (a === "matbad") {
      const c = val("mc_" + m.id);
      if (!c) {
        toast("Write what is missing before marking it not available.");
        const el = document.getElementById("mc_" + m.id);
        if (el) el.focus();
        return;
      }
      ui.recheck = null;
      m.check = { status: "missing", comment: c, by: actor(), at: now() };
      logH(mc, `Material not available: ${m.title}`);
      email(
        mc,
        `${mc.developer} (developer)`,
        `Material not available · ${m.title} · ${mc.title}`,
        c,
      );
      saveMC(mc);
      toast("Marked not available. Developer notified.");
      return;
    }
  }
  document.addEventListener("change", async (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.import) return;
    const f = el.files && el.files[0];
    if (!f) return;
    const mcId = el.dataset.import;
    ui.imp = {
      mc: mcId,
      file: f.name,
      items: [],
      error: null,
      existing: (mcs[mcId].materials || []).length,
    };
    toast("Reading the course mapping…");
    try {
      await loadXLSX();
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
      ui.imp.items = parseMapping(wb);
      ui.imp.credit = readCredit(wb);
    } catch (err) {
      ui.imp.error =
        err && err.message === "load"
          ? "The Excel reader couldn't load. Check your connection and try again."
          : (err && err.message) || "This file couldn't be read.";
    }
    render();
  });
  document.addEventListener("change", async (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.matfile) return;
    const mc = clone(mcs[el.dataset.id]);
    if (!mc) return;
    const m = (mc.materials || []).find((x) => x.id === el.dataset.matfile);
    if (!m) return;
    toast("Uploading…");
    const f = await uploadFile(el);
    if (!f || !f.path) {
      toast("Upload didn't work. Share a link instead.");
      return;
    }
    m.link = { url: null, path: f.path, name: f.name, by: actor(), at: now() };
    m.check = null;
    logH(mc, `File uploaded for ${m.title}`);
    email(mc, "CoMAEi", `Material uploaded · ${m.title} · ${mc.title}`, f.name);
    saveMC(mc);
    toast("File uploaded for checking");
  });
  document.addEventListener("change", (e) => {
    const f =
      e.target.closest && e.target.closest('form[data-form="submitaudit"]');
    if (!f) return;
    const box = document.getElementById("sa_dec");
    if (!box) return;
    const mc = mcs[f.dataset.id];
    const r = mc && curRound(mc);
    if (!isBr(r)) return;
    const ans = {};
    let miss = 0;
    frozenItems(r).forEach((it) => {
      const sel = f.querySelector(
        `input[name="a_${CSS.escape(it.id)}"]:checked`,
      );
      if (sel) ans[it.id] = { v: sel.value };
      else miss++;
    });
    const dec = brDecision(ans);
    box.className =
      "notice " +
      (dec === "approve" ? "good" : dec === "major_correction" ? "bad" : "");
    box.textContent = miss
      ? `Decision so far: ${VERDICT[dec]} (${miss} item${miss > 1 ? "s" : ""} still to rate)`
      : `Decision: ${VERDICT[dec]}`;
  });
  document.addEventListener(
    "toggle",
    (e) => {
      if (e.target.id === "ma_det") ui.matOpen = e.target.open;
    },
    true,
  );
  function readComps() {
    if (!ui.comps) return;
    ui.comps = ui.comps.map((c, i) => ({
      label: val("cl_" + i),
      target: +val("ct_" + i) || 1,
    }));
  }
  function previewPg() {
    const id = route().slice(3);
    const mc = mcs[id];
    const out = $("#pg_prev");
    if (!mc || !out) return;
    const c = (mc.components || []).map((x, i) => ({
      ...x,
      current: Math.max(0, parseInt(val("pg_" + i), 10) || 0),
    }));
    const p = pct({ components: c });
    out.textContent = p + "%";
  }
  function countUp() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    document.querySelectorAll(".stage .c[data-count]").forEach((el) => {
      const n = +el.dataset.count;
      const from = +(countUp.prev[el.parentElement.dataset.k] ?? 0);
      countUp.prev[el.parentElement.dataset.k] = n;
      if (from === n) return;
      const t0 = performance.now();
      (function f(t) {
        const k = Math.min(1, (t - t0) / 500);
        el.textContent = Math.round(
          from + (n - from) * (1 - Math.pow(1 - k, 3)),
        );
        if (k < 1) requestAnimationFrame(f);
      })(t0);
    });
  }
  countUp.prev = {};
  document.addEventListener("input", (e) => {
    if (/^pg_\d+$/.test(e.target.id)) previewPg();
    if (e.target.id === "fq") {
      filter.q = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const f = $("#fq");
      if (f) {
        f.focus();
        try {
          f.setSelectionRange(pos, pos);
        } catch (_) {}
      }
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "ffac") {
      filter.faculty = e.target.value;
      render();
    }
    if (
      e.target.id === "roleSel" &&
      me &&
      (me.roles || []).includes(e.target.value)
    ) {
      role = e.target.value;
      ls.set("mct_role_" + (me ? me.username : ""), role);
      render();
    }
    if (e.target.id === "n_type") toggleMeet();
  });
  function toggleMeet() {
    const t = document.getElementById("n_type");
    const on = t && t.value === "academic";
    ["n_meet_w", "n_meet_h"].forEach((id) => {
      const e = document.getElementById(id);
      if (e) e.hidden = !on;
    });
  }

  document.addEventListener("submit", async (e) => {
    const f = e.target.closest("form[data-form]");
    if (!f) return;
    e.preventDefault();
    const k = f.dataset.form;
    if (k === "login") {
      const em = val("li_u").toLowerCase(),
        pw = document.getElementById("li_p").value;
      if (!em || !pw) return setErr("li_err", "Enter your email and password.");
      const btn = f.querySelector("button");
      btn.disabled = true;
      try {
        const { error } = await sb.auth.signInWithPassword({
          email: em,
          password: pw,
        });
        if (error) {
          if (!/invalid login credentials/i.test(error.message || ""))
            return setErr("li_err", "Couldn't sign in: " + error.message);
          const { data: inv } = await sb.rpc("invite_check", { p_email: em });
          if (!inv)
            return setErr(
              "li_err",
              "Wrong email or password. Try again, register below, or ask CoMAEi to reset your password.",
            );
          if (pw !== "123456")
            return setErr(
              "li_err",
              "This is your first sign-in. Use the starting password 123456.",
            );
          const r = await sb.auth.signUp({ email: em, password: pw });
          if (r.error)
            return setErr("li_err", "Couldn't sign in: " + r.error.message);
          if (!r.data.session)
            return setErr(
              "li_err",
              'Your account was created but is waiting for email confirmation. CoMAEi needs to turn off "Confirm email" in Supabase (see the README).',
            );
        }
        ui.login = null;
        await afterAuth(false);
      } finally {
        if (document.body.contains(btn)) btn.disabled = false;
      }
      return;
    }
    if (k === "setpw") {
      const st = ui.login || {};
      const u = st.user;
      if (!u) return;
      const a1 = document.getElementById("sp_1").value,
        a2 = document.getElementById("sp_2").value;
      if (a1.length < 6) return setErr("sp_err", "Use at least 6 characters.");
      if (a1 !== a2) return setErr("sp_err", "The two passwords don't match.");
      if (a1 === "123456")
        return setErr("sp_err", "Choose a new password, not the starting one.");
      const { error } = await sb.auth.updateUser({ password: a1 });
      if (error)
        return setErr("sp_err", "Couldn't save the password: " + error.message);
      await sb.rpc("password_changed");
      u.mustChange = false;
      ui.login = null;
      await finishSignIn(u);
      toast("Password saved", "good");
      return;
    }
    if (k === "register") {
      const n = val("rg_n"),
        un = val("rg_u").toLowerCase(),
        fac = val("rg_f"),
        p1 = document.getElementById("rg_p1").value,
        p2 = document.getElementById("rg_p2").value;
      const roles = ["developer", "champion", "tda"].filter(
        (k) => document.getElementById("rg_" + k).checked,
      );
      if (!n) return setErr("rg_err", "Enter your full name.");
      if (!EMAIL_RE.test(un))
        return setErr("rg_err", "Enter a valid email address.");
      if (!roles.length) return setErr("rg_err", "Tick at least one role.");
      if (!fac) return setErr("rg_err", "Choose your faculty or PTj.");
      if (p1.length < 6)
        return setErr("rg_err", "Use a password of at least 6 characters.");
      if (p1 !== p2) return setErr("rg_err", "The two passwords don't match.");
      const { data: inv } = await sb.rpc("invite_check", { p_email: un });
      if (inv)
        return setErr(
          "rg_err",
          "This email is already pre-approved. Go back and sign in with it and the starting password 123456.",
        );
      const r = await sb.auth.signUp({
        email: un,
        password: p1,
        options: { data: { name: n, faculty: fac, roles } },
      });
      if (r.error)
        return setErr(
          "rg_err",
          /already|registered|exists/i.test(r.error.message)
            ? "This email already has an account. Go back and sign in."
            : "Couldn't register: " + r.error.message,
        );
      await sb.auth.signOut();
      ui.login = { registered: true };
      render();
      return;
    }
    if (k === "bootstrap") {
      if (hasUsers) return;
      const n = val("bs_n"),
        un = val("bs_u").toLowerCase(),
        pw = document.getElementById("bs_p").value;
      if (!n || !EMAIL_RE.test(un))
        return setErr("bs_err", "Enter your name and a valid email.");
      if (pw.length < 6) return setErr("bs_err", "Use at least 6 characters.");
      const r = await sb.auth.signUp({
        email: un,
        password: pw,
        options: { data: { name: n } },
      });
      if (r.error)
        return setErr(
          "bs_err",
          "Couldn't create the account: " + r.error.message,
        );
      if (!r.data.session)
        return setErr(
          "bs_err",
          'The account was created but needs email confirmation. Turn off "Confirm email" in Supabase (see the README), then sign in.',
        );
      hasUsers = true;
      await afterAuth(false);
      return;
    }
    if (!me) return;
    if (readOnly) {
      toast("You can't change records on this link.");
      return;
    }
    const mc =
      f.dataset.id && mcs[f.dataset.id] ? clone(mcs[f.dataset.id]) : null;
    const btn = f.querySelector("button:not([type=button])");
    try {
      if (btn) btn.disabled = true;
      if (k === "create") {
        const title = val("n_title"),
          fac = val("n_fac"),
          dev = val("n_dev"),
          type = val("n_type"),
          meet = val("n_meet");
        if (!title || !fac || !dev)
          return setErr(
            "n_err",
            "Enter the MC title, faculty and developer name.",
          );
        if (type === "academic" && !meet)
          return setErr(
            "n_err",
            "For an Academic MC, enter the date of the faculty academic meeting where it was presented.",
          );
        const du = findUserByName(dev, "developer");
        const file = await uploadFile(document.getElementById("n_file"));
        const m = {
          id: rid(),
          title,
          faculty: fac,
          developer: du ? du.name : dev,
          developerUser: du
            ? du.username
            : role === "developer" && me && normName(dev) === normName(me.name)
              ? me.username
              : null,
          coDevelopers: parseCoDevs(document.getElementById("n_co").value),
          mcType: type,
          credit: val("n_cr") === "" ? null : +val("n_cr"),
          facultyMeetingDate: type === "academic" ? meet : null,
          status: "submitted_comaei",
          dci: file,
          uploadedBy: me.name,
          uploadedUser: me.username,
          uploadedRole: role,
          uploadedAt: now(),
          components: [],
          progressLog: [],
          progress: 0,
          audit: [],
          returns: [],
          history: [],
          emails: [],
        };
        logH(m, "DCI MC uploaded", null, "submitted_comaei");
        email(
          m,
          "CoMAEi",
          `New DCI MC uploaded · ${title}`,
          `Uploaded by ${actor()} for ${fac}.`,
        );
        saveMC(m);
        location.hash = "mc-" + m.id;
        toast("Submitted to CoMAEi");
        return;
      }
      if (
        !mc &&
        !["useradd", "useredit", "itemadd", "itemedit", "bulkadd"].includes(k)
      )
        return;
      if (k === "receive") {
        setStatus(mc, "received", "DCI MC accepted by CoMAEi");
        email(
          mc,
          `${mc.uploadedBy} (uploader), faculty TDA, ${mc.developer} (developer)`,
          `DCI MC accepted · ${mc.title}`,
        );
        saveMC(mc);
        toast("Accepted");
        return;
      }
      if (k === "return") {
        const c = val("ret_c");
        if (!c)
          return setErr(
            "ret_err",
            "Write what is incomplete before returning the DCI MC.",
          );
        (mc.returns = mc.returns || []).push({
          comment: c,
          by: actor(),
          at: now(),
        });
        mc.returnComment = c;
        setStatus(mc, "returned_to_faculty", "Returned to faculty: incomplete");
        email(
          mc,
          `${mc.uploadedBy} (uploader)`,
          `DCI MC returned · ${mc.title}`,
          c,
        );
        saveMC(mc);
        toast("Returned to faculty");
        return;
      }
      if (k === "reupload") {
        const file = await uploadFile(document.getElementById("ru_file"));
        if (file) mc.dci = file;
        mc.uploadedBy = me.name;
        mc.uploadedUser = me.username;
        mc.uploadedRole = role;
        mc.uploadedAt = now();
        setStatus(mc, "submitted_comaei", "Corrected DCI MC uploaded");
        email(mc, "CoMAEi", `Corrected DCI MC uploaded · ${mc.title}`);
        saveMC(mc);
        toast("Resubmitted");
        return;
      }
      if (k === "assign") {
        readComps();
        const comps = ui.comps
          .filter((c) => c.label)
          .map((c) => ({
            id: rid(),
            label: c.label,
            target: Math.max(1, c.target | 0),
            current: 0,
          }));
        const dev = val("as_dev");
        if (!dev) return setErr("as_err", "Enter the developer's name.");
        if (!comps.length)
          return setErr("as_err", "Add at least one component with a label.");
        {
          const du = findUserByName(dev, "developer");
          mc.developer = du ? du.name : dev;
          mc.developerUser = du
            ? du.username
            : mc.developerUser && normName(dev) === normName(mc.developer)
              ? mc.developerUser
              : null;
        }
        mc.components = comps;
        mc.devStartedAt = now();
        mc.progress = 0;
        ui.comps = null;
        setStatus(
          mc,
          "in_development",
          "Developer assigned and components set: " +
            comps.map((c) => c.label + " ×" + c.target).join(", "),
        );
        email(
          mc,
          `Faculty, ${dev} (developer)`,
          `Start development · ${mc.title}`,
          "Components: " +
            comps.map((c) => c.label + " ×" + c.target).join(", "),
        );
        saveMC(mc);
        toast("Development started");
        return;
      }
      if (k === "progress") {
        const before = pct(mc);
        let changed = 0;
        mc.components.forEach((c, i) => {
          const n = Math.max(0, parseInt(val("pg_" + i), 10) || 0);
          if (n !== (+c.current || 0)) {
            c.current = n;
            changed++;
            (mc.progressLog = mc.progressLog || []).push({
              at: now(),
              by: actor(),
              compId: c.id,
              label: c.label,
              count: n,
            });
          }
        });
        if (!changed) {
          toast("No counts changed");
          return;
        }
        mc.lastProgressAt = now();
        const p = pct(mc);
        mc.progress = p;
        logH(mc, `Progress logged: ${before}% → ${p}%`);
        const hit = [25, 50, 75, 100].filter(
          (m) => m > (mc.lastMilestone || 0) && p >= m,
        );
        if (hit.length) {
          const top = hit[hit.length - 1];
          mc.lastMilestone = top;
          setTimeout(() => {
            confetti();
            toast(`🎉 Milestone reached: ${top}%`, "good");
          }, 50);
          email(
            mc,
            `${mc.developer} (developer), faculty TDA`,
            `Milestone reached: ${top}% · ${mc.title}`,
          );
          logH(mc, `Milestone ${top}% notified`);
        }
        saveMC(mc);
        if (!hit.length) toast("Progress saved");
        return;
      }
      if (k === "complete") {
        mc.completedAt = now();
        logH(mc, "Development marked complete");
        saveMC(mc);
        toast("Marked complete");
        return;
      }
      if (k === "audit") {
        const ch = [1, 2].map((s) => {
          const n = val(`ch${s}_n`);
          const cu = findUserByName(n, "champion");
          return {
            slot: s,
            name: cu ? cu.name : n,
            user: cu ? cu.username : null,
            faculty: val(`ch${s}_f`) || (cu && cu.faculty) || "",
          };
        });
        if (ch[0].user && ch[0].user === ch[1].user)
          return setErr("au_err", "Choose two different champions.");
        if (ch.some((c) => !c.name))
          return setErr("au_err", "Assign exactly two champions.");
        if (
          pct(mc) < 100 &&
          !(document.getElementById("au_force") || {}).checked
        )
          return setErr(
            "au_err",
            "Progress is below 100%. Tick the box if CoMAEi decides it is ready.",
          );
        const items = (checklist.items || [])
          .filter((i) => i.active)
          .sort((a, b) => a.order - b.order)
          .map((i) => ({ id: i.id, section: i.section, text: i.text }));
        if (!items.length)
          return setErr(
            "au_err",
            "Add review checklist items first (Review checklist tab).",
          );
        const prev = curRound(mc);
        const replaced = [];
        if (prev)
          (prev.champions || []).forEach((o) => {
            const n = ch.find((c) => c.slot === o.slot);
            if (n && n.name !== o.name)
              replaced.push({ ...o, replacedAt: now() });
          });
        const t = now();
        (mc.audit = mc.audit || []).push({
          n: (prev ? prev.n : 0) + 1,
          startedAt: t,
          checklistVersion: checklist.version || 0,
          mode: checklist.mode || "simple",
          checklist: items,
          champions: ch.map((c) => ({
            ...c,
            assignedBy: actor(),
            assignedAt: t,
          })),
          replaced,
          submissions: {},
          outcome: null,
        });
        setStatus(mc, "in_audit", `Sent to audit (round ${mc.audit.length})`);
        ch.forEach((c) =>
          email(
            mc,
            `${c.name} (Champion ${c.slot})`,
            `You are assigned as champion · ${mc.title}`,
            "Open the MC in MC Tracker to review it.",
          ),
        );
        saveMC(mc);
        toast("Sent to audit");
        return;
      }
      if (k === "replace") {
        const r = curRound(mc);
        const s = +val("rp_s");
        const n = val("rp_n");
        if (!n || !s) return;
        const old = r.champions.find((c) => c.slot === s);
        if (old)
          (r.replaced = r.replaced || []).push({ ...old, replacedAt: now() });
        const cu = findUserByName(n, "champion");
        r.champions = r.champions
          .filter((c) => c.slot !== s)
          .concat([
            {
              slot: s,
              name: cu ? cu.name : n,
              user: cu ? cu.username : null,
              faculty: val("rp_f") || (cu && cu.faculty) || "",
              assignedBy: actor(),
              assignedAt: now(),
            },
          ])
          .sort((a, b) => a.slot - b.slot);
        logH(mc, `Champion ${s} replaced`);
        email(
          mc,
          `${n} (Champion ${s})`,
          `You are assigned as champion · ${mc.title}`,
        );
        saveMC(mc);
        toast("Champion replaced");
        return;
      }
      if (k === "submitaudit") {
        const r = curRound(mc);
        const slot = +val("sa_slot");
        if ((r.submissions || {})[slot])
          return setErr("sa_err", "This champion has already submitted.");
        if (isBr(r)) {
          const answers = {};
          let miss = 0,
            needC = 0;
          frozenItems(r).forEach((it) => {
            const sel = document.querySelector(
              `input[name="a_${CSS.escape(it.id)}"]:checked`,
            );
            const c = val("c_" + it.id);
            if (!sel) {
              miss++;
              return;
            }
            answers[it.id] = { v: sel.value, c };
            if (needsFix(r, answers[it.id]) && !c) needC++;
          });
          if (miss)
            return setErr(
              "sa_err",
              `Rate every item. ${miss} item${miss > 1 ? "s are" : " is"} not rated.`,
            );
          if (needC)
            return setErr(
              "sa_err",
              `Add a comment to every item rated 4 or below, or Not done. ${needC} missing.`,
            );
          const dec = brDecision(answers);
          const fb = val("sa_fb");
          if (dec !== "approve" && !fb)
            return setErr(
              "sa_err",
              "Overall feedback is required because the decision is " +
                VERDICT[dec] +
                ".",
            );
          r.submissions = r.submissions || {};
          r.submissions[slot] = {
            answers,
            verdict: dec,
            feedback: fb,
            expertise: val("sa_exp"),
            mode: "br04",
            at: now(),
          };
          logH(
            mc,
            `Champion ${slot} submitted BR04 appraisal: ${VERDICT[dec]}`,
          );
          email(
            mc,
            "CoMAEi",
            `Champion ${slot} submitted BR04 appraisal · ${mc.title}`,
            VERDICT[dec],
          );
          if (r.submissions[1] && r.submissions[2]) {
            if (
              r.submissions[1].verdict === "approve" &&
              r.submissions[2].verdict === "approve"
            ) {
              r.outcome = "approved";
              setTimeout(confetti, 50);
              setStatus(
                mc,
                "pending_jk_approval",
                "Both champions passed the BR04 appraisal",
              );
            } else r.outcome = "needs_rework";
          }
          saveMC(mc);
          toast("Appraisal submitted");
          return;
        }
        const answers = {};
        let miss = 0,
          needC = 0,
          notMet = 0;
        frozenItems(r).forEach((it) => {
          const sel = document.querySelector(
            `input[name="a_${CSS.escape(it.id)}"]:checked`,
          );
          const c = val("c_" + it.id);
          if (!sel) {
            miss++;
            return;
          }
          answers[it.id] = { v: sel.value, c };
          if (sel.value === "not_met") {
            notMet++;
            if (!c) needC++;
          }
        });
        const vs = document.querySelector('input[name="verdict"]:checked');
        const fb = val("sa_fb");
        if (miss)
          return setErr(
            "sa_err",
            `Mark every item. ${miss} item${miss > 1 ? "s are" : " is"} not marked.`,
          );
        if (needC)
          return setErr(
            "sa_err",
            `Add a comment to every not-met item. ${needC} missing.`,
          );
        if (!vs) return setErr("sa_err", "Choose a verdict.");
        if (vs.value === "approve" && notMet)
          return setErr(
            "sa_err",
            "You can't approve while any item is not met.",
          );
        if (vs.value !== "approve" && !fb)
          return setErr(
            "sa_err",
            "Overall feedback is required for a correction verdict.",
          );
        r.submissions = r.submissions || {};
        r.submissions[slot] = {
          answers,
          verdict: vs.value,
          feedback: fb,
          at: now(),
        };
        logH(mc, `Champion ${slot} submitted audit: ${VERDICT[vs.value]}`);
        email(
          mc,
          "CoMAEi",
          `Champion ${slot} submitted audit · ${mc.title}`,
          VERDICT[vs.value],
        );
        if (r.submissions[1] && r.submissions[2]) {
          if (
            r.submissions[1].verdict === "approve" &&
            r.submissions[2].verdict === "approve"
          ) {
            r.outcome = "approved";
            setTimeout(confetti, 50);
            setStatus(mc, "pending_jk_approval", "Both champions approved");
          } else r.outcome = "needs_rework";
        }
        saveMC(mc);
        toast("Audit submitted");
        return;
      }
      if (k === "rework") {
        const r = curRound(mc);
        r.outcome = "rework";
        const lines = [];
        [1, 2].forEach((s) => {
          const sub = r.submissions[s];
          if (!sub) return;
          frozenItems(r).forEach((it) => {
            const a = sub.answers[it.id];
            if (needsFix(r, a))
              lines.push(
                `Champion ${s}: ${it.text}${isBr(r) ? " [" + ansLabel(r, a) + "]" : ""} (${a.c})`,
              );
          });
          if (sub.feedback)
            lines.push(`Champion ${s} feedback: ${sub.feedback}`);
        });
        mc.completedAt = null;
        setStatus(
          mc,
          "in_development",
          `Returned for rework after round ${r.n}`,
        );
        email(
          mc,
          `${mc.developer} (developer)`,
          `Corrections needed · ${mc.title}`,
          lines.join(" | "),
        );
        saveMC(mc);
        toast("Returned for rework");
        return;
      }
      if (k === "approval") {
        const d = val("jk_d");
        if (!d) return setErr("jk_err", "Enter the meeting date.");
        const letter = await uploadFile(document.getElementById("jk_f"));
        const dec = val("jk_dec");
        mc.approval = {
          meetingDate: d,
          decision: dec,
          letter,
          at: now(),
          by: actor(),
        };
        logH(mc, `JK MOOC/MC decision recorded: ${dec}`);
        email(
          mc,
          `${mc.developer} (developer), faculty`,
          `JK MOOC/MC decision: ${dec} · ${mc.title}`,
        );
        saveMC(mc);
        toast("Decision recorded");
        return;
      }
      if (k === "offered") {
        mc.offeredAt = now();
        mc.offeredBy = actor();
        setStatus(mc, "offered", "MC marked offered");
        saveMC(mc);
        confetti();
        toast("🎉 MC is now offered", "good");
        return;
      }
      if (k === "withdraw") {
        const r = val("wd_r");
        if (!r) return setErr("wd_err", "Write why the MC is being withdrawn.");
        mc.withdrawnFrom = mc.status;
        mc.withdrawReason = r;
        mc.withdrawnAt = now();
        mc.withdrawnBy = actor();
        setStatus(mc, "withdrawn", "MC withdrawn: " + r);
        email(mc, "CoMAEi", `MC withdrawn · ${mc.title}`, r);
        ui.wd = null;
        saveMC(mc);
        toast("MC withdrawn");
        return;
      }
      if (k === "verifyjk") {
        if (auditOn()) return;
        if (!matsReady(mc))
          return setErr(
            "vj_err",
            "Every course material must be checked as available first.",
          );
        if (!document.getElementById("vj_ok").checked)
          return setErr(
            "vj_err",
            "Tick the box to confirm you verified all materials.",
          );
        const note = val("vj_note");
        mc.verifiedAt = now();
        mc.verifiedBy = actor();
        mc.verifyNote = note;
        if (!mc.completedAt) mc.completedAt = now();
        setStatus(
          mc,
          "pending_jk_approval",
          "Materials verified by CoMAEi and submitted to JK MOOC/MC (audit stage on hold)" +
            (note ? ": " + note : ""),
        );
        email(
          mc,
          `${mc.developer} (developer), faculty TDA`,
          `Submitted to JK MOOC/MC for approval · ${mc.title}`,
        );
        saveMC(mc);
        toast("Submitted to JK MOOC/MC", "good");
        return;
      }
      if (k === "useradd") {
        const n = val("ua_n"),
          un = val("ua_u").toLowerCase(),
          fac = val("ua_f");
        const roles = Object.keys(ROLES).filter(
          (k) => document.getElementById("ua_" + k).checked,
        );
        if (!n) return setErr("ua_err", "Enter the full name.");
        if (!EMAIL_RE.test(un))
          return setErr("ua_err", "Enter a valid email address.");
        if (users[un])
          return setErr("ua_err", "This email is already in the list.");
        if (!roles.length) return setErr("ua_err", "Tick at least one role.");
        if (roles.some((r) => r === "tda" || r === "coordinator") && !fac)
          return setErr(
            "ua_err",
            "A TDA or Innovation Coordinator needs a faculty.",
          );
        saveUser({
          username: un,
          name: n,
          roles,
          faculty: fac,
          active: true,
          invited: true,
          createdAt: now(),
          createdBy: actor(),
        });
        ["ua_n", "ua_u"].forEach((id) => {
          const e = document.getElementById(id);
          if (e) e.value = "";
        });
        toast("User added");
        return;
      }
      if (k === "useredit") {
        const u = { ...users[f.dataset.u] };
        u.name = val("ue_n") || u.name;
        u.faculty = val("ue_f");
        u.roles = Object.keys(ROLES).filter(
          (k) => document.getElementById("ue_" + k).checked,
        );
        u.active = document.getElementById("ue_a").checked;
        if (u.pending && u.active) {
          u.pending = false;
          u.rejected = false;
          u.reviewedBy = actor();
          u.reviewedAt = now();
        }
        if (u.active) u.rejected = false;
        if (!u.roles.length) {
          toast("Tick at least one role.");
          return;
        }
        if (u.username === me.username && !u.roles.includes("admin")) {
          toast("You can't remove your own admin role.");
          return;
        }
        ui.editUser = null;
        saveUser(u);
        if (u.username === me.username) {
          me = u;
        }
        toast("User saved");
        return;
      }
      if (k === "bulkadd") {
        const lines = val("bk_t")
          .split(/\n/)
          .map((x) => x.trim())
          .filter(Boolean);
        const rows = [],
          bad = [],
          skip = [];
        lines.forEach((l) => {
          const c = l.split(/\t|,|;/).map((x) => x.trim());
          const em = (c[0] || "").toLowerCase();
          if (!EMAIL_RE.test(em)) {
            bad.push(l);
            return;
          }
          if (users[em] || rows.some((r) => r.email === em)) {
            skip.push(em);
            return;
          }
          let fac = c.slice(2).join(", ").trim();
          const hit = FACULTIES.find((x) => normName(x) === normName(fac));
          if (hit) fac = hit;
          rows.push({
            email: em,
            name: c[1] || em,
            faculty: fac,
            roles: ["developer"],
            active: true,
            created_by: actor(),
          });
        });
        if (!rows.length)
          return setErr(
            "bk_err",
            bad.length
              ? `No valid lines. Each line needs an email first (${bad.length} line${bad.length > 1 ? "s" : ""} skipped).`
              : "Everyone in the list already has an account.",
          );
        const { error } = await sb.from("invites").insert(rows);
        if (error)
          return setErr("bk_err", "Couldn't add them: " + error.message);
        const el = document.getElementById("bk_t");
        if (el) el.value = "";
        setErr("bk_err", "");
        toast(
          `${rows.length} pre-approved developer${rows.length > 1 ? "s" : ""} added` +
            (skip.length ? `, ${skip.length} already listed` : "") +
            (bad.length
              ? `, ${bad.length} line${bad.length > 1 ? "s" : ""} without an email skipped`
              : ""),
          "good",
        );
        scheduleReload();
        return;
      }
      if (k === "itemadd") {
        const s = val("ia_s"),
          t = val("ia_t");
        if (!s || !t) {
          toast("Enter a section and the item text.");
          return;
        }
        const items = (checklist.items || []).slice();
        items.push({
          id: rid(),
          section: s,
          text: t,
          active: true,
          order: items.length ? Math.max(...items.map((i) => i.order)) + 1 : 0,
        });
        saveChecklist(items);
        const x = document.getElementById("ia_t");
        if (x) x.value = "";
        return;
      }
      if (k === "itemedit") {
        const items = (checklist.items || []).map((i) =>
          i.id === f.dataset.iid
            ? {
                ...i,
                section: val("ie_s") || i.section,
                text: val("ie_t") || i.text,
              }
            : i,
        );
        ui.editItem = null;
        saveChecklist(items);
        return;
      }
    } finally {
      if (btn && document.body.contains(btn)) btn.disabled = false;
    }
  });
  /* "Mark offered" button lives below JK decision */
  const _next = nextStep;
  nextStep = function (mc) {
    let h = _next(mc);
    if (mc.status === "pending_jk_approval" && mc.approval && isAdmin()) {
      const ok = /^Approved/.test(mc.approval.decision);
      h += `<section class="card next stack"><div class="eyebrow">Next step</div><h3>Mark the MC offered</h3>${ok ? `<form data-form="offered" data-id="${esc(mc.id)}"><button class="primary" ${readOnly ? "disabled" : ""}>Mark offered</button></form>` : `<p class="muted" style="margin:0">The recorded decision is "${esc(mc.approval.decision)}". Record a new decision once approved.</p>`}</section>`;
    }
    return h;
  };

  /* ---------- data loading ---------- */
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  function profToUser(p) {
    return {
      id: p.id,
      username: p.email,
      name: p.name || p.email,
      roles: p.roles || [],
      faculty: p.faculty || "",
      active: !!p.active,
      pending: !!p.pending,
      rejected: !!p.rejected,
      mustChange: !!p.must_change,
      selfRegistered: !!p.self_registered,
      preApproved: !!p.pre_approved,
      createdAt: p.created_at,
      reviewedBy: p.reviewed_by,
      reviewedAt: p.reviewed_at,
    };
  }
  function invToUser(i) {
    return {
      username: i.email,
      name: i.name || i.email,
      roles: i.roles || [],
      faculty: i.faculty || "",
      active: i.active !== false,
      invited: true,
      createdAt: i.created_at,
      createdBy: i.created_by,
    };
  }
  let loading = null,
    again = false;
  async function loadAll() {
    if (!me) return;
    if (loading) {
      again = true;
      return loading;
    }
    loading = (async () => {
      try {
        const [a, b, c, d] = await Promise.all([
          sb.from("mcs").select("id,data").limit(5000),
          sb.from("profiles").select("*").limit(5000),
          sb.from("invites").select("*").limit(5000),
          sb.from("config").select("*"),
        ]);
        if (a.error)
          loadErr =
            "Couldn't load MC records (" +
            a.error.message +
            "). Check your connection and reload the page.";
        else {
          loadErr = "";
          const n = {};
          a.data.forEach((r) => {
            const v = r.data || {};
            v.id = r.id;
            n[r.id] = v;
          });
          Object.keys(inflight).forEach((id) => {
            if (inflight[id] > 0 && mcs[id]) n[id] = mcs[id];
          });
          mcs = n;
          savedIds = new Set(a.data.map((r) => r.id));
        }
        if (!b.error) {
          const u = {};
          (c.data || []).forEach((i) => (u[i.email] = invToUser(i)));
          b.data.forEach((p) => (u[p.email] = profToUser(p)));
          users = u;
        }
        if (!d.error) {
          const cfg = {};
          d.data.forEach((r) => (cfg[r.key] = r.data));
          settings = { auditEnabled: false, ...(cfg.settings || {}) };
          if (cfg.checklist) checklist = cfg.checklist;
        }
        if (me && users[me.username]) {
          const fresh = users[me.username];
          if (!fresh.active || fresh.pending) {
            toast("Your account is no longer active.");
            me = null;
            ui.login = { msg: "Your account is inactive. Contact CoMAEi." };
            sb.auth.signOut();
          } else {
            me = fresh;
            if (!(me.roles || []).includes(role))
              role = (me.roles || [])[0] || "developer";
          }
        }
        loaded = true;
      } catch (e) {
        loadErr =
          "Couldn't reach the MC Tracker database. Check your connection and reload the page.";
        loaded = true;
      } finally {
        loading = null;
      }
      render();
      if (again) {
        again = false;
        loadAll();
      }
    })();
    return loading;
  }
  let chan = null,
    reloadT = null;
  function scheduleReload() {
    clearTimeout(reloadT);
    reloadT = setTimeout(() => {
      if (me) loadAll();
    }, 400);
  }
  function subscribe() {
    if (chan || !sb) return;
    try {
      chan = sb.channel("mct-live");
      ["mcs", "profiles", "invites", "config"].forEach((t) =>
        chan.on(
          "postgres_changes",
          { event: "*", schema: "public", table: t },
          scheduleReload,
        ),
      );
      chan.subscribe();
    } catch (e) {
      chan = null;
    }
  }
  function unsubscribe() {
    if (chan) {
      try {
        sb.removeChannel(chan);
      } catch (e) {}
      chan = null;
    }
  }
  window.addEventListener("focus", scheduleReload);
  setInterval(() => {
    if (me && document.visibilityState === "visible") loadAll();
  }, 60000);
  async function openFile(path) {
    const w = window.open("", "_blank");
    try {
      const { data, error } = await sb.storage
        .from("mc-files")
        .createSignedUrl(path, 3600);
      if (error || !data) throw error;
      if (w) w.location.href = data.signedUrl;
      else location.href = data.signedUrl;
    } catch (e) {
      if (w) w.close();
      showErr("Couldn't open the file. It may have been removed.");
    }
  }
  async function afterAuth(silent) {
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) return false;
    const { data: p, error } = await sb
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();
    if (error || !p) {
      await sb.auth.signOut();
      if (!silent) {
        ui.login = { msg: "Your account isn't set up yet. Contact CoMAEi." };
        render();
      }
      return false;
    }
    const msg = p.pending
      ? "Your registration is waiting for CoMAEi approval."
      : p.rejected
        ? "Your registration wasn't approved. Contact CoMAEi."
        : !p.active
          ? "Your account is inactive. Contact CoMAEi."
          : "";
    if (msg) {
      await sb.auth.signOut();
      ui.login = { msg };
      render();
      return false;
    }
    const u = profToUser(p);
    if (p.must_change) {
      ui.login = { setFor: u.username, must: true, user: u };
      render();
      return false;
    }
    await finishSignIn(u);
    return true;
  }
  async function finishSignIn(u) {
    users[u.username] = u;
    loaded = false;
    signIn(u);
    subscribe();
    await loadAll();
  }

  window.addEventListener("hashchange", () => {
    confirmDelete = null;
    render();
    window.scrollTo(0, 0);
    scheduleReload();
  });
  render();
  (async () => {
    const C = window.MC_CONFIG || {};
    if (
      !window.supabase ||
      !/^https?:\/\//.test(C.SUPABASE_URL || "") ||
      !C.SUPABASE_ANON_KEY ||
      /PASTE_/.test(C.SUPABASE_ANON_KEY + C.SUPABASE_URL)
    ) {
      noStore = true;
      authChecked = true;
      render();
      return;
    }
    sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        storageKey: "mct-auth",
      },
    });
    try {
      const { data, error } = await sb.rpc("app_has_users");
      if (!error) hasUsers = data !== false;
      else if (
        /app_has_users|schema cache|does not exist/i.test(error.message || "")
      )
        loadErr =
          "The database isn't set up yet. Run supabase/01_setup.sql in the Supabase SQL Editor (see the README).";
    } catch (e) {
      loadErr =
        "Couldn't reach the MC Tracker database. Check your connection and reload the page.";
    }
    try {
      const {
        data: { session: s },
      } = await sb.auth.getSession();
      if (s) await afterAuth(true);
    } catch (e) {}
    authChecked = true;
    render();
  })();
})();
