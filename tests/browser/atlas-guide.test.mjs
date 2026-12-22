import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base='https://securefiles19.doctine-staging.pages.dev'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try {
 const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'})
 const chat=[],calls=[],answers=new Set(),errors=[]
 p.on('pageerror',e=>errors.push(e.message.slice(0,100)))
 p.on('request',r=>{
   if(r.url().includes('/api/chat'))chat.push(r.method())
   if(r.url().endsWith('/api/atlas'))calls.push(r.postDataJSON())
 })
 await p.goto(base+'/?sample=1')
 await p.tap('.ax-launch')
 for(const [name,subject,index] of [['Left kidney',/kidney|renal/i,0],['Heart wall',/heart|myocard/i,0],['Upper lobe of left lung',/lung|pulmonary/i,1],['Left kidney',/kidney|renal/i,2]]){
   const n=calls.length
   await p.fill('#ax-dialog input[type=search]',name)
   await p.getByRole('button',{name,exact:true}).first().tap()
   await p.tap('[data-op=ask]')
   assert.equal(await p.innerText('#atlas-title'),name)
   assert.equal(calls.length,n)
   const ready=p.waitForResponse(r=>r.url()===base+'/api/atlas',{timeout:35000})
   await p.locator('#atlas-guide .ag-options button').nth(index).tap()
   const result=await ready
   const data=await result.json()
   console.log(name,result.status(),data.error||data.model,data.cached,data.answer)
   assert.deepEqual(calls[n],{topic:name,question:index})
   assert.ok(result.ok())
   assert.match(data.answer,subject)
   assert.equal(data.model,'@cf/meta/llama-3.3-70b-instruct-fp8-fast')
   await p.waitForSelector('#atlas-guide section[aria-busy=false]')
   assert.equal(await p.innerText('#atlas-guide section p'),data.answer)
   assert.ok(await p.locator('#atlas-guide').evaluate(d=>d.scrollWidth<=d.clientWidth+1))
   answers.add(data.answer)
   if(process.env.BIO_SHOTS)await p.screenshot({path:'../guide9-'+n+'.png'})
   await p.tap('#atlas-guide .ag-back')
 }
 assert.equal(answers.size,4)
 await p.setViewportSize({width:320,height:640})
 await p.route('**/api/atlas',r=>r.fulfill({status:429,json:{error:'limit'}}))
 await p.tap('[data-op=ask]')
 await p.locator('#atlas-guide .ag-options button').first().tap()
 await p.getByText(/free AI limit/).waitFor()
 assert.ok(await p.locator('#atlas-guide').evaluate(d=>d.scrollWidth<=d.clientWidth+1))
 await p.tap('#atlas-guide .ag-back')
 assert.deepEqual(chat,[])
 assert.deepEqual(errors,[])
 console.log('PASS 4 distinct answers, simulated quota limit, no chat fallback')
}finally{await b.close()}
