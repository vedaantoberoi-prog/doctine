const Findings=(()=>{

 // Keep sections intact, including qualifiers and negative findings.
 function extract(pages){
  const rows=[]
  let section=''
  pages.forEach((page,i)=>{
   let row
   for(let line of page.split(/\r?\n/)){
    const match=line.trim().match(/^(findings?|impression|conclusion|interpretation|history|clinical history|indication|technique|comparison|recommendations?|signed by|electronically signed|addendum)\s*(?:[:–-]\s*|$)/i)
    if(match){
     section=/^(find|impress|concl|interp)/i.test(match[1])?match[1]:''
     line=line.trim().slice(match[0].length)
     row=null
    }
    if(!section||!line.trim())continue
    if(!row){row={k:`${section} · p${i+1}`,v:''};rows.push(row)}
    row.v+=(row.v?' ':'')+line.trim()
   }
  })
  return rows
 }
 const kidneys=['Left kidney','Right kidney']
 function related(key,names){
  if(/^(alt|sgpt|alanine transaminase|alanine aminotransferase|ggt)\b/i.test(key))return ['Liver']
  if(/^(egfr|estimated glomerular filtration rate|(?:serum )?creatinine(?:, serum)?)\s*(?:\(|$)/i.test(key))return kidneys
  if(/^(lvef|left ventricular ejection fraction|ejection fraction)\b/i.test(key))return ['Heart wall']
  if(/^(fev1|fvc|fev₁)\b/i.test(key))return names.filter(n=>n.endsWith(' lung'))
  return []
 }
 function mentions(text,names){
  const words=' '+text.toLowerCase().replace(/[^a-z0-9]+/g,' ')+' '
  const has=s=>words.includes(' '+s.toLowerCase().replace(/[^a-z0-9]+/g,' ')+' ')
  const found=new Set(names.filter(has))
  if(/\b(heart|cardiac|myocardial|myocardium|left ventricle|right ventricle)\b/.test(words))found.add('Heart wall')
  if(has('hepatic')&&!has('hepatic artery')&&!has('hepatic vein'))found.add('Liver')
  if(has('pancreatic'))found.add('Pancreas')
  if(has('splenic'))found.add('Spleen')
  for(const side of ['left','right']){
   if(has(side+' ocular'))found.add(side==='left'?'Left eye':'Right eye')
   if(has(side+' renal')||has('both kidneys')||has('bilateral renal')||has('bilateral kidneys'))found.add(side==='left'?kidneys[0]:kidneys[1])
   for(const n of names.filter(x=>x.endsWith(side+' lung'))){
    const part=n.split(' ')[0].toLowerCase()
    if(has(side+' '+part+' lobe')||has(side[0]+part[0]+'l')||has('both lungs')||has('bilateral lungs')||
       has(side+' lung')&&!['upper','middle','lower'].some(p=>has(p+' lobe of '+side+' lung')))found.add(n)
   }
  }
  return [...found].filter(n=>names.includes(n))
 }
 const eligible=r=>!r.fields?.['Body structure']&&(!r.scan||r.checked)
 function index(records,names){
  const byName=new Map(),other=[],all=[]
  for(const r of [...records].sort((a,b)=>String(b.date).localeCompare(String(a.date)))){
   if(!eligible(r))continue
   for(const [key,value] of Object.entries(r.fields||{})){
    if(!String(value).trim())continue
    let targets=[],kind='Report text'
    if(key.startsWith('3D · ')){
     const name=names.find(n=>n===key.slice(5).replace(/ \(\d+\)$/,''))
     if(name){targets=[name];kind='Linked by you'}
    }else if((targets=related(key,names)).length)kind='Related test'
    else if(/^(findings?|impression|conclusion|interpretation|diagnosis|description|report)\b/i.test(key)||r.cat==='Imaging')targets=mentions(key+' '+value,names)
    else if(r.cat!=='Lab report')continue
    const item={r,key,value,kind,targets}
    all.push(item)
    if(!targets.length)other.push(item)
    for(const name of targets){
     if(!byName.has(name))byName.set(name,[])
     byName.get(name).push(item)
    }
   }
  }
  return {byName,other,all}
 }
 function panel(map,name,group,source){
  const {byName,other,all}=map
  const details=items=>items.map(({r,key,value,kind})=>`<article><small>${esc(r.date||'Undated')} · ${kind}</small><strong>${esc(key)}</strong><p>${esc(value)}</p><button data-op="record" data-id="${esc(r.id)}">${esc(r.title)} ↗</button></article>`).join('')
  if(name)return byName.has(name)?`<div class="af">${details(byName.get(name))}</div>`:''
  const links=[...byName].filter(([n])=>group(n))
  if(!links.length&&!other.length&&!source)return ''
  const fromSource=x=>String(x.r.id)===source
  links.sort((a,b)=>Number(b[1].some(fromSource))-Number(a[1].some(fromSource)))
  const local=source?all.filter(fromSource):[]
  return `<div class="af"><small>${S.sample?'SAMPLE':'MY'} REPORT MAP</small>
   <p><b>Blue</b> · Mention or related test<br><em>Amber</em> · Your links and notes<br>Includes normal results. Colour does not indicate disease.</p>
   ${links.map(([n,items])=>`<button data-op="region" data-name="${esc(n)}">${esc(n)} · ${items.length} ${items.some(fromSource)?'↗':''}</button>`).join(' ')}
   ${source&&!local.length?`<p>No mapped results for this document. Use Link finding on the record to add one.</p>`:""}${local.length?`<details open><summary>${esc(local[0].r.title)}</summary>${details(local)}</details>`:''}
   ${other.length?`<details><summary>Bloodwork &amp; unplaced results · ${other.length}</summary>${details(other)}</details>`:''}</div>`
 }

 function card(r){
  if(!eligible(r))return r.scan&&!r.checked?'<p>Check details to include this report in your body map.</p>':''
  return `<div class="af-actions"><button class="btn" data-bm="anatomy" data-source="${esc(r.id)}">View on body</button>
   <button class="btn" data-bm="map" data-source="${esc(r.id)}">Link finding</button></div>`
 }
 async function link(id){
  const r=S.reports.find(x=>String(x.id)===id)
  if(!r||!eligible(r))return
  const d=document.createElement('dialog')
  d.id='af-link'
  d.innerHTML=`<button class="btn" style="float:right">Cancel</button><h2>Link a finding</h2>
   <p>${esc(r.title)}</p><p>Copy the wording from the report. Check left and right from the patient’s perspective. The model cannot read scan pixels.</p>
   <label>Search anatomy<input class="inp" type="search" placeholder="Try left tibia"></label>
   <label>Structure<select class="inp" size="4"></select></label>
   <label>Finding<textarea class="inp" maxlength="2000" rows="4"></textarea></label>
   <p>Edit details on this report to correct or remove a link.</p><button class="btn pri" disabled>Save link</button>`
  document.body.append(d)
  d.onclose=()=>d.remove()
  d.querySelector('button').onclick=()=>d.close()
  d.showModal()
  try{
   const names=await (await fetch('anatomy/names.json')).json()
   const q=d.querySelector('input'),s=d.querySelector('select'),v=d.querySelector('textarea'),b=d.querySelector('.pri')
   const check=()=>b.disabled=!s.value||!v.value.trim()
   s.onchange=v.oninput=check
   q.oninput=()=>{
    const words=q.value.toLowerCase().trim().split(/\s+/)
    s.replaceChildren(...names.filter(n=>words.every(w=>n.toLowerCase().includes(w))).sort().map(n=>new Option(n,n)))
    s.selectedIndex=-1
    check()
   }
   q.oninput()
   b.onclick=()=>{
    if(!S.reports.includes(r)||!names.includes(s.value)||!v.value.trim())return
    const base='3D · '+s.value
    let k=base,i=2
    while(k in r.fields)k=base+' ('+i+++')'
    r.fields[k]=v.value.trim()
    d.close();render();toast('Finding linked to '+s.value)
   }
  }catch{d.close();toast('Anatomy list unavailable. Please retry.')}
 }
 return {extract,index,panel,card,link}

})();
