import assert from 'node:assert/strict'
import {answerAtlas} from '../tools/atlas-ai.mjs'
globalThis.window=globalThis
await import('../public/semantic.js')
const source='I have a penicillin allergy.'
assert.deepEqual(Semantic.candidates(source+' Could this be dangerous?',[]),[{text:source,report:false}])
for(const q of ['What if I had a transplant?', 'I think I have diabetes.', 'My mother has asthma.', 'My name is Sam.', 'My phone is 9999999999.'])
  assert.deepEqual(Semantic.candidates(q,[]),[])
const origin='https://anatomy15.doctine-staging.pages.dev'
let calls=0
const env={DOCTINE_ATLAS_AI:{async run(model){
  calls++
  return model.includes('bge')?{data:[[1,0],[0,1],[1,0]]}:{response:'A made-up condition'}
}}}
const request=body=>answerAtlas(new Request(origin+'/api/meaning',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),env,{})
const input={query:'antibiotic reaction',notes:['left wrist',source],candidates:[source],consent:true}
for(const body of [{...input,consent:false},{...input,notes:Array(25).fill('x')},{...input,records:[]}])
  assert.equal((await request(body)).status,400)
assert.equal(calls,0)
const r=await request(input)
assert.match(r.headers.get('cache-control'),/no-store/)
assert.deepEqual(await r.json(),{matches:[1],suggest:-1})
assert.equal(calls,2)
console.log('PASS semantic ranking, consent, privacy, candidate selection and invalid model output')
