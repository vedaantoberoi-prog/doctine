// Mobile UI contract only. No provider calls or generated clinical content.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const base=process.env.DOCTINE_BASE || 'http://127.0.0.1:8192'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try {
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce'})
 const errors=[],sent=[]
 p.on('pageerror',e=>errors.push(e.name))
 let fixture
 await p.route('**/api/chat**',route=>{
  if(route.request().method()!=='POST')return route.abort()
  sent.push(route.request().postDataJSON().messages.at(-1).content)
  return route.fulfill({status:fixture.error?503:200,json:fixture})
 })
 for(const name of ['Left kidney','Heart wall','Upper lobe of left lung','Left kidney']){
  const count=sent.length
  fixture=count===3?{error:'insufficient_credits'}:{reply:'Simulated response for '+name+'.',sections:[],urgency:'routine'}
  await p.goto(base+'/?sample=1')
  await p.tap('.ax-launch')
  await p.fill('#ax-dialog input[type=search]',name)
  await p.getByRole('button',{name,exact:true}).first().tap()
  await p.tap('[data-op=ask]')
  const draft=await p.inputValue('#ci')
  assert.ok(draft.includes(name))
  assert.equal(sent.length,count)
  await p.locator('form:has(#ci) button.pri').tap()
  if(await p.locator('#aiallow').isVisible())await p.tap('#aiallow')
  await p.waitForFunction(()=>!S.typing && (S.cerr || S.msgs.at(-1)?.r==='a'))
  assert.equal(sent.length,count+1)
  assert.equal(sent.at(-1),draft)
  if(fixture.error){
   assert.equal(await p.evaluate(()=>S.cerr),fixture.error)
   assert.match(await p.innerText('body'),/assistant isn.t available|try again later/i)
  }else assert.ok((await p.innerText('#msgs')).includes(fixture.reply))
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  console.log('PASS simulated',name,fixture.error||'answer')
 }
 assert.deepEqual(errors,[])
}finally{await b.close()}
