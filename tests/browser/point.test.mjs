import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
const p=await b.newPage({viewport:{width:390,height:844}})
p.setDefaultTimeout(22000)
p.on('pageerror',e=>console.log(e.message.slice(0,160)))
try{
 await p.goto((process.env.DOCTINE_BASE||'http://127.0.0.1:8192')+'/?sample=1')
 await p.click('.ax-launch')
 await p.fill('#ax-dialog input[type=search]','Left eye')
 await p.getByRole('button',{name:'Left eye',exact:true}).click()
 await p.waitForTimeout(1400)
 await p.click('[data-op=pin]')
 await p.click('#ax-dialog canvas')
 await p.selectOption('.ax-edit select','Surgery')
 await p.fill('.ax-edit textarea','Fictional eye procedure')
 await p.click('.ax-edit .ax-add')
 await p.waitForSelector('[data-op=locate]')
 assert.match(await p.innerText('.ax-notes'),/Fictional eye procedure/)
 assert.equal(await p.evaluate(()=>S.reports[0].fields['Atlas point']?.split(',').length),3)
 await p.click('[data-op=exit]')
 await p.click('.ax-launch')
 await p.click('[data-op=locate]')
 assert.match(await p.innerText('.ax-status'),/Left eye/)
 console.log('PASS user-selected procedure point and reopen')
 await p.click('[data-op=peel]')
 assert.match(await p.innerText('[data-op=undo]'),/Left eye/)
 await p.click('[data-op=undo]')
 assert.equal(await p.locator('[data-op=undo]').count(),0)
 console.log('PASS hide and restore structure')
 await p.click('[data-op=scans]')
 const dir='../dicomdeps/pydicom/data/test_files/'
 if(fs.existsSync(dir)){
  for(const f of ['CT_small.dcm','MR_small.dcm','MR_small_implicit.dcm']){
   await p.setInputFiles('#dc input[type=file]',dir+f)
   await p.waitForSelector('#dc-plane')
   console.log('PASS pydicom '+f)
  }
  await p.setInputFiles('#dc input[type=file]',dir+'MR_small_RLE.dcm')
  await p.waitForSelector('.dc-body:has-text("Compressed")')
  console.log('PASS unsupported encoding rejected')
 }
}finally{await b.close()}
