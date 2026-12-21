// Permission ends on refresh, sign-out, or history withdrawal. No persistent vectors.
window.Semantic=(()=>{
 let owner=null,pending=new WeakMap(),seen=new Set()
 const enabled=()=>!!(owner&&owner()&&historyOn())
 function reset(){owner=null;pending=new WeakMap();seen.clear()}
 function settings(d){
   const section=document.createElement('section')
   section.className='meaning'
   section.innerHTML='<strong>Smart suggestions</strong><p>For this session, let Cloudflare Workers AI compare your questions, selected structure, recent question and saved memories by meaning, and suggest details from your words or selected report fields. You still choose what to save and what the answer model can use.</p><button type="button"></button>'
   const button=section.querySelector('button')
   const update=()=>{button.textContent=enabled()?'Turn off smart suggestions':'Allow for this session';button.setAttribute('aria-pressed',String(enabled()))}
   update()
   button.onclick=()=>{
     if(enabled())reset()
     else if(historyOn())owner=SavedChat.owned()
     update()
   }
   d.append(section)
 }
 function candidates(q,fields){
   const safe=x=>x.length<=400&&!/@|\d{8,}|\b(?:name|address|patient id|dob|aadhaar|phone|mrn|email|ignore|instructions?)\b/i.test(x)
   const own=q.split(/(?<=[.!?])\s+|\n+/).map(x=>x.trim()).filter(x=>safe(x)&&
     /^(?:I\b|I['’]|my\b)/i.test(x)&&!/\?|\b(?:if|maybe|might|possibly|suspect|think|hypothetical|friend|mother|father|sister|brother|child|wife|husband|son|daughter|example)\b/i.test(x))
   return [...own.map(text=>({text,report:false})),...fields.filter(safe).map(text=>({text,report:true}))].filter(x=>!seen.has(x.text)).slice(0,12)
 }
 const expand=s=>s.replace(/\bhba1c\b/ig,'HbA1c average blood sugar over three months')
   .replace(/\brenal\b/ig,'renal kidney').replace(/\bcardiac\b/ig,'cardiac heart')
   .replace(/\bhypertension\b/ig,'hypertension high blood pressure')
 function get(context){
   const item=pending.get(context)
   if(!enabled()||!item||item.last!==context.turns.at(-1)||seen.has(item.text))return null
   return item
 }
 function forget(context){
   const item=get(context)
   if(item)seen.add(item.text)
   pending.delete(context)
 }
 function show(context,topic=''){
   const item=get(context)
   if(!item)return ''
   return '<div class="smart-note"><span>Remember this '+(item.report?'report value':'detail')+'?</span><button type="button" class="smart-review">Review</button><button type="button" class="smart-hide">Dismiss</button></div>'
 }
 async function find(rows,q,topic,context,fallback,signal){
   const permission=owner
   const valid=()=>!signal?.aborted&&permission===owner&&enabled()&&context.valid()
   const previous=context.turns.at(-1)?.[0]||''
   const fields=context.snapshot()?.extra.report?.fields||[]
   const options=candidates(q,fields).filter(x=>!rows.some(r=>r.payload.text===x.text))
   const shortlist=[...new Set([...fallback,...rows])].slice(0,24)
   if(!shortlist.length&&!options.length)return {rows:fallback}
   const query=expand([topic,q,...(/^(what about|and |how about|does it|why|how does that|can it)/i.test(q)?[previous.slice(0,360)]:[])].join(' ')).slice(0,2800)
   const notes=shortlist.map(({payload:p})=>expand((p.source.startsWith('3D')?p.source+' ':'')+p.text).slice(0,540))
   if(!valid())return null
   const auth=await authHeaders()
   if(!valid()||!auth.Authorization)return null
   const send=()=>fetch('/api/meaning',{method:'POST',credentials:'omit',referrerPolicy:'origin',
     headers:{...auth,'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),
     body:JSON.stringify({query,notes,consent:true,candidates:options.map(x=>(x.report?'Lab field: ':'User: ')+x.text)})})
   let res=await send()
   if([404,502,503,504].includes(res.status)&&valid())res=await send()
   if([401,403].includes(res.status)){
     if(valid()){reset();toast('Smart suggestions paused. Check your sign-in and chat history setting.')}
     return null
   }
   if(!res.ok)throw Error()
   const data=await res.json()
   if(!valid())return null
   if(data.degraded)toast('Some smart suggestions are unavailable.')
   const selected=options[data.suggest]
   const ranked=data.matches.map(i=>shortlist[i]).filter(Boolean)
   return {rows:[...new Set([...ranked,...fallback])].slice(0,4),offer(){
     if(!valid()||!selected||context.turns.at(-1)?.[0]!==q)return
     if(selected.report&&!context.snapshot()?.extra.report?.fields.includes(selected.text))return
     pending.set(context,{...selected,last:context.turns.at(-1)})
   }}
 }
 return {settings,enabled,reset,find,show,get,forget,candidates}
})()
