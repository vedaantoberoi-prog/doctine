import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
const p=await b.newPage({viewport:{width:1280,height:890}})
const errors=[]
p.on('pageerror',e=>{console.log(e.message.slice(0,120));errors.push(e)})
p.setDefaultTimeout(12000)
try{
 await p.goto((process.env.DOCTINE_BASE||'http://127.0.0.1:8192')+'/?sample=1')
 await p.click('[data-bm=dicom]')
 await p.click('#dc-example')
 const ready=async()=>{await p.waitForSelector('#dc-plane');await p.waitForTimeout(300)}
 await ready()
 const pixel=()=>p.evaluate(()=>[...document.querySelector('#dc-plane').getContext('2d').getImageData(63,43,1,1).data])
 assert.equal((await pixel())[0],255)
 assert.equal(await p.inputValue('#dc [name=slice]'),'25')
 await p.waitForSelector('#dc-space')
 await p.screenshot({path:'../dc-screen.png'})
 const rendered=()=>p.evaluate(()=>{let c=document.querySelector('#dc-space'),g=c.getContext('webgl2'),a=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,a);return a.filter((v,i)=>i%4===0&&v>198&&v>a[i+1]+75).length})
 assert.ok(await rendered()>100)
 await p.getByText('Hide overlay',{exact:true}).click()
 assert.ok((await pixel())[0]<230)
 assert.equal(await rendered(),0)
 console.log('PASS CT SEG on exact source pixel, 3D highlight and hide')
 const files=m=>fs.readdirSync('../phantoms/'+m).map(f=>'../phantoms/'+m+'/'+f)
 const upload=async list=>{await p.setInputFiles('#dc input[type=file]',list);await p.waitForFunction(()=>!document.querySelector('.dc-body').textContent.includes('Reading scan'))}
 for(const m of ['MR','DX','CT']){
  await upload(files(m));await ready()
  assert.equal(await p.locator('#dc-space').count(),m==='DX'?0:1)
  assert.equal((await pixel())[0],255)
  console.log('PASS '+m)
 }
 await upload([...files('CT').slice(0,-1),'../phantoms/shifted.dcm'])
 assert.match(await p.innerText('.dc-body'),/does not match/)
 await upload(files('CT').filter((_,i)=>i!==12))
 assert.match(await p.innerText('.dc-body'),/Irregular/)
 await upload([files('CT')[0],files('MR')[0]])
 assert.match(await p.innerText('.dc-body'),/one study/)
 console.log('PASS shifted mask, missing plane, mixed studies rejected')
 assert.equal(errors.length,0)
} catch(e){console.log((await p.locator('.dc-body').innerText({timeout:500}).catch(()=>'' )).slice(0,200));throw e}finally{await b.close()}
