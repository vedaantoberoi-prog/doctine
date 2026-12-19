import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try{
 const p=await b.newPage({viewport:{width:390,height:844}})
 p.setDefaultTimeout(30000)
 const errors=[],posts=[]
 p.on('pageerror',e=>errors.push(e.message.slice(0,120)))
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,130))})
 p.on('response',r=>{if(r.url().includes('/dicom/ai/'))console.log(r.status(),r.url().split('/').at(-1))})
 await p.goto((process.env.DOCTINE_BASE||'http://127.0.0.1:8192')+'/?sample=1&scans=1')
 await p.waitForSelector('#dc-auto')
 p.on('request',r=>{if(r.method()!=='GET'&&r.method()!=='HEAD')posts.push(r.method())})
 const upload=f=>p.setInputFiles('#dc input[type=file]',f)
 await p.check('#dc-auto')
 await upload('../test-3.dcm')
 const result=async()=>{await p.waitForSelector('.dc-research:is([data-state=failed],[data-state=marked],[data-state=empty])',{timeout:110000});return p.getAttribute('.dc-research','data-state')}
 assert.equal(await result(),'marked')
 const mask=await p.evaluate(()=>{
  const c=document.querySelector('#dc-plane'),a=c.getContext('2d').getImageData(0,0,c.width,c.height).data
  return Array.from({length:c.width*c.height},(_,i)=>a[4*i+2]>a[4*i]+15?1:0)
 })
 console.log('Positive highlight pixels',mask.reduce((s,x)=>s+x,0))
 const fs=await import('node:fs')
 fs.writeFileSync('../prediction.bin',Buffer.from(mask))
 await p.getByText('Hide overlay',{exact:true}).click()
 assert.ok(await p.evaluate(()=>{const c=document.querySelector('#dc-plane'),a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return a.every((v,i)=>i%4!==0||a[i+2]===v)}))
 await upload('../test-4.dcm')
 assert.equal(await result(),'empty')
 await upload('../test-3.dcm')
 await p.waitForSelector('.dc-research[data-state=loading]')
 await p.click('#dc-example')
 await p.waitForSelector('#dc-space')
 assert.match(await p.innerText('.dc-research'),/No AI analysis ran/)
 assert.equal(await p.locator('.dc-suggestion').count(),0)
 assert.deepEqual(errors,[])
 assert.deepEqual(posts,[])
 console.log('PASS local X-ray model, hide, negative, cancellation, CT exclusion and no POST')
}finally{await b.close()}
