// Signed-in mobile staging smoke test. Synthetic account only. Up to three real generations.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";

const base = (process.env.SITE_URL || "").replace(/\/$/, "");
const stop = (m) => { console.error("Anatomy check not started: " + m); process.exit(2); };
if (process.env.LIVE_AI !== '1') stop('Live generation disabled. This check can incur provider charges.');
if (base!=='https://anatomy7.doctine-staging.pages.dev') stop("set SITE_URL to the staging site.");
const hostOf = (u) => { try { return new URL(u).host.toLowerCase(); } catch { return ""; } };
if (process.env.PRODUCTION_URL && hostOf(process.env.PRODUCTION_URL) === hostOf(base)) stop("SITE_URL is the production site.");
const cfg = await (await fetch(base + "/api/config", { signal: AbortSignal.timeout(30_000) })).json().catch(() => ({}));
if (cfg.environment !== "staging") stop(`the site reports environment "${cfg.environment}", not "staging".`);
if (cfg.supabaseUrl !== 'https://hmlxqmhqfaxfgbizcjyg.supabase.co') stop('Unexpected staging project');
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

  browser = await chromium.launch({args:['--enable-unsafe-swiftshader']});
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 },isMobile:true,hasTouch:true,deviceScaleFactor:1 });
  const pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto(base + "/", { waitUntil: "load" }); await pg.waitForTimeout(800);
  if (await pg.$("[data-auth=login]")) { await pg.click("[data-auth=login]"); await pg.waitForTimeout(200); }
  await pg.fill("#lf [name=email]", email); await pg.fill("#lf [name=pw]", password); await pg.click("#lf button.pri");
  let signedIn = false;
  for (let i = 0; i < 60 && !signedIn; i++) { await pg.waitForTimeout(250); signedIn = await pg.evaluate("typeof CLOUD!=='undefined'&&!!CLOUD.uid&&typeof S!=='undefined'&&!!S.cloud").catch(() => false); }
  check("the account signs in through the page's own sign-in form", signedIn);
  if (!signedIn) throw new Error("sign-in failed");

  pg.setDefaultTimeout(25000)
  let sent = 0
  const chat = r => r.url() === base + '/api/chat' && r.method() === 'POST'
  pg.on('request', r => { if (chat(r)) sent++ })
  for (const [organ, subject, functionWords] of [
    ['Left kidney', /kidney|renal/i, /filter|urine|waste|fluid/i],
    ['Heart wall', /heart|cardiac|myocard/i, /pump|contract|muscle/i],
    ['Upper lobe of left lung', /lung|pulmonary/i, /breath|oxygen|gas exchange|air/i]
  ]) {
    if (sent) await pg.goto(base + '/')
    await pg.tap('.ax-launch')
    await pg.fill('#ax-dialog input[type=search]', organ)
    await pg.getByRole('button',{name:organ,exact:true}).first().tap()
    const before = sent
    await pg.tap('[data-op=ask]')
    const draft = await pg.inputValue('#ci')
    if (!draft.includes(organ) || sent !== before) throw Error('Unexpected draft or auto-send')
    check(organ + ' draft, no automatic send', true)
    const start = await pg.evaluate(()=>S.msgs.length)
    await pg.locator('form:has(#ci) button.pri').tap()
    await pg.waitForFunction(n=>!!document.querySelector('#aiallow') || S.typing || S.cerr || S.msgs.length > n,start)
    if (await pg.$('#aiallow')) await pg.tap('#aiallow')
    await pg.waitForFunction(n=>!S.typing && (S.cerr || S.msgs.length > n),start,{timeout:65000})
    const result = await pg.evaluate(n=>{
      const msg = S.msgs.slice(n).findLast(x=>x.r==='a')
      const p = msg?.p
      return {error:S.cerr || p?.ai_unavailable, complete:!!p?.reply && !p.incomplete && !msg.live,
        answer:[p?.reply,...(p?.sections||[]).map(s=>s.body)].join(' '),
        visible:!!p?.reply && document.querySelector('#msgs')?.innerText.includes(p.reply.slice(0,25))}
    },start)
    const ok = sent === before+1 && !result.error && result.complete && result.visible &&
      subject.test(result.answer) && functionWords.test(result.answer)
    check(organ + ' completed visible answer with topic and function', ok, result.error || '')
    if (ok && OUT) await pg.screenshot({path:OUT+'/'+organ.replaceAll(' ','-')+'.png'})
    if (result.error === 'insufficient_credits') {
      console.log('Remaining live requests stopped because the provider rejected generation.')
      break
    }
  }
  check('no page errors', errs.length===0)
} catch (e) {
  check("the run finished without an unexpected error", false, e.name);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (token) {
    const d = await fetch(base + "/api/account", { method: "DELETE", headers: { authorization: `Bearer ${token}` } }).catch(() => null);
    const again = await fetch(cfg.supabaseUrl + "/auth/v1/token?grant_type=password", { method: "POST", headers: { apikey: cfg.supabaseAnonKey, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }).catch(() => null);
    check("the temporary account was deleted and can no longer sign in", !!(d && d.ok) && again?.status === 400, `delete ${d && d.status}, sign-in after ${again && again.status}`);
  }
}
const failed = checks.filter((c) => c.status === "failed").length;
console.log(JSON.stringify(measures, null, 2));
if (OUT) writeFileSync(`${OUT}/staging-anatomy.json`, JSON.stringify({ suite: "staging-anatomy", kind: "LIVE real Chromium against the deployed staging site (real AI; temporary fictional account; synthetic questions)", target: base, commit, run, passed: checks.length - failed, failed, checks, measures, at: new Date().toISOString() }, null, 2));
process.exit(failed ? 1 : 0);
