import {chest,teaching} from './cxr.js'

import {research} from './research.js'
function volume(canvas,v){
 const gl=canvas.getContext('webgl2',{antialias:false,alpha:false,preserveDrawingBuffer:true})
 if(!gl)throw Error()
 const program=gl.createProgram()
 function shader(type,src){
  const sh=gl.createShader(type)
  gl.shaderSource(sh,'#version 300 es\n'+src);gl.compileShader(sh)
  if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh))
  gl.attachShader(program,sh)
 }
 shader(gl.VERTEX_SHADER,`out vec2 uv;
 void main(){
  vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
  uv=p;gl_Position=vec4(p,0.,1.);
 }`)
 shader(gl.FRAGMENT_SHADER,`precision highp float;
 uniform highp sampler3D vox;
 uniform highp sampler3D roi;
 uniform vec3 extent,win,angle;
 uniform float clipZ,steps,researchMask;
 in vec2 uv;out vec4 color;
 vec3 rotateView(vec3 p){
  float a=angle.x,b=angle.y;
  p.yz=mat2(cos(b),sin(b),-sin(b),cos(b))*p.yz;
  p.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*p.xz;
  return p;
 }
 void main(){
  vec3 direction=rotateView(vec3(.00001,.00001,1.));
  vec3 origin=rotateView(vec3(uv.x,-uv.y,0.)*angle.z);
  vec3 a=(-extent*.5-origin)/direction,b=(extent*.5-origin)/direction;
  vec3 lo=min(a,b),hi=max(a,b);
  float start=max(lo.x,max(lo.y,lo.z)),end=min(hi.x,min(hi.y,hi.z));
  vec3 base=vec3(.022,.05,.065);
  if(start>=end){color=vec4(base,1);return;}
  float dt=(end-start)/steps,acc=0.,hit=0.,light=0.;
  for(int i=0;i<768;i++){
   if(float(i)>=steps)break;
   vec3 q=(origin+direction*(start+(float(i)+.5)*dt))/extent+.5;
   if(q.z<clipZ)continue;
   float f=clamp((texture(vox,q).r-win.x)/win.y+.5,0.,1.);
   if(win.z<0.)f=1.-f;
   float weight=(1.-acc)*(1.-exp(-dt*win.z*sign(win.z)*f*f*f));
   light+=weight*(.25+.75*f)*(1.-.34*float(i)/steps);
   acc+=weight;
   hit=max(hit,texture(roi,q).r);
  }
  vec3 body=base*(1.-acc)+vec3(1.,.94,.86)*light;
  color=vec4(mix(body,mix(vec3(1.,.44,.13),vec3(.07,.92,1.),researchMask),hit*.83),1.);
 }`)
 gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error()
 gl.useProgram(program)
 const u=k=>gl.getUniformLocation(program,k)
 const {w,h,depth,voxel,min,max}=v,span=max-min||1
 const ext=[w*voxel[0],h*voxel[1],depth*voxel[2]]
 gl.uniform3fv(u('extent'),ext.map(x=>x/Math.max(...ext)))
 gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
 function texture(key,i,filter){
  gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_3D,gl.createTexture())
  for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])gl.texParameteri(gl.TEXTURE_3D,k,gl.CLAMP_TO_EDGE)
  for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_3D,k,filter)
  gl.uniform1i(u(key),i)
 }
 function upload(bytes){
  gl.texImage3D(gl.TEXTURE_3D,0,gl.R8,w,h,depth,0,gl.RED,gl.UNSIGNED_BYTE,bytes)
  if(gl.getError()!==gl.NO_ERROR)throw Error()
 }
 const bytes=new Uint8Array(w*h*depth)
 for(let z=0;z<depth;z++)for(let j=0;j<w*h;j++)bytes[z*w*h+j]=Math.round(255*(v.slices[z][j]-min)/span)
 texture('vox',0,gl.LINEAR);upload(bytes)
 texture('roi',1,gl.NEAREST)
 let yaw=0,pitch=-.9,zoom=.68,last
 const draw=(fast=false)=>{
  const size=fast?210:480
  if(canvas.width!==size)canvas.width=canvas.height=size
  gl.viewport(0,0,size,size)
  gl.uniform3f(u('angle'),yaw,pitch,zoom)
  gl.uniform3f(u('win'),(v.center-min)/span,v.width/span,(v.inverse?-1:1)*v.opacity)
  gl.uniform1f(u('clipZ'),v.clip)
  gl.uniform1f(u('steps'),fast?100:Math.min(768,Math.max(192,w,h,depth)*1.35))
  gl.drawArrays(gl.TRIANGLES,0,3)
 }
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);last=e}
 canvas.onpointermove=e=>{
  if(!last)return
  yaw+=(e.clientX-last.clientX)*.013;pitch+=(e.clientY-last.clientY)*.013;last=e;draw(true)
 }
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{if(last){last=null;draw()}}
 return {draw,mask(data,ai){gl.uniform1f(u('researchMask'),ai?1:0);upload(data)},reset(){pitch=-.9;yaw=0;zoom=.68;draw()},zoom(x){zoom=Math.min(2,Math.max(.12,zoom*x));draw()},dispose(){gl.getExtension('WEBGL_lose_context')?.loseContext()}}
}
function display(d,v){
 const $=s=>d.querySelector(s),{w,h,depth,min,max,labels}=v
 const size=w*h,mask=new Uint8Array(size*depth),multi=depth>1,span=max-min||1
 const range=(key,label,lo,hi,val,step=1)=>`<label>${label} <output></output><input type="range" name="${key}" min="${lo}" max="${hi}" step="${step}" value="${val}"></label>`
 v.center=Number.isFinite(v.center)?v.center:(min+max)/2
 v.width=v.width>0?v.width:span
 v.clip=0;v.opacity=22;v.slice=Math.floor(depth/2)
 $('.dc-body').innerHTML=`<div class="dc-info"><b>${v.mod} · ${w} × ${h} · ${depth} ${multi?'slices':'image'}</b> <span>${multi?'3D from source pixels':'2D projection or single slice'}</span></div>
 <div class="dc-grid"><section><h3>Source image <span id="dc-z"></span><small id="dc-origin"></small></h3><canvas id="dc-plane"></canvas>${multi?range('slice','Slice',1,depth,v.slice+1):''}<p id="dc-probe">Tap the image for pixel coordinates.</p></section>
 ${multi?`<section><h3>Volume · drag to rotate</h3><canvas id="dc-space"></canvas><div class="dc-tools"><button data-zoom=".8">+</button><button data-zoom="1.25">−</button><button id="dc-reset">Reset angle</button></div>${range('clip','Peel from first slice (%)',0,99,0)}${range('opacity','Density',1,100,22)}</section>`:''}
 <section class="dc-controls"><div class="dc-research"><small>RESEARCH / LOCAL</small></div><h3>Regions</h3><div class="dc-regions"></div>
 <p>${labels.length?'Orange shows the selected SEG mask, including points hidden behind tissue in 3D. Check the source slice. Labels come from the file and may be unverified.':v.supplied?'The supplied mask contains no marked pixels.':'No segmentation supplied. Intensity alone does not identify disease.'}</p>
 <h3>Image contrast</h3>${range('center','Level',Math.min(min,v.center)-span/2,Math.max(max,v.center)+span/2,v.center,.1)}${range('width','Window',.1,Math.max(span*2,v.width),v.width,.1)}
 <p>Source order follows the scan plane. This is a display preview with reduced 3D intensity precision. Do not use for diagnosis or surgical planning.</p></section></div>`
 const c=$('#dc-plane'),ctx=c.getContext('2d')
 c.width=w;c.height=h;c.style.aspectRatio=String(w*v.voxel[0]/(h*v.voxel[1]))
 const img=ctx.createImageData(w,h)
 let renderer,active=null
 if(multi)try{renderer=volume($('#dc-space'),v);renderer.mask(mask)}catch{
  renderer?.dispose();renderer=null
  $('#dc-space').parentElement.textContent='3D unavailable on this device. Source slices remain available.'
 }
 function plane(){
  const src=v.slices[v.slice]
  for(let i=0;i<size;i++){
   let gray=Math.max(0,Math.min(255,255*((src[i]-v.center)/v.width+.5)))
   if(v.inverse)gray=255-gray
   const hit=mask[v.slice*size+i]
   if(hit&&active?.ai){
    const offset=v.slice*size+i, border=i<w||i>=size-w||i%w===0||i%w===w-1||!mask[offset-1]||!mask[offset+1]||!mask[offset-w]||!mask[offset+w]
    img.data.set(border?[22,238,255,255]:[gray*.54,gray*.65+78,gray*.65+88,255],4*i);continue
   }
   img.data[4*i]=hit?255:gray;img.data[4*i+1]=hit?gray*.35+85:gray
   img.data[4*i+2]=hit?gray*.25:gray;img.data[4*i+3]=255
  }
  ctx.putImageData(img,0,0)
  $('#dc-origin').textContent=active?.filter?'Metal search · unverified':active?.ai?'AI suggestion · unverified':active?'Supplied SEG':'Original'
  c.setAttribute('aria-label',active?.ai?'Scan with unverified research overlay':active?'Source image with supplied segmentation':'Source image')
  $('#dc-z').textContent=`${v.slice+1} / ${depth}`
  $('#dc-probe').textContent=active?`${active.name} · ${active.planes.some(x=>x.z===v.slice)?'marked on this slice':'absent from this slice'}`:'Tap the image for pixel coordinates.'
 }
 c.onclick=e=>{
  const r=c.getBoundingClientRect(),x=Math.floor((e.clientX-r.left)*w/r.width),y=Math.floor((e.clientY-r.top)*h/r.height)
  $('#dc-probe').textContent=`Column ${x+1} · row ${y+1} · ${mask[size*v.slice+y*w+x]?active.name:'outside selected mask'}`
 }
 function update(){
  for(const input of d.querySelectorAll('input[type=range]'))input.previousElementSibling.textContent=Number(input.value).toFixed(input.step==='1'?0:1)
  plane();renderer?.draw()
 }
 for(const input of d.querySelectorAll('input[type=range]')){
  input.oninput=()=>{
   const k=input.name,x=+input.value
   v[k]=k==='slice'?x-1:k==='clip'?x/100:x
   input.previousElementSibling.textContent=input.value
   if(k!=='clip'&&k!=='opacity')plane()
   if(k!=='slice')renderer?.draw(true)
  }
  input.onchange=()=>renderer?.draw()
 }
 const browse=document.createElement('div')
 browse.className='dc-tools'
 $('.dc-regions').after(browse)
 function browsePlanes(label){
  browse.replaceChildren()
  if(!label||label.planes.length<2)return
  const zs=label.planes.map(f=>f.z).sort((a,b)=>a-b)
  for(const dir of [-1,1]){
   const b=document.createElement('button')
   b.textContent=dir<0?'Previous mark':'Next mark'
   b.onclick=()=>{
    v.slice=dir<0?(zs.findLast(z=>z<v.slice)??zs.at(-1)):(zs.find(z=>z>v.slice)??zs[0])
    $('[name=slice]').value=v.slice+1
    update()
   }
   browse.append(b)
  }
 }
 let manuallySelected=false
 function region(label){
  const button=document.createElement('button')
  button.textContent=label?.ai?label.name+' · '+label.planes.length:label?`${label.name} · ${label.method||'SEG'} · ${label.planes.length} slices`:'Hide overlay'
  button.onclick=e=>{
   if(e.isTrusted)manuallySelected=true
   active=label;browsePlanes(label);mask.fill(0)
   for(const f of label?.planes||[])for(let j=0;j<size;j++)if(f.bits[j>>3]&(1<<(j&7)))mask[f.z*size+j]=255
   for(const b of d.querySelectorAll('.dc-regions button'))b.setAttribute('aria-pressed',String(b===button))
   if(label){
    v.slice=label.planes.reduce((a,b)=>a.count>b.count?a:b).z
    if($('[name=slice]'))$('[name=slice]').value=v.slice+1
    if($('[name=clip]')){$('[name=clip]').value=0;v.clip=0}
   }
   renderer?.mask(mask,label?.ai);update()
  }
  $('.dc-regions').append(button)
  return button
 }
 for(const label of labels)region(label)
 const hide=region(null)
 hide.hidden=!labels.length
 if(renderer){
  for(const b of d.querySelectorAll('[data-zoom]'))b.onclick=()=>renderer.zoom(+b.dataset.zoom)
  $('#dc-reset').onclick=()=>renderer.reset()
 }
 if(labels.length)$('.dc-regions button').click();else update()
 const stop=research(d,v,label=>{
  hide.hidden=false
  const b=region(label);b.className='dc-suggestion'
  hide.before(b);if(!manuallySelected&&(!active||(active.filter&&!label.filter)))b.click()
 })
 return ()=>{stop();renderer?.dispose()}
}

export function open(d,{sample=false}={}){
 d.innerHTML=`<header><div><small>DOCTINE   /   IMAGING</small><h2>My scans</h2></div><button aria-label="Close scans">Close ×</button></header>
 <div class="dc-tools"><label class="dc-pick dc-source">Open DICOM<input type="file" multiple></label><button id="dc-example">Try synthetic CT</button><label><input type="checkbox" id="dc-auto"> Auto-analyse eligible scans · experimental</label></div>
 <div class="dc-consent"><details><summary>Research only · De-identified files only · Limits and privacy</summary><p>Local session. Replacing a study or closing clears unsaved notes. Downloads remain on your device. Confirm all identifiers are removed, including burned-in text. AI may miss disease or mark healthy tissue. No clinical decisions.</p><p>Supported protocols include frontal chest X-rays, paediatric wrist X-rays, other limb X-rays with optional local weights, square post-contrast T1 brain MRI and 512 × 512 axial noncontrast head CT. CT metal search needs explicit HU units and consecutive slices. Research checks found poor localisation. The stricter head CT check missed 8 of 17 positives and flagged 6 of 22 negatives. MRI testing was limited to tumour-positive images from the training collection. The automatic wrist check missed 117 of 227 fracture-labelled images. Metal marks cannot identify a device. The older optional detector produced boxes on only 4 of 24 fracture examples. The chest research check missed 12 of 24 affected images. It marked none of 24 normal controls from a different source. These results cannot predict performance in patients. A single projection stays in 2D. <a href="dicom/ai/NOTICE.txt" target="_blank" rel="noopener">Model notes ↗</a></p></details></div>
 <div class="dc-body"><section class="cx-welcome"><div><small>${sample?'SAMPLE MODE':'ON THIS DEVICE'}    /    RADIOGRAPHY</small><h2>Chest X-ray study</h2><p>Inspect a radiograph, compare views and prepare an unreviewed study note. Nothing is added to your health record.</p>
 <button id="cx-teach">Explore two views →</button><p>Public teaching images · Mikael Häggström, CC0<br>PA and lateral JPEG · AI off</p></div>
 <button id="cx-pair" aria-label="Open teaching radiographs"><img src="dicom/pa.jpg" alt="Posteroanterior chest"><img src="dicom/lateral.jpg" alt="Lateral chest"></button></section>
 <h3>Opening a study</h3><p>Start with one chest X-ray, then add a comparison inside the viewer. For CT or MRI select all slices of one series together. A matching binary SEG is optional. Uncompressed little-endian single-frame grayscale DICOM only. Up to 256 MB or 48 million pixels.</p></div>`
 const body=d.querySelector('.dc-body')
 let cancel,dispose,run=0
 function clear(){
  run++;cancel?.();dispose?.();dispose=null
  d.classList.remove('cx-open','cx-wide')
  d.scrollTop=0
 }
 d.querySelector('header button').onclick=()=>d.close()
 d.addEventListener('close',()=>{clear();d.replaceChildren()},{once:true})
 function read(files){
  return new Promise((resolve,reject)=>{
   const worker=new Worker('dicom/worker.js')
   const finish=data=>{
    worker.terminate();clearTimeout(timer);cancel=null
    if(data.error)reject(Error(data.error));else resolve(data)
   }
   cancel=()=>finish({error:'Reading stopped.'})
   const timer=setTimeout(cancel,60000)
   worker.onerror=()=>finish({error:'Cannot read this study. Try a smaller supported series.'})
   worker.onmessage=e=>finish(e.data)
   worker.postMessage(files)
  })
 }
 async function load(files){
  clear();const key=run
  body.removeAttribute("role");body.innerHTML='<p role="status">Reading scan geometry…</p>'
  try{
   const data=files?await read(files):await teaching()
   if(key!==run||!d.open)return
   dispose=files&&!data.meta?display(d,data):chest(d,files?[data]:data,read)
  }catch(e){
   if(key===run){clear();body.setAttribute('role','alert');body.textContent=files?e.message:'Teaching images unavailable. Try again.'}
  }
 }
 d.querySelector('#cx-teach').onclick=d.querySelector('#cx-pair').onclick=()=>load(null)
 d.querySelector('input[type=file]').onchange=e=>{
  const files=Array.from(e.target.files);e.target.value=''
  if(files.length)load(files)
 }
 d.querySelector('#dc-example').onclick=async()=>{
  clear();const key=run
  body.textContent='Loading synthetic phantom…'
  try{
   const response=await fetch('dicom/phantom.bin')
   if(!response.ok)throw Error()
   const b=await response.arrayBuffer(),files=[]
   for(let p=0;p<b.byteLength;){
    const size=new DataView(b).getUint32(p,true);p+=4
    files.push(new Blob([b.slice(p,p+size)]));p+=size
   }
   if(run===key&&d.open)load(files)
  }catch{if(run===key)body.textContent='Example unavailable.'}
 }
}
