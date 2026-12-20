import {draw,viewport} from './viewport.js'
import {report,log,studyDate,limitations,states} from './report.js'
import {research} from './research.js'

export async function teaching(){
 return Promise.all(['pa','lateral'].map(async (file,i)=>{
  const img=new Image()
  img.src=new URL(file+'.jpg',import.meta.url).href
  await img.decode()
  const w=img.naturalWidth,h=img.naturalHeight,c=document.createElement('canvas')
  c.width=w;c.height=h
  const ctx=c.getContext('2d')
  ctx.drawImage(img,0,0)
  const px=ctx.getImageData(0,0,w,h).data,a=new Uint8Array(w*h)
  for(let j=0;j<a.length;j++)a[j]=px[j*4]
  return {w,h,depth:1,labels:[],part:'CHEST',view:i?'Lateral':'PA',mod:'JPEG',meta:{},slices:[a],teaching:true,min:0,max:255,inverse:false}
 }))
}
const paths={minus:'M4 12H20',plus:'M4 12H20M12 4V20',turn:'M4 9a8 8 0 1 1 1 9M4 3v6h6',fit:'M9 4H4v5M15 4h5v5M4 15v5h5M15 20h5v-5',invert:'M12 3a9 9 0 1 0 .01 0M12 3v18M9 6v12M6 9v6',full:'M4 10V4h6m4 16h6v-6M4 4l6 6m4 4 6 6',pixel:'M4 4h16v16H4zM9 14v-4l-1 1m8 3v-4l-1 1M12 11v.1m0 2v.1'}
const tools=[['minus','Zoom out'],['plus','Zoom in'],['fit','Fit image'],['pixel','Actual pixels'],['turn','Rotate clockwise'],['invert','Invert'],['full','Full screen']]
const icon=k=>'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'
function init(v,i){
 v.name=(v.teaching?'Example ':'Image ')+i+' · '+(v.view||'View unknown')
 v.events=[];v.note='';v.flip=false;v.state='idle'
 v.original={center:Number.isFinite(v.center)?v.center:(v.min+v.max+1)/2,width:v.width>=1?v.width:Math.max(1,v.max-v.min+1)}
 if(v.teaching)v.original={center:127.5,width:255}
 Object.assign(v,v.original)
 log(v,'Opened '+v.name)
 return v
}
export function chest(d,initial,read){
 const root=d.querySelector('.dc-body'),$=s=>root.querySelector(s)
 d.classList.add('cx-open')
 const images=initial.map((v,i)=>init(v,i+1))
 let index=0,other=null,stop,ports=[],disposed=false,tab='review',pending=false
 const auto=d.querySelector('#dc-auto')
 function closeView(){
  stop?.();stop=null;ports.forEach(x=>x.dispose());ports=[]
  if(images[index]?.state==='loading')images[index].state='stopped'
 }
 function render(){
  const v=images[index]
  root.innerHTML=`<div class="cx-head"><div><small id="cx-id"></small><h2>Chest radiograph</h2></div>
   <nav class="cx-strip" aria-label="Session images"></nav></div>
   <div class="cx-jump"><button>Review ↓</button><button>Report ↓</button></div>
   <div class="cx-layout"><section class="cx-viewer" aria-label="Radiograph viewer">
   <div class="cx-toolbar" role="group" aria-label="Primary image tools">${tools.map(([k,title])=>`<button data-cmd="${k}" title="${title}" aria-label="${title}">${icon(k)}</button>`).join('')}<span id="dc-origin">Original</span></div>
   <div class="cx-frames"><div class="cx-frame" tabindex="0" aria-label="Primary image. Use plus or minus to zoom and arrows to pan."><canvas id="dc-plane"></canvas><output></output></div></div>
   <div id="dc-probe" role="status"></div><div class="cx-controls"><label>Level <output></output><input type="range" name="center"></label><label>Window <output></output><input type="range" name="width"></label><button id="cx-reset">Reset</button></div>
   <div class="cx-compare"><label>Compare <select aria-label="Comparison image"><option value="">Single image</option></select></label>
   ${v.teaching?'':'<label class="dc-pick">+ Add view or prior<input type="file" aria-label="Add comparison DICOM"></label>'}</div>
   <p class="cx-message" role="status"></p></section>
   <aside class="cx-side"><nav aria-label="Study panels">${[['review','Review'],['details','Details'],['report','Report']].map(([k,t])=>`<button data-panel="${k}">${t}</button>`).join('')}</nav>
   <section id="cx-review"><small>RESEARCH ONLY</small><h3>AI observations</h3>
   <div class="dc-research"></div><div class="dc-regions"></div>
   <p class="cx-urgent" role="status"></p><h4>What this means</h4>
   <p>This model looks for possible air between the lung and chest wall on a single frontal image. It can miss disease, mark healthy tissue or highlight the wrong area. A blank image does not rule out disease. It cannot diagnose you.</p>
   <details><summary>Model and limitations</summary><p>U-Net / EfficientNet-B4 · 512 × 512 input. In a research test, 54 of 64 pneumothorax images had a mark with a Dice overlap of at least 0.5 against a reference outline. The remaining 10 had poorer overlap. Controls came from a different hospital. See research notes for the full comparison. This does not establish clinical accuracy. Location and extent may be inaccurate. No calibrated confidence or multi-view interpretation.</p><a href="dicom/ai/NOTICE.txt" target="_blank" rel="noopener">Research notes ↗</a></details></section>
   <section id="cx-details" hidden><h3>Image details</h3><dl></dl><p></p><details><summary>Session activity</summary><ol></ol></details></section>
   <section id="cx-report" hidden></section></aside></div>`
  const label=x=>x.name+' · '+(x.teaching?'Teaching JPEG':studyDate(x))
  $('#cx-id').textContent=(v.teaching?'TEACHING EXAMPLE · NO PATIENT LINK':'LOCAL STUDY · UNLINKED')+'   /   '+v.mod+'   /   '+v.w+' × '+v.h
  const nav=$('.cx-strip'),sel=$('select'),msg=$('.cx-message')
  for(const [i,item] of images.entries()){
   const button=document.createElement('button')
   button.textContent=label(item);button.setAttribute('aria-pressed',i===index)
   button.onclick=()=>{if(index===i||pending)return;closeView();other=null;index=i;tab='review';render()}
   nav.append(button)
   if(i!==index)sel.add(new Option(label(item),String(i)))
  }
  function message(){
   msg.textContent=v.teaching?'Public teaching images · Mikael Häggström, CC0. JPEG sources, no DICOM metadata.':other?'Visual comparison only. Primary controls affect the first image. No automatic alignment.':'Use de-identified files only. Check the source and identity before comparing.'
  }
  message()
  const add=$('.cx-compare input')
  if(add)add.onchange=async()=>{
   const file=add.files[0];add.value=''
   if(!file||pending)return
   if(images.length>=4){msg.textContent='Four images open. Start a new session to replace them.';return}
   pending=true;add.disabled=true;msg.textContent='Checking comparison metadata…'
   try{
    const candidate=await read([file])
    if(disposed)return
    if(!candidate.meta||candidate.supplied)throw Error('Choose a single chest DICOM without a SEG.')
    if(!v.meta.subject||candidate.meta.subject!==v.meta.subject)throw Error('Patient tags differ or are missing. Comparison blocked.')
    if(images.some(x=>x.meta.instance===candidate.meta.instance))throw Error('This instance is already open.')
    if(images.reduce((n,x)=>n+x.w*x.h,0)+candidate.w*candidate.h>48000000)throw Error('Comparison exceeds the session pixel limit.')
    if(!confirm('Confirm both images belong to the same patient using your source records. Matching DICOM tags alone cannot verify identity.'+(!v.meta.issuer?' No patient ID issuer is available.':'')))return message()
    closeView()
    other=init(candidate,images.length+1);images.push(other);log(v,'Comparison added · '+other.name)
    render()
   }catch(e){if(!disposed)msg.textContent=e.message}
   finally{pending=false;add.disabled=false}
  }
  if(!v.teaching&&(v.meta.lut||v.meta.presentation==='INVERSE'||!['LINEAR','LINEAR_EXACT'].includes(v.meta.voi))){
   const warning=document.createElement('p')
   warning.className='cx-warn';warning.textContent='Unsupported presentation. Linear preview only. AI disabled.'
   $('.cx-toolbar').before(warning)
  }
  const primary=$('.cx-frame'),c=$('#dc-plane')
  c.setAttribute('aria-label',v.name)
  const port=viewport(primary,v,(x,y)=>{
   const n=y*v.w+x,bits=active?.planes[0]?.bits
   $('#dc-probe').textContent='Column '+(x+1)+' · Row '+(y+1)+(bits?((bits[n>>3]&(1<<(n&7)))?' · Inside selected mask':' · Outside selected mask'):'')
  });ports.push(port)
  function comparison(){
   if(ports.length>1)ports.pop().dispose()
   $('.cx-secondary')?.remove()
   $('.cx-frames').classList.toggle('paired',!!other)
   if(other){
    const el=document.createElement('div')
    el.className='cx-frame cx-secondary';el.tabIndex=0
    el.innerHTML='<canvas></canvas><output></output><strong></strong>'
    el.querySelector('strong').textContent=label(other)
    const canvas=el.querySelector('canvas');canvas.setAttribute('aria-label','Comparison '+other.name)
    $('.cx-frames').append(el)
    const copy={...other,...other.original,flip:false}
    draw(canvas,copy)
    ports.push(viewport(el,copy))
    sel.value=String(images.indexOf(other))
   }
   message()
  }
  sel.onchange=()=>{other=sel.value===''?null:images[Number(sel.value)];log(v,other?'Compared with '+other.name:'Comparison closed');comparison();panel(tab)}
  comparison()
  let active=null
  function repaint(){
   draw(c,v,active)
   $('#dc-probe').textContent='Tap image for source coordinates'
   $('#dc-origin').textContent=active?.ai?'AI · unverified':active?'Supplied SEG':v.flip?'Inverted':'Source'
   for(const k of ['center','width']){
    const r=$('[name='+k+']');r.value=v[k];r.previousElementSibling.textContent=String(Math.round(v[k]*10)/10)
   }
  }
  const span=Math.max(1,v.max-v.min)
  for(const k of ['center','width']){
   const r=$('[name='+k+']')
   r.min=k==='width'?1:Math.min(v.min-span/2,v.center)
   r.max=k==='width'?Math.max(2*span,v.width):Math.max(v.max+span/2,v.center)
   r.step=.1;r.oninput=()=>{v[k]=+r.value;repaint()}
  }
  const inv=$('[data-cmd=invert]')
  inv.setAttribute('aria-pressed',v.flip)
  for(const el of root.querySelectorAll('[data-cmd]'))el.onclick=()=>{
   const cmd=el.dataset.cmd
   if(cmd==='invert'){v.flip=!v.flip;inv.setAttribute('aria-pressed',v.flip);port.command('refresh');repaint()}
   else if(cmd==='full'){d.classList.toggle('cx-wide');el.setAttribute('aria-pressed',d.classList.contains('cx-wide'));el.setAttribute('aria-label',d.classList.contains('cx-wide')?'Exit full screen':'Full screen')}
   else port.command(cmd)
  }
  $('#cx-reset').onclick=()=>{Object.assign(v,v.original);v.flip=false;inv.setAttribute('aria-pressed',false);port.command('fit');repaint()}
  function panel(name){
   tab=name
   for(const b of root.querySelectorAll('[data-panel]')){
    const on=b.dataset.panel===name
    b.setAttribute('aria-pressed',on);$('#cx-'+b.dataset.panel).hidden=!on
   }
   if(name==='report')report($('#cx-report'),v,other)
   if(name==='details'){
    const dl=$('#cx-details dl'),m=v.meta;dl.replaceChildren()
    for(const [k,t] of [['Source',v.name],['Study date',studyDate(v)],['Matrix',v.w+' × '+v.h],['Series number',m.number],['Stored bits',m.stored],['Photometric',m.photo],['Pixel spacing (mm)',m.spacing?.every(n=>n>0)?m.spacing.join(' × '):null],['Transfer syntax',m.syntax],['VOI function',m.voi],['Study UID',m.study],['Series UID',m.series],['Instance UID',m.instance],['Source SHA-256',m.digest]]){
     const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=t||'Unavailable';dl.append(dt,dd)
    }
    $('#cx-details p').textContent=limitations(v)
    const list=$('#cx-details ol');list.replaceChildren()
    for(const x of v.events){const li=document.createElement('li');li.textContent=x.at+' '+x.event;list.append(li)}
   }
  }
  for(const b of root.querySelectorAll('[data-panel]'))b.onclick=()=>panel(b.dataset.panel)
  for(const [i,b] of root.querySelectorAll('.cx-jump button').entries())b.onclick=()=>{
   panel(i?'report':'review')
   $('.cx-side').scrollIntoView({block:'start'})
   $('.cx-side [aria-pressed=true]').focus({preventScroll:true})
  }
  const region=$('.dc-regions')
  function button(text,item){
   const b=document.createElement('button');b.textContent=text;region.append(b)
   b.onclick=()=>{active=item;for(const el of region.children)el.setAttribute('aria-pressed',el===b);repaint()}
   return b
  }
  const hide=button('Hide overlay',null);hide.hidden=true
  function addMask(item){
   hide.hidden=false
   const b=button(item.ai?'Show AI suggestion':'SEG · '+item.name,item)
   if(!active)b.click()
   if(item.ai)v.ai=item
  }
  for(const item of v.labels)addMask(item)
  function observe(state){
   v.state=state;log(v,'Research · '+state)
   if(['marked','empty'].includes(state))v.resultAt=new Date().toISOString()
   $('.cx-urgent').textContent=state==='marked'?'Potentially urgent. Ask a qualified clinician to review the original promptly. No clinician has been notified. If you have severe symptoms, seek emergency care now.':''
   if(state==='marked')$('.cx-jump button').textContent='Review mark ↓'
   if(tab==='report'){
    const input=$('#cx-report textarea'),focused=input===document.activeElement
    report($('#cx-report'),v,other)
    if(focused){const next=$('#cx-report textarea');next.focus();next.setSelectionRange(input.selectionStart,input.selectionEnd)}
   }
  }
  if(v.ai||v.state==='empty'){
   $('.dc-research').textContent=states[v.state]+(v.additional?' The original pass alone did not qualify.':'');$('.dc-research').dataset.state=v.state
   if(v.ai){$('.cx-jump button').textContent='Review mark ↓';addMask(v.ai);$('.cx-urgent').textContent='Potentially urgent. Request prompt clinical review. No clinician has been notified.'}
  }else{
   v.state='idle';stop=research(d,v,addMask,observe)
   if(!$('.dc-research button'))v.state='unsupported'
  }
  panel(tab);repaint()
 }
 render()
 return ()=>{disposed=true;closeView();auto.onchange=null;images.length=0;other=null}
}
