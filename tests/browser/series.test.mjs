import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']})
const p=await b.newPage({viewport:{width:390,height:844}})
const errors=[],writes=[]
p.on('pageerror',e=>errors.push(e.message))
p.setDefaultTimeout(45000)
try{
 await p.goto((process.env.DOCTINE_BASE||'http://127.0.0.1:8277')+'/?sample=1&scans=1')
 await p.check('#dc-auto')
 p.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(new URL(r.url()).pathname)})
 async function study(name){
  await p.setInputFiles('#dc .dc-pick input',fs.readdirSync('../'+name).sort().reverse().map(f=>'../'+name+'/'+f))
  if(name.startsWith('fx'))await p.setInputFiles('[aria-label="Fracture model"]','../fx.onnx')
  await p.waitForSelector('.dc-research:is([data-state=failed],[data-state=marked],[data-state=empty])')
  const state=await p.getAttribute('.dc-research','data-state')
  assert.notEqual(state,'failed')
  return state
 }
 const pixels=()=>p.evaluate(()=>{
  const c=document.querySelector('#dc-plane'),a=c.getContext('2d').getImageData(0,0,c.width,c.height).data
  let n=0
  for(let i=0;i<a.length;i+=4)if(a[i+2]>a[i]+15)n++
  return n
 })
 const cyan=()=>p.evaluate(()=>{
  const c=document.querySelector('#dc-space'),g=c.getContext('webgl2'),a=new Uint8Array(c.width*c.height*4)
  g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,a)
  return a.filter((v,i)=>i%4===0&&a[i+2]>180&&a[i+2]>v+95).length
 })
 for(const name of ['metal','mrt',...(process.env.EXCLUDE_HEAD?[]:['ctt'])]){
  const state=await study(name)
  console.log(name,state,await p.innerText('#dc-origin'),await pixels(),await cyan())
  assert.equal(state,'marked')
  if(name==='ctt')assert.equal(await pixels(),1568)
  if(name==='mrt')assert.equal(await pixels(),4722)
  assert.ok(await pixels()>0)
  assert.ok(await cyan()>0)
  if(name==='metal')assert.equal(await pixels(),400)
  if(name==='metal'){
   const slice=await p.inputValue('[name=slice]')
   await p.getByText('Next mark',{exact:true}).click()
   assert.notEqual(await p.inputValue('[name=slice]'),slice)
   await p.getByText('Previous mark',{exact:true}).click()
   assert.equal(await p.inputValue('[name=slice]'),slice)
  }
  await p.getByText('Hide overlay',{exact:true}).click()
  assert.equal(await pixels(),0)
  assert.equal(await cyan(),0)
  console.log('PASS source and 3D, hide',name)
 }
 let marks=[]
 for(const i of [0,13]){
  const state=await study('fx'+i)
  if(state==='marked'){assert.ok(await pixels()>0);marks.push(i)}
  assert.equal(await p.locator('#dc-space').count(),0)
 }
 assert.deepEqual(marks,[13]);console.log('PASS fracture box and no box, 2D only')
 assert.deepEqual(errors,[])
 assert.deepEqual(writes,[])
 console.log('PASS no writes')
} catch(e){console.log(errors,writes,await p.locator('.dc-research').innerText({timeout:1000}).catch(()=>''));throw e}finally{await b.close()}
