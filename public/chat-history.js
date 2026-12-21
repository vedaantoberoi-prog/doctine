// Shared opt-in for signed-in users. No guest history or device-local transcript.
window.SavedChat=(()=>{
 const owned=()=>{
   const uid=CLOUD.uid,epoch=CLOUD.epoch
   return ()=>!!uid && S.cloud && uid===CLOUD.uid && epoch===CLOUD.epoch
 }
 function askConsent(){
   if(!S.cloud||!CLOUD.uid)return Promise.resolve(false)
   if(historyOn())return Promise.resolve(true)
   const current=owned()
   return new Promise(resolve=>{
     const d=document.createElement('dialog')
     d.id='history-choice'
     d.setAttribute('aria-labelledby','history-heading')
     d.innerHTML=`<h2 id="history-heading">Remember future chats?</h2>
       <p>Save new questions and replies in your Doctine account, including the structure selected in 3D. Anything you type can include sensitive information.</p>
       <p>When you continue a chat, Cloudflare Workers AI receives your next question with conversation history. Long chats use relevant excerpts. Saving a report chat needs separate permission.</p>
       <p>Turn saving off in Settings at any time. Saved chats remain until you delete them.</p>
       <div role="status"></div><button class="btn pri" id="save-yes">Enable chat history</button> <button class="btn" id="save-no">Keep temporary</button>`
     d.onclick=e=>e.stopPropagation()
     d.onclose=()=>{d.remove();resolve(current()&&!!historyOn())}
     const yes=d.querySelector('#save-yes'),no=d.querySelector('#save-no')
     no.onclick=()=>d.close()
     d.oncancel=e=>{if(yes.disabled)e.preventDefault()}
     yes.onclick=async()=>{
       yes.disabled=no.disabled=true
       try{
         const {error}=await CLOUD.sb.from('consents').upsert([{user_id:CLOUD.uid,kind:'chat_history',granted:true}])
         if(!current())return d.close()
         if(error)throw error
         S.consent.history=true
         persist()
         d.close()
       }catch{
         d.querySelector('[role=status]').textContent='Saving is still off. Please try again.'
         yes.disabled=no.disabled=false
       }
     }
     document.body.append(d);d.showModal()
   })
 }
 function anatomy(panel,topic,context,resume){
   const current=owned(),bar=panel.querySelector('.ag-history'),status=bar.querySelector('small')
   const enable=bar.querySelector('.ag-enable'),saved=bar.querySelector('.ag-saved')
   const transcript=bar.querySelector('details'),rows=bar.querySelector('article')
   let id=resume?.id||null,pending=false
   function renderTurns(pairs){
     for(const [q,a] of pairs){
       const title=document.createElement('strong'),text=document.createElement('p')
       title.textContent=q;text.textContent=a;rows.append(title,text)
     }
     transcript.hidden=!rows.childElementCount
   }
   if(resume){
     renderTurns(resume.pairs)
     if(resume.report)context.restore(resume.report)
     if(historyOn()||resume.report){
       const memory=context.snapshot()
       for(const [q,a] of resume.pairs)memory.remember(q,a)
     }
     transcript.open=true
     rows.scrollTop=rows.scrollHeight
   }
   function update(note){
     enable.hidden=!current()||!!historyOn()
     saved.hidden=!current()
     saved.disabled=pending
     status.textContent=note||(context.attached&&!context.saving?'Report conversation · not saved':!current()?'Temporary · sign in to save':historyOn()?(id?'Saved to your account':'Saving is on for new messages'):'Temporary · saving is off')
   }
   enable.onclick=async()=>{await askConsent();update()}
   saved.onclick=()=>{
     if(!current()||pending)return
     panel.close()
     document.querySelector('#ax-dialog')?.close()
     go('chat');loadHistoryList()
   }
   function reset(){
     id=null;rows.replaceChildren();transcript.hidden=true;transcript.open=false;update()
   }
   async function save(question,answer,reportSnapshot){
     if(!current()||!historyOn()||(context.attached&&(!context.saving||!reportSnapshot))||pending)return
     const sb=CLOUD.sb,user_id=CLOUD.uid
     pending=true;update('Saving…')
     try{
       if(!id){
         const {data,error}=await sb.from('conversations').insert({
           user_id,title:('3D · '+topic+' · '+(reportSnapshot?'Report chat · '+new Date().toLocaleDateString():question)).slice(0,116)
         }).select('id').single()
         if(error||!data)throw Error()
         id=data.id
       }
       if(!current()||!historyOn())return
       const {error}=await sb.from('messages').insert([
         {user_id,conversation_id:id,role:'user',content:question},
         {user_id,conversation_id:id,role:'assistant',content:answer,
           payload:{kind:'workers',atlasTopic:topic,reply:answer,...(reportSnapshot?{reportSnapshot}:{})}}
       ])
       if(error)throw error
       if(current()&&historyOn())renderTurns([[question,answer]])
     }catch{
       pending=false
       if(current())update('This turn was not saved. Check your connection and history setting.')
       return
     }finally{pending=false}
     if(current())update()
   }
   update()
   return {reset,save,update}
 }
 return {askConsent,anatomy,owned}
})()
