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

  await p.waitForSelector('.dc-research:is([data-state=isolated],[data-state=failed],[data-state=marked],[data-state=empty])')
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
 const labels=['control','fracture','metal','extcontrol','extfracture','extmetal']
 const outcomes=[]
 for(const group of labels){
  for(let i=0;i<(group.startsWith('ext')?2:4);i++){
   const state=await study((group.startsWith('ext')?'':'w')+group+i)
   const marks=(await p.locator('.dc-suggestion').allTextContents()).join(' ')
   assert.equal(await p.locator('#dc-space').count(),0)
   assert.equal(await p.locator('[aria-label="Fracture model"]').isVisible(),false)
   if(state==='marked'){
    assert.ok(await pixels()>0)
    await p.getByText('Hide overlay',{exact:true}).click()
    assert.equal(await pixels(),0)
   }
   const weak=p.getByText('Inspect weaker fracture marks',{exact:true})
   if(await weak.count()){
    await weak.click()
    await p.locator('button.dc-suggestion').filter({hasText:'Weak wrist fracture'}).click()
    assert.ok(await pixels()>0)
   }
   const row=[group,i,marks.includes('fracture'),marks.includes('hardware')]
   console.log(row);outcomes.push(row)
  }
 }
 assert.ok(outcomes.some(([g,i,f])=>g==='fracture'&&f))
 assert.ok(outcomes.some(([g,i,f,m])=>g==='metal'&&m))
 assert.deepEqual(writes,[])
 assert.deepEqual(errors,[])
 console.log('PASS wrist inference, controls, hide, no writes')
} catch(e){console.log(errors,writes,await p.locator('.dc-research').innerText({timeout:1000}).catch(()=>''));throw e}finally{await b.close()}
