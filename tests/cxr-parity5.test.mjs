// Compare the actual browser subset and all learned gate decisions with Python.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const json=path=>JSON.parse(fs.readFileSync('../'+path,'utf8'))
const native=json('results5.json'),browser=json('v5inputs/results.json')
const ctx=vm.createContext({})
vm.runInContext(fs.readFileSync('public/dicom/ai/fusion5.js','utf8'),ctx)
assert.equal(native.length,128)
assert.equal(browser.length,12)
assert.equal(new Set(browser.map(r=>r.digest)).size,12)
for(const row of native){
 const accepted=row.v4||(row.x[1]>=Math.log1p(128)&&ctx.fusion5(row.x))
 assert.equal(accepted,row.v5)
}
let max=0
for(const b of browser){
 const row=native.find(r=>r.digest===b.digest)
 assert.ok(row)
 assert.equal(row.v5,b.marked)
 assert.equal(row.v4,b.marked&&!b.extra)
 if(b.positive)max=Math.max(max,Math.abs(b.dice-(row.v5?row.dice:0)))
}
console.log('Matched 128 gate decisions and 12 browser cases. Max absolute Dice difference',max)
assert.ok(max<.01)
