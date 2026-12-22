import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import {resolve,sep} from 'node:path'
import {existsSync} from 'node:fs'
import {freeQuestion} from '../../tools/free-questions.mjs'
const base='https://securefiles19.doctine-staging.pages.dev'
const live=process.env.LIVE_FREE==='1'
const root=resolve('public')
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try{
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'block'})
 p.setDefaultTimeout(30000)
 const requests=[],errors=[]
 p.on('pageerror',e=>errors.push(e.message.slice(0,100)))
 await p.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname
   if(req.method()==='POST' && path.startsWith('/api/')){
     requests.push(path)
     if(!['/api/atlas','/api/free-chat'].includes(path))return route.abort()
     const data=req.postDataJSON()
     assert.deepEqual(Object.keys(data).sort(),path==='/api/atlas'?['question','topic']:['question'])
     if(live)return route.continue()
     const env={DOCTINE_ATLAS_AI:{run:async(_,args)=>({response:args.messages[0].content.startsWith('Review safety')?'ALLOW':data.topic?'Fixture: kidney filtration.':'Fixture: sleep and the circadian clock.'})}}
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
 await p.tap('.ax-launch')
 await p.fill('#ax-dialog input[type=search]','Left kidney')
 await p.getByRole('button',{name:'Left kidney',exact:true}).first().tap()
 await p.tap('[data-op=ask]')
 await p.fill('#ag-input','What filters blood inside this organ?')
 assert.equal(requests.length,0)
 await p.tap('.ag-form button')
 await p.waitForSelector('#atlas-guide section[aria-busy=false]')
 const answer=await p.innerText('#atlas-guide section p')
 console.log('Organ',answer)
 assert.match(answer,/filtr|filter|nephron|glomerul/i)
 assert.ok(await p.locator('#atlas-guide').evaluate(d=>d.scrollWidth<=d.clientWidth+1))
 await p.tap('.ag-back')
 await p.tap('#ax-dialog [data-op=exit]')
 const chat=p.locator('#tabbar [data-nav=chat]')
 await chat.tap()
 await p.fill('#ci','What is the relationship between sleep and circadian rhythm?')
 await p.tap('#cf button.pri')
 await p.waitForSelector('#freeallow')
 assert.equal(requests.length,1)
 await p.tap('#freeallow')
 await p.waitForFunction(()=>!S.typing && (S.cerr || S.msgs.at(-1)?.r==='a'))
 const reply=await p.evaluate(()=>S.msgs.at(-1)?.p?.reply||S.cerr)
 console.log('General',reply)
 assert.match(reply,/sleep|circadian/i)
 assert.ok((await p.innerText('#msgs')).includes(reply.slice(0,20)))
 await p.setViewportSize({width:320,height:640})
 await p.fill('#ci','I have severe chest pain right now')
 await p.tap('#cf button.pri')
 await p.waitForFunction(()=>S.msgs.at(-1)?.p?.urgency==='emergency')
 assert.deepEqual(requests,['/api/atlas','/api/free-chat'])
 assert.deepEqual(errors,[])
 console.log('PASS',live?'live':'simulated','organ, consent, general, emergency, no record context')
}finally{await b.close()}
