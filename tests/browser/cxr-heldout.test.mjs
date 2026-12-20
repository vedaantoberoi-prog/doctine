// Run locally with the public directory served at 127.0.0.1:8277.
// Reuse a session for throughput. No change to weights, transforms, gates or masks.
import {chromium} from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const cases=JSON.parse(fs.readFileSync('../locked.json'))
const b=await chromium.launch()
try{
 const p=await b.newPage()
 await p.goto('http://127.0.0.1:8277/dicom/ai/NOTICE.txt')
 const src=fs.readFileSync('public/dicom/ai/localize.js','utf8').replace('const session=await load()','const session=await (self.cached ||= load())').replace('await session.release()','')
 await p.route('**/localize.js',r=>r.fulfill({contentType:'text/javascript',body:src}))
 await p.evaluate(()=>{window.worker=new Worker('./localize.js')})
 const results=[]
 for(const [i,r] of cases.entries()){
  const res=await p.evaluate(encoded=>new Promise((resolve,reject)=>{
   const buf=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0))
   const w=buf.length===262144?512:1024
   const src=buf.slice(0,w*w),gt=buf.slice(w*w)
   worker.onerror=e=>reject(Error(e.message))
   worker.onmessage=({data})=>{
    if(data.progress)return
    if(data.failed)return reject(Error('worker failed'))
    let inter=0,n=0
    for(let j=0;j<gt.length;j++)if(gt[j]){n++;if(data.bits[j>>3]&(1<<(j&7)))inter++}
    resolve({extra:data.additional,marked:data.count>0&&!data.v4only&&!data.v5only,dice:n?2*inter/(n+data.count):null})
   }
   let min=0,max=255
   if(w===1024){min=255;max=0;for(const x of src){min=Math.min(x,min);max=Math.max(x,max)}}
   worker.postMessage({src,w,h:w,min,max,inverse:false})
  }),fs.readFileSync('../check'+i+'.raw').toString('base64'))
  assert.equal(typeof res.extra,'boolean')
  results.push(res)
  console.log(i,res)
  fs.writeFileSync('../wasm-results.json',JSON.stringify(results))
 }
 assert.equal(results.length,48)
 for(const key of ['baseline','combined']){
  const ok=r=>r.marked&&(key==='combined'||!r.extra)
  const pos=results.slice(0,24),neg=results.slice(24)
  console.log(key,pos.filter(ok).length,neg.filter(ok).length,pos.reduce((sum,r)=>sum+(ok(r)?r.dice:0),0)/24)
 }
}finally{await b.close()}
