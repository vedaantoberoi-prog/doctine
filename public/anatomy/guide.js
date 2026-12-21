// Staging education panel. The request has no access to the patient chat context.
export function openGuide(topic) {
  const panel=document.createElement('dialog')
  panel.id='atlas-guide'
  panel.setAttribute('aria-labelledby','atlas-title')
  panel.innerHTML=`<header><span>Doctine AI · Anatomy</span><button aria-label="Close anatomy guide" type="button">×</button></header>
  <h2 id="atlas-title"></h2>
  <p class="ag-note">Cloudflare AI receives this structure and your question. Leave out personal information.</p>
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
  const answers=new Map()
  async function ask(question,button){
    active?.abort()
    const controller=active=new AbortController()
    const timer=setTimeout(()=>controller.abort(),30000)
    for(const b of panel.querySelectorAll('.ag-options button'))b.setAttribute('aria-pressed',String(b===button))
    output.hidden=false
    output.setAttribute('aria-busy','true')
    text.textContent='Preparing an explanation…'
    meta.textContent=''
    button.disabled=true
    try {
      const custom=typeof question==='string'
      let data=custom?null:answers.get(question)
      if(!data){
        const r=await fetch('/api/atlas',{method:'POST',credentials:'omit',referrerPolicy:'origin',
          signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({topic,question})})
        if(!r.ok)throw Error(r.status===429?'limit':'unavailable')
        data=await r.json()
        if(data.topic!==topic||(!custom&&data.question!==question)||!data.answer)throw Error('invalid')
        if(!custom)answers.set(question,data)
      }
      if(active!==controller)return
      text.textContent=data.answer
      meta.textContent=data.kind==='rule'?'Doctine safety guidance':(data.cached?'Saved AI explanation':'AI-generated explanation')+' · Unreviewed'
    } catch(e){
      if(active!==controller)return
      text.textContent=e.message==='limit'?'The free AI limit was reached. Try again later.':'No answer was returned. Tap a question to retry.'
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
  panel.onclose=()=>{active?.abort();panel.remove()}
  document.body.append(panel)
  panel.showModal()
}
