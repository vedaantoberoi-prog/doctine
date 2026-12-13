/**
 * Doctine · patient-controlled record sharing: the request rules (netlify/lib/doctors/sharing.mjs), /api/share and the
 * doctor's side of /api/doctor, with Supabase simulated. The access rules themselves (active share, verified doctor,
 * only the shared parts, every opening logged) are tested on PostgreSQL in tests/sharing.test.sql. Fictional data only.
 */
import "./hermetic-env.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCOPES, PURPOSES, DAYS, cleanShare, cleanCode } from "../netlify/lib/doctors/sharing.mjs";
import share, { _resetShareCache } from "../netlify/functions/share.mjs";
import doctor, { _resetDoctorCache } from "../netlify/functions/doctor.mjs";
import { _resetSettingsCache } from "../netlify/lib/settings.mjs";
import { _resetTokenCache, limitsFor } from "../netlify/lib/ratelimit.mjs";

let passed = 0, failed = 0; const results = [];
const test = async (name, fn) => { try { await fn(); passed++; results.push({ name, status: "passed" }); console.log("  ✓ " + name); } catch (e) { failed++; results.push({ name, status: "failed", error: String(e && e.message).slice(0, 300) }); console.log("  ✗ " + name + "\n      " + (e && e.stack || e).toString().split("\n").slice(0, 4).join("\n      ")); } };

console.log("sharing rules");
await test("the parts, purposes and durations match the database's lists", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261127000000_record_sharing.sql", import.meta.url), "utf8");
  const scopes = sql.match(/scopes <@ array\[([^\]]+)\]/)[1].match(/'([a-z_]+)'/g).map((x) => x.slice(1, -1));
  assert.deepEqual(scopes.sort(), Object.keys(SCOPES).sort());
  const purposes = sql.match(/purpose in \(([^)]+)\)/)[1].match(/'([a-z_]+)'/g).map((x) => x.slice(1, -1));
  assert.deepEqual(purposes.sort(), Object.keys(PURPOSES).sort());
  assert.match(sql, /days not in \(1, 7, 30\)/); assert.deepEqual([...DAYS], [1, 7, 30]);
});
await test("a share request needs a well-formed code, at least one known part, 1/7/30 days, a purpose and a real confirmation", () => {
  const ok = cleanShare({ code: "abcd-efgh-jk", scopes: ["medicines", "medicines", "allergies"], days: "7", purpose: "consultation", confirm: true, note: "  fever  " });
  assert.ok(ok.ok, ok.error); assert.equal(ok.share.code, "ABCDEFGHJK"); assert.deepEqual(ok.share.scopes, ["medicines", "allergies"]); assert.equal(ok.share.days, 7); assert.equal(ok.share.note, "fever");
  for (const bad of [{ code: "ABCDEFGHIO" }, { scopes: [] }, { scopes: ["everything"] }, { days: 90 }, { purpose: "marketing" }, { confirm: "true" }])
    assert.equal(cleanShare({ code: "ABCDEFGHJK", scopes: ["medicines"], days: 7, purpose: "consultation", confirm: true, ...bad }).ok, false, JSON.stringify(bad));
  assert.equal(cleanCode(" ab-cd "), "ABCD");
});
await test("lookups are rate-limited more tightly than ordinary use", () => {
  const u = limitsFor("share", "user", {}), d = limitsFor("doctor", "user", {});
  assert.ok(u[0][1] <= 60 && u[0][1] < d[0][1]);
});

console.log("/api/share and the doctor's side of /api/doctor (Supabase simulated)");
const SECRET = "sb_secret_TEST_ONLY_not_real";
const env = { SUPABASE_URL: "https://abc.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_x", SUPABASE_SERVICE_ROLE_KEY: SECRET, RATE_LIMIT_SECRET: "r".repeat(40) };
const PAT = "f6000000-0000-0000-0000-0000000000a1", DOC = "f6000000-0000-0000-0000-0000000000d1";
const TOKENS = { "tok-p": PAT, "tok-d": DOC };
const SHARE = "f6000000-0000-0000-0000-0000000000e1", GONE = "f6000000-0000-0000-0000-0000000000e9", LAB = "f6000000-0000-0000-0000-00000000ab01";
const BRIEF_DATA = (ai) => ({ share: { id: SHARE, scopes: ["allergies", "labs"], purpose: "consultation", note: "Synthetic: tired", created_at: "2026-12-10T00:00:00Z", expires_at: "2026-12-17T00:00:00Z", report_text: false, ai_summary: ai },
  patient: { name: "Synthetic Patient P", age: 41 }, doctor: { name: "Synthetic Doctor One" }, read_at: "2026-12-13T00:00:00Z",
  allergies: { items: [{ id: "f6000000-0000-0000-0000-00000000ec01", title: "Synthetic penicillin", certainty: "confirmed", reaction: "rash", source: "user" }], answer: "yes" },
  labs: { documents: [{ id: "f6000000-0000-0000-0000-00000000d002", title: "Synthetic report", category: "Lab report", document_date: "2026-11-20", source: "scan", fields: {} }],
    rows: [{ id: LAB, document_id: "f6000000-0000-0000-0000-00000000d002", test: "HbA1c", value: "8.1", unit: "%", reference_range: "4.0-5.6", origin: "ai_extracted", confidence: "high" }] } });
function sim({ sharing = true, onboarding = true, brief = true, aiAllowed = true } = {}) {
  const db = { calls: [] };
  const ok = (v) => new Response(JSON.stringify(v)); const err = (code, status = 400, message = "") => new Response(JSON.stringify({ code, message }), { status });
  const fetchImpl = async (url, init = {}) => {
    url = String(url); const body = init.body && typeof init.body === "string" ? JSON.parse(init.body) : null; db.calls.push({ url, body });
    if (url.endsWith("/auth/v1/user")) { const t = String((init.headers || {}).authorization || "").replace("Bearer ", ""); return TOKENS[t] ? ok({ id: TOKENS[t] }) : new Response("{}", { status: 401 }); }
    if (url.endsWith("/rpc/public_settings")) return ok({ flags: { record_sharing: sharing, doctor_onboarding: onboarding, doctor_brief: brief }, maintenance: { on: false }, announcements: [] });
    if (url.endsWith("/rpc/doctor_brief_data")) {
      if (body.p_share === GONE) return err("P0002", 404, "not found");
      if (body.p_purpose === "brief_ai" && !aiAllowed) return err("42501", 403, "the patient did not allow an AI overview");
      return ok(BRIEF_DATA(aiAllowed));
    }
    if (url.endsWith("/rpc/doctor_brief_source")) return body.p_kind === "page" ? err("42501", 403, "the patient did not share report text") : ok({ kind: body.p_kind, item: { id: body.p_id }, document: null });
    if (url.endsWith("/rpc/rate_limit_hit")) return ok([{ allowed: true, hits: 1, reset_at: new Date(Date.now() + 6e5).toISOString() }]);
    if (url.endsWith("/rpc/share_list")) return ok({ shares: [], access: [] });
    if (url.endsWith("/rpc/patient_clinician_items")) return ok({ questions: [], notes: [] });
    if (url.endsWith("/rpc/brief_annotations")) return ok({ reviews: [], clarifications: [], notes: [] });
    if (url.endsWith("/rpc/share_lookup")) return body.p_code === "ABCDEFGHJK" ? ok({ name: "Dr Meera Fictional", registration_number: "DMC/12345", verified: true }) : err("P0002", 404);
    if (url.endsWith("/rpc/share_create")) return body.p.scopes.includes("labs") ? err("22023", 400, "you are already sharing with this doctor; stop that share first to change it") : ok({ ok: true, id: "x" });
    if (url.endsWith("/rpc/share_revoke")) return ok({ ok: true });
    if (url.endsWith("/rpc/practitioner_get")) return ok({ status: "VERIFIED" });
    if (url.endsWith("/rpc/practitioner_share_code")) return ok({ code: "ABCDEFGHJK" });
    if (url.endsWith("/rpc/doctor_shares")) return ok([{ id: "s1", patient: { name: "Asha Patient Fictional" } }]);
    if (url.endsWith("/rpc/doctor_share_record")) return body.p_scope === "labs" ? err("42501", 403, "that part was not shared") : ok({ scope: body.p_scope, data: { items: [] } });
    return new Response("{}", { status: 404 });
  };
  return { db, fetchImpl };
}
const replies = [];
const logs = [];
const call = async (fn, s, { token = "tok-p", method = "POST", body, aiFetch } = {}) => {
  _resetSettingsCache(); _resetTokenCache(); _resetShareCache(); _resetDoctorCache();
  const req = new Request("https://app.doctine.test/api/x", { method, headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const r = await fn(req, { ip: "203.0.113.8" }, { env, fetchImpl: s.fetchImpl, ...(aiFetch ? { aiFetch } : {}), log: (l) => logs.push(JSON.stringify(l)) });
  const t = await r.text(); replies.push(t); let j = null; try { j = JSON.parse(t); } catch {}
  return { status: r.status, j };
};
const rpcCalls = (s, name) => s.db.calls.filter((c) => c.url.endsWith("/rpc/" + name));

await test("switched off: /api/share refuses everything, and the doctor's sharing actions too", async () => {
  const s = sim({ sharing: false });
  const r = await call(share, s, { method: "GET" }); assert.equal(r.status, 503); assert.equal(r.j.error, "switched_off");
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "patients" } })).status, 503);
  assert.equal(rpcCalls(s, "doctor_shares").length + rpcCalls(s, "share_list").length, 0);
});
await test("not signed in: 401", async () => { assert.equal((await call(share, sim(), { token: null, method: "GET" })).status, 401); });
await test("GET lists my shares with the form's choices", async () => {
  const s = sim(); const r = await call(share, s, { method: "GET" });
  assert.equal(r.status, 200); assert.ok(r.j.options.scopes.medicines && r.j.options.days.includes(30)); assert.equal(rpcCalls(s, "share_list")[0].body.p_patient, PAT);
});
await test("lookup: a malformed code never reaches the database; a good one is cleaned first", async () => {
  const s = sim();
  assert.equal((await call(share, s, { body: { action: "lookup", code: "x'; drop" } })).status, 400);
  assert.equal(rpcCalls(s, "share_lookup").length, 0);
  const r = await call(share, s, { body: { action: "lookup", code: "abcde-fghjk" } }); assert.equal(r.status, 200); assert.equal(r.j.doctor.registration_number, "DMC/12345");
  assert.equal(rpcCalls(s, "share_lookup")[0].body.p_code, "ABCDEFGHJK");
  const nf = await call(share, s, { body: { action: "lookup", code: "ZZZZZZZZZZ" } }); assert.equal(nf.status, 404); assert.match(nf.j.message, /No verified doctor/);
});
await test("create: refused without confirmation; the person comes from the token; database refusals are explained", async () => {
  const s = sim();
  assert.equal((await call(share, s, { body: { action: "create", code: "ABCDEFGHJK", scopes: ["medicines"], days: 7, purpose: "consultation" } })).status, 400);
  assert.equal(rpcCalls(s, "share_create").length, 0);
  const r = await call(share, s, { body: { action: "create", code: "ABCDEFGHJK", scopes: ["medicines", "allergies"], days: 7, purpose: "consultation", confirm: true, p_patient: DOC } });
  assert.equal(r.status, 200); const c = rpcCalls(s, "share_create")[0].body; assert.equal(c.p_patient, PAT); assert.equal(c.p_code, "ABCDEFGHJK"); assert.equal(c.p.code, undefined);
  const dup = await call(share, s, { body: { action: "create", code: "ABCDEFGHJK", scopes: ["labs"], days: 1, purpose: "follow_up", confirm: true } });
  assert.equal(dup.status, 400); assert.match(dup.j.message, /already sharing/);
});
await test("revoke needs a real id", async () => {
  const s = sim();
  assert.equal((await call(share, s, { body: { action: "revoke", id: "../x" } })).status, 400);
  assert.equal((await call(share, s, { body: { action: "revoke", id: "f6000000-0000-0000-0000-0000000000e1" } })).status, 200);
  assert.equal(rpcCalls(s, "share_revoke")[0].body.p_patient, PAT);
});
await test("doctor: GET says whether sharing is on; the code, the patient list and one shared part, each for the signed-in doctor only", async () => {
  const s = sim();
  const g = await call(doctor, s, { token: "tok-d", method: "GET" }); assert.equal(g.j.sharing.on, true);
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "share_code" } })).j.code, "ABCDEFGHJK");
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "patients" } })).j.patients.length, 1);
  const r = await call(doctor, s, { token: "tok-d", body: { action: "patient_record", share_id: "f6000000-0000-0000-0000-0000000000e1", scope: "medicines", p_doctor: PAT } });
  assert.equal(r.status, 200); const c = rpcCalls(s, "doctor_share_record")[0].body; assert.equal(c.p_doctor, DOC); assert.equal(c.p_scope, "medicines");
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "patient_record", share_id: "f6000000-0000-0000-0000-0000000000e1", scope: "everything" } })).status, 400);
  const f = await call(doctor, s, { token: "tok-d", body: { action: "patient_record", share_id: "f6000000-0000-0000-0000-0000000000e1", scope: "labs" } }); assert.equal(f.status, 403);
});
await test("brief: switched off (doctor_brief or record_sharing) refuses before any database call", async () => {
  for (const o of [{ brief: false }, { sharing: false }]) {
    const s = sim(o);
    for (const action of ["brief", "brief_overview", "brief_source"]) assert.equal((await call(doctor, s, { token: "tok-d", body: { action, share_id: SHARE, kind: "lab", id: LAB } })).status, 503);
    assert.equal(rpcCalls(s, "doctor_brief_data").length + rpcCalls(s, "doctor_brief_source").length, 0);
  }
});
await test("brief: the doctor is the one in the token, never an id in the request; the reply is the organised brief", async () => {
  const s = sim(); logs.length = 0;
  const r = await call(doctor, s, { token: "tok-d", body: { action: "brief", share_id: SHARE, p_doctor: PAT, p_purpose: "brief_ai" } });
  assert.equal(r.status, 200); const c = rpcCalls(s, "doctor_brief_data")[0].body;
  assert.equal(c.p_doctor, DOC); assert.equal(c.p_share, SHARE); assert.equal(c.p_purpose, "brief");
  assert.match(r.j.brief.allergies.items[0].text, /Synthetic penicillin/); assert.ok(r.j.brief.labs.results[0].source.id === LAB);
  assert.equal((await call(doctor, s, { token: "tok-p", body: { action: "brief", share_id: SHARE } })).status, 200, "the database, not the server, decides; a patient token reaches it as itself");
  assert.equal(rpcCalls(s, "doctor_brief_data")[1].body.p_doctor, PAT);
});
await test("brief: a share that ended (revoked, expired, or a doctor no longer verified) is a 404 for every action", async () => {
  const s = sim();
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "brief", share_id: GONE } })).status, 404);
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "brief_overview", share_id: GONE } })).status, 404);
  assert.equal((await call(doctor, sim(), { token: null, body: { action: "brief", share_id: SHARE } })).status, 401);
});
await test("brief: medical content never appears in the server log", async () => {
  for (const l of logs) assert.ok(!/penicillin|HbA1c|8\.1|Synthetic Patient|tired/.test(l), l);
  assert.ok(logs.some((l) => /"action":"brief"/.test(l) && /"facts":\d+/.test(l)), "counts and timings are logged");
});
await test("brief_source: only known kinds, real ids and a page number for pages; refusals come from the database", async () => {
  const s = sim();
  for (const bad of [{ kind: "file", id: LAB }, { kind: "lab", id: "1 or 1=1" }, { kind: "page", id: LAB }, { kind: "page", id: LAB, page: "1" }, { kind: "lab", id: LAB, page: 2 }])
    assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "brief_source", share_id: SHARE, ...bad } })).status, 400, JSON.stringify(bad));
  assert.equal(rpcCalls(s, "doctor_brief_source").length, 0);
  const r = await call(doctor, s, { token: "tok-d", body: { action: "brief_source", share_id: SHARE, kind: "lab", id: LAB, p_doctor: PAT } });
  assert.equal(r.status, 200); assert.equal(rpcCalls(s, "doctor_brief_source")[0].body.p_doctor, DOC);
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "brief_source", share_id: SHARE, kind: "page", id: LAB, page: 1 } })).status, 403);
});
const aiReply = (statements) => async () => new Response(JSON.stringify({ id: "msg_x", stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: JSON.stringify({ statements }) }] }), { headers: { "content-type": "application/json" } });
await test("brief_overview: refused without the patient's permission, and no AI request is made", async () => {
  process.env.ANTHROPIC_API_KEY = "sk-test-not-real"; let calls = 0;
  const r = await call(doctor, sim({ aiAllowed: false }), { token: "tok-d", body: { action: "brief_overview", share_id: SHARE }, aiFetch: async () => { calls++; return new Response("{}"); } });
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(r.status, 200); assert.equal(r.j.status, "not_allowed"); assert.equal(calls, 0);
});
await test("brief_overview: one AI request with the brief's facts only; supported statements pass, the rest are dropped and never returned", async () => {
  process.env.ANTHROPIC_API_KEY = "sk-test-not-real"; let sent = null;
  const good = "The HbA1c recorded is 8.1 % on 2026-11-20, read by software and not yet checked by the patient.";
  const bad = "HbA1c 8.1 suggests poorly controlled diabetes; the doctor should increase metformin.";
  const s = sim();
  const brief = (await call(doctor, s, { token: "tok-d", body: { action: "brief", share_id: SHARE } })).j.brief;
  const labFact = Object.values(brief.facts).find((f) => f.source.id === LAB).id;
  const r = await call(doctor, s, { token: "tok-d", body: { action: "brief_overview", share_id: SHARE }, aiFetch: async (url, init) => { sent = JSON.parse(init.body); return aiReply([{ text: good, fact_ids: [labFact] }, { text: bad, fact_ids: [labFact] }])(); } });
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(r.status, 200); assert.equal(r.j.status, "ok"); assert.equal(r.j.statements.length, 1); assert.equal(r.j.rejected, 1);
  assert.equal(r.j.statements[0].text, good); assert.deepEqual(r.j.statements[0].sources, [{ kind: "lab", id: LAB }]);
  assert.ok(!JSON.stringify(r.j).includes("metformin"), "a rejected statement is never returned");
  assert.equal(rpcCalls(s, "doctor_brief_data").at(-1).body.p_purpose, "brief_ai");
  assert.ok(sent && sent.messages.length === 1 && !JSON.stringify(sent).includes("Synthetic: tired"), "the patient's free-text reason isn't sent to the model");
  assert.ok(!sent.tools, "no tools: the model can't fetch anything");
});
await test("brief_overview: when the AI fails, the reply says so and invents nothing", async () => {
  process.env.ANTHROPIC_API_KEY = "sk-test-not-real";
  const r = await call(doctor, sim(), { token: "tok-d", body: { action: "brief_overview", share_id: SHARE }, aiFetch: async () => new Response("{\"error\":{\"type\":\"overloaded_error\"}}", { status: 529 }) });
  const r2 = await call(doctor, sim(), { token: "tok-d", body: { action: "brief_overview", share_id: SHARE }, aiFetch: aiReply("not a list") });
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(r.j.status, "unavailable"); assert.ok(!r.j.statements);
  assert.equal(r2.j.status, "rejected"); assert.deepEqual(r2.j.statements, []);
  const r3 = await call(doctor, sim(), { token: "tok-d", body: { action: "brief_overview", share_id: SHARE } });
  assert.equal(r3.j.status, "unavailable"); assert.equal(r3.j.reason, "not_configured");
});
await test("share: the two extra choices pass through only when actually ticked, and report text needs test results or documents", async () => {
  const s = sim();
  await call(share, s, { body: { action: "create", code: "ABCDEFGHJK", scopes: ["allergies", "documents"], days: 7, purpose: "consultation", confirm: true, report_text: true, ai_summary: "yes" } });
  const c = rpcCalls(s, "share_create")[0].body.p; assert.equal(c.report_text, true); assert.equal(c.ai_summary, false);
  const r = await call(share, s, { body: { action: "create", code: "ABCDEFGHJK", scopes: ["medicines"], days: 7, purpose: "consultation", confirm: true, report_text: true } });
  assert.equal(r.status, 400); assert.equal(rpcCalls(s, "share_create").length, 1);
  assert.ok((await call(share, s, { method: "GET" })).j.options.extras.ai_summary.hint.includes("Anthropic"));
});
await test("no reply ever contains the server key", () => { for (const t of replies) assert.ok(!t.includes(SECRET)); });

console.log(`\n${passed} sharing tests passed${failed ? `, ${failed} FAILED` : ""}`);
if (process.env.REPORT_DIR) { const { writeFileSync, mkdirSync } = await import("node:fs"); mkdirSync(process.env.REPORT_DIR, { recursive: true }); writeFileSync(`${process.env.REPORT_DIR}/sharing.json`, JSON.stringify({ passed, failed, results }, null, 1)); }
if (failed) process.exitCode = 1;
