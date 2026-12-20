// Verify ordinary signed-in lists on two disposable test accounts only.
import {randomBytes,randomUUID} from 'node:crypto'
if(process.env.DOCTINE_RUN_SYNTHETIC!=='1')throw Error('Explicit synthetic staging run required')
const base='https://cxrcheck4.doctine-staging.pages.dev'
const cfg=await (await fetch(base+'/api/config')).json()
if(cfg.environment!=='staging'||cfg.accounts!=='supabase'||cfg.supabaseUrl!=='https://hmlxqmhqfaxfgbizcjyg.supabase.co')throw Error('Not the designated staging project')
const people=[],run=randomUUID()
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAQH/kq8rVQAAAABJRU5ErkJggg==','base64')
async function request(path,p,body,raw=false,retries=3,method=body?'POST':'GET'){
 try{
 const res=await fetch(cfg.supabaseUrl+path,{method,signal:AbortSignal.timeout(30000),redirect:'error',headers:{apikey:cfg.supabaseAnonKey,...(p?{authorization:'Bearer '+p.token}:{}),'content-type':raw?'image/png':'application/json',prefer:'return=representation,resolution=merge-duplicates'},body:raw?body:JSON.stringify(body)}).catch(e=>{if(e.cause?.code==='UND_ERR_CONNECT_TIMEOUT')throw e;throw Error(path.split('/')[3]?.split('?')[0]+' '+(e.cause?.code||e.name))})
 if(!res.ok)throw Error(path.split('/')[2]+' HTTP '+res.status)
 if(raw||path.includes('/logout'))return
 if(path.includes('/authenticated/'))return Buffer.from(await res.arrayBuffer())
 return res.json()
 }catch(e){
  // Retry only connection establishment failures before a request could be sent.
  if(e.cause?.code!=='UND_ERR_CONNECT_TIMEOUT'||!retries)throw e
  return request(path,p,body,raw,retries-1,method)
 }
}
const ensure=(ok,name)=>{if(!ok)throw Error(name);console.log('PASS',name)}
try{
 for(const tag of ['A','B']){
  const credentials={email:'doctine-e2e+'+run+'-'+tag.toLowerCase()+'@example.com',password:randomBytes(20).toString('hex')+'Az1'}
  const s=await request('/auth/v1/signup',null,credentials)
  if(!s.access_token||!s.user?.id)throw Error('No signup session')
  const p={tag,uid:s.user.id,token:s.access_token,credentials,marker:'Synthetic CXR '+run+' '+tag}
  people.push(p)
  console.log('PASS disposable signup',tag)
  await request('/rest/v1/health_profiles',p,{full_name:p.marker})
  await request('/rest/v1/consents?on_conflict=user_id,kind',p,[{kind:'cloud_storage',granted:true}])
  const [doc]=await request('/rest/v1/documents',p,{client_id:1,title:p.marker,category:'Lab report',source:'upload',page_count:1})
  p.doc=doc.id;p.path=p.uid+'/'+p.doc+'/original-0.png'
  p.file=tag==='A'?png:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
  await request('/storage/v1/object/health-documents/'+p.path,p,p.file,true)
  await request('/rest/v1/document_files',p,{document_id:p.doc,kind:'original',page:0,storage_path:p.path,content_type:'image/png'})
  await request('/rest/v1/lab_results',p,{document_id:p.doc,test:p.marker,origin:'user_entered'})
  const [rx]=await request('/rest/v1/prescriptions',p,{document_id:p.doc,facility:p.marker})
  p.rx=rx.id
  await request('/rest/v1/prescription_items',p,{prescription_id:p.rx,name:p.marker})
  const [med]=await request('/rest/v1/medicines',p,{client_id:1,name:p.marker,dose:'1 tablet',start_date:'2026-11-01'})
  p.med=med.id
  await request('/rest/v1/medication_schedules',p,{medicine_id:p.med,times:['08:00']})
  await request('/rest/v1/dose_events',p,{medicine_id:p.med,scheduled_date:'2026-11-04',scheduled_time:'08:00',status:'Taken'})
 }
 ensure(people[0].uid!==people[1].uid,'distinct accounts')
 for(const p of people){
  const auth=await request('/auth/v1/token?grant_type=password',null,p.credentials)
  ensure(auth.user.id===p.uid,'fresh login '+p.tag)
  const current={token:auth.access_token}
  for(const [table,col,expected] of [['health_profiles','full_name',p.marker],['documents','title',p.marker],['document_files','document_id',p.doc],['lab_results','test',p.marker],['prescriptions','facility',p.marker],['prescription_items','prescription_id',p.rx],['medicines','name',p.marker],['medication_schedules','medicine_id',p.med],['dose_events','medicine_id',p.med],['consents','kind','cloud_storage']]){
   const rows=await request('/rest/v1/'+table+'?select=user_id,'+col+'&limit=10',current)
   ensure(rows.length===1&&rows[0][col]===expected&&rows[0].user_id===p.uid,p.tag+' sees only its own '+table+' rows')
  }
  const file=await request('/storage/v1/object/authenticated/health-documents/'+p.path,current)
  ensure(file.equals(p.file),'own private test PNG '+p.tag)
  const listing=await request('/storage/v1/object/list/health-documents',current,{prefix:p.uid+'/'+p.doc+'/',limit:10})
  ensure(listing.length===1&&listing[0].name==='original-0.png','own folder listing '+p.tag)
  const removed=await request('/storage/v1/object/health-documents',current,{prefixes:[p.path]},false,3,'DELETE')
  ensure(removed.length===1&&removed[0].name===p.path,'removed own disposable PNG '+p.tag)
  const empty=await request('/storage/v1/object/list/health-documents',current,{prefix:p.uid+'/'+p.doc+'/',limit:10})
  ensure(empty.length===0,'own folder empty '+p.tag)
  await request('/auth/v1/logout?scope=local',current,{})
  console.log('PASS logout',p.tag)
 }
} catch(e){console.error('Incomplete',e.message);process.exitCode=1}
finally{
 for(const p of people){
  const r=await fetch(base+'/api/account',{method:'DELETE',headers:{authorization:'Bearer '+p.token},signal:AbortSignal.timeout(120000)}).catch(()=>null)
  if(!r?.ok){process.exitCode=1;console.error('Check synthetic account cleanup in staging',p.tag)}
  console.log('Disposable account cleanup',p.tag,r?.status)
 }
}
