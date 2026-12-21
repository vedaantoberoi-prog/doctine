import assert from 'node:assert/strict'
import '../public/recall.js'
const turns=Array.from({length:1000},(_,i)=>['Question '+(i+1), (i===451?'zephyr':'ordinary')+' 🌎'.repeat(120)])
const short=turns.slice(0,12)
assert.deepEqual(ChatRecall.pack(short),{history:short})
const {history,positions,total}=ChatRecall.pack(turns,'Recall zephyr and turn 512')
assert.equal(total,1000)
for(const i of [1,452,512,1000])assert.ok(positions.includes(i))
assert.deepEqual(positions,[...positions].sort((a,b)=>a-b))
assert.deepEqual(history,positions.map(i=>turns[i-1]))
assert.ok(Buffer.byteLength(JSON.stringify(history))<20200)
console.log('PASS complete history and long transcript retrieval')
