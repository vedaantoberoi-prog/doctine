import assert from 'node:assert/strict'
import {answerAtlas} from '../tools/atlas-ai.mjs'
globalThis.window=globalThis
await import('../public/semantic.js')
const source='I have a penicillin allergy.'
assert.deepEqual(Semantic.candidates(source+' Could this be dangerous?',[]),[{text:source,report:false}])
for(const q of ['What if I had a transplant?', 'I think I have diabetes.', 'My mother has asthma.', 'My name is Sam.', 'My phone is 9999999999.'])
  assert.deepEqual(Semantic.candidates(q,[]),[])
const origin='https://securefiles19.doctine-staging.pages.dev'
let calls=0
const env={SUPABASE_URL:'https://hmlxqmhqfaxfgbizcjyg.supabase.co',SUPABASE_ANON_KEY:'fixture',DOCTINE_ATLAS_AI:{async run(model){
  calls++
  return model.includes('bge')?{data:[[1,0],[0,1],[1,0]]}:{response:'A made-up condition'}
}}}
const request=(body,authorization='Bearer fixture')=>answerAtlas(new Request(origin+'/api/meaning',{method:'POST',headers:{origin,authorization,'content-type':'application/json'},body:JSON.stringify(body)}),env,{})
const input={query:'antibiotic reaction',notes:['left wrist',source],candidates:[source],consent:true}
assert.equal((await request(input,'')).status,401)
const realFetch=globalThis.fetch
globalThis.fetch=async()=>Response.json([])
assert.equal((await request(input)).status,403)
globalThis.fetch=async()=>new Response('',{status:503})
assert.equal((await request(input)).status,503)
globalThis.fetch=async(url,options)=>{
  assert.match(url,/consents\?select=granted/)
  assert.equal(options.headers.authorization,'Bearer fixture')
  return Response.json([{granted:true}])
}
for(const body of [{...input,consent:false},{...input,notes:Array(25).fill('x')},{...input,records:[]}])
  assert.equal((await request(body)).status,400)
assert.equal(calls,0)
const r=await request(input)
assert.match(r.headers.get('cache-control'),/no-store/)
assert.deepEqual(await r.json(),{matches:[1],suggest:-1})
assert.equal(calls,2)
delete env.SUPABASE_URL
globalThis.fetch=async url=>{
  assert.equal(url,'https://doctine-staging.pages.dev/api/config')
  return Response.json({environment:'production',supabaseUrl:'https://example.org',supabaseAnonKey:'fixture'})
}
assert.equal((await request(input)).status,503)
globalThis.fetch=realFetch
console.log('PASS semantic ranking, consent, privacy, candidate selection and invalid model output')
