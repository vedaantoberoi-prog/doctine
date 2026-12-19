
export function research(d,v,show){
 const root=d.querySelector('.dc-research'),auto=d.querySelector('#dc-auto')
 const eligible=['CR','DX'].includes(v.mod)&&v.depth===1&&['AP','PA'].includes(v.view)&&['CHEST','THORAX'].includes(v.part)&&v.max>v.min&&v.w>=256&&v.h>=256&&v.w/v.h>.65&&v.w/v.h<1.6
 const status=document.createElement('p')
 status.setAttribute('role','status')
 root.append(status)
 if(!eligible){
  status.textContent='AI unavailable for this study. Requires a frontal chest X-ray tagged CHEST or THORAX and AP or PA, at least 256 × 256. No AI analysis ran.'
  return ()=>{}
 }
 let job,timer,done=false
 const run=document.createElement('button')
 run.textContent='Suggest regions on this X-ray'
 root.append(run)
 const stop=()=>{clearTimeout(timer);job?.terminate();job=null}
 function fail(){
  stop();run.disabled=false;run.textContent='Retry analysis'
  status.textContent='Analysis unavailable. No AI result. Check browser memory and connection.'
  root.dataset.state='failed'
 }
 function start(){
  if(job||done)return
  root.dataset.state='loading'
  run.textContent='Cancel analysis'
  status.textContent='Loading the local model and runtime (about 50 MB)…'
  try{
   job=new Worker('dicom/ai/localize.js')
   timer=setTimeout(fail,120000)
   job.onerror=fail
   job.onmessage=({data})=>{
    if(data.failed)return fail()
    if(data.progress){status.textContent='Checking this image locally…';return}
    stop();done=true;run.remove()
    root.dataset.state=data.count?'marked':'empty'
    if(data.count){
     status.textContent='AI suggested a region for possible pneumothorax. Its overlay is cyan. The outline may be inaccurate. Review the original image with a radiologist.'
     show({ai:true,name:'AI suggestion',method:'Unverified',planes:[{bits:data.bits,count:data.count,z:0}]})
    }else status.textContent='No region met the model thresholds. This does not rule out pneumothorax or any other condition.'
   }
   const {w,h,min,max,inverse}=v
   job.postMessage({w,h,min,max,inverse,src:v.slices[0]})
  }catch{fail()}
 }
 run.onclick=()=>{
  if(job){stop();run.textContent='Restart analysis';status.textContent='Analysis stopped. No result.';root.dataset.state='stopped'}
  else start()
 }
 auto.onchange=()=>{if(auto.checked)start();else if(job)run.click()}
 if(auto.checked)start()
 else status.textContent='Optional research analysis. No SEG file needed.'
 return ()=>{stop();auto.onchange=null}
}
