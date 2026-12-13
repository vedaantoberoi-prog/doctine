/**
 * Doctine · the doctor directory in a real browser.
 *   Patient side: "Share with a doctor" → "Or find a verified doctor", driven against the REAL /api/share handler in this
 *   test process, with the database's directory functions simulated in memory under the same rules (only listed
 *   doctors, A–Z, filters, one active share per doctor, sharing by directory id).
 *   Doctor side: the listing card on /doctor, with /api/doctor stood in (only a verified doctor can list; listing needs
 *   the confirmation; unlisting needs none).
 * The rules themselves are tested on PostgreSQL in tests/doctor_directory.test.sql. Fictional people only.
 */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import shareFn, { _resetShareCache } from "../../netlify/functions/share.mjs";
import { _resetSettingsCache } from "../../netlify/lib/settings.mjs";
import { _resetTokenCache } from "../../netlify/lib/ratelimit.mjs";
import { SCOPES } from "../../netlify/lib/doctors/sharing.mjs";
import { STATUS_TEXT, COUNCILS, SPECIALTIES, LANGUAGES, MODES, DOCUMENT_KINDS, MAX_FILE_BYTES } from "../../netlify/lib/doctors/verification.mjs";
const BASE = process.env.DOCTINE_BASE || "http://localhost:8888";
const fakeSrc = readFileSync(new URL("./fake-supabase-strict.js", import.meta.url), "utf8");
const out = [], errs = [];
const check = (name, ok, detail = "") => { const line = (ok ? "PASS " : "FAIL ") + name + (detail ? "  — " + detail : ""); out.push(line); console.log(line); };
const b = await chromium.launch();
const UID = "f7000000-0000-4000-8000-0000000000aa";
const HOSTILE = `<img src=x onerror="window.__pwned=1">`;
const DOCS = [
  { id: "0b6f0c0e-4a3d-4c51-9a55-7e1d2f3a4b01", name: "Dr Zoya Fictional", registration_number: "KMC/777", registration_council: "Karnataka Medical Council", registration_year: 2011, qualifications: [{ degree: "MBBS", institution: "Fictional College", year: 2010 }], specialties: ["Paediatrics"], languages: ["English", "Kannada"], experience_years: 13, city: "Bengaluru", bio: "Fictional children's doctor. " + HOSTILE, verified: true, verified_at: "2026-11-01T10:00:00Z", verified_until: "2027-11-01T10:00:00Z" },
  { id: "0b6f0c0e-4a3d-4c51-9a55-7e1d2f3a4b02", name: "Dr Anil Fictional", registration_number: "DMC/111", registration_council: "Delhi Medical Council", registration_year: 2009, qualifications: [{ degree: "MBBS", institution: "Fictional College", year: 2008 }, { degree: "MD", institution: "Fictional Institute", year: 2012 }], specialties: ["General physician", "Diabetology"], languages: ["English", "Hindi"], experience_years: 15, city: "New Delhi", bio: null, verified: true, verified_at: "2026-10-01T10:00:00Z", verified_until: "2027-10-01T10:00:00Z" },
  { id: "0b6f0c0e-4a3d-4c51-9a55-7e1d2f3a4b03", name: "Dr Meera Fictional", registration_number: "MMC/2010/1", registration_council: "Maharashtra Medical Council", registration_year: 2010, qualifications: [{ degree: "MBBS", institution: "Fictional College", year: 2009 }], specialties: ["General physician"], languages: ["English", "Marathi"], experience_years: 9, city: "Pune", bio: "Fictional GP.", verified: true, verified_at: "2026-09-01T10:00:00Z", verified_until: "2027-09-01T10:00:00Z" },
];

function database(listed = DOCS) {
  const st = { shares: [], calls: [] };
  const ok = (v) => new Response(JSON.stringify(v)); const err = (code, status, message = "") => new Response(JSON.stringify({ code, message }), { status });
  const vis = () => [...listed].sort((x, y) => x.name.toLowerCase().localeCompare(y.name.toLowerCase()));
  const fetchImpl = async (url, init = {}) => {
    url = String(url); const body = init.body ? JSON.parse(init.body) : null;
    if (url.endsWith("/auth/v1/user")) return /^Bearer .+/.test(init.headers.authorization || "") ? ok({ id: UID }) : new Response("{}", { status: 401 });
    if (url.endsWith("/rpc/public_settings")) return ok({ flags: { record_sharing: true, doctor_directory: true }, maintenance: { on: false }, announcements: [] });
    if (url.endsWith("/rpc/rate_limit_hit")) return ok([{ allowed: true, hits: 1, reset_at: new Date(Date.now() + 6e5).toISOString() }]);
    st.calls.push({ fn: url.split("/rpc/")[1], body });
    if (url.endsWith("/rpc/patient_clinician_items")) return ok({ questions: [], notes: [] });
    if (url.endsWith("/rpc/share_list")) return ok({ shares: st.shares.map((s) => ({ ...s, active: true, opened: 0 })), access: [] });
    if (url.endsWith("/rpc/directory_search")) {
      const p = body.p, hit = vis().filter((d) => (!p.specialty || d.specialties.includes(p.specialty)) && (!p.language || d.languages.includes(p.language)) && (!p.city || d.city.toLowerCase().includes(p.city.toLowerCase())) && (!p.q || d.name.toLowerCase().includes(p.q.toLowerCase())));
      return ok({ doctors: hit.slice(p.offset, p.offset + 2), total: hit.length, offset: p.offset, limit: 2, specialties: [...new Set(vis().flatMap((d) => d.specialties))].sort(), languages: [...new Set(vis().flatMap((d) => d.languages))].sort() });
    }
    if (url.endsWith("/rpc/directory_doctor")) { const d = listed.find((x) => x.id === body.p_id); return d ? ok({ ...d, already_sharing: st.shares.some((s) => s.doctor.name === d.name) }) : err("P0002", 404); }
    if (url.endsWith("/rpc/share_create")) {
      const d = listed.find((x) => x.id === body.p.doctor); if (!d) return err("P0002", 404);
      if (st.shares.some((s) => s.doctor.name === d.name)) return err("22023", 400, "you are already sharing with this doctor; stop that share first to change it");
      st.shares.unshift({ id: "f7000000-0000-4000-8000-00000000000" + st.shares.length, doctor: { name: d.name, registration_number: d.registration_number, registration_council: d.registration_council, qualifications: d.qualifications.map((q) => q.degree), specialties: d.specialties }, scopes: body.p.scopes, purpose: body.p.purpose, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + body.p.days * 864e5).toISOString(), revoked_at: null });
      return ok({ ok: true });
    }
    return new Response("{}", { status: 404 });
  };
  return { st, fetchImpl };
}

async function patient(features, { width = 390, listed } = {}) {
  const ctx = await b.newContext({ viewport: { width, height: 844 } });
  await ctx.addInitScript({ content: fakeSrc });
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(e.message));
  const db = database(listed);
  const env = { SUPABASE_URL: "https://fictional.supabase.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service-fictional", RATE_LIMIT_SECRET: "r".repeat(40) };
  const dirOn = features.doctor_directory === true;
  await ctx.route("**/*", async (r) => { const u = r.request().url();
    if (u.endsWith("/api/config")) return r.fulfill({ contentType: "application/json", body: JSON.stringify({ supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "anon", accounts: "supabase", features }) });
    if (u.includes("/api/share")) {
      _resetShareCache(); _resetSettingsCache(); _resetTokenCache();
      const rq = r.request(), body = rq.postData();
      const fi = async (url, init) => (String(url).endsWith("/rpc/public_settings") ? new Response(JSON.stringify({ flags: { record_sharing: true, doctor_directory: dirOn }, maintenance: { on: false }, announcements: [] })) : db.fetchImpl(url, init));
      const res = await shareFn(new Request(u, { method: rq.method(), headers: rq.headers(), body: rq.method() === "POST" ? body : undefined }), {}, { env, fetchImpl: fi, log: () => {} });
      return r.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
    }
    if (u.startsWith(BASE)) return r.continue(); return r.abort(); });
  await pg.goto(BASE + "/index.html"); await pg.waitForTimeout(700);
  await pg.click("[data-auth=register]"); await pg.fill("input[name=name]", "Asha"); await pg.fill("input[name=email]", `asha${Math.random().toString(16).slice(2, 8)}@example.com`); await pg.fill("input[name=pw]", "secret1234"); await pg.check("input[name=ack]"); await pg.click("#rf button.pri"); await pg.waitForTimeout(700);
  await pg.evaluate(() => go("sharing")); await pg.waitForTimeout(900);
  return { ctx, pg, db };
}
const text = (pg, sel = "body") => pg.evaluate((q) => (document.querySelector(q) || {}).innerText || "", sel);
const W = (pg, ms) => pg.waitForTimeout(ms);
const names = (pg) => pg.$$eval("#shdirlist .font-semibold", (x) => x.map((e) => e.textContent));

// ── patient side ──
{
  const { ctx, pg, db } = await patient({ record_sharing: true });
  check("with the directory switch off, sharing works by code only: no list of doctors and no directory search", !(await pg.$("#shdirbox")) && !!(await pg.$("#shcode")) && !db.st.calls.some((c) => c.fn === "directory_search"));
  await ctx.close();
}
{
  const { ctx, pg, db } = await patient({ record_sharing: true, doctor_directory: true });
  const t = await text(pg, "#shdirbox");
  check("with it on, “Or find a verified doctor” appears under the code box", !!(await pg.$("#shcode")) && /Or find a verified doctor/.test(t));
  check("it says how the list works: checked registration, chose to be listed, A–Z, no rating or ranking, no booking", /registration Doctine has checked/.test(t) && /chose to be listed/.test(t) && /A–Z/.test(t) && /doesn’t rate or rank/.test(t) && /can’t book a consultation/.test(t));
  check("the list loads by itself, alphabetically, two at a time", (await names(pg)).join("|") === "Dr Anil Fictional|Dr Meera Fictional" && /3 doctors/.test(t) && !!(await pg.$("#shdirmore")));
  check("each card shows registration number, council and year, degrees, specialties, languages, city and experience", /DMC\/111 · Delhi Medical Council, 2009/.test(t) && /MBBS, MD · General physician, Diabetology/.test(t) && /English, Hindi · New Delhi · 15 years’ experience/.test(t));
  check("no stars, scores, ratings or 'top' labels anywhere on the screen", !/★|\b(rating|rated|score|top doctor|best)\b/i.test((await text(pg, "#shdirbox")).replace(/doesn’t rate or rank/, "")));
  await pg.click("#shdirmore"); await W(pg, 700);
  check("Show more adds the next page", (await names(pg)).join("|") === "Dr Anil Fictional|Dr Meera Fictional|Dr Zoya Fictional" && !(await pg.$("#shdirmore")));
  await pg.click("#shdirlist li:nth-child(3) details summary"); await W(pg, 200);
  check("a doctor's About text is shown as plain text: markup in it is never run", /<img src=x onerror=/.test(await text(pg, "#shdirlist li:nth-child(3)")) && !(await pg.evaluate(() => window.__pwned)) && !(await pg.$("#shdirlist img")));
  if (process.env.SHOTS) await pg.screenshot({ path: `${process.env.SHOTS}/directory-list-390.png`, fullPage: true });
  await pg.selectOption("#shdir select[name=specialty]", "Paediatrics"); await pg.click("#shdir button"); await W(pg, 700);
  check("filtering by specialty", (await names(pg)).join("|") === "Dr Zoya Fictional" && /1 doctor\b/.test(await text(pg, "#shdirbox")));
  await pg.selectOption("#shdir select[name=specialty]", ""); await pg.fill("#shdir input[name=city]", "pune"); await pg.press("#shdir input[name=city]", "Enter"); await W(pg, 700);
  check("filtering by city, ignoring case, with Enter", (await names(pg)).join("|") === "Dr Meera Fictional");
  const sc = db.st.calls.filter((c) => c.fn === "directory_search").at(-1);
  check("the search is sent for the person in the sign-in token, with only the filters used", sc.body.p_patient === UID && JSON.stringify(sc.body.p) === JSON.stringify({ city: "pune", offset: 0 }));
  await pg.fill("#shdir input[name=city]", ""); await pg.fill("#shdir input[name=q]", "nobody"); await pg.click("#shdir button"); await W(pg, 700);
  check("no match says so, and points back to the code", /No listed doctor matches/.test(await text(pg, "#shdirbox")) && /ask your doctor for their code/.test(await text(pg, "#shdirbox")));
  await pg.fill("#shdir input[name=q]", "meera"); await pg.click("#shdir button"); await W(pg, 700);
  await pg.click("[data-shpick]"); await W(pg, 900);
  const f = await text(pg, "#shf");
  check("Choose opens the same share form, with the doctor's registration shown and 'not a rating'", /Dr Meera Fictional/.test(f) && /MMC\/2010\/1/.test(f) && /isn’t a rating/.test(f) && !!(await pg.$("input[name=confirm]")));
  check("the directory is hidden while a doctor is chosen", !(await pg.$("#shdirbox")));
  await pg.click("#shf button.pri"); await W(pg, 300);
  check("sharing still needs the confirmation (nothing sent)", /Please tick the box to confirm/.test(await text(pg)) && !db.st.calls.some((c) => c.fn === "share_create"));
  await pg.check("input[name=confirm]"); await pg.click("#shf button.pri"); await W(pg, 900);
  const c = db.st.calls.find((x) => x.fn === "share_create");
  check("Share sends the doctor's directory id and no code, for the person in the sign-in token", !!c && c.body.p_patient === UID && c.body.p_code === null && c.body.p.doctor === DOCS[2].id && c.body.p.confirm === true);
  check("“Sharing now” lists the doctor", /Sharing now/.test(await text(pg)) && /Dr Meera Fictional/.test(await text(pg, "body")));
  await pg.fill("#shdir input[name=q]", "meera"); await pg.click("#shdir button"); await W(pg, 700);
  await pg.click("[data-shpick]"); await W(pg, 900);
  check("choosing a doctor you already share with says so instead of opening the form", /already sharing with Dr Meera Fictional/.test(await text(pg)) && !(await pg.$("#shf")));
  const o = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("390px: no sideways scrolling", o <= 1, "overflow " + o);
  if (process.env.SHOTS) await pg.screenshot({ path: `${process.env.SHOTS}/directory-390.png`, fullPage: true });
  await ctx.close();
}
{
  const { ctx, pg } = await patient({ record_sharing: true, doctor_directory: true }, { listed: [] });
  check("an empty directory says no listed doctor matches, and the code still works", /No listed doctor matches/.test(await text(pg, "#shdirbox")) && !!(await pg.$("#shcode")));
  await ctx.close();
}

// ── doctor side ──
const OPTIONS = { councils: COUNCILS, specialties: SPECIALTIES, languages: LANGUAGES, modes: MODES, document_kinds: DOCUMENT_KINDS, status_text: STATUS_TEXT, max_file_bytes: MAX_FILE_BYTES };
async function doctorPage({ directory = true, status = "VERIFIED" } = {}) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 900 } });
  await ctx.addInitScript({ content: fakeSrc });
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(e.message));
  const calls = [];
  const app = { status, exists: true, editable: false, full_name: "Dr Meera Fictional", registration_number: "MMC/2010/1", registration_council: "Maharashtra Medical Council", registration_year: 2010, qualifications: [{ degree: "MBBS", institution: "Fictional College", year: 2009 }], specialties: ["General physician"], languages: ["English", "Marathi"], consultation_modes: ["video"], experience_years: 9, bio: "Fictional GP.", documents: [], history: [], missing: [], expires_at: new Date(Date.now() + 300 * 864e5).toISOString(), verified_at: new Date().toISOString() };
  const L = { listed: false, city: null, listed_at: null };
  const listing = () => ({ can_list: status === "VERIFIED", listed: L.listed, listed_at: L.listed_at, city: L.city, preview: { name: app.full_name, registration_number: app.registration_number, registration_council: app.registration_council, registration_year: app.registration_year, qualifications: app.qualifications, specialties: app.specialties, languages: app.languages, experience_years: app.experience_years, bio: app.bio, city: L.city, verified: true, verified_at: app.verified_at, verified_until: app.expires_at } });
  await pg.route("**/*", async (r) => {
    const u = r.request().url();
    if (u.endsWith("/api/config")) return r.fulfill({ contentType: "application/json", body: JSON.stringify({ supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "anon", accounts: "supabase", environment: "staging", features: { doctor_onboarding: true } }) });
    if (u.endsWith("/api/doctor")) {
      const send = (s, j) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(j) });
      if (!/^Bearer tok-/.test(r.request().headers().authorization || "")) return send(401, { error: "unauthorized" });
      if (r.request().method() === "GET") return send(200, { available: true, application: app, options: OPTIONS, sharing: { on: true, scopes: SCOPES, brief: false, directory } });
      const body = JSON.parse(r.request().postData() || "{}"); calls.push(body);
      if (body.action === "listing") return directory ? send(200, listing()) : send(503, { error: "switched_off" });
      if (body.action === "set_listing") {
        if (body.listed && status !== "VERIFIED") return send(400, { error: "invalid", message: "only a verified doctor can be listed" });
        if (body.listed && body.confirm !== true) return send(400, { error: "invalid", message: "please confirm" });
        if (body.listed && body.city && !/^[A-Za-z .'()-]{2,60}$/.test(body.city)) return send(400, { error: "invalid", message: "the city can only contain letters, spaces and . ' ( ) -" });
        Object.assign(L, body.listed ? { listed: true, city: body.city || null, listed_at: L.listed_at || new Date().toISOString() } : { listed: false });
        return send(200, listing());
      }
      return send(200, {});
    }
    if (u.startsWith(BASE)) return r.continue(); return r.abort();
  });
  await pg.goto(BASE + "/doctor/"); await pg.waitForSelector(".gate, .dwrap", { timeout: 10000 });
  await pg.evaluate(async () => { const c = window.supabase.createClient("https://x.supabase.co", "anon"); await c.auth.signUp({ email: "dr.meera.fictional@example.test", password: "fictional-pass-1", options: { data: {} } }); });
  await pg.reload(); await pg.waitForSelector(".dwrap", { timeout: 10000 }); await pg.waitForTimeout(400);
  return { ctx, pg, calls };
}
{
  const { ctx, pg, calls } = await doctorPage({ directory: false });
  check("doctor page, directory off: no listing card, and the page says being verified doesn't list anyone", !(await pg.$("#listing")) && /doesn't list you for patients/.test(await text(pg, ".dwrap")) && !calls.some((c) => c.action === "listing"));
  await ctx.close();
}
{
  const { ctx, pg } = await doctorPage({ status: "UNDER_REVIEW" });
  check("doctor page, not yet verified: no listing card", !(await pg.$("#listing")));
  await ctx.close();
}
{
  const { ctx, pg, calls } = await doctorPage();
  const t = await text(pg, "#listing");
  check("a verified doctor sees “Not listed” and that patients can share only by code", /Not listed/.test(t) && /only if you give them your code/.test(t));
  check("…a preview of exactly what patients would see, with no consultation modes", /MMC\/2010\/1 · Maharashtra Medical Council, 2010/.test(t) && /MBBS, Fictional College, 2009/.test(t) && /English, Marathi/.test(t) && !/video/i.test(t));
  check("…and the consent wording: who sees it, no booking, stop any time, automatic unlisting", /signed-in Doctine users can see the details above/.test(t) && /can't book or consult/.test(t) && /stop being listed at any time/.test(t) && /unlisted automatically/.test(t));
  await pg.click("#dolist"); await W(pg, 200);
  check("List me without the tick is refused on the page (nothing sent)", /Tick the box/.test(await text(pg, "#lerr")) && !calls.some((c) => c.action === "set_listing"));
  await pg.fill("#lcity", "Pune 411001"); await pg.check("#lconfirm"); await pg.click("#dolist"); await W(pg, 400);
  check("a city the database won't accept is explained", /letters, spaces/.test(await text(pg, "#lerr")));
  await pg.fill("#lcity", "Pune"); await pg.check("#lconfirm"); await pg.click("#dolist"); await W(pg, 500);
  const c = calls.filter((x) => x.action === "set_listing").at(-1);
  check("List me sends the explicit confirmation and the city", c && c.listed === true && c.confirm === true && c.city === "Pune");
  check("…and the card now says Listed, since when, with the city", /Listed/.test(await text(pg, "#listing")) && /Listed since/.test(await text(pg, "#listing")) && /Pune/.test(await text(pg, "#listing")));
  await pg.click("#unlist"); await W(pg, 500);
  check("Stop listing me unlists at once, without a confirmation", calls.filter((x) => x.action === "set_listing").at(-1).listed === false && /Not listed/.test(await text(pg, "#listing")));
  const o = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("doctor page 390px: no sideways scrolling", o <= 1, "overflow " + o);
  await ctx.close();
}
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await b.close();
const failed = out.filter((l) => l.startsWith("FAIL")).length;
console.log(failed ? `${out.length - failed} directory checks passed, ${failed} FAILED` : `all ${out.length} directory checks passed`);
process.exitCode = failed ? 1 : 0;
