/**
 * Doctine · the website says only what is true. Static checks over every public page of doctine.com (website/):
 *
 *  - every status label comes from website/status.json, with the status's own colour and words
 *  - capabilities verified as not available (14 Dec 2026, production) can't be marked "Available now" by accident:
 *    changing one of them means changing this test, deliberately, after checking production
 *  - claims the site must never make (predicting disease, decoding DNA, AI that learns from every patient, preventing
 *    all illness) appear only where the sentence denies them
 *  - no button offers booking, a consultation or a waitlist (none exists)
 *  - forms only on the two interest pages, posting only to the app's /api/interest, with consent and no file upload
 *  - every figure that shows numbers or dates says it is fictional or made up
 *  - structured data is only what's factually true: Organization, WebSite, WebPage, BreadcrumbList, Article; never
 *    Physician, MedicalOrganization, Product, Review or ratings
 *  - every page has its own title and description
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../../website/", import.meta.url));
const PAGES = ["/", "/platform/", "/personal-health-record/", "/platform/timeline/", "/ai/", "/platform/doctor-intelligence/", "/connected-care/", "/doctors/", "/doctors/verification/", "/care/consultations/", "/family-health/", "/preventive-health/", "/research/", "/research/longitudinal/", "/research/cardiometabolic/", "/research/multimodal/", "/research/health-models/", "/research/methodology/", "/genomics/", "/genomics/genetics-and-health/", "/genomics/pharmacogenomics/", "/trust/", "/trust/ai-transparency/", "/insights/", "/insights/where-did-that-number-come-from/", "/about/", "/medical-safety/", "/contact/", "/privacy/", "/terms/", "/platform/records/", "/platform/knowledge/", "/institutions/", "/platform/connected-health/", "/about/vision/", "/trust/security/", "/platform/medicines/", "/care/find-a-doctor/", "/doctors/join/", "/trust/clinical-governance/", "/trust/data-and-consent/", "/research/collaborate/"];
const results = []; const check = (name, ok, detail = "") => results.push((ok ? "PASS " : "FAIL ") + name + (detail ? "  — " + String(detail).slice(0, 700) : ""));
const html = Object.fromEntries(PAGES.map((p) => [p, readFileSync(join(root, p, "index.html"), "utf8")]));
check("privacy notice covers file backups as well as database backups", html["/privacy/"].includes("database and uploaded files separately") && html["/privacy/"].includes("practitioner credentials"));
const status = JSON.parse(readFileSync(join(root, "status.json"), "utf8"));
const header = readFileSync(join(root, "_partials/header.html"), "utf8");
const text = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/g, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<\/(p|li|h[1-6]|td|th|dd|dt|figcaption|blockquote|div)>/g, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&amp;/g, " ").replace(/[ \t]+/g, " ");

// ---- status labels ---------------------------------------------------------------------------------------------------
{
  const bad = [];
  for (const [p, h] of [...Object.entries(html), ["_partials/header.html", header]]) {
    for (const m of h.matchAll(/<span class="status([^"]*)"([^>]*)>([^<]*)<\/span>/g)) {
      const key = (m[2].match(/data-cap="([\w-]+)"/) || [])[1];
      if (!key || !status[key]) { bad.push(`${p}: "${m[3]}" has no status key`); continue; }
      if (p.startsWith("_")) continue; // the partial is filled at build time
      const want = status[key], words = want.label || status._labels[want.status];
      if (m[1].trim() !== want.status || m[3] !== words) bad.push(`${p}: ${key} shows "${m[1].trim()} / ${m[3]}", status.json says "${want.status} / ${words}"`);
    }
  }
  check("every status label on every page comes from status.json, in its own colour and words", bad.length === 0, bad.join(" | "));
  const NOT_AVAILABLE = ["sharing", "doctor-network", "doctor-brief", "directory", "consult-requests", "guardian", "consultations", "booking", "payments", "prescriptions", "clinician-notes", "family-accounts", "integrations", "wearables", "knowledge", "ecosystem", "longitudinal", "risk-models", "genomics", "pgx", "clinical-review", "doctor-review", "audio-consultations", "video-consultations", "monitoring", "genetic-data", "cardiometabolic", "multimodal", "health-models"];
  const wrong = NOT_AVAILABLE.filter((k) => !status[k] || status[k].status === "now");
  check("capabilities verified as not available (production, 14 Dec 2026) are not marked available", wrong.length === 0, wrong.join(" "));
  check("research capabilities are labelled research, not planned or available", ["longitudinal", "risk-models", "genomics", "pgx", "genetic-data", "cardiometabolic", "multimodal", "health-models"].every((k) => status[k].status === "research"));
  const strays = PAGES.filter((p) => /Available now/.test(html[p].replace(/<span class="status[^>]*>Available now<\/span>|<small data-cap="[\w-]+">Available now<\/small>|<text[^>]* data-cap="[\w-]+">Available now<\/text>/g, "")));
  const tabs = [...html["/"].matchAll(/<small data-cap="([\w-]+)">([^<]*)<\/small>/g)];
  const svgWords = PAGES.flatMap((p) => [...html[p].matchAll(/<svg[\s\S]*?<\/svg>/g)].flatMap((m) => [...m[0].matchAll(/<text([^>]*)>(Available now|In development|Research direction|Planned)<\/text>/g)].filter((t) => !/data-cap=/.test(t[1])).map((t) => `${p}: ${t[2]}`)));
  check("status words inside diagrams come from status.json too", svgWords.length === 0, svgWords.join(" | "));
  const names = Object.fromEntries(Object.entries(status).filter(([k]) => !k.startsWith("_")).map(([, v]) => [v.name, v.status]));
  const panelErr = PAGES.flatMap((p) => [...html[p].matchAll(/<div class="(now|dev|later|research)"><h3>[^<]*<\/h3><ul>([\s\S]*?)<\/ul><\/div>/g)].flatMap((m) => [...m[2].matchAll(/<li>([^<]*)<\/li>/g)].filter((li) => names[li[1]] !== m[1]).map((li) => `${p}: ${li[1]} under ${m[1]}`)));
  check("every \"Where Doctine is today\" panel lists only capabilities from status.json, each under its own status", panelErr.length === 0 && PAGES.some((p) => /class="avail"/.test(html[p])), panelErr.join(" | "));
  check('"Available now" appears only as a status label', strays.length === 0, strays.join(" "));
}

// ---- claims that must only ever be denied ----------------------------------------------------------------------------
{
  const RISKY = [/predict\w*[^.\n]{0,60}\b(heart attack|stroke|cancer|disease|condition|illness)/i, /\b(decode|sequence)\w*[^.\n]{0,40}\b(DNA|genome|genetic variant)/i,
    /know\w* (what|which) (disease|condition)[^.\n]{0,40}(you will|you'll) develop/i, /\b(knows|predicts?) your future/i, /learns? (everything )?from every (patient|conversation|consultation)/i,
    /prevent (every|all) (serious )?(illness|disease)/i, /\bdiagnos(es|ing) (you|your)\b/i, /AI-powered/i];
  const NEG = /\b(not|n't|never|no|won't|doesn't|don't|isn't|aren't|without|nor|cannot|can't)\b|^That (it|a|any|genomic)/i;
  const found = [];
  // lists of denials ("What it doesn't do", "What Doctine will not claim") are denials by structure
  const scanned = (h) => text(h.replace(/<ul class="(?:ticks no|not-list)"[\s\S]*?<\/ul>/g, " "));
  const denialLists = PAGES.flatMap((p) => [...html[p].matchAll(/<h2[^>]*>([^<]*)<\/h2>[\s\S]{0,400}?<ul class="not-list"/g)].map((m) => [p, m[1]]));
  check("every list of denials sits under a heading that says so", denialLists.every(([, h]) => /not|n't|won't|isn't|precise|limit|edges|have/i.test(h)), denialLists.map(([p, h]) => `${p}: ${h}`).join(" | "));
  for (const p of PAGES) for (const line of scanned(html[p]).split(/\n|(?<=[.!?])\s+/)) for (const re of RISKY) if (re.test(line) && !NEG.test(line.trim())) found.push(`${p}: "${line.trim().slice(0, 120)}"`);
  check("claims about predicting disease, decoding DNA, AI that learns from everyone or prevents all illness appear only as denials", found.length === 0, found.join(" | "));
  const promo = PAGES.flatMap((p) => [...html[p].matchAll(/<a [^>]*class="btn[^"]*"[^>]*>([^<]*)/g)].map((m) => [p, m[1]])).filter(([, t]) => /\b(book|booking|consult(ation)? now|waitlist|wait list|pre-?order|subscribe)\b/i.test(t));
  check("no button offers booking, a consultation or a waitlist", promo.length === 0, promo.map(([p, t]) => `${p}: ${t}`).join(" | "));
  const FORM_PAGES = ["/doctors/join/", "/care/find-a-doctor/"];
  const formy = (h) => /<form[\s>]|<textarea[\s>]|<select[\s>]|<input(?![^>]*type="range")[\s>]|<input[^>]*\bname=/.test(h);
  check("only the two interest pages have a form (a demonstration's slider, with no name and no form, is the only other input)", !PAGES.filter((p) => !FORM_PAGES.includes(p)).some((p) => formy(html[p])) && FORM_PAGES.every((p) => formy(html[p])));
  check("each interest form asks for consent, uploads no files, and falls back to an email address without script", FORM_PAGES.every((p) => {
    const h = html[p], forms = [...h.matchAll(/<form [^>]*data-interest="(doctor|patient)"[^>]*>([\s\S]*?)<\/form>/g)];
    return forms.length === 1 && /<form [^>]*\bhidden\b/.test(h) && /name="consent" type="checkbox"/.test(forms[0][2]) && !/type="file"|<textarea/.test(forms[0][2])
      && /data-interest-fallback="[^"]+"[^>]*>[^<]*(<!--email_off-->)?<a href="mailto:support@doctine\.com/.test(h) && /<script src="\/assets\/interest\.js/.test(h); }));
  { const js = readFileSync(new URL("../../website/assets/interest.js", import.meta.url), "utf8");
    check("the interest forms post only to the app's /api/interest, and say \"received\" only when the server confirms", /const ENDPOINT = "https:\/\/app\.doctine\.com\/api\/interest"/.test(js) && (js.match(/fetch\(/g) || []).length === 1 && /r\.ok && body\.stored === true/.test(js)); }
  check("the doctor form says registering interest is not verification", /isn't verification|is not verification|not verification/.test(html["/doctors/join/"]));
}

// ---- fictional data is labelled --------------------------------------------------------------------------------------
{
  const unlabelled = [];
  for (const p of PAGES) for (const m of html[p].matchAll(/<figure class="fig[\s\S]*?<\/figure>|<div class="demo[\s\S]*?<p class="demo-note">[\s\S]*?<\/p>|<div class="demo-frame"[\s\S]*?<\/(?:ol|svg)>/g)) {
    const t = m[0].replace(/<[^>]+>/g, " ");
    if (/\d/.test(t.replace(/viewBox[^>]*/g, "")) && !/fictional|made-up|made up|illustration/i.test(t)) unlabelled.push(`${p}: ${t.replace(/\s+/g, " ").trim().slice(0, 60)}`);
  }
  check("every figure or demonstration that shows numbers or dates says it is fictional or made up", unlabelled.length === 0, unlabelled.join(" | "));
}

// ---- structured data, titles, descriptions ---------------------------------------------------------------------------
{
  const types = PAGES.flatMap((p) => [...html[p].matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => [p, m[1]]));
  let parsed = true; const allTypes = [];
  for (const [p, j] of types) { try { const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (o["@type"]) allTypes.push([p, o["@type"]]); Object.values(o).forEach(walk); } }; walk(JSON.parse(j)); } catch { parsed = false; } }
  const ALLOWED = new Set(["Organization", "WebSite", "WebPage", "BreadcrumbList", "ListItem", "Article"]);
  const odd = allTypes.filter(([, t]) => !ALLOWED.has(t));
  check("structured data parses and uses only Organization, WebSite, WebPage, BreadcrumbList and Article", parsed && odd.length === 0, odd.map(([p, t]) => `${p}: ${t}`).join(" "));
  check("the homepage declares the organisation and the website", allTypes.some(([p, t]) => p === "/" && t === "Organization") && /"@id":"https:\/\/doctine\.com\/#site"/.test(html["/"]));
  const noCrumbs = PAGES.filter((p) => p !== "/" && !allTypes.some(([q, t]) => q === p && t === "BreadcrumbList"));
  check("every page except the homepage has visible breadcrumbs and matching BreadcrumbList data", noCrumbs.length === 0, noCrumbs.join(" "));
  check("the article declares itself as an Article with a publication date", /"@type":"Article"[^<]*"datePublished":"2026-12-14"/.test(html["/insights/where-did-that-number-come-from/"]));
  const titles = PAGES.map((p) => (html[p].match(/<title>([^<]+)<\/title>/) || [])[1]);
  const descs = PAGES.map((p) => (html[p].match(/<meta name="description" content="([^"]+)"/) || [])[1]);
  check("every page has its own title and description", new Set(titles).size === PAGES.length && new Set(descs).size === PAGES.length && descs.every((d) => d && d.length >= 70 && d.length <= 260));
  const missing = PAGES.filter((p) => !existsSync(join(root, p, "index.html")));
  check("every page in the navigation exists", missing.length === 0 && [...header.matchAll(/href="(\/[^"#]*)"/g)].every((m) => existsSync(join(root, m[1], m[1].endsWith("/") ? "index.html" : ""))));
}

// ---- audit of 16 Dec 2026 (docs/DOCTINE_WEBSITE_AUDIT_2026-12-16.md) -----------------------------------------------
{
  // the homepage's doctor journey describes a service that isn't open: every step carries its status from status.json,
  // and none may read "Available now" while production has no verified doctor (0 practitioners, 16 Dec 2026)
  const care = (html["/"].match(/<section[^>]*aria-labelledby="care-title"[\s\S]*?<\/section>/) || [""])[0];
  const steps = [...care.matchAll(/<li><div><b>([^<]+)<\/b>[\s\S]*?<\/li>/g)].map((m) => [m[1], (m[0].match(/data-cap="([\w-]+)"/) || [])[1]]);
  const badSteps = steps.filter(([, k]) => !k || !status[k] || status[k].status === "now").map(([t, k]) => `${t}:${k || "no label"}`);
  check("every step of the homepage's doctor journey shows its status, and none is marked available", steps.length === 7 && badSteps.length === 0, badSteps.join(" | ") || `${steps.length} steps`);
  // the hero doesn't present doctors as part of the platform today
  const lede = text((html["/"].match(/<p class="lede">[\s\S]*?<\/p>/) || [""])[0]);
  check("the homepage hero presents doctors as joining when the network opens, not as connected today", /as our doctor network opens/.test(lede) && !/and the doctors who care for you, brought together/.test(lede), lede);
  // the release of the app now in production (0c9009d) did not pass the live evaluation (staging run of 15 Dec: the
  // evaluation account ran out of credit: 74/145 passed, 7 failed, 64 errors), so no page may say answers are checked or must pass before release
  const evalClaims = PAGES.flatMap((p) => [...text(html[p]).matchAll(/[^.]{0,60}\b(before each release|before every release|must pass our (safety )?test)[^.]{0,40}/gi)].map((m) => `${p}: ${m[0].trim()}`));
  check("no page says the assistant passes its tests before each release (not true of the release in production)", evalClaims.length === 0, evalClaims.join(" | "));
  check("medical safety states Doctine's intended use", /id="intended-use"/.test(html["/medical-safety/"]) && /not intended to diagnose, treat, cure or prevent any disease/.test(html["/medical-safety/"]));
  // web reminders fire only while the app is open (public/sw.js only handles notification clicks): every page that
  // describes reminders as a feature says so
  const remPages = ["/platform/medicines/", "/medical-safety/"].filter((p) => PAGES.includes(p));
  const noLimit = remPages.filter((p) => !/only while Doctine is open/.test(text(html[p])));
  check("pages that describe medicine reminders say they appear only while Doctine is open", remPages.length === 2 && noLimit.length === 0, noLimit.join(" "));
  // unbuilt capabilities use the registry's words, not a promise of sequence or timing
    const timing = PAGES.flatMap((p) => [...text(html[p]).matchAll(/[^.]{0,60}\b(are next|is next|Next, we|coming soon|launching soon)\b[^.]{0,40}/gi)].map((m) => `${p}: ${m[0].trim()}`));
  check("no page promises timing for unbuilt features (\"next\", \"coming soon\")", timing.length === 0, timing.join(" | "));
}

console.log(results.join("\n"));
console.log(results.filter((r) => r.startsWith("PASS")).length + "/" + results.length + " passed");
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
