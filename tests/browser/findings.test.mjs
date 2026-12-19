import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try{
 const p=await b.newPage({viewport:{width:390,height:844}})
 p.setDefaultTimeout(17000)
 p.on('pageerror',e=>console.log(e.message.slice(0,100)))
 await p.goto((process.env.DOCTINE_BASE||'http://127.0.0.1:8192')+'/?sample=1&map=1')
 await p.waitForSelector('.af')
 await p.waitForTimeout(1500)
 if(process.env.BIO_SHOTS)await p.screenshot({path:'../demo-personal.png'})
 const results=await p.evaluate(async()=>{
  const names=await (await fetch('anatomy/names.json')).json()
  const rows=parseText(['MRI\nHistory: Left femur fracture\nFindings: Hardware along right tibia.\nImpression: No acute fracture of right tibia.']).rows
  const doc={cat:'Imaging',fields:Object.fromEntries(rows.map(x=>[x.k,x.v]))}
  const map=Findings.index([doc],names)
  return [[...map.byName.keys()],map.byName.get('Right tibia').length,Findings.index([{...doc,scan:{},checked:false}],names).all.length,Findings.index([],names).all.length]
 })
 assert.deepEqual(results,[['Right tibia'],2,0,0])
 await p.click('.ax-tag[data-name="Left tibia"]')
 assert.match(await p.innerText('.af'),/No acute fracture/)
 await p.waitForTimeout(1200)
 if(process.env.BIO_SHOTS)await p.screenshot({path:'../demo-tibia.png'})
 await p.click('.af [data-op=record]')
 await p.waitForSelector('.rx-hl')
 await p.click('.rx-hl [data-bm=map]')
 await p.fill('#af-link input','Left femur')
 await p.selectOption('#af-link select','Left femur')
 await p.fill('#af-link textarea','Fictional annotation')
 await p.click('#af-link .pri')
 await p.click('#rx-710 [data-bm=anatomy]')
 await p.click('.af [data-name="Left femur"]')
 assert.match(await p.innerText('.af'),/Fictional annotation/)
 console.log('PASS report mapping, history exclusion, review gating, manual linking and source navigation')
}finally{await b.close()}
