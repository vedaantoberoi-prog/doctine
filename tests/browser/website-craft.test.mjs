/**
 * Doctine · finish checks for the doctine.com website (website/), the details that make a site look made rather than
 * generated. Static checks read site.css and the pages; browser checks render every page at many widths, in light
 * and dark, the way Cloudflare Pages serves it.
 *
 *  - every public page has a description, canonical link, Open Graph and Twitter tags and a 1200×630 preview image
 *  - each colour family keeps one hue across all its shades (navy/slate, sage, amber, red)
 *  - fades use eased gradients (many stops), never a straight two-stop ramp
 *  - full-height sections use svh, never vh, so mobile pages don't jump when the toolbar moves
 *  - shadows are tinted by the surface they fall on, never neutral grey or black
 *  - code shows slashed zeros; highlights reach past their words; an opening quote at a line start hangs outside it
 *  - translucent fills stop at their translucent borders (overlapping parts are painted as one)
 *  - urgent notices say so in words and an icon, not colour alone
 *  - button and label text never wraps, nothing scrolls sideways, no small text is lighter than regular weight
 *  - every focusable element shows a focus ring, and focusing never changes an element's shape
 *  - the 3D scene never animates below 24 frames a second (it shows the still picture instead)
 */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, normalize, extname } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../website/", import.meta.url));
const repo = fileURLToPath(new URL("../../", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".js": "text/javascript", ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png" };
const resolve = (p) => { let f = decodeURIComponent(p.split(/[?#]/)[0]); if (f.endsWith("/")) f += "index.html"; f = normalize(join(root, f)); return f.startsWith(root) && existsSync(f) && statSync(f).isFile() ? f : null; };
const srv = createServer((q, r) => { const f = resolve(q.url); if (!f) { r.writeHead(404); return r.end("not found"); } r.writeHead(200, { "content-type": types[extname(f)] || "application/octet-stream" }); r.end(readFileSync(f)); });
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const BASE = `http://127.0.0.1:${srv.address().port}`;
const PAGES = ["/", "/platform/", "/personal-health-record/", "/platform/timeline/", "/ai/", "/platform/doctor-intelligence/", "/connected-care/", "/doctors/", "/doctors/verification/", "/care/consultations/", "/family-health/", "/preventive-health/", "/research/", "/research/longitudinal/", "/research/cardiometabolic/", "/research/multimodal/", "/research/health-models/", "/research/methodology/", "/genomics/", "/genomics/genetics-and-health/", "/genomics/pharmacogenomics/", "/partners/", "/trust/", "/trust/ai-transparency/", "/insights/", "/insights/where-did-that-number-come-from/", "/about/", "/medical-safety/", "/contact/", "/privacy/", "/terms/", "/individuals/", "/platform/records/", "/platform/knowledge/", "/care/clinical-notes/", "/care/specialists/", "/institutions/", "/research/wearables/", "/research/specialised-ai/", "/about/approach/", "/trust/security/", "/platform/medicines/", "/care/find-a-doctor/", "/doctors/join/"];

const results = []; const check = (name, ok, detail = "") => results.push((ok ? "PASS " : "FAIL ") + name + (detail ? "  — " + String(detail).slice(0, 600) : ""));
const html = Object.fromEntries(PAGES.map((p) => [p, readFileSync(resolve(p), "utf8")]));
const css = readFileSync(join(root, "assets/site.css"), "utf8");
const inlineStyles = Object.values(html).map((h) => [...h.matchAll(/style="([^"]*)"|<style>([\s\S]*?)<\/style>/g)].map((m) => m[1] || m[2]).join("\n")).join("\n");

// ---- meta tags and preview image -----------------------------------------------------------------------------------
{
  const need = [/<meta name="description" content="[^"]{50,}"/, /<link rel="canonical" href="https:\/\/doctine\.com\//, /<meta property="og:title" content="[^"]+"/,
    /<meta property="og:description" content="[^"]+"/, /<meta property="og:image" content="https:\/\/doctine\.com\/assets\/brand\/og-image\.png"/,
    /<meta property="og:image:alt" content="[^"]+"/, /<meta name="twitter:card" content="summary_large_image"/];
  const missing = PAGES.flatMap((p) => need.filter((re) => !re.test(html[p])).map((re) => `${p} ${re.source.slice(0, 40)}`));
  check("every page has a description, canonical link, Open Graph and Twitter tags", missing.length === 0, missing.join(" | "));
  const png = readFileSync(join(root, "assets/brand/og-image.png"));
  check("the preview image is a 1200×630 PNG", png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630);
}

// ---- colour: one hue per family --------------------------------------------------------------------------------------
{
  const hue = (r, g, b) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return null;
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; return h < 0 ? h + 360 : h; };
  const colours = [...new Set([...(css + inlineStyles).matchAll(/#([0-9A-Fa-f]{6})\b/g)].map((m) => m[1].toUpperCase()))].map((x) => [x, ...[0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16))])
    .concat([...(css + inlineStyles).matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)/g)].map((m) => [`rgb(${m[1]},${m[2]},${m[3]})`, +m[1], +m[2], +m[3]]));
  const FAMILIES = [["red", 0, 20, 8], ["amber", 30, 47, 40], ["sage", 150, 185, 170.4], ["navy", 205, 225, 213.3]];
  const off = [];
  for (const [name, r, g, b] of colours) {
    if (Math.max(r, g, b) - Math.min(r, g, b) < 3) continue; // white, black and true greys have no hue
    const h = hue(r, g, b); if (name === "F3F1EB") continue; // warm ivory: the page ground, a family of its own
    const fam = FAMILIES.find(([, lo, hi]) => h >= lo && h <= hi);
    if (!fam) { off.push(`${name} (${h.toFixed(1)}°, no family)`); continue; }
    if (Math.abs(h - fam[3]) > 1.5) off.push(`${name} ${h.toFixed(1)}° vs ${fam[0]} ${fam[3]}°`);
  }
  check("every shade of a colour keeps that colour's hue (within 1.5°, the limit of 8-bit colour)", off.length === 0, off.join(" | "));
}

// ---- gradients, viewport units, shadows, code, highlights, overlaps ----------------------------------------------------
{
  const grads = [...(css + inlineStyles).matchAll(/(linear|radial)-gradient\(([^;]*?)\)(?=[,;\s]*(?:[;}]|$|url|background))/gm)].map((m) => m[2]);
  const thin = grads.filter((g) => (g.match(/(#[0-9A-Fa-f]{6}|rgba?\([^)]*\))/g) || []).length < 6);
  check("fades are eased (many stops), never a straight two- or three-stop ramp", grads.length > 0 && thin.length === 0, thin.join(" | "));
  const vh = [...(css + inlineStyles).matchAll(/[\d.]+vh\b/g)].map((m) => m[0]);
  check("full-height layout uses svh, never vh (mobile pages don't jump when the toolbar moves)", vh.length === 0 && /100svh/.test(css), vh.join(" "));
  const greyShadow = [...css.matchAll(/box-shadow:[^;]*/g)].map((m) => m[0]).filter((s) => /rgba?\(0,\s*0,\s*0|#000\b|black|grey|gray/.test(s));
  check("shadows are tinted by their background, never black or grey", greyShadow.length === 0 && /--shadow-rgb/.test(css) && /\.window, \.band \{ --shadow-rgb/.test(css), greyShadow.join(" | "));
  check("code shows slashed zeros", /code, kbd, samp, pre, \.paper \{[^}]*slashed-zero/.test(css));
  check("highlights reach past their words and keep their shape across line breaks", /mark \{[^}]*margin-inline: -[^}]*box-decoration-break: clone/.test(css));
  check("translucent fills stop at their translucent borders", /background-clip: padding-box/.test(css));
  check("the focus ring is never removed", !/outline:\s*(none|0)\b/.test(css + inlineStyles) && /:focus-visible \{ outline: 3px solid/.test(css));
}

// ---- urgency in words; hanging quotes --------------------------------------------------------------------------------
{
  const urgent = PAGES.flatMap((p) => [...html[p].matchAll(/<div class="notice urgent"[^>]*>([\s\S]*?)<\/div>/g)].map((m) => [p, m[1]]));
  const bare = urgent.filter(([, body]) => !/<p class="flag"><svg[\s\S]*?<\/svg>Emergency<\/p>/.test(body)).map(([p]) => p);
  check("urgent notices say \"Emergency\" with an icon, not colour alone", urgent.length >= 2 && bare.length === 0, bare.join(" "));
  const unhung = PAGES.flatMap((p) => [...html[p].matchAll(/<(p|li|td|blockquote)(?: [^>]*)?>\s*(["“‘])/g)].map((m) => `${p} <${m[1]}>${m[2]}`));
  check("an opening quote mark at the start of a line hangs outside the text (class=\"hang\")", unhung.length === 0, unhung.join(" | "));
}

// ---- the 3D scene's frame-rate floor ----------------------------------------------------------------------------------
{
  const scene = readFileSync(join(repo, "bolt-3d/src/components/hero/HeroScene.tsx"), "utf8");
  const embed = readFileSync(join(repo, "bolt-3d/src/embed.tsx"), "utf8");
  check("3D scene: stays hidden until measured at 24 fps or more, and gives up below 24 fps (at once below 12)",
    /const MIN_FPS = 24;/.test(scene) && /<FrameRateFloor atFloor=\{dpr <= DPR_FLOOR\} onTooSlow=\{onTooSlow\} onSmooth=\{onSmooth\} \/>/.test(scene) && /onSmooth=\{\(\) => host\.classList\.add\('is-ready'\)\}/.test(embed) && /if \(fps < MIN_FPS \/ 2\)/.test(scene) && /onTooSlow=\{\(\) => \{[\s\S]*?setLive\(false\);[\s\S]*?classList\.remove\('is-ready'\)/.test(embed));
  const bundle = readFileSync(join(root, "assets/hero3d/hero3d.js"), "utf8");
  check("…and the published bundle is built from that source (the website 3D build workflow rebuilds it)", /classList\.remove\("is-ready"\)/.test(bundle));
}

// ---- in a browser: every page, many widths, light and dark -------------------------------------------------------------
const b = await chromium.launch();
const WIDTHS = [320, 340, 360, 375, 390, 414, 430, 480, 520, 560, 600, 640, 700, 768, 820, 860, 900, 960, 1024, 1100, 1139, 1140, 1280, 1440];
const wide = [], wrapped = [], light = [], errs = [];
for (const scheme of ["light", "dark"]) {
  const ctx = await b.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 900 } });
  await ctx.route("**/*", (r) => (r.request().url().startsWith(BASE) && !/hero3d\.js/.test(r.request().url()) ? r.continue() : r.abort()));
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(e.message));
  for (const p of PAGES) {
    await pg.goto(BASE + p); await pg.evaluate(() => document.fonts.ready);
    for (const w of WIDTHS) {
      await pg.setViewportSize({ width: w, height: 900 });
      const r = await pg.evaluate(() => {
        const out = { wide: document.documentElement.scrollWidth > innerWidth, wrapped: [], light: [] };
        const sel = ".btn, .seg button, .doses button, .toc a, .chip, .status, .connect-steps b, .connect-steps small, .signin, .menu summary";
        for (const el of document.querySelectorAll(sel)) {
          if (!el.offsetParent && getComputedStyle(el).position !== "fixed") continue;
          const tops = new Set(); const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent.trim()) continue; const rg = document.createRange(); rg.selectNodeContents(n);
            for (const rc of rg.getClientRects()) if (rc.width > 0) tops.add(Math.round(rc.top / 4));
          }
          const box = el.getBoundingClientRect();
          if (tops.size > 1 || el.scrollWidth > el.clientWidth + 1 || box.right > innerWidth + 0.5) out.wrapped.push((el.textContent.trim() || el.className).slice(0, 30));
        }
        for (const el of document.querySelectorAll("body *")) {
          if (!el.offsetParent || !(el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))) continue;
          const cs = getComputedStyle(el); if (parseFloat(cs.fontSize) < 18 && +cs.fontWeight < 400) out.light.push(`${el.tagName.toLowerCase()} ${cs.fontWeight} ${cs.fontSize}`);
        }
        return out;
      });
      if (r.wide) wide.push(`${p}@${w}/${scheme}`);
      for (const t of r.wrapped) wrapped.push(`${p}@${w}/${scheme}: ${t}`);
      for (const t of r.light) light.push(`${p}@${w}: ${t}`);
    }
  }
  // focus: Tab through each page; every stop shows a ring and keeps its shape
  const noRing = [];
  for (const w of [390, 1280]) {
    await pg.setViewportSize({ width: w, height: 900 });
    for (const p of PAGES) {
      await pg.goto(BASE + p);
      for (let i = 0; i < 40; i++) {
        await pg.keyboard.press("Tab");
        const f = await pg.evaluate(() => {
          const el = document.activeElement; if (!el || el === document.body) return null;
          const cs = getComputedStyle(el); const radius = cs.borderTopLeftRadius;
          el.blur(); const before = getComputedStyle(el).borderTopLeftRadius; el.focus({ focusVisible: true });
          return { ok: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2, same: before === radius, what: (el.textContent.trim() || el.getAttribute("aria-label") || el.tagName).slice(0, 24) };
        });
        if (!f) break;
        if (!f.ok || !f.same) noRing.push(`${p}@${w}/${scheme}: ${f.what}${f.ok ? " (changes shape)" : " (no ring)"}`);
      }
    }
  }
  check(`focus: every element reached with Tab shows a ring and keeps its shape (${scheme})`, noRing.length === 0, [...new Set(noRing)].join(" | "));
  await ctx.close();
}
check(`no page scrolls sideways at ${WIDTHS.length} widths from 320 to 1440px, light and dark`, wide.length === 0, wide.join(" "));
check("button and label text never wraps or spills, at every width", wrapped.length === 0, [...new Set(wrapped)].join(" | "));
check("no text under 18px is lighter than regular weight", light.length === 0, [...new Set(light)].join(" | "));
check("no JavaScript errors", errs.length === 0, errs.join(" | "));
await b.close(); srv.close();
console.log(results.join("\n"));
console.log(results.filter((r) => r.startsWith("PASS")).length + "/" + results.length + " passed");
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
