/* Doctine website · interactive demonstrations (fictional data only). Loaded only by pages that have one.
   Each demonstration shows its full content without this script; the script adds the interaction.
   - [data-tabs]: a tab list whose buttons show one panel at a time (arrow keys move between tabs).
   - [data-filter]: buttons that show or hide items by kind inside a target list.
   - [data-series]: a slider that reveals a fictional series point by point.
   - [data-toggle]: a button that switches a class on a target, for "show the context" style views. */
(() => {
  // ---- tabs
  document.querySelectorAll("[data-tabs]").forEach((list) => {
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const panels = tabs.map((t) => document.getElementById(t.getAttribute("aria-controls")));
    const show = (i, focus) => {
      tabs.forEach((t, j) => { t.setAttribute("aria-selected", String(i === j)); t.tabIndex = i === j ? 0 : -1; panels[j].hidden = i !== j; });
      if (focus) tabs[i].focus();
    };
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => show(i));
      t.addEventListener("keydown", (e) => {
        const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (k) { e.preventDefault(); show((i + k + tabs.length) % tabs.length, true); }
        if (e.key === "Home") { e.preventDefault(); show(0, true); }
        if (e.key === "End") { e.preventDefault(); show(tabs.length - 1, true); }
      });
    });
    list.hidden = false;
    show(Math.max(0, tabs.findIndex((t) => t.getAttribute("aria-selected") === "true")));
  });

  // ---- filters
  document.querySelectorAll("[data-filter]").forEach((bar) => {
    const target = document.getElementById(bar.dataset.filter);
    const btns = [...bar.querySelectorAll("button[data-kind]")];
    const apply = () => {
      const on = new Set(btns.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.kind));
      target.querySelectorAll("[data-kind]").forEach((el) => { el.hidden = !on.has(el.dataset.kind); });
      const live = bar.querySelector("[data-filter-count]");
      if (live) live.textContent = `${[...target.querySelectorAll("[data-kind]")].filter((el) => !el.hidden).length} entries shown`;
    };
    btns.forEach((b) => b.addEventListener("click", () => { b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); apply(); }));
    bar.hidden = false; apply();
  });

  // ---- series
  document.querySelectorAll("[data-series]").forEach((box) => {
    const range = box.querySelector('input[type="range"]');
    const pts = [...box.querySelectorAll("[data-i]")];
    const line = box.querySelector("[data-points]");
    const all = line ? line.dataset.points.trim().split(/\s+/) : [];
    const out = box.querySelector("output");
    const notes = [...box.querySelectorAll("[data-note]")];
    const apply = () => {
      const n = Number(range.value);
      pts.forEach((p) => { p.style.opacity = Number(p.dataset.i) < n ? 1 : 0; });
      if (line) line.setAttribute("points", all.slice(0, n).join(" "));
      if (out) out.textContent = n === 1 ? "1 result" : `${n} results`;
      notes.forEach((el) => { el.hidden = Number(el.dataset.note) !== n; });
    };
    range.addEventListener("input", apply);
    range.closest("[hidden]")?.removeAttribute("hidden");
    range.value = range.min; apply();
  });

  // ---- toggles
  document.querySelectorAll("[data-toggle]").forEach((b) => {
    const t = document.getElementById(b.dataset.toggle), cls = b.dataset.toggleClass || "on";
    b.addEventListener("click", () => { const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", String(on)); t.classList.toggle(cls, on); });
    b.hidden = false;
  });
})();
