// The family scene keeps a static, accessible poster. Draw just the sunlit seed heads.
(() => {
 const home = document.getElementById('Home');
 const still = matchMedia('(prefers-reduced-motion: reduce)');
 const root = document.documentElement;
 if (!window.IntersectionObserver || navigator.connection?.saveData) return;
 const host = home || document.querySelector('.visual-story .still-frame img[src*="ribbon"]')?.parentElement;
 if (!host) return;
 const canvas = document.createElement('canvas');
 canvas.setAttribute('aria-hidden','true');
 canvas.className = home ? 'light' : 'threads';
 const c = canvas.getContext('2d');
 if (!c) return;
 host.append(canvas);
 if(!home)host.classList.add('live-threads');
 const control = document.createElement('button');
 control.className='film-control';
 control.type='button';
 const stage=home || host.closest('.visual-story');
 (home ? home.querySelector('.bottom') : stage).append(control);
 let visible=false, paused=false, raf=0, phase=0, last=0, w=0, h=0;
 const grasses=Array.from({length:48},(_,i)=>({
   x:.57+.43*((i*.618)%1), length:.06+.21*((i*.781)%1), bend:Math.sin(i*9)*.035, seed:i*1.76
 }));
 function draw(t) {
  c.clearRect(0,0,w,h);
  if(home) {
   if(w<760) {
    const glow=c.createRadialGradient(w*.27,h*.18,0,w*.27,h*.18,w*.38);
    glow.addColorStop(0,'rgba(255,225,137,'+(.14+.075*Math.sin(t))+')');
    glow.addColorStop(1,'rgba(255,181,71,0)');
    c.fillStyle=glow;c.fillRect(0,0,w,h*.52);
   }
   for(const blade of grasses){
    const x=blade.x*w, y=h*(1-blade.length), dx=h*(blade.bend+.009*Math.sin(t*1.5+blade.seed)+.009*Math.sin(t*.8+x*.009));
    c.strokeStyle='rgba(243,189,113,.21)';c.lineWidth=.8;
    c.beginPath();c.moveTo(x,h);c.quadraticCurveTo(x-dx*.25,h*.92,x+dx,y);c.stroke();
    c.fillStyle='rgba(251,196,108,'+(.23+.12*Math.sin(t+blade.seed))+')';
    c.beginPath();c.ellipse(x+dx,y,1.5,5,Math.atan2(dx,-h*blade.length),0,Math.PI*2);c.fill();
   }
  } else {
   for(let i=0;i<52;i++){
    c.beginPath();
    c.strokeStyle=i===27?'#db93af':'rgba(154,238,214,'+(.13+i/170)+')';
    c.lineWidth=i===27?2:1;
    for(let x=-2;x<w+5;x+=5){
     const u=x/w;
     const y=h*(.4+.15*Math.sin(u*7+t*.48+i*.046)+.06*Math.cos(u*12-t*.31)+(i-26)*.006);
     c.lineTo(x,y);
    }
    c.stroke();
   }
  }
 }
 function resize(){
  w=host.clientWidth;h=host.clientHeight;
  if(!w||!h)return;
  const d=Math.min(devicePixelRatio||1,1.25,1440/w);
  canvas.width=w*d;canvas.height=h*d;c.setTransform(d,0,0,d,0,0);draw(phase);
 }
 function tick(now){
  if(now-last>=50){phase+=Math.min(100,now-last)/1000;draw(phase);last=now}
  raf=requestAnimationFrame(tick);
 }
 function sync(){
  cancelAnimationFrame(raf);
  const off=still.matches||stage.classList.contains('show-study')||(home&&(root.classList.contains('lab-mode')||home.dataset.view));
  control.hidden=canvas.hidden=!!off;
  control.setAttribute('aria-label',paused?'Play background motion':'Pause background motion');
  control.classList.toggle('stopped',paused);
  if(visible&&!off&&!paused&&!document.hidden){last=performance.now();raf=requestAnimationFrame(tick)}
 }
 control.onclick=()=>{paused=!paused;sync()};
 new IntersectionObserver(([e])=>{visible=e.isIntersecting;sync()}).observe(host);
 new MutationObserver(sync).observe(home?root:stage,{attributes:true,attributeFilter:['class']});
 if(home)new MutationObserver(sync).observe(home,{attributes:true,attributeFilter:['data-view']});
 if(window.ResizeObserver)new ResizeObserver(resize).observe(host);
 else addEventListener('resize',resize);
 still.addEventListener('change',sync);document.addEventListener('visibilitychange',sync);
 resize();sync();
})();
