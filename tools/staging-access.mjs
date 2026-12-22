// Synthetic fixtures only. Run with STAGING_ACCESS=1. No service key or patient data.
import { randomUUID, randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
const site='https://securefiles19.doctine-staging.pages.dev'
const project='https://hmlxqmhqfaxfgbizcjyg.supabase.co'
assert.equal(process.env.STAGING_ACCESS,'1')
const request=(url,opts={})=>fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),...opts})
const cfg=await (await request(site+'/api/config')).json()
assert.equal(cfg.environment,'staging')
assert.equal(cfg.supabaseUrl,project)
assert.ok(cfg.supabaseAnonKey)
const accounts=[]
const check=(label,ok,code='')=>{
 console.log(ok?'PASS':'FAIL',label,code)
 if(!ok)process.exitCode=1
}
async function signup(){
 const tag=randomUUID()
 console.log('Disposable fixture tag',tag)
 const body=JSON.stringify({email:'doctine-browser+'+tag+'@example.com',password:randomBytes(24).toString('hex')+'Aa1'})
 const r=await request(project+'/auth/v1/signup',{method:'POST',headers:{apikey:cfg.supabaseAnonKey,'Content-Type':'application/json'},body})
 const j=await r.json()
 assert.ok(r.ok&&j.access_token&&j.user?.id,'temporary account unavailable: '+r.status)
 const account={id:j.user.id,authorization:'Bearer '+j.access_token}
 accounts.push(account)
 return account
}
function db(user,path,method='GET',body){
 const image=Buffer.isBuffer(body)
 return request(project+path,{method,headers:{apikey:cfg.supabaseAnonKey,...(user?{authorization:user.authorization}:{}),
 'Content-Type':image?'image/png':'application/json',...(image?{'Cache-Control':'max-age=0'}:{}),
 ...(path.startsWith('/rest/')?{Prefer:'return=representation'}:{})},body:image?body:JSON.stringify(body)})
}
const app=(u,name,method,body)=>request(site+'/api/'+name,{method,headers:{authorization:u.authorization,'Content-Type':'application/json',origin:site},body:JSON.stringify(body)})
const denied=r=>[400,401,403,404].includes(r.status)
async function rows(r,n){
 if(!r.ok)return false
 const data=await r.json()
 return Array.isArray(data)&&data.length===n
}
try{
 const owner=await signup(),peer=await signup()
 const prefix=owner.id+'/'+randomUUID(),path=prefix+'/fixture.png'
 const bucket='/storage/v1/object/health-documents'
 const file=bucket+'/'+path
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
 const routes=[file,'/storage/v1/object/authenticated/health-documents/'+path,file+'?v='+randomUUID()]
 const docId=randomUUID(),fileId=randomUUID()
 const documents='/rest/v1/documents'
 assert.ok(await rows(await db(owner,documents,'POST',{id:docId,user_id:owner.id,client_id:Date.now(),title:'Synthetic deletion fixture',source:'upload',page_count:1}),1))
 const gateway=site+'/api/medical-file?id='+fileId
 const open=u=>request(gateway,{headers:u?{authorization:u.authorization}:{}})
 const put=await db(owner,file,'POST',png)
 assert.ok(put.ok,'upload failed '+put.status)
 const remove=()=>db(owner,bucket,'DELETE',{prefixes:[path]})
 let deletedAt
 try{
  assert.ok(await rows(await db(owner,'/rest/v1/document_files','POST',{id:fileId,user_id:owner.id,document_id:docId,kind:'original',page:0,storage_path:path,content_type:'image/png',size_bytes:png.length}),1))
  for(let i=0;i<2;i++){
   const opened=await open(owner)
   check('app URL owner reads exact PNG',opened.ok&&png.equals(Buffer.from(await opened.arrayBuffer())),opened.status)
   check('private no-store',opened.headers.get('cache-control')?.includes('no-store'))
  }
  check('peer denied same app URL',(await open(peer)).status===404)
  check('anonymous denied same app URL',(await open(null)).status===401)
  for(const url of routes){
   const original=await db(owner,url)
   assert.ok(original.ok&&png.equals(Buffer.from(await original.arrayBuffer())),'fixture read')
   check('peer denied on warmed URL',denied(await db(peer,url)))
   check('anonymous denied on warmed URL',denied(await db(null,url)))
  }
  check('peer cannot list owner prefix',await rows(await db(peer,'/storage/v1/object/list/health-documents','POST',{prefix}),0))
 }finally{
  const removed=await remove()
  deletedAt=Date.now()
  check('owner removed object',await rows(removed,1))
 }
 const immediate=await open(owner)
 check('same app URL denied immediately before unlink',immediate.status===404,immediate.status)
 check('remove fixture metadata',await rows(await db(owner,documents+'?id=eq.'+docId,'DELETE'),1))
 async function verify(seconds){
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,deletedAt+seconds*1000-Date.now())))
  const results=await Promise.all(routes.map(url=>db(owner,url)))
  check('app URL denied after '+seconds+'s',(await open(owner)).status===404)
  check('legacy direct storage URLs denied after '+seconds+'s',results.every(denied),results.map(r=>r.status).join(','))
  check('peer denied after '+seconds+'s',denied(await db(peer,file)))
  check('anonymous denied after '+seconds+'s',denied(await db(null,file)))
  check('fresh read denied after '+seconds+'s',denied(await db(owner,file+'?v='+randomUUID())))
 }
 await verify(0)
 check('owner list empty after delete',await rows(await db(owner,'/storage/v1/object/list/health-documents','POST',{prefix}),0))
 const docs='/rest/v1/documents'
 const insert=await db(owner,docs,'POST',{user_id:owner.id,client_id:Date.now(),title:'Synthetic permissions check',category:'Lab report',source:'manual',fields:{},page_count:0})
 assert.ok(insert.ok,'document setup '+insert.status)
 const id=(await insert.json())[0].id
 assert.match(id,/^[a-f0-9-]{36}$/i)
 const record=docs+'?id=eq.'+id+'&select=id'
 check('peer cannot read',await rows(await db(peer,record),0))
 check('peer cannot update',await rows(await db(peer,record,'PATCH',{title:'Synthetic alternate'}),0))
 check('peer cannot delete',await rows(await db(peer,record,'DELETE'),0))
 const intact=await db(owner,docs+'?id=eq.'+id+'&select=title')
 check('owner record intact',intact.ok&&(await intact.json())[0]?.title==='Synthetic permissions check')
 check('owner deletes record',await rows(await db(owner,record,'DELETE'),1))
 check('owner record gone',await rows(await db(owner,record),0))
 const preview=await app(peer,'admin','POST',{action:'me'})
 check('admin endpoint absent on preview',preview.status===404,preview.status)
 const canonical='https://doctine-staging.pages.dev'
 const settings=await (await request(canonical+'/api/config')).json()
 assert.ok(settings.environment==='staging'&&settings.supabaseUrl===project,'unexpected staging backend')
 const admin=await request(canonical+'/api/admin',{method:'POST',headers:{authorization:peer.authorization,'Content-Type':'application/json',origin:canonical},body:JSON.stringify({action:'me'})})
 check('staging backend denies ordinary account admin access',admin.status===403,admin.status)
 for(const [api,action] of [['doctor','patients']]){
  const r=await app(peer,api,'POST',{action})
  check('ordinary account denied '+api,r.status===403,r.status)
 }
 const shares=await app(owner,'share','GET')
 check('patient sharing available',shares.ok,shares.status)
 await verify(65)
 await verify(125)
}finally{
 for(const account of accounts.reverse()){
  let r
  for(let i=0;i<3;i++){
   r=await app(account,'account','DELETE').catch(()=>null)
   if(r?.ok)break
   await new Promise(resolve=>setTimeout(resolve,2000))
  }
  check('temporary account cleanup',!!r?.ok,r?.status)
 }
}
