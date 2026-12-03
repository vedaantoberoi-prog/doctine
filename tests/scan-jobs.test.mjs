/**
 * Doctine · the document-reading job ledger as /api/scan uses it (netlify/lib/scan-jobs.mjs, migration
 * 20261204010000_scan_jobs). Run: node tests/scan-jobs.test.mjs
 * The database functions and the AI provider are stand-ins; the SQL itself is checked in tests/scan_jobs.test.sql.
 */
import "./hermetic-env.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.ANTHROPIC_API_KEY = "test-key-not-real";
process.env.SUPABASE_URL = "https://abc.supabase.co"; process.env.SUPABASE_ANON_KEY = "sb_publishable_test";
const { default: scan } = await import("../netlify/functions/scan.mjs");
const { refusalFor, JOB_RE } = await import("../netlify/lib/scan-jobs.mjs");

let passed = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log("  ✓", name); } catch (e) { failed++; console.error("  ✗", name, "\n     ", e.stack.split("\n").slice(0, 3).join("\n      ")); } };
const UID = "bbbbbbbb-0000-4000-8000-00000000000b", JOB = "5d0c1f6a-2b9e-4c41-9a1e-1f2a3b4c5d6e";
let startReply = { state: "started", attempt: 1, max_attempts: 3 }, ai = { status: 200 }, calls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), body = init.body ? JSON.parse(init.body) : null;
  calls.push({ path: u.pathname, body, auth: init.headers && init.headers.authorization });
  if (u.pathname === "/auth/v1/user") return init.headers.authorization === "Bearer signed-in-token" ? new Response(JSON.stringify({ id: UID })) : new Response("{}", { status: 401 });
  if (u.pathname === "/rest/v1/rpc/scan_job_start") return startReply === 404 ? new Response('{"message":"function does not exist"}', { status: 404 }) : new Response(JSON.stringify(startReply));
  if (u.pathname === "/rest/v1/rpc/scan_job_finish") return new Response("true");
  if (u.pathname === "/rest/v1/rpc/scan_job_status") return new Response(JSON.stringify({ status: "done", attempts: 2, max_attempts: 3 }));
  if (u.hostname === "api.anthropic.com") {
    if (ai.status !== 200) return new Response(JSON.stringify({ error: { type: "overloaded_error", message: "x" } }), { status: ai.status });
    return new Response(JSON.stringify({ content: [{ type: "tool_use", name: "record_document", input: { title: "CBC – Lab – 2 Nov 2026", type: "lab_report" } }], stop_reason: "tool_use" }));
  }
  return new Response("{}", { status: 404 });
};
let ipN = 0;
const read = async (extra = {}, token = "signed-in-token") => {
  calls = [];
  const res = await scan(new Request("https://d/api/scan", { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: JSON.stringify({ action: "read", images: [{ media_type: "image/jpeg", data: "QUJD" }], ...extra }) }), { ip: "10.0.0." + (++ipN) });
  return [res.status, await res.json(), res.headers];
};
const rpcs = () => calls.filter((c) => c.path.startsWith("/rest/v1/rpc/")).map((c) => c.path.split("/").pop());

console.log("scan job ledger");
await test("a reading with a job key starts the job as the person, reads, and finishes it with the timing", async () => {
  startReply = { state: "started", attempt: 1, max_attempts: 3 }; ai = { status: 200 };
  const [s, j] = await read({ job: JOB });
  assert.equal(s, 200); assert.equal(j.doc.title, "CBC – Lab – 2 Nov 2026"); assert.deepEqual(j.job, { attempt: 1, max_attempts: 3 });
  assert.deepEqual(rpcs(), ["scan_job_start", "scan_job_finish"]);
  const start = calls.find((c) => c.path.endsWith("scan_job_start")), fin = calls.find((c) => c.path.endsWith("scan_job_finish"));
  assert.equal(start.auth, "Bearer signed-in-token", "the ledger is called with the person's own token, not a service key");
  assert.deepEqual(start.body, { p_job: JOB, p_pages: 1 });
  assert.equal(fin.body.p_ok, true); assert.equal(fin.body.p_error, null); assert.ok(Number.isInteger(fin.body.p_ms));
});
await test("the ledger never receives the images or the reading", async () => {
  startReply = { state: "started", attempt: 1, max_attempts: 3 };
  await read({ job: JOB });
  const sent = JSON.stringify(calls.filter((c) => c.path.startsWith("/rest/v1/rpc/")).map((c) => c.body));
  assert.ok(!/QUJD|CBC|record_document/.test(sent));
});
await test("a failed reading is finished as failed with the error code, so the app can retry with the same key", async () => {
  startReply = { state: "started", attempt: 2, max_attempts: 3 }; ai = { status: 529 };
  const [s, j] = await read({ job: JOB });
  assert.ok(s >= 500); assert.equal(j.job.attempt, 2);
  const fin = calls.find((c) => c.path.endsWith("scan_job_finish"));
  assert.equal(fin.body.p_ok, false); assert.match(fin.body.p_error, /^[a-z_]+$/);
  ai = { status: 200 };
});
for (const [state, status, error] of [["duplicate", 409, "duplicate"], ["running", 429, "in_progress"], ["user_busy", 429, "busy"], ["queue_full", 503, "busy"], ["gave_up", 429, "too_many_attempts"]]) {
  await test(`ledger "${state}" → ${status} ${error}, with Retry-After where waiting helps, and no AI call`, async () => {
    startReply = { state, retry_after: 7 };
    const [s, j, h] = await read({ job: JOB });
    assert.equal(s, status); assert.equal(j.error, error);
    if (status !== 409) assert.ok(+h.get("retry-after") >= 1);
    assert.ok(!calls.some((c) => c.path === "/v1/messages"), "the AI provider is not called");
  });
}
await test("no job key (an older app) or a malformed one: read as before, without the ledger", async () => {
  startReply = { state: "started", attempt: 1, max_attempts: 3 };
  let [s, j] = await read({});
  assert.equal(s, 200); assert.deepEqual(rpcs(), []); assert.ok(!("job" in j));
  [s] = await read({ job: "not-a-uuid'; drop table x" });
  assert.equal(s, 200); assert.deepEqual(rpcs(), []);
});
await test("a database without the ledger yet: the reading goes ahead (the ledger must not block people)", async () => {
  startReply = 404;
  const [s, j] = await read({ job: JOB });
  assert.equal(s, 200); assert.ok(j.doc); assert.deepEqual(rpcs(), ["scan_job_start"], "no finish call without a started job");
});
await test("GET /api/scan?job= returns the person's own job status; bad keys and guests are refused", async () => {
  let res = await scan(new Request(`https://d/api/scan?job=${JOB}`, { headers: { authorization: "Bearer signed-in-token" } }), {});
  assert.equal(res.status, 200); assert.equal((await res.json()).status, "done");
  res = await scan(new Request("https://d/api/scan?job=xyz", { headers: { authorization: "Bearer signed-in-token" } }), {}); assert.equal(res.status, 400);
  res = await scan(new Request(`https://d/api/scan?job=${JOB}`), {}); assert.equal(res.status, 401);
});
await test("refusalFor: a started or unavailable ledger lets the reading go ahead", () => {
  assert.equal(refusalFor({ state: "started" }), null); assert.equal(refusalFor({ state: "unavailable" }), null); assert.equal(refusalFor(null), null);
  assert.ok(JOB_RE.test(JOB)); assert.ok(!JOB_RE.test("00000000-0000-0000-0000-000000000000"));
});
await test("the app tries a reading at most 3 times with one job key, and retries only waiting-type errors", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const fn = html.slice(html.indexOf("async function readScan"), html.indexOf("async function readOnce"));
  assert.match(fn, /for\(let a=1;a<=3;a\+\+\)/); assert.match(fn, /readOnce\(images,job\)/);
  const set = html.match(/const SCAN_RETRY=new Set\(\[([^\]]+)\]\)/)[1];
  for (const e of ["ai_timeout", "busy", "in_progress"]) assert.ok(set.includes(`'${e}'`), e);
  for (const e of ["rate_limited", "too_many_attempts", "invalid_key", "sign_in_required", "capacity"]) assert.ok(!set.includes(`'${e}'`), e + " must not be retried");
});

console.log(`${passed} scan-jobs tests passed${failed ? `, ${failed} failed` : ""}`);
if (failed) process.exit(1);
