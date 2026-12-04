/**
 * Doctine · data-quality checks (netlify/lib/quality/checks.mjs) and /api/quality. Run: node tests/quality.test.mjs
 * Fictional data only.
 */
import assert from "node:assert/strict";
import { qualityReport, summarize, DIMENSIONS } from "../netlify/lib/quality/checks.mjs";
import handler, { readRows } from "../netlify/functions/quality.mjs";

let passed = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log("  ✓", name); } catch (e) { failed++; console.error("  ✗", name, "\n     ", e.stack.split("\n").slice(0, 3).join("\n      ")); } };
const today = "2026-12-04";
const codes = (r) => r.issues.map((i) => i.code).sort();
const good = {
  profile: { date_of_birth: "1980-05-01", sex_at_birth: "female", history_answers: { allergies: "nka", conditions: "yes" }, weight_kg: 70, updated_at: "2026-11-01T00:00:00Z" },
  records: [{ id: "r1", kind: "condition", title: "Type 2 diabetes", status: "controlled", source: "user", updated_at: "2026-10-01T00:00:00Z" }],
  medicines: [{ id: "m1", name: "Metformin", dose: "500 mg twice daily", status: "active", start_date: "2026-01-10", updated_at: "2026-11-20T00:00:00Z" }],
  documents: [{ id: "d1", client_id: 1, title: "HbA1c – Lab – 2 Nov 2026", category: "Lab report", document_date: "2026-11-02", fields: { HbA1c: "6.9 %" }, file_hash: "aa" }],
  labs: [{ id: "l1", document_id: "d1", test: "HbA1c", value: "6.9", unit: "%", origin: "ai_extracted" }],
  vitals: [{ kind: "weight", value: 71, measured_at: "2026-11-25T08:00:00Z" }],
};

console.log("data-quality checks");
await test("a complete, consistent, confirmed record passes every applicable check (score 100)", () => {
  const r = qualityReport(good, { today });
  assert.deepEqual(r.issues, []); assert.equal(r.score, 100); assert.ok(r.checked >= 12);
  assert.deepEqual(Object.keys(r.dimensions), DIMENSIONS);
});
await test("an empty record: missing date of birth, sex and allergy answer are flagged; checks that don't apply don't run", () => {
  const r = qualityReport({}, { today });
  assert.deepEqual(codes(r), ["allergies_unanswered", "profile_birth_date_missing", "profile_sex_missing"]);
  assert.equal(r.checked, 3); assert.equal(r.score, 0);
  assert.equal(r.issues[0].severity, "important");
});
await test("\"no known allergies\" counts as answered; an empty list alone does not", () => {
  assert.ok(!codes(qualityReport({ profile: { history_answers: { allergies: "nka" } } }, { today })).includes("allergies_unanswered"));
  assert.ok(codes(qualityReport({ profile: { history_answers: {} } }, { today })).includes("allergies_unanswered"));
});
await test("duplicates: the same current medicine twice (\"Tab Dolo 650\" / \"dolo 650\"), the same file uploaded twice", () => {
  const r = qualityReport({ ...good, medicines: [...good.medicines, { id: "m2", name: "Tab. Dolo 650", dose: "1 tab", status: "active", start_date: "2026-11-01", updated_at: "2026-11-01" }, { id: "m3", name: "dolo 650", dose: "1 tab", status: "active", start_date: "2026-11-02", updated_at: "2026-11-02" }],
    documents: [...good.documents, { ...good.documents[0], id: "d2", client_id: 2 }] }, { today });
  const med = r.issues.find((i) => i.code === "medicine_duplicate");
  assert.equal(med.count, 2); assert.deepEqual(med.items.map((x) => x.id).sort(), ["m2", "m3"]);
  assert.equal(r.issues.find((i) => i.code === "document_duplicate").count, 2);
});
await test("conflicts: \"no known allergies\" with an allergy listed; a current medicine past its end date; two readings of one test disagree", () => {
  const r = qualityReport({ ...good,
    records: [...good.records, { id: "a1", kind: "allergy", title: "Penicillin", source: "user" }],
    medicines: [{ ...good.medicines[0], end_date: "2026-11-30" }],
    labs: [...good.labs, { id: "l2", document_id: "d1", test: "HbA1c", value: "9.6", unit: "%", origin: "ai_extracted" }] }, { today });
  for (const c of ["allergy_answer_conflict", "medicine_past_end_date", "lab_value_conflict"]) assert.ok(codes(r).includes(c), c);
  assert.equal(r.issues[0].code, "allergy_answer_conflict", "safety-relevant findings come first");
});
await test("confirmation: an AI lab reading the person never confirmed is flagged, never counted as confirmed", () => {
  const r = qualityReport({ ...good, documents: [{ ...good.documents[0], fields: {} }] }, { today });
  const i = r.issues.find((x) => x.code === "lab_unconfirmed");
  assert.equal(i.count, 1); assert.equal(r.provenance.ai_unconfirmed, 1); assert.equal(r.provenance.person_confirmed, 0);
});
await test("freshness: a current medicine untouched for over 6 months; a weight over a year old; the newest lab over a year old", () => {
  const r = qualityReport({ ...good, medicines: [{ ...good.medicines[0], updated_at: "2026-03-01T00:00:00Z" }], vitals: [],
    profile: { ...good.profile, updated_at: "2025-06-01T00:00:00Z" }, documents: [{ ...good.documents[0], document_date: "2025-01-01" }] }, { today });
  for (const c of ["medicines_not_reviewed", "weight_old", "labs_old"]) assert.ok(codes(r).includes(c), c);
});
await test("weight conflict only when a recent reading differs by more than 10%", () => {
  assert.ok(codes(qualityReport({ ...good, vitals: [{ kind: "weight", value: 80, measured_at: "2026-11-25T08:00:00Z" }] }, { today })).includes("weight_conflict"));
  assert.ok(!codes(qualityReport({ ...good, vitals: [{ kind: "weight", value: 80, measured_at: "2026-01-01T08:00:00Z" }] }, { today })).includes("weight_conflict"));
});
await test("a lab number without a unit is flagged; text results (\"Negative\") are not", () => {
  const r = qualityReport({ ...good, labs: [{ id: "x", document_id: "d1", test: "TSH", value: "3.1" }, { id: "y", document_id: "d1", test: "Urine sugar", value: "Negative" }] }, { today });
  assert.equal(r.issues.find((i) => i.code === "lab_unit_missing").count, 1);
});
await test("the admin summary carries codes and counts only: no ids, labels or record text", () => {
  const r = qualityReport({ ...good, records: [...good.records, { id: "a1", kind: "allergy", title: "Penicillin", source: "user" }] }, { today });
  const s = summarize(r), text = JSON.stringify(s);
  assert.deepEqual(Object.keys(s).sort(), ["checked", "issues", "passed", "score", "version"]);
  for (const bad of ["Penicillin", "a1", "Metformin", "label", "items"]) assert.ok(!text.includes(bad), bad);
});
await test("items per finding are capped at 20", () => {
  const meds = Array.from({ length: 30 }, (_, i) => ({ id: "m" + i, name: "Med " + i, dose: "Not recorded", status: "active", start_date: "2026-11-01", updated_at: "2026-11-01" }));
  const i = qualityReport({ ...good, medicines: meds }, { today }).issues.find((x) => x.code === "medicine_dose_missing");
  assert.equal(i.count, 30); assert.equal(i.items.length, 20);
});

console.log("/api/quality");
const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon" };
const fakeFetch = (tables) => async (url, init = {}) => {
  const u = new URL(url);
  if (u.pathname === "/auth/v1/user") return new Response(JSON.stringify(init.headers.authorization === "Bearer good" ? { id: "11111111-1111-1111-1111-111111111111" } : {}), { status: init.headers.authorization === "Bearer good" ? 200 : 401 });
  const t = u.pathname.split("/").pop();
  if (init.headers.authorization !== "Bearer good") return new Response("[]", { status: 401 });
  if (!(t in tables)) return new Response('{"message":"relation does not exist"}', { status: 404 });
  return new Response(JSON.stringify(tables[t]), { status: 200 });
};
await test("signed-out requests are refused; only GET is answered", async () => {
  assert.equal((await handler(new Request("https://a/api/quality"), {}, { env, fetchImpl: fakeFetch({}) })).status, 401);
  assert.equal((await handler(new Request("https://a/api/quality", { method: "POST" }), {}, { env, fetchImpl: fakeFetch({}) })).status, 405);
});
await test("reads only the person's own tables with their token; a table missing on an older database counts as empty", async () => {
  const seen = [];
  const f = fakeFetch({ health_profiles: [good.profile], health_records: good.records, medicines: good.medicines, documents: good.documents, lab_results: good.labs });
  const spy = async (url, init) => { seen.push(new URL(url).pathname); return f(url, init); };
  const res = await handler(new Request("https://a/api/quality", { headers: { authorization: "Bearer good" } }), {}, { env, fetchImpl: spy });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(typeof body.score, "number"); assert.ok(Array.isArray(body.issues));
  assert.ok(seen.every((p) => p.startsWith("/rest/v1/") || p === "/auth/v1/user"));
  assert.ok(!seen.some((p) => p.includes("rpc/data_quality_event_add")), "no service key → no event recorded");
});
await test("readRows asks for no contact details", async () => {
  const cols = [];
  await readRows({ select: async (t, o) => { cols.push(o.columns); return []; } });
  assert.ok(!cols.join(",").match(/full_name|phone|email|address/));
});

await test("documents nothing was read from are flagged as unread (important); text, details or results count as read; skipped if pages can't be checked", () => {
  const docs = [{ id: "d1", title: "Medical document", fields: {} }, { id: "d2", title: "Thyroid (text only)", fields: {} }, { id: "d3", title: "CBC", fields: { Hb: "13" } }, { id: "d4", title: "Lipids", fields: {} }];
  const labs = [{ id: "l1", document_id: "d4", test: "LDL", value: "120", unit: "mg/dL" }];
  const r = qualityReport({ documents: docs, labs, pages: [{ document_id: "d2" }] }, { today });
  const u = r.issues.find((i) => i.code === "document_unread");
  assert.ok(u, "flagged"); assert.equal(u.severity, "important"); assert.deepEqual(u.items.map((x) => x.id), ["d1"]); assert.match(u.title, /1 document hasn't been read yet/);
  assert.ok(!codes(qualityReport({ documents: docs, labs }, { today })).includes("document_unread"), "no page information: the check doesn't run");
});
console.log(`${passed} quality tests passed${failed ? `, ${failed} failed` : ""}`);
if (failed) process.exit(1);
