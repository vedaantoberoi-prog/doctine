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
