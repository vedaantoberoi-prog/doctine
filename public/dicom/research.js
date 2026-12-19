const tests={
 mr:['Brain MRI · T1 with contrast','Possible tumour region','Slice-by-slice estimates can be inconsistent. This model was checked only on positive research images.'],
 ct:['Head CT · noncontrast','Possible intracranial bleeding','Mean overlap was 0.48 on 24 positive studies. This model can miss bleeding and mark healthy tissue. It cannot establish the cause or identify other injuries.'],
 dense:['CT · density filter','High density ≥ 2500 HU','A display filter for possible hardware. Bone, contrast, artefacts and external objects can also light up. It can miss implants. No AI analysis ran.'],
 fx:['Limb X-ray · research','Possible fracture box','Only 4 of 24 labelled examples produced a box. A box shows a search area. A single X-ray cannot establish depth or an exact fracture outline.'],
 cx:['Chest X-ray · frontal','Possible pneumothorax','A mark can be misplaced. Review the original with a radiologist.']
}
export function research(d,v,show){
 const root=d.querySelector('.dc-research'),auto=d.querySelector('#dc-auto')
 const {w,h,mod,depth,part,min,max,inverse,slices}=v
 const xray=['CR','DX'].includes(mod)&&depth===1&&Math.min(w,h)>=256
 const head=['HEAD','BRAIN','SKULL'].includes(part)
 const kinds=[]
 if(max>min){
  if(xray&&['AP','PA'].includes(v.view)&&['CHEST','THORAX'].includes(part)&&w/h>.65&&w/h<1.6)kinds.push('cx')
  if(xray&&!inverse&&/^(EXTREMITY|HAND|WRIST|ARM|FOREARM|ELBOW|HUMERUS|ANKLE|FOOT|LEG|KNEE|FEMUR|TIBIA|SHOULDER)$/.test(part)&&w/h>.33&&w/h<3)kinds.push('fx')
  if(mod==='MR'&&head&&v.t1&&!inverse&&depth>1&&w>=224&&h>=224&&w/h>.9&&w/h<1.1&&v.voxel[0]/v.voxel[1]>.95&&v.voxel[0]/v.voxel[1]<1.05)kinds.push('mr')
  if(mod==='CT'&&v.hu&&depth>1){
   if(head&&v.axialNC&&w===512&&h===512)kinds.push('ct')
   kinds.push('dense')
  }
 }
 function add(tag,text){const el=document.createElement(tag);el.textContent=text;root.append(el);return el}
 if(!kinds.length){
  add('p','No AI analysis ran. This study lacks a supported protocol or the required metadata. Check model and test limits.')
  return ()=>{}
 }
 const jobs=[]
 for(const kind of kinds){
  const [title,name,warning]=tests[kind]
  add('h4',title)
  add('p',warning)
  let file,job,timer,done=false
  if(kind==='fx'){
   const a=add('a','Get the research model ↗')
   a.href='https://huggingface.co/Jesteban247/yolo11-fracture-onnx/tree/8227dbcdcf80f3cd06f052a8295ee42657989deb'
   a.target='_blank';a.rel='noreferrer'
   add('p','The model has conflicting licence notices. For authorised evaluation only, select the original best.onnx file. No segmentation file is needed.')
   file=add('input','');file.type='file';file.accept='.onnx';file.setAttribute('aria-label','Fracture model')
  }
  const status=add('p','Optional local processing. No SEG file needed.')
  status.setAttribute('role','status')
  const run=add('button',kind==='dense'?'Show high density':kind==='cx'?'Suggest regions on this X-ray':'Suggest regions')
  if(file){run.disabled=true;file.onchange=()=>{run.disabled=!file.files.length;if(auto.checked)start()}}
  function stop(){clearTimeout(timer);job?.terminate();job=null}
  function state(s){status.dataset.state=s;if(kind===kinds[0])root.dataset.state=s}
  function fail(){
   stop();run.textContent='Retry analysis'
   status.textContent='No result. Check the model file, connection and available device memory.'
   state('failed')
  }
  function start(){
   if(job||done||run.disabled)return
   if(file&&file.files[0]?.size!==10604520)return fail()
   state('loading')
   run.textContent='Cancel analysis'
   status.textContent=kind==='dense'?'Filtering voxels…':'Loading local model…'
   try{
    const worker=job=new Worker('dicom/ai/'+(kind==='cx'?'localize':'series')+'.js')
    timer=setTimeout(fail,180000)
    worker.onerror=e=>{e.preventDefault();if(job===worker)fail()}
    worker.onmessage=({data})=>{
     if(job!==worker)return
     if(data.failed)return fail()
     if(data.progress){status.textContent=depth===1?'Checking image…':'Checking slice '+data.progress+' / '+depth;return}
     const planes=kind==='cx'?(data.count?[{bits:data.bits,count:data.count,z:0}]:[]):data.planes
     stop();done=true;run.remove();file?.remove()
     state(planes.length?'marked':'empty')
     if(planes.length){
      status.textContent=name+' · '+planes.length+' of '+depth+' images marked. Select the region to review it in cyan.'
      show({ai:true,filter:kind==='dense',name,planes})
     }else status.textContent='No region met the threshold. This does not rule out injury, disease or an implant.'
    }
    worker.postMessage(kind==='cx'?{w,h,min,max,inverse,src:slices[0]}:{w,h,kind,slices,file:file?.files[0]})
   }catch{fail()}
  }
  run.onclick=()=>{if(job){stop();run.textContent='Restart analysis';status.textContent='Analysis stopped. No result.';state('stopped')}else start()}
  jobs.push({stop,toggle(){if(auto.checked)start();else if(job)run.click()}})
 }
 auto.onchange=()=>jobs.forEach(j=>j.toggle())
 auto.onchange()
 return ()=>{jobs.forEach(j=>j.stop());auto.onchange=null}
}
