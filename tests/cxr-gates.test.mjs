// Synthetic runtime contract. Independent from the clinical image experiments.
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../public/dicom/ai/localize.js',import.meta.url),'utf8')
async function predict(scores,pixel=.9,aligned=true,size=1){
 let calls=0,result
 const session={
  run:async()=>{
   const data=new Float32Array(512*512)
   for(let k=0;k<size;k++)data[calls===0?123+k:((aligned?123:250)+k)^511]=pixel
   return {map:{data},cls:{data:[scores[calls++]]}}
  },release:async()=>{}
 }
 const ctx=vm.createContext({self:{},importScripts:()=>{},ort:{Tensor:class {constructor(type,data){this.data=data}}},postMessage:m=>{if(!m.progress)result=m},session})
 vm.runInContext(readFileSync(new URL('../public/dicom/ai/fusion5.js',import.meta.url),'utf8'),ctx)
 vm.runInContext(source+'\nload=async()=>session',ctx)
 await ctx.self.onmessage({data:{src:new Uint8Array(512*512),w:512,h:512,min:0,max:255}})
 assert.equal(calls,2)
 return result
}
for(const [a,b,marked,additional] of [[.68,.01,1,false],[.1,.8,1,true],[.6,.51,1,true],[.01,.79,0,false],[.1,.1,0,false]]){
 const r=await predict([a,b])
 assert.equal(r.count,marked)
 assert.equal(r.additional,additional)
 assert.equal(Boolean(r.bits[15]&8),!!marked)
}
assert.equal((await predict([.9,.9],.5)).count,0)
assert.ok((await predict([.9,NaN])).failed)
const candidate=await predict([.5,.08])
assert.equal(candidate.count,1)
assert.equal(candidate.v4only,true)
assert.equal(candidate.additional,true)
assert.equal((await predict([.5,.08],.9,false)).count,0)
assert.equal((await predict([.499,.49])).count,0)
assert.equal((await predict([.5,.079])).count,0)
assert.equal((await predict([.8,.5])).v4only,false)
assert.equal((await predict([.08,.5],.5)).count,0)
const learned=await predict([.28,.24],.75,true,4096)
assert.equal(learned.v5only,true)
assert.equal(learned.v4only,false)
assert.equal(learned.count,4096)
assert.equal((await predict([.1,.1],.6,true,256)).count,0)
assert.equal((await predict([.45,.45],.99,true,127)).count,0)
console.log('PASS trained fusion and overlap and bounds, native gate, reverse mapping, combined and below-threshold inputs, strict mask cutoff and invalid second score')
