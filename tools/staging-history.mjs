// Signed-in mobile staging smoke test. Synthetic account only. Synthetic history round trip.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";

const base = (process.env.SITE_URL || "").replace(/\/$/, "");
const stop = (m) => { console.error("Anatomy check not started: " + m); process.exit(2); };
if (process.env.LIVE_AI !== '1') stop('Live generation disabled. This check can incur provider charges.');
if (base!=='https://securefiles19.doctine-staging.pages.dev') stop("set SITE_URL to the staging site.");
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
  const requests=[],sent=[]
  const signIn=async()=>{
    browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
    pg=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:1,reducedMotion:'reduce'})
    pg.on('pageerror',e=>errors.push(e.name))
    pg.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/api/')){try{const b=r.postDataJSON();if(b?.question){requests.push(b.history?.length||0);sent.push(b.memory?.items.map(m=>m.text).join('|')||'')}}catch{}}})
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
  if(process.env.TEST_CROSS_MEMORY==='1'){
  const headers={apikey:cfg.supabaseAnonKey,authorization:'Bearer '+token,'Content-Type':'application/json'}
  const created=await fetch(cfg.supabaseUrl+'/rest/v1/documents',{method:'POST',headers:{...headers,Prefer:'return=representation'},body:JSON.stringify({user_id:j.user.id,client_id:Date.now(),title:'Fictional staging lab',category:'Lab report',document_date:'2026-01-01',source:'manual',fields:{Potassium:'4.2 mmol/L',Creatinine:'0.87 mg/dL',Other:'UNSHARED_MARKER'},page_count:0})})
  check('fictional report created',created.ok)
  const reportId=(await created.json())[0].id
  const opt='#ctx-picker .report-opt input'
  async function choose(selector,save){
    await pg.tap(selector)
    await pg.selectOption('#ctx-picker select','0')
    await pg.locator('#ctx-picker fieldset label').filter({hasText:'Potassium'}).tap()
    check('unchecked by default',!await pg.isChecked(opt))
    if(save)await pg.tap(opt)
    await pg.tap('.ctx-allow')
  }
  await signIn()
  await pg.tap('#tabbar [data-nav=home]')
  await pg.tap('.ax-launch')
  await pg.fill('#ax-dialog input[type=search]','Left kidney')
  await pg.getByRole('button',{name:'Left kidney',exact:true}).first().tap()
  await pg.tap('[data-op=ask]')
  await pg.tap('.ag-enable')
  await pg.tap('#save-yes')
  await pg.waitForSelector('#history-choice',{state:'hidden'})
  const modal='.memory-dialog'
  async function add(button,option,note){
    await pg.tap(button)
    await pg.selectOption(modal+' select',option)
    if(note)await pg.fill(modal+' textarea',note)
    check('no implied opt-in',await pg.isDisabled('.mem-save'))
    await pg.tap(modal+' input')
    await pg.tap('.mem-save')
    await pg.getByText('Detail remembered.',{exact:true}).waitFor()
    await pg.waitForSelector(modal+' article')
    await pg.tap(modal+' header button')
  }
  async function approve(match){
    const row=pg.locator(modal+' article').filter({hasText:match})
    await row.waitFor()
    check('no automatic sharing',await pg.isDisabled('.mem-use'))
    await row.locator('input').tap()
    await pg.tap('.mem-use')
  }
  if(process.env.TEST_SMART==='1'){
    const smart=[]
    const trace=()=>pg.on('response',async res=>{
      if(res.url().endsWith('/api/meaning')){
        const payload=res.request().postDataJSON()||{}
        const data=await res.json().catch(()=>({error:'non_json'}))
        smart.push({payload,data})
        console.log('semantic results',res.status(),JSON.stringify(data).slice(0,100))
      }
    })
    trace()
    const toggle=async button=>{
      await pg.tap(button)
      const switcher=pg.locator('.meaning button')
      check('session permission starts off',await switcher.getAttribute('aria-pressed')==='false')
      await switcher.tap()
      await pg.tap(modal+' header button')
    }
    await toggle('.mem-open')
    await choose('.ctx-choose',false)
    await organ('What is the result I shared?',/4\.2/)
    await pg.tap('.smart-review')
    check('report suggestion is exact and optional',await pg.inputValue(modal+' textarea')==='Potassium = 4.2 mmol/L'&&await pg.isDisabled('.mem-save'))
    await pg.tap(modal+' header button')
    await pg.tap('.smart-hide')
    check('discarded report was not stored',await count()===0)
    await pg.tap('.ctx-reset')
    await organ('I had a kidney transplant in 2019. What is a transplant?',/transplant/i)
    await pg.waitForSelector('.smart-review')
    await pg.tap('.smart-hide')
    await leave()
    await pg.tap('#tabbar [data-nav=chat]')
    await chat('I have a penicillin allergy. What should I tell my doctor?',/allerg|penicillin/i)
    await pg.tap('.smart-review')
    const fact='I have a penicillin allergy.'
    check('only the original statement is offered',await pg.inputValue(modal+' textarea')===fact&&await pg.isDisabled('.mem-save'))
    await shot('suggestion16')
    await pg.tap(modal+' input')
    await pg.tap('.mem-save')
    await pg.getByText('Detail remembered.',{exact:true}).waitFor()
    await pg.tap(modal+' header button')
    await browser.close()
    await signIn()
    trace()
    await pg.tap('#tabbar [data-nav=chat]')
    await toggle('#mem-open')
    const paraphrase='Which antibiotic did I previously say triggers an allergic reaction?'
    check('no exact word match',await pg.evaluate(q=>!CrossMemory.matches([{payload:{source:'General chat',text:'I have a penicillin allergy.'}}],q,'').length,paraphrase))
    await Promise.all([chat(paraphrase,/penicillin/i),approve('penicillin')])
    check('semantic match after restart',smart.at(-1)?.data.matches?.includes(0)&&sent.at(-1)===fact)
    check('unselected report fields never sent',!/UNSHARED_MARKER|Creatinine/.test(JSON.stringify(smart)))
    await pg.tap('#mem-open')
    await pg.tap('.meaning button')
    await pg.tap(modal+' header button')
    await pg.tap('#newchat')
    const n=smart.length
    await chat('What does a kidney do?',/kidney/i)
    check('withdrawal stops semantic requests',smart.length===n&&!sent.at(-1))
    const checkGrant=async(auth,status)=>{
      const result=await fetch(base+'/api/meaning',{method:'POST',headers:{origin:base,'content-type':'application/json',...(auth?{authorization:'Bearer '+auth}:{})},
        body:JSON.stringify({consent:true,query:'test',notes:[],candidates:[]})})
      check('staging memory authorization HTTP '+status,result.status===status,String(result.status))
    }
    await checkGrant(null,401)
    await checkGrant(token,200)
    const second=await fetch(cfg.supabaseUrl+'/auth/v1/signup',{method:'POST',headers:{apikey:cfg.supabaseAnonKey,'Content-Type':'application/json'},
      body:JSON.stringify({email:'doctine-browser+peer-'+run+'@example.com',password:randomBytes(20).toString('hex')+'Q1'})})
    const peer=await second.json()
    const other=peer.access_token||peer.session?.access_token
    check('second temporary account available',!!other)
    if(other){
      try{
        await checkGrant(other,403)
        const storage=cfg.supabaseUrl+'/storage/v1/object/'
        const bucket='health-documents'
        const prefix=j.user.id+'/'+randomUUID()
        const path=prefix+'/fixture.png'
        const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
        const peer={...headers,authorization:'Bearer '+other}
        const upload=await fetch(storage+bucket+'/'+path,{method:'POST',headers:{...headers,'Content-Type':'image/png','Cache-Control':'max-age=0'},body:png})
        check('synthetic private upload',upload.ok,String(upload.status))
        if(upload.ok){
          const read=h=>fetch(storage+'authenticated/'+bucket+'/'+path+'?v='+randomUUID(),{headers:h,cache:'no-store'})
          const fixtureId=randomUUID()
          const linked=await fetch(cfg.supabaseUrl+'/rest/v1/document_files',{method:'POST',headers,body:JSON.stringify({id:fixtureId,user_id:j.user.id,document_id:reportId,kind:'original',page:0,storage_path:path,content_type:'image/png',size_bytes:png.length})})
          check('fixture linked',linked.ok)
          const versions=[]
          const track=r=>{
            const url=new URL(r.url())
            if(r.request().method()!=='GET')return
            if(url.pathname.endsWith('/'+path))check('no direct browser download',false)
            if(url.pathname!=='/api/medical-file')return
            check('app uses stable protected file URL',url.href===base+'/api/medical-file?id='+fixtureId)
            if(versions.length)check('gateway confirms denial',r.status()===404,String(r.status()))
            versions.push(url.href)
          }
          pg.on('response',track)
          const appRead=()=>pg.evaluate(async path=>{
            const {data,error}=await CLOUD.sb.storage.from('health-documents').download(path)
            return data?data.size:error? -1:0
          },path)
          const denied=r=>[400,401,403,404].includes(r.status)
          try{
            const owner=await read(headers)
            check('owner retrieves exact bytes',owner.ok&&png.equals(Buffer.from(await owner.arrayBuffer())))
            check('signed-in app downloads fixture',await appRead()===png.length)
            check('peer cannot download',denied(await read(peer)))
            check('no public download',denied(await fetch(storage+'public/'+bucket+'/'+path)))
            const list=await fetch(storage+'list/'+bucket,{method:'POST',headers:peer,body:JSON.stringify({prefix})})
            check('peer listing empty',list.ok&&(await list.json()).length===0)
          }finally{
            const del=await fetch(storage+bucket,{method:'DELETE',headers,body:JSON.stringify({prefixes:[path]})})
            const rows=await del.json()
            check('delete acknowledged',del.ok&&Array.isArray(rows)&&rows.length===1)
            const immediate=await fetch(base+'/api/medical-file?id='+fixtureId,{headers:{authorization:headers.authorization}})
            check('same URL immediately denied before unlink',immediate.status===404,String(immediate.status))
            const list=await fetch(storage+'list/'+bucket,{method:'POST',headers,body:JSON.stringify({prefix})})
            check('owner listing empty after deletion',list.ok&&(await list.json()).length===0)
            check('fresh owner read denied after deletion',denied(await read(headers)))
            check('app cannot reopen deleted image',await appRead()===-1)
            pg.off('response',track)
            check('both download requests verified',versions.length===2&&versions[0]===versions[1])
          }
        }
        for(const table of ['conversations','messages','documents']){
          const r=await fetch(cfg.supabaseUrl+'/rest/v1/'+table+'?select=id&limit=1',{headers:{apikey:cfg.supabaseAnonKey,authorization:'Bearer '+other}})
          check('empty second account sees no '+table,r.ok&&(await r.json()).length===0)
        }
      }finally{
        const remove=await fetch(base+'/api/account',{method:'DELETE',headers:{authorization:'Bearer '+other}})
        check('second test account deleted',remove.ok)
      }
    }
    await pg.evaluate(()=>go('settings'))
    pg.once('dialog',d=>d.accept())
    await pg.tap('#histall')
    await pg.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('Saved chats deleted.'))
    check('active thread cleared after deletion',await pg.evaluate(()=>!S.msgs.length))
    const remaining=await count()
    check('bulk deletion leaves only the separate memory',remaining===1,String(remaining))
    await pg.tap('#tabbar [data-nav=chat]')
    await pg.tap('#mem-open')
    await pg.waitForSelector(modal+' article')
    check('memory still visible after deleting chats',(await pg.innerText(modal)).includes(fact))
    await pg.tap(modal+' header button')
    const revoked=await fetch(cfg.supabaseUrl+'/rest/v1/consents?kind=eq.chat_history&user_id=eq.'+j.user.id,{method:'PATCH',headers,body:JSON.stringify({granted:false})})
    check('temporary user revoked history',revoked.ok)
    await checkGrant(token,403)
    check('no browser errors',!errors.length)
  }else{
  await choose('.ctx-choose',false)
  await add('.mem-open','1')
  await add('.mem-open','2')
  await leave()
  await browser.close()
  await signIn()
  await pg.tap('#tabbar [data-nav=chat]')
  await pg.tap('#mem-open')
  await pg.waitForSelector(modal+' article')
  const details=await pg.innerText(modal)
  check('organ and chosen report value survive restart',/Left kidney/.test(details)&&/4\.2/.test(details)&&!/UNSHARED_MARKER|Creatinine/.test(details))
  await shot('details14')
  await pg.tap(modal+' header button')
  await Promise.all([chat('Which kidney did I save in 3D?',/left kidney/i),approve('Left kidney')])
  await pg.tap('#newchat')
  await Promise.all([chat('Repeat my previously shared potassium value with units.',/4\.2/),approve('Potassium')])
  await add('#mem-open','0','My kidney learning topic is the nephron.')
  await pg.tap('#tabbar [data-nav=home]')
  await pg.tap('.ax-launch')
  await pg.fill('#ax-dialog input[type=search]','Left kidney')
  await pg.getByRole('button',{name:'Left kidney',exact:true}).first().tap()
  await pg.tap('[data-op=ask]')
  await Promise.all([organ('What is my saved kidney learning topic?',/nephron/i),approve('nephron')])
  await pg.tap('.mem-open')
  await pg.waitForSelector(modal+' article')
  for(const term of ['nephron','Potassium','Left kidney']){
    const row=pg.locator(modal+' article').filter({hasText:term})
    await row.locator('button').tap()
    await row.locator('button').tap()
    await row.waitFor({state:'hidden'})
    await pg.waitForFunction(()=>document.querySelector('.memory-dialog h3'))
  }
  await pg.tap(modal+' header button')
  await leave()
  await browser.close()
  await signIn()
  await pg.tap('#tabbar [data-nav=chat]')
  await pg.tap('#mem-open')
  await pg.waitForSelector(modal+' h3')
  check('deleted details stay deleted',await pg.locator(modal+' article').count()===0)
  await pg.tap(modal+' header button')
  await chat('What does a kidney do?',/kidney/i)
  check('only approved details sent',sent.length===4&&sent[0]==='Left kidney'&&sent[1]==='Potassium = 4.2 mmol/L'&&sent[2].includes('nephron')&&!sent[3],sent.join(' / '))
  check('no page errors',!errors.length)
  }
  }else{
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
  }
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
if (OUT) writeFileSync(`${OUT}/${process.env.TEST_SMART==='1'?'smart-memory':process.env.TEST_CROSS_MEMORY==='1'?'cross-memory':'staging-history'}.json`, JSON.stringify({ suite: "staging-history", kind: "LIVE real Chromium against the deployed staging site (real AI; temporary fictional account; synthetic questions)", target: base, commit, run, passed: checks.length - failed, failed, checks, measures, at: new Date().toISOString() }, null, 2));
process.exit(failed ? 1 : 0);
