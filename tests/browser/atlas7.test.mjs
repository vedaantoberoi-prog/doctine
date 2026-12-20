import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const base=process.env.DOCTINE_BASE||'http://127.0.0.1:8192'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try{
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'})
 p.setDefaultTimeout(25000)
 let sent=0
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message.slice(0,100)))
 p.on('request',r=>{if(r.url().endsWith('/api/chat')&&r.method()==='POST')sent++})
 const shot=async name=>{
  await p.waitForTimeout(1200)
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  if(process.env.BIO_SHOTS)await p.screenshot({path:'../v7-'+name+'.png'})
  console.log(name)
 }
 await p.goto(base+'/?sample=1')
 await p.tap('.ax-launch')
 const canvas=p.locator('#ax-dialog canvas').first()
 await canvas.waitFor()
 await p.waitForSelector('#ax-dialog input[type=search]:enabled')
 await p.fill('#ax-peel','145')
 assert.match(await p.innerText('#ax-depth-name'),/Deep muscles/)
 await p.tap('[data-op=depth][data-i="2"]')
 await shot('organs')
 const c=await canvas.boundingBox()
 const client=await p.context().newCDPSession(p)
 const drag=async(type,x)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x:c.x+c.width*x,y:c.y+c.height*.5}]:[]})
 const before=await canvas.screenshot()
 await drag('touchStart',.4)
 await drag('touchMove',.6)
 await p.waitForTimeout(300)
 await drag('touchMove',.605)
 await drag('touchEnd')
 await p.waitForTimeout(500)
 assert.ok(!before.equals(await canvas.screenshot()))
 for(const mode of ['brain','points','flow']){
  const control=p.locator('#ax-dialog [data-mode='+mode+']').first()
  await control.evaluate(el=>el.scrollIntoView({behavior:'instant',block:'nearest',inline:'center'}))
  await p.waitForTimeout(450)
  const rect=await control.boundingBox()
  await p.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2)
  await p.waitForTimeout(400)
  console.log(mode,await p.innerText('.ax-status'),errors)
  await p.waitForSelector('#ax-dialog [data-mode='+mode+'][aria-pressed=true]')
  if(mode==='flow'){
   await p.tap('[data-op=flow-fit]')
   await p.selectOption('.ax-flow select','2')
  }
  await shot(mode)
 }
 await p.tap('[data-op=motion]')
 const frame=await canvas.screenshot()
 await p.waitForTimeout(600)
 assert.ok(!frame.equals(await canvas.screenshot()))
 await p.tap('[data-op=motion]')
 await p.tap('#ax-dialog nav [data-i="1"]')
 await shot('heart')
 await p.touchscreen.tap(c.x+c.width*.5,c.y+c.height*.53)
 await shot('selected')
 assert.match(await p.innerText('.ax-info h3'),/heart|aorta|ventricle/i)
 await p.fill('#ax-dialog input[type=search]','Left kidney')
 await p.getByRole('button',{name:'Left kidney',exact:true}).first().tap()
 await shot('kidney')
 await p.tap('[data-op=ask]')
 await p.waitForSelector('#ci')
 assert.match(await p.inputValue('#ci'),/Left kidney/i)
 assert.equal(sent,0)
 await shot('draft')
 assert.deepEqual(errors,[])
 console.log('PASS touch and draft')
 if(process.env.LIVE_AI==='1'){
  assert.equal(base,'https://anatomy7.doctine-staging.pages.dev')
  assert.equal(new URL(p.url()).origin,base)
  const response=p.waitForResponse(r=>r.url()===base+'/api/chat'&&r.request().method()==='POST',{timeout:60000})
  await p.press('#ci','Enter')
  const r=await response
  console.log('Chat',r.status())
  assert.ok(r.ok())
  await p.waitForFunction(()=>!S.typing&&S.msgs.some(x=>x.r==='a'&&/kidney/i.test(x.p?.reply)),undefined,{timeout:45000})
  await shot('answer')
 }
}finally{await b.close()}
