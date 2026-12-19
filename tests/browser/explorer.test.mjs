import {chromium} from 'playwright';
import assert from 'node:assert/strict';
(async()=>{
const b=await chromium.launch();
try{
for(const width of [1440,390,320,800,1280]){
const p=await b.newPage({viewport:{width,height:width>1000?970:844},colorScheme:'dark'});p.setDefaultTimeout(6000);
const errors=[];p.on('pageerror',e=>errors.push(e.name));
const base=process.env.DOCTINE_BASE||'http://127.0.0.1:8192'
await p.goto(base+'/?sample=1');
const click=(key,arg)=>p.locator('[data-bm='+key+']'+(arg?'[data-arg="'+arg+'"]':'')).first().click()
const shot=async s=>{if(process.env.BIO_SHOTS){await p.waitForTimeout(950);await p.screenshot({path:'../bio'+width+s+'.png'})}}
await shot('home')
await p.waitForSelector('.bm-card')
assert.ok(await p.locator('.bm').first().evaluate(r=>r.scrollWidth<=r.clientWidth+1&&document.body.scrollWidth<=innerWidth+1))
await click('result','HbA1c');await p.locator('.bm-seek input').fill('0');assert.match(await p.innerText('.bm-seek output'),/5.4/);await shot('detail')
await p.locator('#bm-dialog [data-bm=entry]').click()
await p.fill('input[name=f0]','5.2');await p.fill('input[name=f1]','%');await p.click('#bm-entry button')
await p.waitForSelector('#bm-dialog',{state:'detached'})
assert.match(await p.innerText('[data-arg=HbA1c]'),/5.2/)
await click('valve');await p.click('#bm-dialog .bm-main')
for (const [i,v] of ['1.1 m/s','5 mmHg','Example'].entries())await p.fill('input[name=f'+i+']',v)
await p.click('#bm-entry button');await p.waitForSelector('#bm-dialog',{state:'detached'})
assert.match(await p.innerText('.bm-glass'),/Example/)
for(const g of ['Circulatory','Immune','Digestive','Urinary','Hormones']){await click('group',g);assert.ok(await p.locator('.bm-card').count()>=5)}
await click('mode','Timeline');await shot('time');await p.locator('.bm-cal button:enabled').first().click()
await click('mode','Symptoms');await click('chip','Sore throat');await p.locator('#bm-strength').fill('7');await shot('pink');await click('draft')
assert.match(await p.inputValue('#ci'),/7\/10/);console.log('PASS '+width)
assert.deepEqual(errors,[]);await p.close()
}
}finally{await b.close()}
})().catch(e=>{console.log(e.message.slice(0,400));process.exitCode=1})
