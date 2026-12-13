/**
 * Doctine · Stage 4 pilot actions on the server: the doctor's reviews, questions, notes and AI feedback on a share
 * (/api/doctor) and the patient's answers (/api/share), with Supabase simulated. The rules themselves (active share,
 * verified doctor, item within the share, append-only history, versions) are tested on PostgreSQL in
 * tests/doctor_pilot.test.sql. Fictional data only.
 */
import "./hermetic-env.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import share, { _resetShareCache } from "../netlify/functions/share.mjs";
import doctor, { _resetDoctorCache, FEEDBACK } from "../netlify/functions/doctor.mjs";
import { _resetSettingsCache } from "../netlify/lib/settings.mjs";
import { _resetTokenCache } from "../netlify/lib/ratelimit.mjs";
import { CHECKS, REGISTERS, STATUSES, EDITABLE } from "../netlify/lib/doctors/verification.mjs";

let passed = 0, failed = 0; const results = [];
const test = async (name, fn) => { try { await fn(); passed++; results.push({ name, status: "passed" }); console.log("  ✓ " + name); } catch (e) { failed++; results.push({ name, status: "failed", error: String(e && e.message).slice(0, 300) }); console.log("  ✗ " + name + "\n      " + (e && e.stack || e).toString().split("\n").slice(0, 4).join("\n      ")); } };

const SQL = readFileSync(new URL("../supabase/migrations/20261215000000_doctor_pilot.sql", import.meta.url), "utf8");
console.log("pilot rules");
await test("the five checks and the registers match the database's rules", () => {
  assert.deepEqual(Object.keys(CHECKS).sort(), ["contact", "identity", "qualification", "registration", "specialty"]);
  for (const k of ["identity", "registration", "qualification", "contact"]) { assert.equal(CHECKS[k].required, "verified"); assert.match(SQL, new RegExp(`ck->>'${k}' is distinct from 'verified'`)); }
  assert.deepEqual(CHECKS.specialty.values, ["verified", "self_declared"]); assert.match(SQL, /ck->>'specialty', ''\) not in \('verified', 'self_declared'\)/);
  assert.deepEqual(Object.keys(REGISTERS).sort(), ["nmr", "state_council", "upir"]); assert.match(SQL, /not in \('upir', 'nmr', 'state_council'\)/);
  assert.ok(STATUSES.includes("INFO_REQUIRED") && EDITABLE.includes("INFO_REQUIRED"));
});
await test("the AI feedback categories match the database's", () => {
  const cats = SQL.match(/category\s+text not null check \(category in \(([^)]+)\)\)/)[1].match(/'([a-z_]+)'/g).map((x) => x.slice(1, -1));
  assert.deepEqual([...FEEDBACK].sort(), cats.sort());
});

console.log("/api/doctor pilot actions and /api/share answers (Supabase simulated)");
const SECRET = "sb_secret_TEST_ONLY_not_real";
const env = { SUPABASE_URL: "https://abc.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_x", SUPABASE_SERVICE_ROLE_KEY: SECRET, RATE_LIMIT_SECRET: "r".repeat(40) };
const PAT = "f8000000-0000-0000-0000-0000000000a1", DOC = "f8000000-0000-0000-0000-0000000000d1";
const SHARE = "f8000000-0000-0000-0000-0000000005a1", LAB = "f8000000-0000-0000-0000-00000000ab01", Q1 = "f8000000-0000-0000-0000-0000000000e1";
const TOKENS = { "tok-p": PAT, "tok-d": DOC };
function sim({ brief = true } = {}) {
  const db = { calls: [] };
  const ok = (v) => new Response(JSON.stringify(v)); const err = (code, status = 400, message = "") => new Response(JSON.stringify({ code, message }), { status });
  const ann = { reviews: [], clarifications: [], notes: [] };
  const fetchImpl = async (url, init = {}) => {
    url = String(url); const body = init.body && typeof init.body === "string" ? JSON.parse(init.body) : null; db.calls.push({ url, body });
    if (url.endsWith("/auth/v1/user")) { const t = String((init.headers || {}).authorization || "").replace("Bearer ", ""); return TOKENS[t] ? ok({ id: TOKENS[t] }) : new Response("{}", { status: 401 }); }
    if (url.endsWith("/rpc/public_settings")) return ok({ flags: { record_sharing: true, doctor_onboarding: true, doctor_brief: brief }, maintenance: { on: false }, announcements: [] });
    if (url.endsWith("/rpc/rate_limit_hit")) return ok([{ allowed: true, hits: 1, reset_at: new Date(Date.now() + 6e5).toISOString() }]);
    if (url.endsWith("/rpc/share_list")) return ok({ shares: [], access: [] });
    if (url.endsWith("/rpc/patient_clinician_items")) return ok({ questions: [{ id: Q1, question: "Fasting?", status: "open", doctor: "Synthetic Doctor" }], notes: [] });
    if (url.endsWith("/rpc/patient_clarification_answer")) return body.p_id === Q1 ? ok({ questions: [{ id: Q1, status: "answered", answer: body.p_answer }], notes: [] }) : err("P0002", 404, "not found");
    if (url.endsWith("/rpc/brief_fact_review")) { if (body.p.action === "correction" && !body.p.correction) return err("22023", 400, "write the correction (3 to 500 characters)"); ann.reviews.push(body.p); return ok(ann); }
    if (url.endsWith("/rpc/brief_clarify")) { if (body.p_share !== SHARE) return err("P0002", 404, "not found"); ann.clarifications.push(body.p); return ok(ann); }
    if (url.endsWith("/rpc/clinician_note_save")) { ann.notes.push({ body: body.p.body, version: body.p.id ? 2 : 1 }); return ok(ann); }
    if (url.endsWith("/rpc/clinician_notes_mine")) return ok([{ share_id: SHARE, share_active: false, notes: ann.notes }]);
    if (url.endsWith("/rpc/brief_ai_feedback_add")) return ok({ ok: true });
    return new Response("{}", { status: 404 });
  };
  return { db, fetchImpl };
}
const replies = [], logs = [];
const call = async (fn, s, { token = "tok-d", method = "POST", body } = {}) => {
  _resetSettingsCache(); _resetTokenCache(); _resetShareCache(); _resetDoctorCache();
  const req = new Request("https://app.doctine.test/api/x", { method, headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const r = await fn(req, { ip: "203.0.113.10" }, { env, fetchImpl: s.fetchImpl, log: (l) => logs.push(JSON.stringify(l)) });
  const t = await r.text(); replies.push(t); let j = null; try { j = JSON.parse(t); } catch {}
  return { status: r.status, j };
};
const rpcCalls = (s, name) => s.db.calls.filter((c) => c.url.endsWith("/rpc/" + name));

await test("with the brief switched off, none of the doctor's pilot actions run", async () => {
  const s = sim({ brief: false });
  for (const action of ["fact_review", "clarify", "note_save", "notes_mine", "ai_feedback"]) assert.equal((await call(doctor, s, { body: { action, share_id: SHARE } })).status, 503, action);
  assert.equal(s.db.calls.filter((c) => /brief_|clinician_/.test(c.url)).length, 0);
});
await test("not signed in: 401", async () => { assert.equal((await call(doctor, sim(), { token: null, body: { action: "clarify", share_id: SHARE, question: "x" } })).status, 401); });
await test("fact review: the doctor id comes from the token; kind, id and action are checked before the database", async () => {
  const s = sim();
  for (const bad of [{ kind: "page", id: LAB, review: "reviewed" }, { kind: "lab", id: "x", review: "reviewed" }, { kind: "lab", id: LAB, review: "diagnosed" }, { kind: "lab", id: LAB, review: "reviewed", share_id: "nope" }])
    assert.equal((await call(doctor, s, { body: { action: "fact_review", share_id: SHARE, ...bad } })).status, 400, JSON.stringify(bad));
  const r = await call(doctor, s, { body: { action: "fact_review", share_id: SHARE, kind: "lab", id: LAB, review: "correction", correction: "Repeat value 7.9 on paper copy", p_doctor: PAT } });
  assert.equal(r.status, 200); const c = rpcCalls(s, "brief_fact_review").at(-1).body;
  assert.equal(c.p_doctor, DOC); assert.equal(c.p_share, SHARE); assert.deepEqual(c.p, { kind: "lab", id: LAB, action: "correction", correction: "Repeat value 7.9 on paper copy", comment: "" });
  const nc = await call(doctor, s, { body: { action: "fact_review", share_id: SHARE, kind: "lab", id: LAB, review: "correction" } });
  assert.equal(nc.status, 400); assert.match(nc.j.message, /write the correction/);
});
await test("questions: about a fact or general; another share is not found; withdraw by id", async () => {
  const s = sim();
  assert.equal((await call(doctor, s, { body: { action: "clarify", share_id: SHARE, question: "Was this taken fasting?", kind: "lab", id: LAB } })).status, 200);
  assert.equal((await call(doctor, s, { body: { action: "clarify", share_id: SHARE, question: "Any other medicines?" } })).status, 200);
  assert.deepEqual(rpcCalls(s, "brief_clarify")[1].body.p, { kind: "", id: "", question: "Any other medicines?" });
  assert.equal((await call(doctor, s, { body: { action: "clarify", share_id: SHARE, question: "?", kind: "page", id: LAB } })).status, 400);
  assert.equal((await call(doctor, s, { body: { action: "clarify", share_id: "f8000000-0000-0000-0000-0000000005ff", question: "Hello there" } })).status, 404);
  assert.equal((await call(doctor, s, { body: { action: "clarify_withdraw", share_id: SHARE, id: Q1 } })).status, 200);
  assert.deepEqual(rpcCalls(s, "brief_clarify").at(-1).body.p, { action: "withdraw", id: Q1 });
});
await test("notes: a new note or a new version of one; over-long notes are refused; the doctor's own notes are listed", async () => {
  const s = sim();
  assert.equal((await call(doctor, s, { body: { action: "note_save", share_id: SHARE, body: "Synthetic review note." } })).status, 200);
  assert.equal((await call(doctor, s, { body: { action: "note_save", share_id: SHARE, body: "x".repeat(4001) } })).status, 400);
  assert.equal((await call(doctor, s, { body: { action: "note_save", share_id: SHARE, id: "not-an-id", body: "edit" } })).status, 400);
  const m = await call(doctor, s, { body: { action: "notes_mine" } }); assert.equal(m.status, 200); assert.equal(m.j.items[0].share_active, false);
});
await test("AI feedback: only the defined categories, an integer index and plain fact ids", async () => {
  const s = sim();
  assert.equal((await call(doctor, s, { body: { action: "ai_feedback", share_id: SHARE, index: 0, category: "great" } })).status, 400);
  assert.equal((await call(doctor, s, { body: { action: "ai_feedback", share_id: SHARE, index: "0", category: "correct" } })).status, 400);
  assert.equal((await call(doctor, s, { body: { action: "ai_feedback", share_id: SHARE, index: 1, category: "wrong_source", fact_ids: ["l1", "<script>", "m2"], comment: "Cites the older report" } })).status, 200);
  assert.deepEqual(rpcCalls(s, "brief_ai_feedback_add")[0].body.p.fact_ids, ["l1", "m2"]);
});
await test("nothing the doctor or patient writes reaches the server log", async () => {
  const s = sim(); logs.length = 0;
  await call(doctor, s, { body: { action: "note_save", share_id: SHARE, body: "Secret clinical wording" } });
  await call(doctor, s, { body: { action: "clarify", share_id: SHARE, question: "Secret question wording" } });
  await call(share, s, { token: "tok-p", body: { action: "answer", id: Q1, answer: "Secret answer wording" } });
  assert.ok(!logs.join("\n").includes("Secret"));
});
await test("the patient sees doctors' questions and notes, and answers by id for themselves only", async () => {
  const s = sim();
  const g = await call(share, s, { token: "tok-p", method: "GET" }); assert.equal(g.status, 200); assert.equal(g.j.clinician.questions[0].question, "Fasting?");
  assert.equal(rpcCalls(s, "patient_clinician_items")[0].body.p_patient, PAT);
  for (const bad of [{ id: "x", answer: "yes" }, { id: Q1, answer: "" }, { id: Q1, answer: "x".repeat(1001) }, { id: Q1, answer: 5 }]) assert.equal((await call(share, s, { token: "tok-p", body: { action: "answer", ...bad } })).status, 400, JSON.stringify(bad));
  const a = await call(share, s, { token: "tok-p", body: { action: "answer", id: Q1, answer: "Yes, fasting.", p_patient: DOC } });
  assert.equal(a.status, 200); assert.equal(rpcCalls(s, "patient_clarification_answer").at(-1).body.p_patient, PAT);
  assert.equal((await call(share, s, { token: "tok-p", body: { action: "answer", id: "f8000000-0000-0000-0000-0000000000ee", answer: "x" } })).status, 404);
});
await test("no reply ever contains the server key", () => { for (const t of replies) assert.ok(!t.includes(SECRET)); });

console.log(`\n${passed} pilot tests passed${failed ? `, ${failed} FAILED` : ""}`);
if (process.env.REPORT_DIR) { const { writeFileSync, mkdirSync } = await import("node:fs"); mkdirSync(process.env.REPORT_DIR, { recursive: true }); writeFileSync(`${process.env.REPORT_DIR}/pilot.json`, JSON.stringify({ passed, failed, results }, null, 1)); }
if (failed) process.exitCode = 1;
