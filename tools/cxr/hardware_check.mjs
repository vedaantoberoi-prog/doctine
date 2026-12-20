import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const self={}
vm.runInNewContext(fs.readFileSync('public/dicom/ai/series.js','utf8')+';self.hardware=hardware',{self})
for(const id of ['hardware','bonecontrol']){
 const raw=fs.readFileSync('../'+id+'.raw')
 const data=new Int16Array(raw.buffer,raw.byteOffset,raw.length/2)
 const gt=fs.readFileSync('../'+id+'.mask'),size=512*512
 const planes=self.hardware(Array.from({length:24},(_,z)=>data.subarray(z*size,(z+1)*size)),512,512,[.601,.601,.800048828125])
 let hit=0,n=0
 for(const {z,bits,count} of planes){
  n+=count
  for(let i=0;i<size;i++)if((bits[i>>3]&(1<<(i&7)))&&gt[z*size+i])hit++
 }
 const target=gt.reduce((a,b)=>a+b,0)
 console.log(id,n,target,hit,n?2*hit/(n+target):'empty')
 if(id==='hardware')assert.ok(hit>0)
 else assert.equal(n,0)
}
