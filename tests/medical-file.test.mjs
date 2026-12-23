import {medicalFile} from '../tools/medical-file.mjs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const env={SUPABASE_URL:'https://hmlxqmhqfaxfgbizcjyg.supabase.co',SUPABASE_ANON_KEY:'fixture'}
const owner=randomUUID(),file=randomUUID(),origin='https://securefiles19.doctine-staging.pages.dev'
const url=origin+'/api/medical-file?id='+file
let linked=true,exists=true,path=owner+'/1/fixture.png'
const reads=[]
const send=async (address,opts)=>{
 const u=new URL(address)
 assert.equal(opts.headers.authorization,'Bearer test')
 assert.equal(opts.redirect,'manual')
 if(u.pathname==='/auth/v1/user')return Response.json({id:owner})
 if(u.pathname==='/rest/v1/document_files'){
  assert.equal(u.searchParams.get('user_id'),'eq.'+owner)
  assert.equal(u.searchParams.get('id'),'eq.'+file)
  return Response.json(linked?[{storage_path:path}]:[])
 }
 assert.equal(u.pathname,'/storage/v1/object/authenticated/health-documents/'+owner+'/1/fixture.png')
 assert.ok(u.searchParams.get('cacheNonce'))
 reads.push(address)
 return exists?new Response('fixture',{headers:{'Content-Type':'image/png','Set-Cookie':'private'}}):new Response(null,{status:400})
}
const get=(auth='Bearer test',target=url)=>medicalFile(new Request(target,{headers:{authorization:auth}}),env,true,send)
assert.equal((await get('')).status,401)
assert.equal((await get('Bearer test',url+'&x=2')).status,404)
for(let n=0;n<2;n++){
 const r=await get()
 assert.equal(await r.text(),'fixture')
 assert.equal(r.headers.get('set-cookie'),null)
 assert.match(r.headers.get('cache-control'),/no-store/)
}
assert.notEqual(reads[0],reads[1])
exists=false
assert.equal((await get()).status,404)
exists=true
linked=false
assert.equal((await get()).status,404)
linked=true
for(path of [randomUUID()+'/1/fixture.png',owner+'/../fixture.png',owner+'/%2e/fixture.png'])assert.equal((await get()).status,404)
assert.equal(reads.length,3)
console.log('PASS same URL, fresh upstream reads, denial after deletion or unlink, owner and path checks')
