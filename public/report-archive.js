// A report snapshot has no file, patient identifier, record ID or sharing permission.
window.ReportArchive=(()=>{
 function valid(snapshot){
   return snapshot?.v===1&&snapshot.savedByChoice===true&&Array.isArray(snapshot.fields)&&
     snapshot.fields.length>0&&snapshot.fields.length<=12&&snapshot.fields.every(s=>typeof s==='string'&&s.trim()&&s.length<=1200)&&
     snapshot.fields.join('\n').length<=3000
 }
 function option(container){
   const row=document.createElement('div')
   row.className='report-opt'
   row.innerHTML=`<label><input type="checkbox"> Save this report chat to my account</label>
     <p>Save the selected values, new questions and replies until I delete the chat. This copy stays even if the original changes or is removed. No original file is saved here.</p>
     <button type="button">Enable chat history first</button>`
   container.before(row)
   const check=row.querySelector('input'),button=row.querySelector('button')
   function sync(){
     check.disabled=!historyOn();check.checked=false
     button.hidden=!S.cloud||!!historyOn()
     if(!S.cloud)row.hidden=true
   }
   sync()
   button.onclick=async()=>{await SavedChat.askConsent();sync()}
   return check
 }
 function review(snapshot){
   if(!valid(snapshot))return Promise.resolve(null)
   const current=SavedChat.owned()
   return new Promise(resolve=>{
     const dialog=document.createElement('dialog')
     dialog.id='ctx-picker'
     dialog.setAttribute('aria-label','Saved report conversation')
     dialog.innerHTML=`<h2 id="ctx-heading">Reopen report chat</h2>
       <p>These values were saved with this conversation. They may differ from your latest report.</p>
       <article></article>
       <p>Continuing shares these values and relevant chat history with Cloudflare Workers AI when you ask a question. You can remove them at any time.</p>
       <footer><button class="ctx-cancel">Cancel</button><button class="ctx-allow">Continue with these fields</button></footer>`
     dialog.querySelector('article').textContent=snapshot.fields.join('\n')
     const check=option(dialog.querySelector('footer'))
     let approved=null
     dialog.onclick=e=>e.stopPropagation()
     dialog.querySelector('.ctx-cancel').onclick=()=>dialog.close()
     dialog.querySelector('.ctx-allow').onclick=()=>{
       approved={fields:snapshot.fields.slice(),save:!!historyOn()&&check.checked}
       dialog.close()
     }
     dialog.onclose=()=>{dialog.remove();resolve(current()?approved:null)}
     document.body.append(dialog);dialog.showModal()
   })
 }
 return {valid,option,review}
})()
