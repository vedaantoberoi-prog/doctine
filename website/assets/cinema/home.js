(()=>{
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const reduced=matchMedia('(prefers-reduced-motion:reduce)');

const vault=$('.vault'), list=$('#index');
$('.contents').onclick=()=>list.showModal();
list.onclick=e=>{if(e.target.closest('a,button')||e.target===list)list.close()};
let paused;
function motion(){
 paused=reduced.matches;
 document.body.classList.toggle('motion',!paused);
 document.body.classList.toggle('paused',paused);
 vault.classList.toggle('live',!paused);
 $('#show').hidden=paused;
}
motion();reduced.addEventListener('change',motion);
const steps=[['Add a report','Photograph a lab report or upload a PDF. Keep the original document alongside the values you confirm.','01　Upload'],['Check the details','Confirm the date, laboratory and values before adding them to your history.','02　HbA1c · 6.8%'],['Compare over time','Look at earlier results and the reports they came from. Ask Doctine AI to explain the pattern.','03　Three results'],['Share by choice','In development. Choose what a verified doctor can review and for how long.','04　Planned sharing']];
function accordion(el,arr,onSelect){
 el.innerHTML=arr.map(([h,p],i)=>'<button aria-expanded="false">'+(el.id==='steps'?'<span>0'+(i+1)+'</span>':'')+h+'</button><p hidden>'+p+'</p>').join('');
 const btns=[...el.querySelectorAll('button')];
 btns.forEach((b,i)=>b.onclick=()=>{const show=b.nextElementSibling.hidden;btns.forEach(x=>{x.setAttribute('aria-expanded',show&&b===x);x.nextElementSibling.hidden=!(show&&x===b)});if(show)onSelect?.(i)});
 btns[0].click();
}
accordion($('#steps'),steps,i=>{$('.readout').textContent=steps[i][2];$('.scan .sheet').style.transform='rotateX('+(17-i*5)+'deg) rotateY('+(8-i*6)+'deg) rotateZ('+(-10+5*i)+'deg)';if(!paused) $(".scanner").animate?.([{top:'8%',opacity:0},{opacity:1},{top:'86%',opacity:0}],{duration:1550})});
accordion($('#briefList'),[['Recent reports','Three HbA1c results, each linked to its original report.'],['Medicines','A list of medicines as recorded by the patient, ready to check together.'],['Questions for the visit','What could explain a change in my results? Does it matter that the lab changed?']]);
function tabs(selector,arr,cb,first=0){
 const el=$(selector);el.innerHTML=arr.map(a=>'<button>'+a[0]+'</button>').join('');
 const buttons=[...el.children];buttons.forEach((b,i)=>b.onclick=()=>{buttons.forEach(x=>x.setAttribute('aria-pressed',x===b));cb(arr[i],i)});buttons[first].click();return buttons
}
function show(el){el.classList.remove('changing');void el.offsetWidth;el.classList.add('changing')}
tabs('#productTabs',[['Overview','home','Keep your latest records and health information together. Explore these screens from a sample account.'],['Medicines','medicines','Keep the name and dose handy, along with the prescription they came from.'],['Doctine AI','ai','Ask questions about the records you choose to share. Check the answer against the source.']],([label,file,desc])=>{let img=$('.phone .screenView');img.style.backgroundImage='url(/assets/product/app-'+file+'.webp)';img.setAttribute('aria-label','Fictional sample account · '+label);$('#description').textContent=desc;show(img)});
tabs('#questions',[['How has my HbA1c changed?','Your three results rose from 6.1% to 6.8%. The latest test came from a different laboratory, which can affect comparisons.'],['Where did these numbers come from?','City Lab reported 6.1% in March and 6.4% in September 2025. Metro Diagnostics reported 6.8% in June 2026.'],['What should I ask my doctor?','You could ask how the change relates to your medical history, and whether the difference between labs matters.']],([q,a])=>{$('#reply').textContent=a;show($('#reply'));show($('.chart svg'))});
const rows=[['Blood tests',0,1,2,3,4],['Medicines',2,3,4],['Family history',2],['Blood pressure',3,4]];
$('#rows').innerHTML=rows.map(r=>'<div class="row"><span>'+r[0]+'</span>'+[0,1,2,3,4].map(i=>'<i class="'+(r.includes(i)?'has':'')+'" aria-label="'+(2022+i)+(r.includes(i)?' recorded':' no entry')+'"></i>').join('')+'</div>').join('');
let current=0,manual=false;
const years=tabs('#years',['A first blood test gives you a starting point.','A second report makes a comparison possible.','A medicine and family history add context.','Blood pressure readings join the annual blood tests.','Five years of results can now be reviewed together.'].map((s,i)=>[2022+i,s]),([y,txt],i)=>{current=i;$('#bigYear').textContent=y;$('#yearNote').textContent=txt;show($('.yearInfo p'));all('.row i').forEach((el,n)=>el.classList.toggle('chosen',n%5===i))});
all('.arrows button').forEach((b,i)=>b.onclick=()=>{manual=true;years[(current+(i?1:4))%5].click()});
$('#years').addEventListener('click',e=>{if(e.isTrusted)manual=true});
let timer;
const observer=new IntersectionObserver(entries=>entries.forEach(e=>{
 const el=e.target;
 if(el.id==='Timeline'){clearInterval(timer);if(e.isIntersecting&&!manual&&!paused)timer=setInterval(()=>{if(manual||paused||current===4)return clearInterval(timer);years[current+1].click()},1700)}
 if(!e.isIntersecting)return;
 el.classList.add('seen');if(el.classList.contains('scan'))el.classList.add('scanning');
 if(el.id!=='Timeline')observer.unobserve(el)
}),{threshold:.13,rootMargin:'0px 0px -8% 0px'});
all('.copy h2,.copy>p,.pad h2,.chart,.brief,.scan,.phones,.researchRow,.wrist,figure,#Timeline').forEach(el=>{if(!el.matches('figure,#Timeline,.brief'))el.classList.add('reveal');observer.observe(el)});
;(()=>{
const el=document.querySelector('#weave'),c=el.getContext('2d'),{sin,cos,PI}=Math
if(!c){vault.classList.remove("live");$("#show").hidden=true;return}
let W,H,L,t=0,prev=0,spread=0,target=0,scroll=.1,running=true
function size(){let d=Math.min(devicePixelRatio,1.65);W=el.clientWidth;H=el.clientHeight;L=Math.min(W,H);el.width=W*d;el.height=H*d;c.setTransform(d,0,0,d,W*d/2,H*d/2)}
size();new ResizeObserver(size).observe(el)
const sprites=['#b2f7e4','#ffcb94','#fcfff3'].map(color=>{
 let a=document.createElement('canvas');a.width=a.height=64
 let b=a.getContext('2d'),g=b.createRadialGradient(26,25,1,32,32,31)
 ;[[0,'#fff'],[.14,color],[.36,color+'99'],[.45,'#082e30'],[.5,color],[.54,color+'50'],[1,color+'00']].forEach(([p,v])=>g.addColorStop(p,v))
 b.fillStyle=g;b.fillRect(0,0,64,64);return a
})
function tag(x,y,z,i){
 c.save();c.translate(x,y);let s=L/520*(1+.12*z);c.scale(s,s);c.rotate(.04*sin(t+i))
 c.beginPath();c.roundRect(-62,-21,124,42,21)
 c.fillStyle='#103836f5';c.strokeStyle='#d2fff97d';c.lineWidth=.85;c.fill();c.stroke()
 c.strokeStyle='#ffc99a';c.lineWidth=1.6;c.lineJoin='round';c.lineCap='round'
 c.stroke(new Path2D(['M-49 1h5l3 -9 4 16 3 -7h5','M-43 -8h8m-6 0v6l-6 10h16l-6 -10v-6m-6 11h8','M-46 1l8 -8a5 5 0 0 1 7 7l-8 8a5 5 0 0 1 -7 -7m4 -4l7 7'][i]))
 c.font='500 13px Arial';c.fillStyle='#f6f5e9';c.fillText(['Heart rate','Lab results','Medicines'][i],-20,5);c.restore()
}
function paint(){
 c.clearRect(-W/2,-H/2,W,H)
 let cloud=[],k=Math.max(spread,Math.max(0,1-scroll*2.35)),angle=.37+.09*sin(t*.65)+.33*(scroll-.5)
 c.save();c.rotate(angle)
 for(let i=0;i<130;i++){
 let u=i*68.716, x=sin(u)*W*.67,y=cos(u*13)*H*.68+12*sin(t*.4+i)
 c.globalAlpha=.18+.14*sin(t+i);c.drawImage(sprites[i%3],x,y,5,5)
 }
 for(let j=0;j<2;j++)for(let i=-112;i<=112;i++){
 let v=i/112,a=v*5.4+j*PI+t*.79+scroll*2, y=v*H*.71
 for(let l=0;l<6;l++){
 let r=L*(.18+.012*l+.02*sin(4*v+t+l*.45)),q=a+l*.085+k*(l-2)*.83
 let x=r*sin(q)+k*L*.16*sin(v*7+2*l+t),z=cos(q)
 let dy=y+k*L*.07*cos(4*v+t+l)
 if(l===0&&i%8===0){
 c.globalAlpha=.24*(1-k);c.strokeStyle='#dff7eb';c.lineWidth=.75;c.beginPath();c.moveTo(x,dy);c.lineTo(0,y);c.stroke()
 }
 if(i%2===0||l===0)cloud.push([x,dy,z,L*(l===0?.028:.011)*(1+.4*z),l===0?j:l%3===0?2:j])
 }}
 cloud.sort((a,b)=>a[2]-b[2])
 for(const [x,y,z,r,i] of cloud){c.globalAlpha=.69+.31*z;c.drawImage(sprites[i],x-r/2,y-r/2,r,r)}
 c.restore()
 for(let i=0;i<3;i++){
 let a=t*.71+i*2.1,x=(i===1?1:-1)*(.26+.058*sin(a)+.035*k)*L,y=(i-1)*H*.234-H*.04+cos(a)*L*.036
 c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x*.5,y,x*.22,y+sin(a)*L*.09);c.strokeStyle='#fff7';c.stroke()
 tag(x,y,cos(a),i)
 }
}

let raf=0;
$('#show').onclick=()=>{
 target=1-target;
 $('#show').textContent=target?'Bring records together':'Separate records'
};
function loop(ms){
 raf=0;
 if(paused||!running||document.hidden)return;
 const box=vault.getBoundingClientRect();
 scroll=Math.max(0,Math.min(1,(innerHeight*.72-box.top)/innerHeight));
 let dt=Math.min(.06,(ms-prev)/1000);prev=ms;
 if(W&&H){t+=dt;spread+=(target-spread)*(1-Math.exp(-dt*4));paint()}
 raf=requestAnimationFrame(loop);
}
function resume(){if(!raf&&running&&!paused)raf=requestAnimationFrame(loop)}
new IntersectionObserver(([e])=>{running=e.isIntersecting;resume()}).observe(vault);
document.addEventListener('visibilitychange',resume);reduced.addEventListener('change',resume);
})();
(()=>{
 const tau=Math.PI*2,C=Math.cos,S=Math.sin;
 function bead(c,x,y,r,warm=false){
  if(r<.1)return;
  c.save();c.translate(x,y);
  const g=c.createRadialGradient(-r*.34,-r*.47,r*.04,0,0,r);
  const colors=warm?['#fffdf7','#fff2d9','#e4a771','#8e5944','#eeb886','#ffffdc']:['#fff','#e5fff8','#84bcb2','#164f53','#5a9992','#e0fff7'];
  [0,.14,.45,.78,.94,1].forEach((n,i)=>g.addColorStop(n,colors[i]));
  c.fillStyle=g;c.beginPath();c.arc(0,0,r,0,tau);c.fill();
  c.strokeStyle='#ffffffe0';c.lineWidth=Math.max(.5,r*.042);
  c.beginPath();c.arc(0,0,r*.83,3.52,4.84);c.stroke();
  c.restore()
 }
 function render(el){
  let w=0,h=0,visible=false,px=0,py=0,x=0,y=0,prev=0,t=0,id=0;
  const c=el.getContext('2d'),kind=el.dataset.art,parent=el.parentNode;
  if(!c)return;
  function size(){
   w=el.clientWidth;h=el.clientHeight;const d=Math.min(devicePixelRatio,2);
   el.width=w*d;el.height=h*d;c.setTransform(d,0,0,d,0,0);paint()
  }
  parent.addEventListener('pointermove',e=>{const rect=el.getBoundingClientRect();if(!w||!h)return;px=(e.clientX-rect.x)/w-.5;py=(e.clientY-rect.y)/h-.5},{passive:true});
  parent.addEventListener('pointerleave',()=>{px=py=0});
  const line=(p,q,color,weight=1)=>{c.lineWidth=weight;c.strokeStyle=color;c.beginPath();c.moveTo(...p);c.lineTo(...q);c.stroke()};
  function paint(){
   if(!w||!h)return;
   c.clearRect(0,0,w,h);
   const b=el.getBoundingClientRect(),progress=(innerHeight*.5-b.top-h*.5)/innerHeight;
   if(kind==='orbit'){
    const mobile=w<=760, R=mobile?w*.56:Math.min(w*.298,h*.48);
    const cx=w*(mobile?.56:.794)+x*28,cy=h*(mobile?.48:.51)+y*22;
    for(let j=0;j<3;j++){
     const a=(-.55+j*.095)+.08*S(t*.41)+x*.16;
     function project(u){
      const dx=R*(1+.085*j)*C(u),dy=R*(.59+j*.045)*S(u),z=S(u)*.54;
      const f=1/(1-.16*z);
      return [cx+(dx*C(a)-dy*S(a))*f,cy+(dy*C(a)+dx*S(a))*f,z]
     }
     for(let k=0;k<190;k++){
      const u=k*tau/190,p=project(u),q=project(u+tau/190);
      let alpha=(.33+.16*C(u*3+j))*(j===1?1:.68);
      if(p[2]<0&&p[0]>cx-R*.38)continue;
      line(p,q,'rgba(255,255,249,'+alpha+')',j===1?1.35:.85)
     }
     for(let k=0;k<2;k++){
      const u=[2.95,1.37,3.52][j]+k*3.65+.30*S(t*.47+j*1.3)+progress*.58;
      const [X,Y,Z]=project(u);
      if(Z<0&&X>cx-R*.38)continue;
      bead(c,X,Y,R*(k?.018:[.033,.049,.024][j])*(1+Z*.5),j===1)
     }
    }
    return
   }
   let nodes=[];
   const sz=Math.min(w,h);
   const turn=t*.17+x*1.2+progress*.75;
   function project(X,Y,Z){
    let a=kind==='helix'?.45+y*.4:-.44+y*.55;
    let xx=X*C(turn)+Z*S(turn),zz=Z*C(turn)-X*S(turn);
    let yy=Y*C(a)-zz*S(a);zz=Y*S(a)+zz*C(a);
    let theta=kind==='helix'?.62:-.43;
    let f=3.9/(4.3-zz);
    return [w*.5+sz*(xx*C(theta)-yy*S(theta))*f,h*.5+sz*(yy*C(theta)+xx*S(theta))*f,zz,f]
   }
   if(kind==='helix'){
    for(let j=0;j<=92;j++){
     const u=(j/92-.5)*1.47,v=u*7.8+t*.29;
     const strand=(p,d)=>project(.285*C(v+p)*d,u,.285*S(v+p)*d);
     const a=strand(0,1),b=strand(Math.PI,1);
     if(j%3===0){
      line(a,b,'#aedddd60',1);
      for(let k=1;k<8;k++)nodes.push([strand(0,1-k/4),.005,k===4])
     }
     for(let p of [a,b])nodes.push([p,j%3?.012:.026,j%9===0])
    }
   }else{
    for(let j=0;j<68;j++){
     const v=j/68*tau;let prev;
     for(let i=0;i<=185;i++){
      const u=i/185*tau,r=.345+.125*C(v+3*u);
      const p=project(r*C(u),r*S(u),.175*S(3*u)+.125*S(v+3*u));
      if(prev)line(prev,p,'rgba(166,233,210,'+(.28+.36*p[2])+')',.87);
      if(j%17===0&&i%37===0)nodes.push([p,.011,j===17]);
      prev=p
     }
    }
   }
   nodes.sort((a,b)=>a[0][2]-b[0][2]);
   for(const [[X,Y,Z,f],r,gold] of nodes){c.globalAlpha=Math.min(1,.87+Z*.85);bead(c,X,Y,r*sz*f,gold)}
   c.globalAlpha=1
  }
  function frame(now){
   if(!visible||document.hidden||document.body.classList.contains('paused')){id=0;prev=0;return}
   if(now-prev>=33){t+=Math.min(.05,(now-prev)/1000);prev=now;x+=(px-x)*.09;y+=(py-y)*.09;paint()}
   id=requestAnimationFrame(frame)
  }
  const start=()=>{if(!id&&visible)id=requestAnimationFrame(frame)};
  new IntersectionObserver(([e])=>{visible=e.isIntersecting;start()}).observe(el);
  new ResizeObserver(size).observe(el);new MutationObserver(start).observe(document.body,{attributes:true,attributeFilter:['class']});document.addEventListener('visibilitychange',start);size()
 }
 document.querySelectorAll('canvas[data-art]').forEach(render)
})();
;
(()=>{
 const section=document.querySelector('#Everyday'), scene=section.querySelector('.landscape'),img=scene.querySelector('.photo'), stats=section.querySelector('.run-stats');
 const values=[...stats.querySelectorAll('strong')];
 let parallax=0, counting=0,visible=false, played=false;
 function move(){
   parallax=0;
   if(paused){img.style.transform='';return}
   let box=scene.getBoundingClientRect();
   if(box.bottom<0||box.top>innerHeight)return;
   const t=Math.max(-1,Math.min(1,(innerHeight-box.height-2*box.top)/(innerHeight+box.height)));
   img.style.transform='translate3d(0,'+(t*5.7)+'%,0) scale('+(1.024+t*.023)+')';
 }
 function schedule(){if(!parallax)parallax=requestAnimationFrame(move)}
 addEventListener('scroll',schedule,{passive:true});addEventListener('resize',schedule);schedule();
 function numbers(t){
   const pace=Math.round(360-38*t);
   const data=[Math.round(94+t*38), (4.72+t*.28).toFixed(2),Math.floor(pace/60)+':'+String(pace%60).padStart(2,'0')];
   values.forEach((v,i)=>{if(v.textContent!==String(data[i]))v.textContent=data[i]});
 }
 function run(){
   cancelAnimationFrame(counting);
   if(paused||document.hidden||!visible){stats.classList.remove('drawing');numbers(1);return}
   if(played)return;
   played=true;stats.classList.add('drawing');
   const begin=performance.now();
   function step(now){
     const f=Math.min(1,Math.max(0,(now-begin)/1650));
     numbers(1-Math.pow(1-f,2.4));
     if(f<1)counting=requestAnimationFrame(step);
   }
   counting=requestAnimationFrame(step)
 }
 new IntersectionObserver(([e])=>{
   if(!e.isIntersecting){visible=false;played=false;run()}
   else if(e.intersectionRatio>=.58&&!visible){visible=true;run()}
 },{threshold:[0,.58]}).observe(stats);
 new MutationObserver(()=>{schedule();played=false;run()}).observe(document.body,{attributeFilter:['class']});
 document.addEventListener('visibilitychange',()=>{played=false;run()});
})();

})();
;(()=>{
 const scan=document.querySelector('.scan'),keys=[...document.querySelectorAll('#steps button')];
 keys.forEach((button,i)=>button.addEventListener('click',()=>scan.classList.toggle('plot',i>=2&&button.getAttribute('aria-expanded')==='true')));
 const reveal=new IntersectionObserver(entries=>entries.forEach(e=>{
  if(e.isIntersecting){e.target.classList.add('arrive');reveal.unobserve(e.target)}
 }),{threshold:.28});
 document.querySelectorAll('.panorama').forEach(el=>reveal.observe(el))
})();
