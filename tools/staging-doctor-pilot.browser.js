/**
 * Doctine · Stage 4 staging pilot (docs/DOCTOR_PILOT.md §7), through the DEPLOYED staging endpoints. Run in a tab on the
 * STAGING site that stays put for the whole run; screens are checked in a second tab (opened as a new tab, so this one
 * keeps its state). Synthetic people only, every account deleted at the end; tokens and passwords are never printed.
 *
 *   await PILOT.setup()          1–2   patient P, other patient Q, doctor D (applies + submits), reviewer R; P's records
 *   (reviewer on the staging DB)  3–4   UNDER_REVIEW → INFO_REQUIRED (reason) → D resubmits (PILOT.resubmit()) →
 *                                        UNDER_REVIEW → VERIFIED with the five checks and the documents reviewed
 *   await PILOT.list()           5     D lists, with the consent
 *   (screen tab: /doctor/)       6     the listing card on the deployed site
 *   await PILOT.share()          7–13  P searches, opens D's profile, shares chosen parts; D sees only those, opens the
 *                                        brief and sources; the unread document and the unchecked value are flagged
 *   await PILOT.work()           14–15 D asks P a question and writes a review note (also checked on the screen)
 *   (screen tab: /)              16    P sees the question, the note and the access history, and answers
 *   await PILOT.revoke()         17–18 P stops sharing; D's next requests are refused
 *   (reviewer suspends D)        19
 *   await PILOT.afterSuspension() 20   D is out of the directory and can do nothing
 *   await PILOT.cleanup()               every account deleted through /api/account
 * Screens: put PILOT.creds('d') / ('p') in localStorage for a second tab opened with the browser's own new-tab action
 * (never a navigation of this tab), sign in through each page's own form there, then remove them. Results of the 14 Dec
 * 2026 run: docs/DOCTOR_PILOT.md §7. Results: PILOT.checks.
 */
(() => {
  if (!/^doctine-staging\.pages\.dev$|^[0-9a-f]{8}\.doctine-staging\.pages\.dev$/.test(location.hostname)) throw new Error("staging only");
  const E = { people: {}, ids: {}, checks: [], metrics: {} };
  const run = Date.now().toString(36);
  const check = (name, ok, detail = "") => { E.checks.push({ name, passed: !!ok, detail: String(detail).slice(0, 300) }); return ok; };
  const must = (c, m) => { if (!c) throw new Error(m); };
  let CFG; const cfg = async () => (CFG ||= await (await fetch("/api/config", { cache: "no-store" })).json());
  const sb = async (path, { token, method = "GET", body, headers = {} } = {}) => {
    const c = await cfg();
    const r = await fetch(c.supabaseUrl + path, { method, headers: { apikey: c.supabaseAnonKey, authorization: `Bearer ${token || c.supabaseAnonKey}`, ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, ok: r.ok, j };
  };
  const api = async (path, token, body, method = "POST") => {
    const t0 = performance.now();
    const r = await fetch(path, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {} return { status: r.status, j, ms: Math.round(performance.now() - t0), text };
  };
  const rest = (table, body, token) => sb(`/rest/v1/${table}`, { token, method: "POST", body, headers: { prefer: "return=representation" } });
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAQH/kq8rVQAAAABJRU5ErkJggg==";
  async function signUp(tag) {
    const email = `doctine-pilot+${run}-${tag}@example.com`;
    const password = crypto.getRandomValues(new Uint8Array(18)).reduce((s, b) => s + b.toString(36), "") + "Aa1";
    const r = await sb("/auth/v1/signup", { method: "POST", body: { email, password } });
    must(r.ok && r.j.access_token, `sign-up ${tag}: HTTP ${r.status}`);
    E.people[tag] = { email, password, token: r.j.access_token, uid: r.j.user.id };
  }
  const T = (t) => E.people[t].token;
  const save = () => sessionStorage.setItem("pilot-state", JSON.stringify({ run, E }));   // this staging tab only; cleared by cleanup()
  const mine = (res) => ((res.j && res.j.doctors) || []).filter((d) => d.registration_number && d.registration_number.includes(run.toUpperCase()));

  window.PILOT = {
    E, get checks() { return E.checks; },
    creds: (t) => ({ email: E.people[t].email, password: E.people[t].password }),   // for the screen tab's sign-in form only
    async setup() {
      const c = await cfg(); must(c.environment === "staging", "not staging: " + c.environment);
      for (const t of ["p", "q", "d", "r"]) await signUp(t);
      let r = await api("/api/doctor", T("d"), { action: "save", profile: { full_name: "Synthetic Pilot Doctor (staging test)", registration_number: `SYN-PILOT-${run}`.slice(0, 40), registration_council: "Maharashtra Medical Council", registration_year: 2011,
        qualifications: [{ degree: "MBBS", institution: "Synthetic Test College (staging)", year: 2010 }], specialties: ["General physician"], languages: ["English", "Marathi"], consultation_modes: ["text"], experience_years: 9,
        bio: "Synthetic staging test account. Not a real doctor.", declaration: true } });
      check("1. the synthetic doctor creates a profile", r.status === 200, "HTTP " + r.status);
      for (const kind of ["registration_certificate", "degree_certificate", "photo_id"]) { r = await api("/api/doctor", T("d"), { action: "upload", kind, file_name: `synthetic-${kind}.png`, data: PNG }); must(r.status === 200, "upload " + kind); }
      r = await api("/api/doctor", T("d"), { action: "submit" });
      check("2. the doctor submits registration details and three documents", r.status === 200 && r.j.application.status === "DOCUMENTS_SUBMITTED", r.j && r.j.application && r.j.application.status);
      const P = T("p"), ok = async (l, p) => { const x = await p; must(x.ok, `${l}: ${x.status} ${JSON.stringify(x.j).slice(0, 160)}`); return x.j; };
      await ok("profile", sb("/rest/v1/health_profiles", { token: P, method: "POST", body: { full_name: "Synthetic Pilot Patient P (staging test)", date_of_birth: "1984-02-01", sex_at_birth: "female", history_answers: { allergies: "yes" } }, headers: { prefer: "return=representation,resolution=merge-duplicates" } }));
      await ok("consent", sb("/rest/v1/consents?on_conflict=user_id,kind", { token: P, method: "POST", body: [{ kind: "cloud_storage", granted: true }], headers: { prefer: "return=representation,resolution=merge-duplicates" } }));
      E.ids.allergy = (await ok("allergy", rest("health_records", { client_id: 1, kind: "allergy", title: "Synthetic penicillin", category: "medication", certainty: "confirmed", source: "user", details: { reaction: "rash" } }, P)))[0].id;
      E.ids.med = (await ok("med", rest("medicines", { client_id: 1, name: "Synthetic metformin", strength: "500 mg", dose: "1 tablet twice daily", start_date: "2026-05-01", status: "active" }, P)))[0].id;
      E.ids.docA = (await ok("docA", rest("documents", { client_id: 1, title: "Synthetic lab report A (checked)", category: "Lab report", document_date: "2026-06-01", source: "manual", fields: { HbA1c: "7.8 %" }, page_count: 1 }, P)))[0].id;
      E.ids.docB = (await ok("docB", rest("documents", { client_id: 2, title: "Synthetic lab report B (scan)", category: "Lab report", document_date: "2026-11-20", source: "scan", page_count: 1 }, P)))[0].id;
      E.ids.lab = (await ok("lab", rest("lab_results", { document_id: E.ids.docB, test: "HbA1c", value: "8.1", unit: "%", reference_range: "4.0-5.6", origin: "ai_extracted", confidence: "high" }, P)))[0].id;
      E.ids.docC = (await ok("docC", rest("documents", { client_id: 3, title: "Synthetic discharge note (unread)", category: "Other", source: "upload", page_count: 2 }, P)))[0].id;
      save();
      return { doctor: E.people.d.uid, reviewer: E.people.r.uid };
    },
    async resubmit() {
      const g = await api("/api/doctor", T("d"), null, "GET");
      check("3. the reviewer asked for more information; the doctor sees the request and can edit", g.j.application.status === "INFO_REQUIRED" && g.j.application.editable === true && /clearer/.test(g.j.application.status_reason || ""), g.j.application.status);
      const r = await api("/api/doctor", T("d"), { action: "submit" });
      check("…and resubmits", r.status === 200 && r.j.application.status === "DOCUMENTS_SUBMITTED");
      save();
    },
    async list() {
      const g = await api("/api/doctor", T("d"), null, "GET");
      check("4. after the reviewer's five checks the doctor is VERIFIED, and the brief and directory are on", g.j.application.status === "VERIFIED" && g.j.sharing.brief === true && g.j.sharing.directory === true, g.j.application.status);
      const l0 = await api("/api/doctor", T("d"), { action: "listing" });
      check("…the doctor can list; the preview says the specialty is self-declared and offers no consultations", l0.j.can_list === true && l0.j.preview.specialty_verified === false && l0.j.preview.consultations === false);
      const r = await api("/api/doctor", T("d"), { action: "set_listing", listed: true, confirm: true, city: "Pune" });
      check("5. the doctor opts into the directory with the consent", r.status === 200 && r.j.listed === true);
      save();
    },
    async share() {
      const s = await api("/api/share", T("p"), { action: "directory", q: "Synthetic Pilot Doctor" });
      const found = mine(s);
      check("7. the patient finds the doctor in the directory", found.length === 1, found.map((x) => x.name).join(","));
      E.ids.dir = found[0] && found[0].id;
      const prof = await api("/api/share", T("p"), { action: "directory_doctor", id: E.ids.dir });
      check("8. the patient opens the profile: registration details, specialty self-declared, no consultations, no account id or email", prof.status === 200 && /SYN-PILOT/.test(prof.j.doctor.registration_number) && prof.j.doctor.specialty_verified === false && prof.j.doctor.consultations === false && !prof.text.includes(E.people.d.uid) && !/@example\.com/.test(prof.text));
      const cr = await api("/api/share", T("p"), { action: "create", doctor: E.ids.dir, scopes: ["medicines", "labs", "documents"], days: 1, purpose: "consultation", note: "Synthetic: tired for three weeks", confirm: true });
      const sh = (cr.j && cr.j.shares || []).find((x) => x.active);
      check("9. the patient shares medicines, test results and the list of documents (not allergies), without extras", cr.status === 200 && !!sh && sh.report_text === false && sh.ai_summary === false, cr.text.slice(0, 120));
      E.ids.share = sh && sh.id;
      const pts = await api("/api/doctor", T("d"), { action: "patients" });
      check("10. the doctor sees exactly this patient and the parts shared", pts.j.patients.length === 1 && pts.j.patients[0].id === E.ids.share && pts.j.patients[0].scopes.sort().join() === "documents,labs,medicines");
      const br = await api("/api/doctor", T("d"), { action: "brief", share_id: E.ids.share }); E.metrics.brief_ms = br.ms;
      const b = br.j && br.j.brief;
      check("11. the doctor opens the source-linked brief; allergies aren't in it", br.status === 200 && !!b && !b.allergies && !br.text.includes("Synthetic penicillin") && !!br.j.annotations, "HTTP " + br.status);
      const allergy = await api("/api/doctor", T("d"), { action: "brief_source", share_id: E.ids.share, kind: "record", id: E.ids.allergy });
      const lab = await api("/api/doctor", T("d"), { action: "brief_source", share_id: E.ids.share, kind: "lab", id: E.ids.lab });
      check("12. the doctor opens a source (the lab value with its report); the unshared allergy is refused", lab.status === 200 && lab.j.item.value === "8.1" && allergy.status === 403, [lab.status, allergy.status].join(","));
      check("13. the brief flags the unread document and the software-read, unchecked value", b && b.clarify.some((c) => c.kind === "unread") && b.clarify.some((c) => c.kind === "unconfirmed"), b && b.clarify.map((c) => c.kind).join(","));
      save();
    },
    async work() {
      const q = await api("/api/doctor", T("d"), { action: "clarify", share_id: E.ids.share, kind: "lab", id: E.ids.lab, question: "Synthetic: was this HbA1c taken while fasting?" });
      check("14. the doctor asks the patient about the unchecked value", q.status === 200 && q.j.annotations.clarifications.some((c) => c.status === "open"));
      const rv = await api("/api/doctor", T("d"), { action: "fact_review", share_id: E.ids.share, kind: "lab", id: E.ids.lab, review: "correction", correction: "Synthetic: patient's paper copy shows 7.9" });
      const lab = await api("/api/doctor", T("d"), { action: "brief_source", share_id: E.ids.share, kind: "lab", id: E.ids.lab });
      check("…a clinician correction is recorded beside the value, and the original value is unchanged", rv.status === 200 && rv.j.annotations.reviews.some((x) => x.action === "correction") && lab.j.item.value === "8.1" && lab.j.item.origin === "ai_extracted");
      const n1 = await api("/api/doctor", T("d"), { action: "note_save", share_id: E.ids.share, body: "Synthetic review note (staging test): HbA1c above the report's range; asked about fasting." });
      const n2 = await api("/api/doctor", T("d"), { action: "note_save", share_id: E.ids.share, id: n1.j.annotations.notes[0].id, body: "Synthetic review note (staging test), edited: awaiting the paper report." });
      check("15. the doctor writes a review note; an edit is version 2", n1.status === 200 && n2.status === 200 && n2.j.annotations.notes[0].version === 2);
      const other = await api("/api/doctor", T("q"), { action: "clarify", share_id: E.ids.share, question: "Someone else asking a question" });
      check("…another account can't act on this share", other.status === 503 || other.status === 404 || other.status === 403 || other.status === 401, "HTTP " + other.status);
      save();
    },
    async patientSide() {
      const g = await api("/api/share", T("p"), null, "GET");
      const qs = (g.j.clinician && g.j.clinician.questions) || [], ns = (g.j.clinician && g.j.clinician.notes) || [];
      check("16. the patient sees the doctor's question, the review note (latest version) and each action in the access history",
        qs.length === 1 && ns.length === 1 && ns[0].version === 2 && ["clarify", "note", "review", "brief", "source"].every((k) => (g.j.access || []).some((a) => a.scope === k)), (g.j.access || []).map((a) => a.scope).join(","));
      E.ids.q = qs[0] && qs[0].id;
      const other = await api("/api/share", T("q"), null, "GET");
      check("…another patient sees none of it", !((other.j.clinician && other.j.clinician.questions) || []).length && !((other.j.clinician && other.j.clinician.notes) || []).length);
      save();
    },
    async revoke() {
      const d = await api("/api/doctor", T("d"), { action: "brief", share_id: E.ids.share });
      check("…the doctor sees the patient's answer", d.j.annotations.clarifications.some((c) => c.status === "answered" && /fasting/i.test(c.answer || "")), JSON.stringify(d.j.annotations.clarifications.map((c) => c.status)));
      const rv = await api("/api/share", T("p"), { action: "revoke", id: E.ids.share });
      check("17. the patient stops sharing", rv.status === 200);
      const after = await Promise.all([
        api("/api/doctor", T("d"), { action: "brief", share_id: E.ids.share }),
        api("/api/doctor", T("d"), { action: "brief_source", share_id: E.ids.share, kind: "lab", id: E.ids.lab }),
        api("/api/doctor", T("d"), { action: "clarify", share_id: E.ids.share, question: "One more question please" }),
        api("/api/doctor", T("d"), { action: "note_save", share_id: E.ids.share, body: "Late note" }),
        api("/api/doctor", T("d"), { action: "fact_review", share_id: E.ids.share, kind: "lab", id: E.ids.lab, review: "reviewed" })]);
      check("18. on the very next requests the doctor gets nothing: brief, source, question, note and review all refused (404)", after.every((x) => x.status === 404), after.map((x) => x.status).join(","));
      const mine2 = await api("/api/doctor", T("d"), { action: "notes_mine" });
      check("…the doctor can still read their own note (their record), marked as ended", mine2.status === 200 && mine2.j.items[0].share_active === false && mine2.j.items[0].notes[0].version === 2);
      save();
    },
    async afterSuspension() {
      const s = await api("/api/share", T("q"), { action: "directory", q: "Synthetic Pilot Doctor" });
      const l = await api("/api/doctor", T("d"), { action: "listing" });
      const n = await api("/api/doctor", T("d"), { action: "notes_mine" });
      const pts = await api("/api/doctor", T("d"), { action: "patients" });
      check("20. after suspension the doctor is out of the directory, can't list, can't read notes or see patients", mine(s).length === 0 && l.j.listed === false && l.j.can_list === false && n.status === 404 && (pts.status === 403 || (pts.j.patients || []).length === 0), [mine(s).length, l.j.listed, n.status, pts.status].join(","));
      const share2 = await api("/api/share", T("q"), { action: "create", doctor: E.ids.dir, scopes: ["labs"], days: 1, purpose: "consultation", confirm: true });
      check("…and nobody can start a share with them from the directory", share2.status === 404, "HTTP " + share2.status);
      save();
    },
    async cleanup() {
      const out = {};
      for (const t of Object.keys(E.people)) { const r = await fetch("/api/account", { method: "DELETE", headers: { authorization: `Bearer ${E.people[t].token}` } }); out[t] = r.status; }
      check("every synthetic account is deleted through /api/account", Object.values(out).every((s) => s === 200), JSON.stringify(out));
      for (const t of Object.keys(E.people)) { E.people[t].token = "(deleted)"; E.people[t].password = "(deleted)"; }
      sessionStorage.removeItem("pilot-state");
      for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token$/.test(k)) localStorage.removeItem(k);
      return out;
    },
  };
  return "PILOT ready";
})();
