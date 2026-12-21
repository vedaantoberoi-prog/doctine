// Only user-approved context goes to the staging education panel.
export function openGuide(topic,resume=null) {
  const panel=document.createElement('dialog')
  panel.id='atlas-guide'
  panel.setAttribute('aria-labelledby','atlas-title')
  panel.innerHTML=`<header><span>Doctine AI · Anatomy</span><button aria-label="Close anatomy guide" type="button">×</button></header>
  <h2 id="atlas-title"></h2>
  <p class="ag-note">Cloudflare AI receives this organ, your question and conversation history. Long chats use relevant excerpts.</p>
  <div class="ag-history">
   <div><button type="button" class="ag-enable" hidden>Save chats</button><button type="button" class="ag-saved" hidden>Saved chats</button></div>
   <small role="status"></small>
   <details hidden><summary>Saved conversation</summary><article></article></details>
  </div>
  <div class="smart-slot"></div><div class="ctx-controls"><span></span><button type="button" class="mem-open" hidden>Memory</button><button type="button" class="ctx-choose">Use report</button><button type="button" class="ctx-reset">Forget</button></div>
  <details class="ctx-log" hidden><summary>Recent conversation</summary><div></div></details>
  <form class="ag-form"><label for="ag-input">Ask about this structure</label>
  <div><input id="ag-input" placeholder="Type your question…" maxlength="600" autocomplete="off" required><button type="submit">Ask</button></div></form>
  <div class="ag-options" role="group" aria-label="Anatomy questions"></div>
  <section aria-live="polite" aria-atomic="true" hidden><p></p><small></small><a hidden target="_blank" rel="noopener noreferrer"></a></section>
  <footer>Built with Llama 3.3 · For learning only. AI can make mistakes. This does not interpret your scans or records.</footer>
  <button type="button" class="ag-back">Back to the 3D model</button>`
  const $=s=>panel.querySelector(s)
  $('h2').textContent=topic
  const output=$('section'),text=$('section p'),meta=$('small')
  const link=$('section a')
  const reference=/kidney/i.test(topic)?['NIDDK','https://www.niddk.nih.gov/health-information/kidney-disease/kidneys-how-they-work']:
    /^heart( wall)?$/i.test(topic)?['Cleveland Clinic','https://my.clevelandclinic.org/health/body/21704-heart']:
    /lung/i.test(topic)?['Cleveland Clinic','https://my.clevelandclinic.org/health/body/8960-lungs']:null
  if(reference){
    link.textContent='Read more at '+reference[0]+' ↗'
    link.href=reference[1]
    link.hidden=false
  }
  let active
  const context=window.DoctineContext.session(panel)
  $('.mem-open').hidden=!SavedChat.owned()()
  $('.mem-open').onclick=()=>CrossMemory.manage(context,topic).then(update)
  const archive=window.SavedChat.anatomy(panel,topic,context,resume)
  function update(){
    $('.smart-slot').innerHTML=Semantic.show(context)
    if($('.smart-review')){
      $('.smart-review').onclick=()=>CrossMemory.manage(context,topic,Semantic.get(context)).then(update)
      $('.smart-hide').onclick=()=>{Semantic.forget(context);update()}
    }
    const turns=context.turns
    $('.ctx-controls span').textContent=context.attached?context.label:turns.length+' exchanges'
    $('.ctx-choose').textContent=context.attached?'Change':'Use report'
    $('.ctx-reset').textContent=context.attached?'Remove':'Forget'
    $('.ctx-log').hidden=!turns.length||((!context.attached||context.saving)&&!$('.ag-history details').hidden)
    $('.ctx-log div').replaceChildren()
    for(const [q,a] of turns){
      const row=document.createElement('p')
      row.textContent=q+'\n'+a
      $('.ctx-log div').append(row)
    }
  }
  function resetPanel(){
    active?.abort();active=null;output.hidden=true;$('#ag-input').value='';archive.reset();update()
  }
  $('.ctx-reset').onclick=()=>{context.clear();resetPanel()}
  $('.ctx-choose').onclick=()=>context.choose(resetPanel)
  update()
  const answers=new Map()
  async function ask(question,button){
    active?.abort()
    const controller=active=new AbortController()
    let timer
    for(const b of panel.querySelectorAll('.ag-options button'))b.setAttribute('aria-pressed',String(b===button))
    output.hidden=false
    output.setAttribute('aria-busy','true')
    text.textContent='Preparing an explanation…'
    meta.textContent=''
    button.disabled=true
    try {
      const prompt=typeof question==='string'?question:button.textContent
      const remembered=await CrossMemory.review(prompt,topic,context,controller.signal)
      if(active!==controller||!panel.open||!context.valid())return
      if(!remembered){output.hidden=true;return}
      timer=setTimeout(()=>controller.abort(),30000)
      const snapshot=context.snapshot(prompt)
      if(!snapshot){update();throw Error('changed')}
      if(snapshot.extra.report||remembered.memory)question=prompt
      const custom=typeof question==='string'
      let data=custom?null:answers.get(question)
      if(!data){
        const auth=remembered.memory?await authHeaders():{}
        if(controller.signal.aborted||!panel.open||!context.valid())return
        const r=await fetch('/api/atlas',{method:'POST',credentials:'omit',referrerPolicy:'origin',
          signal:controller.signal,headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({topic,question,...(custom?snapshot.extra:{}),...remembered})})
        if(!r.ok)throw Error(r.status===429?'limit':remembered.memory&&[401,403].includes(r.status)?'permission':'unavailable')
        data=await r.json()
        if(data.topic!==topic||(!custom&&data.question!==question)||!data.answer)throw Error('invalid')
        if(!custom)answers.set(question,data)
      }
      if(active!==controller||!panel.open||!context.valid())return
      if(data.kind!=='rule'){
        if(!snapshot.remember(prompt,data.answer)){update();throw Error('changed')}
        remembered.offer?.()
        $('#ag-input').value=''
        update()
      }
      text.textContent=data.answer
      meta.textContent=data.kind==='rule'?'Doctine safety guidance':(data.cached?'Saved AI explanation':'AI-generated explanation')+' · Unreviewed'
      if(data.kind!=='rule'&&(!snapshot.extra.report||snapshot.archive)){
        const controls=[...panel.querySelectorAll('.ag-form input,.ag-form button,.ag-options button,.ctx-controls button,.ag-enable')]
        controls.forEach(el=>el.disabled=true)
        try{await archive.save(prompt,data.answer,snapshot.archive)}finally{controls.forEach(el=>el.disabled=false)}
        update()
      }
    } catch(e){
      if(active!==controller||!panel.open||!context.valid())return
      text.textContent=e.message==='permission'?'Memory access changed. Check your sign-in and chat history setting or continue without memory.':e.message==='changed'?'Context changed. Select your report again.':e.message==='limit'?'The free AI limit was reached. Try again later.':'No answer was returned. Tap a question to retry.'
    } finally {
      clearTimeout(timer)
      button.disabled=false
      if(active===controller){
        output.setAttribute('aria-busy','false')
        if(output.getBoundingClientRect().bottom>panel.getBoundingClientRect().bottom)output.scrollIntoView({block:'nearest'})
      }
    }
  }
  ;['What does it do?','Where is it?','How does it connect?','What is it made of?'].forEach((label,i)=>{
    const b=document.createElement('button')
    b.type='button'
    b.textContent=label
    b.setAttribute('aria-pressed','false')
    b.onclick=()=>ask(i,b)
    $('.ag-options').append(b)
  })
  $('.ag-form').onsubmit=e=>{
    e.preventDefault()
    e.stopPropagation()
    const q=$('#ag-input').value.trim()
    if(!q)return
    $('#ag-input').blur()
    ask(q,$('.ag-form button'))
  }
  panel.onclick=e=>e.stopPropagation()
  $('header button').onclick=$('.ag-back').onclick=()=>panel.close()
  $('#ag-input').oninput=()=>{
    if(active){active.abort();active=null}
    output.hidden=true
  }
  panel.onclose=()=>{active?.abort();active=null;panel.remove()}
  document.body.append(panel)
  panel.showModal()
}
