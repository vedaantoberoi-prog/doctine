/* Doctine · for doctors (app.doctine.com/doctor). Phase 1 of the doctor network: a doctor's professional details,
 * credential files and verification status.
 *
 * This page holds no privileges. It signs in with the normal Doctine account (Supabase Auth, publishable key) and sends
 * the person's own token to /api/doctor, where the server and the database decide everything. Credential files go to
 * private storage that browsers can't read back; only Doctine reviewers open them, and each opening is logged.
 * Verification, directory listing and accepting consultation requests are separate steps.
 */
"use strict";
(() => {
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const fmtD = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const dt = (v, time = true) => (v && !Number.isNaN(Date.parse(v)) ? (time ? fmt : fmtD).format(new Date(v)) : "—");
const kb = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");
const TONE = { NOT_STARTED: "none", DOCUMENTS_SUBMITTED: "info", UNDER_REVIEW: "warn", INFO_REQUIRED: "warn", VERIFIED: "good", REJECTED: "bad", SUSPENDED: "bad", EXPIRED_REQUIRES_REVERIFICATION: "warn" };
const FIELD = { full_name: "Full name", registration_number: "Registration number", registration_council: "Council", registration_year: "Year of registration", qualifications: "At least one qualification",
  specialties: "At least one specialty", languages: "At least one language", declaration: "The declaration", "doc:registration_certificate": "Registration certificate (file)", "doc:degree_certificate": "Degree certificate (file)", "doc:photo_id": "Photo ID (file)" };
const MODE = { text: "Text", audio: "Audio", video: "Video" };

const S = { sb: null, cfg: null, app: null, opt: null, busy: false, sharing: null, code: null, patients: null, open: null, brief: null };
function toast(msg, bad = false) { const t = document.createElement("div"); t.className = "toast" + (bad ? " bad" : ""); t.setAttribute("role", "status"); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 4200); }
async function token() { const { data } = await S.sb.auth.getSession(); return data.session && data.session.access_token; }
async function api(method, body) {
  const t = await token(); if (!t) { gate(); throw Object.assign(new Error("signed_out"), { code: "signed_out" }); }
  const r = await fetch("/api/doctor", { method, headers: { authorization: "Bearer " + t, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401) gate("Please sign in again."); throw Object.assign(new Error(j.error || "error"), { code: j.error, status: r.status, message: j.message, fields: j.fields, missing: j.missing }); }
  return j;
}

async function boot() {
  try { S.cfg = await (await fetch("/api/config", { cache: "no-store" })).json(); } catch { S.cfg = null; }
  if (!S.cfg || !S.cfg.supabaseUrl || !window.supabase) return page(`<h1>Not available</h1><p>This site isn't connected to its account service.</p>`);
  if (S.cfg.features && S.cfg.features.doctor_onboarding === false) return closed();
  S.sb = window.supabase.createClient(S.cfg.supabaseUrl, S.cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  S.sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") gate(); });
  await enter();
}
const page = (inner) => { $("#root").innerHTML = `<main class="gate"><div class="card"><div class="mark" aria-hidden="true">D</div>${inner}</div></main>`; };
const closed = () => page(`<h1>Doctor sign-up isn't open yet</h1><p>Doctine is preparing its doctor network. Verified doctors will be able to apply here.</p><div class="row"><a class="btn" href="/">Go to Doctine</a></div>`);

async function enter() {
  if (!(await token())) return gate();
  try { const j = await api("GET"); S.app = j.application; S.opt = j.options; S.sharing = j.sharing || null; S.listing = null;
    if (S.app && S.app.status === "VERIFIED" && S.sharing && S.sharing.on && S.sharing.directory) { try { S.listing = await api("POST", { action: "listing" }); } catch { S.listing = null; } } }
  catch (e) { if (e.code === "switched_off") return closed(); if (e.code === "signed_out" || e.status === 401) return; return page(`<h1>Something went wrong</h1><p>${esc(e.message || "Please try again in a moment.")}</p><div class="row"><button class="btn" id="re">Try again</button></div>`), ($("#re").onclick = enter); }
  const target=location.hash.match(/^#share-([a-f0-9-]{36})$/i)?.[1];
  if(target && S.app?.status==="VERIFIED" && S.sharing?.on){
    try{ S.patients=(await api("POST",{action:"patients"})).patients; }catch{ S.patients=null; }
    history.replaceState(null,"",location.pathname);
  }
  render();
  if(target){
    const row=document.getElementById("share-"+target);
    if(row){row.scrollIntoView({block:"center"});row.style.outline="2px solid currentColor";}
    else toast("This share isn’t available.",true);
  }
}

function gate(msg) {
  Object.assign(S, { app: null, code: null, patients: null, open: null, brief: null, listing: null });   // nothing from a previous account stays on screen
  $("#root").innerHTML = `<main class="gate"><form class="card" id="signin" novalidate><div class="mark" aria-hidden="true">D</div>
    <h1>Doctine for doctors</h1>
    <p>Apply to join Doctine's doctor network. Sign in with your Doctine account; we'll check your medical registration against the official register before anything else.</p>
    ${msg ? `<div class="callout" style="margin-bottom:10px">${esc(msg)}</div>` : ""}
    <label class="f" for="em">Email</label><input id="em" type="email" autocomplete="username" required>
    <label class="f" for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required>
    <p class="err" id="gerr" role="alert"></p>
    <button class="btn primary" style="width:100%;margin-top:14px;min-height:38px" type="submit">Sign in</button>
    <p class="hint" style="margin-top:12px">No account yet, or you use Google? Create or open your account at <a href="/">app.doctine.com</a> first, then come back to this page.</p>
  </form></main>`;
  $("#signin").addEventListener("submit", async (ev) => {
    ev.preventDefault(); const b = $("#signin button[type=submit]"); b.disabled = true; $("#gerr").textContent = "";
    const { error } = await S.sb.auth.signInWithPassword({ email: $("#em").value.trim(), password: $("#pw").value });
    b.disabled = false;
    if (error) { $("#gerr").textContent = /confirm/i.test(error.message) ? "Please confirm your email address first." : "That email and password didn't match."; return; }
    enter();
  });
}

/* ───────────── the application ───────────── */
function render() {
  if (S.brief) return renderBrief();
  const a = S.app, o = S.opt, st = a.status, tx = (o.status_text || {})[st] || { label: st, doctor: "" }, ed = !!a.editable;
  const quals = a.qualifications && a.qualifications.length ? a.qualifications : ed ? [{ degree: "", institution: "", year: "" }] : [];
  const chip = (name, list, chosen, label = (x) => x) => list.map((x) => `<label><input type="checkbox" name="${name}" value="${esc(x)}" ${(chosen || []).includes(x) ? "checked" : ""} ${ed ? "" : "disabled"}><span>${esc(label(x))}</span></label>`).join("");
  const docs = a.documents || [];
  const missing = a.missing || [];
  $("#root").innerHTML = `<div class="dwrap">
    <div class="dtop"><div class="mark" aria-hidden="true">D</div><h1>Doctine for doctors</h1><button class="btn sm ghost" id="so">Sign out</button></div>
    <section class="card"><div class="card-b"><div class="row"><span class="st ${TONE[st] || "none"}" id="status">${esc(tx.label)}</span>${st === "VERIFIED" && a.expires_at ? `<span class="muted">until ${dt(a.expires_at, false)}</span>` : ""}</div>
      <p style="margin:8px 0 0">${esc(tx.doctor)}</p>
      ${a.status_reason ? `<div class="callout warn" style="margin-top:8px"><span><b>From the Doctine reviewer:</b> ${esc(a.status_reason)}</span></div>` : ""}
      <p class="hint" style="margin-top:8px">${S.cfg.features?.consultations ? "Listing your practice and accepting consultations are separate choices." : S.sharing && S.sharing.directory ? "Being verified doesn't list you for patients on its own: you choose below whether to appear in Doctine's list of verified doctors. Consultations aren't open on Doctine yet." : "Being verified doesn't list you for patients: consultations aren't open on Doctine yet."} Verification checks your registration only; it isn't a rating.</p></div></section>

    ${st === "VERIFIED" && S.cfg.features?.consultations ? '<p><a class="btn primary" href="/consult/?doctor=1">Consultations and availability</a></p>' : ""}
    ${st === "VERIFIED" && S.sharing && S.sharing.on && S.sharing.directory && S.listing ? listingSection() : ""}
    ${st === "VERIFIED" && S.sharing && S.sharing.on ? sharedSection() : ""}
    <form id="app" novalidate>
    <section class="card dsec"><div class="card-h"><div><h3>Medical registration</h3><p>Exactly as it appears on your registration certificate and the register.</p></div></div><div class="card-b">
      <label class="f" for="full_name">Full name</label><input id="full_name" maxlength="120" value="${esc(a.full_name || "")}" ${ed ? "" : "disabled"} autocomplete="name">
      <div class="dgrid"><div><label class="f" for="registration_number">Registration number</label><input id="registration_number" maxlength="40" value="${esc(a.registration_number || "")}" ${ed ? "" : "disabled"}></div>
        <div><label class="f" for="registration_year">Year of registration</label><input id="registration_year" type="number" inputmode="numeric" min="1940" max="${new Date().getFullYear()}" value="${esc(a.registration_year || "")}" ${ed ? "" : "disabled"}></div></div>
      <label class="f" for="registration_council">Council</label><select id="registration_council" ${ed ? "" : "disabled"}><option value="">Choose…</option>${o.councils.map((c) => `<option ${a.registration_council === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <p class="err" data-err="full_name registration_number registration_year registration_council"></p></div></section>

    <section class="card dsec"><div class="card-h"><div><h3>Qualifications</h3><p>Your MBBS (or equivalent) and any postgraduate degrees.</p></div></div><div class="card-b" id="quals">
      ${quals.map((q, i) => qrow(q, i, ed)).join("")}
      ${ed ? `<div><button class="btn sm" type="button" id="addq">Add a qualification</button></div>` : ""}<p class="err" data-err="qualifications"></p></div></section>

    <section class="card dsec"><div class="card-h"><div><h3>Practice</h3><p>${S.sharing && S.sharing.directory ? "Self-reported. Shown to patients only if you choose to be listed once verified." : "Self-reported. Not shown to anyone yet."}</p></div></div><div class="card-b">
      <span class="f">Specialties (up to 5)</span><div class="chips">${chip("specialties", o.specialties, a.specialties)}</div>
      <span class="f">Languages you consult in</span><div class="chips">${chip("languages", o.languages, a.languages)}</div>
      <span class="f">Consultation modes you can offer</span><div class="chips">${chip("consultation_modes", o.modes, a.consultation_modes, (m) => MODE[m] || m)}</div>
      <label class="f" for="experience_years">Years of clinical experience</label><input id="experience_years" type="number" inputmode="numeric" min="0" max="70" value="${esc(a.experience_years ?? "")}" ${ed ? "" : "disabled"} style="max-width:140px">
      <label class="f" for="bio">About you (optional)</label><textarea id="bio" maxlength="1200" ${ed ? "" : "disabled"} placeholder="Your clinical interests and where you practise.">${esc(a.bio || "")}</textarea>
      <p class="err" data-err="specialties languages consultation_modes experience_years"></p></div></section>

    <section class="card dsec"><div class="card-h"><div><h3>Documents</h3><p>PDF, JPEG or PNG, up to 4 MB each. Stored privately; only Doctine reviewers checking your registration open them, and every opening is logged.</p></div></div><div class="card-b">
      ${Object.entries(o.document_kinds).map(([k, d]) => { const mine = docs.filter((x) => x.kind === k);
        return `<div class="dkind" data-kind="${k}"><b>${esc(d.label)}</b>${d.required ? "" : ` <span class="muted">(optional)</span>`}<div class="hint" style="margin:2px 0 0">${esc(d.hint)}</div>
          ${mine.map((x) => `<div class="dfile"><span class="nm">${esc(x.file_name)} <span class="muted">${kb(x.size_bytes)} · uploaded ${dt(x.uploaded_at)}</span></span>${ed ? `<button class="btn sm ghost" type="button" data-rm="${esc(x.id)}">Remove</button>` : ""}</div>`).join("")}
          ${ed ? `<label class="btn sm" style="margin-top:6px;display:inline-flex"><input type="file" accept="application/pdf,image/jpeg,image/png" data-up="${k}" style="position:absolute;width:1px;height:1px;opacity:0">${mine.length ? "Add another file" : "Upload"}</label>` : ""}</div>`; }).join("")}</div></section>

    <section class="card dsec"><div class="card-b">
      <label class="decl"><input type="checkbox" id="declaration" ${a.declaration_at ? "checked" : ""} ${ed ? "" : "disabled"}><span>I confirm these details are true and these documents are mine. I understand Doctine will check my registration on the official register (the NMC's National Medical Register or my State Medical Council's register) and will keep these documents and a record of the check.</span></label>
      <p class="err" data-err="declaration"></p></div></section>

    ${ed && missing.length && a.exists ? `<div class="callout" style="margin-top:12px"><span><b>Still needed before you can submit:</b><ul class="missing">${missing.map((m) => `<li>${esc(FIELD[m] || m)}</li>`).join("")}</ul></span></div>` : ""}
    ${ed ? `<div class="dfoot"><button class="btn" type="submit" id="save">Save</button><button class="btn primary" type="button" id="submit">Submit for verification</button></div>` : ""}
    </form>

    ${(a.history || []).length ? `<section class="card dsec"><div class="card-h"><div><h3>History</h3></div></div><div class="card-b"><ul class="timeline">${a.history.map((h) => `<li><b>${esc(((o.status_text || {})[h.to] || { label: h.to }).label)}</b> <span class="muted">${h.by === "doctor" ? "by you" : h.by === "system" ? "automatically" : "by a Doctine reviewer"} · ${dt(h.at)}</span>${h.reason && h.by !== "doctor" ? `<div>${esc(h.reason)}</div>` : ""}</li>`).join("")}</ul></div></section>` : ""}
    <p class="hint" style="margin-top:16px">Questions about your application: write to Doctine from the app (Settings → Help and feedback). Never send patient information.</p>
  </div>`;
  $("#so").onclick = async () => { await S.sb.auth.signOut({ scope: "local" }); gate(); };
  wireShared(); wireListing();
  const chapters = [...document.querySelectorAll(".dwrap .card-h h3")];
  if (chapters.length > 1) {
    const nav = document.createElement("nav");
    nav.setAttribute("aria-label", "Doctor workspace sections");
    nav.className = "doctor-jumps";
    for (const title of chapters) {
      const jump = document.createElement("button");
      jump.type = "button";
      jump.className = "btn sm";
      jump.textContent = title.textContent;
      jump.onclick = () => {
        title.tabIndex = -1;
        title.focus({preventScroll:true});
        title.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
      };
      nav.append(jump);
    }
    document.querySelector(".dtop").after(nav);
  }
  if (!ed) return;
  const addq = $("#addq"); if (addq) addq.onclick = () => { const box = $("#quals"); const n = $$(".qrow", box).length; if (n >= 8) return toast("At most 8 qualifications.", true); addq.parentElement.insertAdjacentHTML("beforebegin", qrow({ degree: "", institution: "", year: "" }, n, true)); wireQ(); };
  wireQ();
  $("#app").onsubmit = (e) => { e.preventDefault(); save(); };
  $("#submit").onclick = submit;
  $$("[data-rm]").forEach((b) => b.onclick = () => removeDoc(b.dataset.rm));
  $$("[data-up]").forEach((i) => i.onchange = () => { if (i.files && i.files[0]) upload(i.dataset.up, i.files[0]); });
  const sp = $$("input[name=specialties]"); sp.forEach((c) => c.onchange = () => { if (sp.filter((x) => x.checked).length > 5) { c.checked = false; toast("Choose up to 5 specialties.", true); } });
}

/* ───────────── the doctor directory (switch `doctor_directory`) ─────────────
 * Listing is the doctor's own choice, off by default, and only for a verified doctor. Patients see exactly the card
 * previewed here (registration details and the verified application's practice details), alphabetically, with no
 * ratings. Leaving verified status unlists automatically; re-verification never re-lists. */
function cardView(c) {
  const q = (c.qualifications || []).map((x) => [x.degree, x.institution, x.year].filter(Boolean).join(", "));
  return `<dl class="dl ro"><dt>Name</dt><dd>${esc(c.name || "—")}</dd><dt>Registration</dt><dd>${esc(c.registration_number || "—")} · ${esc(c.registration_council || "—")}${c.registration_year ? ", " + esc(c.registration_year) : ""}</dd>
    <dt>Qualifications</dt><dd>${q.length ? q.map(esc).join("<br>") : "—"}</dd><dt>Specialties</dt><dd>${esc((c.specialties || []).join(", ") || "—")}${(c.specialties || []).length ? (c.specialty_verified ? ` <span class="muted">(checked by Doctine)</span>` : ` <span class="muted">(self-declared, not checked by Doctine)</span>`) : ""}</dd>
    <dt>Languages</dt><dd>${esc((c.languages || []).join(", ") || "—")}</dd><dt>Experience</dt><dd>${c.experience_years != null ? esc(c.experience_years) + " years" : "—"}</dd>
    <dt>City</dt><dd>${esc(c.city || "—")}</dd><dt>About</dt><dd>${esc(c.bio || "—")}</dd><dt>Verified</dt><dd>${c.verified_at ? "on " + dt(c.verified_at, false) : "—"}${c.verified_until ? ", until " + dt(c.verified_until, false) : ""}</dd></dl>`;
}
function listingSection() {
  const L = S.listing, p = L.preview || {};
  if (!L.can_list) return L.why_not === "checks" ? `<section class="card dsec" id="listing"><div class="card-h"><div><h3>Doctine's list of verified doctors</h3><p>You can't be listed yet: your qualification and contact details need to be checked by a Doctine reviewer first. Write to us from the app (Settings → Help and feedback).</p></div></div></section>` : "";
  return `<section class="card dsec" id="listing"><div class="card-h"><div><h3>Doctine's list of verified doctors</h3><p>${L.listed ? "You're listed. Signed-in Doctine users can find you and choose to share their records with you." : "You're not listed. Patients can share with you only if you give them your code."}</p></div>${L.listed ? `<span class="st good">Listed</span>` : `<span class="st none">Not listed</span>`}</div><div class="card-b">
    <p class="hint">Patients see the details below in the alphabetical directory. Doctine does not rate, rank or endorse listed doctors. ${S.cfg.features?.consultations ? "To receive visit requests, also turn on availability under Consultations and availability." : "Booking is unavailable."}</p>
    ${cardView({ ...p, city: L.listed ? L.city : (S.listCity ?? L.city) })}
    ${L.listed ? `<div class="row" style="margin-top:10px"><button class="btn sm" type="button" id="unlist">Stop listing me</button><span class="muted">Listed since ${dt(L.listed_at)}. Patients already sharing with you aren't affected.</span></div>`
    : `<label class="f" for="lcity">City where you practise (optional)</label><input id="lcity" maxlength="60" value="${esc(S.listCity ?? L.city ?? "")}" placeholder="For example, Pune" style="max-width:260px">
      <label class="decl" style="margin-top:10px"><input type="checkbox" id="lconfirm"><span>List me. I agree that signed-in Doctine users can see the details above in Doctine's list of verified doctors and can choose to share their records with me. Patients can't book or consult with me through Doctine. I can stop being listed at any time, and I'm unlisted automatically if my verification is suspended or lapses.</span></label>
      <p class="err" id="lerr" role="alert"></p>
      <div class="row" style="margin-top:8px"><button class="btn primary sm" type="button" id="dolist">List me</button></div>`}
  </div></section>`;
}
function wireListing() {
  const c = $("#lcity"); if (c) c.oninput = () => { S.listCity = c.value; };
  const b = $("#dolist"); if (b) b.onclick = async () => {
    const e = $("#lerr"); e.textContent = "";
    if (!$("#lconfirm").checked) { e.textContent = "Tick the box to confirm you want to be listed."; return; }
    b.disabled = true;
    try { S.listing = await api("POST", { action: "set_listing", listed: true, confirm: true, city: $("#lcity").value.trim() }); S.listCity = undefined; render(); toast("You're now listed."); }
    catch (err) { b.disabled = false; e.textContent = err.message || "That wasn't accepted."; }
  };
  const u = $("#unlist"); if (u) u.onclick = async () => {
    u.disabled = true;
    try { S.listing = await api("POST", { action: "set_listing", listed: false }); render(); toast("You're no longer listed."); }
    catch (err) { u.disabled = false; toast(err.message || "That wasn't accepted.", true); }
  };
}

/* ───────────── records patients shared with this doctor (switch `record_sharing`) ───────────── */
const SRC = { user: "patient", patient: "patient", clinician: "clinician", document: "from a document", import: "imported", ai_extracted: "AI-read from a report" };
const src = (x) => `<span class="tag" title="Where this came from">${esc(SRC[x] || x || "patient")}</span>`;
const PURPOSE = { consultation: "a consultation", second_opinion: "a second opinion", follow_up: "a follow-up", other: "something else" };
function sharedSection() {
  const sc = S.sharing.scopes || {};
  const pts = S.patients;
  return `<section class="card dsec" id="shared"><div class="card-h"><div><h3>Records shared with you</h3><p>Patients choose what to share, for how long, and can stop at any time. Each time you open something it's recorded, and the patient can see it.</p></div></div><div class="card-b">
    <div class="row">${S.code ? `<span>Your sharing code: <b class="mono" id="code" style="letter-spacing:.08em">${esc(S.code.slice(0, 5) + "-" + S.code.slice(5))}</b></span><span class="muted">Give it to a patient; they enter it in Doctine under “Share with a doctor”.</span>` : `<button class="btn sm" type="button" id="getcode">Show my sharing code</button>`}</div>
    <div class="row" style="margin-top:10px"><button class="btn sm" type="button" id="loadpts">${pts ? "Refresh" : "Show patients sharing with me"}</button></div>
    ${pts ? (pts.length ? `<div class="tbl-wrap" style="margin-top:8px"><table><thead><tr><th>Patient</th><th>Shared for</th><th>Until</th><th>Open</th></tr></thead><tbody>${pts.map((x) => `<tr id="share-${esc(x.id)}"><td><b>${esc(x.patient.name)}</b><div class="muted">Share ${esc(x.id.slice(0,8).toUpperCase())}</div><div class="muted">${x.patient.age != null ? esc(x.patient.age) + " years" : ""}${x.patient.sex_at_birth ? " · " + esc(x.patient.sex_at_birth) : ""}</div>${x.note ? `<div class="muted">“${esc(x.note)}”</div>` : ""}</td><td>${esc(PURPOSE[x.purpose] || x.purpose)}</td><td>${dt(x.expires_at)}</td><td><div class="row" style="gap:4px">${S.sharing.brief ? `<button class="btn sm primary" type="button" data-brief="${esc(x.id)}">Open brief</button>` : ""}${x.scopes.map((k) => `<button class="btn sm ${S.open && S.open.share_id === x.id && S.open.scope === k ? "primary" : ""}" type="button" data-pr="${esc(x.id)}|${esc(k)}">${esc((sc[k] || { label: k }).label)}</button>`).join("")}</div></td></tr>`).join("")}</tbody></table></div>` : `<p class="hint" style="margin-top:8px">Nobody is sharing their record with you right now.</p>`) : ""}
    ${S.open && S.open.data ? sharedView(S.open) : ""}</div></section>`;
}
function sharedView(o) {
  const d = o.data.data, sc = (S.sharing.scopes || {})[o.scope] || { label: o.scope }, items = (d && d.items) || [];
  const head = `<div class="callout" style="margin-top:12px"><span><b>${esc(sc.label)}</b> · ${esc(o.data.patient.name)} · shared until ${dt(o.data.shared_until)}. Read just now from the patient's live record; this opening is in their access log. Items marked “AI-read from a report” or “patient” are not clinician-verified: check them with the patient or the report.</span></div>`;
  let body = "";
  if (o.scope === "profile") body = d ? `<dl class="dl ro"><dt>Name</dt><dd>${esc(d.full_name || "—")}</dd><dt>Age</dt><dd>${d.age != null ? esc(d.age) + " (born " + esc(d.date_of_birth) + ")" : "—"}</dd><dt>Sex at birth</dt><dd>${esc(d.sex_at_birth || "—")}</dd><dt>Gender</dt><dd>${esc(d.gender || "—")}</dd><dt>Blood group</dt><dd>${esc(d.blood_group || "—")}</dd><dt>Height / weight</dt><dd>${d.height_cm ? esc(d.height_cm) + " cm" : "—"} / ${d.weight_kg ? esc(d.weight_kg) + " kg" : "—"}${d.measured_on ? ` <span class="muted">(${esc(d.measured_on)})</span>` : ""}</dd></dl>${src("patient")}` : `<p class="hint">The patient hasn't filled in their basic details.</p>`;
  else if (o.scope === "allergies") body = (items.length ? `<ul class="timeline">${items.map((a) => `<li><b>${esc(a.title)}</b> <span class="muted">${esc([a.category, a.certainty, a.severity, a.reaction].filter(Boolean).join(" · "))}</span> ${src(a.source)}</li>`).join("")}</ul>` : `<p class="hint">No allergies recorded${d.answer ? ` (patient's answer: ${esc(d.answer)})` : ""}.</p>`) + (d.free_text ? `<p>Also written by the patient: “${esc(d.free_text)}”</p>` : "");
  else if (o.scope === "medicines") body = items.length ? `<div class="tbl-wrap"><table><thead><tr><th>Medicine</th><th>Dose</th><th>Status</th><th>Dates</th><th>Why / notes</th><th>Source</th></tr></thead><tbody>${items.map((m) => `<tr><td><b>${esc(m.name)}</b>${m.generic_name ? `<div class="muted">${esc(m.generic_name)}</div>` : ""}<div class="muted">${esc([m.strength, m.form, m.route].filter(Boolean).join(" · "))}</div></td><td>${esc(m.dose)}${m.instructions ? `<div class="muted">${esc(m.instructions)}</div>` : ""}</td><td>${esc(m.status)}${m.category === "occasional" ? " (occasional)" : ""}</td><td>${esc(m.start_date || "?")} → ${esc(m.end_date || (m.status === "stopped" ? "?" : "now"))}</td><td>${esc([m.reason, m.prescriber && "by " + m.prescriber, m.stop_reason && "stopped: " + m.stop_reason].filter(Boolean).join(" · ") || "—")}</td><td>${src(m.source)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="hint">No medicines recorded.</p>`;
  else if (o.scope === "history") body = items.length ? `<ul class="timeline">${items.map((h) => `<li><span class="muted">${esc(h.kind.replace(/_/g, " "))}</span> <b>${esc(h.title)}</b> <span class="muted">${esc([h.category, h.status, h.certainty, h.severity, h.onset && "since " + h.onset].filter(Boolean).join(" · "))}</span> ${src(h.source)}</li>`).join("")}</ul>` : `<p class="hint">No history recorded.</p>`;
  else if (o.scope === "labs") body = items.length ? `<div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Test</th><th>Value</th><th>Reference</th><th>Report</th><th>Source</th></tr></thead><tbody>${items.map((l) => `<tr><td>${esc(l.date || "—")}</td><td>${esc(l.test)}</td><td><b>${esc(l.value ?? "—")}</b> ${esc(l.unit || "")}${l.flag ? ` <span class="st warn">${esc(l.flag)}</span>` : ""}</td><td>${esc(l.reference_range || "—")}</td><td>${esc(l.report || "—")}</td><td>${src(l.source)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="hint">No test results recorded.</p>`;
  else if (o.scope === "documents") body = items.length ? `<ul class="timeline">${items.map((x) => `<li><b>${esc(x.title)}</b> <span class="muted">${esc([x.category, x.date, x.provider, x.pages && x.pages + " page(s)"].filter(Boolean).join(" · "))}</span></li>`).join("")}</ul><p class="hint">Titles only: files aren't shared yet. Ask the patient to show you a report if you need it.</p>` : `<p class="hint">No documents.</p>`;
  return head + `<div style="margin-top:8px">${body}</div>`;
}
function wireShared() {
  const gc = $("#getcode"); if (gc) gc.onclick = async () => { try { S.code = (await api("POST", { action: "share_code" })).code; render(); } catch (e) { toast(e.message || "Not available.", true); } };
  const lp = $("#loadpts"); if (lp) lp.onclick = async () => { try { S.patients = (await api("POST", { action: "patients" })).patients; S.open = null; render(); } catch (e) { toast(e.message || "Not available.", true); } };
  $$("[data-brief]").forEach((b) => b.onclick = () => openBrief(b.dataset.brief));
  $$("[data-pr]").forEach((b) => b.onclick = async () => {
    const [share_id, scope] = b.dataset.pr.split("|");
    try { const data = await api("POST", { action: "patient_record", share_id, scope }); S.open = { share_id, scope, data }; render(); const el = $("#shared"); if (el) el.scrollIntoView({ block: "start" }); }
    catch (e) { if (e.status === 404) { toast("This share has ended.", true); S.patients = null; S.open = null; render(); } else toast(e.message || "Couldn't open it.", true); }
  });
}
/* ───────────── the Doctor Intelligence Brief (switch `doctor_brief`) ─────────────
 * A read-only workspace. Everything comes from /api/doctor, which re-checks the share, the doctor's verification and
 * the scope in the database on every request. Nothing is kept after leaving it, and nothing is cached across shares. */
const PROV = { patient: ["patient", "Entered by the patient"], clinician: ["clinician", "Entered by a clinician"], document_checked: ["document · checked", "Read from a document, checked by the patient"],
  document_unchecked: ["software read · unchecked", "Read by software, not checked by the patient"], imported: ["imported", "Imported"], patient_stated: ["patient's words", "The patient's own words"], unknown: ["source unknown", "Source not recorded"] };
const AIFB = [["", "—"], ["correct", "Correct"], ["incorrect_fact", "Incorrect fact"], ["missing_info", "Missing relevant information"], ["misleading", "Misleading"], ["wrong_source", "Wrong source"], ["poor_priority", "Poorly prioritised"]];
const KINDTAG = { conflict: ["Conflict", "bad"], difference: ["Differs", "warn"], unread: ["Not read", "warn"], unconfirmed: ["Unchecked", "warn"], partial: ["Partly read", "warn"], duplicate: ["Possible duplicate", "info"], missing: ["Missing", "none"] };
const prov = (k) => { const [t, title] = PROV[k] || PROV.unknown; return `<span class="ptag ${esc(k)}" title="${esc(title)}">${esc(t)}</span>`; };
const srcBtn = (src) => src && src.kind && src.kind !== "profile" && src.id ? `<button class="btn sm ghost srcb" type="button" data-src="${esc(src.kind)}|${esc(src.id)}" aria-label="Open the source">Source</button>` : (src && src.kind === "profile" ? `<span class="muted small">patient profile</span>` : "");
/* The doctor's own work on each fact (20261215000000_doctor_pilot): reviewed, confirmed, a correction, a question. Shown
 * beside the fact, labelled as the doctor's; the patient's record and its provenance are never changed. */
const ANNOTATABLE = new Set(["lab", "record", "medicine", "prescription", "document"]);
const REVIEW = { reviewed: "You reviewed this", confirmed: "You confirmed this", correction: "Your correction" };
function factWork(f) {
  const b = S.brief, a = b && b.ann, src = f.source || {};
  if (!a || !ANNOTATABLE.has(src.kind) || !src.id) return "";
  const key = src.kind + "|" + src.id;
  const revs = (a.reviews || []).filter((r) => r.kind === src.kind && r.fact_id === src.id);
  const qs = (a.clarifications || []).filter((c) => c.kind === src.kind && c.fact_id === src.id && c.status !== "withdrawn");
  const shown = revs.filter((r) => r.action !== "correction").slice(-1).concat(revs.filter((r) => r.action === "correction"));
  const form = b.form && b.form.key === key ? b.form : null;
  return `<div class="fwork">${shown.map((r) => `<div class="fnote ${r.action}"><span class="ptag clinician">${esc(REVIEW[r.action])}</span> <span class="muted">${dt(r.at)}</span>${r.correction ? `<div>“${esc(r.correction)}” <span class="muted">(clinician-entered; the record above is unchanged)</span></div>` : ""}${r.comment ? `<div class="muted">${esc(r.comment)}</div>` : ""}</div>`).join("")}
    ${qs.map((q) => `<div class="fnote"><span class="ptag">Your question · ${q.status === "answered" ? "answered" : "waiting"}</span> ${esc(q.question)}${q.answer ? `<div><b>Patient:</b> ${esc(q.answer)}</div>` : ""}</div>`).join("")}
    ${form ? `<div class="fform"><label class="f" for="ff-${esc(src.id)}">${form.type === "correction" ? "Your correction (kept beside the original, which is not changed)" : "Your question to the patient"}</label>
      <textarea id="ff-${esc(src.id)}" maxlength="500" rows="2"></textarea><p class="err" id="fferr" role="alert"></p>
      <div class="row" style="gap:6px"><button class="btn sm primary" type="button" data-fsave="${esc(key)}">${form.type === "correction" ? "Save correction" : "Send question"}</button><button class="btn sm ghost" type="button" data-fcancel>Cancel</button></div></div>`
    : `<div class="row factions" style="gap:4px"><button class="btn sm ghost" type="button" data-rev="${esc(key)}|reviewed">Mark reviewed</button><button class="btn sm ghost" type="button" data-rev="${esc(key)}|confirmed" title="Only if you have checked it yourself">Confirm</button><button class="btn sm ghost" type="button" data-fform="${esc(key)}|correction">Correct</button><button class="btn sm ghost" type="button" data-fform="${esc(key)}|ask">Ask patient</button></div>`}</div>`;
}
const factRow = (f) => `<li class="fact"><span class="ftext">${esc(f.text)}${factWork(f)}</span><span class="fmeta">${prov(f.provenance)}${srcBtn(f.source)}</span></li>`;
const factList = (list, empty) => list && list.length ? `<ul class="facts">${list.map(factRow).join("")}</ul>` : `<p class="hint">${esc(empty)}</p>`;
const sect = (id, title, count, inner, open = true) => `<details class="bsec" id="${id}" ${open ? "open" : ""}><summary><h3>${esc(title)}</h3>${count != null ? `<span class="muted">${esc(count)}</span>` : ""}</summary><div class="bsec-b">${inner}</div></details>`;

async function openBrief(shareId) {
  S.brief = { share_id: shareId, loading: true, data: null, overview: null, source: null };
  render(); window.scrollTo(0, 0);
  try {
    const j = await api("POST", { action: "brief", share_id: shareId });
    if (!S.brief || S.brief.share_id !== shareId) return;                     // the doctor left meanwhile
    Object.assign(S.brief, { loading: false, data: j.brief, ann: j.annotations || null, form: null, note: null });
    S.brief.overview = j.brief.context.ai_overview_allowed ? { state: "writing" } : { state: "not_allowed" };
    render();
    if (j.brief.context.ai_overview_allowed) loadOverview(shareId);
  } catch (e) { briefFailed(e); }
}
async function loadOverview(shareId) {
  try {
    const o = await api("POST", { action: "brief_overview", share_id: shareId });
    if (!S.brief || S.brief.share_id !== shareId) return;
    S.brief.overview = { state: o.status, statements: o.statements || [], rejected: o.rejected || 0, model: o.model || "" };
  } catch (e) { if (e.status === 404) return briefFailed(e); if (S.brief) S.brief.overview = { state: "unavailable" }; }
  if (S.brief && S.brief.share_id === shareId) render();
}
function briefFailed(e) {
  if (e.status === 404) { S.brief = null; S.patients = null; S.open = null; render(); toast("This share has ended: the patient stopped sharing, it expired, or your verification isn't active.", true); return; }
  if (S.brief) { S.brief.loading = false; S.brief.error = e.message || "The brief couldn't be opened. Please try again."; render(); }
}
async function openSource(kind, id, page = null) {
  const b = S.brief; if (!b) return;
  b.source = { kind, id, page, loading: true }; render();
  try {
    const j = await api("POST", { action: "brief_source", share_id: b.share_id, kind, id, ...(page != null ? { page } : {}) });
    if (S.brief !== b) return;
    b.source = { kind, id, page, data: j };
    if (j.document && j.report_text && kind !== "page") {                    // which pages of the source document have text
      try { const d = await api("POST", { action: "brief_source", share_id: b.share_id, kind: "document", id: j.document.id }); if (S.brief === b && b.source && b.source.id === id) b.source.pages = (d.item && d.item.pages_with_text) || []; } catch {}
    }
  } catch (e) { if (e.status === 404) return briefFailed(e); if (S.brief === b) b.source = { kind, id, error: e.status === 403 ? "The patient didn't share this." : e.message || "Couldn't open the source." }; }
  if (S.brief === b) { render(); const el = $("#srcpanel"); if (el) el.scrollIntoView({ block: "nearest" }); }
}

function renderBrief() {
  const b = S.brief;
  const top = `<div class="dtop"><div class="mark" aria-hidden="true">D</div><h1>Doctor brief</h1><button class="btn sm" id="bback" type="button">Back to patients</button></div>`;
  if (b.loading || b.error) {
    $("#root").innerHTML = `<div class="bwrap">${top}<section class="card"><div class="card-b">${b.error ? `<p class="err">${esc(b.error)}</p><button class="btn sm" id="bretry">Try again</button>` : `<p role="status">Checking the share and reading the shared record…</p>`}</div></section></div>`;
    wireBrief(); return;
  }
  const d = b.data, c = d.context, m = d.medicines, L = d.labs;
  const ov = b.overview || { state: "not_allowed" };
  const ovBody = ov.state === "writing" ? `<p role="status" class="muted">Writing a short overview from the facts below… The facts are complete without it.</p>`
    : ov.state === "ok" ? `<ul class="facts">${ov.statements.map((x, i) => `<li class="fact"><span class="ftext">${esc(x.text)}${b.ann ? `<div class="row factions" style="gap:6px;margin-top:4px"><label class="muted small" for="aif-${i}">Rate this statement</label><select id="aif-${i}" data-aifb="${i}">${AIFB.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}</select>${(b.aifb || {})[i] ? `<span class="muted small" role="status">Thanks: recorded</span>` : ""}</div>` : ""}</span><span class="fmeta"><span class="ptag ai" title="${esc(x.provenance_label)}">AI · not reviewed</span>${x.sources.map(srcBtn).join("")}</span></li>`).join("")}</ul>
        <p class="hint">Written by Doctine's AI from the facts it cites, and checked against them by software before it was shown${ov.rejected ? `; ${ov.rejected} statement(s) failed the check and were left out` : ""}. Your ratings are kept as evaluation data only; Doctine doesn't train any model on them or on patient records. Not a clinical opinion and not reviewed by a doctor.</p>`
    : ov.state === "rejected" ? `<p class="hint">The AI overview didn't pass Doctine's checks, so it isn't shown. Everything below comes straight from the record.</p>`
    : ov.state === "not_allowed" ? `<p class="hint">The patient didn't allow an AI-written overview. Everything below comes straight from the record, without AI.</p>`
    : `<p class="hint">The AI overview isn't available right now. Everything below comes straight from the record.</p>`;
  const clar = d.clarify.length ? `<ul class="clar">${d.clarify.map((x) => { const [t, tone] = KINDTAG[x.kind] || KINDTAG.missing; return `<li><span class="st ${tone}">${esc(t)}</span><span class="ftext">${esc(x.text)}</span>${srcBtn(x.source)}</li>`; }).join("")}</ul>` : `<p class="hint">Nothing flagged.</p>`;
  const series = L && L.series.length ? L.series.map((x) => `<div class="series"><b>${esc(x.names.join(" / "))}</b>${x.cautions.map((t) => `<div class="hint">${esc(t)}</div>`).join("")}${x.groups.map((g) => `<div class="tbl-wrap"><table><caption>In ${esc(g.unit || "no unit")}, oldest first. Values as printed; differences between dates are changes over time, not a diagnosis.</caption><thead><tr><th>Date</th><th>Value</th><th>Report's range</th><th>Checked?</th><th>Source</th></tr></thead><tbody>${g.points.map((p) => `<tr><td>${esc(p.date)}</td><td><b>${esc(p.value)}</b></td><td>${esc(p.reference_range || "not printed")}</td><td>${p.verification === "ai_extracted_unconfirmed" ? `<span class="st warn">unchecked</span>` : "yes"}</td><td>${srcBtn(p.source)}</td></tr>`).join("")}</tbody></table></div>${g.notes.map((t) => `<div class="hint">${esc(t)}</div>`).join("")}`).join("")}${x.reports_without_this_test.length ? `<div class="hint">Lab reports in this period without this test: ${x.reports_without_this_test.map((r) => esc(r.title + " (" + r.date + ")")).join(", ")}. Missing, not normal.</div>` : ""}</div>`).join("")
    : `<p class="hint">No test was measured more than once in the same unit, so no trend is shown.</p>`;
  const src = b.source ? sourcePanel(b.source) : "";
  $("#root").innerHTML = `<div class="bwrap">${top}
    <section class="card bhead"><div class="card-b">
      <div class="bpt"><div><h2>${esc(c.patient.name || "Patient")}</h2><div class="muted">${[c.patient.age != null ? c.patient.age + " years" : null, c.patient.sex_at_birth].filter(Boolean).map(esc).join(" · ")}</div></div>
        <div class="bmeta"><div><span class="muted">For</span> ${esc(c.purpose || "—")}</div><div><span class="muted">Shared until</span> ${dt(c.shared_until)}</div><div><span class="muted">Brief built</span> ${dt(c.generated_at)}</div><div><span class="muted">Records dated</span> ${d.date_range ? esc(d.date_range.from + " to " + d.date_range.to) : "—"}</div></div></div>
      ${c.reason ? `<p class="reason"><span class="muted">In the patient's words:</span> “${esc(c.reason.text)}”</p>` : ""}
      <p class="hint">The patient authorised you, ${esc(c.doctor ? c.doctor.name : "")}, to see: <b>${esc(c.shared.join(", ") || "nothing")}</b>${c.report_text_shared ? ", with the text read from those reports" : ""}. Not shared: ${esc(c.not_shared.join(", ") || "nothing")}. Built just now from the live record, without storing a copy; this opening is in the patient's access log. This brief organises what is recorded. It isn't a diagnosis or a clinician-written report.</p>
      <div class="bcounts"><span><b>${d.counts.facts}</b> recorded fact${d.counts.facts === 1 ? "" : "s"}</span><span><b>${d.counts.conflicts}</b> conflict${d.counts.conflicts === 1 ? "" : "s"}</span><span><b>${d.counts.unread}</b> not read</span><span><b>${d.counts.unconfirmed}</b> unchecked</span></div>
    </div></section>
    <section class="card dsec"><div class="card-h"><div><h3>Overview</h3></div></div><div class="card-b">${ovBody}</div></section>
    <section class="card dsec bclar"><div class="card-h"><div><h3>Information to clarify</h3><p>Missing, conflicting, unread or unchecked information. Shown, not resolved.</p></div></div><div class="card-b">${clar}</div></section>
    ${b.ann ? workSections(b) : ""}
    ${src}
    ${m ? sect("bmed", "Medicines", `${m.current.length} on the current list`, `<h4>On the patient's current list</h4>${factList(m.current, "None on the current list.")}${m.paused.length ? `<h4>Paused</h4>${factList(m.paused, "")}` : ""}<h4>Stopped</h4>${factList(m.stopped, "None recorded as stopped.")}<h4>From prescriptions read from documents (history)</h4>${factList(m.from_prescriptions, "No prescriptions read from documents.")}<p class="hint">“Current” means the patient's own medicine list says so. A medicine on an old prescription is history unless the patient lists it.</p>`) : ""}
    ${d.allergies ? sect("ball", "Allergies and reactions", d.allergies.status ? null : `${d.allergies.items.length} recorded`, d.allergies.status ? `<p class="allergy-none">${esc(d.allergies.status)}</p>${d.allergies.items.length ? factList(d.allergies.items, "") : ""}` : factList(d.allergies.items, "")) : ""}
    ${L ? sect("blab", "Test results", `${L.results.length} values from ${L.reports} report(s)`, `<h4>Over time</h4>${series}<h4>All values</h4>${factList(L.results, "No values recorded.")}<p class="hint">Values, units and reference ranges are shown as printed. A value is never called normal or abnormal here; a flag is shown only if the report printed one.</p>`) : ""}
    ${d.history ? sect("bhist", "Medical history", `${d.history.length} recorded`, factList(d.history, "No history recorded.")) : ""}
    ${d.family ? sect("bfam", "Family history (reported)", `${d.family.length} recorded`, factList(d.family, "No family history recorded.") + `<p class="hint">Reported by the patient about relatives; not medically confirmed. A relative's condition says nothing certain about the patient.</p>`, false) : ""}
    ${d.documents ? sect("bdoc", "Documents", `${d.documents.length}`, factList(d.documents, "No documents.") + `<p class="hint">Files aren't shared. ${c.report_text_shared ? "The text read from shared reports can be opened from a source." : "The patient didn't share the text of their reports."}</p>`, false) : ""}
    ${d.profile ? sect("bprof", "Basic details", null, d.profile.recorded ? factList(d.profile.items, "") : `<p class="hint">Not recorded.</p>`, false) : ""}
    <p class="hint" style="margin-top:16px">Brief ${esc(d.version)}. Every fact links to its source; opening a source is re-checked and logged for the patient.</p>
  </div>`;
  wireBrief();
}
function sourcePanel(sp) {
  const head = `<section class="card dsec" id="srcpanel" aria-live="polite"><div class="card-h"><div><h3>Source</h3></div><button class="btn sm ghost" type="button" id="srcclose">Close</button></div><div class="card-b">`;
  if (sp.loading) return head + `<p role="status">Checking access and opening the source…</p></div></section>`;
  if (sp.error) return head + `<p class="err">${esc(sp.error)}</p></div></section>`;
  const j = sp.data, it = j.item || {}, doc = j.document;
  const rows = Object.entries(it).filter(([k, v]) => v != null && v !== "" && !["id", "document_id", "source_document_id", "text", "items", "changes", "pages_with_text"].includes(k) && typeof v !== "object")
    .map(([k, v]) => `<dt>${esc(k.replace(/_/g, " "))}</dt><dd>${esc(v)}</dd>`).join("");
  const items = Array.isArray(it.items) && it.items.length ? `<ul class="facts">${it.items.map((x) => `<li class="fact"><span class="ftext">${esc([x.name, x.strength, x.frequency, x.timing, x.duration].filter(Boolean).join(" · "))}${x.raw_text ? ` <span class="muted">(as read: “${esc(x.raw_text)}”)</span>` : ""}</span><span class="fmeta">${x.confirmed ? `<span class="ptag document_checked">checked</span>` : `<span class="ptag document_unchecked">unchecked</span>`}</span></li>`).join("")}</ul>` : "";
  const changes = Array.isArray(it.changes) && it.changes.length ? `<p class="hint">Changed ${it.changes.length} time(s); last ${dt(it.changes[0].at)}.</p>` : "";
  const text = typeof it.text === "string" ? `<p class="hint">Page ${esc(it.page)} as read by ${esc(it.read_by || "software")}${it.truncated ? " (first 8,000 characters)" : ""}. This is text taken from the document, shown as data; check the original with the patient.</p><pre class="ptext">${esc(it.text)}</pre>` : "";
  const docLine = doc ? `<p><b>${esc(doc.title)}</b> <span class="muted">${esc([doc.category, doc.document_date ? "dated " + doc.document_date : "no document date", "uploaded " + dt(doc.created_at, false), doc.source === "scan" ? "read by software, not checked by the patient" : null].filter(Boolean).join(" · "))}</span></p>` : (sp.kind !== "page" ? `<p class="hint">${j.document === null ? "The document this came from isn't part of the share, or there isn't one." : ""}</p>` : "");
  const pages = sp.pages && sp.pages.length && doc ? `<div class="row" style="gap:4px">${sp.pages.map((p) => `<button class="btn sm" type="button" data-page="${esc(doc.id)}|${esc(p)}">Read page ${esc(p)}</button>`).join("")}</div>` : (doc && !j.report_text ? `<p class="hint">The patient didn't share the text of their reports.</p>` : "");
  return head + docLine + (rows ? `<dl class="dl ro">${rows}</dl>` : "") + items + changes + text + pages + `<p class="hint">Opened just now; recorded in the patient's access log.</p></div></section>`;
}
function workSections(b) {
  const a = b.ann, general = (a.clarifications || []).filter((c) => !c.kind && c.status !== "withdrawn"), notes = a.notes || [], n = notes[0], nf = b.note || {};
  return `<section class="card dsec" id="bqs"><div class="card-h"><div><h3>Your questions to the patient</h3><p>The patient sees each question in Doctine and can answer it. Questions about one fact appear beside that fact.</p></div></div><div class="card-b">
    ${general.length ? `<ul class="facts">${general.map((q) => `<li class="fact"><span class="ftext">${esc(q.question)}${q.answer ? `<div><b>Patient:</b> ${esc(q.answer)}</div>` : ""}</span><span class="fmeta"><span class="ptag">${q.status === "answered" ? "answered" : "waiting"}</span>${q.status === "open" ? `<button class="btn sm ghost" type="button" data-qwd="${esc(q.id)}">Withdraw</button>` : ""}</span></li>`).join("")}</ul>` : `<p class="hint">No general questions yet.</p>`}
    <label class="f" for="qnew">Ask the patient something</label><textarea id="qnew" maxlength="500" rows="2" placeholder="For example: Are there any medicines you take that aren't listed?"></textarea><p class="err" id="qerr" role="alert"></p>
    <div class="row"><button class="btn sm" type="button" id="qsend">Send question</button></div></div></section>
  <section class="card dsec" id="bnote"><div class="card-h"><div><h3>Your review note</h3><p>Written by you, kept as your record and shown to the patient. Every edit is saved as a new version; nothing rewrites it. Not a consultation record or a prescription.</p></div></div><div class="card-b">
    ${n ? `<p class="muted small">Version ${esc(n.version)} · last saved ${dt(n.updated_at)}</p>` : ""}
    <label class="f" for="ntext">Note</label><textarea id="ntext" maxlength="4000" rows="5">${esc(nf.draft ?? (n ? n.body : ""))}</textarea><p class="err" id="nerr" role="alert"></p>
    <div class="row"><button class="btn sm primary" type="button" id="nsave">${n ? "Save as a new version" : "Save note"}</button></div></div></section>`;
}
async function briefWork(body) {
  const b = S.brief; if (!b) return null;
  try { const j = await api("POST", { share_id: b.share_id, ...body }); if (S.brief === b && j.annotations) b.ann = j.annotations; return j; }
  catch (e) { if (e.status === 404) { briefFailed(e); return null; } throw e; }
}
function wireBrief() {
  const b = S.brief;
  $$("[data-rev]").forEach((x) => x.onclick = async () => { const [k, id, review] = x.dataset.rev.split("|"); x.disabled = true;
    try { await briefWork({ action: "fact_review", kind: k, id, review }); render(); toast(review === "confirmed" ? "Recorded as confirmed by you." : "Marked as reviewed."); } catch (e) { x.disabled = false; toast(e.message || "Not saved.", true); } });
  $$("[data-fform]").forEach((x) => x.onclick = () => { const [k, id, type] = x.dataset.fform.split("|"); b.form = { key: k + "|" + id, kind: k, id, type }; render(); const t = $(`#ff-${id}`); if (t) t.focus(); });
  $$("[data-fcancel]").forEach((x) => x.onclick = () => { b.form = null; render(); });
  $$("[data-fsave]").forEach((x) => x.onclick = async () => {
    const f = b.form; const t = $(`#ff-${f.id}`).value.trim(); const err = $("#fferr");
    if (t.length < (f.type === "correction" ? 3 : 5)) { err.textContent = f.type === "correction" ? "Write the correction." : "Write the question."; return; }
    x.disabled = true;
    try { await briefWork(f.type === "correction" ? { action: "fact_review", kind: f.kind, id: f.id, review: "correction", correction: t } : { action: "clarify", kind: f.kind, id: f.id, question: t }); b.form = null; render(); toast(f.type === "correction" ? "Correction saved beside the original." : "Question sent to the patient."); }
    catch (e) { x.disabled = false; err.textContent = e.message || "Not saved."; }
  });
  $$("[data-qwd]").forEach((x) => x.onclick = async () => { x.disabled = true; try { await briefWork({ action: "clarify_withdraw", id: x.dataset.qwd }); render(); } catch (e) { x.disabled = false; toast(e.message || "Not changed.", true); } });
  const qs = $("#qsend"); if (qs) qs.onclick = async () => { const t = $("#qnew").value.trim(); if (t.length < 5) { $("#qerr").textContent = "Write the question."; return; } qs.disabled = true;
    try { await briefWork({ action: "clarify", question: t }); render(); toast("Question sent to the patient."); } catch (e) { qs.disabled = false; $("#qerr").textContent = e.message || "Not sent."; } };
  const nt = $("#ntext"); if (nt) nt.oninput = () => { b.note = { draft: nt.value }; };
  const ns = $("#nsave"); if (ns) ns.onclick = async () => { const t = $("#ntext").value; if (!t.trim()) { $("#nerr").textContent = "Write the note first."; return; } ns.disabled = true;
    const cur = (b.ann.notes || [])[0];
    try { await briefWork({ action: "note_save", body: t, ...(cur ? { id: cur.id } : {}) }); b.note = null; render(); toast("Note saved."); } catch (e) { ns.disabled = false; $("#nerr").textContent = e.message || "Not saved."; } };
  $$("[data-aifb]").forEach((x) => x.onchange = async () => { if (!x.value) return; const i = Number(x.dataset.aifb), st = (b.overview.statements || [])[i] || {};
    try { await api("POST", { action: "ai_feedback", share_id: b.share_id, index: i, category: x.value, fact_ids: st.fact_ids || [], model: b.overview.model || "" }); b.aifb = { ...(b.aifb || {}), [i]: x.value }; render(); }
    catch (e) { toast(e.message || "Not recorded.", true); } });
  wireBriefBase();
}
function wireBriefBase() {
  const bk = $("#bback"); if (bk) bk.onclick = () => { S.brief = null; render(); };
  const rt = $("#bretry"); if (rt) rt.onclick = () => openBrief(S.brief.share_id);
  const sc = $("#srcclose"); if (sc) sc.onclick = () => { S.brief.source = null; render(); };
  $$("[data-src]").forEach((x) => x.onclick = () => { const [k, id] = x.dataset.src.split("|"); openSource(k, id); });
  $$("[data-page]").forEach((x) => x.onclick = () => { const [id, p] = x.dataset.page.split("|"); openSource("page", id, Number(p)); });
}

const qrow = (q, i, ed) => `<div class="qrow"><div><label class="f" for="qd${i}">Degree</label><input id="qd${i}" data-q="degree" maxlength="80" placeholder="MBBS" value="${esc(q.degree || "")}" ${ed ? "" : "disabled"}></div>
  <div><label class="f" for="qi${i}">Institution</label><input id="qi${i}" data-q="institution" maxlength="160" value="${esc(q.institution || "")}" ${ed ? "" : "disabled"}></div>
  <div><label class="f" for="qy${i}">Year</label><input id="qy${i}" data-q="year" type="number" inputmode="numeric" min="1940" max="${new Date().getFullYear()}" value="${esc(q.year || "")}" ${ed ? "" : "disabled"}></div>
  ${ed ? `<button class="btn sm ghost" type="button" data-qx aria-label="Remove this qualification">Remove</button>` : ""}</div>`;
function wireQ() { $$("[data-qx]").forEach((b) => b.onclick = () => b.closest(".qrow").remove()); }

function collect() {
  const v = (id) => $("#" + id).value;
  const checked = (n) => $$(`input[name=${n}]:checked`).map((x) => x.value);
  return {
    full_name: v("full_name"), registration_number: v("registration_number"), registration_council: v("registration_council"), registration_year: v("registration_year"),
    qualifications: $$(".qrow").map((r) => ({ degree: $("[data-q=degree]", r).value, institution: $("[data-q=institution]", r).value, year: $("[data-q=year]", r).value }))
      .filter((q) => q.degree.trim() || q.institution.trim() || String(q.year).trim()),
    specialties: checked("specialties"), languages: checked("languages"), consultation_modes: checked("consultation_modes"),
    experience_years: v("experience_years"), bio: v("bio"), declaration: $("#declaration").checked,
  };
}
function showErrors(fields) {
  $$("[data-err]").forEach((p) => { p.textContent = ""; });
  for (const [k, msg] of Object.entries(fields || {})) {
    const key = k.startsWith("qualifications") ? "qualifications" : k;
    const p = $$("[data-err]").find((x) => x.dataset.err.split(" ").includes(key)); if (p) p.textContent = (p.textContent ? p.textContent + " " : "") + msg;
  }
}
async function save({ quiet = false } = {}) {
  if (S.busy) return false; S.busy = true;
  try { const j = await api("POST", { action: "save", profile: collect() }); S.app = j.application; render(); if (!quiet) toast("Saved."); return true; }
  catch (e) { if (e.fields) { showErrors(e.fields); toast("Please check the highlighted details.", true); } else toast(e.message || "Not saved. Please try again.", true); return false; }
  finally { S.busy = false; }
}
async function submit() {
  if (!(await save({ quiet: true }))) return;
  if ((S.app.missing || []).length) return toast("Some details or files are still needed (listed above).", true);
  if (S.busy) return; S.busy = true;
  try { const j = await api("POST", { action: "submit" }); S.app = j.application; render(); toast("Submitted. A Doctine reviewer will check your registration."); }
  catch (e) { toast(e.code === "incomplete" ? "Some details or files are still needed." : e.message || "Not submitted. Please try again.", true); }
  finally { S.busy = false; }
}
async function upload(kind, file) {
  if (file.size > S.opt.max_file_bytes) return toast("Files can be at most 4 MB.", true);
  if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) return toast("Upload a PDF, JPEG or PNG.", true);
  await save({ quiet: true });                                  // keep what was typed: the page re-renders after the upload
  const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  toast("Uploading…");
  try { const j = await api("POST", { action: "upload", kind, file_name: file.name, data }); S.app = j.application; render(); toast("Uploaded."); }
  catch (e) { toast(e.message || "The file wasn't uploaded. Please try again.", true); }
}
async function removeDoc(id) {
  await save({ quiet: true });
  try { const j = await api("POST", { action: "remove_document", id }); S.app = j.application; render(); toast("Removed from your application."); }
  catch (e) { toast(e.message || "Not removed.", true); }
}

boot();
})();
