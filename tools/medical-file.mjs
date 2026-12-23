// Never redirect a browser to Storage. Each read uses the caller's JWT, RLS and a fresh object URL.
const project='https://hmlxqmhqfaxfgbizcjyg.supabase.co'
const headers={
 'cache-control':'private, no-store, max-age=0',
 'cdn-cache-control':'no-store','cloudflare-cdn-cache-control':'no-store',
 'cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff',
 'content-security-policy':"default-src 'none'; sandbox",vary:'Authorization'
}
const stop=status=>Response.json({error:'unavailable'},{status,headers})
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
export async function medicalFile(req,env,preview=false,send=fetch){
 const url=new URL(req.url)
 if(req.method!=='GET')return stop(405)
 if(preview&&url.hostname!=='securefiles19.doctine-staging.pages.dev')return stop(404)
 if(req.headers.has('origin')&&req.headers.get('origin')!==url.origin)return stop(403)
 const authorization=req.headers.get('authorization')
 if(!/^Bearer [^\s]+$/i.test(authorization||'')||authorization.length>8192)return stop(401)
 const id=url.searchParams.get('id')
 if(!uuid.test(id)||url.searchParams.size!==1)return stop(404)
 const base=preview?project:env.SUPABASE_URL
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base))return stop(503)
 const controller=new AbortController()
 const timeout=setTimeout(()=>controller.abort(),20000)
 const opts={redirect:'manual',signal:controller.signal}
 try{
  let apikey=env.SUPABASE_URL===base?env.SUPABASE_ANON_KEY:null
  if(!apikey&&preview){
   const cfg=await (await send('https://doctine-staging.pages.dev/api/config',opts)).json()
   if(cfg.environment!=='staging'||cfg.supabaseUrl!==project)return stop(503)
   apikey=cfg.supabaseAnonKey
  }
  if(!apikey)return stop(503)
  const read=path=>send(base+path,{...opts,headers:{apikey,authorization,'cache-control':'no-store'}})
  const user=await read('/auth/v1/user')
  if(!user.ok)return stop(user.status>=500?503:401)
  const uid=(await user.json()).id
  if(!uuid.test(uid))return stop(401)
  const links=await read('/rest/v1/document_files?select=storage_path&id=eq.'+id+'&user_id=eq.'+uid)
  if(!links.ok)return stop(links.status>=500?503:404)
  const rows=await links.json()
  const path=rows.length===1&&rows[0].storage_path
  if(typeof path!=='string'||!path.startsWith(uid+'/')||path.split('/').some(s=>!s||s==='.'||s==='..'||/[\\%]/.test(s)))return stop(404)
  const obj=await read('/storage/v1/object/authenticated/health-documents/'+path.split('/').map(encodeURIComponent).join('/')+'?cacheNonce='+crypto.randomUUID())
  if(obj.status!==200)return stop([400,401,403,404].includes(obj.status)?404:503)
  const type=obj.headers.get('content-type')?.split(';')[0]
  if(!['image/png','image/jpeg','image/webp','application/pdf'].includes(type))return stop(415)
  return new Response(obj.body,{headers:{...headers,'content-type':type,'content-disposition':'attachment'}})
 }catch{return stop(503)}finally{clearTimeout(timeout)}
}
