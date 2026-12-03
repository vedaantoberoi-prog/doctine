/**
 * Doctine · "Check my record" on the Health profile (/api/quality) and the document reader's retries with one job key
 * (/api/scan job ledger). Supabase is simulated (fake-supabase-strict.js); /api/quality and /api/scan are stand-ins
 * here, the real handlers are tested in tests/quality.test.mjs and tests/scan-jobs.test.mjs. Fictional people only.
 */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const BASE = process.env.DOCTINE_BASE || "http://localhost:8766";
const fake = readFileSync(new URL("./fake-supabase-strict.js", import.meta.url), "utf8");
const out = []; const check = (n, ok, d = "") => { out.push((ok ? "PASS " : "FAIL ") + n + (d ? "  — " + d : "")); console.log(out[out.length - 1]); };
const b = await chromium.launch();
const ctx = await b.newContext(); await ctx.addInitScript(fake);
const pg = await ctx.newPage(); const errs = []; pg.on("pageerror", (e) => errs.push(e.message)); pg.on("dialog", (d) => d.accept());

const REPORT = { version: "2026-12-04.1", score: 50, checked: 4, passed: 2, provenance: {}, dimensions: {},
  issues: [
    { code: "allergy_answer_conflict", dimension: "conflicts", severity: "important", count: 1, title: "You answered \"no known allergies\" but have allergies listed", fix: "Update the allergies answer.", items: [{ table: "health_records", id: "x", label: "Penicillin" }] },
    { code: "profile_sex_missing", dimension: "completeness", severity: "review", count: 1, title: "Sex at birth isn't recorded", fix: "Add it in your profile.", items: [{ table: "health_profiles", id: null, label: "Sex at birth" }] },
  ] };
let quality = { status: 200, body: REPORT }, scanReplies = [], scanBodies = [];
await pg.route("**/*", async (r) => { const u = r.request().url();
  if (u.endsWith("/api/config")) return r.fulfill({ contentType: "application/json", body: '{"supabaseUrl":"https://x.supabase.co","supabaseAnonKey":"anon","accounts":"supabase"}' });
  if (u.includes("/api/quality")) return r.fulfill({ status: quality.status, contentType: "application/json", body: JSON.stringify(quality.body) });
  if (u.includes("/api/scan")) { scanBodies.push(JSON.parse(r.request().postData() || "{}")); const x = scanReplies.shift() || { status: 200, body: { doc: { title: "Fallback" } } };
    return r.fulfill({ status: x.status, contentType: "application/json", headers: x.headers || {}, body: JSON.stringify(x.body) }); }
  if (u.startsWith(BASE)) return r.continue(); return r.abort(); });
await pg.goto(BASE + "/index.html"); await pg.waitForTimeout(800);
await pg.click("[data-auth=register]"); await pg.fill("input[name=name]", "Meera"); await pg.fill("input[name=email]", "meera.check@example.com"); await pg.fill("input[name=pw]", "secret123"); await pg.check("input[name=ack]");
await pg.click("#rf button.pri"); await pg.waitForTimeout(1500);

await pg.evaluate("go('health')"); await pg.waitForTimeout(400);
check("signed in: the Health profile offers \"Check my record\"", await pg.isVisible("#dqrun"));
await pg.click("#dqrun"); await pg.waitForTimeout(600);
const txt = await pg.textContent("[aria-labelledby=dqh]");
check("the result says how many checks passed", /2 of 4 checks passed/.test(txt), txt.slice(0, 120));
check("findings are listed with what to do, the important one first", txt.indexOf("no known allergies") < txt.indexOf("Sex at birth isn") && /Update the allergies answer/.test(txt));
check("the affected entries are named (Penicillin); profile fields aren't repeated as items", /Penicillin/.test(txt) && (txt.match(/Sex at birth/g) || []).length === 1);
check("it says nothing was changed and the team sees only counts", /Nothing is changed for you/.test(txt) && /never yours/.test(txt));
quality = { status: 401, body: { error: "sign_in_required" } };
await pg.click("#dqrun"); await pg.waitForTimeout(600);
check("an expired sign-in is explained", /sign-in has expired/.test(await pg.textContent("[aria-labelledby=dqh]")));

// The document reader: one job key per document, retried on a timeout, never more than 3 tries
const readNow = () => pg.evaluate(async () => { const r = await readScan([new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" })]); return r; });
scanReplies = [{ status: 504, body: { error: "ai_timeout" } }, { status: 200, body: { doc: { title: "CBC – Lab – 2 Nov 2026" } } }]; scanBodies = [];
let r = await readNow();
check("a timed-out reading is tried again and succeeds", r.doc && r.doc.title === "CBC – Lab – 2 Nov 2026", JSON.stringify(r).slice(0, 100));
check("both tries carry the same job key", scanBodies.length === 2 && /^[0-9a-f-]{36}$/.test(scanBodies[0].job) && scanBodies[0].job === scanBodies[1].job);
const firstKey = scanBodies[0] && scanBodies[0].job;
scanReplies = [1, 2, 3, 4].map(() => ({ status: 503, body: { error: "busy" }, headers: { "retry-after": "2" } })); scanBodies = [];
r = await readNow();
check("a reading still refused after 3 tries stops there", scanBodies.length === 3 && r.error === "busy", `${scanBodies.length} tries, ${r.error}`);
check("a new document gets a new job key", !!firstKey && !!scanBodies[0] && scanBodies[0].job !== firstKey);
scanReplies = [{ status: 429, body: { error: "rate_limited" } }]; scanBodies = [];
r = await readNow();
check("an hourly limit is not retried", scanBodies.length === 1 && r.error === "rate_limited");
scanReplies = [{ status: 409, body: { error: "duplicate" } }, { status: 200, body: { doc: { title: "Re-read" } } }]; scanBodies = [];
r = await readNow();
check("an answer lost after the server finished is read again under a new key", r.doc && r.doc.title === "Re-read" && scanBodies[0].job !== scanBodies[1].job);
// A record saved with only its photo (never read) can be read later: same consent question, saved as "not yet checked"
await pg.evaluate(async () => { const id = 777001; await IMG.put(`scan:${id}:0`, new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" }));
  S.reports.unshift({ id, title: "Thyroid profile", cat: "Other", date: "", lab: "", fields: {}, imgs: 1 }); persist(); go("reports"); });
await pg.waitForTimeout(500);
const card = () => pg.textContent("#rx-777001");
check("an unread photo-only record says it hasn't been read yet", /Original only · not read yet/.test(await card()) && /can’t use what’s in it yet/.test(await card()));
check("…and offers Read this document", await pg.isVisible("[data-rread='777001']"));
await pg.click("[data-rread='777001']"); await pg.waitForTimeout(300);
check("reading asks the same consent question as at upload", await pg.isVisible("#aird"));
await pg.click("[data-ai='0']"); await pg.waitForTimeout(300); scanBodies = [];
check("declining sends nothing and leaves it unread", scanBodies.length === 0 && /not read yet/.test(await card()));
scanReplies = [{ status: 200, body: { doc: { title: "Thyroid profile", type: "lab", date: "2026-11-20", facility: "Asha Diagnostics", lab_results: [{ test: "TSH", value: "6.8", unit: "mIU/L", range: "0.4-4.0" }, { test: "Free T4", value: "1.1", unit: "ng/dL" }] } } }];
await pg.click("[data-rread='777001']"); await pg.waitForTimeout(300); await pg.click("[data-ai='1']"); await pg.waitForTimeout(1200);
const rec = await pg.evaluate(() => { const r = S.reports.find((x) => x.id === 777001); return { checked: r.checked, fields: r.fields, date: r.date, lab: r.lab }; });
check("after consent the page is sent once and the reading is saved", scanBodies.length === 1 && Object.keys(rec.fields).length > 0, JSON.stringify(rec).slice(0, 160));
check("the reading is marked not yet checked (never shown as confirmed)", rec.checked === false && /Read automatically · not yet checked/.test(await card()));
check("the missing date and provider are filled from the reading", rec.date === "2026-11-20" && rec.lab === "Asha Diagnostics");
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await b.close();
const failed = out.filter((l) => l.startsWith("FAIL")).length;
console.log(failed ? `${out.length - failed} passed, ${failed} FAILED` : `${out.length}/${out.length} passed`);
process.exit(failed ? 1 : 0);
