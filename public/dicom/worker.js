
'use strict'
// dicom-parser 1.8.21 (MIT). Keep all datasets and identifiers inside this worker.
importScripts('./dicomParser.min.js')
const check=(ok,msg)=>{if(!ok)throw {hint:msg}}
const text=(d,k)=>d?.string('x'+k)?.trim()||''
const int=(d,k)=>d?.uint16('x'+k)
const seq=(d,k)=>d?.elements['x'+k]?.items?.map(i=>i.dataSet)||[]
const one=(d,k)=>seq(d,k)[0]
const nums=(d,k)=>text(d,k).split('\\').map(x=>x.trim()?Number(x):NaN)
const near=(a,b,t=.0001)=>a.length===b.length&&a.every((x,i)=>Math.abs(x-b[i])<t)
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
function pixels(d,n){
 const p=d.elements.x7fe00010
 check(p&&p.length===n+n%2&&p.dataOffset+p.length<=d.byteArray.length,'Incomplete pixel data or unexpected frame size.')
 return new DataView(d.byteArray.buffer,d.byteArray.byteOffset+p.dataOffset,n)
}
function segment(d,a,volume){
 const {w,h}=volume,N=w*h,frames=seq(d,'52009230'),shared=one(d,'52009229')
 const bad='Segmentation does not match this study, frame of reference, source slice or pixel grid. No overlay applied.'
 check(text(d,'00620001')==='BINARY'&&int(d,'00280100')===1&&frames.length>0&&frames.length===+text(d,'00280008')&&frames.length*N<=360e6,'Use an uncompressed binary DICOM SEG with per-frame references.')
 check(w===int(d,'00280011')&&h===int(d,'00280010')&&text(d,'0020000d')===a[0].study&&text(d,'00200052')===a[0].frame&&text(d,'00100020')===a[0].patient,bad)
 const data=pixels(d,Math.ceil(frames.length*N/8)),labels=new Map(),seen=new Set()
 for(const s of seq(d,'00620002')){
  const id=int(s,'00620004')
  check(id&&!labels.has(id)&&labels.size<32,'Invalid or excessive segment count.')
  labels.set(id,{name:text(s,'00620005').slice(0,90)||'Region '+id,method:text(s,'00620008').slice(0,25),planes:[]})
 }
 for(const [i,f] of frames.entries()){
  const id=int(one(f,'0062000a'),'0062000b'),label=labels.get(id)
  const refs=seq(f,'00089124').flatMap(r=>seq(r,'00082112'))
  const z=a.findIndex(x=>x.uid===text(refs[0],'00081155'))
  check(refs.length===1&&z>=0&&label&&!seen.has(id+':'+z)&&text(refs[0],'0028135a')!=='NO',bad)
  seen.add(id+':'+z)
  const attr=(k,t)=>nums(one(f,k)||one(shared,k),t)
  if(a[z].pos.length===3&&a[z].orient.length===6){
   check(near(a[z].pos,attr('00209113','00200032'),.01)&&near(a[z].orient,attr('00209116','00200037'))&&near(a[z].spacing,attr('00289110','00280030')),bad)
  }else check(a.length===1&&text(refs[0],'0028135a')==='YES',bad)
  const bits=new Uint8Array(Math.ceil(N/8))
  let count=0
  for(let j=0;j<N;j++){
   const bit=i*N+j
   if(data.getUint8(bit>>3)&(1<<(bit&7))){bits[j>>3]|=1<<(j&7);count++}
  }
  if(count)label.planes.push({z,bits,count})
 }
 return [...labels.values()].filter(x=>x.planes.length)
}
async function read(files){
 check(files.length&&files.length<=1025&&files.reduce((s,f)=>s+f.size,0)<=256*1024**2,'Choose one series up to 256 MB and 1,024 images.')
 const a=[]
 let mask,total=0
 for(const file of files){
  const bytes=new Uint8Array(await file.arrayBuffer())
  check(bytes.length>132&&String.fromCharCode(...bytes.slice(128,132))==='DICM','Choose DICOM Part 10 files only. Exclude DICOMDIR, ZIPs and unrelated files.')
  const syntax=dicomParser.readPart10Header(bytes).string('x00020010')
  check(['1.2.840.10008.1.2','1.2.840.10008.1.2.1'].includes(syntax),'Use uncompressed little-endian DICOM. Compressed files are unsupported.')
  const d=dicomParser.parseDicom(bytes),mod=text(d,'00080060')
  if(mod==='SEG'){check(!mask,'Select only one SEG object.');mask=d;continue}
  check(['CT','MR','DX','CR','MG','PX','XA','RF'].includes(mod)&&Number(text(d,'00280008')||1)===1,'Use single-frame CT, MR or X-ray images. Enhanced multi-frame files are unsupported.')
  const w=int(d,'00280011'),h=int(d,'00280010'),N=w*h,b=int(d,'00280100'),stored=int(d,'00280101'),signed=int(d,'00280103'),photo=text(d,'00280004')
  total+=N
  check(w&&h&&w<=8192&&h<=8192&&total<=48e6,'This series exceeds the 48 million pixel device limit. Choose a smaller series.')
  check([8,16].includes(b)&&stored>0&&stored<=b&&int(d,'00280102')===stored-1&&[0,1].includes(signed)&&int(d,'00280002')===1&&/^MONOCHROME[12]$/.test(photo)&&!d.elements.x00283000,'Unsupported pixel encoding. Choose 8 or 16-bit grayscale images with linear scaling.')
  const raw=pixels(d,N*b/8),s=Number(text(d,'00281053')||1),c=Number(text(d,'00281052')||0)
  check(s>0&&Number.isFinite(s*65536+Math.abs(c))&&s*65536+Math.abs(c)<1e12,'Invalid intensity scaling.')
  const values=new Float32Array(N)
  let min=Infinity,max=-Infinity
  for(let j=0;j<N;j++){
   const n=b===8?raw.getUint8(j):raw.getUint16(j*2,true)
   const v=((n<<(32-stored))>>(32-stored))*s+c
   const y=signed?v:(n&((1<<stored)-1))*s+c
   values[j]=y;min=Math.min(min,y);max=Math.max(max,y)
  }
  const desc=text(d,'0008103e').toUpperCase(),contrast=text(d,'00180010').toUpperCase()
  const hu=!!text(d,'00281053')&&!!text(d,'00281052')&&text(d,'00281054').toUpperCase()==='HU'
  const t1=!!contrast&&!/NONE|NO CONTRAST/.test(contrast)&&/T1/.test(desc)&&/POST|GAD|T1C|\+C/.test(desc)&&!/PRE\b|NON.?CON|FLAIR|LOCALIZER/.test(desc)
  const nc=!contrast&&/WITHOUT CONTRAST|NON.?CONTRAST|\bNCCT\b/.test(desc)&&!/LOCALIZER|ANGIO|WITH CONTRAST/.test(desc)&&text(d,'00080008').includes('ORIGINAL')
  const cx=['DX','CR'].includes(mod)&&['CHEST','THORAX'].includes(text(d,'00180015').toUpperCase())
  const meta=cx?{
   study:text(d,'0020000d'),series:text(d,'0020000e'),instance:text(d,'00080018'),date:text(d,'00080020'),
   number:text(d,'00200011'),stored,b,syntax,photo,spacing:nums(d,'00280030'),
   voi:text(d,'00281056')||'LINEAR',lut:!!d.elements.x00283010,padding:!!d.elements.x00280120,
   burned:text(d,'00280301'),presentation:text(d,'20500020'),
   match:[text(d,'00100020'),text(d,'00100021'),text(d,'00100010'),text(d,'00100030')]
  }:null
  a.push({source:file,meta,hu,t1,nc,part:text(d,'00180015').toUpperCase(),view:text(d,'00185101').toUpperCase(),values,min,max,w,h,mod,photo,patient:text(d,'00100020'),uid:text(d,'00080018'),study:text(d,'0020000d'),series:text(d,'0020000e'),frame:text(d,'00200052'),orient:nums(d,'00200037'),pos:nums(d,'00200032'),spacing:nums(d,'00280030'),center:nums(d,'00281050')[0],width:nums(d,'00281051')[0]})
 }
 check(a.length,'Choose source images with the SEG file.')
 const first=a[0],{w,h,mod,orient:o,spacing,photo,center,width}=first
 const vol=a.length>1
 check(first.series&&first.study&&a.every(x=>x.uid&&['series','study','patient','w','h','mod','photo','frame'].every(k=>x[k]===first[k]))&&new Set(a.map(x=>x.uid)).size===a.length,'Select one study and series without duplicate slices.')
 let step=1
 if(vol){
  check(['CT','MR'].includes(mod)&&first.frame&&o.length===6&&spacing.length===2&&spacing.every(x=>x>0&&x<100)&&a.every(x=>near(x.orient,o)&&near(x.spacing,spacing)&&x.pos.length===3&&x.pos.every(Number.isFinite)),'3D needs one CT or MR series with consistent patient coordinates and spacing.')
  const [i,j,k,l,m,n]=o,normal=[j*n-k*m,k*l-i*n,i*m-j*l]
  check(Math.abs(dot(normal,normal)-1)<.001&&Math.abs(i*i+j*j+k*k-1)<.001&&Math.abs(l*l+m*m+n*n-1)<.001&&Math.abs(i*l+j*m+k*n)<.001,'Invalid slice orientation.')
  a.sort((x,y)=>dot(x.pos,normal)-dot(y.pos,normal))
  step=(dot(a.at(-1).pos,normal)-dot(a[0].pos,normal))/(a.length-1)
  check(step>.01&&step<200&&a.every((x,z)=>near(x.pos,a[0].pos.map((p,i)=>p+z*step*normal[i]),Math.min(.05,step*.05))),'Irregular spacing, duplicate planes, gaps or tilted slices. No 3D reconstruction attempted.')
 }
 const min=Math.min(...a.map(x=>x.min)),max=Math.max(...a.map(x=>x.max))
 const result={hu:a.every(x=>x.hu),t1:a.every(x=>x.t1&&x.part===first.part),axialNC:a.every(x=>x.nc&&x.part===first.part)&&o[0]>.99&&o[4]>.99,part:first.part,view:first.view,w,h,mod,depth:a.length,voxel:[spacing[1]||1,spacing[0]||1,step],inverse:photo==='MONOCHROME1',center,width,min,max,slices:a.map(x=>x.values)}
 if(!vol&&first.meta){
  const meta=first.meta
  const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
  const identity=meta.match
  meta.subject=identity[0]?await digest(new TextEncoder().encode(JSON.stringify(identity))):null
  meta.issuer=!!identity[1]
  delete meta.match
  meta.digest=await digest(await first.source.arrayBuffer())
  result.meta=meta
 }
 result.labels=mask?segment(mask,a,result):[]
 result.supplied=!!mask
 return result
}
onmessage=async e=>{
 try{
  const result=await read(e.data)
  postMessage(result,result.slices.map(x=>x.buffer))
 }catch(e){postMessage({error:e?.hint||'Cannot read this DICOM study. Check file format and completeness.'})}
}
