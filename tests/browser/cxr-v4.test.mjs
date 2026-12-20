import {chromium} from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const v5=process.argv.includes('--v5')
const root=v5?'../v5inputs/':'../v4inputs/'
const cases=JSON.parse(fs.readFileSync(root+'manifest.json'))
assert.equal(cases.length,v5?12:80)
assert.equal(new Set(cases.map(c=>c.digest)).size,v5?12:80)
assert.equal(cases.filter(c=>c.positive).length,v5?8:40)
const source=fs.readFileSync('public/dicom/ai/localize.js','utf8').replace('const session=await load()','const session=await (self.cached ||= load())').replace('await session.release()','')
const b=await chromium.launch()
try{
 const p=await b.newPage()
 await p.route('**/*',r=>{
  const url=new URL(r.request().url())
  assert.equal(url.origin,'http://localhost:8277')
  const file=url.pathname.split('/').pop()
  if(file==='')return r.fulfill({body:'<html></html>',contentType:'text/html'})
  if(file==='localize.js')return r.fulfill({body:source,contentType:'text/javascript'})
  if(/^\d+\.raw$/.test(file))return r.fulfill({path:root+file})
  if(!/^(fusion5\.js|cx[01]\.bin|ort[\w.-]+)$/.test(file))return r.abort()
  return r.fulfill({path:'public/dicom/ai/'+file,contentType:file.endsWith('wasm')?'application/wasm':file.endsWith('js')?'text/javascript':'application/octet-stream'})
 })
 await p.goto('http://localhost:8277/')
 await p.evaluate(()=>{window.worker=new Worker('./localize.js')})
 const rows=[]
 for(const [i,item] of cases.entries()){
  const row=await p.evaluate(async ({i,item,v5})=>{
   const buf=new Uint8Array(await (await fetch(i+'.raw')).arrayBuffer())
   const w=item.width??(buf.length===262144?512:1024),h=item.height??w,src=buf.slice(0,w*h),gt=buf.slice(w*h)
   let min=0,max=255
   if(v5||gt.length){min=255;max=0;for(const x of src){min=Math.min(x,min);max=Math.max(x,max)}}
   return new Promise((resolve,reject)=>{
    worker.onerror=e=>reject(Error(e.message))
    worker.onmessage=({data})=>{
     if(data.progress)return
     if(data.failed)return reject(Error('worker failed'))
     let inter=0,n=0
     for(let j=0;j<gt.length;j++)if(gt[j]){n++;if(data.bits[j>>3]&(1<<(j&7)))inter++}
     resolve(v5?{extra:data.v5only,marked:data.count>0,dice:n?2*inter/(n+data.count):null}:{extra:data.v4only,marked:data.count>0&&!data.v5only,dice:data.v5only&&n?0:n?2*inter/(n+data.count):null})
    }
    worker.postMessage({src,w,h,min,max,inverse:false})
   })
  },{i,item,v5})
  assert.equal(typeof row.extra,'boolean')
  assert.equal(item.positive,row.dice!==null)
  if(item.positive)assert.ok(Number.isFinite(row.dice)&&row.dice>=0&&row.dice<=1)
  if(row.extra)assert.ok(row.marked)
  rows.push({...item,...row})
  console.log(i,row)
  fs.writeFileSync(root+'results.json',JSON.stringify(rows,null,2))
 }
 for(const version of (v5?['v4','v5']:['v3','v4'])){
  const hit=r=>r.marked&&(version===(v5?'v5':'v4')||!r.extra)
  const pos=rows.filter(r=>r.positive),neg=rows.filter(r=>!r.positive)
  console.log(version,pos.filter(hit).length,neg.filter(hit).length,pos.reduce((sum,r)=>sum+(hit(r)?r.dice:0),0)/pos.length)
 }
}finally{await b.close()}
