/* Doctine website · the one shared script. Every page works without it; it only adds conveniences.
   - Navigation groups: one open at a time; Escape or a click elsewhere closes them (focus returns to the group).
   - Figures marked .viz animate once when they first come into view (never for reduced motion). */
(() => {
  const groups = [...document.querySelectorAll(".nav-group, .menu")];
  groups.forEach((g) => g.addEventListener("toggle", () => { if (g.open) groups.forEach((o) => { if (o !== g) o.open = false; }); }));
  document.addEventListener("click", (e) => { groups.forEach((g) => { if (g.open && !g.contains(e.target)) g.open = false; }); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const open = groups.find((g) => g.open);
    if (open) { open.open = false; open.querySelector("summary").focus(); }
  });

  const figs = document.querySelectorAll(".viz");
  if (!figs.length) return;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window);
  if (still) { figs.forEach((f) => f.classList.add("in")); return; }
  document.documentElement.classList.add("viz-on");
  const io = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -12% 0px" });
  figs.forEach((f) => io.observe(f));
})();

// Progressive entrance effects. The document stays fully visible without scripting.
(() => {
  if (!document.querySelector("main .crumbs") || !window.IntersectionObserver ||
      matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      entry.target.classList.add("arrived");
      observer.unobserve(entry.target);
    }
  });
  document.querySelectorAll(".section-head, .related li, .avail > div, .demo-frame, .founder, .reqs li").forEach(item => {
    if (item.getBoundingClientRect().top > innerHeight) observer.observe(item);
  });
})();

// In-page reading tools. Contents are ordinary fragment links even without JS.
(() => {
  const tools = document.querySelector(".chapter-tools");
  if (!tools) return;
  const index = tools.querySelector("details"), line = tools.querySelector(".read-line");
  const update = () => {
    const progress = scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight);
    line.style.transform = 'scaleX(' + Math.min(1, progress) + ')';
  };
  update();
  addEventListener("scroll", update, {passive:true});
  addEventListener("resize", update);
  index.addEventListener("click", event => {
    const link = event.target.closest("a");
    if (link) {
      index.open = false;
      const heading = document.getElementById(link.hash.slice(1));
      if (heading) { heading.tabIndex = -1; heading.focus({preventScroll:true}); }
    }
  });
  document.addEventListener("click", e => { if (!tools.contains(e.target)) index.open = false; });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && index.open) {
      index.open = false;
      index.querySelector("summary").focus();
    }
  });
})();

// A decorative double helix, projected from two rotating ribbons of beads.
document.querySelectorAll(".strand").forEach(canvas => {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let visible = false, frame = 0, start = 0, angle = 0;
  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    if (canvas.width !== Math.round(w*d) || canvas.height !== Math.round(h*d)) {
      canvas.width = Math.round(w*d); canvas.height = Math.round(h*d);
    }
    ctx.setTransform(d,0,0,d,0,0); ctx.clearRect(0,0,w,h);
    ctx.translate(w/2,h/2); ctx.rotate(.54); ctx.scale(w/520,h/520);
    const beads = [];
    for (let i=-120; i<=120; i++) {
      const y=i*3.2, a=i*.055+angle;
      if (i%4===0) {
        const x=102*Math.sin(a);
        ctx.strokeStyle="rgba(141,181,174,.45)";
        ctx.beginPath();ctx.moveTo(-x,y);ctx.lineTo(x,y);ctx.stroke();
      }
      for (let j=0;j<2;j++) for(let k=0;k<4;k++) {
        const p=a+j*Math.PI+k*.07;
        beads.push([(102+k*7)*Math.sin(p),y,Math.cos(p),j,k]);
      }
    }
    beads.sort((a,b)=>a[2]-b[2]);
    for(const [x,y,z,j,k] of beads) {
      ctx.globalAlpha=(.72+z*.28)*(k===0?1:.58);
      ctx.fillStyle=j?"#F1DDB6":"#9CC2BC";
      ctx.beginPath();ctx.arc(x,y,(k===0?3:1.35)*(1+z*.45),0,Math.PI*2);ctx.fill();
      if(!k && z>0){ctx.fillStyle="white";ctx.beginPath();ctx.arc(x-1,y-1,1.3,0,Math.PI*2);ctx.fill()}
    }
  }
  function tick(ms) {
    if(ms-start>=32){angle+=Math.min(64,ms-start)*.00064;start=ms;draw()}
    frame=requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);draw();
    if(visible && !canvas.closest("[inert]") && !document.hidden && !reduced.matches && !navigator.connection?.saveData) frame=requestAnimationFrame(tick);
  }
  const panel = canvas.closest(".study");
  if (panel) new MutationObserver(sync).observe(panel, {attributes:true,attributeFilter:["inert"]});
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()}).observe(canvas);
  addEventListener("resize",sync); document.addEventListener("visibilitychange",sync);
  reduced.addEventListener("change",sync);
});

// The photograph and the interactive study share the same reserved space.
document.querySelectorAll('.visual-story').forEach(stage => {
  const button = stage.querySelector('.study-switch');
  const label = button.querySelector('span');
  const initial = label.textContent;
  const study = stage.querySelector('.study');
  const frame = stage.querySelector('.still-frame');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  function reveal(open) {
    stage.classList.toggle('show-study', open);
    study.inert = !open;
    study.setAttribute('aria-hidden', String(!open));
    button.setAttribute('aria-expanded', String(open));
    label.textContent = open ? 'View photograph' : initial;
  }
  button.hidden = false;
  button.addEventListener('click', () => reveal(study.inert));
  button.addEventListener('keydown', e => { if (e.key === 'Escape') reveal(false); });
  // Fine pointers move the light on the photoplate. Touch scrolling stays native.
  function reset() {
    frame.style.removeProperty('--light-x');
    frame.style.removeProperty('--light-y');
    frame.style.removeProperty('--lean');
  }
  stage.addEventListener('pointermove', event => {
    if (motion.matches || event.pointerType !== 'mouse') return;
    const rect = stage.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    frame.style.setProperty('--light-x', (100*x)+'%');
    frame.style.setProperty('--light-y', (100*(event.clientY-rect.top)/rect.height)+'%');
    frame.style.setProperty('--lean', (x-.5)*-2+'%');
  }, {passive:true});
  stage.addEventListener('pointerleave', reset);
  motion.addEventListener('change', reset);
});
