// Deliberately separate from the account's document-reading and chat pipelines.
const version='CXR research v5 · dual orientation · U-Net / EfficientNet-B4'
const hash='ddbc6e5afc3216b41c872d994d04eb08540de42cb51e261d4fbe2fa97bb6c996'
export const states={
 idle:'No analysis requested.',loading:'Analysis in progress. No result yet.',
 failed:'Analysis failed. No result available.',stopped:'Analysis cancelled. No result available.',
 unsupported:'No analysis ran. This image is outside the supported protocol.',
 marked:'AI marked a possible pneumothorax region in the thorax. Its position and extent are uncertain. Potentially urgent. Request prompt clinical review. No clinician was notified.',
 empty:'No region met the research thresholds. Pneumothorax and other disease cannot be excluded.'
}
export function log(v,event){
 v.events.push({at:new Date().toISOString(),event})
 if(v.events.length>100)v.events.shift()
}
export function studyDate(v){
 const s=v.meta.date
 if(!/^\d{8}$/.test(s))return 'Date unavailable'
 const date=s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6)
 const t=new Date(date+'T00:00:00Z')
 return Number.isFinite(+t)&&t.toISOString().startsWith(date)?date:'Date unavailable'
}
export function limitations(v){
 const m=v.meta,flags=['Image quality has not been assessed by a clinician.']
 if(v.teaching)flags.push('Published JPEG example. No patient or clinical study link.')
 if(!['PA','AP'].includes(v.view))flags.push('Only AP and PA chest views support research analysis.')
 if(!v.teaching&&(m.lut||!['LINEAR','LINEAR_EXACT'].includes(m.voi)||m.presentation==='INVERSE'))flags.push('Unsupported presentation or VOI LUT. Linear preview only.')
 if(m.padding)flags.push('Padding pixels may affect windowing and model input.')
 if(m.burned==='YES')flags.push('The file indicates burned-in annotations. Check for identifiers.')
 if(!v.teaching&&(!m.spacing?.length||!m.spacing.every(n=>Number.isFinite(n)&&n>0)))flags.push('No reliable calibrated pixel spacing.')
 if(v.w<512||v.h<512)flags.push('Low source resolution. Enlarging adds no detail.')
 return flags.join(' ')
}
export function report(panel,v,other){
 panel.replaceChildren()
 const add=(tag,txt,host=panel)=>{const e=document.createElement(tag);e.textContent=txt;host.append(e);return e}
 add('small','DOCTINE   /   CHEST RADIOGRAPHY')
 add('h2',v.teaching?'Teaching worksheet':'Preliminary study note')
 add('p','Unreviewed · Research only · No clinician notified').className='cx-warn'
 const rows=document.createElement('div');panel.append(rows)
 const label=add('label','Clinical indication · user-provided')
 const input=add('textarea','',label)
 input.maxLength=600;input.rows=3;input.placeholder='Optional. Omit names and identifiers.';input.value=v.note
 const actions=add('div','');actions.className='cx-actions'
 const alert=add('p','Downloads can contain sensitive information. Store them securely. No account record is created.')
 const timeline=add('details','');add('summary','Session activity',timeline)
 const list=add('ol','',timeline)
 const refresh=()=>{
  const when=new Date().toISOString()
  const model=['marked','empty'].includes(v.state)
  const fields=[
   ['Study',v.mod+' · '+v.name+' · '+studyDate(v)+' · '+v.w+' × '+v.h],
   ['Patient link',v.teaching?'Teaching example only':'Local file only. Account identity unverified.'],
   ['Source',v.teaching?'Mikael Häggström · CC0 · Wikimedia Commons':'SHA-256 · '+v.meta.digest],
   ['Supplied annotation',v.supplied?'Source SEG included. Its content and origin have not been verified.':'None supplied'],
   ['Indication · user',v.note.trim()||'Not supplied'],
   ['Image quality',limitations(v)],
   ['Findings · AI',states[v.state]+(v.additional?' Only the combined analysis triggered this mark. The original pass alone did not qualify.':'')],
   ['Impression','No clinician interpretation. No diagnosis established.'],
   ['Comparison',other?'Displayed alongside '+other.name+' · '+studyDate(other)+'. No interval interpretation.':'No comparison selected.'],
   ['Review','Awaiting professional review. Reviewer and review time unavailable. No referral sent.'],
   ['Analysis',model?version+' · '+v.resultAt+' · Model SHA-256 '+hash:'No completed inference'],
   ['Limitations','Single-view pneumothorax research only. False marks and missed disease are possible. In a research test, 10 of 64 affected images had poor mask overlap (Dice below 0.5). No mark can exclude disease. The model does not assess other conditions.'],
   ['Generated',when]
  ]
  rows.replaceChildren()
  for(const [k,t] of fields){add('h4',k,rows);add('p',t,rows)}
  list.replaceChildren()
  for(const a of v.events)add('li',a.at+' · '+a.event,list)
  return {when,fields,text:['DOCTINE · '+(v.teaching?'TEACHING EXAMPLE':'PRELIMINARY')+' · UNREVIEWED · RESEARCH ONLY',...fields.map(([k,t])=>k+'\n'+t)].join('\n\n')}
 }
 function download(data,type,ext){
  const url=URL.createObjectURL(new Blob([data],{type}))
  const a=document.createElement('a')
  a.href=url;a.download='Doctine-'+(v.teaching?'example':v.meta.digest.slice(0,10))+'-unreviewed.'+ext
  a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
 }
 function action(name,fn){
  const b=add('button',name,actions)
  b.disabled=v.state==='loading'
  b.onclick=()=>{log(v,name+' requested');fn(refresh())}
 }
 action('Download note',r=>download(r.text,'text/plain;charset=utf-8','txt'))
 action('Print / PDF',()=>{document.body.classList.add('cx-print');try{window.print()}finally{document.body.classList.remove('cx-print')}})
 if(!v.teaching){
  action('FHIR draft',r=>{
   const resource={resourceType:'DiagnosticReport',status:'preliminary',code:{text:'Chest radiograph · unreviewed research note'},
    issued:r.when,identifier:[{system:'https://doctine.com/ids/local-note',value:crypto.randomUUID()}],
    imagingStudy:[{identifier:{system:'urn:dicom:uid',value:'urn:oid:'+v.meta.study}}],
    presentedForm:[{contentType:'text/plain; charset=utf-8',title:'Research only · no patient link',data:btoa(Array.from(new TextEncoder().encode(r.text),n=>String.fromCharCode(n)).join(''))}]}
   download(JSON.stringify(resource,null,2),'application/fhir+json','json')
  })
  actions.lastElementChild.disabled ||= !/^\d+(\.\d+)+$/.test(v.meta.study)
  alert.append(' The FHIR R4 draft includes the study UID. Patient matching and validation are required before import.')
 }
 input.oninput=()=>{v.note=input.value;refresh()}
 input.onchange=()=>{log(v,'User indication edited');refresh()}
 refresh()
}
