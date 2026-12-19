import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=process.env.DOCTINE_BASE||'http://127.0.0.1:8192';
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw Error('Local synthetic preview only');
const browser=await chromium.launch(),errors=[];
try{
 const capture=process.env.CAPTURE_DEMO==='1';
 const ctx=await browser.newContext({viewport:{width:1440,height:940},colorScheme:'dark',...(capture?{recordVideo:{dir:'../recordings',size:{width:1440,height:940}}}:{})});
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000);
 const nav=k=>page.locator('#nav [data-nav='+k+']').click();
 const frame=async(name,ms=1400)=>{if(capture){await page.waitForTimeout(ms);await page.screenshot({path:'../recordings/'+name+'.png'})}};
 await page.goto(base+'/?sample=1');await page.locator('.atlas-anatomy img').waitFor();await page.locator('.atlas-anatomy img').evaluate(el=>el.decode());
 assert.ok(await page.locator('.atlas-anatomy img').evaluate(el=>el.complete&&el.naturalWidth>400));
 await frame('dashboard',3100);
 await page.click('[data-metric=heart_rate]');
 assert.match(await page.innerText('.focus-number'),/bpm/);await frame('heart',1700);
 await page.click('[data-motion]');assert.equal(await page.locator('.atlas-sweep').isVisible(),false);
 await page.click('[data-motion]');assert.equal(await page.locator('.atlas-sweep').isVisible(),true);
 console.log('PASS anatomy, motion controls and metric selection');
 await nav('medicines');await frame('medicines');await page.click('.atlas-doses button');
 await page.click('[data-dosefilter=open]');assert.equal(await page.locator('[data-dosefilter=open]').getAttribute('aria-pressed'),'true');await frame('reminders');
 await page.click('[data-dosefilter=logged]');assert.ok(await page.getByText('Undo',{exact:true}).count());
 console.log('PASS medication schedule and logged dose filters');
 await nav('vitals');await page.selectOption('#focusMetric','glucose');assert.match(await page.innerText('.focus-number'),/mg\/dL/);await frame('vitals');
 await nav('reports');await page.selectOption('#atlas-type','Lab report');await page.selectOption('#atlas-order','new');
 assert.match(await page.innerText('.record-options'),/2 of 3/);await frame('records');
 await page.click('.record-options button');assert.match(await page.innerText('.record-options'),/3 of 3/);
 console.log('PASS vitals, record type, ordering control and clear filter');
 await nav('health');await frame('profile');await page.click('[data-jump=hps-personal]');assert.equal(await page.getAttribute('[data-hpsec=personal]','aria-expanded'),'true');
 await nav('settings');await page.locator('.atlas-jump button').first().click();await frame('settings',800);
 await nav('chat');await frame('assistant',2100);await page.locator('[data-compose]').first().click();
 assert.match(await page.inputValue('#ci'),/appointment/);assert.equal(await page.locator('#newchat').count(),0);
 console.log('PASS profile jump, settings and AI draft without automatic send');
 await nav('about');await frame('about');await nav('home');await frame('home',2000);
 await ctx.close();
 for(const width of [320,375,390,800,1280]){
 const p=await browser.newPage({viewport:{width,height:844},colorScheme:width===390?'light':'dark',reducedMotion:'reduce'});
 p.on('pageerror',e=>errors.push(e.message));await p.goto(base+'/?sample=1');await p.waitForSelector('.atlas-anatomy');
 assert.equal(await p.locator('.atlas-sweep').isVisible(),false);
 for(const v of ['home','medicines','reminders','vitals','reports','health','chat','settings','about']){
 if(v!=='home'){if(width<768)await p.click('#burger');await p.click('#nav [data-nav='+v+']')}
 const el=p.locator('#view[data-screen='+v+']');await el.waitFor();
 const overflow=await el.evaluate(x=>x.scrollWidth-x.clientWidth);
 if(overflow>1)errors.push([width,v,overflow]);
 if(width===375&&v==='home')assert.deepEqual(await el.evaluate(x=>[...x.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,6).map(e=>e.tagName+':'+e.getAttribute('class'))),[]);
 if(capture&&width===390&&v==='home')await p.screenshot({path:'../recordings/phone.png'});
 }
 console.log('CHECK nine screens at '+width);await p.close()
 }
 assert.deepEqual(errors,[]);console.log('PASS responsive widths, reduced motion and no page exceptions');
}finally{await browser.close()}
