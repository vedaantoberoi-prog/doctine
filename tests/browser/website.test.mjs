/**
 * Doctine · the doctine.com website (website/), served as a static site the way Cloudflare Pages serves it.
 * Checks that every page shares one header and footer, every internal link and asset exists, features that aren't
 * available are labelled as such, claims we can't support stay out, and no page scrolls sideways from 320px up.
 */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, normalize, extname } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../website/", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml" };
const resolve = (p) => { let f = decodeURIComponent(p.split(/[?#]/)[0]); if (f.endsWith("/")) f += "index.html"; f = normalize(join(root, f)); return f.startsWith(root) && existsSync(f) && statSync(f).isFile() ? f : null; };
const srv = createServer((q, r) => { const f = resolve(q.url); if (!f) { r.writeHead(404); return r.end("not found"); } r.writeHead(200, { "content-type": types[extname(f)] || "application/octet-stream" }); r.end(readFileSync(f)); }).listen(0);
const BASE = `http://127.0.0.1:${srv.address().port}`;
const PAGES = ["/", "/platform/", "/personal-health-record/", "/platform/timeline/", "/ai/", "/platform/doctor-intelligence/", "/connected-care/", "/doctors/", "/doctors/verification/", "/care/consultations/", "/family-health/", "/preventive-health/", "/research/", "/research/longitudinal/", "/research/cardiometabolic/", "/research/multimodal/", "/research/health-models/", "/research/methodology/", "/genomics/", "/genomics/genetics-and-health/", "/genomics/pharmacogenomics/", "/trust/", "/trust/ai-transparency/", "/insights/", "/insights/where-did-that-number-come-from/", "/about/", "/medical-safety/", "/contact/", "/privacy/", "/terms/", "/platform/records/", "/platform/knowledge/", "/institutions/", "/research/wearables/", "/about/vision/", "/trust/security/", "/platform/medicines/", "/care/find-a-doctor/", "/doctors/join/", "/trust/clinical-governance/", "/trust/data-and-consent/", "/research/collaborate/"];

const results = []; const check = (name, ok, detail = "") => results.push((ok ? "PASS " : "FAIL ") + name + (detail ? "  — " + detail : ""));
const html = Object.fromEntries(PAGES.map((p) => [p, readFileSync(resolve(p), "utf8")]));
const between = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const strip = (s) => s.replace(/ aria-current="page"/g, "").replace(/ data-current=""/g, ""); // the current page and its menu group are marked per page

// structure shared by every page
const head0 = strip(between(html["/"], '<header class="site-head">', "</header>")), foot0 = between(html["/"], '<footer class="site-foot">', "</footer>");
check("every page has the same header and footer", PAGES.every((p) => strip(between(html[p], '<header class="site-head">', "</header>")) === head0 && between(html[p], '<footer class="site-foot">', "</footer>") === foot0));
check("every page uses the shared stylesheet and has one h1", PAGES.every((p) => /href="\/assets\/site\.css\?v=[0-9a-f]{10}"/.test(html[p]) && (html[p].match(/<h1[\s>]/g) || []).length === 1));
{ const { execFileSync } = await import("node:child_process"); let ok = true; try { execFileSync(process.execPath, [new URL("../../tools/build-website.mjs", import.meta.url).pathname, "--check"], { stdio: "pipe" }); } catch { ok = false; }
  check("every page links the current fingerprint of site.css, fonts.css and the 3D bundle, so updates reach returning visitors at once (node tools/build-website.mjs)", ok); }
check("support addresses are kept out of Cloudflare's email rewriting, so they work without its script", PAGES.every((p) => !/mailto:/.test(html[p].replace(/<!--email_off-->[\s\S]*?<!--\/email_off-->/g, ""))));
const internal = [...new Set(PAGES.flatMap((p) => [...html[p].matchAll(/(?:href|src)="(\/[^"]*)"/g)].map((m) => m[1])))];
const broken = internal.filter((u) => !resolve(u));
check("every internal link and asset exists", broken.length === 0, broken.join(" "));
const anchors = PAGES.flatMap((p) => [...html[p].matchAll(/href="\/#([\w-]+)"/g)].map((m) => m[1])).filter((id) => !html["/"].includes(`id="${id}"`));
check("links to homepage sections point at real sections", anchors.length === 0, anchors.join(" "));
{ const fs = await import("node:fs"); const b = fs.readFileSync(new URL("../../website/assets/hero3d/hero3d.js", import.meta.url), "utf8");
  check("3D hero: loads only where WebGL works and not when saving data; the text needs no script", /data-world aria-hidden="true"/.test(html["/"]) && (html["/"].match(/data-scene="/g) || []).length === 4 && /saveData/.test(html["/"]) && /getContext\('webgl/.test(html["/"]) && /<h1 id="hero-title"[^>]*>/.test(html["/"]));
  check("3D hero bundle: no router, database client or websockets inside", !/react-router|supabase|realtime-js|new WebSocket/.test(b), String(b.length)); }
check("homepage tells the connected-health story in the brief's twelve parts, with honest status labels", ["Your health has a history. It should have a future.", "Your health is recorded everywhere, and kept nowhere.", "Every report, in order, with its source.", "Ask how a result has changed. See where every number came from.", "Your history, ready before the consultation begins.", "What you take, and what your doctor prescribed, in one place.", "One result is a moment. Years of results are a history.", "Health happens between appointments.", "Some of your history belongs to your family.", "The questions we're working on.", "Ambitious in direction. Precise in claims.", "One record. More connected care. A more informed future."].every((t) => html["/"].includes(t)) && /Health across the family <span class="status later"/.test(html["/"]) && /Connected devices <span class="status later" data-cap="wearables"/.test(html["/"]) && /No device connects to Doctine today, and nothing is monitored/.test(html["/"]) && /Research <span class="status research"/.test(html["/"]));
check("the homepage's worked AI example and time chart are labelled as fictional, and the answer says it is not a diagnosis", /A worked example with fictional values[^<]*Not a screenshot\./.test(html["/"]) && /This is an explanation, not a diagnosis\./.test(html["/"]) && /An illustration with fictional dates\./.test(html["/"]));
check("the homepage care journey has seven steps, each with its status", (() => { const j = (html["/"].match(/<ol class="journey on-dark-list">([\s\S]*?)<\/ol>/) || [])[1] || ""; return (j.match(/<li>/g) || []).length === 7 && (j.match(/class="status (dev|later)"/g) || []).length === 7 && !/class="status now"/.test(j); })());
check("the homepage offers separate paths for individuals, doctors, hospitals and researchers", ['href="https://app.doctine.com/"><b>For you', 'href="/doctors/join/"><b>For doctors', 'href="/institutions/"><b>For hospitals and laboratories', 'href="/research/collaborate/"><b>For researchers'].every((t) => html["/"].includes(t)));
check("the main menu has five groups, with Trust in it rather than only in the footer", (head0.match(/<details class="nav-group">/g) || []).length === 5 && /<summary>Trust<\/summary>[\s\S]*href="\/trust\/clinical-governance\/"[\s\S]*<\/details>/.test(head0));
{ const red = readFileSync(resolve("/_redirects"), "utf8"); const pairs = [["/individuals/", "/platform/"], ["/care/specialists/", "/care/find-a-doctor/#specialists"], ["/care/clinical-notes/", "/care/consultations/#notes"], ["/research/specialised-ai/", "/research/health-models/#specialised"], ["/partners/", "/institutions/"], ["/about/approach/", "/about/vision/"]];
  check("pages folded into others redirect permanently to where their content went, and the targets exist", pairs.every(([a, b]) => red.includes(`${a} ${b} 301`) && !existsSync(fileURLToPath(new URL("../../website" + a + "index.html", import.meta.url))) && html[b.split("#")[0]] && (!b.includes("#") || html[b.split("#")[0]].includes(`id="${b.split("#")[1]}"`)))); }
check("every research programme summary answers the same ten questions", ["/research/longitudinal/", "/research/cardiometabolic/", "/research/multimodal/", "/research/health-models/", "/genomics/", "/genomics/pharmacogenomics/", "/preventive-health/"].every((p) => { const b = (html[p].match(/aria-labelledby="brief-title"[\s\S]*?<\/ul>/) || [""])[0]; return ["The question", "Why it matters", "What is known", "Still uncertain", "Data it would need", "Methods to explore", "Validation required", "Risks and biases", "What Doctine has built", "Still future research"].every((k) => b.includes(`<b>${k}</b>`)); }));
check("every page has a search description of 160 characters or fewer", PAGES.every((p) => { const m = html[p].match(/<meta name="description" content="([^"]*)"/); return m && m[1].replace(/&[a-z#0-9]+;/g, "x").length <= 160; }), PAGES.filter((p) => { const m = html[p].match(/<meta name="description" content="([^"]*)"/); return !m || m[1].replace(/&[a-z#0-9]+;/g, "x").length > 160; }).join(" "));
check("sign-up buttons go to the real app", (html["/"].match(/href="https:\/\/app\.doctine\.com\/"/g) || []).length >= 3);

// honesty: what isn't available is labelled, and unsupported claims stay out
const home = html["/"];
check("the assistant is labelled available and says, on the homepage, its own page and the safety page, that no doctor has reviewed it yet", /Doctine AI <span class="status now"/.test(home) && /hasn't reviewed it yet/.test(home) && /A qualified doctor hasn't reviewed it yet/.test(html["/ai/"]) && /Not yet reviewed by a doctor/.test(html["/medical-safety/"]));
check("no page says the assistant or scan reading is switched off (both are on)", !PAGES.some((p) => /assistant is (currently )?switched off|aren't switched on yet|nothing is sent to Anthropic today|once these features are switched on/i.test(html[p])));
check("the doctor network is labelled in development, registering interest is said not to be verification, and nothing offers a consultation", /Real medical care <span class="status dev"/.test(home) && /No doctors are listed and consultations aren't open/.test(home) && /Verification isn't open yet/.test(html["/doctors/"]) && /Registering interest isn't verification/.test(html["/doctors/"]) && /Registering interest isn't verification/.test(html["/doctors/join/"]) && !PAGES.some((p) => /book (a|your) consultation|consult now|available doctors/i.test(html[p])));
check("every product screen on the homepage is the real app's fictional sample account, with descriptive alt text, and every other picture of the product says it is an illustration", (() => { const imgs = [...home.matchAll(/<img src="\/assets\/product\/[^"]+"[^>]*alt="([^"]{40,})"/g)]; return imgs.length === 3 && (home.match(/<img /g) || []).length === 3 && (home.match(/The real app, showing its fictional sample account\./g) || []).length === 2 && /class="chat-demo"[\s\S]*?Not a screenshot\./.test(home); })());
check("linked family accounts are labelled planned: not built (the app shows a coming-soon screen; verified 14 Dec 2026)", /<span class="status later" data-cap="family-accounts">Planned<\/span>/.test(home) && !/Family profiles in development/i.test(home));
check("privacy policy: sign-up covers storage only; AI needs separate permission; photos are asked each time; the records box lists what it sends, including report text", /sign-up covers/.test(html["/privacy/"]) && /Use the AI assistant:<\/strong> off unless you allow it/.test(html["/privacy/"]) && /asks each time before a photo/.test(html["/privacy/"]) && /passages of report text that match your question/.test(html["/privacy/"]) && /Current status:<\/strong> the assistant and automatic reading of scans are switched on/.test(html["/privacy/"]) && !/consent you give when you create your account\. That includes .* AI provider/.test(html["/privacy/"]));
check("the app's records box says the same as the privacy policy about what it sends", /passages of report text that match your question/.test(readFileSync(fileURLToPath(new URL("../../public/index.html", import.meta.url)), "utf8")));
check("the vision separates available, in development and planned", /status now"[^>]*>Available now/.test(home) && /status later"[^>]*>Planned/.test(home));
const all = PAGES.map((p) => html[p]).join("\n");
const banned = [/revolution/i, /AI doctor/i, /guarantee/i, /predict(s|ing)? (every|disease)/i, /replac(e|es|ing) (your )?doctors?/i, /not a medical device/i, /is a medical device/i, /clinically (validated|proven)(?! )/i, /Look after your family/i, /HIPAA|ISO 27001|SOC 2|end-to-end encrypt/i];
// denials ("doesn't replace your doctor", "hasn't been clinically validated") are the safe wording, so they're allowed
const denied = all.replace(/hasn't been clinically validated|has not been clinically validated/gi, "").replace(/(doesn't|does not|never|not)( [a-z]+){0,3} replace (your )?doctors?/gi, "");
const found = banned.filter((r) => r.test(denied));
check("no unsupported claims (medical-device status, guarantees, certifications, family features)", found.length === 0, found.join(" "));
// search engines and link previews
check("every page names its canonical address and has a full link preview with an image", PAGES.every((p) => html[p].includes(`<link rel="canonical" href="https://doctine.com${p}">`) && html[p].includes('og:image" content="https://doctine.com/assets/brand/og-image.png"') && html[p].includes('twitter:card')));
const robots = readFileSync(resolve("/robots.txt"), "utf8"), sitemap = readFileSync(resolve("/sitemap.xml"), "utf8"), notFound = readFileSync(resolve("/404.html"), "utf8");
check("robots.txt points to the sitemap, and the sitemap lists every public page", /Sitemap: https:\/\/doctine\.com\/sitemap\.xml/.test(robots) && PAGES.every((p) => sitemap.includes(`<loc>https://doctine.com${p}</loc>`)));
check("a 'page not found' page exists (so unknown addresses aren't served as the homepage), isn't indexed and links home", notFound.includes('name="robots" content="noindex"') && notFound.includes('href="/"') && strip(between(notFound, '<header class="site-head">', "</header>")) === head0);
// security contact (RFC 9116) on both sites, and the app's own "not found" page (unknown app addresses aren't the app)
const sec = (f) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), "utf8");
const secOk = (t, host) => /^Contact: mailto:support@doctine\.com$/m.test(t) && new Date((t.match(/^Expires: (.+)$/m) || [])[1]) > new Date() && t.includes(`Canonical: https://${host}/.well-known/security.txt`);
check("both sites publish a security contact (security.txt) that hasn't expired", secOk(sec("../../website/.well-known/security.txt"), "doctine.com") && secOk(sec("../../public/.well-known/security.txt"), "app.doctine.com"));
const app404 = sec("../../public/404.html");
check("the app has its own 'page not found' page that isn't indexed and links back", app404.includes('content="noindex"') && app404.includes('href="/"') && !/<script/i.test(app404));
// fonts are served by the sites themselves: no page or the app contacts Google Fonts, and every font file listed exists
const appHtml = sec("../../public/index.html");
check("no page (website or app) loads anything from Google Fonts", ![...PAGES.map((p) => html[p]), notFound, appHtml].some((h) => /fonts\.(googleapis|gstatic)\.com/.test(h)));
const fontsOk = ["../../website/assets/fonts/", "../../public/fonts/"].every((dir) => {
  const css = sec(dir + "fonts.css"); const files = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  return files.length === 4 && files.every((f) => readFileSync(fileURLToPath(new URL(dir + f, import.meta.url))).subarray(0, 4).toString() === "wOF2");
});
check("each site's fonts.css lists 4 font files that exist and are real WOFF2 fonts", fontsOk);
check("emergency numbers are on every page", PAGES.every((p) => /call 112/.test(html[p]) && /14416/.test(html[p])));

// in a browser: no sideways scrolling, the menu works on phones, no script errors
const b = await chromium.launch(); const errs = [];
const wide = [];
for (const w of [320, 360, 390, 430, 768, 1280]) {
  const pg = await b.newPage({ viewport: { width: w, height: 800 } }); pg.on("pageerror", (e) => errs.push(e.message));
  await pg.route("**/*", (r) => (r.request().url().startsWith(BASE) ? r.continue() : r.abort()));
  for (const p of PAGES) { await pg.goto(BASE + p); if (await pg.evaluate("document.documentElement.scrollWidth>innerWidth")) wide.push(`${p}@${w}`); }
  if (w === 360) {
    await pg.goto(BASE + "/");
    check("on a phone the main links move into a menu", !(await pg.isVisible(".nav")) && (await pg.isVisible(".menu summary")));
    await pg.click(".menu summary");
    check("…which opens and links to every main page", (await pg.isVisible('.menu .panel a[href="/medical-safety/"]')) && (await pg.isVisible('.menu .panel a[href="/about/"]')));
    const small = await pg.evaluate(`[...document.querySelectorAll('.btn,.menu summary,.signin')].filter(e=>e.offsetParent&&e.getBoundingClientRect().height<40).length`);
    check("buttons are at least 40px tall on phones", small === 0, String(small));
    await pg.keyboard.press("Escape");
    check("Escape closes the phone menu (the grouped menu is tall enough to cover the page)", !(await pg.evaluate("document.querySelector('.menu').open")));
    const heroOk = await pg.evaluate(() => { const b = document.querySelector(".hero .actions .btn"); return !!b && b.textContent.trim() === "Get started" && b.href.startsWith("https://app.doctine.com/") && b.offsetParent !== null; });
    const railOk = await pg.evaluate(() => document.querySelectorAll(".ht-rows li").length === 7 && [...document.querySelectorAll(".ht-rows li")].every((li) => li.querySelector(".status") && li.offsetParent !== null) && document.querySelectorAll(".journey li").length === 7);
    check("on a phone the homepage leads with Get started, and shows every health-over-time row and care step with its status", heroOk && railOk);
    const fontState = await pg.evaluate(async () => { await document.fonts.ready; return { serif: document.fonts.check("600 32px Newsreader"), sans: document.fonts.check("400 16px Manrope"), loaded: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family) }; });
    check("the homepage renders with its own Newsreader and Manrope (Google is blocked in this test)", fontState.serif && fontState.sans && fontState.loaded.some((f) => /Newsreader/.test(f)) && fontState.loaded.some((f) => /Manrope/.test(f)), JSON.stringify(fontState));
  }
  await pg.close();
}
check("no page scrolls sideways from 320px to desktop", wide.length === 0, wide.join(" "));
{ // every tabbed demonstration shows exactly one panel, and choosing a tab shows that tab's panel
  const pg = await b.newPage({ viewport: { width: 1280, height: 900 } });
  await pg.route("**/*", (r) => (r.request().url().startsWith(BASE) ? r.continue() : r.abort()));
  const bad = [];
  for (const p of PAGES) {
    await pg.goto(BASE + p);
    const lists = await pg.evaluate(() => [...document.querySelectorAll("[data-tabs]")].map((l, i) => i));
    for (const i of lists) {
      const shown = () => pg.evaluate((i) => { const l = document.querySelectorAll("[data-tabs]")[i]; return [...l.querySelectorAll('[role="tab"]')].map((t) => document.getElementById(t.getAttribute("aria-controls"))).filter((e) => e && e.offsetParent).map((e) => e.id); }, i);
      const first = await shown();
      const last = await pg.evaluate((i) => { const t = [...document.querySelectorAll("[data-tabs]")[i].querySelectorAll('[role="tab"]')].pop(); t.click(); return t.getAttribute("aria-controls"); }, i);
      const after = await shown();
      if (first.length !== 1 || after.length !== 1 || after[0] !== last) bad.push(`${p}#${i}: ${first.length} then ${after.join(",")}`);
    }
  }
  check("every tabbed demonstration shows one panel at a time, and a tab shows its own panel", bad.length === 0, bad.join(" | "));
  await pg.close();
}
check("no JavaScript errors", errs.length === 0, errs.join(" | "));
await b.close(); srv.close();
console.log(results.join("\n"));
console.log(results.filter((r) => r.startsWith("PASS")).length + "/" + results.length + " passed");
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
