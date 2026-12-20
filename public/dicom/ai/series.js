'use strict'
// Research overlays in the source voxel grid. Never infer depth for projections.
async function session(kind,file){
 importScripts('rt22/ort.wasm.min.js')
 ort.env.wasm.numThreads=1
 ort.env.wasm.proxy=false
 ort.env.wasm.wasmPaths=new URL('./rt22/',self.location.href).href
 const weights=kind==='fx'?await file.arrayBuffer():await (await fetch(kind+'.bin',{credentials:'omit',redirect:'error'})).arrayBuffer()
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',weights)),x=>x.toString(16).padStart(2,'0')).join('')
 const expected={ct:'432a1c40e36c4cc8a53a1ed3018c0f28c072f76f800df2195477c295b9e343ae',wrist:'b210b7fb3d41814c97b6e413c5863b36fa11645bcc76e274df30fed836a403bc',fx:'5f16fff48dc54a5ca2b4c625a8df4d55c2beaeF18b202fc8dba6e1117a112686'.toLowerCase(),mr:'1d7724a8f1a97747f6d42e237417f8ddfc3a6e3cf97e60e3cc84c6eade0713d6'}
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
async function boxes(model,src,w,h,mark,mirror=false){
 const t=resize(src,w,h,640,true)
 if(!t)return
 const {a,W,H,left,top}=t,rgb=new Float32Array(3*a.length)
 if(mirror)for(let i=0;i<a.length;i+=640)a.subarray(i,i+640).reverse()
 for(let i=0;i<3;i++)rgb.set(a,i*a.length)
 const out=(await model.run({images:new ort.Tensor('float32',rgb,[1,3,640,640])})).output0.data
 if(out.length!==42000||!out.every(Number.isFinite))throw Error()
 const N=8400,boxes=[]
 for(let i=0;i<N;i++)if(out[4*N+i]>=.5){
  const x=(mirror?640-out[i]:out[i])-left,y=out[N+i]-top,bx=out[2*N+i]/2,by=out[3*N+i]/2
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
// Region proposals use source-grid coordinates throughout. No shared patient state.
function hardware(slices,w,h,voxel){
 const size=w*h,depth=slices.length,n=size*depth
 const spacing=voxel.reduce((prod,x)=>prod*x,1)
 if(!(spacing>0&&Number.isFinite(spacing)))throw Error()
 const labels=new Uint8Array(n)
 let total=0
 for(let z=0;z<depth;z++){
  const s=slices[z]
  for(let i=0;i<size;i++)if(s[i]>=1800){
   labels[z*size+i]=s[i]>=2500?2:1
   if(++total>2000000)throw Error()
  }
 }
 const queue=new Uint32Array(total),bySlice=new Map()
 for(let seed=0;seed<n;seed++){
  if(labels[seed]!==2)continue
  let end=0,strong=0,lo=depth,hi=-1,edge=false
  function enqueue(k){
   if(labels[k]===0)return
   if(labels[k]===2)strong++
   labels[k]=0;queue[end++]=k
  }
  enqueue(seed)
  for(let j=0;j<end;j++){
   const k=queue[j],x=k%w,y=Math.floor(k%size/w),z=Math.floor(k/size)
   if(x===0||x===w-1||y===0||y===h-1)edge=true
   lo=Math.min(lo,z);hi=Math.max(hi,z)
   if(x>0)enqueue(k-1)
   if(x<w-1)enqueue(k+1)
   if(y>0)enqueue(k-w)
   if(y<h-1)enqueue(k+w)
   if(z>0)enqueue(k-size)
   if(z<depth-1)enqueue(k+size)
  }
  if(edge||lo===hi||strong<6||end*spacing<4)continue
  for(let j=0;j<end;j++){
   const k=queue[j],i=k%size,z=Math.floor(k/size)
   if(!bySlice.has(z))bySlice.set(z,{z,count:0,bits:new Uint8Array(Math.ceil(size/8))})
   const f=bySlice.get(z)
   f.bits[i>>3]|=1<<(i&7);f.count++
  }
 }
 return Array.from(bySlice.values()).sort((a,b)=>a.z-b.z)
}
function ctSlice(src){
 const a=new Float32Array(128*128)
 for(let y=0;y<512;y++)for(let x=0;x<512;x++)a[(y>>2)*128+(x>>2)]+=Math.min(110,Math.max(0,src[512*y+x]))/16
 return a
}
async function head(model,slices){
 const planes=[],input=new Float32Array(3*16384)
 let previous,consistent=false
 let a=ctSlice(slices[0]),b=a,c=ctSlice(slices[1])
 for(let z=0;z<slices.length;z++){
  input.set(a);input.set(b,16384);input.set(c,32768)
  const map=(await model.run({image:new ort.Tensor('float32',input,[1,3,128,128])})).map.data
  if(map.length!==16384||!map.every(Number.isFinite))throw Error()
  let overlap=0,count=0
  const bits=new Uint8Array(32768)
  for(let k=0;k<map.length;k++)if(map[k]>0){
   if(previous?.[k]>0)overlap++
   const i=(k>>7)*2048+(k%128)*4
   for(let j=i;j<i+2048;j+=512)bits[j>>3]|=15<<(j&7)
   count+=16
  }
  if(overlap>=10)consistent=true
  if(count)planes.push({bits,z,count})
  previous=map
  a=b;b=c;c=z+2<slices.length?ctSlice(slices[z+2]):b
  postMessage({progress:z+1})
 }
 return {planes,isolated:!consistent&&planes.length>0}
}
async function wrist(model,src,w,h){
 const t=resize(src,w,h,160,false)
 if(!t)throw Error()
 const a=t.a.map(v=>v*255)
 async function run(){
  const map=(await model.run({image:new ort.Tensor('float32',a,[1,1,160,160])})).map.data
  if(map.length!==3200||!map.every(Number.isFinite))throw Error()
  return map.map(x=>1/(1+Math.exp(-x)))
 }
 const left=await run()
 for(let i=0;i<a.length;i+=160)a.subarray(i,i+160).reverse()
 const right=await run()
 let strong=false
 const regions=[0,1].map(index=>{
  const bits=new Uint8Array(Math.ceil(w*h/8))
  let count=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const start=index*1600+Math.floor((y+.5)*40/h)*40,col=Math.floor((x+.5)*40/w)
   const value=(left[start+col]+right[start+39-col])*.5
   if(index===0&&value>.99)strong=true
   if(value>.5){
    const i=y*w+x
    bits[i>>3]|=1<<(i&7);count++
   }
  }
  return count?[{bits,z:0,count}]:[]
 })
 return {regions,strong}
}

self.onmessage=async({data})=>{
 const {kind,file,slices,w,h}=data
 try{
  const model=kind==='dense'?null:await session(kind,file)
  if(kind==='dense')return postMessage({planes:hardware(slices,w,h,data.voxel)})
  if(kind==='ct'||kind==='wrist'){
   const result=kind==='ct'?await head(model,slices):await wrist(model,slices[0],w,h)
   await model.release()
   return postMessage(result)
  }
  const planes=[]
  for(let z=0;z<slices.length;z++){
   const src=slices[z],bits=new Uint8Array(Math.ceil(w*h/8))
   let count=0
   function mark(i){if(!(bits[i>>3]&(1<<(i&7)))){bits[i>>3]|=1<<(i&7);count++}}
   if(kind==='fx'){
    await boxes(model,src,w,h,mark)
    await boxes(model,src,w,h,mark,true)
   }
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
