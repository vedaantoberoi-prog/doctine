/**
 * Doctine · Stage 4 pilot screens in a real browser.
 *   Doctor: in the Doctor Brief (the REAL brief engine on synthetic data), mark a fact reviewed, confirm it, record a
 *   correction beside the original, ask the patient about one fact and in general, withdraw a question, write a review
 *   note and save a second version, rate an AI overview statement; 390 px.
 *   Patient: "From your doctors" on the Share screen, driven against the REAL /api/share handler with the database
 *   simulated: answer a question, see the note, see the actions in "Who opened what".
 * /api/doctor is stood in with the same rules as the database (tests/doctor_pilot.test.sql). Fictional people only.
 */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { SCOPES } from "../../netlify/lib/doctors/sharing.mjs";
import { STATUS_TEXT, COUNCILS, SPECIALTIES, LANGUAGES, MODES, DOCUMENT_KINDS, MAX_FILE_BYTES } from "../../netlify/lib/doctors/verification.mjs";
import { buildBrief, validateOverview } from "../../netlify/lib/doctors/brief.mjs";
import shareFn, { _resetShareCache } from "../../netlify/functions/share.mjs";
import { _resetSettingsCache } from "../../netlify/lib/settings.mjs";
import { _resetTokenCache } from "../../netlify/lib/ratelimit.mjs";
const BASE = process.env.DOCTINE_BASE || "http://localhost:8888";
const fakeSrc = readFileSync(new URL("./fake-supabase-strict.js", import.meta.url), "utf8");
const out = [], errs = [];
const check = (name, ok, d = "") => { out.push((ok ? "PASS " : "FAIL ") + name + (d ? "  — " + d : "")); console.log(out[out.length - 1]); };
const b = await chromium.launch();
const OPTIONS = { councils: COUNCILS, specialties: SPECIALTIES, languages: LANGUAGES, modes: MODES, document_kinds: DOCUMENT_KINDS, status_text: STATUS_TEXT, max_file_bytes: MAX_FILE_BYTES };
const SHARE = "f8000000-0000-0000-0000-0000000000a1", LAB = "f8000000-0000-0000-0000-00000000ab01", MED = "f8000000-0000-0000-0000-00000000ed01", DOC = "f8000000-0000-0000-0000-00000000d001";
const DATA = {
  share: { id: SHARE, scopes: ["medicines", "labs"], purpose: "consultation", note: "Synthetic: tired", created_at: "2026-12-10T00:00:00Z", expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), report_text: false, ai_summary: true },
  doctor: { name: "Synthetic Doctor One", registration_number: "SYNTHETIC-1", registration_council: "Delhi Medical Council" },
  patient: { name: "Synthetic Patient P", age: 41, sex_at_birth: "female" }, read_at: new Date().toISOString(),
  medicines: { items: [{ id: MED, name: "Synthetic metformin", strength: "500 mg", dose: "1 tablet twice daily", status: "active", start_date: "2026-05-01" }], prescriptions: [] },
  labs: { documents: [{ id: DOC, title: "Synthetic report B", category: "Lab report", document_date: "2026-11-20", provider: "Synthetic Lab", source: "scan", fields: {}, page_count: 1 }],
    rows: [{ id: LAB, document_id: DOC, test: "HbA1c", value: "8.1", unit: "%", reference_range: "4.0-5.6", flag: "H", origin: "ai_extracted", confidence: "high" }] },
};

async function doctorPage({ width = 1280 } = {}) {
  const ctx = await b.newContext({ viewport: { width, height: 900 } });
  await ctx.addInitScript({ content: fakeSrc });
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(e.message)); pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|status of 4\d\d/.test(m.text())) errs.push(m.text()); });
  const brief = buildBrief(DATA), labFact = Object.values(brief.facts).find((f) => f.source.id === LAB);
  const ann = { reviews: [], clarifications: [], notes: [] }, calls = [];
  const known = new Set(["lab|" + LAB, "medicine|" + MED, "document|" + DOC]);
  await pg.route("**/*", async (r) => {
    const u = r.request().url();
    if (u.endsWith("/api/config")) return r.fulfill({ contentType: "application/json", body: JSON.stringify({ supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "anon", accounts: "supabase", environment: "staging", features: { doctor_onboarding: true } }) });
    if (u.endsWith("/api/doctor")) {
      const send = (status, j) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(j) });
      if (!/^Bearer tok-/.test(r.request().headers().authorization || "")) return send(401, { error: "unauthorized" });
      if (r.request().method() === "GET") return send(200, { available: true, options: OPTIONS, sharing: { on: true, scopes: SCOPES, brief: true },
        application: { status: "VERIFIED", exists: true, editable: false, full_name: "Synthetic Doctor One", expires_at: new Date(Date.now() + 300 * 864e5).toISOString(), documents: [], history: [], qualifications: [], specialties: [], languages: [], consultation_modes: [], missing: [] } });
      const body = JSON.parse(r.request().postData() || "{}"); calls.push(body);
      const now = new Date().toISOString();
      if (body.action === "patients") return send(200, { patients: [{ id: SHARE, patient: { name: "Synthetic Patient P", age: 41 }, scopes: ["medicines", "labs"], purpose: "consultation", note: null, expires_at: DATA.share.expires_at }] });
      if (body.action === "brief") return send(200, { brief, annotations: ann });
      if (body.action === "brief_overview") {
        const v = validateOverview(JSON.stringify({ statements: [{ text: "The most recent HbA1c recorded is 8.1 % on 2026-11-20, read by software and not yet checked by the patient.", fact_ids: [labFact.id] }] }), brief);
        return send(200, { status: v.status, statements: v.statements, rejected: v.rejected.length, model: "claude-test" });
      }
      if (body.action === "fact_review") {
        if (!known.has(body.kind + "|" + body.id)) return send(403, { error: "forbidden" });
        if (body.review === "correction" && !(body.correction || "").trim()) return send(400, { error: "invalid", message: "write the correction (3 to 500 characters)" });
        ann.reviews.push({ id: "r" + ann.reviews.length, kind: body.kind, fact_id: body.id, action: body.review, correction: body.review === "correction" ? body.correction : null, comment: null, at: now });
        return send(200, { annotations: ann });
      }
      if (body.action === "clarify") { ann.clarifications.push({ id: "f8000000-0000-0000-0000-0000000000c" + ann.clarifications.length, kind: body.kind || null, fact_id: body.kind ? body.id : null, question: body.question, status: "open", answer: null, at: now }); return send(200, { annotations: ann }); }
      if (body.action === "clarify_withdraw") { const c = ann.clarifications.find((x) => x.id === body.id); c.status = "withdrawn"; return send(200, { annotations: ann }); }
      if (body.action === "note_save") {
        const cur = ann.notes[0];
        if (body.id) { cur.history.push(cur.body); Object.assign(cur, { body: body.body, version: cur.version + 1, updated_at: now }); }
        else ann.notes.push({ id: "f8000000-0000-0000-0000-0000000000f1", body: body.body, version: 1, history: [], updated_at: now, created_at: now });
        return send(200, { annotations: ann });
      }
      if (body.action === "ai_feedback") return send(200, { ok: true });
      return send(400, { error: "invalid_action" });
    }
    if (u.startsWith(BASE)) return r.continue();
    return r.abort();
  });
  await pg.goto(BASE + "/doctor/"); await pg.waitForSelector(".gate, .dwrap", { timeout: 10000 });
  await pg.evaluate(async () => { const c = window.supabase.createClient("https://x.supabase.co", "anon"); await c.auth.signUp({ email: "synthetic.doctor@example.test", password: "fictional-pass-1", options: { data: {} } }); });
  await pg.reload(); await pg.waitForSelector("#shared", { timeout: 10000 });
  await pg.click("#loadpts"); await pg.waitForSelector("[data-brief]", { timeout: 5000 });
  await pg.click("[data-brief]"); await pg.waitForSelector(".bwrap .bhead", { timeout: 5000 }); await pg.waitForTimeout(700);
  return { ctx, pg, calls, ann };
}
const txt = (pg, s = "body") => pg.evaluate((q) => { const e = document.querySelector(q); return e ? (e.tagName === "DETAILS" ? e.textContent : e.innerText) : ""; }, s);
const W = (pg, ms) => pg.waitForTimeout(ms);
const labRow = (pg) => pg.evaluate((id) => { const x = [...document.querySelectorAll(".fact")].find((f) => f.querySelector(`[data-rev^="lab|${id}"]`) || f.querySelector(`[data-fform^="lab|${id}"]`)); return x ? x.textContent : ""; }, LAB);

{
  const { ctx, pg, calls, ann } = await doctorPage();
  check("each fact the doctor may act on has Mark reviewed, Confirm, Correct and Ask patient", !!(await pg.$(`[data-rev="lab|${LAB}|reviewed"]`)) && !!(await pg.$(`[data-rev="lab|${LAB}|confirmed"]`)) && !!(await pg.$(`[data-fform="lab|${LAB}|correction"]`)) && !!(await pg.$(`[data-fform="lab|${LAB}|ask"]`)));
  await pg.click(`[data-rev="lab|${LAB}|reviewed"]`); await W(pg, 300);
  check("Mark reviewed records it for this fact and shows “You reviewed this”", calls.some((c) => c.action === "fact_review" && c.review === "reviewed" && c.kind === "lab" && c.id === LAB && c.share_id === SHARE) && /You reviewed this/.test(await labRow(pg)));
  await pg.click(`[data-fform="lab|${LAB}|correction"]`); await W(pg, 150);
  await pg.click("[data-fsave]"); await W(pg, 150);
  check("an empty correction is refused on the page (nothing sent)", /Write the correction/.test(await txt(pg, "#fferr")) && calls.filter((c) => c.review === "correction").length === 0);
  await pg.fill(`#ff-${LAB}`, "Repeat value 7.9 on the patient's paper copy"); await pg.click("[data-fsave]"); await W(pg, 300);
  const row = await labRow(pg);
  check("a correction appears beside the original, labelled clinician-entered, and the original value is still shown", /Your correction/.test(row) && /Repeat value 7\.9/.test(row) && /clinician-entered; the record above is unchanged/.test(row) && /HbA1c: 8\.1/.test(row));
  await pg.click(`[data-fform="lab|${LAB}|ask"]`); await W(pg, 150);
  await pg.fill(`#ff-${LAB}`, "Was this test taken while fasting?"); await pg.click("[data-fsave]"); await W(pg, 300);
  check("a question about one fact is sent with the fact and shown beside it as waiting", calls.some((c) => c.action === "clarify" && c.kind === "lab" && c.id === LAB) && /Your question · waiting/.test(await labRow(pg)));
  await pg.fill("#qnew", "Hi"); await pg.click("#qsend"); await W(pg, 150);
  check("a too-short general question is refused on the page", /Write the question/.test(await txt(pg, "#qerr")));
  await pg.fill("#qnew", "Are there any medicines you take that aren't listed?"); await pg.click("#qsend"); await W(pg, 300);
  check("a general question appears under “Your questions to the patient”, with Withdraw", /aren't listed/.test(await txt(pg, "#bqs")) && !!(await pg.$("[data-qwd]")));
  await pg.click("[data-qwd]"); await W(pg, 300);
  check("Withdraw takes it off the list", !/aren't listed/.test(await txt(pg, "#bqs")) && calls.some((c) => c.action === "clarify_withdraw"));
  const nt = await txt(pg, "#bnote");
  check("the review note says who sees it, that edits are versions, and that it isn't a consultation or prescription", /shown to the patient/.test(nt) && /new version/.test(nt) && /Not a consultation record or a prescription/.test(nt));
  await pg.click("#nsave"); await W(pg, 150);
  check("an empty note is refused on the page", /Write the note first/.test(await txt(pg, "#nerr")) && !calls.some((c) => c.action === "note_save"));
  await pg.fill("#ntext", "Synthetic review: HbA1c above the report's range; asked about fasting."); await pg.click("#nsave"); await W(pg, 300);
  await pg.fill("#ntext", "Synthetic review, edited: patient to bring the paper report."); await pg.click("#nsave"); await W(pg, 300);
  const saves = calls.filter((c) => c.action === "note_save");
  check("the second save is a new version of the same note (the first is kept)", saves.length === 2 && !saves[0].id && saves[1].id === ann.notes[0].id && ann.notes[0].history.length === 1 && /Version 2/.test(await txt(pg, "#bnote")));
  await pg.selectOption("[data-aifb='0']", "wrong_source"); await W(pg, 300);
  const fb = calls.find((c) => c.action === "ai_feedback");
  check("rating an AI statement sends the category and its fact ids, never the statement text", !!fb && fb.category === "wrong_source" && fb.index === 0 && fb.fact_ids.length === 1 && !("text" in fb) && /Thanks: recorded/.test(await txt(pg)));
  check("the overview says ratings are evaluation data only and nothing is trained on them", /evaluation data only/.test(await txt(pg)) && /doesn't train/.test(await txt(pg)));
  await ctx.close();
}
{
  const { ctx, pg } = await doctorPage({ width: 390 });
  const o = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("doctor brief with its actions at 390 px: no sideways scrolling", o <= 1, "overflow " + o);
  if (process.env.SHOTS) await pg.screenshot({ path: `${process.env.SHOTS}/pilot-brief-390.png`, fullPage: true });
  await ctx.close();
}

// ── patient ──
const UID = "f7000000-0000-4000-8000-0000000000aa", QID = "f7000000-0000-4000-8000-0000000000e1";
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript({ content: fakeSrc });
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(e.message));
  const st = { q: { id: QID, share_id: SHARE, doctor: "Synthetic Doctor One", question: "Was this test taken while fasting? <img src=x onerror=\"window.__pwned=1\">", status: "open", answer: null, at: new Date().toISOString() }, calls: [] };
  const note = { id: "n1", share_id: SHARE, doctor: "Synthetic Doctor One", body: "Synthetic review note.\nSecond line.", version: 2, updated_at: new Date().toISOString(), created_at: new Date().toISOString() };
  const ok = (v) => new Response(JSON.stringify(v));
  const fetchImpl = async (url, init = {}) => {
    url = String(url); const body = init.body ? JSON.parse(init.body) : null;
    if (url.endsWith("/auth/v1/user")) return ok({ id: UID });
    if (url.endsWith("/rpc/public_settings")) return ok({ flags: { record_sharing: true }, maintenance: { on: false }, announcements: [] });
    if (url.endsWith("/rpc/rate_limit_hit")) return ok([{ allowed: true, hits: 1, reset_at: new Date(Date.now() + 6e5).toISOString() }]);
    st.calls.push({ fn: url.split("/rpc/")[1], body });
    if (url.endsWith("/rpc/share_list")) return ok({ shares: [], access: [{ doctor: "Synthetic Doctor One", scope: "clarify", at: new Date().toISOString() }, { doctor: "Synthetic Doctor One", scope: "note", at: new Date().toISOString() }] });
    if (url.endsWith("/rpc/patient_clinician_items")) return ok({ questions: [st.q], notes: [note] });
    if (url.endsWith("/rpc/patient_clarification_answer")) { Object.assign(st.q, { status: "answered", answer: body.p_answer }); return ok({ questions: [st.q], notes: [note] }); }
    return new Response("{}", { status: 404 });
  };
  const env = { SUPABASE_URL: "https://fictional.supabase.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service-fictional", RATE_LIMIT_SECRET: "r".repeat(40) };
  await ctx.route("**/*", async (r) => { const u = r.request().url();
    if (u.endsWith("/api/config")) return r.fulfill({ contentType: "application/json", body: JSON.stringify({ supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "anon", accounts: "supabase", features: { record_sharing: true } }) });
    if (u.includes("/api/share")) { _resetShareCache(); _resetSettingsCache(); _resetTokenCache(); const rq = r.request();
      const res = await shareFn(new Request(u, { method: rq.method(), headers: rq.headers(), body: rq.method() === "POST" ? rq.postData() : undefined }), {}, { env, fetchImpl, log: () => {} });
      return r.fulfill({ status: res.status, contentType: "application/json", body: await res.text() }); }
    if (u.startsWith(BASE)) return r.continue(); return r.abort(); });
  await pg.goto(BASE + "/index.html"); await pg.waitForTimeout(700);
  await pg.click("[data-auth=register]"); await pg.fill("input[name=name]", "Asha"); await pg.fill("input[name=email]", `asha${Math.random().toString(16).slice(2, 8)}@example.com`); await pg.fill("input[name=pw]", "secret1234"); await pg.check("input[name=ack]"); await pg.click("#rf button.pri"); await pg.waitForTimeout(700);
  await pg.evaluate(() => go("sharing")); await pg.waitForTimeout(900);
  const t = await txt(pg, "#shclin");
  check("patient: “From your doctors” shows the question waiting for an answer and who asked", /From your doctors/.test(t) && /Questions waiting for your answer/.test(t) && /Synthetic Doctor One/.test(t));
  check("patient: the question is shown as text; markup in it never runs", /<img src=x onerror=/.test(t) && !(await pg.evaluate(() => window.__pwned)) && !(await pg.$("#shclin img")));
  check("patient: the review note is shown as the doctor's, edited, and not a consultation, diagnosis or prescription", /Review notes/.test(t) && /Second line/.test(t) && /edited/.test(t) && /Not a consultation, diagnosis or prescription/.test(t));
  check("patient: “Who opened what” names the doctor's question and note", /asked you a question/.test(await txt(pg)) && /wrote a review note/.test(await txt(pg)));
  await pg.click(`[data-shans="${QID}"]`); await pg.waitForTimeout(300);
  check("patient: an empty answer is refused on the page (nothing sent)", /Write your answer first/.test(await txt(pg)) && !st.calls.some((c) => c.fn === "patient_clarification_answer"));
  await pg.fill(`#shans-${QID}`, "Yes, I was fasting."); await pg.click(`[data-shans="${QID}"]`); await pg.waitForTimeout(700);
  const c = st.calls.find((x) => x.fn === "patient_clarification_answer");
  check("patient: the answer is sent for the person in the sign-in token and moves to Answered", !!c && c.body.p_patient === UID && c.body.p_id === QID && /Answered/.test(await txt(pg, "#shclin")) && /You answered: Yes, I was fasting\./.test(await txt(pg, "#shclin")));
  const o = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("patient screen at 390 px: no sideways scrolling", o <= 1, "overflow " + o);
  await ctx.close();
}
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await b.close();
const failed = out.filter((l) => l.startsWith("FAIL")).length;
console.log(failed ? `${out.length - failed} pilot checks passed, ${failed} FAILED` : `all ${out.length} pilot checks passed`);
process.exitCode = failed ? 1 : 0;
