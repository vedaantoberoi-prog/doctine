import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const b=await chromium.launch({args:['--enable-unsafe-swiftshader']});
try{
for(const width of [390,1440]){
 const base=process.env.DOCTINE_BASE||'http://127.0.0.1:8192';
 const p=await b.newPage({viewport:{width,height:width===390?844:940},colorScheme:'dark'});
 const errors=[];p.on('pageerror',e=>{errors.push(e.name);console.log(e.message.slice(0,90))});
 p.on('response',r=>{if(r.url().includes('/anatomy/'))console.log(r.status(),new URL(r.url()).pathname)});
 p.setDefaultTimeout(15000);
 const shot=async s=>{await p.waitForTimeout(1200);if(process.env.BIO_SHOTS)await p.screenshot({path:'../ax'+width+s+'.png'})};
 const op=k=>p.locator('[data-op='+k+']').first().click();
 await p.goto(base+'/?sample=1');await p.waitForSelector('.ax-launch');await shot('home');await p.click('[data-arg=HbA1c]');await p.locator('.bm-detail svg').click({position:{x:20,y:35}});assert.match(await p.innerText('.bm-detail .bm-val'),/5.4/);await p.click('[data-bm=close]');await p.click('.ax-launch');
 await p.waitForSelector('#ax-dialog canvas');await shot('body');
 const box=await p.locator('canvas').first().boundingBox();await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();await p.mouse.move(box.x+box.width/2+95,box.y+box.height/2,{steps:5});await p.mouse.up();
 await op('plus');await op('fit');await op('spin');await op('spin');
 for(const i of [1,2,4,5,6,3]){
  await p.click('[data-op=preset][data-i="'+i+'"]');await shot(i);console.log(width,i,await p.innerText('.ax-status'));
 }
 await op('strain');await shot('strain');await op('isolate');await op('back');
 await p.fill('#ax-dialog input[type=search]','Left tibia');await p.getByRole('button',{name:'Left tibia',exact:true}).click();await op('add');await p.fill('#ax-dialog textarea','Fictional follow-up');await p.click('.ax-edit .ax-add');
 await p.waitForSelector('[data-op=locate]');await op('locate');assert.match(await p.innerText('.ax-notes'),/Fictional follow-up/);
 await p.click('[data-op=preset][data-i="1"]');await op('metric');await p.waitForSelector('#bm-dialog');assert.equal(await p.innerText('#bm-title'),'LVEF');await p.click('[data-bm=close]');
 assert.deepEqual(errors,[]);console.log('PASS',width);await p.close()
}
}finally{await b.close()}
