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
await pg.click("[data-auth=register]"); await pg.fill("input[name=name]", "Meera"); await pg.fill("input[name=email]", "meera.check@example.com"); await pg.fill("input[name=pw]", "secret1234"); await pg.check("input[name=ack]");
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
// A PDF saved with nothing read from it (the production case): shown as "Not read yet", never as "Checked by you";
// "Read this document" keeps its own text layer (nothing is sent anywhere) and the record becomes searchable text
const PDF_B64 = "JVBERi0xLjMKJZOMi54gUmVwb3J0TGFiIEdlbmVyYXRlZCBQREYgZG9jdW1lbnQgKG9wZW5zb3VyY2UpCjEgMCBvYmoKPDwKL0YxIDIgMCBSCj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9CYXNlRm9udCAvSGVsdmV0aWNhIC9FbmNvZGluZyAvV2luQW5zaUVuY29kaW5nIC9OYW1lIC9GMSAvU3VidHlwZSAvVHlwZTEgL1R5cGUgL0ZvbnQKPj4KZW5kb2JqCjMgMCBvYmoKPDwKL0NvbnRlbnRzIDcgMCBSIC9NZWRpYUJveCBbIDAgMCA1OTUuMjc1NiA4NDEuODg5OCBdIC9QYXJlbnQgNiAwIFIgL1Jlc291cmNlcyA8PAovRm9udCAxIDAgUiAvUHJvY1NldCBbIC9QREYgL1RleHQgL0ltYWdlQiAvSW1hZ2VDIC9JbWFnZUkgXQo+PiAvUm90YXRlIDAgL1RyYW5zIDw8Cgo+PiAKICAvVHlwZSAvUGFnZQo+PgplbmRvYmoKNCAwIG9iago8PAovUGFnZU1vZGUgL1VzZU5vbmUgL1BhZ2VzIDYgMCBSIC9UeXBlIC9DYXRhbG9nCj4+CmVuZG9iago1IDAgb2JqCjw8Ci9BdXRob3IgKGFub255bW91cykgL0NyZWF0aW9uRGF0ZSAoRDoyMDI2MTIwNDE1MzM0OSswNScwMCcpIC9DcmVhdG9yIChhbm9ueW1vdXMpIC9LZXl3b3JkcyAoKSAvTW9kRGF0ZSAoRDoyMDI2MTIwNDE1MzM0OSswNScwMCcpIC9Qcm9kdWNlciAoUmVwb3J0TGFiIFBERiBMaWJyYXJ5IC0gXChvcGVuc291cmNlXCkpIAogIC9TdWJqZWN0ICh1bnNwZWNpZmllZCkgL1RpdGxlICh1bnRpdGxlZCkgL1RyYXBwZWQgL0ZhbHNlCj4+CmVuZG9iago2IDAgb2JqCjw8Ci9Db3VudCAxIC9LaWRzIFsgMyAwIFIgXSAvVHlwZSAvUGFnZXMKPj4KZW5kb2JqCjcgMCBvYmoKPDwKL0ZpbHRlciBbIC9BU0NJSTg1RGVjb2RlIC9GbGF0ZURlY29kZSBdIC9MZW5ndGggMTg2Cj4+CnN0cmVhbQpHYXJwJDBhaVJ1Ki89Ij46W3NBXkdoc0gyXG5XWjgqI1xIZyNpKlJTXmtTTk4rL0RQK2I8JWpPP0B0Xlc1J3JsbychZk1iLzk4XWhqY0RfWjsnZWtHYT1bM2ssODUoVzJyX0dUKSRqZUJNUjk6cW8zOnA6ZkQmL2lhO25GXm44QHI/QlpaUCRqY0EoLyhoMFRlLjhLK05xMmFvYHJaIkdIQD9mbm9iOl4rUzgyNy4+bmpJRS9XXFNvfj5lbmRzdHJlYW0KZW5kb2JqCnhyZWYKMCA4CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDA2MSAwMDAwMCBuIAowMDAwMDAwMDkyIDAwMDAwIG4gCjAwMDAwMDAxOTkgMDAwMDAgbiAKMDAwMDAwMDQwMiAwMDAwMCBuIAowMDAwMDAwNDcwIDAwMDAwIG4gCjAwMDAwMDA3MzEgMDAwMDAgbiAKMDAwMDAwMDc5MCAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9JRCAKWzw2NTVkMzkyNzIwMDE2YWE5NGVmZjg1MzE3MmNlOTA1Nz48NjU1ZDM5MjcyMDAxNmFhOTRlZmY4NTMxNzJjZTkwNTc+XQolIFJlcG9ydExhYiBnZW5lcmF0ZWQgUERGIGRvY3VtZW50IC0tIGRpZ2VzdCAob3BlbnNvdXJjZSkKCi9JbmZvIDUgMCBSCi9Sb290IDQgMCBSCi9TaXplIDgKPj4Kc3RhcnR4cmVmCjEwNjYKJSVFT0YK";
await pg.evaluate(async (b64) => { const id = 777002, bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  await IMG.put(`orig:${id}:0`, new Blob([bin], { type: "application/pdf" }));
  S.reports.unshift({ id, title: "Medical document", cat: "Lab report", date: "", lab: "", fields: {}, orig: "pdf" }); persist(); go("reports"); }, PDF_B64);
await pg.waitForTimeout(500);
const pcard = () => pg.textContent("#rx-777002");
check("an empty PDF says Not read yet (not Checked by you)", /Not read yet/.test(await pcard()) && !/Checked by you/.test(await pcard()));
check("…and offers Read this document", await pg.isVisible("[data-rread='777002']"));
scanBodies = [];
await pg.click("[data-rread='777002']"); await pg.waitForTimeout(2500);
const prec = await pg.evaluate(async () => { const r = S.reports.find((x) => x.id === 777002); const pb = await IMG.get("pages:777002"); return { ptext: r.ptext, ptsrc: r.ptsrc, pages: pb ? JSON.parse(await pb.text()) : null }; });
check("a text PDF is read on this device: its page text is kept, nothing is sent to the AI", scanBodies.length === 0 && prec.ptext === 1 && prec.ptsrc === "pdf_text" && /TSH 7\.2/.test((prec.pages || []).join(" ")), JSON.stringify(prec).slice(0, 160));
check("the record now says its text is saved and can be searched", /Text saved/.test(await pcard()));
// "Read them now": every unread document in one pass; text PDFs on this device, photos with ONE consent question
await pg.evaluate(async (b64) => { const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  await IMG.put("orig:777003:0", new Blob([bin], { type: "application/pdf" }));
  await IMG.put("scan:777004:0", new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" }));
  S.reports.unshift({ id: 777003, title: "Old thyroid PDF", cat: "Lab report", date: "", lab: "", fields: {}, orig: "pdf" }, { id: 777004, title: "Old prescription photo", cat: "Prescription", date: "", lab: "", fields: {}, imgs: 1 });
  persist(); go("reports"); }, PDF_B64);
await pg.waitForTimeout(500);
let ra = await pg.textContent("body");
check("Medical records says how many documents haven't been read, by name", /2 documents haven’t been read yet/.test(ra) && /Old thyroid PDF/.test(ra) && /Old prescription photo/.test(ra));
scanBodies = []; scanReplies = [{ status: 200, body: { doc: { title: "Prescription", type: "prescription", date: "2026-10-01", doctor: "Dr. Fictional", medicines: [{ name: "Tab Fictionol 5 mg", strength: "5 mg", frequency: "once daily", confidence: "high" }] } } }];
await pg.click("#readall"); await pg.waitForTimeout(2500);
check("one consent question covers the photo (the text PDF needed none)", await pg.isVisible("#aird"));
await pg.click("[data-ai='1']"); await pg.waitForTimeout(2000);
ra = await pg.textContent("body");
const st = await pg.evaluate(() => ({ pdf: S.reports.find((x) => x.id === 777003), photo: S.reports.find((x) => x.id === 777004) }));
check("the text PDF's text is saved on this device and only the photo was sent", st.pdf.ptext === 1 && scanBodies.length === 1, `ptext=${st.pdf.ptext} sent=${scanBodies.length}`);
check("the photo's reading is saved as not yet checked", st.photo.checked === false && Object.keys(st.photo.fields).length > 0);
check("the result is reported by status", /Text saved from 1 PDF/.test(ra) && /Read by the AI, not yet checked: Old prescription photo/.test(ra));
check("nothing unread is left, so the prompt is gone", !(await pg.isVisible("#readall")));
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await b.close();
const failed = out.filter((l) => l.startsWith("FAIL")).length;
console.log(failed ? `${out.length - failed} passed, ${failed} FAILED` : `${out.length}/${out.length} passed`);
process.exit(failed ? 1 : 0);
