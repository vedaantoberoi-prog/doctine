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
const PAGES = ["/", "/platform/", "/personal-health-record/", "/platform/timeline/", "/ai/", "/platform/doctor-intelligence/", "/connected-care/", "/doctors/", "/doctors/verification/", "/care/consultations/", "/family-health/", "/preventive-health/", "/research/", "/research/longitudinal/", "/research/cardiometabolic/", "/research/multimodal/", "/research/health-models/", "/research/methodology/", "/genomics/", "/genomics/genetics-and-health/", "/genomics/pharmacogenomics/", "/trust/", "/trust/ai-transparency/", "/insights/", "/insights/where-did-that-number-come-from/", "/about/", "/medical-safety/", "/contact/", "/privacy/", "/terms/", "/platform/records/", "/platform/knowledge/", "/institutions/", "/platform/connected-health/", "/about/vision/", "/trust/security/", "/platform/medicines/", "/care/find-a-doctor/", "/doctors/join/", "/trust/clinical-governance/", "/trust/data-and-consent/", "/research/collaborate/"];

const results = []; const check = (name, ok, detail = "") => results.push((ok ? "PASS " : "FAIL ") + name + (detail ? "  — " + detail : ""));
const html = Object.fromEntries(PAGES.map((p) => [p, readFileSync(resolve(p), "utf8")]));
const between = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const strip = (s) => s.replace(/ aria-current="page"/g, "").replace(/ data-current=""/g, ""); // the current page and its menu group are marked per page

// structure shared by every page
const head0 = strip(between(html["/"], '<header class="site-head">', "</header>")), foot0 = between(html["/"], '<footer class="site-foot">', "</footer>");
check("every page has the same header and footer", PAGES.every((p) => strip(between(html[p], '<header class="site-head">', "</header>")) === head0 && between(html[p], '<footer class="site-foot">', "</footer>") === foot0));
check("every page uses the light design (white, ivory and blues), even when the visitor's device is in dark mode", PAGES.every((p) => /<html lang="en" data-theme="light">/.test(html[p]) && /<meta name="color-scheme" content="light">/.test(html[p])));
check("the About page introduces the four founders as founders (never co-founders) in a deliberate hierarchy: Santosh's profile leads across the full width (100-125 words), Dr Palak has a mid-size profile (70-90), Ashu and Pritish compact ones (40-60), each with title, one-line lead and an equal-style typographic mark; no ages, school classes, stock founder phrases or photos; and the homepage links to them", (() => { const a = html["/about/"]; const names = [["Santosh Jaiswal", "Founder &amp; Chief Executive Officer", 100, 125], ["Dr Palak Jaiswal", "Founder &amp; Chief Operating Officer", 70, 90], ["Ashu Singh", "Founder &amp; Chief Technology Officer", 40, 60], ["Pritish Nandi", "Founder &amp; Chief Financial Officer", 40, 60]]; const items = [...a.matchAll(/<li class="founder[^"]*"[\s\S]*?<\/li>/g)].map((m) => m[0]); const text = items.map((li) => (li.match(/<div class="f-text">([\s\S]*?)<\/div>/) || [, ""])[1].replace(/<[^>]+>/g, " ")); const words = text.map((t) => t.split(/\s+/).filter(Boolean).length); const team = (a.match(/<section[^>]*id="team"[\s\S]*?<\/section>/) || [""])[0]; return items.length === 4 && /^<li class="founder founder-lead" id="santosh-jaiswal"/.test(items[0]) && /^<li class="founder founder-mid" id="palak-jaiswal"/.test(items[1]) && items.slice(2).every((li) => li.startsWith('<li class="founder founder-compact" ')) && items.every((li) => /<p class="f-lead">[^<]{20,80}<\/p>/.test(li)) && names.every(([n, t, lo, hi], k) => items[k].includes(`<h3>${n}</h3>`) && items[k].includes(`<p class="f-role">${t}</p>`) && /class="f-mark f-mark-\d" aria-hidden="true">[A-Z]{2}</.test(items[k]) && words[k] >= lo && words[k] <= hi) && words[0] > words[1] && words[1] > Math.max(words[2], words[3]) && /<h2 id="team-title" class="display-2">The people building Doctine<\/h2>/.test(team) && !/co-?founder|Pitish/i.test(a + html["/"]) && !/years old|\bage(d)? \d|\bat \d{1,2}\b|Class [IVX0-9]|siblings|childhood|visionary|passionate|changing the world|making a difference|genius|revolution/i.test(team) && !/<img[^>]+(founder|santosh|palak|ashu|pritish)/i.test(a); })() && /href="\/about\/#team">Founded by Santosh Jaiswal, Dr Palak Jaiswal, Ashu Singh and Pritish Nandi /.test(html["/"]));
{ const FUTURE = ["/doctors/", "/doctors/verification/", "/care/find-a-doctor/", "/genomics/", "/genomics/pharmacogenomics/", "/preventive-health/", "/research/", "/research/cardiometabolic/", "/research/health-models/", "/research/longitudinal/", "/research/multimodal/"];
  const loud = FUTURE.filter((p) => { const m = html[p].slice(html[p].indexOf("<main"), html[p].indexOf("</main>")).replace(/<div class="avail">[\s\S]*?<\/ul><\/div><\/div>/, ""); return /<span class="status /.test(m) || !/<div class="avail">/.test(html[p]); });
  check("pages about what's coming state availability once, in their \"Where Doctine is today\" panel, not as labels on every item", loud.length === 0, loud.join(", ")); }
check("the homepage starts people on their record, gives doctors their own entry point, and invites partners", /<a class="btn on-dark" href="https:\/\/app\.doctine\.com\/">Get started<\/a>/.test(html["/"]) && /<p class="hero-more"><a href="\/platform\/">Explore the platform/.test(html["/"]) && /href="\/doctors\/join\/">Join the doctor network/.test(html["/"]) && /href="\/institutions\/">Partner with Doctine/.test(html["/"]) && /href="\/research\/collaborate\/">Collaborate on research/.test(html["/"]) && !/(predicts? (heart attacks?|disease)|decod(e|es|ing) (your )?DNA)/i.test(html["/"].replace(/<[^>]+>/g, " ")));
{ const missing = []; for (const p of PAGES) for (const m of html[p].matchAll(/href="(\/[^"#]*)?#([^"]+)"/g)) { const target = m[1] || p; const doc = html[target] ?? html[target.endsWith("/") ? target : target + "/"]; if (doc && !new RegExp(`id="${m[2].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`).test(doc)) missing.push(`${p} → ${target}#${m[2]}`); }
  check("every link to a section of a page (#anchor) lands on a section that exists", missing.length === 0, [...new Set(missing)].join(", ")); }
check("a classic /favicon.ico exists (browsers and crawlers ask for it by default), is a real icon, and is served as image/x-icon", /^\/favicon\.ico\n\s+Content-Type: image\/x-icon/m.test(readFileSync(join(root, "_headers"), "utf8")) && (() => { try { const b = readFileSync(join(root, "favicon.ico")); return b.length > 200 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0; } catch { return false; } })());
check("Cloudflare's own copy of the site (doctine-website.pages.dev) is kept out of search results, so doctine.com is the only indexed copy", /^https:\/\/:project\.pages\.dev\/\*\n\s+X-Robots-Tag: noindex/m.test(readFileSync(join(root, "_headers"), "utf8")));
check("the doctor network is described as being built wherever it appears outside a status panel, and Insights promises no clinical review that hasn't happened", /We're building a network of doctors, each verified by a person against the official register, who will see only the parts of your history you choose to share[^.]*\. Consultations aren't open yet\./.test(html["/platform/"]) && /a verified doctor will see it organised/.test(html["/platform/doctor-intelligence/"]) && !/a verified doctor sees it organised/.test(html["/platform/doctor-intelligence/"]) && /nothing of that kind has been published yet/.test(html["/insights/"]) && !/Anything clinical is reviewed before it's published/.test(html["/insights/"]));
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
// 16 Dec 2026 (owner's instruction after the website audit, V12): the homepage keeps its badge-free design except on the
// doctor journey, which describes a service that isn't open; each of its steps now shows its status from status.json.
check("homepage tells the connected-experience story, platform first, with status badges only on the doctor journey", ["A lifetime of health. Connected.", "Your health is one story. Its information should be too.", "One record at the centre. Everything connected to it.", "Everything your health has been telling you. In one place.", "Your health information, understood in context.", "Care should begin with understanding you.", "Your health doesn't happen only at appointments.", "The most important changes are not always visible in one report.", "Because health is part of a family story.", "Building towards a deeper understanding of human health.", "Building the foundations for earlier health insights through longitudinal data, validated models and clinical collaboration.", "Less time reconstructing a patient's history. More time understanding the patient.", "Your health story is already unfolding. Give it a place to come together."].every((t) => html["/"].includes(t)) && !/class="status /.test(html["/"].slice(html["/"].indexOf("<main"), html["/"].indexOf("</main>")).replace(/<ol class="journey on-dark-list">[\s\S]*?<\/ol>/, "")));
check("the report journey links to all six explanations in order", (() => {
  const journey = html["/"].match(/<ol class="rflow"[^>]*>([\s\S]*?)<\/ol>/)?.[1] || "";
  const links = [...journey.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
  return links.join(" ") === "/platform/records/ /platform/timeline/ /ai/ /trust/data-and-consent/ /care/consultations/ /research/longitudinal/";
})());
check("the homepage follows one report through the platform: three steps available today, the doctor steps marked as being built, and the research ladder lives on the Preventive health page instead", (() => { const f = (html["/"].match(/<ol class="rflow"[^>]*>([\s\S]*?)<\/ol>/) || [])[1] || ""; const now = (f.match(/class="rf-now"><span class="rf-when">Today</g) || []).length; const next = (f.match(/class="rf-next"><span class="rf-when">Being built</g) || []).length; return (f.match(/<li /g) || []).length === 6 && now === 3 && next === 2 && /A doctor sees what you share/.test(f) && /When consultations open/.test(f); })() && !/From one number to a better decision\.<\/h2>/.test(html["/"]) && /<h2 id="ladder-title"[^>]*>From one number to a better decision\.<\/h2>/.test(html["/preventive-health/"]) && ["A validated risk model", "A clinician's decision"].every((t) => html["/preventive-health/"].includes(t)));
{ const MARKETING = ["/", "/platform/", "/ai/", "/care/find-a-doctor/", "/care/consultations/", "/connected-care/", "/doctors/", "/doctors/join/", "/doctors/verification/", "/platform/doctor-intelligence/", "/about/", "/family-health/", "/preventive-health/", "/genomics/"];
  const ENG = /(\b\d+ (automated |test |evaluation )?(test )?cases\b|\bstaging\b|switched off|feature flag|\bCI\b|for testing only|\bdeploy(ed|ment)\b|\bcommit\b|checks? passed)/i;
  const bad = MARKETING.filter((p) => html[p] && ENG.test(html[p].slice(html[p].indexOf("<main"), html[p].indexOf("</main>")).replace(/<[^>]+>/g, " ")));
  check("marketing pages describe value, not engineering status (no test counts, staging, switches or deploy talk); precise facts stay on trust pages", bad.length === 0 && /145/.test(html["/trust/ai-transparency/"] || "") && /145/.test(html["/medical-safety/"] || ""), bad.join(", ")); }
check("the homepage's worked AI example is labelled fictional, shows its uncertainty and says it is not a diagnosis", /A worked example with fictional values[^<]*Not a screenshot\./.test(html["/"]) && /An explanation, not a diagnosis\./.test(html["/"]) && /class="chat-unsure"/.test(html["/"]));
check("the homepage care journey has seven steps and says, beside it, that consultations aren't open yet; devices and family are described as future, never as connected", (() => { const j = (html["/"].match(/<ol class="journey on-dark-list">([\s\S]*?)<\/ol>/) || [])[1] || ""; return (j.match(/<li>/g) || []).length === 7; })() && /Consultations aren't open yet\./.test(html["/"]) && /We plan to bring in activity, sleep and heart-rate trends from services such as Apple Health and Fitbit, only with your permission\./.test(html["/"]) && /We're designing family profiles/.test(html["/"]) && /sharing only by permission/.test(html["/"]) && !/(connect(s|ed)? (to|with) (Apple|Fitbit|Garmin|Google Fit|Health Connect)|(Apple Health|Apple Watch|Fitbit|Garmin)[^.<]{0,40}(is|are) (now )?(connected|supported|integrated|available))/i.test(html["/"]) && !/Book (a|your) (consultation|appointment)/i.test(html["/"]));
check("the homepage offers separate actions for people, doctors and partners", ['href="https://app.doctine.com/">Get started</a>', 'href="/doctors/join/">Join the doctor network</a>', 'href="/institutions/">Partner with Doctine'].every((t) => html["/"].includes(t)));
check("the main menu is four groups (platform, care, health intelligence, about); the trust centre sits under About and every trust page is in the footer, so trust is easy to find without taking a top-level slot with two primary actions, trust is in the menu as well as the footer, and the menu carries no status badges", (head0.match(/<details class="nav-group">/g) || []).length === 4 && ["Platform", "Care", "Health intelligence", "About"].every((g) => head0.includes(`<summary>${g}</summary>`)) && (head0.match(/<a[^>]* href="[^"]+"><b>/g) || []).length <= 24 && ["/trust/", "/family-health/", "/genomics/", "/research/cardiometabolic/", "/research/health-models/", "/research/", "/platform/records/", "/about/#team", "/institutions/", "/insights/", "/connected-care/"].every((u) => head0.includes(`href="${u}"><b>`)) && !["/privacy/", "/trust/security/", "/medical-safety/", "/trust/clinical-governance/"].some((u) => head0.includes(`href="${u}"><b>`)) && /href="\/doctors\/join\/">Join the doctor network<\/a>/.test(head0) && /class="btn sm" href="https:\/\/app\.doctine\.com\/">Get started<\/a>/.test(head0) && ["/trust/", "/privacy/", "/trust/data-and-consent/", "/trust/security/", "/trust/ai-transparency/", "/medical-safety/", "/trust/clinical-governance/", "/terms/"].every((u) => foot0.includes(`href="${u}"`)) && !/class="status/.test(head0));
{ const red = readFileSync(resolve("/_redirects"), "utf8"); const pairs = [["/individuals/", "/platform/"], ["/care/specialists/", "/care/find-a-doctor/#specialists"], ["/care/clinical-notes/", "/care/consultations/#notes"], ["/research/specialised-ai/", "/research/health-models/#specialised"], ["/partners/", "/institutions/"], ["/about/approach/", "/about/vision/"], ["/research/wearables/", "/platform/connected-health/"]];
  check("pages folded into others redirect permanently to where their content went, and the targets exist", pairs.every(([a, b]) => red.includes(`${a} ${b} 301`) && !existsSync(fileURLToPath(new URL("../../website" + a + "index.html", import.meta.url))) && html[b.split("#")[0]] && (!b.includes("#") || html[b.split("#")[0]].includes(`id="${b.split("#")[1]}"`)))); }
check("every research programme summary answers the same ten questions", ["/research/longitudinal/", "/research/cardiometabolic/", "/research/multimodal/", "/research/health-models/", "/genomics/", "/genomics/pharmacogenomics/", "/preventive-health/"].every((p) => { const b = (html[p].match(/aria-labelledby="brief-title"[\s\S]*?<\/ul>/) || [""])[0]; return ["The question", "Why it matters", "What is known", "Still uncertain", "Data it would need", "Methods to explore", "Validation required", "Risks and biases", "What Doctine has built", "Still future research"].every((k) => b.includes(`<b>${k}</b>`)); }));
check("every page has a search description of 160 characters or fewer", PAGES.every((p) => { const m = html[p].match(/<meta name="description" content="([^"]*)"/); return m && m[1].replace(/&[a-z#0-9]+;/g, "x").length <= 160; }), PAGES.filter((p) => { const m = html[p].match(/<meta name="description" content="([^"]*)"/); return !m || m[1].replace(/&[a-z#0-9]+;/g, "x").length > 160; }).join(" "));
check("sign-up buttons go to the real app", (html["/"].match(/href="https:\/\/app\.doctine\.com\/"/g) || []).length >= 3);

// honesty: what isn't available is labelled, and unsupported claims stay out
const home = html["/"];
check("the assistant's review status is stated where it belongs (its own page and the safety page), and the homepage never claims a doctor reviewed it", /A qualified doctor hasn't reviewed it yet/.test(html["/ai/"]) && /Not yet reviewed by a doctor/.test(html["/medical-safety/"]) && !/(doctor|clinician)s? (has|have) reviewed|clinically (validated|reviewed)/i.test(home));
check("no page says the assistant or scan reading is switched off (both are on)", !PAGES.some((p) => /assistant is (currently )?switched off|aren't switched on yet|nothing is sent to Anthropic today|once these features are switched on/i.test(html[p])));
check("the doctor network is labelled in development, registering interest is said not to be verification, and nothing offers a consultation", /Consultations aren't open yet\./.test(home) && /no doctor is listed until verification is complete/.test(html["/care/find-a-doctor/"]) && /Verification isn't open yet/.test(html["/doctors/"]) && /Registering interest isn't verification/.test(html["/doctors/"]) && /Registering interest isn't verification/.test(html["/doctors/join/"]) && !PAGES.some((p) => /book (a|your) consultation|consult now|available doctors/i.test(html[p])));
check("every product screen on the homepage is the real app's fictional sample account, with descriptive alt text, and every other picture of the product says it is an illustration", (() => { const imgs = [...home.matchAll(/<img src="\/assets\/product\/[^"]+"[^>]*alt="([^"]{40,})"/g)]; return imgs.length === 1 && (home.match(/<img /g) || []).length === 2 && /<img src="\/assets\/editorial\/family-840.webp"[^>]+loading="lazy"[^>]+AI-generated illustration/.test(home) && (home.match(/The real app, showing its fictional sample account\./g) || []).length === 1 && /class="chat-demo"[\s\S]*?Not a screenshot\./.test(home); })());
check("linked family accounts are labelled planned on the family page, and the homepage describes them as being designed (the app shows a coming-soon screen; verified 14 Dec 2026)", /<div class="later"><h3>Planned<\/h3><ul>[^]*?<li>Linked family accounts<\/li>/.test(html["/family-health/"]) && /We're designing family profiles/.test(home) && !/Family profiles in development/i.test(home));
check("privacy policy: sign-up covers storage only; AI needs separate permission; photos are asked each time; the records box lists what it sends, including report text", /sign-up covers/.test(html["/privacy/"]) && /Use the AI assistant:<\/strong> off unless you allow it/.test(html["/privacy/"]) && /asks each time before a photo/.test(html["/privacy/"]) && /passages of report text that match your question/.test(html["/privacy/"]) && /Current status:<\/strong> the assistant and automatic reading of scans are switched on/.test(html["/privacy/"]) && !/consent you give when you create your account\. That includes .* AI provider/.test(html["/privacy/"]));
check("the app's records box says the same as the privacy policy about what it sends", /passages of report text that match your question/.test(readFileSync(fileURLToPath(new URL("../../public/index.html", import.meta.url)), "utf8")));
check("the platform page separates what is available today from what is being built, planned or research", /<div class="now"><h3>Available today<\/h3>/.test(html["/platform/"]) && /<div class="dev"><h3>Being built<\/h3>/.test(html["/platform/"]) && /<div class="later"><h3>Planned<\/h3>/.test(html["/platform/"]) && /<div class="research"><h3>Research<\/h3>/.test(html["/platform/"]));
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
  if (w === 1280) {
    await pg.goto(BASE + "/");
    let reached = ""; for (let i = 0; i < 14 && !reached.startsWith("SUMMARY"); i++) { await pg.keyboard.press("Tab"); reached = await pg.evaluate(() => document.activeElement.tagName); }
    await pg.keyboard.press("Enter"); const opened = await pg.evaluate(() => document.querySelector(".nav-group").open);
    await pg.keyboard.press("Tab"); const intoPanel = await pg.evaluate(() => !!document.activeElement.closest(".nav-panel"));
    await pg.keyboard.press("Escape"); const closed = await pg.evaluate(() => !document.querySelector(".nav-group").open && document.activeElement.tagName === "SUMMARY");
    check("on a desktop the menu works by keyboard alone: Tab reaches a group, Enter opens it, Tab moves into its links, Escape closes it and returns focus", reached === "SUMMARY" && opened && intoPanel && closed);
  }
  if (w === 360) {
    await pg.goto(BASE + "/");
    check("on a phone the main links move into a menu", !(await pg.isVisible(".nav")) && (await pg.isVisible(".menu summary")));
    await pg.click(".menu summary");
    check("…which opens and links to every main page and both primary actions", (await pg.isVisible('.menu .panel a[href="/about/"]')) && (await pg.isVisible('.menu .panel a[href="/trust/"]')) && (await pg.isVisible('.menu .panel a[href="/research/"]')) && (await pg.isVisible('.menu .panel a[href="/doctors/join/"]')) && (await pg.isVisible('.menu .panel a[href="/care/find-a-doctor/"]')));
    const small = await pg.evaluate(`[...document.querySelectorAll('.btn,.menu summary,.signin')].filter(e=>e.offsetParent&&e.getBoundingClientRect().height<40).length`);
    check("buttons are at least 40px tall on phones", small === 0, String(small));
    await pg.keyboard.press("Escape");
    check("Escape closes the phone menu (the grouped menu is tall enough to cover the page)", !(await pg.evaluate("document.querySelector('.menu').open")));
    const heroOk = await pg.evaluate(() => { const b = document.querySelector(".hero .actions .btn"); const g = [...document.querySelectorAll(".hero .hero-more a")].find((a) => a.getAttribute("href") === "/platform/"); return !!b && b.textContent.trim() === "Get started" && b.href.startsWith("https://app.doctine.com/") && b.offsetParent !== null && !!g && g.offsetParent !== null; });
    const railOk = await pg.evaluate(() => document.querySelectorAll(".journey li").length === 7 && [...document.querySelectorAll(".journey li, .spec-grid li, .frag")].every((li) => li.offsetParent !== null && li.getBoundingClientRect().width > 0));
    check("on a phone the homepage leads with Get started, with Explore the platform right below it, and every care step, speciality and scattered record is visible", heroOk && railOk);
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
