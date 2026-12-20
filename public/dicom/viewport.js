// Only display transforms. Neither inference nor the source arrays are mutated.
export function draw(canvas,v,label=null){
 const {w,h,center,width}=v
 if(canvas.width!==w)canvas.width=w
 if(canvas.height!==h)canvas.height=h
 const ctx=canvas.getContext('2d')
 const img=ctx.createImageData(w,h),a=img.data,src=v.slices[0]
 const exact=v.meta.voi==='LINEAR_EXACT'||v.teaching
 const midpoint=exact?center:center-.5,span=exact?width:Math.max(0,width-1)
 const bits=label?.planes[0]?.bits
 for(let i=0;i<src.length;i++){
  let g=span?Math.min(255,Math.max(0,255*((src[i]-midpoint)/span+.5))):(src[i]>midpoint?255:0)
  if(v.inverse!==v.flip)g=255-g
  const j=i*4
  a[j]=a[j+1]=a[j+2]=g;a[j+3]=255
  if(bits&&(bits[i>>3]&(1<<(i&7)))){
   if(label.ai){a[j]=g*.55;a[j+1]=g*.6+88;a[j+2]=g*.6+100}
   else {a[j]=255;a[j+1]=g*.36+90;a[j+2]=g*.25}
  }
 }
 ctx.putImageData(img,0,0)
}
export function viewport(el,v,probe){
 const canvas=el.querySelector('canvas'),points=new Map()
 const sp=v.meta.spacing,ratio=sp?.length===2&&sp.every(n=>Number.isFinite(n)&&n>0)?sp[0]/sp[1]:1
 let zoom=1,angle=0,x=0,y=0
 const natural=()=>Math.min(el.clientWidth/(angle%180?v.h*ratio:v.w),el.clientHeight/(angle%180?v.w:v.h*ratio))
 const output=el.querySelector('output')
 function update(){
  const scale=natural()*zoom
  const maxX=Math.max(0,((angle%180?v.h*ratio:v.w)*scale-el.clientWidth)/2)
  const maxY=Math.max(0,((angle%180?v.w:v.h*ratio)*scale-el.clientHeight)/2)
  x=Math.max(-maxX,Math.min(x,maxX));y=Math.max(-maxY,Math.min(y,maxY))
  canvas.style.width=v.w*scale+'px';canvas.style.height=v.h*ratio*scale+'px'
  canvas.style.transform='translate(-50%,-50%) translate('+x+'px,'+y+'px) rotate('+angle+'deg)'
  output.textContent=Math.round(zoom*100)+'% fit · '+angle+'°'+(v.flip?' · Inverted':'')
 }
 function magnify(factor){zoom=Math.max(.5,Math.min(Math.max(12,1/natural()),zoom*factor));update()}
 function command(k){
  if(k==='plus'||k==='minus')return magnify(k==='plus'?1.3:1/1.3)
  if(k==='turn')angle=(angle+90)%360
  if(k==='fit'){zoom=1;angle=x=y=0}
  if(k==='pixel'){zoom=1/natural();x=y=0}
  update()
 }
 el.onwheel=e=>{if(e.ctrlKey)return;e.preventDefault();magnify(e.deltaY<0?1.12:1/1.12)}
 el.onkeydown=e=>{
  const key=e.key
  if(['+','=','-','0'].includes(key)){e.preventDefault();return command(key==='0'?'fit':key==='-'?'minus':'plus')}
  if(!key.startsWith('Arrow'))return
  e.preventDefault()
  x+=key==='ArrowLeft'?30:key==='ArrowRight'?-30:0
  y+=key==='ArrowUp'?30:key==='ArrowDown'?-30:0;update()
 }
 el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);points.set(e.pointerId,e)}
 const distance=()=>{const [a,b]=points.values();return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)}
 el.onpointermove=e=>{
  const old=points.get(e.pointerId)
  if(!old)return
  if(points.size===2){const d=distance();points.set(e.pointerId,e);if(d>1)magnify(distance()/d);return}
  x+=e.clientX-old.clientX;y+=e.clientY-old.clientY;points.set(e.pointerId,e);update()
 }
 el.onpointerup=el.onpointercancel=el.onlostpointercapture=e=>points.delete(e.pointerId)
 el.ondblclick=()=>zoom===1?magnify(2):command('fit')
 if(probe)el.onclick=e=>{
  const r=canvas.getBoundingClientRect()
  const u=(e.clientX-r.left)/r.width,t=(e.clientY-r.top)/r.height
  if(u<0||u>=1||t<0||t>=1)return
  const [a,b]=[[u,t],[t,1-u],[1-u,1-t],[1-t,u]][angle/90]
  probe(Math.min(v.w-1,Math.floor(a*v.w)),Math.min(v.h-1,Math.floor(b*v.h)))
 }
 const observer=new ResizeObserver(update)
 observer.observe(el);update()
 return {command,dispose(){observer.disconnect();points.clear()}}
}
