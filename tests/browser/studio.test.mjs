import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try{
 const p=await b.newPage({viewport:{width:1366,height:874}})
 p.setDefaultTimeout(18000)
 p.on('pageerror',e=>console.log(e.message.slice(0,90)))
 await p.goto((process.env.DOCTINE_BASE||'http://127.0.0.1:8192')+'/?sample=1&map=1&studio=1')
 await p.waitForSelector('#ax-dialog[data-style=mesh]')
 for(const width of [1366,390]){
  await p.setViewportSize({width,height:850})
  await p.waitForTimeout(1500)
  await p.screenshot({path:'../studio-'+width+'.png'})
  assert.equal(await p.locator('.ax-profile').isVisible(),width===1366)
 }
 await p.locator('.af [data-name="Right clavicle"]').click()
 assert.match(await p.innerText('.ax-info'),/Follow-up after repair/)
 console.log('PASS reference view desktop and mobile, linked shoulder report')
}finally{await b.close()}
