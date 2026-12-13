/**
 * Doctine · staging run of the doctor directory, through the DEPLOYED staging endpoints. Run in a tab on the STAGING
 * site (it refuses any other host). Synthetic people only; every account it creates is deleted at the end. It never
 * prints tokens or passwords, and it never navigates away (so nothing it holds is lost mid-run). Don't open the staging
 * site in another tab of the browser pane during a run: it replaces this tab and the in-memory sign-ins are lost.
 * Results of the 14 Dec 2026 run: docs/DOCTOR_DIRECTORY.md.
 *
 *   1. await DDIR.setup()     → synthetic patients P and Q, doctors D (will list) and E (verified, never lists), reviewer R
 *   2. A reviewer verifies D and E on the STAGING database (admin_practitioner_transition; evidence says no real register
 *      was checked). The switches doctor_onboarding, record_sharing and doctor_directory are on for the run only.
 *   3. await DDIR.run()       → listing consent, search, filters, profile, sharing by directory id, unlisting
 *   4. The reviewer suspends D on staging → await DDIR.afterSuspension(); reinstates D → await DDIR.afterReinstatement()
 *   5. await DDIR.cleanup()   → deletes every account it created through /api/account
 * Results: DDIR.checks (name, passed, detail).
 */
(() => {
  if (!/^doctine-staging\.pages\.dev$|^[0-9a-f]{8}\.doctine-staging\.pages\.dev$/.test(location.hostname)) throw new Error("staging only");
  const E = { people: {}, ids: {}, checks: [], metrics: {} };
  const run = Date.now().toString(36);
  const check = (name, ok, detail = "") => { E.checks.push({ name, passed: !!ok, detail: String(detail).slice(0, 300) }); return ok; };
  const must = (c, m) => { if (!c) throw new Error(m); };
  let CFG;
  const cfg = async () => (CFG ||= await (await fetch("/api/config", { cache: "no-store" })).json());
  const sb = async (path, { token, method = "GET", body, headers = {} } = {}) => {
    const c = await cfg();
    const r = await fetch(c.supabaseUrl + path, { method, headers: { apikey: c.supabaseAnonKey, authorization: `Bearer ${token || c.supabaseAnonKey}`, ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    return { status: r.status, ok: r.ok, j };
  };
  const api = async (path, token, body, method = "POST") => {
    const t0 = performance.now();
    const r = await fetch(path, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
    return { status: r.status, j, ms: Math.round(performance.now() - t0), text };
  };
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAQH/kq8rVQAAAABJRU5ErkJggg==";
  async function signUp(tag) {
    const email = `doctine-dir+${run}-${tag}@example.com`;
    const password = crypto.getRandomValues(new Uint8Array(18)).reduce((s, b) => s + b.toString(36), "") + "Aa1";
    const r = await sb("/auth/v1/signup", { method: "POST", body: { email, password } });
    must(r.ok && (r.j.access_token || r.j.session), `sign-up ${tag}: HTTP ${r.status}`);
    E.people[tag] = { email, token: r.j.access_token || r.j.session.access_token, uid: (r.j.user && r.j.user.id) || r.j.id };
  }
  const T = (tag) => E.people[tag].token;
  async function apply(tag, name, specialties, languages) {
    let r = await api("/api/doctor", T(tag), { action: "save", profile: { full_name: name, registration_number: `SYN-DIR-${tag.toUpperCase()}-${run}`.slice(0, 40), registration_council: "Maharashtra Medical Council", registration_year: 2012,
      qualifications: [{ degree: "MBBS", institution: "Synthetic Test College (staging)", year: 2011 }], specialties, languages, consultation_modes: ["video"], experience_years: 7, bio: "Synthetic staging test account. Not a real doctor. <b>markup stays text</b>", declaration: true } });
    must(r.status === 200, `save ${tag}: ${r.status} ${r.text.slice(0, 200)}`);
    for (const kind of ["registration_certificate", "degree_certificate", "photo_id"]) { r = await api("/api/doctor", T(tag), { action: "upload", kind, file_name: `synthetic-${kind}.png`, data: PNG }); must(r.status === 200, `upload ${kind}: ${r.status}`); }
    r = await api("/api/doctor", T(tag), { action: "submit" }); must(r.status === 200, `submit ${tag}: ${r.status}`);
    return r.j.application.status;
  }
  const search = (tag, f = {}) => api("/api/share", T(tag), { action: "directory", ...f });
  const mine = (res) => ((res.j && res.j.doctors) || []).filter((d) => d.registration_number && d.registration_number.includes(run.toUpperCase()));

  window.DDIR = {
    E, get checks() { return E.checks; },
    async setup() {
      const c = await cfg(); must(c.environment === "staging", "not the staging environment: " + c.environment);
      for (const t of ["p", "q", "d", "e", "r"]) await signUp(t);
      check("synthetic doctor D applies and submits", (await apply("d", "Synthetic Directory Doctor D (staging test)", ["General physician"], ["English", "Marathi"])) === "DOCUMENTS_SUBMITTED");
      check("synthetic doctor E applies and submits", (await apply("e", "Synthetic Directory Doctor E (staging test)", ["General physician"], ["English"])) === "DOCUMENTS_SUBMITTED");
      return Object.fromEntries(Object.entries(E.people).map(([k, v]) => [k, v.uid]));
    },
    async run() {
      const g = await api("/api/doctor", T("d"), null, "GET");
      check("D is VERIFIED and sees that the directory is on", g.j && g.j.application.status === "VERIFIED" && g.j.sharing.directory === true, g.j && g.j.application.status);
      const l0 = await api("/api/doctor", T("d"), { action: "listing" });
      check("D can list and isn't listed yet; the preview shows registration and no consultation modes", l0.status === 200 && l0.j.can_list === true && l0.j.listed === false && /SYN-DIR-D/.test(l0.j.preview.registration_number) && !("consultation_modes" in l0.j.preview));
      const before = await search("p", { q: "Synthetic Directory" });
      check("before anyone lists, the patient finds neither synthetic doctor", before.status === 200 && mine(before).length === 0, "HTTP " + before.status);
      const nc = await api("/api/doctor", T("d"), { action: "set_listing", listed: true, city: "Pune" });
      check("listing without the confirmation is refused", nc.status === 400 && /confirm/i.test(nc.j.message || ""), nc.text.slice(0, 120));
      const bad = await api("/api/doctor", T("d"), { action: "set_listing", listed: true, confirm: true, city: "<script>" });
      check("a city with markup is refused", bad.status === 400, "HTTP " + bad.status);
      const on = await api("/api/doctor", T("d"), { action: "set_listing", listed: true, confirm: true, city: "Pune" });
      check("D lists themselves, with a city", on.status === 200 && on.j.listed === true && on.j.city === "Pune", on.text.slice(0, 120));
      const s1 = await search("p", { q: "Synthetic Directory" }); E.metrics.search_ms = s1.ms;
      const found = mine(s1);
      check("the patient finds D and not E (verified but not listed)", found.length === 1 && /Doctor D/.test(found[0].name), found.map((x) => x.name).join(","));
      check("the card has registration details and never an account id, email, code or consultation modes", !!found[0] && found[0].registration_council === "Maharashtra Medical Council" && !s1.text.includes(E.people.d.uid) && !s1.text.includes(E.people.e.uid) && !/@example\.com|consultation_modes|share_code|user_id/.test(s1.text));
      E.ids.dir = found[0] && found[0].id;
      check("filters work on the deployed site: city (any case), language and specialty", mine(await search("p", { city: "pune", q: "Synthetic Directory" })).length === 1 && mine(await search("p", { language: "Marathi", q: "Synthetic Directory" })).length === 1 && mine(await search("p", { specialty: "Paediatrics", q: "Synthetic Directory" })).length === 0);
      check("an over-long search is refused", (await search("p", { q: "x".repeat(81) })).status === 400);
      const direct = await sb("/rest/v1/rpc/directory_search", { token: T("p"), method: "POST", body: { p_patient: E.people.p.uid, p: {} } });
      check("a browser can't call the directory function directly", !direct.ok, "HTTP " + direct.status);
      const prof = await api("/api/share", T("p"), { action: "directory_doctor", id: E.ids.dir });
      check("the patient opens D's profile by directory id; markup in the About text is returned as text", prof.status === 200 && prof.j.doctor.already_sharing === false && /<b>markup stays text<\/b>/.test(prof.j.doctor.bio || ""));
      check("an unknown directory id and D's account id are both not found", (await api("/api/share", T("p"), { action: "directory_doctor", id: crypto.randomUUID() })).status === 404 && (await api("/api/share", T("p"), { action: "directory_doctor", id: E.people.d.uid })).status === 404);
      const self = await search("d", { q: "Synthetic Directory" });
      check("D searching as a patient doesn't see themselves", self.status === 200 && mine(self).length === 0);
      const nconf = await api("/api/share", T("p"), { action: "create", doctor: E.ids.dir, scopes: ["labs"], days: 1, purpose: "consultation" });
      check("sharing from the directory still needs the confirmation", nconf.status === 400);
      const cr = await api("/api/share", T("p"), { action: "create", doctor: E.ids.dir, scopes: ["labs", "medicines"], days: 1, purpose: "consultation", confirm: true });
      const sh = (cr.j && cr.j.shares || []).find((s) => s.active);
      check("the patient shares with D from the directory, without a code; no extras unless ticked", cr.status === 200 && !!sh && /Doctor D/.test(sh.doctor.name) && sh.report_text === false && sh.ai_summary === false, cr.text.slice(0, 160));
      E.ids.share = sh && sh.id;
      check("sharing again with the same doctor is refused", (await api("/api/share", T("p"), { action: "create", doctor: E.ids.dir, scopes: ["labs"], days: 1, purpose: "consultation", confirm: true })).status === 400);
      check("the profile now says the patient is already sharing", (await api("/api/share", T("p"), { action: "directory_doctor", id: E.ids.dir })).j.doctor.already_sharing === true);
      const pts = await api("/api/doctor", T("d"), { action: "patients" });
      check("D sees the patient who shared from the directory, and only them", pts.status === 200 && pts.j.patients.length === 1 && pts.j.patients[0].id === E.ids.share);
      const off = await api("/api/doctor", T("d"), { action: "set_listing", listed: false });
      check("D unlists without a confirmation", off.status === 200 && off.j.listed === false);
      check("an unlisted doctor disappears from search, their profile and sharing by directory id", mine(await search("q", { q: "Synthetic Directory" })).length === 0 && (await api("/api/share", T("q"), { action: "directory_doctor", id: E.ids.dir })).status === 404
        && (await api("/api/share", T("q"), { action: "create", doctor: E.ids.dir, scopes: ["labs"], days: 1, purpose: "consultation", confirm: true })).status === 404);
      const pts2 = await api("/api/doctor", T("d"), { action: "patients" });
      check("unlisting doesn't end the existing share", pts2.status === 200 && pts2.j.patients.length === 1);
      const re = await api("/api/doctor", T("d"), { action: "set_listing", listed: true, confirm: true, city: "Pune" });
      check("D lists again (for the suspension step)", re.status === 200 && re.j.listed === true && mine(await search("q", { q: "Synthetic Directory" })).length === 1);
      return E.checks;
    },
    async afterSuspension() {
      check("after suspension: D is gone from the directory", mine(await search("q", { q: "Synthetic Directory" })).length === 0);
      const l = await api("/api/doctor", T("d"), { action: "listing" });
      check("after suspension: D can't list and is shown as not listed", l.status === 200 && l.j.can_list === false && l.j.listed === false, l.text.slice(0, 120));
      check("after suspension: D can't list themselves again", (await api("/api/doctor", T("d"), { action: "set_listing", listed: true, confirm: true })).status === 400);
      return E.checks;
    },
    async afterReinstatement() {
      const l = await api("/api/doctor", T("d"), { action: "listing" });
      check("after reinstatement: D can list but isn't listed until they choose again", l.status === 200 && l.j.can_list === true && l.j.listed === false && mine(await search("q", { q: "Synthetic Directory" })).length === 0);
      return E.checks;
    },
    async cleanup() {
      const out = {};
      for (const t of Object.keys(E.people)) { const r = await fetch("/api/account", { method: "DELETE", headers: { authorization: `Bearer ${E.people[t].token}` } }); out[t] = r.status; }
      check("every synthetic account is deleted through /api/account", Object.values(out).every((s) => s === 200), JSON.stringify(out));
      for (const t of Object.keys(E.people)) E.people[t].token = "(deleted)";
      return out;
    },
  };
  return "DDIR ready";
})();
