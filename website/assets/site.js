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
  const article = document.querySelector('main .prose') || document.querySelector('main');
  const count = document.createElement('span');
  const links = index.querySelectorAll('nav a');
  count.textContent = links.length + ' sections';
  index.querySelector('summary').append(count);
  const update = () => {
    const bounds = article.getBoundingClientRect();
    const progress = Math.max(0, (innerHeight - bounds.top) / Math.max(1, bounds.height));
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
    delete stage.dataset.visited;
    study.inert = !open;
    study.setAttribute('aria-hidden', String(!open));
    button.setAttribute('aria-expanded', String(open));
    label.textContent = open ? 'Back to overview' : initial;
  }
  button.hidden = false;
  const prompt = document.createElement('span');
  prompt.className = 'study-caption';
  prompt.textContent = document.querySelector('main .eyebrow')?.textContent || 'Doctine';
  study.prepend(prompt);
  reveal(false);
  button.addEventListener('click', () => reveal(button.getAttribute('aria-expanded') !== 'true'));
  stage.addEventListener('keydown',e=>{
    if(e.key==='Escape' && stage.classList.contains('show-study')){reveal(false);button.focus({preventScroll:true})}
    if(e.key==='Tab'&&!e.shiftKey&&e.target===button&&stage.classList.contains('show-study')&&stage.querySelector('.topic-map')&&!stage.dataset.visited){
      e.preventDefault();stage.dataset.visited='yes';stage.querySelector('.topic-map a').focus({preventScroll:true});
    }
  });
  stage.querySelectorAll('.topic-map a').forEach(link=>link.addEventListener('click',()=>{
    const heading=document.getElementById(link.hash.slice(1));
    reveal(false);
    if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true})}
  }));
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

// Keep the complete directory available without scripting.
(() => {
  const narrow = matchMedia("(max-width: 639px)");
  document.querySelectorAll(".foot-grid > div > h2").forEach((heading, i) => {
    const list = heading.nextElementSibling;
    if (!list || list.tagName !== "UL") return;
    const label = heading.textContent;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    list.id ||= "footer-links-" + i;
    button.setAttribute("aria-controls", list.id);
    function expand(on) {
      list.hidden = !on;
      button.setAttribute("aria-expanded", String(on));
    }
    button.onclick = () => expand(list.hidden);
    function layout() {
      heading.replaceChildren(narrow.matches ? button : label);
      expand(!narrow.matches || list.contains(document.activeElement));
    }
    layout();
    narrow.addEventListener("change", layout);
  });
})();

// Fictional walkthrough. No form, personal information, storage or requests.
(() => {
  if (!window.HTMLDialogElement?.prototype.showModal) return;
  const demo = document.createElement("dialog");
  demo.className = "consult-demo";
  demo.setAttribute("aria-labelledby", "consult-title");
  demo.setAttribute("aria-describedby", "consult-note");
  demo.innerHTML = '<button type="button" class="dismiss" aria-label="Close demo">×</button><p class="progress"></p><h2 id="consult-title" tabindex="-1"></h2><p id="consult-note"></p><div class="choices"></div><div class="steps"><button type="button" class="previous">Back</button><button type="button" class="btn advance"></button></div>';
  document.body.append(demo);
  const get = s => demo.querySelector(s);
  const stages = ["Choose a specialty", "Pick a sample time", "Review your example", "Demo complete"];
  const choices = [["General medicine", "Dermatology", "Paediatrics"], ["10:30 am IST", "2:00 pm IST", "5:30 pm IST"]];
  let origin, step, selected;
  function render() {
    get(".progress").textContent = "Consultation demo" + (step < 3 ? " · " + (step + 1) + " of 3" : "");
    get("h2").textContent = stages[step];
    get("#consult-note").textContent = step === 3 ? "Nothing was booked or shared." : "Fictional example only. Live appointments are not available.";
    const panel = get(".choices");
    panel.replaceChildren();
    if (step < 2) {
      choices[step].forEach((value, i) => {
        const label = document.createElement("label");
        const option = document.createElement("input");
        option.type = "radio";
        option.name = "example";
        option.checked = selected[step] === i;
        option.onchange = () => { selected[step] = i; };
        label.append(option, value);
        panel.append(label);
      });
    } else if (step === 2) {
      selected.forEach((i, group) => {
        const line = document.createElement("p");
        line.textContent = choices[group][i];
        panel.append(line);
      });
    } else {
      const link = document.createElement("a");
      link.href = "/care/consultations/";
      link.textContent = "How consultations will work →";
      panel.append(link);
    }
    get(".previous").hidden = !step;
    get(".previous").textContent = step === 3 ? "Start again" : "Back";
    get(".advance").textContent = ["Choose a time", "Review", "Finish demo", "Close"][step];
    get("h2").focus({preventScroll:true});
    demo.scrollTop = 0;
  }
  function reset() { selected = [0, 0]; step = 0; render(); }
  get(".dismiss").onclick = () => demo.close();
  get(".advance").onclick = () => { if (step === 3) return demo.close(); step++; render(); };
  get(".previous").onclick = () => { if (step === 3) return reset(); step--; render(); };
  demo.onclose = () => { get(".choices").replaceChildren(); origin?.focus(); };
  document.querySelectorAll("[data-booking]").forEach(link => link.addEventListener("click", event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const menu = link.closest("details");
    origin = menu?.querySelector("summary") || link;
    if (menu) menu.open = false;
    demo.showModal();
    reset();
  }));
})();
