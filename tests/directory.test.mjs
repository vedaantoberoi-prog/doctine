/**
 * Doctine · the doctor directory: the request rules (netlify/lib/doctors/sharing.mjs), the directory actions of
 * /api/share and the listing actions of /api/doctor, with Supabase simulated. The rules themselves (only verified,
 * opted-in doctors; unlisting when verification ends; no account ids; sharing by directory id) are tested on PostgreSQL
 * in tests/doctor_directory.test.sql. Fictional data only.
 */
import "./hermetic-env.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanShare, cleanSearch } from "../netlify/lib/doctors/sharing.mjs";
import share, { _resetShareCache } from "../netlify/functions/share.mjs";
import doctor, { _resetDoctorCache } from "../netlify/functions/doctor.mjs";
import { _resetSettingsCache, DEFAULTS } from "../netlify/lib/settings.mjs";
import { _resetTokenCache } from "../netlify/lib/ratelimit.mjs";

let passed = 0, failed = 0; const results = [];
const test = async (name, fn) => { try { await fn(); passed++; results.push({ name, status: "passed" }); console.log("  ✓ " + name); } catch (e) { failed++; results.push({ name, status: "failed", error: String(e && e.message).slice(0, 300) }); console.log("  ✗ " + name + "\n      " + (e && e.stack || e).toString().split("\n").slice(0, 4).join("\n      ")); } };

const DIR_ID = "0b6f0c0e-4a3d-4c51-9a55-7e1d2f3a4b5c", GONE_ID = "0b6f0c0e-4a3d-4c51-9a55-000000000000";
const base = { scopes: ["labs"], days: 7, purpose: "consultation", confirm: true };

console.log("directory rules");
await test("a share goes to a code or a listed doctor, exactly one of the two", () => {
  assert.equal(cleanShare({ ...base, code: "ABCDEFGHJK" }).ok, true);
  const d = cleanShare({ ...base, doctor: DIR_ID.toUpperCase() });
  assert.equal(d.ok, true); assert.equal(d.share.doctor, DIR_ID); assert.equal(d.share.code, null);
  assert.equal(cleanShare({ ...base, code: "ABCDEFGHJK", doctor: DIR_ID }).ok, false);
  assert.equal(cleanShare({ ...base }).ok, false);
  for (const bad of ["x", "'; drop table", 42, DIR_ID + "0"]) assert.equal(cleanShare({ ...base, doctor: bad }).ok, false, String(bad));
  assert.equal(cleanShare({ ...base, doctor: DIR_ID, confirm: "true" }).ok, false, "a real confirmation is still needed");
});
await test("search filters are trimmed strings with length limits; anything else is refused", () => {
  assert.deepEqual(cleanSearch({ specialty: " Paediatrics ", q: "  bina   rao ", city: "", offset: 40 }).filters, { specialty: "Paediatrics", q: "bina rao", offset: 40 });
  assert.equal(cleanSearch({ q: "a".repeat(81) }).ok, false);
  assert.equal(cleanSearch({ city: { $ne: 1 } }).ok, false);
  assert.equal(cleanSearch({ offset: 99999 }).filters.offset, 1000);
  assert.equal(cleanSearch({ offset: -5 }).filters.offset, 0);
  assert.equal(cleanSearch({ language: ["English"] }).ok, false);
});
await test("the switch is off by default and is in the database's list", () => {
  assert.equal(DEFAULTS.flags.doctor_directory, false);
  const sql = readFileSync(new URL("../supabase/migrations/20261214000000_doctor_directory.sql", import.meta.url), "utf8");
  assert.match(sql, /'doctor_directory', false/); assert.match(sql, /'doctor_brief', 'doctor_directory', 'maintenance'/);
});

console.log("/api/share and /api/doctor directory actions (Supabase simulated)");
const SECRET = "sb_secret_TEST_ONLY_not_real";
const env = { SUPABASE_URL: "https://abc.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_x", SUPABASE_SERVICE_ROLE_KEY: SECRET, RATE_LIMIT_SECRET: "r".repeat(40) };
const PAT = "f7000000-0000-0000-0000-0000000000a1", DOC = "f7000000-0000-0000-0000-0000000000c1";
const TOKENS = { "tok-p": PAT, "tok-d": DOC };
const CARD = { id: DIR_ID, name: "Synthetic Asha Menon", registration_number: "SYN-L1", registration_council: "Delhi Medical Council", specialties: ["General physician"], languages: ["English"], verified: true };
function sim({ sharing = true, directory = true, onboarding = true } = {}) {
  const db = { calls: [] };
  const ok = (v) => new Response(JSON.stringify(v)); const err = (code, status = 400, message = "") => new Response(JSON.stringify({ code, message }), { status });
  const fetchImpl = async (url, init = {}) => {
    url = String(url); const body = init.body && typeof init.body === "string" ? JSON.parse(init.body) : null; db.calls.push({ url, body });
    if (url.endsWith("/auth/v1/user")) { const t = String((init.headers || {}).authorization || "").replace("Bearer ", ""); return TOKENS[t] ? ok({ id: TOKENS[t] }) : new Response("{}", { status: 401 }); }
    if (url.endsWith("/rpc/public_settings")) return ok({ flags: { record_sharing: sharing, doctor_onboarding: onboarding, doctor_brief: false, doctor_directory: directory }, maintenance: { on: false }, announcements: [] });
    if (url.endsWith("/rpc/rate_limit_hit")) return ok([{ allowed: true, hits: 1, reset_at: new Date(Date.now() + 6e5).toISOString() }]);
    if (url.endsWith("/rpc/share_list")) return ok({ shares: [], access: [] });
    if (url.endsWith("/rpc/patient_clinician_items")) return ok({ questions: [], notes: [] });
    if (url.endsWith("/rpc/brief_annotations")) return ok({ reviews: [], clarifications: [], notes: [] });
    if (url.endsWith("/rpc/directory_search")) return ok({ doctors: [CARD], total: 1, offset: body.p.offset, limit: 20, specialties: ["General physician"], languages: ["English"] });
    if (url.endsWith("/rpc/directory_doctor")) return body.p_id === DIR_ID ? ok({ ...CARD, already_sharing: false }) : err("P0002", 404, "not found");
    if (url.endsWith("/rpc/share_create")) return body.p.doctor === GONE_ID ? err("P0002", 404, "not found") : ok({ ok: true, id: "x" });
    if (url.endsWith("/rpc/practitioner_get")) return ok({ status: "VERIFIED" });
    if (url.endsWith("/rpc/practitioner_listing")) return ok({ can_list: true, listed: false, preview: { name: CARD.name } });
    if (url.endsWith("/rpc/practitioner_set_listing")) return body.p.listed && !body.p.confirm ? err("22023", 400, "please confirm") : ok({ can_list: true, listed: body.p.listed });
    return new Response("{}", { status: 404 });
  };
  return { db, fetchImpl };
}
const replies = [], logs = [];
const call = async (fn, s, { token = "tok-p", method = "POST", body } = {}) => {
  _resetSettingsCache(); _resetTokenCache(); _resetShareCache(); _resetDoctorCache();
  const req = new Request("https://app.doctine.test/api/x", { method, headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const r = await fn(req, { ip: "203.0.113.9" }, { env, fetchImpl: s.fetchImpl, log: (l) => logs.push(JSON.stringify(l)) });
  const t = await r.text(); replies.push(t); let j = null; try { j = JSON.parse(t); } catch {}
  return { status: r.status, j };
};
const rpcCalls = (s, name) => s.db.calls.filter((c) => c.url.endsWith("/rpc/" + name));

await test("switched off: no search, no profile, no sharing by directory id, no listing; sharing by code still works", async () => {
  const s = sim({ directory: false });
  for (const body of [{ action: "directory" }, { action: "directory_doctor", id: DIR_ID }, { action: "create", doctor: DIR_ID, ...base }]) {
    const r = await call(share, s, { body }); assert.equal(r.status, 503, JSON.stringify(body)); assert.match(r.j.message, /code/);
  }
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "listing" } })).status, 503);
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "set_listing", listed: true, confirm: true } })).status, 503);
  assert.equal(rpcCalls(s, "directory_search").length + rpcCalls(s, "directory_doctor").length + rpcCalls(s, "practitioner_set_listing").length + rpcCalls(s, "share_create").length, 0);
  assert.equal((await call(share, s, { body: { action: "create", code: "ABCDEFGHJK", ...base } })).status, 200);
  assert.equal((await call(share, s, { method: "GET" })).j.directory, false);
});
await test("the directory also needs record sharing on", async () => {
  const s = sim({ sharing: false, directory: true });
  assert.equal((await call(share, s, { body: { action: "directory" } })).status, 503);
});
await test("not signed in: 401, and nothing is read", async () => {
  const s = sim(); assert.equal((await call(share, s, { token: null, body: { action: "directory" } })).status, 401);
  assert.equal(rpcCalls(s, "directory_search").length, 0);
});
await test("search: the patient id comes from the sign-in token, filters are cleaned, and what was typed isn't logged", async () => {
  const s = sim(); logs.length = 0;
  const r = await call(share, s, { body: { action: "directory", specialty: "General physician", q: "  Secret   Name  ", p_patient: DOC } });
  assert.equal(r.status, 200); assert.equal(r.j.doctors[0].name, CARD.name);
  const c = rpcCalls(s, "directory_search")[0].body; assert.equal(c.p_patient, PAT); assert.deepEqual(c.p, { specialty: "General physician", q: "Secret Name", offset: 0 });
  assert.ok(!logs.join("\n").includes("Secret")); assert.ok(logs.some((l) => /"filters":\["specialty","q"\]/.test(l)));
  assert.equal((await call(share, s, { body: { action: "directory", q: "x".repeat(81) } })).status, 400);
  assert.equal(rpcCalls(s, "directory_search").length, 1);
});
await test("a profile is opened by directory id only; a doctor no longer listed is a clear 404", async () => {
  const s = sim();
  assert.equal((await call(share, s, { body: { action: "directory_doctor", id: "../../etc" } })).status, 400);
  const r = await call(share, s, { body: { action: "directory_doctor", id: DIR_ID.toUpperCase() } });
  assert.equal(r.status, 200); assert.equal(rpcCalls(s, "directory_doctor")[0].body.p_id, DIR_ID);
  const g = await call(share, s, { body: { action: "directory_doctor", id: GONE_ID } }); assert.equal(g.status, 404); assert.match(g.j.message, /isn't listed any more/);
});
await test("sharing from the directory sends the directory id and no code; the same rules apply", async () => {
  const s = sim();
  const r = await call(share, s, { body: { action: "create", doctor: DIR_ID, ...base, report_text: true, ai_summary: "yes" } });
  assert.equal(r.status, 200);
  const c = rpcCalls(s, "share_create")[0].body; assert.equal(c.p_patient, PAT); assert.equal(c.p_code, null); assert.equal(c.p.doctor, DIR_ID);
  assert.equal(c.p.report_text, true); assert.equal(c.p.ai_summary, false, "only a real true counts");
  assert.equal((await call(share, s, { body: { action: "create", doctor: DIR_ID, ...base, confirm: false } })).status, 400);
  const g = await call(share, s, { body: { action: "create", doctor: GONE_ID, ...base } }); assert.equal(g.status, 404); assert.match(g.j.message, /isn't listed any more/);
  assert.ok(logs.some((l) => /"via":"directory"/.test(l)));
});
await test("listing: the doctor id comes from the token; a yes/no is required; confirmation and city reach the database", async () => {
  const s = sim();
  const g = await call(doctor, s, { token: "tok-d", body: { action: "listing" } }); assert.equal(g.status, 200); assert.equal(rpcCalls(s, "practitioner_listing")[0].body.p_user, DOC);
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "set_listing", listed: "yes" } })).status, 400);
  assert.equal((await call(doctor, s, { token: "tok-d", body: { action: "set_listing", listed: true, city: "x".repeat(61) } })).status, 400);
  const nc = await call(doctor, s, { token: "tok-d", body: { action: "set_listing", listed: true, confirm: "true" } });
  assert.equal(nc.status, 400); assert.match(nc.j.message, /please confirm/);
  const ok = await call(doctor, s, { token: "tok-d", body: { action: "set_listing", listed: true, confirm: true, city: "Pune", p_user: PAT } });
  assert.equal(ok.status, 200); const c = rpcCalls(s, "practitioner_set_listing").at(-1).body; assert.equal(c.p_user, DOC); assert.deepEqual(c.p, { listed: true, confirm: true, city: "Pune" });
  assert.equal((await call(doctor, s, { token: "tok-d", method: "GET" })).j.sharing.directory, true);
});
await test("no reply ever contains the server key", () => { for (const t of replies) assert.ok(!t.includes(SECRET)); });

console.log(`\n${passed} directory tests passed${failed ? `, ${failed} FAILED` : ""}`);
if (process.env.REPORT_DIR) { const { writeFileSync, mkdirSync } = await import("node:fs"); mkdirSync(process.env.REPORT_DIR, { recursive: true }); writeFileSync(`${process.env.REPORT_DIR}/directory.json`, JSON.stringify({ passed, failed, results }, null, 1)); }
if (failed) process.exitCode = 1;
