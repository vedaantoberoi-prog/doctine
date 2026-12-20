import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const browser=await chromium.launch()
try{
 for(const [width,height,colorScheme] of [[390,844,'dark'],[320,640,'light'],[800,700,'dark'],[1440,900,'dark'],[1280,720,'light']]){
  const p=await browser.newPage({viewport:{width,height},colorScheme,reducedMotion:'reduce',hasTouch:width<=800})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(5500)
  await p.goto(process.env.DOCTINE_BASE+'/')
  await p.click('#samp')
  await p.waitForSelector('.bm')
  await p.evaluate(()=>document.fonts.ready)
  const check=async()=>assert.deepEqual(await p.evaluate(()=>{
   const d=document.documentElement,v=document.querySelector('#view')
   const bg=el=>getComputedStyle(el).backgroundColor
   return [d.scrollWidth<=innerWidth+1,d.scrollHeight<=innerHeight+1,v.scrollWidth<=v.clientWidth+1,bg(v)===bg(d),bg(v)===bg(document.querySelector('#banner'))]
  }),Array(5).fill(true))
  await check()
  if(width<768){
   await p.selectOption('#page-jump',{label:'Ask Doctine'})
   await p.waitForFunction(()=>document.querySelector('#view').scrollTop>500)
   await p.selectOption('#page-jump',{label:'Health explorer'})
  }
  await p.click('[data-bm=expand]')
  await p.waitForSelector('#app.explorer-wide')
  assert.equal(await p.locator('#side').isVisible(),false)
  await check()
  await p.locator('.bm-model img').first().evaluate(el=>el.decode())
  if(process.env.UI_SHOTS)await p.screenshot({path:'../wide'+width+'.jpg',quality:88})
  await p.click('[data-bm=mode][data-arg=Timeline]')
  await p.click('[data-bm=mode][data-arg=Biomarkers]')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#app.explorer-wide',{state:'detached'})
  for(const section of ['medicines','reminders','vitals','reports','health','chat','settings','about','home']){
   if(width<768)await p.click('#burger')
   await p.click('#nav [data-nav='+section+']')
   await p.waitForSelector('#view[data-screen='+section+']')
   await check()
   if(section==='reports'&&process.env.UI_SHOTS)await p.screenshot({path:'../records'+width+'.jpg',quality:88})
   await p.locator('#view').evaluate(v=>v.scrollTop=v.scrollHeight)
   await check()
  }
  assert.deepEqual(errors,[])
  console.log('PASS',width,colorScheme)
  await p.close()
 }
}finally{await browser.close()}
