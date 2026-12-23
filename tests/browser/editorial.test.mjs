import {chromium} from 'playwright';
import {writeFileSync,mkdirSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {createServer} from 'node:http';
import {extname,resolve} from 'node:path';
const site=resolve('website');
const files=readdirSync(site,{recursive:true}).filter(f=>f.endsWith('.html')&&!f.startsWith('_')).sort();
const out=(process.env.REPORT_DIR||'reports')+'/editorial';
mkdirSync(out,{recursive:true});
const srv=createServer((req,res)=>{
 const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
 const file=resolve(site,'.'+path+(path.endsWith('/')?'index.html':''));
 if (!file.startsWith(site+'/')||!statSync(file,{throwIfNoEntry:false})?.isFile()){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'})[extname(file)]||'application/octet-stream');
 res.end(readFileSync(file));
});
await new Promise(done=>srv.listen(0,'127.0.0.1',done));
const base='http://127.0.0.1:'+srv.address().port;
const browser=await chromium.launch();
let failed=false;
try {
 await Promise.all([[1440,900],[390,844]].map(async ([width,height])=>{
  const context=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
  await context.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  for(const f of files){
   const url='/'+f.replace(/index.html$/,'');
   const page=await context.newPage(),errors=[];
   page.setDefaultTimeout(4000);
   page.on('pageerror',e=>errors.push(e.message));
   page.on('response',r=>{if(r.status()>=400)errors.push(r.url())});
   try{
    if(f==='app-preview/index.html'){
     const requests=[];
     await page.route('https://app.doctine.com/**',r=>{requests.push(r.request().url());return r.fulfill({status:200,body:'Sample destination intercepted'})});
     await page.goto(base+url,{waitUntil:'commit'});
     await page.waitForURL('https://app.doctine.com/?sample=1');
     if(!requests.length)errors.push('missed redirect');
    }else{
     await page.goto(base+url);
     const data=await page.evaluate(async()=>{
       document.querySelectorAll('img').forEach(i=>i.loading='eager');
       await document.fonts.ready;
       await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));
       const box=e=>e.getBoundingClientRect(), h=document.querySelector('h1');
       const overflow=[...document.querySelectorAll('h1,h2,h3,main p,main a,.head-actions,button')].filter(e=>{const r=box(e);return r.width&&(r.x< -3||r.right>innerWidth+3)&&!e.closest('dialog,[hidden],.table-wrap')}).map(e=>e.textContent.trim().slice(0,24));
       return {width:document.documentElement.scrollWidth,h1:h&&Math.round(box(h).bottom),height:document.body.scrollHeight,missing:[...document.images].filter(i=>!i.naturalWidth).map(i=>i.src),overflow:overflow.slice(0,5)};
     });
     if(data.width>width||!data.h1||data.missing.length)errors.push(JSON.stringify(data));
     console.log('Layout '+width+' '+url+' '+JSON.stringify(data));
     const name=width+'-'+(url==='/'?'home':url.slice(1).replaceAll('/','_'));
     await page.screenshot({path:out+'/'+name+'.jpg',type:'jpeg',quality:74,animations:'disabled'});
     const session=await context.newCDPSession(page);
     const shot=await session.send("Page.captureScreenshot",{
       format:"jpeg",quality:72,captureBeyondViewport:true,
       clip:{x:0,y:0,width,height:data.height,scale:width<600?.53:.32}
     });
     writeFileSync(out+'/page-'+name+'.jpg',Buffer.from(shot.data,'base64'));
     await session.detach();
     if(url==='/'){
      for(const label of ['Family','Science','Personal']){
       await page.getByRole('button',{name:label,exact:true}).click();
       if(await page.locator('.scene-picker [aria-pressed=true]').textContent()!==label)errors.push(label);
       if(label==='Science'){
        await page.locator('[data-explore]').click();
        const c=page.locator('dialog.molecule canvas');
        await c.waitFor();
        const before=await c.screenshot();
        await page.getByRole('button',{name:'Rotate right'}).click();
        await page.getByRole('button',{name:'Zoom in'}).click();
        const after=await c.screenshot();
        if(before.length<1400||after.equals(before))errors.push('DNA rotation');
        await page.keyboard.press('Escape');
       }
      }
     }
     const study=page.locator('.study-switch');
     if(await study.count()){
      await study.click();
      if(await study.getAttribute('aria-expanded')!=='true')errors.push('study did not open');
      await page.keyboard.press('Escape');
      if(await study.getAttribute('aria-expanded')!=='false')errors.push('study did not close');
     }
     if(width<600){
      await page.locator('.menu summary').click();
      await page.locator('.menu [data-booking]').click();
     } else await page.locator('.head-actions > [data-booking]').click();
     await page.locator('.consult-demo').waitFor();
     if(url==='/'){
      await page.getByText('Dermatology',{exact:true}).last().click();
      await page.locator('.consult-demo .advance').click();
      await page.locator('.consult-demo').getByText('2:00 pm IST').click();
      await page.locator('.consult-demo .advance').click();
      if(!(await page.locator('.consult-demo').innerText()).includes('Dermatology'))errors.push('review missing specialty');
      await page.locator('.consult-demo .advance').click();
      if(!(await page.locator('.consult-demo').innerText()).includes('Nothing was booked'))errors.push('demo confirmation');
     }
     await page.keyboard.press('Escape');
     await page.locator('.consult-demo').waitFor({state:'hidden'});
     if(width<600){
      const b=page.locator('.foot-grid h2 button').first();
      await b.click();
      if(await b.getAttribute('aria-expanded')!=='true')errors.push('footer');
     }
    }
   }catch(e){errors.push(e.message.slice(0,200))}
   finally{await page.close()}
   if(errors.length) failed=true;
   console.log((errors.length?'FAIL ':'PASS ')+width+' '+url+' '+errors.join(' '));
  }
  await context.close();
 }));
}finally{await browser.close();srv.close()}
if(failed)process.exitCode=1;
