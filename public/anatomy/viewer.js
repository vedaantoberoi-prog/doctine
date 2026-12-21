import * as T from "./three169.js";

import {layerAt,pointStudy} from './explore.js';
import {openGuide} from './guide.js';
import {studio} from './studio.js';
const tabs=['Whole body','Heart','Lungs','Muscles','Bones','Organs','Repair','Wireframe'];
const vec=(...p)=>new T.Vector3(...p);
const brain=m=>/cerebellum|cerebral hemisphere|pons$|medulla oblongata|occipital lobe|gyrus/i.test(m.name);
const heart=m=>/heart wall|aorta|vena cava/i.test(m.name);
const lung=m=>/lung|trachea|bronchus/i.test(m.name);
const btn=(op,label,attr='')=>`<button type="button" data-op="${op}" ${attr}>${label}</button>`;
function parse(b){
 const size=new DataView(b).getUint32(0,true);
 let offset=4+size;
 return JSON.parse(new TextDecoder().decode(new Uint8Array(b,4,size))).map(([name,layer,n,count],i)=>{
  const g=new T.BufferGeometry(),vertices=new Float32Array(new Int16Array(b,offset,3*n));offset+=n*6;
  g.setAttribute('position',new T.BufferAttribute(vertices,3));g.setIndex(new T.BufferAttribute(new Uint16Array(b,offset,count),1));offset+=count*2;
  g.scale(.1,.1,.1);g.computeBoundingBox();
  const center=g.boundingBox.getCenter(vec());g.translate(-center.x,-center.y,-center.z);g.computeVertexNormals();
  const m=new T.Mesh(g,new T.MeshStandardMaterial({roughness:.55}));
  m.position.copy(center);m.name=name;m.userData={layer,i};return m;
 });
}
function hardware(){
 const group=new T.Group();
 function part(geo,x,y,z,color=0x729abe){
  const m=new T.Mesh(geo,new T.MeshStandardMaterial({color,metalness:.27,roughness:.45}));m.position.set(x,y,z);group.add(m);return m
 }
 part(new T.BoxGeometry(10,129,3),78,250,23);
 for(const y of [190,210,230,270,290,310]){
  part(new T.CylinderGeometry(1.6,1.6,29,16),78,y,10).rotation.x=Math.PI/2;
  part(new T.CylinderGeometry(3.7,3.7,2,24),78,y,25).rotation.x=Math.PI/2;
  part(new T.CylinderGeometry(1.8,1.8,.6,6),78,y,26,0x1f3145).rotation.x=Math.PI/2;
  for(let j=0;j<13;j++)part(new T.TorusGeometry(1.65,.45,5,15),78,y,-3+j*1.8)
 }

 return group
}
function paint(m,opacity,picked,marked){
 const {layer:l,i}=m.userData;
 let tint=l===0?0xe5ddc5:l===1?0xbe5145:l===2?0x91423f:heart(m)?0xed372f:lung(m)?0xe78d8d:0xb8684b;
 if(brain(m))tint=/white matter/i.test(m.name)?0xf3d0a4:/cerebellum/i.test(m.name)?0xc36962:0xde8d80;
 if(l===3&&/Heart wall/.test(m.name))tint=0xb14142;
 if(l===3&&/trachea|bronchus/i.test(m.name))tint=0xb5e0e7;
 if(/ eye$/.test(m.name))tint=0xf9f2e6;
 if(l===3&&/cava/i.test(m.name))tint=0x6296ed;
 const mat=m.material;
 mat.color.setHex(picked?0xdffa88:marked===2?0x42ceff:marked?0xf8a438:tint).multiplyScalar(.86+.035*(i%6));
 mat.emissive.setHex(picked?0x354505:marked===2?0x044066:marked?0x422404:0);
 mat.opacity=opacity;mat.transparent=opacity<1;mat.depthWrite=opacity===1;
 mat.side=opacity===1?T.DoubleSide:T.FrontSide;mat.needsUpdate=true;m.visible=opacity>0
}

export async function open(d,api){

 const $=s=>d.querySelector(s),reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 d.innerHTML=`<header><section><small>DOCTINE &nbsp; / &nbsp; ANATOMY</small><h2>Body explorer</h2></section>${btn('exit','×','aria-label="Close body explorer"')}</header>
 <nav aria-label="Anatomy views">${tabs.map((t,i)=>btn('preset',t,`data-i="${i}"`)).join('')}${btn('layer','Brain','data-mode="brain"')}${btn('layer','Point cloud','data-mode="points"')}</nav>
 <div class="ax-main"><div class="ax-profile">${api.profile}<button data-op="open-local">Open DICOM scans ↗</button><h3>Record timeline</h3>${[...S.reports].sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,8).map(r=>btn('record',`<small>${esc(r.date||'Undated')}</small>${esc(r.title)}`,`data-id="${esc(r.id)}"`)).join('')}</div><section class="ax-stage"><div class="ax-guide">Drag to rotate · Tap to explore</div><div class="ax-status" role="status">Preparing the 3D model…</div><button data-op="ask" class="ax-ask" hidden>Ask Doctine AI ↗</button><div class="ax-tools">${btn('minus','−','aria-label="Zoom out"')}${btn('plus','+','aria-label="Zoom in"')}${btn('fit','Fit')}${btn('spin','Rotate')}${btn('motion','Pause')}</div></section>
 <aside inert>
 <div class="ax-depth">
 <div class="ax-depth-heading"><label for="ax-peel">Peel layers</label><output id="ax-depth-name" for="ax-peel">Whole body</output></div>
 <input type="range" min="0" max="300" step="1" value="0" id="ax-peel" aria-label="Peel anatomical layers">
 <div class="ax-stops">${['Outer','Deep','Organs','Bones'].map((name,i)=>btn('depth',name,'data-i="'+i+'"')).join('')}</div>
 </div>
 <div class="ax-lab"><div class="ax-layers">${btn('layer','Layers','data-mode="peel"')}${btn('layer','Blood flow','data-mode="flow"')}${btn('layer','Devices','data-mode="pacemaker"')}</div><div class="ax-flow" hidden>
 <div><span>Arteries · away</span><span>Veins · return</span></div>
 ${btn('flow-fit','Torso')} <label>Playback <select aria-label="Blood flow playback"><option value=".4">Slow</option><option selected value="1">Normal</option><option value="2">Fast</option></select></label>
 <small>Selected pathways only. Illustrative motion, not measured flow.</small></div>
 <div class="ax-options"></div><label>Cutaway <output>0%</output><input aria-label="Cutaway" type="range" min="0" max="99" value="0"></label></div><label>Find a structure<input disabled type="search" placeholder="Try femur or biceps" maxlength="65"></label><div class="ax-matches"></div><div class="ax-info"></div><div class="ax-notes"></div><button data-op="scans">My DICOM scans ↗</button>
 <footer>Generic adult anatomy. Illustrations and motion do not represent your scan or measure function. <a href="anatomy/credits.txt" target="_blank" rel="noopener">Model credits · CC BY-SA 4.0</a></footer></aside></div>`;
 $('[data-op=exit]').onclick=()=>d.close();
 const stage=$('.ax-stage'),status=$('.ax-status');
 let renderer,meshes=[],frame=0,observer;
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-500,500,950,-950,.1,9000),controller=new AbortController();
 d.addEventListener('close',()=>{
  controller.abort();cancelAnimationFrame(frame);observer?.disconnect();
  scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});renderer?.dispose();renderer?.forceContextLoss();d.remove()
 },{once:true});
 try{
  renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.8));
  const response=await fetch('anatomy/atlas.bin',{signal:controller.signal});
  if(!response.ok)throw Error();
  const bytes=await response.arrayBuffer();if(!d.open)return;
  meshes=parse(bytes);
 }catch(e){status.textContent='3D could not start. Check WebGL 2 and your connection, then reopen the explorer.';return}
 const canvas=renderer.domElement;canvas.tabIndex=0;canvas.setAttribute('aria-label','3D anatomy. Rotate with arrow keys and zoom with plus or minus.');stage.prepend(canvas);
 function light(color,intensity,...p){const l=new T.DirectionalLight(color,intensity);l.position.set(...p);scene.add(l)}
 light(0xffeee0,2.6,-3,6,5);light(0x9bdfff,2.9,4,2,-3);light(0xffd4c8,.8,4,-1,3);
 // Keep the illustrative fracture line on the actual tibia surface.
 const tibia=meshes.find(m=>m.name==='Left tibia'),fracture={value:0};
 tibia.material.onBeforeCompile=shader=>{
  shader.uniforms.repairView=fracture;
  shader.vertexShader='varying vec3 localPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n localPoint=position;');
  shader.fragmentShader='varying vec3 localPoint; uniform float repairView;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   float seam=localPoint.y + ${(tibia.position.y-250).toFixed(2)} - 0.42*localPoint.x - 1.4*sin(localPoint.x*0.67);
   if(repairView>0.5 && abs(seam)<1.0){diffuseColor=vec4(1.0,0.14,0.03,1.0);}`);
 };
 const plate=hardware();scene.add(new T.HemisphereLight(0xfff5ed,0x868dbf,1.23),camera,...meshes,plate);
 const points=pointStudy(scene,meshes)
 const lab=studio(scene,meshes),cut=new T.Plane(vec(0,0,-1),0)
 const modes={brain:'Brain regions',points:'Point cloud',peel:'Layer explorer',mesh:'Wireframe',outer:'Outer muscles',deep:'Deep muscles',organ:'Organs',bone:'Skeleton',air:'Airways',flow:'Blood flow',arteries:'Arteries',veins:'Veins',pacemaker:'Pacemaker',teeth:'Teeth',braces:'Braces',eyes:'Eyes'}
 const removed=[]
 let mode='',depth=0,extent=1,elapsed=0
 const peel=$('#ax-peel'),depthName=$('#ax-depth-name')
 let flowTime=0,rate=1,torso=false
 const flowMode=()=>['flow','arteries','veins'].includes(mode)
 $('.ax-flow select').onchange=e=>{rate=Number(e.target.value)}
 const slider=$('.ax-lab input')
 slider.oninput=()=>{depth=+slider.value/100;$('.ax-lab output').textContent=slider.value+'%';renderer.clippingPlanes=depth?[cut]:[];dirty=true}
 const pins=new T.Group();scene.add(pins)
 let placing=false,spot=null
 function markers(){
  for(const x of pins.children){x.geometry.dispose();x.material.dispose()}
  pins.clear()
  if(!selected||example)return
  for(const note of saved().filter(r=>r.fields['Body structure']===selected.name)){
   const xyz=String(note.fields['Atlas point']||'').split(',').map(Number)
   if(xyz.length===3&&xyz.every(Number.isFinite))pin(vec(...xyz),note.fields.Type==='Bruise'?0xd853fe:0xff8b25)
  }
  if(spot)pin(spot,0x23d8ff)
 }
 function pin(point,color){
  const radius=Math.max(.5,selected.geometry.boundingBox.getSize(vec()).length()*.022)
  const marker=new T.Mesh(new T.SphereGeometry(radius,18,12),new T.MeshBasicMaterial({color}))
  marker.position.copy(point);pins.add(marker)
 }
 const tags=[[1,'Heart',vec(20,1290,50),1],[2,'Lungs',vec(-80,1350,0),-1],[6,'Repair demo',vec(78,245,10),1],[5,'Brain',vec(0,1630,18),-1]].map(([i,name,v,side])=>{
   const el=document.createElement('button');el.type='button';el.className='ax-tag';el.dataset.op=name==='Brain'?'layer':'preset';if(name==='Brain')el.dataset.mode='brain';el.dataset.i=String(i);el.textContent=name+' ↗';el.hidden=true;stage.append(el);return {v,el,side}
 });
 const pointers=new Map(),ray=new T.Raycaster(),focus=vec(0,850,0),goal=focus.clone();
 let size=1910,targetSize=size,yaw=0,pitch=0,section=0,selected=null,solo=false,auto=false,play=!reduced&&api.motion,drag=false,dist=0,w=1,h=1,dirty=true,last=0,example=false;
 const saved=()=>S.reports.filter(r=>r.fields?.['Body structure']);
 const find=name=>meshes.find(m=>m.name===name);
 function fit(){
  const box=new T.Box3();
  for(const m of selected?[selected]:meshes.filter(m=>m.visible&&(section===0||m.material.opacity>=.4)))box.union(m.geometry.boundingBox.clone().translate(m.position));
  if(!selected&&['flow','arteries','veins','pacemaker'].includes(mode))box.set(mode==='pacemaker'?vec(-50,1230,-35):vec(-330,0,-110),mode==='pacemaker'?vec(143,1420,115):vec(330,1660,130))
  if(box.isEmpty())return;
  extent=box.getSize(vec()).length()*.5
  box.getCenter(goal);const s=box.getSize(vec());
  targetSize=Math.max(26,Math.max(s.y,Math.hypot(s.x,s.z)*h/w)*1.21);
  if(section===6&&!selected){goal.set(78,250,10);targetSize=Math.max(210,145*h/w)}
  if(mode==='mesh'&&!selected){goal.set(0,1340,0);targetSize=Math.max(799,610*h/w)}
  if(mode==='brain'&&!selected){goal.set(0,1622,4);targetSize=Math.max(220,235*h/w)}
  if(section===0&&!selected&&mode!=='brain')targetSize=Math.max(1960,990*h/w);
  if(flowMode()&&torso&&!selected){goal.set(0,1240,0);targetSize=Math.max(590,440*h/w);extent=375}
  if(reduced||!play){focus.copy(goal);size=targetSize}
  dirty=true;
 }

 const map=Findings.index(S.reports,meshes.map(m=>m.name));
 if(map.byName.size){
  const placed=[];
  for(const [name,items] of [...map.byName].sort(([a],[b])=>Number(b==='Heart wall')-Number(a==='Heart wall'))){
   const m=find(name),v=m.position.clone(),side=v.x<0?-1:1;
   if(name.length>14||placed.some(t=>t.side===side&&Math.abs(t.v.y-v.y)<245))continue;
   const tag=tags[placed.length];tag.v=v;tag.side=side;
   delete tag.el.dataset.mode;tag.el.dataset.op='region';tag.el.dataset.name=name;tag.el.dataset.i=side<0?'2':'1';
   tag.el.textContent=name+' ↗';tag.el.style.color=items.some(x=>x.kind==='Linked by you')?'#ffbc64':'#68dcff';
   placed.push(tag);if(placed.length===tags.length)break;
  }
  for(const tag of tags.splice(placed.length))tag.el.remove();
 }
 function updateDepth(){
  const level=layerAt(+peel.value)
  depthName.textContent=level.title
  peel.setAttribute('aria-valuetext',level.title)
  for(const button of d.querySelectorAll('[data-op=depth]'))button.setAttribute('aria-pressed',String(+button.dataset.i*100===+peel.value))
  for(const m of meshes){
   const opacity=removed.includes(m)?0:level.opacity[m.userData.layer]
   const mat=m.material
   m.visible=opacity>.002
   mat.opacity=opacity;mat.depthWrite=opacity===1
   mat.transparent=opacity<1;mat.side=opacity===1?T.DoubleSide:T.FrontSide
  }
  lab.show('');lab.eyes.visible=false
  status.textContent=level.title+' · Reference'
  dirty=true
 }
 function startPeel(){
  if(mode!=='peel'||selected){
   const previousYaw=yaw,previousPitch=pitch
   setView(0,'peel');yaw=previousYaw;pitch=previousPitch
  }
  updateDepth()
 }
 peel.oninput=startPeel
 function refresh(){
  points.show(mode==='points'&&!selected&&!removed.length)
  $('.ax-flow').hidden=!flowMode()||!!selected
  for(const b of d.querySelectorAll('[data-op=layer]'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode))
  for(const b of d.querySelectorAll('[data-op=depth]'))b.setAttribute('aria-pressed','false')
  lab.show(mode==='mesh'&&removed.length?'':removed.some(x=>x.name==='Heart wall')&&!selected&&section===1&&!mode?'':selected?(/ eye$/.test(selected.name)?'eyes':selected.name==='Heart wall'?'heart':''):mode|| (section===1?'heart':''))
  lab.eyes.visible=!selected?mode==='eyes'||(!mode&&[0,5].includes(section))||mode==='organ':/ eye$/.test(selected.name)
  $('.ax-options').innerHTML=mode?Object.entries(modes).map(([k,v])=>btn('layer',v,`data-mode="${k}" aria-pressed="${k===mode}"`)).join(''):''
  if(removed.length)$('.ax-options').innerHTML+=btn('undo','Restore '+esc(removed.at(-1).name))+btn('all','Restore all ('+removed.length+')')
  d.dataset.style=mode
  const peelOpacity=layerAt(+peel.value).opacity
  const noted=new Set(saved().map(r=>r.fields['Body structure']));
  for(const m of meshes){
   const l=m.userData.layer;
   const alpha=mode&&!selected?({
    brain:brain(m)?1:0,points:l===3?.08:l===0?.035:0,peel:peelOpacity[l],
    mesh:l===0?.14:m.name==='Heart wall'?1:lung(m)?.24:0,
    outer:l===1?1:l===2?.28:l===0?.14:0,deep:l===2?1:l===0?.18:0,organ:l===3?1:0,bone:l===0?1:0,
    air:/trachea|bronchus/i.test(m.name)?1:lung(m)?.1:0,
    teeth:/tooth/.test(m.name)?1:0,braces:/tooth/.test(m.name)?1:0,eyes:/ eye$/.test(m.name)?1:/orbital part of .*oculi/.test(m.name)?.18:0,
    pacemaker:heart(m)?1:/clavicle|rib/.test(m.name)?.13:0,
    flow:m.name==='Heart wall'?1:l===0?.13:0,arteries:m.name==='Heart wall'?.52:l===0?.1:0,veins:m.name==='Heart wall'?.52:l===0?.1:0
   })[mode]:[l===0?.44:l===3?1:0,heart(m)?1:0,lung(m)?1:0,l===0?.25:l===3?0:1,l===0?1:0,l===3?1:0,m.name==='Left tibia'?.57:0,l===0?.15:0][section];
   const items=section===6||example?null:map.byName.get(m.name);
   const mark=noted.has(m.name)||example&&m===selected||items?.some(x=>x.kind==='Linked by you')?1:items?2:0;
   const opacity=mode==='mesh'&&mark?.83:mode?alpha:mark&&section===0?1:section===0&&map.byName.size?Math.min(alpha,.18):alpha;
   paint(m,selected===m?1:removed.includes(m)||solo?0:selected?Math.min(.07,alpha):opacity,selected===m&&!example,mark);
  }
  const eyeVisible=meshes.filter(m=>m.name.endsWith(' eye')&&m.visible)
  for(const obj of lab.eyes.children)if(!obj.name.endsWith(' eye')){
   const sign=obj.position.x||obj.geometry.attributes.position.getX(0)
   obj.visible=eyeVisible.some(m=>m.position.x*sign>0&&(!selected||selected===m))
  }
  markers();plate.visible=section===6&&!selected;fracture.value=plate.visible?1:0;
  for(const b of d.querySelectorAll('[data-op=preset]'))b.setAttribute('aria-pressed',String(+b.dataset.i===section&&(!mode||mode==='mesh')));
  $('[data-op=spin]').setAttribute('aria-pressed',String(auto));
  $('[data-op=motion]').textContent=play?'Pause':'Play';
  $('[data-op=flow-fit]').setAttribute('aria-pressed',String(torso))
  const name=selected?selected.name:mode?modes[mode]:tabs[section];
  const ask=$('[data-op=ask]')
  const topic=selected?.name||(mode==='brain'?'brain':flowMode()?modes[mode]:!mode&&[1,2].includes(section)?tabs[section]:'')
  ask.hidden=!topic||example
  ask.dataset.topic=topic
  ask.title='Ask about '+topic
  depthName.textContent=name
  if(mode!=='peel'){
   peel.value=mode==='deep'?100:mode==='bone'||section===4?300:section===5||section===1||section===2?200:0
   peel.setAttribute('aria-valuetext','Choose a depth')
  }
  const metric=mode?null:section===1?'LVEF':section===2?'FEV1':null;
  const rows=metric?api.readings(metric):[],x=rows.at(-1);
  const desc=['Tap a structure or search '+meshes.length+' structures by name.','Left ventricular ejection fraction is the percentage of blood pumped out of the left ventricle per beat. Use the value on your report.','FEV1 is the volume exhaled in the first second of a forced breath. Use your spirometry report.','Select a muscle to isolate it, then add a note about an injury.','Choose a bone to attach a fracture or repair note.','Select an organ to bring it into focus.','Example only · Left tibia with a plate and six screws. Placement is schematic and does not describe your surgery.','Reference mesh · Select a structure to review its linked records.'][section];
  $('.ax-info').innerHTML=`<small>${example?'INJURY EXAMPLE':selected?['Skeleton','Outer muscles','Deep muscles','Organs'][selected.userData.layer]:section===6?'ILLUSTRATIVE REPAIR':'3D VIEW'}</small><h3>${esc(name)}</h3>${selected?`<div class="ax-row">${btn('isolate',solo?'Show context':'Isolate')}${btn('back','Back to '+(modes[mode]||tabs[section]))}</div><div class="ax-row">${btn('peel','Hide this structure')}</div>`:''}
  ${mode&&!selected?`<p>Illustrative anatomy · ${['flow','arteries','veins'].includes(mode)?'Selected systemic pathways only. Dots indicate direction, not measured blood speed.':['pacemaker','braces'].includes(mode)?'Example device placement. Select a structure to record your own procedure.':mode==='brain'?'Selected brain structures only. Tap a region to inspect it.':mode==='points'?'Points sampled from the reference meshes. Switch to Organs for precise selection.':'Drag the cutaway slider to open the model. Rotate to change the cutting angle.'}</p>`:''}
  ${mode&&mode!=='mesh'&&!selected||example||section===6?'':Findings.panel(map,selected?.name,n=>mode==='mesh'||section===0||(section===1?heart(find(n)):section===2?lung(find(n)):section===3?[1,2].includes(find(n).userData.layer):find(n).userData.layer===(section===4?0:3)),api.source)}
  ${metric?`<button class="ax-metric" data-op="metric"><small>${metric} · ${S.sample?'Sample':'Report'} ↗</small><b>${x?esc(x.n+' '+x.u):'Enter result'}</b>${api.dots(api.series(rows))}</button>`:''}
  <p>${example?'Example right shoulder strain. The highlight identifies the muscle only.':selected?'Ask Doctine AI about this structure or mark a spot on the reference model.':desc}</p>${section===3&&!selected?btn('strain','See shoulder injury example ↗'):''}
  ${selected&&!example?btn('pin','Mark a specific spot')+btn('add','+ Add a body note','class="ax-add"'):''}<div class="ax-edit"></div>`;
  $('.ax-notes').innerHTML=`<small>BODY NOTES · ${saved().length}</small>`+saved().map(r=>`<div class="ax-row">${btn('locate',esc(r.fields['Body structure']),`data-id="${esc(r.id)}"`)}${btn('record','Record ↗',`data-id="${esc(r.id)}"`)}</div>`).join('')+(selected?saved().filter(r=>r.fields['Body structure']===name).map(r=>`<p>${esc(r.date)} · ${esc(r.fields.Type)}<br>${esc(r.fields.Note)}</p>`).join(''):'');
  status.textContent=mode&&!selected?modes[mode]+' · Illustration':example?'Example · Right deltoid':selected?selected.name:section===6?'Example · Left tibia':section===0?(map.byName.size?map.byName.size+' linked structures':'Full body · Reference model'):tabs[section]+' · Illustration';
  if(mode==='peel'&&!selected)updateDepth()
  dirty=true;
 }
 function select(m,isExample=false){
  placing=false;spot=null;selected=m;solo=false;example=isExample;
  if(m&&brain(m)&&mode!=='peel'&&mode!=='points'){mode='brain';section=5}
  if(m&&mode&&(mode!=='brain'||!brain(m))&&(!m.visible||m.parent===lab.eyes&&mode!=='eyes'))mode=''
  if(m&&!mode&&(!m.visible||section===6||m.userData.layer===3&&section===0))section=m.userData.layer===0?4:m.userData.layer<3?3:heart(m)?1:lung(m)?2:5;
  $('input[type=search]').value='';$('.ax-matches').innerHTML='';
  refresh();fit();$('aside').scrollTop=0;
  if(m&&!example)$('aside').scrollTop=$('.ax-info').getBoundingClientRect().top-$('aside').getBoundingClientRect().top-8;
 }
 function setView(i,next=''){if(!['flow','arteries','veins'].includes(next)){torso=false;$('[data-op=flow-fit]').textContent='Torso'}removed.length=0;mode=i===7?'mesh':next;slider.value=0;slider.oninput();section=i;yaw=i===6?.83:0;pitch=0;select(null)}
 function resize(){w=Math.max(1,stage.clientWidth);h=Math.max(1,canvas.clientHeight);renderer.setSize(w,h,false);fit()}
 function draw(t){
  if(!d.open)return;
  frame=requestAnimationFrame(draw);
  const dt=Math.min(64,t-last);
  if(dt<32&&!dirty)return;
  last=t;
  const shifting=Math.abs(targetSize-size)>.1||goal.distanceTo(focus)>.06;
  const animate=play&&([1,2].includes(section)||['flow','arteries','veins','pacemaker','organ','mesh','points','peel'].includes(mode));
  if(animate){elapsed+=dt;flowTime+=dt*rate}
  if(!dirty&&!shifting&&!auto&&!animate)return;
  if(auto)yaw+=dt*.00037;
  const k=play&&!reduced?1-Math.exp(-dt/110):1;
  size+=(targetSize-size)*k;focus.lerp(goal,k);
  camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(4000).add(focus);
  camera.lookAt(focus);camera.top=size/2;camera.bottom=-size/2;camera.left=-size*w/h/2;camera.right=-camera.left;camera.updateProjectionMatrix();
  if(depth){
   cut.normal.copy(focus).sub(camera.position).normalize()
   cut.constant=-cut.normal.dot(focus)+(1-2*depth)*extent
  }
  lab.tick(elapsed,section===1||mode==='organ'||mode==='flow'||mode==='mesh',section===2||mode==='organ'||mode==='mesh',flowTime)
  points.tick(elapsed,size)
  renderer.render(scene,camera);
  for(const {v,el,side} of tags){
   el.hidden=!!selected||auto||Math.abs(yaw)>.5||Math.abs(pitch)>.45||(mode==='mesh'?v.y<1020:!!mode||section!==0||targetSize<1750||targetSize>2450);
   if(el.hidden)continue;
   const point=v.clone().project(camera),x=(point.x+1)*w/2;
   if(Math.abs(point.y)>.90){el.hidden=true;continue}
   const end=w/2+side*Math.min(w*.225,189);
   el.style.top=((1-point.y)*h/2)+'px';
   if(side>0)el.style.left=Math.min(w-el.offsetWidth-6,end)+'px';
   else el.style.left=Math.max(5,end-el.offsetWidth)+'px';
   const margin=side>0?el.offsetLeft:el.offsetLeft+el.offsetWidth;
   el.style.setProperty('--line',Math.max(0,Math.abs(margin-x)-7)+'px')
  }
  dirty=false;
 }

 function zoom(f){targetSize=Math.min(4200,Math.max(12,targetSize*f));dirty=true}
 function turn(dx,dy){yaw-=dx*.01;pitch=Math.min(1.45,Math.max(-1.45,pitch+dy*.01));dirty=true}
 const gap=()=>{let [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)};
 canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});drag=pointers.size>1;
  if(drag)dist=gap();auto=false;$('[data-op=spin]').setAttribute('aria-pressed','false');
 };
 canvas.onpointermove=e=>{
  const p=pointers.get(e.pointerId);if(!p)return;
  const dx=e.clientX-p.x,dy=e.clientY-p.y;
  if(!drag&&Math.hypot(dx,dy)<4)return;
  drag=true;p.x=e.clientX;p.y=e.clientY;
  if(pointers.size===2){const g=gap();if(g&&dist)zoom(dist/g);dist=g}
  else turn(dx,dy)
 };
 canvas.onpointercancel=e=>pointers.delete(e.pointerId);
 canvas.onpointerup=e=>{
  pointers.delete(e.pointerId);if(drag||section===6)return;
  const r=canvas.getBoundingClientRect();
  ray.setFromCamera({x:2*(e.clientX-r.left)/w-1,y:1-2*(e.clientY-r.top)/h},camera);
  if(placing&&selected){
   const hit=ray.intersectObject(selected,false).find(x=>!depth||cut.distanceToPoint(x.point)>=0)
   if(!hit){status.textContent='Tap the highlighted surface';return}
   spot=hit.point;placing=false;markers();dirty=true;status.textContent='Your mark · reference anatomy'
   $('[data-op=add]').click();return
  }
  const hits=ray.intersectObjects(meshes.filter(m=>m.visible&&(m.parent!==lab.eyes||lab.eyes.visible)),false).filter(h=>!depth||cut.distanceToPoint(h.point)>=0);
  const hit=hits.find(x=>map.byName.has(x.object.name)&&x.object.material.opacity===1)||hits.find(x=>x.object.material.opacity===1)||hits.find(x=>x.object.material.opacity>=.35)||hits[0];if(hit){const m=hit.object;select(m)}
 };
 canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(Math.sign(e.deltaY)*.12))};
 canvas.onkeydown=e=>{
  const a={ArrowUp:[0,14],ArrowDown:[0,-14],ArrowLeft:[14,0],ArrowRight:[-14,0]}[e.key];
  if(a){e.preventDefault();turn(...a)}else if(['+','=','-'].includes(e.key))zoom(e.key==='-'?1.18:.85)
 };
 $('aside').inert=false;$('input[type=search]').disabled=false;
 $('input[type=search]').oninput=e=>{
  const q=e.target.value.trim().toLowerCase();
  $('.ax-matches').innerHTML=!q?'':meshes.filter(m=>q==='brain'?brain(m):m.name.toLowerCase().includes(q)).slice(0,20).map(m=>btn('select',esc(m.name),`data-i="${m.userData.i}"`)).join('')||'No matches';
 };
 d.addEventListener('click',e=>{
  e.stopPropagation();
  const nav=e.target.closest('.ax-profile [data-nav]')
  if(nav){d.close();api.navigate(nav.dataset.nav);return}
  const b=e.target.closest('[data-op]');if(!b)return;
  const {op,i,id}=b.dataset;
  switch(op){
   case 'layer':{
    const next=b.dataset.mode
    if(next==='peel'){peel.value=0;startPeel();break}
    setView(({brain:5,mesh:7,outer:3,deep:3,air:2,organ:5,bone:4,teeth:4,braces:4,pacemaker:1,eyes:5})[next]??0,next)
    break
   }
   case 'flow-fit':torso=!torso;b.setAttribute('aria-pressed',String(torso));b.textContent=torso?'Full body':'Torso';fit();break
   case 'depth':peel.value=Number(i)*100;startPeel();break;
   case 'ask':{
    if(b.hidden||!b.dataset.topic)return
    const topic=b.dataset.topic
    if(location.hostname==='anatomy14.doctine-staging.pages.dev'){openGuide(topic);break}
    d.close()
    api.draft('I selected “'+topic+'” in the reference anatomy explorer. What does it do, how does it relate to nearby structures, and what should I ask my clinician? Please explain in plain language without assuming anything about my health.')
    break
   }
   case 'region':select(find(b.dataset.name));break;
   case 'preset':setView(+i);$('nav [data-i="'+i+'"]').scrollIntoView({inline:'nearest',block:'nearest'});break;
   case 'select':select(meshes[+i]);break;
   case 'fit':yaw=pitch=0;fit();break;
   case 'minus':zoom(1.27);break;
   case 'plus':zoom(.78);break;
   case 'spin':auto=!auto;b.setAttribute('aria-pressed',String(auto));break;
   case 'motion':play=!play;auto=false;dirty=true;b.textContent=play?'Pause':'Play';$('[data-op=spin]').setAttribute('aria-pressed','false');break;
   case 'back':setView(section,mode);break;
   case 'strain':select(find('Acromial part of right deltoid'),true);break;
   case 'isolate':solo=!solo;refresh();break;
   case 'metric':d.close();api.result(section===1?'LVEF':'FEV1');break;
   case 'locate':{
    const m=find(saved().find(x=>String(x.id)===id)?.fields['Body structure']);
    if(m)select(m);else toast('This structure is unavailable');break
   }
   case 'open-local':case 'scans':d.close();document.querySelector('[data-bm=dicom]')?.click();break;
   case 'record':d.close();api.record(id);break;
   case 'peel':{
    if(selected&&!removed.includes(selected))removed.push(selected)
    selected=null;placing=false;spot=null;solo=false;example=false;refresh();$('aside').scrollTop=0;break
   }
   case 'undo':removed.pop();refresh();break
   case 'all':removed.length=0;refresh();break
   case 'pin':{
    placing=true;auto=false;play=false;refresh();status.textContent='Tap the location on '+selected.name
    break
   }
   case 'add':{
    placing=false;
    $('.ax-edit').innerHTML=`<form>${spot?'<p>Point on the reference model · selected by you</p>':''}<label>Record date<input type="date" max="${today()}" value="${today()}" required></label><label>Type<select><option>Injury</option><option>Fracture</option><option>Repair or implant</option><option>Bruise</option><option>Surgery</option><option>Pacemaker</option><option>Braces</option><option>Device removed</option><option>Other</option></select></label><label>Note for ${esc(selected.name)}<textarea required maxlength="480" placeholder="Copy the wording from your report"></textarea></label><button class="ax-add">${S.sample?'Save in sample':'Save to records'}</button>${btn('cancel','Cancel')}</form>`;
    const form=$('form');form.scrollIntoView({block:'nearest'});
    form.onsubmit=event=>{
     event.stopPropagation();event.preventDefault();
     const note=$('textarea').value.trim();if(!note){$('textarea').focus();return;}
     const type=$('.ax-edit select').value;
     S.reports.unshift({id:Date.now(),date:$('input[type=date]').value,title:type+' · '+selected.name,src:'manual',cat:'Other',lab:'',fields:{'Body structure':selected.name,Type:type,Note:note,...(spot?{'Atlas point':spot.toArray().map(x=>x.toFixed(2)).join(',')}:{})}});
     spot=null;render();refresh();$('.ax-notes').scrollIntoView({block:'nearest'});
    };break
   }
   case 'cancel':spot=null;refresh();break;
  }
 });
 setView(api.studio?7:0);
 if(api.source){
  const linked=[...map.byName].filter(([,items])=>items.some(x=>String(x.r.id)===api.source));
  if(linked.length===1&&!map.other.some(x=>String(x.r.id)===api.source))select(find(linked[0][0]));
 }
 resize();observer=new ResizeObserver(resize);observer.observe(stage);frame=requestAnimationFrame(draw)
 if(api.resume){
   const {topic,current}=api.resume
   if(!current()){d.close();return}
   const mesh=find(topic)
   if(mesh)select(mesh)
   else if(['Heart','Lungs'].includes(topic))setView(topic==='Heart'?1:2)
   else if(['brain','Blood flow','Arteries','Veins'].includes(topic))setView(topic==='brain'?5:0,topic==='Blood flow'?'flow':topic.toLowerCase())
   else{d.close();toast('This structure is unavailable.');return}
   openGuide(topic,api.resume)
 }

}
