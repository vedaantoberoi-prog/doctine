const Bio=(()=>{
const groups={
 Hormones:['HbA1c','eAG (blood)','Testosterone','Insulin','DHEA-S'],
 Respiratory:['FEV1','FVC','SpO₂'],
 Circulatory:['LVEF','Heart rate','Systolic','Diastolic','Hemoglobin','LDL cholesterol','HDL'],
 Immune:['WBC','Platelets','CRP','Neutrophils','Lymphocytes'],
 Digestive:['ALT','AST','Bilirubin','Albumin','GGT'],
 Urinary:['Creatinine','eGFR','Urea','Urine protein','Urine pH']
};
const examples={
 LVEF:['%',57,58,56,59,58,60],FEV1:['L',2.7,2.75,2.83,2.8,2.87,2.91],FVC:['L',3.4,3.45,3.5,3.48,3.56,3.58],
 HbA1c:['%',5.4,5.6,5.5,5.7,5.8,5.9],
 'eAG (blood)':['mg/dL',108,114,111,117,120,123],
 Testosterone:['ng/dL',28,32,31,29,35,38],
 Insulin:['µIU/mL',12.3,13.5,11.4,14.2,15.4,20.5],
 'DHEA-S':['µg/dL',126,115,122,106,109.7,97.5],
 Hemoglobin:['g/dL',12.7,12.3,12.8,12,11.9,11.4],
 WBC:['10^3/uL',7.1,6.3,6.8,7.4,6.5,6.8],Platelets:['10^3/uL',223,214,256,233,218,248],
 CRP:['mg/L',2.1,2.8,1.5,1.3,2,1.6],Neutrophils:['%',49,57,54,61,52,55],Lymphocytes:['%',32,31,34,35,33,34],
 ALT:['U/L',28,26,22,26,23,24],AST:['U/L',29,32,28,30,26,25],Bilirubin:['mg/dL',0.8,0.7,0.6,0.9,0.6,0.7],Albumin:['g/dL',4.1,4.3,4.2,4.5,4.3,4.4],GGT:['U/L',29,26,18,26,25,24],
 Creatinine:['mg/dL',0.8,0.7,0.9,0.8,0.9,0.8],eGFR:['mL/min/1.73m²',96,103,88,96,87,96],Urea:['mg/dL',24,27,23,26,28,24],'Urine protein':['mg/dL',6,8,7,8,6,5],'Urine pH':['',6.5,6,7,6,6.5,6]
};
const aliases={lvef:['leftventricularejectionfraction'],fev1:['forcedexpiratoryvolumeinsecond'],hba1c:['a1c','glycatedhemoglobin','hemoglobina1c','glycosylatedhemoglobin'],eagblood:['eag','estimatedaverageglucose','estimatedavgglucose'],insulin:['insulinlvl','insulinlevel'],testosterone:['totaltestosterone','testosteronetotal'],hemoglobin:['haemoglobin','hb'],ldlcholesterol:['ldl'],hdl:['hdlcholesterol'],wbc:['whitebloodcells','wbccount'],platelets:['plateletcount'],crp:['creactiveprotein'],alt:['sgpt'],ast:['sgot']};
const key=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const fromVitals={'SpO₂':'spo2','Heart rate':'heart_rate',Systolic:'blood_pressure',Diastolic:'blood_pressure'};
const colors=['#def389','#56dbbf','#ffd685','#ff8c84','#a9c7ff','#c9aaff'];
let group='Hormones',mode='Biomarkers',spot='heart',zoom=1,session,month='',selected='',symptoms=[],severity=5,area='Throat';
const stamp=d=>d?esc(dFmt(d)):'Undated';
function readings(name){
 if(fromVitals[name])return vitalsOf(fromVitals[name]).slice().reverse().map(x=>({n:Number(name==='Diastolic'?x.v2:x.v),u:VK[x.kind].u,d:x.at.slice(0,10),title:'Vitals'})).filter(x=>Number.isFinite(x.n)&&x.n>0);
 let rows=[],k=key(name);
 for(const r of S.reports){
  for(const [label,raw] of Object.entries(r.fields||{})){
   if(key(label)!==k&&!aliases[k]?.includes(key(label)))continue;
   const hit=String(raw).replace(/ · marked (?:high|low|abnormal) on the report$/i,'').trim().match(/^(\d+(?:\.\d+)?)\s*([^()]*)?(?:\(ref\s+([^)]*)\))?$/i);
   if(!hit||!Number.isFinite(+hit[1])||/^[.,]|^[-–]/.test((hit[2]||'').trim()))continue;
   rows.push({n:+hit[1],u:(hit[2]||'').trim(),ref:hit[3],d:r.date||'',id:r.id,title:r.title,review:!!r.scan&&!r.checked});
  }
 }
 if(S.sample&&examples[name]){
  const [u,...nums]=examples[name],end=['Hemoglobin','WBC','Platelets'].includes(name)?'2026-09-02':'2026-07-18';
  nums.forEach((n,i)=>{const d=addDays(end,(i-5)*35);if(!rows.some(x=>x.d===d))rows.push({d,n,u:u.trim(),title:'Illustrative history'})});
 }
 return rows.reverse().sort((a,b)=>a.d.localeCompare(b.d));
}
function series(rows){
 const x=rows.at(-1);
 if(!x)return [];
 if(!x.d||x.review)return [x];
 return rows.filter(y=>y.d&&!y.review&&y.u===x.u);
}
function dots(rr){
 const r=rr.slice(-8),ns=r.map(x=>x.n),lo=Math.min(...ns),span=Math.max(...ns)-lo;
 if(!ns.length)return '';
 const pts=ns.map((n,i)=>[ns.length===1?59:8+102*i/(ns.length-1),span?39-30*(n-lo)/span:24]);
 return `<svg class="bm-dots" viewBox="0 0 118 49" aria-hidden="true"><path d="M2 9H116M2 40H116" stroke="currentColor" stroke-opacity=".19"/><path d="M${pts.join(' L')} V46 H${pts[0][0]}Z" fill="currentColor" opacity=".08"/><polyline points="${pts.join(' ')}" stroke="currentColor" opacity=".45" fill="none" stroke-width="1"/>${pts.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="2.4" fill="${i===ns.length-1?'currentColor':'#ecf0ed'}" style="animation-delay:${i*.075}s"/>`).join('')}<circle class="bm-last" cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="6" stroke="currentColor" fill="none"/></svg>`;
}
function delta(rr){
 if(rr.length<2)return rr[0]?.review?'Check report':'One result';
 const diff=+(rr.at(-1).n-rr.at(-2).n).toFixed(5);
 return !diff?'Unchanged':`${diff>0?'↗ +':'↘ '}${diff} ${esc(rr.at(-1).u)}`;
}
function cards(){
 return groups[group].map((name,i)=>{
  const r=series(readings(name)),x=r.at(-1);
  return `<button class="bm-card" data-bm="result" data-arg="${name}" style="--ink:${colors[i]};--wait:${i*65}ms">
  <span class="bm-label">${name}</span>${x?`<span class="bm-val">${x.n} <small>${esc(x.u)}</small></span><span class="bm-diff">${delta(r)}</span>${dots(r)}<small>${stamp(x.d)}</small>`:`<span class="bm-val">—</span><small>+ Add result</small>`}</button>`;
 }).join('');
}
function valve(){
 const fields=['Flow','Pressure','Rhythm'];
 const lookup=(report,field)=>Object.entries(report?.fields||{}).find(([k])=>key(k)==='aorticvalve'+key(field))?.[1];
 const rows=S.reports.slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
 const r=rows.find(x=>fields.some(f=>lookup(x,f)));
 const info=fields.map((f,i)=>[f,lookup(r,f)||(!r&&S.sample?['1.2 m/s','6 mmHg','Sinus rhythm'][i]:'—')]);
 return `<button class="bm-glass" data-bm="valve"><b>Aortic valve <em>↗</em></b>${info.map(([f,v])=>`<span>${f}<strong>${esc(v)}</strong></span>`).join('')}<small>${r?(r.scan&&!r.checked?'Check original · ':'')+stamp(r.date):S.sample?'Example echo report':'Add report values'}</small></button>`;
}
const positions={heart:[56,53,'Aortic valve'],throat:[47,32,'Throat'],shoulder:[77,42,'Shoulder'],abdomen:[48,77,'Abdomen']};
function anatomy(){
 return `<div class="bm-anat"><div class="bm-model" style="--scale:${zoom};transform-origin:${positions[spot][0]}% ${positions[spot][1]}%">${bodyStudy()}
 ${Object.entries(positions).map(([k,[x,y,label]])=>`<button class="bm-pin" style="left:${x}%;top:${y}%" data-bm="pin" data-arg="${k}" aria-label="${label}" aria-pressed="${spot===k}"></button>`).join('')}</div>
 <button type="button" class="ax-launch" data-bm="anatomy"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2L22 7.5V17L12 22L2 17V7.5ZM2 7.5L12 13L22 7.5M12 13V22"/></svg>Explore 3D</button><div class="bm-zoom"><button data-bm="zoom" data-arg="1" aria-label="Zoom in">+</button><button data-bm="zoom" data-arg="-1" aria-label="Zoom out">−</button>${atlasMotionButton()}</div>
 ${spot==='heart'?valve():`<button class="bm-glass" data-bm="symptom" data-arg="${positions[spot][2]}"><b>${positions[spot][2]} <em>↗</em></b>Describe symptoms</button>`}
 <small class="bm-caption">Anatomy illustration · ${Math.round(zoom*100)}%</small></div>`;
}
function profile(){
 const p=S.profile,w=vitalsOf('weight'),age=ageOf(p.dob),family=hpRecs('family');
 return `<aside class="bm-profile"><button class="bm-patient" data-nav="health"><b>Patient profile <em>↗</em></b>
 <span class="bm-name">${esc((p.name||'Your profile').replace(/ \(sample\)$/,''))}</span>
 <span class="bm-pair"><span><small>Age</small>${age??'—'}</span><span><small>Blood</small>${esc(p.blood||'—')}</span><span><small>Height</small>${p.height?esc(p.height)+' cm':'—'}</span></span></button>
 <button class="bm-weight" data-nav="vitals"><b>Weight <em>↗</em></b><span class="bm-val">${esc(w[0]?.v||p.weight||'—')} <small>kg</small></span>${dots(w.slice(0,8).reverse().map(x=>({n:+x.v})))}</button>
 <details><summary>Family history · ${family.length}</summary>${family.map(x=>`<p>${esc(x.title)} · ${esc(x.cat)}</p>`).join('')||'No history added'}<button data-nav="health">Edit profile ↗</button></details>
 <div class="bm-imaging">${['Tomography','Radiography'].map((l,i)=>{
 const re=i?/\b(x[- ]?ray|radiograph\w*)\b/i:/\b(ct|tomography)\b/i;
 const docs=S.reports.filter(r=>re.test(r.title));
 return `<button data-bm="scans" data-arg="${i}">${l}<span class="bm-stack">${[0,1,2].map(j=>`<i style="--j:${j}"></i>`).join('')}</span><small>${docs.length?docs.length+(docs.length===1?' record':' records'):'+ Add'}</small></button>`}).join('')}</div></aside>`;
}
function timeline(){
 const reports=[...S.reports].sort((a,b)=>(b.date||'').localeCompare(a.date||''));
 const months=[...new Set(reports.map(x=>(x.date||'').slice(0,7)))];
 if(!months.includes(month))month=months[0]||'';
 const items=reports.filter(x=>(x.date||'').slice(0,7)===month);
 const date=month?new Date(month+'-01T12:00:00'):new Date();
 const offset=(date.getDay()+6)%7;
 return `<div class="bm-time"><div><h2>Record timeline</h2><div class="bm-tabs">${months.map(m=>`<button data-bm="month" data-arg="${esc(m)}" aria-pressed="${m===month}">${m?esc(new Date(m+'-01T12:00:00').toLocaleDateString('en-GB',{month:'short',year:'numeric'})):'Undated'}</button>`).join('')}</div>
 ${items.filter(x=>!selected||x.date===selected).map(x=>`<button class="bm-record" data-rfocus="${esc(x.id)}"><small>${stamp(x.date)} · ${esc(x.cat)}</small><b>${esc(x.title)} ↗</b></button>`).join('')}
 <button class="bm-main" data-add="1">+ Add a record</button></div>
 ${month?`<div class="bm-cal">${[...'MTWTFSS'].map(c=>`<small>${c}</small>`).join('')}${'<i></i>'.repeat(offset)}${Array.from({length:new Date(date.getFullYear(),date.getMonth()+1,0).getDate()},(_,i)=>{
 const d=month+'-'+String(i+1).padStart(2,'0');
 return `<button data-bm="day" data-arg="${esc(d)}" ${items.some(x=>x.date===d)?'':'disabled'} aria-pressed="${selected===d}">${i+1}</button>`}).join('')}</div>`:''}</div>`;
}

const options={Throat:['Sore throat','Dry cough','Hoarse voice','Difficulty swallowing'],Head:['Headache','Dizziness','Pressure','Nausea'],Shoulder:['Pain','Stiffness','Swelling','Weakness'],Chest:['Tightness','Cough','Chest pain','Palpitations'],Abdomen:['Pain','Bloating','Nausea','Cramps']};
function checkin(){
 return `<div class="bm-check"><div class="bm-pink">${bodyStudy()}<div class="bm-target" style="top:${{Throat:33,Head:17,Chest:55,Shoulder:42,Abdomen:78}[area]}%;left:${area==='Shoulder'?76:49}%"></div><div class="bm-score"><strong>${severity}</strong> / 10<br>${area}</div>${atlasMotionButton()}</div>
 <div class="bm-sheet"><h2>My symptoms</h2><div class="bm-tabs">${Object.keys(options).map(k=>`<button data-bm="area" data-arg="${k}" aria-pressed="${area===k}">${k}</button>`).join('')}</div>
 <p>Select what you feel</p><div class="bm-choices">${options[area].map(s=>`<button data-bm="chip" data-arg="${s}" aria-pressed="${symptoms.includes(s)}">${s} ${symptoms.includes(s)?'×':'+'}</button>`).join('')}</div>
 <label for="bm-strength">Symptom severity <output>${severity} / 10</output></label><input id="bm-strength" type="range" min="0" max="10" value="${severity}"><div class="bm-ends"><span>None</span><span>Most severe</span></div>
 <button class="bm-main" data-bm="draft" ${symptoms.length?'':'disabled'}>Review in Doctine AI →</button><small>Opens a draft for you to edit. Nothing is sent automatically.</small></div></div>`;
}
function imagingHistory(){
 const rows=S.reports.filter(x=>x.cat==='Imaging').sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')))
 return `<section class="cx-history" aria-label="Imaging history"><div><small>IMAGING · MEDICAL RECORDS</small><h3>${rows.length?rows.length+' imaging record'+(rows.length===1?'':'s'):'No imaging records yet'}</h3><span>Local previews stay separate from this history.</span></div><div>${rows.slice(0,3).map(x=>`<button data-rfocus="${esc(x.id)}">${esc(x.title||'Imaging record')} · ${esc(x.date||'Undated')} ↗</button>`).join('')}</div><button data-bm="dicom">Open scan viewer ↗</button></section>`
}
function toggleWorkspace(){
 const app=document.getElementById('app'),view=document.getElementById('view')
 const wide=app.classList.toggle('explorer-wide')
 const control=view.querySelector('[data-bm="expand"]')
 control.setAttribute('aria-pressed',String(wide))
 if(wide){app.dataset.returnTop=String(view.scrollTop);view.scrollTop=0}
 else view.scrollTop=Number(app.dataset.returnTop)||0
 control.focus({preventScroll:true})
}
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!event.defaultPrevented&&document.querySelector('#app.explorer-wide [data-bm="expand"]')&&!document.querySelector('dialog[open], [aria-modal="true"]'))toggleWorkspace()
})
function board(){
 const identity=S.sample?'demo':S.email||'guest';
 if(session!==identity){reset();session=identity}
 return `<section class="bm" aria-label="Health explorer"><div class="bm-bar"><div class="bm-tabs">${['Biomarkers','Symptoms','Timeline'].map(k=>`<button data-bm="mode" data-arg="${k}" aria-pressed="${mode===k}">${k}</button>`).join('')}</div><button class="dc-launch" data-bm="dicom">My scans ↗</button><button class="bm-expand" data-bm="expand" aria-label="Expand health explorer" aria-pressed="${document.getElementById('app').classList.contains('explorer-wide')}" title="Toggle expanded view"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/><path d="M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6"/></svg></button><small>${S.sample?'Fictional data':'Your records'}</small></div>
 ${mode==='Symptoms'?checkin():mode==='Timeline'?timeline():`<div class="bm-layout">${profile()}${anatomy()}<div class="bm-right"><div class="bm-tabs">${Object.keys(groups).map(k=>`<button data-bm="group" data-arg="${k}" aria-pressed="${k===group}">${k}</button>`).join('')}</div>
 <div class="bm-cards">${cards()}</div><div class="bm-footer"><small>Change from previous result</small><button data-bm="more">All results ↗</button></div></div></div>`}</section>${imagingHistory()}`;
}
function reset(){
 document.getElementById('dc')?.close();document.getElementById('af-link')?.close();
 document.getElementById('ax-dialog')?.close();
 mode='Biomarkers';group='Hormones';spot='heart';zoom=1;month=selected='';symptoms=[];severity=5;area='Throat';session=null;
 document.querySelector('#bm-dialog')?.remove();
}
function show(title,html){
 document.querySelector('#bm-dialog')?.remove();
 const d=document.createElement('dialog');
 d.id='bm-dialog';d.className='bm';d.setAttribute('aria-labelledby','bm-title');
 d.innerHTML=`<header><h2 id="bm-title">${esc(title)}</h2><button data-bm="close" aria-label="Close">×</button></header>${html}`;
 document.body.append(d);d.onclose=()=>d.remove();d.showModal();
}
function result(name){
 const all=readings(name),r=series(all),x=r.at(-1);
 show(name,`<div class="bm-detail">${x?`<span class="bm-val">${x.n} <small>${esc(x.u)}</small></span><span class="bm-diff">${delta(r)}</span>${dots(r)}${r.length>1?`<label class="bm-seek"><output aria-live="polite">${stamp(x.d)} · ${x.n} ${esc(x.u)}</output><input type="range" aria-label="Explore results by date" min="0" max="${Math.min(8,r.length)-1}" value="${Math.min(8,r.length)-1}"></label>`:''}<p>${x.review?'Verify the extracted value against your report.':r.length>1?'Dated results in matching units. Dots show successive readings.':'One reading. No trend yet.'}</p>`:'<p>No result recorded. Copy the value and unit from your report.</p>'}
 ${fromVitals[name]?'<button class="bm-main" data-nav="vitals">Open vitals ↗</button>':`<button class="bm-main" data-bm="entry" data-arg="${name}">+ Enter result</button>`}
 ${x?`<button class="bm-record" data-bm="question" data-arg="${name}">Draft a question for Doctine AI ↗</button>`:''}
 ${all.reverse().map(y=>`<${y.id?'button data-rfocus="'+esc(y.id)+'"':'div'} class="bm-record"><b>${stamp(y.d)} · ${y.n} ${esc(y.u)}</b><small>${esc(y.title)} ${y.id?'↗':''}${y.ref?' · Report range '+esc(y.ref):''}${y.review?' · Check original':''}</small></${y.id?'button':'div'}>`).join('')}</div>`);
 const slider=document.querySelector('.bm-seek input');
 if(slider){
  const chart=document.querySelector('.bm-detail svg');
  chart.style.cursor='crosshair';
  chart.onclick=e=>{
   const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(chart.getScreenCTM().inverse());
   slider.value=String(Math.round((p.x-8)/102*Number(slider.max)));slider.dispatchEvent(new Event('input'));
  };
 }
 if(slider)slider.oninput=()=>{
  const y=r.slice(-8)[+slider.value],d=document.querySelector('.bm-detail');
  d.querySelector('.bm-val').innerHTML=y.n+' <small>'+esc(y.u)+'</small>';
  d.querySelector('.bm-diff').textContent=+slider.value===+slider.max?'Latest result':'Earlier result';
  d.querySelector('output').textContent=dFmt(y.d)+' · '+y.n+' '+y.u;
  const point=d.querySelectorAll('svg circle')[+slider.value],ring=d.querySelector('.bm-last');
  for(const a of ['cx','cy'])ring.setAttribute(a,point.getAttribute(a));
 };

}
function entry(name){
 const heart=name==='Aortic valve';
 const keys=heart?['Flow','Pressure','Rhythm']:['Result','Unit','Reference range'];
 show(name,`<form id="bm-entry"><p>Transcribe your ${heart?'echo':'lab'} report exactly. ${S.sample?'Sample changes last for this session only.':''}</p><label>Report date<input name="date" type="date" max="${today()}" value="${today()}" required></label>
 ${keys.map((k,i)=>`<label>${k}${!heart&&i===2?' (optional)':''}<input maxlength="48" name="f${i}" ${i===0||heart?'required':''} ${!heart&&i===0?'type="number" min="0" step="any"':!heart&&i===1&&name!=='Urine pH'?'required':''}></label>`).join('')}
 <button class="bm-main">Save to medical records</button></form>`);
 const f=document.querySelector('#bm-entry');
 f.onsubmit=e=>{
  e.preventDefault();e.stopPropagation();
  const fd=new FormData(f),[v,u,a]=[0,1,2].map(i=>fd.get('f'+i).trim());
  if(!v||(!u&&(heart||name!=='Urine pH'))||(heart&&!a)||(!heart&&/[()]/.test(u))){toast('Check each entry');return}
  const fields=heart?{'Aortic valve flow':v,'Aortic valve pressure':u,'Aortic valve rhythm':a}:{[name]:`${v} ${u}${a?' (ref '+a+')':''}`.trim()};
  S.reports.unshift({id:Date.now(),title:name+' · Manual entry',cat:heart?'Other':'Lab report',lab:'',src:'manual',fields,date:fd.get('date')});
  document.querySelector('#bm-dialog').close();render();toast(S.sample?'Added to sample session':'Added to medical records');
 };
}
function draft(text){
 go('chat');const c=document.getElementById('ci');
 if(c){c.value=text;c.dispatchEvent(new Event('input',{bubbles:true}));c.focus()}
}
window.resumeAtlasChat=resume=>act({dataset:{bm:'anatomy'},resume})
function act(t){
 const action=t.dataset.bm,arg=t.dataset.arg;
 if(!action)return;
 if(action==='expand')return toggleWorkspace();
 if(action==='dicom'){
  if(document.querySelector('#dc[open]'))return
  const d=document.createElement('dialog');d.id='dc';d.setAttribute('aria-label','DICOM scans');d.textContent='Opening viewer…'
  document.body.append(d);d.onclose=()=>d.remove();d.showModal()
  import('./dicom/view.js').then(m=>{if(d.open)m.open(d,{sample:!!S.sample})}).catch(()=>{d.close();toast('Could not load scan viewer')});return
 }
 if(action==='map')return Findings.link(t.dataset.source);
 if(action==='anatomy'){
  const d=document.createElement('dialog');d.id='ax-dialog';d.setAttribute('aria-label','Body explorer');
  d.innerHTML='<header>Loading anatomy… <button type="button">Close</button></header>';
  d.querySelector('button').onclick=()=>d.close();
  d.addEventListener('close',()=>d.remove(),{once:true});
  document.body.append(d);d.showModal();
  import('./anatomy/viewer.js').then(module=>{if(d.open)return module.open(d,{resume:t.resume,profile:profile().replace('<aside','<div').replace('</aside>','</div>'),navigate:key=>go(key),draft,studio:t.dataset.studio==='1',source:t.dataset.source,readings,series,dots,result,motion:atlasMotion,record:id=>{
   atlasCategory='';S.q='';go('reports');const row=document.getElementById('rx-'+id);if(row){row.classList.add('rx-hl');row.scrollIntoView({block:'start'})}
  }})}).catch(()=>{d.close();toast('Unable to load the 3D viewer. Please retry.')});
  return;
 }
 if(action==='close')return t.closest('dialog').close();
 if(action==='more')return show('All results',Object.keys(groups).map(g=>`<h3>${g}</h3>${groups[g].map(k=>{const x=readings(k).at(-1);return `<button class="bm-record" data-bm="result" data-arg="${k}">${k} · ${x?x.n+' '+esc(x.u):'Add result'} ↗</button>`}).join('')}`).join(''));
 if(action==='result')return result(arg);
 if(action==='entry')return entry(arg);
 if(action==='valve'){
 const reports=S.reports.filter(r=>Object.keys(r.fields||{}).some(k=>key(k).startsWith('aorticvalve')));
 return show('Aortic valve',`<p>Flow, pressure and rhythm are copied from a report. The body illustration does not measure them.</p>${valve().replace('data-bm="valve"','data-bm="entry" data-arg="Aortic valve"')}<button class="bm-main" data-bm="entry" data-arg="Aortic valve">+ Enter echo findings</button>${reports.map(x=>`<button class="bm-record" data-rfocus="${esc(x.id)}">${stamp(x.date)} · ${esc(x.title)} ↗</button>`).join('')}`);
 }
 if(action==='scans'){
  t.closest('#ax-dialog')?.close();
 const re=arg==='1'?/\b(x[- ]?ray|radiograph\w*)\b/i:/\b(ct|tomography)\b/i;
 const docs=S.reports.filter(r=>re.test(r.title));
 return show(arg==='1'?'Radiography':'Tomography',`<p>Records with ${arg==='1'?'X-ray or radiography':'CT or tomography'} in the title.</p>${docs.map(x=>`<button class="bm-record" data-rfocus="${esc(x.id)}">${stamp(x.date)} · ${esc(x.title)} ↗</button>`).join('')||'<p>No matching records yet.</p>'}<button class="bm-main" data-add="1">+ Upload report</button>`);
 }
 if(action==='question'){t.closest('dialog').close();return draft(`What does ${arg} measure, and what should I ask my clinician about it?`)}
 if(action==='draft'&&symptoms.length)return draft(`I want to discuss these symptoms. Area: ${area}. Symptoms: ${symptoms.join(', ')}. Severity: ${severity}/10. What information should I share with my clinician?`);
 if(action==='mode')mode=arg;
 if(action==='group'){
  group=arg;
  const section=t.closest('.bm-right');
  section.querySelectorAll('[data-bm=group]').forEach(b=>b.setAttribute('aria-pressed',String(b===t)));
  section.querySelector('.bm-cards').innerHTML=cards();
  t.scrollIntoView({block:'nearest',inline:'nearest'});return;
 }
 if(action==='pin')spot=arg;
 if(action==='zoom')zoom=Math.max(1,Math.min(1.75,zoom+Number(arg)*.25));
 if(action==='symptom'||action==='area'){mode='Symptoms';area=arg;symptoms=[]}
 if(action==='chip')symptoms=symptoms.includes(arg)?symptoms.filter(s=>s!==arg):[...symptoms,arg];
 if(action==='month'){month=arg;selected=''}
 if(action==='day')selected=selected===arg?'':arg;
 const root=t.closest('.bm');
 if(action==='zoom'){
  root.querySelector('.bm-model').style.setProperty('--scale',zoom);
  root.querySelector('.bm-caption').textContent='Anatomy illustration · '+Math.round(zoom*100)+'%';return;
 }
 const old=root.querySelector('.bm-right .bm-tabs')?.scrollLeft;
 root.outerHTML=board();
 const focus=document.querySelector(`.bm [data-bm="${action}"]${arg?`[data-arg="${CSS.escape(arg)}"]`:''}`);
 focus?.focus({preventScroll:true});
 const tabs=document.querySelector('.bm-right .bm-tabs');
 if(tabs&&old)tabs.scrollLeft=old;
 if(action==='mode')document.querySelector('.bm-bar')?.scrollIntoView({block:'start'});

}
document.addEventListener('input',e=>{
 if(e.target.id!=='bm-strength')return;
 severity=+e.target.value;
 document.querySelector('.bm-score strong').textContent=severity;
 document.querySelector('.bm-sheet output').textContent=severity+' / 10';
});
document.addEventListener('click',e=>{
 const t=e.target.closest('button');if(!t)return;
 if(t.dataset.bm){e.stopPropagation();act(t)}
 else if(t.closest('#bm-dialog')&&!t.form)t.closest('dialog').close();
},true);
return {board,reset};
})();
