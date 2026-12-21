// Preview only. Never persist report selections or put them in shared caches.
window.DoctineContext=(()=>{
 const sessions=new WeakMap()
 function fields(r){
   return Object.entries(r.fields||{}).filter(([k,v])=>k && v!=null && String(v).trim() &&
     !/^(?:patient|name|full name|phone|email|address|id|patient id|dob|mrn|date of birth|mobile|aadhaar)\b/i.test(k))
     .map(([k,v])=>k+' = '+String(v)).filter(t=>t.length<=1200)
 }
 function session(key){
   const owner=S,uid=CLOUD.uid,identity=owner.email
   const previous=sessions.get(key)
   if(previous?.valid())return previous
   let history=[],source=null,chosen=[],revision=0
   const valid=()=>owner===S && identity===S.email && uid===CLOUD.uid
   const clear=()=>{history=[];source=null;chosen=[];revision++}
   function current(){
     if(!valid())return false
     if(!source)return true
     const list=fields(source)
     return (S.reports.includes(source)||source.attachment===S.chatDoc&&!!S.chatDoc) && chosen.every(s=>list.includes(s))
   }
   function snapshot(){
     if(!current()){clear();return null}
     const version=revision
     return {
       label:source?.title||'',
       extra:{...(history.length?{history:history.slice()}:{}),...(source?{report:{consent:true,fields:chosen.slice()}}:{})},
       remember(q,a){
         if(version!==revision||!current())return false
         history=[...history.slice(-3),[q.slice(0,600),a.slice(0,900)]]
         return true
       }
     }
   }
   function choose(onChange,target=null){
     if(!valid())return
     const reports=S.reports.filter(r=>fields(r).length)
     if(target?.attachment&&fields(target).length)reports.unshift(target)
     const dialog=document.createElement('dialog')
     dialog.id='ctx-picker'
     dialog.setAttribute('aria-labelledby','ctx-heading')
     dialog.innerHTML=`<h2 id="ctx-heading">Share report details</h2>
      <p>Only checked fields, your question and up to four recent exchanges in this report conversation go to Cloudflare Workers AI. No original files or profile are sent.</p>
      <label>Saved report<select aria-label="Saved report"></select></label>
      <fieldset><legend>Choose fields to share</legend></fieldset>
      <p class="ctx-count" role="status"></p>
      <p>Check values against the original. Leave out identifiers. AI explanations may be wrong. Changing reports resets AI memory.</p>
      <div><button type="button" class="ctx-cancel">Cancel</button><button type="button" class="ctx-allow" disabled>Share in this chat</button></div>`
     const find=s=>dialog.querySelector(s)
     const select=find('select'),list=find('fieldset'),allow=find('.ctx-allow')
     select.add(new Option('Select one report',''))
     reports.forEach((r,i)=>select.add(new Option([r.title,r.date].filter(Boolean).join(' · '),String(i))))
     const selected=()=>Array.from(list.querySelectorAll('input:checked'),b=>b.value)
     function count(){
       const items=selected(),length=items.join('\n').length
       allow.disabled=!items.length||items.length>12||length>3000
       find('.ctx-count').textContent=reports.length?items.length+' of 12 fields · '+length+' of 3,000 characters':'No saved reports with readable fields. Add a report in Records first.'
     }
     select.onchange=()=>{
       list.querySelectorAll('label').forEach(l=>l.remove())
       const r=reports[select.value]
       if(r)for(const value of fields(r)){
         const row=document.createElement('label'),box=document.createElement('input')
         box.type='checkbox';box.value=value;box.onchange=count
         row.append(box,document.createTextNode(value));list.append(row)
       }
       count()
     }
     if(target&&reports.includes(target))select.value=String(reports.indexOf(target))
     select.onchange()
     allow.onclick=()=>{
       if(allow.disabled||!valid())return
       clear();source=reports[select.value];chosen=selected()
       if(!current()){clear();dialog.close();return}
       dialog.close();onChange()
     }
     find('.ctx-cancel').onclick=()=>dialog.close()
     dialog.onclick=e=>e.stopPropagation()
     dialog.onclose=()=>dialog.remove()
     document.body.append(dialog);dialog.showModal()
   }
   const value={valid,choose,snapshot,clear,get attached(){return !!source},get label(){return source?[source.title,source.date].filter(Boolean).join(' · '):''},get turns(){return history.slice()}}
   sessions.set(key,value)
   return value
 }
 return {session}
})()
