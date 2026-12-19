// Keep the still until a decoded frame is ready. Only load visible films.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  if (navigator.connection?.saveData || !window.IntersectionObserver) return;
  const world = document.querySelector('[data-world]');
  const clips = new Map();
  const observer = new IntersectionObserver(entries => {
    for (const e of entries) {
      const c = clips.get(e.target);
      c.visible = e.isIntersecting;
      c.sync();
    }
  });
  function mount(host, frame, id, control = host) {
    if (!host || !frame || !id) return;
    const v = document.createElement('video');
    v.className = 'reel';
    v.setAttribute('aria-hidden','true');
    v.muted = v.defaultMuted = v.playsInline = v.loop = true;
    v.disablePictureInPicture = true;
    v.preload = 'none';
    v.width = 1; v.height = 1;
    frame.append(v);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'film-control';
    btn.hidden = true;
    control.append(btn);
    let paused = false;
    const c = { visible:false, sync() {
      const hidden = reduce.matches || host.classList.contains('show-study') ||
        (frame === world && (document.documentElement.classList.contains('portrait')));
      v.hidden = hidden;
      btn.hidden = hidden || !v.classList.contains('playing');
      if (hidden || paused || !c.visible || document.hidden) return v.pause();
      if (!v.src) v.src = '/assets/motion/' + id + '.mp4';
      if (v.paused) v.play().catch(() => {});
    }};
    function label() {
      btn.setAttribute('aria-label', paused ? 'Play background video' : 'Pause background video');
      btn.classList.toggle('stopped',paused);
    }
    btn.onclick = () => { paused = !paused; label(); c.sync(); };
    label();
    v.onplaying = () => { v.classList.add('playing'); btn.hidden = v.hidden; };
    v.onerror = () => { v.classList.remove('playing'); btn.hidden = true; };
    clips.set(host,c);
    observer.observe(host);
    const changes = new MutationObserver(c.sync);
    for (const el of frame === world ? [world,document.documentElement] : [host])
      changes.observe(el,{attributes:true, attributeFilter:['class']});
  }
  const q = s => document.querySelector(s);
  const still = q('.still-frame img');
  const vista = q('.vista');
  const source = still?.getAttribute('src') || vista?.style.getPropertyValue('--field');
  mount(q('.visual-story') || vista, still?.parentElement || vista, source?.match(/field\/(\d+)/)?.[1]);
  mount(q('#Home'),world,94);
  mount(q('.lab'),q('.lab .field-image'),61);
  mount(q('.listening'),q('.listening .field-image'),13);
  mount(q('#Everyday'),q('.ridge-photo'),212);
  const update = () => clips.forEach(c=>c.sync());
  document.addEventListener('visibilitychange',update);
  reduce.addEventListener('change',update);
})();
