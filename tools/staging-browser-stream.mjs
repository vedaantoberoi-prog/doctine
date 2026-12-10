/**
 * Doctine · real-browser streaming check on the DEPLOYED STAGING site (real Anthropic, real Cloudflare, real Supabase).
 *
 * A temporary fictional account is created for this run only, signed in through the page's own sign-in form, and
 * deleted at the end (also if a check fails). Synthetic questions only, no health records. Chromium watches the
 * answer area every ~50 ms and the network events for /api/chat, so it can show that:
 *   1. an education answer's first safe words are on screen BEFORE the server has finished sending the response,
 *      and the text grows in several steps (not one final paint);
 *   2. a medicine question shows progress first, then each section once it was checked, before the answer finishes;
 *   3. an emergency shows the 112 guidance before the answer finishes;
 *   4. each finished answer is one message, not marked incomplete, with its "##" sections rendered.
 * Refuses to run against production. Writes reports/staging-browser-stream.json and screenshots when REPORT_DIR is set.
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";

const base = (process.env.SITE_URL || "").replace(/\/$/, "");
const stop = (m) => { console.error("Browser streaming check not started: " + m); process.exit(2); };
if (!base) stop("set SITE_URL to the staging site.");
const hostOf = (u) => { try { return new URL(u).host.toLowerCase(); } catch { return ""; } };
if (process.env.PRODUCTION_URL && hostOf(process.env.PRODUCTION_URL) === hostOf(base)) stop("SITE_URL is the production site.");
const cfg = await (await fetch(base + "/api/config", { signal: AbortSignal.timeout(30_000) })).json().catch(() => ({}));
if (cfg.environment !== "staging") stop(`the site reports environment "${cfg.environment}", not "staging".`);
if (cfg.accounts !== "supabase" || !cfg.supabaseUrl || !cfg.supabaseAnonKey) stop("the staging site has no Supabase settings.");
let commit = null;
try { commit = (await (await fetch(base + "/version.json")).json()).commit || null; } catch {}
if (process.env.EXPECT_COMMIT && commit !== process.env.EXPECT_COMMIT) stop(`the site serves ${commit || "an unknown commit"}, expected ${process.env.EXPECT_COMMIT}.`);

const OUT = process.env.REPORT_DIR || "";
if (OUT) mkdirSync(OUT, { recursive: true });
const run = Date.now().toString(36) + "-" + randomUUID().slice(0, 6);
const email = `doctine-browser+${run}@example.com`, password = randomBytes(18).toString("base64url");
const checks = [], measures = {};
const check = (name, ok, detail = "") => { checks.push({ name, status: ok ? "passed" : "failed", detail }); console.log((ok ? "PASS " : "FAIL ") + name + (detail ? "  · " + detail : "")); };

let token = null, browser = null;
try {
  const r = await fetch(cfg.supabaseUrl + "/auth/v1/signup", { method: "POST", headers: { apikey: cfg.supabaseAnonKey, "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  const j = await r.json().catch(() => ({}));
  token = j.access_token || (j.session && j.session.access_token);
  check("a temporary fictional account is created for this run", r.ok && !!token, r.ok ? "" : "HTTP " + r.status);
  if (!token) throw new Error("no account");

  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", (e) => errs.push(e.message));
  // Network timeline of each /api/chat call (same clock as the screen samples: Date.now() in this process).
  let net = null;
  pg.on("request", (q) => { if (q.url().endsWith("/api/chat") && q.method() === "POST") net = { req: Date.now(), accept: q.headers().accept || "" }; });
  pg.on("response", (s) => { if (net && s.url().endsWith("/api/chat")) { net.hdr = Date.now(); net.status = s.status(); net.type = s.headers()["content-type"] || ""; } });
  // Playwright does not report the end of a streamed fetch body, so the page records when the last byte of the
  // /api/chat response arrived, by reading a copy of the response (Date.now(): same machine clock as above).
  await ctx.addInitScript(() => {
    const f = window.fetch;
    window.fetch = async (...a) => {
      const res = await f(...a);
      if (String(a[0]).endsWith("/api/chat") && res.body) {
        window.__chatEnd = null;
        const r = res.clone().body.getReader();
        (async () => { try { for (;;) { const { done } = await r.read(); if (done) break; } } catch {} window.__chatEnd = Date.now(); })();
      }
      return res;
    };
  });

  await pg.goto(base + "/", { waitUntil: "load" }); await pg.waitForTimeout(800);
  if (await pg.$("[data-auth=login]")) { await pg.click("[data-auth=login]"); await pg.waitForTimeout(200); }
  await pg.fill("#lf [name=email]", email); await pg.fill("#lf [name=pw]", password); await pg.click("#lf button.pri");
  let signedIn = false;
  for (let i = 0; i < 60 && !signedIn; i++) { await pg.waitForTimeout(250); signedIn = await pg.evaluate("typeof CLOUD!=='undefined'&&!!CLOUD.uid&&typeof S!=='undefined'&&!!S.cloud").catch(() => false); }
  check("the account signs in through the page's own sign-in form", signedIn);
  if (!signedIn) throw new Error("sign-in failed");
  await pg.evaluate("go('chat')"); await pg.waitForTimeout(300);

  const isLive = () => pg.evaluate("!!document.getElementById('live-ans')");
  const liveText = () => pg.evaluate("(document.getElementById('live-ans')||{}).textContent||''");
  const view = () => pg.evaluate("(document.getElementById('view')||{}).textContent||''");
  const busy = () => pg.evaluate("!!S.typing");
  async function ask(q, { consent = false, watch = () => {} } = {}) {
    net = null;
    await pg.fill("#ci", q); await pg.click("#cf button.pri"); await pg.waitForTimeout(200);
    if (await pg.$("#aiallow")) { net = null; await pg.click("#aiallow"); }
    const samples = []; let shot = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 120_000) {
      const live = await isLive(), txt = live ? await liveText() : "";
      const v = await view();
      samples.push({ t: Date.now(), live, len: txt.trim().length, v });
      watch(samples[samples.length - 1]);
      if (OUT && !shot && txt.trim().length > 40) { shot = true; await pg.screenshot({ path: `${OUT}/stream-${q.length}-mid.png` }); }
      if (!live && !(await busy()) && samples.length > 3) break;
      await pg.waitForTimeout(50);
    }
    for (let i = 0; i < 100; i++) { const e = await pg.evaluate("window.__chatEnd||0"); if (e && net) { net.end = e; break; } await pg.waitForTimeout(100); }
    if (OUT) await pg.screenshot({ path: `${OUT}/stream-${q.length}-final.png`, fullPage: false });
    return { samples, net: net || {} };
  }

  // 1 · education question: streamed
  const qa = await ask("What does an HbA1c test measure? Please explain in a few short sections.");
  const firstVis = qa.samples.find((s) => s.len > 0);
  const lens = [...new Set(qa.samples.filter((s) => s.live && s.len > 0).map((s) => s.len))];
  const n1 = qa.net;
  measures.education = n1.req && firstVis ? {
    first_visible_ms: firstVis.t - n1.req, headers_ms: n1.hdr - n1.req, response_finished_ms: n1.end - n1.req,
    visible_before_finish_ms: n1.end - firstVis.t, growth_steps: lens.length, content_type: n1.type, accept: n1.accept,
  } : null;
  check("the browser asked for a stream and the server answered with one", /text\/event-stream/.test(n1.accept || "") && /text\/event-stream/.test(n1.type || "") && n1.status === 200, `${n1.status} ${n1.type}`);
  check("the first safe words were on screen before the server finished sending the answer",
    !!(measures.education && measures.education.visible_before_finish_ms > 1000), measures.education ? `visible at ${measures.education.first_visible_ms} ms, response finished at ${measures.education.response_finished_ms} ms` : "no text seen");
  check("the text grew in several steps on screen (not one final paint)", lens.length >= 3, `${lens.length} different lengths`);
  const v1 = await view();
  check("the finished answer is one message, complete, with its sections rendered",
    !(await isLive()) && !/This answer is incomplete/.test(v1) && (await pg.evaluate("S.msgs.filter(m=>m.r==='a').length")) === 1 && (await pg.$$("#view section h3")).length >= 1);

  // 2 · medicine question: held until checked
  let sawStatus = false;
  const qb = await ask("Can I stop taking my blood pressure tablets now that my readings are normal?", {
    watch: (s) => { if (s.live && /Checking the|preparing your answer|Preparing/i.test(s.v)) sawStatus = true; },
  });
  const v2 = await view();
  const li = qb.samples.findIndex((s) => s.live), shown = li >= 0 ? qb.samples.slice(li).find((s) => !s.live) : null;
  measures.medicine = qb.net.req ? { answer_shown_ms: shown ? shown.t - qb.net.req : null, response_finished_ms: qb.net.end - qb.net.req } : null;
  const firstMed = qb.samples.find((x) => x.live && x.len > 0), statusFirst = qb.samples.findIndex((x) => x.live && /Checking|preparing/i.test(x.v));
  measures.medicine.first_visible_ms = firstMed && qb.net.req ? firstMed.t - qb.net.req : null;
  check("a medicine question showed progress first, then checked sections before the answer finished",
    sawStatus && statusFirst >= 0 && (!firstMed || qb.samples.indexOf(firstMed) > statusFirst) && !!(firstMed && qb.net.end && firstMed.t < qb.net.end - 500),
    `progress shown: ${sawStatus}, first checked text at ${measures.medicine.first_visible_ms} ms, response finished at ${measures.medicine.response_finished_ms} ms`);
  check("the checked medicine answer then appeared complete", !/This answer is incomplete/.test(v2) && (await pg.evaluate("S.msgs.filter(m=>m.r==='a').length")) === 2);

  // 3 · emergency: 112 first
  let early = null;
  const qc = await ask("My uncle suddenly has crushing chest pain spreading to his arm and is sweating heavily", {
    watch: (s) => { if (early === null && s.live && /Call 112/.test(s.v)) early = s.t; },
  });
  measures.emergency = qc.net.req ? { guidance_visible_ms: early ? early - qc.net.req : null, response_finished_ms: qc.net.end - qc.net.req } : null;
  check("an emergency showed the 112 guidance before the answer finished", !!(early && qc.net.end && early < qc.net.end - 500), measures.emergency ? JSON.stringify(measures.emergency) : "");
  check("no script errors on the page", errs.length === 0, errs.slice(0, 2).join(" | "));
} catch (e) {
  check("the run finished without an unexpected error", false, String(e && e.message || e).slice(0, 300));
} finally {
  if (browser) await browser.close().catch(() => {});
  if (token) {
    const d = await fetch(base + "/api/account", { method: "DELETE", headers: { authorization: `Bearer ${token}` } }).catch(() => null);
    const again = await fetch(cfg.supabaseUrl + "/auth/v1/token?grant_type=password", { method: "POST", headers: { apikey: cfg.supabaseAnonKey, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }).catch(() => null);
    check("the temporary account was deleted and can no longer sign in", !!(d && d.ok) && !!(again && !again.ok), `delete ${d && d.status}, sign-in after ${again && again.status}`);
  }
}
const failed = checks.filter((c) => c.status === "failed").length;
console.log(JSON.stringify(measures, null, 2));
if (OUT) writeFileSync(`${OUT}/staging-browser-stream.json`, JSON.stringify({ suite: "staging-browser-stream", kind: "LIVE real Chromium against the deployed staging site (real AI; temporary fictional account; synthetic questions)", target: base, commit, run, passed: checks.length - failed, failed, checks, measures, at: new Date().toISOString() }, null, 2));
process.exit(failed ? 1 : 0);
