import {answerAtlas} from '../tools/atlas-ai.mjs'
import assert from 'node:assert/strict'
const origin='https://securefiles19.doctine-staging.pages.dev'
const payload={topic:'Heart',question:0}
const store=new Map()
globalThis.caches={default:{match:async k=>store.get(k)?.clone(),put:async(k,r)=>store.set(k,r)}}
let calls=0
const env={DOCTINE_ATLAS_AI:{async run(){calls++;return {response:'Test fixture only. This is a complete response used for cache behavior.'}}}}
const send=(data,settings=env)=>answerAtlas(new Request(origin+'/api/atlas',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(data)}),settings,{waitUntil(){}})
for(const invalid of [{...payload,records:[]},{...payload,topic:'user note'},{...payload,question:4}])assert.equal((await send(invalid)).status,400)
assert.equal(calls,0)
assert.equal((await send(payload,{})).status,503)
assert.equal((await send(payload,{DOCTINE_ATLAS_AI:{async run(){throw Error('quota')}}})).status,429)
assert.equal((await (await send(payload)).json()).cached,false)
assert.equal((await (await send(payload)).json()).cached,true)
assert.equal(calls,1)
console.log('PASS public topic contract, unavailable binding, quota and cache')
