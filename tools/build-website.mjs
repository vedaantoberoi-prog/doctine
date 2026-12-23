/**
 * Doctine · website release package.
 *   node tools/build-website.mjs           brings every page in step, then writes dist/doctine-website.zip
 *   node tools/build-website.mjs --check   fails if any page is out of step (run the line above to fix it)
 *
 * The site is plain HTML. One build step keeps the parts every page shares from drifting apart:
 *  - Header and footer: written into each page from website/_partials/, with aria-current="page" on the current link
 *    and data-current on the navigation group that holds it.
 *  - Feature status: every <span class="status" data-cap="key"> gets its colour and words from website/status.json,
 *    the single source of what is available now, in development, a research direction or planned.
 *  - Breadcrumbs: a page with <nav class="crumbs"> gets matching BreadcrumbList structured data.
 *  - Sitemap: website/sitemap.xml lists every page except the 404 page and the sample-records redirect.
 *  - Asset fingerprints: pages link /assets/site.css?v=<first 10 hex of its SHA-256> (and fonts.css, site.js, the 3D
 *    bundle), so a changed file gets a new address at once and an unchanged one stays cached.
 * The zip leaves out dotfiles (except .well-known/security.txt), README.md and the partials.
 */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join, relative, sep } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url)), site = join(root, "website");
const ORIGIN = "https://doctine.com";
const ASSETS = ["/assets/site.css", "/assets/fonts/fonts.css", "/assets/hero3d/hero3d.js", "/assets/site.js", "/assets/demos.js", "/assets/interest.js", "/assets/cinema/home.css", "/assets/cinema/home.js", "/assets/field/film.css", "/assets/motion/reel.css", "/assets/motion/reel.js", "/assets/life/explore.js"];
const hash = (p) => createHash("sha256").update(readFileSync(join(site, p))).digest("hex").slice(0, 10);
const v = Object.fromEntries(ASSETS.map((a) => [a, hash(a)]));
const status = JSON.parse(readFileSync(join(site, "status.json"), "utf8"));
const header = readFileSync(join(site, "_partials/header.html"), "utf8").trim();
const footer = readFileSync(join(site, "_partials/footer.html"), "utf8").trim();

const pages = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (n === "app-preview" || n === "_partials" || n.startsWith(".")) continue; if (statSync(p).isDirectory()) walk(p); else if (n.endsWith(".html")) pages.push(p); } };
walk(site);
const urlOf = (p) => { const r = relative(site, p).split(sep).join("/"); return r === "index.html" ? "/" : r.endsWith("/index.html") ? "/" + r.slice(0, -"index.html".length) : "/" + r; };
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const problems = [];
function build(p, src) {
  const url = urlOf(p);
  let out = src;
  // shared header and footer, with the current page marked
  const mark = (html) => html.replace(/<a ([^>]*?)href="([^"]+)"([^>]*)>/g, (m, a, href, b) => (href === url ? `<a ${a}href="${href}"${b} aria-current="page">` : m));
  if (/<header class="site-head">[\s\S]*?<\/header>/.test(out)) {
    let h = mark(header);
    h = h.replace(/<details class="nav-group">([\s\S]*?)<\/details>/g, (m, inner) => (inner.includes('aria-current="page"') ? m.replace('<details class="nav-group">', '<details class="nav-group" data-current="">') : m));
    out = out.replace(/<header class="site-head">[\s\S]*?<\/header>/, () => h);
  }
  if (/<footer class="site-foot">[\s\S]*?<\/footer>/.test(out)) out = out.replace(/<footer class="site-foot">[\s\S]*?<\/footer>/, () => footer);
  // feature status from status.json
  out = out.replace(/<span class="status[^"]*" data-cap="([\w-]+)"([^>]*)>[^<]*<\/span>/g, (m, key, rest) => {
    const s = status[key];
    if (!s || key.startsWith("_")) { problems.push(`${url}: unknown status key "${key}"`); return m; }
    return `<span class="status ${s.status}" data-cap="${key}"${rest}>${esc(s.label || status._labels[s.status])}</span>`;
  });
  // status words without a label's colour (the homepage walkthrough's step tabs)
  out = out.replace(/<text([^>]*) data-cap="([\w-]+)">[^<]*<\/text>/g, (m, attrs, key) => {
    const s = status[key];
    if (!s || key.startsWith("_")) { problems.push(`${url}: unknown status key "${key}"`); return m; }
    return `<text${attrs} data-cap="${key}">${esc(s.label || status._labels[s.status])}</text>`;
  });
  out = out.replace(/<small data-cap="([\w-]+)">[^<]*<\/small>/g, (m, key) => {
    const s = status[key];
    if (!s || key.startsWith("_")) { problems.push(`${url}: unknown status key "${key}"`); return m; }
    return `<small data-cap="${key}">${esc(s.label || status._labels[s.status])}</small>`;
  });
  // breadcrumb structured data, generated from the visible breadcrumbs
  out = out.replace(/\n?<script type="application\/ld\+json" data-gen="crumbs">[\s\S]*?<\/script>/, "");
  const crumbs = out.match(/<nav class="crumbs"[^>]*>([\s\S]*?)<\/nav>/);
  if (crumbs) {
    const items = [...crumbs[1].matchAll(/<a href="([^"]+)">([^<]+)<\/a>|<span aria-current="page">([^<]+)<\/span>/g)].map((m, i) => ({
      "@type": "ListItem", position: i + 1, name: (m[2] || m[3]).trim(), item: ORIGIN + (m[1] || url) }));
    const title = (out.match(/<title>([^<]+)<\/title>/) || [])[1] || "";
    const desc = (out.match(/<meta name="description" content="([^"]+)"/) || [])[1] || "";
    const graph = { "@context": "https://schema.org", "@graph": [
      { "@type": "WebPage", "@id": ORIGIN + url + "#page", url: ORIGIN + url, name: title, description: desc, inLanguage: "en-IN", isPartOf: { "@id": ORIGIN + "/#site" }, publisher: { "@id": ORIGIN + "/#org" } },
      { "@type": "BreadcrumbList", itemListElement: items }] };
    out = out.replace("</head>", `<script type="application/ld+json" data-gen="crumbs">${JSON.stringify(graph).replace(/</g, "\\u003c")}</script>\n</head>`);
  }
  // the shared script, once, before </body>
  if (!/<script src="\/assets\/site\.js[^"]*" defer><\/script>/.test(out)) out = out.replace("</body>", '<script src="/assets/site.js" defer></script>\n</body>');
  // asset fingerprints
  for (const a of ASSETS) {
    const re = new RegExp(a.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + "(\\?v=[0-9a-f]+)?(?=['\"])", "g");
    out = out.replace(re, `${a}?v=${v[a]}`);
  }
  return out;
}

const check = process.argv.includes("--check");
const stale = [];
for (const p of pages) {
  const src = readFileSync(p, "utf8"), out = build(p, src);
  if (out !== src) { if (check) stale.push(relative(root, p)); else writeFileSync(p, out); }
}
const listed = pages.map(urlOf).filter((u) => u !== "/404.html").sort((a, b) => (a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)));
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.map((u) => `  <url><loc>${ORIGIN}${u}</loc></url>`).join("\n")}\n</urlset>\n`;
const smPath = join(site, "sitemap.xml");
if (readFileSync(smPath, "utf8") !== sitemap) { if (check) stale.push("website/sitemap.xml"); else writeFileSync(smPath, sitemap); }
if (problems.length) { console.error("build-website: " + problems.join("; ")); process.exit(1); }
if (check) {
  if (stale.length) { console.error("build-website: out of step: " + stale.join(", ") + " (run node tools/build-website.mjs)"); process.exit(1); }
  console.log("build-website: every page is in step (header, footer, status labels, breadcrumbs, sitemap, fingerprints)"); process.exit(0);
}
mkdirSync(join(root, "dist"), { recursive: true }); rmSync(join(root, "dist/doctine-website.zip"), { force: true });
execFileSync("zip", ["-qr", "../dist/doctine-website.zip", ".", "-x", ".*", "-x", "README.md", "-x", "_partials/*", "-x", "assets/IMAGE_CREDITS.md"], { cwd: site, stdio: "inherit" });
// Dotfiles stay out, except the security contact, which must be served at /.well-known/security.txt.
execFileSync("zip", ["-q", "../dist/doctine-website.zip", ".well-known/security.txt"], { cwd: site, stdio: "inherit" });
console.log("build-website: built " + pages.length + " pages and the sitemap (" + ASSETS.map((a) => a.split("/").pop() + "=" + v[a]).join(", ") + "); wrote dist/doctine-website.zip");
