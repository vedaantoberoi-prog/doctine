// A private, owner-scoped notebook in the existing opt-in history store.
window.CrossMemory=(()=>{
 const title='Doctine · Cross-chat memory · v1'
 const type='doctine-memory-v1'
 const container=row=>row.title===title&&typeof row.id==='string'&&row.id.startsWith('d0c71ae0-')
 const words=text=>new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[])
 function matches(rows,q,topic){
   const keys=words(q+' '+topic)
   const common=words('and the for what that from about does which with this some can tell please how was have are report result value explain you your did question')
   return rows.map(row=>{
     let score=0
     for(const w of words(row.payload.source+' '+row.payload.text))if(!common.has(w)&&keys.has(w))score++
     if(/\b(remember|memories|memory)\b/i.test(q))score++
     if(row.payload.source==='Report'&&/\b(report|lab|results?)\b/i.test(q))score++
     return {row,score}
   }).filter(x=>x.score).sort((a,b)=>b.score-a.score).slice(0,4).map(x=>x.row)
 }
 function store(){
   const current=SavedChat.owned(),sb=CLOUD.sb,user_id=CLOUD.uid
   async function run(query){
     if(!current())throw Error()
     const {data,error}=await query
     if(error||!current())throw Error()
     return data
   }
   async function load(){
     const books=(await run(sb.from('conversations').select('id,title').eq('user_id',user_id).eq('title',title))).filter(container)
     if(!books.length)return {rows:[]}
     const rows=await run(sb.from('messages').select('id,created_at,payload').eq('user_id',user_id)
       .in('conversation_id',books.map(r=>r.id)).eq('payload->>type',type).order('created_at',{ascending:false}))
     return {book:books[0].id,rows:rows.filter(({payload:p})=>p?.approved===true&&typeof p.text==='string'&&typeof p.source==='string')}
   }
   async function save(book,source,text){
     if(!historyOn())throw Error()
     if(!book){
       book='d0c71ae0-'+crypto.randomUUID().slice(9)
       await run(sb.from('conversations').insert({user_id,id:book,title}))
     }
     await run(sb.from('messages').insert({user_id,conversation_id:book,role:'user',content:'Private memory',
       payload:{type,approved:true,source,text}}))
   }
   async function remove(id){
     const deleted=await run(sb.from('messages').delete().eq('user_id',user_id).eq('id',id).eq('payload->>type',type).select('id'))
     if(deleted.length!==1)throw Error()
   }
   return {current,load,save,remove}
 }
 function dialog(heading){
   const d=document.createElement('dialog')
   d.className='memory-dialog'
   d.setAttribute('aria-label',heading)
   d.innerHTML='<header><strong></strong><button type="button">Close</button></header><p role="status">Loading…</p><main></main>'
   d.querySelector('strong').textContent=heading
   d.onclick=e=>e.stopPropagation()
   d.querySelector('button').onclick=()=>d.close()
   document.body.append(d);d.showModal()
   d.addEventListener('close',()=>d.remove())
   return {d,main:d.querySelector('main'),status:d.querySelector('p')}
 }
 function entry(row){
   const el=document.createElement('article')
   el.innerHTML='<small></small><p></p>'
   el.querySelector('small').textContent=row.payload.source+' · Saved '+new Date(row.created_at).toLocaleDateString()
   el.querySelector('p').textContent=row.payload.text
   return el
 }
 async function manage(context,topic='',suggestion=null){
   const db=store()
   if(!db.current())return
   const {d,main,status}=dialog('Cross-chat memory')
   async function refresh(note=''){
     main.replaceChildren()
     try{
       const {book,rows}=await db.load()
       if(!d.open)return
       status.textContent=note||'Only details you choose are saved. Review matches before sharing them in another chat.'
       main.innerHTML=`<section><select aria-label="Detail to remember"></select>
       <textarea aria-label="Memory text" maxlength="400" rows="3" placeholder="Add a detail to remember"></textarea>
       <p>Keep this separate copy in your account until deleted, even if the source changes or is deleted. Avoid names and IDs.</p>
       <label><input type="checkbox"> Allow this detail to be suggested in general and 3D chats</label>
       <button class="mem-save" disabled>Remember detail</button></section>
       <h3>Remembered details</h3><p>Deleting a detail stops future suggestions. Existing chats and reports keep their own copies.</p>`
       const find=s=>main.querySelector(s),select=find('select'),input=find('textarea'),check=find('input'),save=find('button')
       const source=topic?'3D · '+topic:'General chat'
       const options=[['New note','',source]]
       if(topic)options.push(['Selected structure',topic,source])
       const last=context.turns.at(-1)
       if(last)options.push(['My last question',last[0],source])
       for(const field of context.snapshot()?.extra.report?.fields||[])if(field.length<=400)options.push(['Report · '+field.split(' = ')[0],field,'Report'])
       options.forEach(([label],i)=>select.add(new Option(label,String(i))))
       const validate=()=>{save.disabled=!check.checked||!input.value.trim()||input.value.length>400}
       select.onchange=()=>{input.value=options[select.selectedIndex][1];input.readOnly=options[select.selectedIndex][2]==='Report';check.checked=false;validate()}
       if(suggestion){
         options.push(['Suggested detail',suggestion.text,suggestion.report?'Report':source])
         select.add(new Option('Suggested detail',String(options.length-1)))
         select.selectedIndex=options.length-1
         select.onchange()
         status.textContent='Check this suggested detail before saving. It is not a verified finding.'
       }
       input.oninput=()=>{check.checked=false;validate()}
       check.onchange=validate
       if(!historyOn()){
         find('section').innerHTML='<p>Memory is paused. Enable chat history to add and use details.</p><button>Enable chat history</button>'
         find('button').onclick=async()=>{if(await SavedChat.askConsent())refresh()}
       }
       if(historyOn()){
         Semantic.settings(main)
         if(!suggestion)main.prepend(find('.meaning'))
       }
       save.onclick=async()=>{
         if(save.disabled||!db.current())return
         save.disabled=true
         try{
           await db.save(book,options[select.selectedIndex][2],input.value.trim())
           if(suggestion){Semantic.forget(context);suggestion=null}
           await refresh('Detail remembered.')
         }catch{status.textContent='Could not confirm saving. Close and reopen to check.';d.scrollTop=0}
       }
       if(!rows.length)find('h3').textContent='No remembered details yet'
       for(const row of rows){
         const el=entry(row),del=document.createElement('button')
         del.textContent='Delete'
         del.onclick=async()=>{
           if(del.textContent==='Delete'){del.textContent='Confirm deletion';return}
           del.disabled=true
           try{await db.remove(row.id);await refresh('Detail deleted.')}
           catch{del.disabled=false;del.textContent='Retry deletion'}
         }
         el.append(del);main.append(el)
       }
       d.scrollTop=0
     }catch{status.textContent='Could not load memory. Reopen to retry.'}
   }
   await refresh()
   return new Promise(resolve=>{if(!d.open)resolve();else d.addEventListener('close',resolve)})
 }
 async function review(q,topic='',context,signal){
   if(!historyOn())return {}
   const db=store()
   let rows,all,offer
   try{all=(await db.load()).rows;rows=matches(all,q,topic)}
   catch{if(db.current())toast('Memory unavailable. Continuing without it.');return db.current()?{}:null}
   if(!db.current()||!historyOn())return null
   if(signal?.aborted)return null
   if(context&&Semantic.enabled()){
     try{
       const found=await Semantic.find(all,q,topic,context,rows,signal)
       if(!found)return null
       rows=found.rows;offer=found.offer
     }catch{if(db.current())toast('Smart suggestions unavailable. Using basic matches.')}
   }
   if(!db.current()||!historyOn())return null
   if(signal?.aborted)return null
   if(!rows.length)return {offer}
   const {d,main,status}=dialog('Use remembered details?')
   status.textContent='Choose what the answer model may use for this question. Older details may have changed. Replies may repeat them in this chat and its saved history.'
   const selected=new Set()
   const use=document.createElement('button'),skip=document.createElement('button')
   for(const row of rows){
     const el=entry(row),label=document.createElement('label')
     label.innerHTML='<input type="checkbox"> Include this detail'
     label.firstChild.onchange=e=>{
       if(e.target.checked)selected.add(row)
       else selected.delete(row)
       use.disabled=!selected.size
     }
     el.append(label);main.append(el)
   }
   use.textContent='Share selected';use.className='mem-use';use.disabled=true
   skip.textContent='Continue without memory';skip.className='mem-skip'
   main.append(use,skip)
   let answer=null
   skip.onclick=()=>{answer={offer};d.close()}
   use.onclick=async()=>{
     use.disabled=true
     const picked=[...selected]
     try{
       const fresh=(await db.load()).rows
       if(!d.open||!historyOn()||!picked.every(x=>fresh.some(y=>x.id===y.id&&JSON.stringify(x.payload)===JSON.stringify(y.payload))))throw Error()
       answer={offer,memory:{consent:true,items:picked.map(({payload:{source,text},created_at})=>({source,text,saved:created_at.slice(0,10)}))}}
       d.close()
     }catch{status.textContent='Memory changed or unavailable. Continue without it or close and retry.';d.scrollTop=0}
   }
   return new Promise(resolve=>d.onclose=()=>resolve(db.current()&&historyOn()?answer:null))
 }
 return {manage,review,container,matches}
})()
