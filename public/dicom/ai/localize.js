
'use strict'
importScripts('fusion5.js')
// Receives decoded grayscale samples only. Never accept a model URL or POST pixels.
async function load(){
 importScripts('ort.wasm.min.js')
 ort.env.wasm.numThreads=1
 ort.env.wasm.proxy=false
 ort.env.wasm.wasmPaths=new URL('./',self.location.href).href
 const bytes=new Uint8Array(38817565)
 await Promise.all([0,1].map(async i=>{
  const response=await fetch(`cx${i}.bin`,{credentials:'omit',redirect:'error'})
  if(!response.ok)throw Error()
  bytes.set(new Uint8Array(await response.arrayBuffer()),i*20000000)
 }))
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
 if(digest!=='ddbc6e5afc3216b41c872d994d04eb08540de42cb51e261d4fbe2fa97bb6c996')throw Error()
 return ort.InferenceSession.create(bytes,{executionProviders:['wasm'],graphOptimizationLevel:'all'})
}
function tensor({src,w,h,min,max,inverse}){
 const n=512,plane=n*n,a=new Float32Array(plane*3)
 const means=[.485,.456,.406],sd=[.229,.224,.225]
 const pixel=(x,y)=>src[Math.max(0,Math.min(y,h-1))*w+Math.max(0,Math.min(x,w-1))]
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const x=(i+.5)*w/n-.5,y=(j+.5)*h/n-.5,l=Math.floor(x),t=Math.floor(y),u=x-l,v=y-t
  const p=(1-v)*((1-u)*pixel(l,t)+u*pixel(l+1,t))+v*((1-u)*pixel(l,t+1)+u*pixel(l+1,t+1))
  let f=Math.round(255*(p-min)/(max-min))/255
  if(inverse)f=1-f
  for(let k=0;k<3;k++)a[plane*k+j*n+i]=(f-means[k])/sd[k]
 }
 return new ort.Tensor('float32',a,[1,3,n,n])
}
self.onmessage=async({data})=>{
 const {w,h}=data
 try{
  const session=await load()
  postMessage({progress:true})
  const image=tensor(data),out=await session.run({image})
  const map=out.map.data,score=out.cls.data[0]
  if(map.length!==512*512||!Number.isFinite(score)||!map.every(Number.isFinite))throw Error()
  const bits=new Uint8Array(Math.ceil(w*h/8))
  let count=0
  // Reorient the reflected prediction into source coordinates before averaging.
  // Scores are uncalibrated. Never send them to the display as probabilities.
  for(let i=0;i<image.data.length;i+=512)image.data.subarray(i,i+512).reverse()
  const reflected=await session.run({image})
  const mirror=reflected.map.data,second=reflected.cls.data[0]
  if(mirror.length!==map.length||!mirror.every(Number.isFinite)||!Number.isFinite(second))throw Error()
  const prior=score>=.68||second>=.80||(score+second)/2>=.55
  // Extra candidates need overlapping masks in both orientations.
  let overlap=0,total=0,area=0,strong=0,peak=0
  if(!prior){
   for(let i=0;i<map.length;i++){
    const a=map[i]>.5,b=mirror[i^511]>.5
    total+=Number(a)+Number(b)
    if(a&&b)overlap++
    const mean=Math.fround((map[i]+mirror[i^511])/2)
    if(mean>.5)area++
    if(mean>Math.fround(.8))strong++
    peak=Math.max(mean,peak)
   }
  }
  const high=Math.max(score,second),low=Math.min(score,second)
  const v4=prior||(high>=.5&&low>=.08&&total>0&&2*overlap>=.45*total)
  const accepted=v4||(overlap>=128&&fusion5([Math.log1p(area),Math.log1p(overlap),Math.log1p(strong),high,low,peak]))
  const additional=accepted&&score<.68
  if(accepted)for(let i=0;i<map.length;i++)map[i]=(map[i]+mirror[i^511])/2
  if(accepted)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const p=Math.floor((y+.5)*512/h)*512+Math.floor((x+.5)*512/w)
   if(map[p]>.5){const k=y*w+x;bits[k>>3]|=1<<(k&7);count++}
  }
  await session.release()
  postMessage({count,bits,additional:additional&&count>0,v4only:v4&&!prior&&count>0,v5only:!v4&&count>0},[bits.buffer])
 }catch{postMessage({failed:true})}
}
