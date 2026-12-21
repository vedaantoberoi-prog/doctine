// Signed-in mobile staging smoke test. Synthetic account only. Synthetic history round trip.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";

const base = (process.env.SITE_URL || "").replace(/\/$/, "");
const stop = (m) => { console.error("Anatomy check not started: " + m); process.exit(2); };
if (process.env.LIVE_AI !== '1') stop('Live generation disabled. This check can incur provider charges.');
if (base!=='https://anatomy13.doctine-staging.pages.dev') stop("set SITE_URL to the staging site.");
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


  const errors=[]
  let pg
  const requests=[]
  const signIn=async()=>{
    browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
    pg=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:1,reducedMotion:'reduce'})
    pg.on('pageerror',e=>errors.push(e.name))
    pg.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/api/')){try{const b=r.postDataJSON();if(b?.question)requests.push(b.history?.length||0)}catch{}}})
    pg.setDefaultTimeout(30000)
    await pg.goto(base+'/')
    await pg.waitForSelector('[data-auth=login],#lf')
    if(await pg.locator('[data-auth=login]').isVisible())await pg.tap('[data-auth=login]')
    await pg.fill('#lf [name=email]',email)
    await pg.fill('#lf [name=pw]',password)
    await pg.tap('#lf button.pri')
    await pg.waitForSelector('.ax-launch')
    if(!await pg.evaluate(()=>S.cloud&&!S.sample))throw Error('sign-in')
  }
  const shot=async name=>{if(OUT)await pg.screenshot({path:OUT+'/'+name+'.png'})}
  const count=async()=>{
    const response=await fetch(cfg.supabaseUrl+'/rest/v1/messages?select=id',{headers:{apikey:cfg.supabaseAnonKey,authorization:'Bearer '+token}})
    if(!response.ok)throw Error('message count failed')
    return (await response.json()).length
  }
  const organ=async(q,re)=>{
    await pg.fill('#ag-input',q)
    await pg.tap('.ag-form button')
    await pg.waitForSelector('#atlas-guide section[aria-busy=false]')
    const answer=await pg.innerText('#atlas-guide section p')
    check('organ response',re.test(answer),answer.slice(0,80))
  }
  const chat=async(q,re)=>{
    await pg.fill('#ci',q)
    await pg.tap('#cf button.pri')
    await pg.tap('#freeallow')
    await pg.waitForFunction(()=>!S.typing&&(S.cerr||S.msgs.at(-1)?.r==='a'))
    const answer=await pg.evaluate(()=>S.msgs.at(-1)?.p?.reply||S.cerr||'')
    check('general response',re.test(answer),answer.slice(0,80))
    await pg.waitForFunction(()=>S.histStatus==='saved'||S.histStatus==='error')
  }
  const leave=async()=>{
    await pg.tap('.ag-back')
    await pg.tap('#ax-dialog [data-op=exit]')
  }
  await signIn()
  await pg.tap('.ax-launch')
  await pg.fill('#ax-dialog input[type=search]','Left kidney')
  await pg.getByRole('button',{name:'Left kidney',exact:true}).first().tap()
  await pg.tap('[data-op=ask]')
  await pg.tap('.ag-enable')
  await pg.tap('#save-no')
  await organ('What is a nephron?',/nephron/i)
  check('declined consent stores nothing',await count()===0)
  await pg.tap('.ag-enable')
  await pg.tap('#save-yes')
  await pg.waitForSelector('#history-choice',{state:'hidden'})
  await organ('Explain glomerulus in one sentence.',/glomerul/i)
  check('only the post-consent pair is saved',await count()===2)
  for(const term of ['ureter','renal artery','nephron','renal vein'])await organ('Define '+term+' briefly.',new RegExp(term,'i'))
  await leave()
  await pg.tap('#tabbar [data-nav=chat]')
  await chat('Explain melatonin in one sentence.',/melatonin/i)
  for(const term of ['insulin','cortisol','adrenaline','thyroxine'])await chat('Define '+term+' briefly.',new RegExp(term,'i'))
  check('five saved pairs per chat',await count()===20)
  await browser.close()
  await new Promise(resolve=>setTimeout(resolve,61000)) // Reset the staging request budget.
  await signIn()
  await pg.tap('#tabbar [data-nav=chat]')
  await pg.tap('#histopen')
  await pg.waitForSelector('[data-conv]')
  await shot('saved13')
  check('two chats after browser restart',await pg.locator('[data-conv]').count()===2)
  await pg.locator('[data-conv]').filter({hasText:'3D · Left kidney'}).tap()
  await pg.waitForSelector('#atlas-title')
  check('original structure restored',await pg.innerText('#atlas-title')==='Left kidney'&&await pg.innerText('.ax-info h3')==='Left kidney')
  check('old anatomy answer restored',/glomerulus/i.test(await pg.innerText('.ag-history')))
  await organ('What anatomy term did I ask about in my first question, turn 1? Just the term.',/glomerul/i)
  await shot('resumed-organ13')
  await leave()
  await pg.locator('[data-conv]').filter({hasText:'melatonin'}).tap()
  await chat('Which hormone did I ask about in my first question, turn 1? Just the name.',/melatonin/i)
  await shot('resumed-chat13')
  check('24 messages after follow-ups',await count()===24)
  check('both resumed requests include five pairs',requests.slice(-2).join(',')==='5,5',requests.join(','))
  await pg.tap('#histopen')
  await pg.waitForSelector('[data-conv]')
  check('follow-ups appended without new threads',await pg.locator('[data-conv]').count()===2)
  check('no page errors',errors.length===0)
} catch (e) {
  check("the run finished without an unexpected error", false, e.name+" "+(e.stack?.match(/staging-history.mjs:\d+/)?.[0]||""));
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
if (OUT) writeFileSync(`${OUT}/staging-history.json`, JSON.stringify({ suite: "staging-history", kind: "LIVE real Chromium against the deployed staging site (real AI; temporary fictional account; synthetic questions)", target: base, commit, run, passed: checks.length - failed, failed, checks, measures, at: new Date().toISOString() }, null, 2));
process.exit(failed ? 1 : 0);
