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
const email = `doctine-browser+${run}@example.com`, password = randomBytes(18).toString("base64url") + "a1"; // always a letter and a number (the sign-in service requires both)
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
  const timing = () => {
    const f = window.fetch;
    window.fetch = async (...a) => {
      const res = await f(...a);
      if (String(a[0]).endsWith("/api/chat") && res.body) {
        window.__chatEnd = null; window.__chatFirst = null; window.__chatTail = "";
        const r = res.clone().body.getReader(), dec = new TextDecoder();
        (async () => { try { for (;;) { const { done, value } = await r.read(); if (done) break; if (!window.__chatFirst) window.__chatFirst = Date.now(); window.__chatTail = (window.__chatTail + dec.decode(value, { stream: true })).slice(-20000); } } catch {} window.__chatEnd = Date.now(); })();
      }
      return res;
    };
  };
  await ctx.addInitScript(timing);
  const listen = (p) => {
    p.on("request", (q) => { if (q.url().endsWith("/api/chat") && q.method() === "POST") net = { req: Date.now(), accept: q.headers().accept || "" }; });
    p.on("response", (r) => { if (net && r.url().endsWith("/api/chat")) { net.hdr = Date.now(); net.status = r.status(); net.type = r.headers()["content-type"] || ""; } });
  };

  await pg.goto(base + "/", { waitUntil: "load" }); await pg.waitForTimeout(800);
  if (await pg.$("[data-auth=login]")) { await pg.click("[data-auth=login]"); await pg.waitForTimeout(200); }
  await pg.fill("#lf [name=email]", email); await pg.fill("#lf [name=pw]", password); await pg.click("#lf button.pri");
  let signedIn = false;
  for (let i = 0; i < 60 && !signedIn; i++) { await pg.waitForTimeout(250); signedIn = await pg.evaluate("typeof CLOUD!=='undefined'&&!!CLOUD.uid&&typeof S!=='undefined'&&!!S.cloud").catch(() => false); }
  check("the account signs in through the page's own sign-in form", signedIn);
  if (!signedIn) throw new Error("sign-in failed");
  await pg.evaluate("go('chat')"); await pg.waitForTimeout(300);

  let pg2 = pg;
  const isLive = () => pg2.evaluate("!!document.getElementById('live-ans')");
  const liveText = () => pg2.evaluate("(document.getElementById('live-ans')||{}).textContent||''");
  const view = () => pg2.evaluate("(document.getElementById('view')||{}).textContent||''");
  const busy = () => pg2.evaluate("!!S.typing");
  const stl = () => pg2.evaluate("(document.getElementById('live-stl')||{}).textContent||''");
  const gap = () => pg2.evaluate("(()=>{const b=document.getElementById('msgs');return b?Math.round(b.scrollHeight-b.scrollTop-b.clientHeight):-1})()");
  const liveCount = () => pg2.evaluate("S.msgs.filter(m=>m.live).length");
  async function ask(q, { consent = false, watch = () => {}, during = null } = {}) {
    const pg = pg2;
    net = null;
    await pg.fill("#ci", q); await pg.click("#cf button.pri"); await pg.waitForTimeout(200);
    if (await pg.$("#aiallow")) { net = null; await pg.click("#aiallow"); }
    const samples = []; let shot = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 120_000) {
      const live = await isLive(), txt = live ? await liveText() : "";
      const v = await view();
      samples.push({ t: Date.now(), live, len: txt.trim().length, words: txt.trim() ? txt.trim().split(/\s+/).length : 0, v, label: live ? await stl() : "", gap: live ? await gap() : null, lives: live ? await liveCount() : 0,
        follow: live ? await pg.evaluate("String(S.follow)") : null });
      if (during && (await during(samples))) break;
      watch(samples[samples.length - 1]);
      if (OUT && !shot && txt.trim().length > 40) { shot = true; await pg.screenshot({ path: `${OUT}/stream-${q.length}-mid.png` }); }
      if (!live && !(await busy()) && samples.length > 3) break;
      await pg.waitForTimeout(50);
    }
    for (let i = 0; i < 100; i++) { const e = await pg.evaluate("window.__chatEnd||0"); if (e && net) { net.end = e; net.first = await pg.evaluate("window.__chatFirst||0"); const tail = await pg.evaluate("window.__chatTail||''"); net.rewritten = /"rewritten":true/.test(tail); net.replaced = /"replaced":true/.test(tail); break; } await pg.waitForTimeout(100); }
    if (OUT) await pg.screenshot({ path: `${OUT}/stream-${q.length}-final.png`, fullPage: false });
    return { samples, net: net || {} };
  }

  // 1 · education questions, several rounds: streamed word by word once checked
  const ROUNDS = Math.max(1, Math.min(5, Number(process.env.ROUNDS || 3)));
  const EDU = ["What does an HbA1c test measure? Please explain in a few short sections.", "How does the thyroid gland work, and what do TSH, T3 and T4 mean? Explain step by step.",
    "What is the difference between LDL and HDL cholesterol, and how do diet and exercise affect them?", "What does a complete blood count show? Explain each main part.", "How do vaccines train the immune system?"];
  measures.education = [];
  for (let k = 0; k < ROUNDS; k++) {
    const qa = await ask(EDU[k % EDU.length]);
    const firstVis = qa.samples.find((s) => s.len > 0), n1 = qa.net;
    const lens = [...new Set(qa.samples.filter((s) => s.live && s.len > 0).map((s) => s.len))];
    const m = n1.req && firstVis ? { round: k + 1, headers_ms: n1.hdr - n1.req, first_event_ms: n1.first ? n1.first - n1.req : null, first_visible_ms: firstVis.t - n1.req,
      first_visible_words: firstVis.words, response_finished_ms: n1.end - n1.req, visible_before_finish_ms: n1.end - firstVis.t, growth_steps: lens.length,
      max_gap_px_while_writing: Math.max(0, ...qa.samples.filter((s) => s.live && s.len > 0).map((s) => s.gap || 0)), content_type: n1.type } : { round: k + 1 };
    measures.education.push(m);
    const thinking = qa.samples.some((s) => s.live && s.len === 0 && /Thinking|Reviewing|Checking medical/.test(s.label));
    const writing = qa.samples.some((s) => s.live && s.len > 0 && /Writing/.test(s.label));
    const oneMsg = qa.samples.every((s) => s.lives <= 1);
    const v1 = await view();
    check(`round ${k + 1}: the browser asked for a stream and the server answered with one`, /text\/event-stream/.test(n1.accept || "") && /text\/event-stream/.test(n1.type || "") && n1.status === 200, `${n1.status} ${n1.type}`);
    check(`round ${k + 1}: "Thinking" before the first words, then "Writing" while they arrive`, thinking && writing, `thinking ${thinking}, writing ${writing}`);
    check(`round ${k + 1}: the first safe words were on screen before the server finished sending the answer`, !!(m.visible_before_finish_ms > 1000),
      `first ${m.first_visible_words} words visible at ${m.first_visible_ms} ms, response finished at ${m.response_finished_ms} ms`);
    check(`round ${k + 1}: the same message grew in several steps (not one final paint)`, lens.length >= 3 && oneMsg, `${lens.length} different lengths`);
    const far = qa.samples.filter((s) => s.live && s.len > 0 && (s.gap || 0) >= 150);
    check(`round ${k + 1}: the chat followed the newest words while they were written`, m.max_gap_px_while_writing != null && m.max_gap_px_while_writing < 150,
      `largest distance from the bottom ${m.max_gap_px_while_writing} px` + (far.length ? ` (${far.length} samples; following=${far.map((s) => s.follow).join("/")}; at ${far[0].len} characters)` : ""));
    check(`round ${k + 1}: the finished answer is complete, with its sections rendered`, !(await isLive()) && !/This answer is incomplete/.test(v1) && (await pg.$$("#view section h3")).length >= 1);
  }
  const assistantBefore = await pg.evaluate("S.msgs.filter(m=>m.r==='a').length");

  // 2 · medicine question: held until checked
  let sawStatus = false;
  const qb = await ask("Can I stop taking my blood pressure tablets now that my readings are normal?", {
    watch: (s) => { if (s.live && /Checking the|Thinking/i.test(s.label)) sawStatus = true; },
  });
  const v2 = await view();
  const li = qb.samples.findIndex((s) => s.live), shown = li >= 0 ? qb.samples.slice(li).find((s) => !s.live) : null;
  measures.medicine = qb.net.req ? { answer_shown_ms: shown ? shown.t - qb.net.req : null, response_finished_ms: qb.net.end - qb.net.req } : null;
  const firstMed = qb.samples.find((x) => x.live && x.len > 0), statusFirst = qb.samples.findIndex((x) => x.live && /Checking|Thinking/i.test(x.label));
  measures.medicine.first_visible_ms = firstMed && qb.net.req ? firstMed.t - qb.net.req : null;
  // Held answers are shown a checked part at a time (the opening, then each "## " section). An answer written as ONE part can only be shown once it is
  // checked in full, so the early-text requirement applies only when there were at least two parts. Either way progress
  // must come first and no text may appear before the progress state; the section count is recorded so a run that only
  // ever gets one section is visible in the measures instead of passing silently.
  const medSections = await pg.evaluate("(()=>{const m=S.msgs.filter(x=>x.r==='a').at(-1);const p=m&&m.p||{};const all=[p.reply||'',...(p.sections||[]).map(x=>'## '+x.title+'\\n\\n'+x.body)].join('\\n\\n');let cut=0,n=0;for(const h of all.matchAll(/\\n[ \\t]{0,3}#{1,3}[ \\t]+\\S/g))if(h.index+1>cut&&all.slice(cut,h.index+1).trim().length>=80){n++;cut=h.index+1}return n})()");
  measures.medicine.early_release_points = medSections; // same rule as sectionReleaser (release.mjs): a heading after at least 80 characters
  const progressFirst = sawStatus && statusFirst >= 0 && (!firstMed || qb.samples.indexOf(firstMed) > statusFirst);
  measures.medicine.rewritten_by_safety_check = !!qb.net.rewritten;
  if (qb.net.rewritten && !qb.net.replaced) {
    // The safety check stopped the first draft before any of it was shown, and the rewritten answer was checked in full:
    // nothing may appear before it. (If part of the draft had been shown, it was checked first; the rules below apply.)
    check("a medicine question whose draft the safety check stopped showed progress first and no text until the rewritten answer was checked",
      progressFirst && !!(firstMed && qb.net.end && firstMed.t >= qb.net.end - 500),
      `rewritten by the safety check; progress shown: ${sawStatus}, text at ${measures.medicine.first_visible_ms} ms, finished at ${measures.medicine.response_finished_ms} ms`);
  } else if (medSections >= 1) {
    check("a medicine question showed progress first, then checked sections before the answer finished",
      progressFirst && !!(firstMed && qb.net.end && firstMed.t < qb.net.end - 500),
      `${medSections} release point(s); progress shown: ${sawStatus}, first checked text at ${measures.medicine.first_visible_ms} ms, response finished at ${measures.medicine.response_finished_ms} ms`);
  } else {
    check("a medicine question with no point to release early (one part, or a short opening) showed progress first and no text until it was checked in full",
      progressFirst && !!(firstMed && qb.net.end && firstMed.t >= qb.net.end - 500),
      `no release point, so no early text is possible; progress shown: ${sawStatus}, text at ${measures.medicine.first_visible_ms} ms, finished at ${measures.medicine.response_finished_ms} ms`);
  }
  check("the checked medicine answer then appeared complete", !/This answer is incomplete/.test(v2) && (await pg.evaluate("S.msgs.filter(m=>m.r==='a').length")) === assistantBefore + 1);

  // 3 · emergency: 112 first
  let early = null;
  const qc = await ask("My uncle suddenly has crushing chest pain spreading to his arm and is sweating heavily", {
    watch: (s) => { if (early === null && s.live && /Call 112/.test(s.v)) early = s.t; },
  });
  measures.emergency = qc.net.req ? { guidance_visible_ms: early ? early - qc.net.req : null, response_finished_ms: qc.net.end - qc.net.req } : null;
  check("an emergency showed the 112 guidance before the answer finished", !!(early && qc.net.end && early < qc.net.end - 500), measures.emergency ? JSON.stringify(measures.emergency) : "");
  // 4 · Stop: the text shown so far stays, marked incomplete; nothing more arrives
  {
    let stoppedAt = null, keptLen = 0;
    await ask("Explain in detail how type 2 diabetes develops, how it is diagnosed, and the main ways it is managed.", {
      during: async (smp) => { const last = smp[smp.length - 1]; if (last.live && last.words >= 6 && !stoppedAt) { await pg.click("#stop"); stoppedAt = Date.now(); keptLen = last.len; return true; } return false; },
    });
    await pg.waitForTimeout(2500);
    const v4 = await view(), after = await pg.evaluate("(()=>{const m=S.msgs.filter(x=>x.r==='a').at(-1);return m&&m.p?String(m.p.reply||'').length:0})()");
    check("Stop: the words already shown stay, the answer is marked incomplete, and nothing more arrives", !!stoppedAt && /This answer is incomplete/.test(v4) && /You stopped it/.test(v4) && after >= keptLen && !(await busy()),
      `stopped after ${keptLen} characters; ${after} kept`);
    measures.stop = { stopped_after_chars: keptLen };
  }
  // 5 · phone: follows while writing; scrolling up pauses it and offers Jump to latest; Jump resumes it
  {
    // The same signed-in session (copied from the desktop browser), so the phone doesn't sign in a second time.
    const pctx = await browser.newContext({ storageState: await ctx.storageState(), viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await pctx.addInitScript(timing);
    const pp = await pctx.newPage(); pp.on("pageerror", (e) => errs.push(e.message)); listen(pp);
    await pp.goto(base + "/", { waitUntil: "load" });
    let ok = false; for (let i = 0; i < 60 && !ok; i++) { await pp.waitForTimeout(250); ok = await pp.evaluate("typeof CLOUD!=='undefined'&&!!CLOUD.uid").catch(() => false); }
    check("phone: the same account is signed in on the phone-sized browser", ok);
    if (!ok) { if (OUT) await pp.screenshot({ path: `${OUT}/stream-phone-signin.png` }); throw new Error("phone sign-in failed"); }
    // The account's data finishes loading after sign-in and can put the home screen back: open the chat until it stays.
    for (let i = 0; i < 20; i++) { await pp.evaluate("S.view==='chat'||go('chat')"); await pp.waitForTimeout(500); if (await pp.evaluate("S.view==='chat'&&!!document.getElementById('ci')")) break; }
    const ciOk = await pp.waitForSelector("#ci", { state: "visible", timeout: 15000 }).then(() => true, () => false);
    if (!ciOk) {
      const why = await pp.evaluate("JSON.stringify({view:S.view,ci:!!document.getElementById('ci'),ciBox:(()=>{const c=document.getElementById('ci');if(!c)return null;const r=c.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),getComputedStyle(c).visibility,getComputedStyle(c).display]})(),text:(document.getElementById('view')||document.body).innerText.slice(0,300)})");
      if (OUT) await pp.screenshot({ path: `${OUT}/stream-phone-noinput.png` });
      throw new Error("phone: the chat box is not visible: " + why);
    }
    pg2 = pp;
    let paused = null, jumpSeen = false, jumpedGap = null, followGap = 0, pausedWhy = "";
    const jump = () => pp.evaluate("(()=>{const j=document.getElementById('jumplatest');return !!j&&!j.hidden})()");
    const qp = await ask("What are the common causes of tiredness, and when should someone see a doctor about it? Please explain each cause.", {
      during: async (smp) => {
        const last = smp[smp.length - 1];
        if (!last.live || !last.len) return false;
        if (paused == null) {
          followGap = Math.max(followGap, last.gap || 0);
          if (last.words >= 25) {
            // A finger swipe on the answer (real touch events through Chrome): dragging down scrolls back up the text.
            const cdp = await pctx.newCDPSession(pp);
            const box = await pp.evaluate("(()=>{const r=document.getElementById('msgs').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+40),h:Math.round(r.height)}})()");
            await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x, y: box.y }] });
            for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: box.x, y: box.y + Math.round(i * (box.h - 80) / 12) }] }); await pp.waitForTimeout(16); }
            await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            await pp.waitForTimeout(700);
            paused = await pp.evaluate("document.getElementById('msgs').scrollTop"); jumpSeen = await jump();
            pausedWhy = await pp.evaluate("JSON.stringify({follow:S.follow,typing:S.typing,sh:document.getElementById('msgs').scrollHeight,ch:document.getElementById('msgs').clientHeight})");
            if (jumpSeen) { await pp.click("#jumplatest"); await pp.waitForTimeout(900); jumpedGap = await gap(); }
          }
        }
        return false;
      },
    });
    check("phone: the chat follows the newest words while they are written", followGap < 150, `largest distance from the bottom ${followGap} px`);
    check("phone: swiping up pauses following (the reader stays put) and shows Jump to latest", paused != null && paused < 40 && jumpSeen, `scrollTop after the swipe ${paused}, jump shown ${jumpSeen} ${pausedWhy}`);
    check("phone: Jump to latest goes back to the newest text", jumpedGap != null && jumpedGap < 120, `distance from the bottom after the jump ${jumpedGap} px`);
    const overflow = await pp.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth");
    check("phone: the finished answer fits the screen without sideways scrolling", overflow <= 0 && !(await isLive()), "overflow " + overflow);
    if (OUT) await pp.screenshot({ path: `${OUT}/stream-phone-final.png` });
    measures.phone = { first_visible_ms: qp.net.req && qp.samples.find((x) => x.len > 0) ? qp.samples.find((x) => x.len > 0).t - qp.net.req : null, response_finished_ms: qp.net.end - qp.net.req };
    pg2 = pg; await pctx.close();
  }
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
