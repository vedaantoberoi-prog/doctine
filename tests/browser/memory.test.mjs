import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {resolve,sep} from 'node:path'
import {existsSync} from 'node:fs'
import {freeQuestion} from '../../tools/free-questions.mjs'
const base='https://securefiles19.doctine-staging.pages.dev'
const live=process.env.LIVE_FREE==='1'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
const root=resolve('public')
const requests=[],errors=[]
try{
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'block'})
 p.setDefaultTimeout(35000)
 p.on('pageerror',e=>errors.push(e.message))
 await p.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname
   if(req.method()==='POST'){
     if(!['/api/atlas','/api/free-chat'].includes(path)||url.origin!==base)return route.abort()
     const data=req.postDataJSON()
     requests.push(data)
     if(JSON.stringify(data).includes('NEVER_SHARE')){errors.push('oversharing');return route.abort()}
     if(live)return route.continue()
     const env={DOCTINE_ATLAS_AI:{run:async(_,args)=>({response:args.messages[0].content.startsWith('Review safety')?'ALLOW':data.report?data.report.fields[0]:'Fixture about glomerulus and melatonin.'})}}
     const res=await freeQuestion(new Request(req.url()),env,'test',data,data.topic,'')
     return route.fulfill({status:res.status,json:await res.json()})
   }
   if(live)return route.continue()
   if(path==='/api/config')return route.fulfill({json:{environment:'staging'}})
   const f=resolve(root,'.'+(path==='/'?'/index.html':path))
   if(url.origin===base&&f.startsWith(root+sep)&&existsSync(f))return route.fulfill({path:f})
   return route.abort()
 })
 await p.goto(base+'/?sample=1')
 await p.waitForSelector('.ax-launch')
 await p.evaluate(()=>{
   if(!S.sample)throw Error('fictional session required')
   S.reports.unshift({title:'Fictional panel',date:'2026-01-01',id:812313,fields:{Creatinine:'0.87 mg/dL',Potassium:'4.3 mmol/L',Other:'NEVER_SHARE',Name:'NEVER_SHARE'}})
 })
 const shot=async name=>{if(process.env.BIO_SHOTS)await p.screenshot({path:'../../outputs/'+name+'.png'})}
 async function choose(button,key){
   const count=requests.length
   await p.tap(button)
   await p.tap('.ctx-cancel')
   assert.equal(requests.length,count)
   await p.tap(button)
   await p.selectOption('#ctx-picker select','0')
   assert.ok(await p.locator('.ctx-allow').isDisabled())
   await p.locator('#ctx-picker fieldset label').filter({hasText:key}).tap()
   await p.tap('.ctx-allow')
   assert.equal(requests.length,count)
 }
 async function ask(q,organ,expected,turns,field){
   const n=requests.length
   const res=p.waitForResponse(r=>r.url()===base+(organ?'/api/atlas':'/api/free-chat')&&r.request().method()==='POST')
   await p.fill(organ?'#ag-input':'#ci',q)
   await p.tap(organ?'.ag-form button':'#cf button.pri')
   if(!organ){
     await p.waitForSelector('#freeallow')
     assert.equal(requests.length,n)
     await p.tap('#freeallow')
   }
   const response=await res
   const data=await response.json()
   const body=requests.at(-1)
   assert.equal(requests.length,n+1)
   assert.equal(body.history?.length||0,turns)
   if(turns)assert.equal(body.history.at(-1)[0],requests.at(-2).question)
   assert.deepEqual(body.report,field?{consent:true,fields:[field]}:undefined)
   assert.equal(response.status(),200,data.error)
   assert.equal(data.kind,'workers')
   const text=data.answer||data.reply
   console.log(n,turns,text.slice(0,230))
   assert.match(text,expected)
   if(organ)await p.waitForSelector('#atlas-guide section[aria-busy=false]')
   else await p.waitForFunction(()=>!S.typing)
   assert.ok((await p.innerText(organ?'#atlas-guide section p':'#msgs')).includes(text.slice(0,24)))
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 }
 await p.tap('.ax-launch')
 await p.fill('#ax-dialog input[type=search]','Left kidney')
 await p.getByRole('button',{name:'Left kidney',exact:true}).first().tap()
 await p.tap('[data-op=ask]')
 await ask('Explain the glomerulus in one sentence.',true,/glomerul/i,0)
 await ask('What was the exact anatomical term I asked about? Just repeat its name.',true,/glomerul/i,1)
 await choose('.ctx-choose','Creatinine')
 await ask('Which lab test and value did I share? Repeat the result with units.',true,/0\.87/,0,'Creatinine = 0.87 mg/dL')
 await shot('securefiles19-organ')
 await p.tap('.ctx-reset')
 assert.ok(await p.locator('.ctx-log').isHidden())
 await p.tap('.ag-back')
 await p.tap('#ax-dialog [data-op=exit]')
 await p.tap('#tabbar [data-nav=chat]')
 await ask('Explain melatonin in one short sentence.',false,/melatonin/i,0)
 await ask('What specific hormone did I ask about in my previous question? Just name it.',false,/melatonin/i,1)
 await shot('securefiles19-followup')
 await choose('#ctx-choose','Potassium')
 const field='Potassium = 4.3 mmol/L'
 await ask('What test and result did I share? Include the unit.',false,/4\.3/,0,field)
 await ask('Repeat that result with its unit, in a single sentence.',false,/4\.3/,1,field)
 await p.locator('.ctx-source summary').last().tap()
 assert.ok((await p.locator('.ctx-source').last().innerText()).includes(field))
 await shot('securefiles19-report')
 await p.tap('#ctx-remove')
 await ask('What does REM stand for in sleep?',false,live?/rapid eye movement/i:/Fixture/,0)
 await p.tap('#newchat')
 assert.match(await p.innerText('.ctx-controls'),/0 exchanges/)
 assert.deepEqual(errors,[])
 console.log('PASS',live?'live':'simulated','8 questions, follow-ups, report scope, consent, removal, reset')
}finally{await b.close()}
