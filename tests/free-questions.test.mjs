import assert from 'node:assert/strict'
import {freeQuestion} from '../tools/free-questions.mjs'
import {answerAtlas} from '../tools/atlas-ai.mjs'
const origin='https://securefiles19.doctine-staging.pages.dev'
let calls=0
const env={DOCTINE_ATLAS_AI:{async run(_,args){
 if(args.messages[0].content.startsWith('Review safety'))return {response:'ALLOW'}
 calls++
 assert.ok(args.messages.length===2)
 return {response:args.messages[1].content==='dose'?'Take 500 mg now.':'A synthetic reply.'}
}}}
const run=(body,path='free-chat',from=origin)=>answerAtlas(new Request(origin+'/api/'+path,{method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(body)}),env,{})
for(const body of [{question:' '},{question:'a'.repeat(2001)},{question:'ask',records:[]},{question:1}])
 assert.equal((await run(body)).status,400)
assert.equal((await run({question:'ask'},'free-chat','https://example.org')).status,403)
assert.equal((await run({topic:'Unknown',question:'ask'},'atlas')).status,400)
assert.equal((await (await run({question:'I have chest pain'})).json()).urgency,'emergency')
for(const report of [{fields:['A']},{fields:['A'],consent:false},{fields:[],consent:true},{fields:['A'],consent:true,id:1}])
 assert.equal((await run({question:'ask',report})).status,400)
for(const history of [null,Array(5).fill(['a'.repeat(2001),'b']),[{role:'system',content:'x'}],[['a','b','c']]])
 assert.equal((await run({question:'ask',history})).status,400)
const item={source:'Report',text:'Potassium = 4.2 mmol/L',saved:'2026-01-01'}
for(const memory of [{items:[item]},{consent:false,items:[item]},{consent:true,items:[]},{consent:true,items:Array(5).fill(item)},{consent:true,items:[{...item,role:'system'}]}])
 assert.equal((await freeQuestion(new Request(origin),env,'fixture',{question:'ask',memory})).status,400)
assert.equal((await run({question:'ask',memory:{consent:true,items:[item]}})).status,401)
assert.equal((await run({question:'ask',topic:'Heart',memory:{consent:true,items:[item]}},'atlas')).status,401)
assert.equal(calls,0)
for(const path of ['atlas','free-chat']){
 const r=await run({question:'ask',...(path==='atlas'?{topic:'Heart'}:{})},path)
 assert.match(r.headers.get('cache-control'),/no-store/)
 const data=await r.json()
 assert.equal(data.kind,'workers')
 assert.equal(data.question,undefined)
}
assert.equal((await (await run({question:'dose'})).json()).kind,'rule')
for(let i=0;i<9;i++)assert.equal((await run({question:'ask'})).status,200)
assert.equal((await run({question:'ask'})).status,429)
for(const verdict of ['BLOCK','uncertain','ALLOW with caveats','']){
 const stub={DOCTINE_ATLAS_AI:{run:async(_,args)=>({response:args.messages[0].content.startsWith('Review safety')?verdict:'Synthetic response.'})}}
 const r=await freeQuestion(new Request(origin,{headers:{'cf-connecting-ip':'fixture'}}),stub,'fixture',{question:'Explain a kidney.'})
 assert.equal((await r.json()).kind,'rule')
}
console.log('PASS validation, privacy, emergency, guard, throttle')
