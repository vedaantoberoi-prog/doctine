'use strict'
// Research overlays in the source voxel grid. Never infer depth for projections.
async function session(kind,file){
 importScripts('rt22/ort.wasm.min.js')
 ort.env.wasm.numThreads=1
 ort.env.wasm.proxy=false
 ort.env.wasm.wasmPaths=new URL('./rt22/',self.location.href).href
 const weights=kind==='fx'?await file.arrayBuffer():await (await fetch(kind+'.bin',{credentials:'omit',redirect:'error'})).arrayBuffer()
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',weights)),x=>x.toString(16).padStart(2,'0')).join('')
 const expected={ct:'734ecc52bb7aa5c14a9f0735980491ce372661622bc1d75ce5344bf9a21ac280',fx:'5f16fff48dc54a5ca2b4c625a8df4d55c2beaeF18b202fc8dba6e1117a112686'.toLowerCase(),mr:'1d7724a8f1a97747f6d42e237417f8ddfc3a6e3cf97e60e3cc84c6eade0713d6'}
 if(hash!==expected[kind])throw Error()
 return ort.InferenceSession.create(weights,{executionProviders:['wasm']})
}
function resize(src,w,h,n,letterbox){
 let min=Infinity,max=-Infinity
 for(const p of src){min=Math.min(min,p);max=Math.max(max,p)}
 if(max<=min)return null
 const W=letterbox?Math.round(n*w/Math.max(w,h)):n,H=letterbox?Math.round(n*h/Math.max(w,h)):n
 const left=(n-W)>>1,top=(n-H)>>1
 const a=new Float32Array(n*n).fill(114/255)
 for(let j=0;j<H;j++)for(let i=0;i<W;i++){
  const x=Math.max(0,(i+.5)*w/W-.5),y=Math.max(0,(j+.5)*h/H-.5)
  const u=Math.floor(x),v=Math.floor(y),dx=x-u,dy=y-v
  const k=v*w+u,r=u+1<w?1:0,b=v+1<h?w:0
  const p=(1-dy)*(src[k]*(1-dx)+src[k+r]*dx)+dy*(src[k+b]*(1-dx)+src[k+b+r]*dx)
  a[(top+j)*n+left+i]=(p-min)/(max-min)
 }
 return {a,W,H,left,top}
}
async function boxes(model,src,w,h,mark){
 const t=resize(src,w,h,640,true)
 if(!t)return
 const {a,W,H,left,top}=t,rgb=new Float32Array(3*a.length)
 for(let i=0;i<3;i++)rgb.set(a,i*a.length)
 const out=(await model.run({images:new ort.Tensor('float32',rgb,[1,3,640,640])})).output0.data
 if(out.length!==42000||!out.every(Number.isFinite))throw Error()
 const N=8400,boxes=[]
 for(let i=0;i<N;i++)if(out[4*N+i]>=.5){
  const x=out[i]-left,y=out[N+i]-top,bx=out[2*N+i]/2,by=out[3*N+i]/2
  const l=Math.max(0,Math.floor((x-bx)*w/W)),r=Math.min(w-1,Math.ceil((x+bx)*w/W))
  const t=Math.max(0,Math.floor((y-by)*h/H)),b=Math.min(h-1,Math.ceil((y+by)*h/H))
  if(l<r&&t<b)boxes.push({l,r,t,b,score:out[4*N+i]})
 }
 const keep=[]
 for(const a of boxes.sort((a,b)=>b.score-a.score)){
  const {l,r,t,b}=a
  if(keep.some(k=>{
   const i=Math.max(0,Math.min(r,k.r)-Math.max(l,k.l))*Math.max(0,Math.min(b,k.b)-Math.max(t,k.t))
   return i>.45*((r-l)*(b-t)+(k.r-k.l)*(k.b-k.t)-i)
  }))continue
  keep.push(a)
  const width=Math.max(2,Math.round(Math.min(w,h)/250))
  for(let j=t;j<=b;j++)for(let i=l;i<=r;i++)if(Math.min(i-l,r-i,j-t,b-j)<width)mark(j*w+i)
  if(keep.length>=10)break
 }
}
self.onmessage=async({data})=>{
 const {kind,file,slices,w,h}=data
 try{
  const model=kind==='dense'?null:await session(kind,file)
  const planes=[]
  for(let z=0;z<slices.length;z++){
   const src=slices[z],bits=new Uint8Array(Math.ceil(w*h/8))
   let count=0
   function mark(i){if(!(bits[i>>3]&(1<<(i&7)))){bits[i>>3]|=1<<(i&7);count++}}
   if(kind==='dense'){
    for(let i=0;i<src.length;i++)if(src[i]>=2500&&i%w>0&&i%w<w-1&&
     (src[i-1]>=2500||src[i+1]>=2500)&&(src[i-w]>=2500||src[i+w]>=2500))mark(i)
   }else if(kind==='ct'){
    const input=new Float32Array(128*128)
    for(let j=0;j<h;j++)for(let i=0;i<w;i++)input[(j>>2)*128+(i>>2)]+=Math.min(110,Math.max(0,src[j*w+i]))/16
    const map=(await model.run({image:new ort.Tensor('float32',input,[1,1,128,128])})).map.data
    if(map.length!==128*128||!map.every(Number.isFinite))throw Error()
    for(let j=0;j<h;j++)for(let i=0;i<w;i++)if(map[(j>>2)*128+(i>>2)]>0)mark(j*w+i)
   }else if(kind==='fx')await boxes(model,src,w,h,mark)
   else{
    const t=resize(src,w,h,224,false)
    if(t){
     const map=(await model.run({image:new ort.Tensor('float32',t.a,[1,1,224,224])})).map.data
     if(map.length!==224*224||!map.every(Number.isFinite))throw Error()
     for(let j=0;j<h;j++)for(let i=0;i<w;i++)if(map[Math.floor((j+.5)*224/h)*224+Math.floor((i+.5)*224/w)]>.5)mark(j*w+i)
    }
   }
   if(count)planes.push({bits,count,z})
   postMessage({progress:z+1})
  }
  await model?.release()
  postMessage({planes},planes.map(p=>p.bits.buffer))
 }catch{postMessage({failed:true})}
}
