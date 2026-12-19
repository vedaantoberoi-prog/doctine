import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
const p=await b.newPage({viewport:{width:390,height:844}})
p.setDefaultTimeout(16000)
let errors=[]
p.on('pageerror',e=>errors.push(e.message.slice(0,150)))
p.on('console',m=>{if(/shader error|VALIDATE_STATUS/i.test(m.text()))errors.push(m.text().slice(0,450))})
try{
 await p.goto((process.env.DOCTINE_BASE||'http://127.0.0.1:8192')+'/?sample=1')
 await p.click('.ax-launch')
 for(const mode of ['flow','pacemaker','eyes','braces','air','outer','deep','arteries','veins','bone','organ','teeth']){
  await p.locator('[data-mode="'+mode+'"]').first().click()
  await p.waitForTimeout(900)
  console.log(mode,await p.innerText('.ax-status'))
  if(process.env.BIO_SHOTS)await p.screenshot({path:'../lab-'+mode+'.png'})
 }
 await p.click('nav [data-op=preset][data-i="1"]')
 await p.locator('.ax-lab input').fill('49')
 assert.equal(await p.innerText('.ax-lab output'),'49%')
 await p.waitForTimeout(900)
 if(process.env.BIO_SHOTS)await p.screenshot({path:'../lab-cut.png'})
 assert.deepEqual(errors,[])
 console.log('PASS layers, devices, vessels and clipping')
}finally{console.log(errors.slice(0,2));await b.close()}
