/* Doctine · internal admin console (app.doctine.com/admin).
 *
 * This page holds no privileges of its own. It signs in with the normal Doctine sign-in (Supabase Auth, publishable key)
 * and sends the person's own token to /api/admin, where the server and the database decide every request. Menus are
 * hidden for permissions a role does not have, but that is only tidiness: the same requests are refused server-side.
 * No health information is ever requested or shown: no record titles, values, prescriptions, messages or files.
 *
 * Value states are kept distinct everywhere: an actual zero, "Not measured", "Not configured", "Insufficient data",
 * "Loading" and "Unavailable" never look alike.
 */
"use strict";
(() => {
/* ───────────────────────── basics ───────────────────────── */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = new Intl.NumberFormat("en-IN");
const n = (v) => (v == null || v === "" || Number.isNaN(+v) ? "—" : nf.format(+v));
const pct = (a, b, d = 1) => (b ? (Math.round((a * 10 ** (d + 2)) / b) / 10 ** d) + "%" : "—");
const bytes = (b) => { if (b == null) return "—"; b = +b || 0; const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0; while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; } return (i ? b.toFixed(b < 10 ? 2 : b < 100 ? 1 : 0) : b) + " " + u[i]; };
const TZ = "Asia/Kolkata", IST = 330 * 60000, DAY = 864e5;
const fmtDT = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const fmtD = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const okDate = (v) => v != null && v !== "" && !Number.isNaN(new Date(v).getTime());
const dt = (v, time = true) => (okDate(v) ? (time ? fmtDT : fmtD).format(new Date(v)) : "—");
const ago = (v) => {
  if (!okDate(v)) return "—"; const s = (Date.now() - Date.parse(v)) / 1000, a = Math.abs(s), f = s < 0 ? (x) => "in " + x : (x) => x + " ago";
  if (a < 60) return s < 0 ? "in under a minute" : "just now"; if (a < 3600) return f(Math.round(a / 60) + " min"); if (a < 86400) return f(Math.round(a / 3600) + " h"); if (a < 86400 * 30) return f(Math.round(a / 86400) + " d"); return dt(v, false);
};
const dayLabel = (d) => (okDate(String(d).slice(0, 10) + "T00:00:00Z") ? new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(String(d).slice(0, 10) + "T00:00:00Z")) : "—");
const hourLabel = (h) => (okDate(h) ? new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "numeric", month: "short", hour: "numeric" }).format(new Date(h)) : "—");
const ls = { get: (k, d) => { try { const v = localStorage.getItem("doctine-admin:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem("doctine-admin:" + k, JSON.stringify(v)); } catch {} } };

const ICON = {
  dashboard: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z", analytics: "M3 3v18h18M7 15l4-4 3 3 6-6", reports: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75", documents: "M4 4h6l2 2h8v14H4zM4 10h16",
  health: "M22 12h-4l-3 9L9 3l-3 9H2", errors: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z", incidents: "M12 2 2 7l10 5 10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  ai: "M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM9 9h6v6H9z",
  alerts: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0", flags: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7", maintenance: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z",
  announcements: "M3 11l18-8v18L3 13zM7 12v6a2 2 0 0 0 4 0v-4", team: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", audit: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  security: "M3 11h18v10H3zM7 11V7a5 5 0 0 1 10 0v4", definitions: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5", settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3", bell: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0", refresh: "M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6",
  menu: "M3 6h18M3 12h18M3 18h18", collapse: "M11 17l-5-5 5-5M18 17l-5-5 5-5", out: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9", info: "M12 16v-4M12 8h.01M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z",
  support: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 9h8M8 13h5", feedback: "M12 2l3 7h7l-5.5 4 2 7L12 16l-6.5 4 2-7L2 9h7z",
  work: "M9 11l3 3 8-8M4 6h4M4 12h4M4 18h16", content: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z", lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  data: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  doctors: "M6 3v5a5 5 0 0 0 10 0V3M11 13v3a5 5 0 0 0 10 0v-2M21 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", x: "M18 6 6 18M6 6l12 12", columns: "M12 3v18M3 3h18v18H3z", download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
};
const ic = (k, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k] || ICON.info}"/></svg>`;

const A = { sb: null, session: null, me: null, cfg: null, route: "dashboard", period: ls.get("period", { key: "30d" }), seq: 0, activity: null };
// "a|b" means either permission. Cosmetic only: the database checks every request.
const can = (p) => !!(A.me && A.me.perms && String(p).split("|").some((x) => A.me.perms.includes(x)));
const isFounder = () => !!(A.me && A.me.role === "founder");
const titleBadge = (role, title) => `<span class="title-badge ${role === "founder" ? "fo" : "co"}">${esc(title || (role === "founder" ? "Founder" : "Co-Founder"))}</span>`;

/* ───────────────────────── periods (calendar days in IST) ───────────────────────── */
function istMidnight(ms) { const d = new Date(ms + IST); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST; }
function periodRange(p = A.period) {
  const now = Date.now(), today = istMidnight(now);
  let from, to = now, label;
  if (p.key === "today") { from = today; label = "Today"; }
  else if (p.key === "7d") { from = today - 6 * DAY; label = "Last 7 days"; }
  else if (p.key === "90d") { from = today - 89 * DAY; label = "Last 90 days"; }
  else if (p.key === "all") { from = today - 399 * DAY; label = "All time (up to 400 days)"; }
  else if (p.key === "month" || p.key === "lastmonth") {
    const d = new Date(now + IST); let y = d.getUTCFullYear(), m = d.getUTCMonth();
    if (p.key === "lastmonth") { m -= 1; if (m < 0) { m = 11; y -= 1; } }
    from = Date.UTC(y, m, 1) - IST; to = Math.min(Date.UTC(y, m + 1, 1) - IST, now);
    label = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m, 1)));
  } else if (p.key === "custom" && p.from && p.to) {
    from = Date.parse(p.from + "T00:00:00+05:30"); to = Math.min(Date.parse(p.to + "T00:00:00+05:30") + DAY, now); label = `${dayLabel(p.from)} – ${dayLabel(p.to)}`;
  } else { from = today - 29 * DAY; label = "Last 30 days"; }
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), label };
}
const prevRange = (r) => { const len = Date.parse(r.to) - Date.parse(r.from); return { from: new Date(Date.parse(r.from) - len).toISOString(), to: r.from }; };

/* ───────────────────────── server ───────────────────────── */
// Concurrent panels share only an in-flight session lookup. Never cache a resolved token.
const sessions = new WeakMap();
async function token() {
  const client = A.sb;
  if (!sessions.has(client)) sessions.set(client, client.auth.getSession().finally(() => sessions.delete(client)));
  const { data } = await sessions.get(client);
  if (A.sb !== client) throw new Error("signed_out");
  A.session = data.session;
  return data.session && data.session.access_token;
}
// Only repeat known reads. Even some list pages run maintenance, log access or evaluate alerts.
const repeatable = new Set([
  "analytics_panel", "overview", "activity", "series", "adoption", "adoption_trend", "engagement", "funnel",
  "profile_analytics", "product_overview", "data_overview", "data_quality", "sharing_summary",
  "users", "documents", "errors", "incidents", "uptime", "flags", "support_list", "feedback",
  "work", "content", "announcements", "settings_status", "team", "perm_catalog", "exports",
  "audit", "security", "ai_activity", "ai_infrastructure", "ai_traces", "knowledge",
  "release_status", "scan_jobs", "retention", "guardian_summary",
]);
let pendingBackups = 0;
// A stalled response (including its body) should not block every panel until the view deadline.
// Keep the original alive, accept the first valid result and cancel the other request.
function resilientRead(send, signal) {
  const seq = A.seq, controller = new AbortController();
  const cancel = () => controller.abort();
  let backup = false, failures = 0, finished = false, timer, deadline;
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException("Read cancelled", "AbortError"));
    if (signal?.aborted) return abort();
    controller.signal.addEventListener("abort", abort, { once: true });
    signal?.addEventListener("abort", cancel, { once: true });
    const attempt = async () => {
      try {
        resolve(await send(controller.signal));
      } catch (error) {
        // Permission failures, invalid input and rate limits are authoritative.
        if (finished || controller.signal.aborted) return;
        if (error.status && (![502, 503, 504].includes(error.status) || ["not_installed", "not_configured"].includes(error.code))) return reject(error);
        failures++;
        if (!backup) startBackup();
        if (!backup || failures === 2) reject(error);
      }
    };
    const startBackup = () => {
      if (backup || finished || controller.signal.aborted || stale(seq) || pendingBackups >= 3) return;
      backup = true;
      pendingBackups++;
      attempt();
    };
    timer = setTimeout(startBackup, 1400);
    deadline = setTimeout(cancel, 25000);
    attempt();
  }).finally(() => {
    finished = true;
    clearTimeout(timer);
    clearTimeout(deadline);
    signal?.removeEventListener("abort", cancel);
    if (backup) pendingBackups--;
    controller.abort();
  });
}
async function api(action, args = {}, { raw = false, signal } = {}) {
  const t = await token();
  if (!t) { renderGate(); throw new Error("signed_out"); }
  const body = JSON.stringify({ ...args, action });
  const send = async (requestSignal) => {
    const r = await fetch("/api/admin", { method: "POST", signal: requestSignal, priority: action === "doctors" ? "high" : "auto", headers: { "content-type": "application/json", authorization: "Bearer " + t }, body });
    if (raw && r.ok) return r;
    if (r.ok) return (await r.json()).data;
    const j = await r.json().catch(() => ({}));
    const e = new Error(j.error || "error"); e.status = r.status; e.code = j.error; e.request_id = j.request_id;
    throw e;
  };
  const safe = repeatable.has(action) || (action === "ai_provider_check" && args.run == null) || (action === "ai_pilot" && args.op === "list");
  try { return await (!raw && safe ? resilientRead(send, signal) : send(signal)); }
  catch (e) {
    if (e.status === 401) renderGate("Your session ended. Please sign in again.");
    throw e;
  }
}
const ERR = { forbidden: "Your permissions do not allow this.", not_installed: "The admin database update has not been applied to this Supabase project yet.", not_configured: "The server is missing its Supabase settings.",
  mfa_required: "Two-step sign-in is required.", invalid: "Some details were not accepted.", invalid_period: "That date range is not valid (up to 400 days).", not_found: "Not found.", rate_limited: "Too many requests. Please wait a moment.",
  database_error: "The database did not answer. Please try again.", server_error: "The server hit an error. It has been recorded.", invalid_report: "Unknown report.", not_invited: "This invitation is no longer valid." };
const errText = (e) => esc(ERR[e.code] || "Something went wrong (" + (e.code || e.message) + ").") + (e.request_id ? ` <span class="mono">ref ${esc(e.request_id.slice(0, 8))}</span>` : "");
function toast(msg, bad = false) { const t = document.createElement("div"); t.className = "toast" + (bad ? " bad" : ""); t.setAttribute("role", "status"); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 3800); }
async function download(action, args, fallback) {
  const r = await api(action, args, { raw: true });
  const blob = await r.blob(); const m = (r.headers.get("content-disposition") || "").match(/filename="([^"]+)"/);
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = m ? m[1] : fallback; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

/* ───────────────────────── value states ───────────────────────── */
const STATE = {
  zero: ["0", ""], not_measured: ["Not measured", "The app has not sent this measurement yet."], not_configured: ["Not configured", "The service behind this is not set up."],
  insufficient: ["Insufficient data", "Not enough history to compare or chart."], unavailable: ["Unavailable", "This could not be loaded."],
};
const stateBox = (kind, extra = "", title) => `<div class="state${kind === "unavailable" ? " err" : ""}" data-state="${kind}"><b>${esc(title || STATE[kind][0])}</b><span>${extra || esc(STATE[kind][1])}</span></div>`;
const none = (text, title = "None") => stateBox("zero", text, title);
const skel = (h = 220) => `<div class="skel" style="height:${h}px"></div>`;

/* ───────────────────────── boot & sign-in ───────────────────────── */
async function boot() {
  try { A.cfg = await (await fetch("/api/config", { cache: "no-store" })).json(); } catch { A.cfg = null; }
  if (!A.cfg || !A.cfg.supabaseUrl || !window.supabase) {
    $("#root").innerHTML = `<main class="gate"><div class="card"><div class="mark">D</div><h1>Admin console unavailable</h1><p>This site is not connected to its account service, so there is nothing to administer here.</p></div></main>`;
    return;
  }
  A.sb = window.supabase.createClient(A.cfg.supabaseUrl, A.cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  A.sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") renderGate(); });
  await enter();
}
async function enter() {
  if (!(await token())) return renderGate();
  try {
    const t = await token();
    const r = await fetch("/api/admin", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + t }, body: '{"action":"me"}' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error); e.code = j.error; e.status = r.status; e.request_id = j.request_id; e.suspended = !!j.suspended; throw e; }
    A.me = j;
  } catch (e) {
    if (e.status === 401) return renderGate("Please sign in again.");
    if (e.code === "forbidden") return renderNoAccess(e.suspended);
    return renderGate(null, errText(e));
  }
  if (!A.me.role && A.me.invite) return renderInvite(A.me.invite);
  if (A.me.mfa_required) return renderMfa();
  renderShell();
  api("session", { event: "sign_in" }).catch(() => {}); // recorded once per session in the audit log
}
function renderGate(msg, htmlErr) {
  stopConsole();
  A.me = null;
  document.title = "Doctine · Admin";
  $("#root").innerHTML = `<main class="gate"><form class="card" id="signin" novalidate>
    <div class="mark" aria-hidden="true">D</div>
    <h1>Doctine admin</h1>
    <p>For Doctine's leadership only. Sign in with your Doctine account. Access is by invitation from the Founder; there is no sign-up here.</p>
    ${msg ? `<div class="callout" style="margin-bottom:10px">${esc(msg)}</div>` : ""}
    <label class="f" for="em">Email</label><input id="em" type="email" autocomplete="username" required>
    <label class="f" for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required>
    <p class="err" id="gerr" role="alert">${htmlErr || ""}</p>
    <button class="btn primary" style="width:100%;margin-top:14px;min-height:38px" type="submit">Sign in</button>
    <p class="hint" style="margin-top:12px">Signed in to Doctine with Google? Open <a href="/">app.doctine.com</a> first, then come back here.</p>
  </form></main>`;
  $("#signin").addEventListener("submit", async (ev) => {
    ev.preventDefault(); const b = $("#signin button[type=submit]"); b.disabled = true; $("#gerr").textContent = "";
    const { error } = await A.sb.auth.signInWithPassword({ email: $("#em").value.trim(), password: $("#pw").value });
    b.disabled = false;
    if (error) { $("#gerr").textContent = /confirm/i.test(error.message) ? "Please confirm your email address first." : "That email and password did not match."; return; }
    enter();
  });
}
function renderNoAccess(suspended) {
  const email = A.session && A.session.user && A.session.user.email;
  $("#root").innerHTML = `<main class="gate"><div class="card"><div class="mark" aria-hidden="true">D</div><h1>${suspended ? "Access suspended" : "No admin access"}</h1>
    <p>${suspended ? `Your leadership access${email ? ` as <b>${esc(email)}</b>` : ""} has been suspended by the Founder. Your Doctine account itself is unaffected.` : `${email ? `You are signed in as <b>${esc(email)}</b>, which` : "This account"} is not part of Doctine's leadership team.`} The attempt has been recorded.</p>
    <div class="row"><a class="btn" href="/">Go to Doctine</a><button class="btn ghost" id="so">Sign out</button></div></div></main>`;
  $("#so").onclick = async () => { await A.sb.auth.signOut({ scope: "local" }); renderGate(); };
}
/* An invitation addressed to this account's verified email. Accepting is the only thing a non-member can do. */
function renderInvite(inv) {
  const email = A.session && A.session.user && A.session.user.email, k = (inv.permissions || []).length;
  $("#root").innerHTML = `<main class="gate"><form class="card" id="inv" novalidate><div class="mark" aria-hidden="true">D</div><h1>You're invited</h1>
    <p><b>${esc(inv.invited_by || "Doctine's Founder")}</b> has invited ${email ? `<b>${esc(email)}</b>` : "you"} to Doctine's leadership console as ${titleBadge("co_founder")}.</p>
    <p class="muted">You will have ${n(k)} permission${k === 1 ? "" : "s"} chosen by the Founder, who can change them later. The invitation expires ${dt(inv.expires_at)} IST. Two-step sign-in is set up next; it is required for everyone.</p>
    ${inv.needs_password ? `<label class="f" for="np">Choose a password for your Doctine account</label><input id="np" type="password" autocomplete="new-password" minlength="10" required><p class="hint">At least 10 characters, with letters and numbers.</p>` : ""}
    <p class="err" id="ierr" role="alert"></p>
    <button class="btn primary" style="width:100%;margin-top:12px;min-height:38px" type="submit">Accept and continue</button>
    <button class="btn ghost" type="button" id="so" style="width:100%;margin-top:6px">Not now · sign out</button></form></main>`;
  $("#so").onclick = async () => { await A.sb.auth.signOut({ scope: "local" }); renderGate(); };
  $("#inv").onsubmit = async (ev) => {
    ev.preventDefault(); const b = $("#inv button[type=submit]"); $("#ierr").textContent = "";
    if (inv.needs_password) {
      const pw = $("#np").value; if (pw.length < 10 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) { $("#ierr").textContent = "Use at least 10 characters, with letters and numbers."; return; } // as the sign-in service requires
      b.disabled = true; const { error } = await A.sb.auth.updateUser({ password: pw });
      if (error) { b.disabled = false; $("#ierr").textContent = "The password was not accepted: " + error.message; return; }
    }
    b.disabled = true;
    try { await api("accept_invite", { id: inv.id }); toast("Welcome to Doctine's leadership console."); enter(); }
    catch (e) { b.disabled = false; $("#ierr").textContent = e.status === 403 ? ERR.not_invited : "That did not work. Please try again."; }
  };
}
async function renderMfa() {
  const { data } = await A.sb.auth.mfa.listFactors();
  const totp = (data && data.totp || []).find((f) => f.status === "verified");
  const shell = (inner) => { $("#root").innerHTML = `<main class="gate"><form class="card" id="mfa"><div class="mark" aria-hidden="true">D</div>${inner}</form></main>`; };
  if (totp) {
    shell(`<h1>Two-step sign-in</h1><p>Enter the 6-digit code from your authenticator app.</p>
      <label class="f" for="code">Code</label><input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required>
      <p class="err" id="merr" role="alert"></p><button class="btn primary" style="width:100%;margin-top:14px">Continue</button>
      <button class="btn ghost" type="button" id="so" style="width:100%;margin-top:6px">Sign out</button>`);
    $("#so").onclick = async () => { await A.sb.auth.signOut({ scope: "local" }); renderGate(); };
    $("#mfa").onsubmit = async (ev) => {
      ev.preventDefault();
      const { error } = await A.sb.auth.mfa.challengeAndVerify({ factorId: totp.id, code: $("#code").value.trim() });
      if (error) { $("#merr").textContent = "That code did not work. Try the newest code."; return; }
      await A.sb.auth.refreshSession(); enter();
    };
    return;
  }
  const { data: en, error } = await A.sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Doctine admin " + new Date().toISOString().slice(0, 10) });
  if (error) { shell(`<h1>Two-step sign-in needed</h1><p>It could not be set up here (${esc(error.message)}). Ask the Founder to check that TOTP is enabled in Supabase Auth.</p><button class="btn ghost" type="button" id="so" style="width:100%">Sign out</button>`); $("#so").onclick = async () => { await A.sb.auth.signOut({ scope: "local" }); renderGate(); }; return; }
  shell(`<h1>Set up two-step sign-in</h1><p>Required for everyone in the leadership console. Scan this with an authenticator app (Google Authenticator, 1Password, Authy…), then enter the code it shows.</p>
    <img alt="QR code for your authenticator app" src="${esc(en.totp.qr_code)}" width="180" height="180" style="display:block;margin:0 auto 8px;background:#fff">
    <p class="hint">Can't scan? Enter this key: <span class="mono">${esc(en.totp.secret)}</span></p>
    <label class="f" for="code">Code</label><input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required>
    <p class="err" id="merr" role="alert"></p><button class="btn primary" style="width:100%;margin-top:14px">Turn on two-step sign-in</button>`);
  $("#mfa").onsubmit = async (ev) => {
    ev.preventDefault();
    const { error: e2 } = await A.sb.auth.mfa.challengeAndVerify({ factorId: en.id, code: $("#code").value.trim() });
    if (e2) { $("#merr").textContent = "That code did not work. Try the newest code."; return; }
    await A.sb.auth.refreshSession(); toast("Two-step sign-in is on."); enter();
  };
}

/* ───────────────────────── shell, navigation, top bar ───────────────────────── */
const NAV = [
  ["Overview", [["dashboard", "Dashboard", "dashboard.view"], ["analytics", "Analytics", "analytics.view"], ["profile", "Health profile", "analytics.view"], ["reports", "Reports", "reports.export"]]],
  ["Operations", [["users", "Users", "users.view"], ["documents", "Documents", "documents.view"], ["data", "Database", "data.view"], ["health", "Platform health", "health.view"], ["errors", "Errors", "health.view"], ["incidents", "Incidents", "health.view"], ["alerts", "Alerts", "health.view"], ["ai", "AI infrastructure", "health.view"]]],
  ["Product", [["support", "Support", "support.view"], ["feedback", "Feedback", "feedback.view"], ["work", "Bugs and tasks", "bugs.view|feedback.view"], ["content", "Content and releases", "content.view|releases.view"]]],
  ["Doctor network", [["doctors", "Doctor verification", "doctors.view"], ["interest", "Interest list", "doctors.view"]]],
  ["Control", [["flags", "Feature switches", "flags.view"], ["maintenance", "Maintenance", "flags.view|maintenance.manage"], ["announcements", "Announcements", "content.view"]]],
  ["Leadership", [["team", "Leadership", "team.view"], ["audit", "Audit log", "audit.view"], ["security", "Security events", "security.view"]]],
  ["Settings", [["definitions", "Metric definitions", "dashboard.view"], ["settings", "Admin settings", "dashboard.view"]]],
];
const PAGES = Object.fromEntries(NAV.flatMap(([g, items]) => items.map(([k, t, p]) => [k, { title: t, group: g, perm: p }])));
const PERIOD_VIEWS = new Set(["dashboard", "analytics", "profile", "documents", "reports", "audit", "support", "data"]);

let consoleLife;
function stopConsole() {
  consoleLife?.abort();
  A.seq++;
  A.route = A.activity = A.liveAt = null;
  closeDrawer();
  closePop();
  $$("dialog[open]").forEach((d) => { d.close(); d.remove(); });
}
function renderShell() {
  stopConsole();
  consoleLife = new AbortController();
  const { signal } = consoleLife;
  const env = (A.cfg.environment || "unset").toLowerCase();
  $("#root").innerHTML = `<div class="shell${ls.get("mini", false) ? " mini" : ""}" id="shell">
    <aside class="side" id="side" aria-label="Admin sections">
      <div class="brand"><div class="mark" aria-hidden="true">D</div><div><b>Doctine</b><small>Leadership console</small></div></div>
      <nav class="nav">${NAV.map(([g, items]) => { const vis = items.filter(([, , p]) => can(p)); return vis.length ? `<h2>${g}</h2>` + vis.map(([k, t]) => `<a href="#/${k}" data-k="${k}" title="${t}">${ic(k)}<span>${t}</span>${k === "alerts" ? `<b class="count" id="nav-alerts" hidden></b>` : k === "support" ? `<b class="count" id="nav-support" hidden></b>` : ""}</a>`).join("") : ""; }).join("")}</nav>
      <div class="side-foot"><button class="collapse" id="collapse" title="Collapse the sidebar">${ic("collapse")}<span>Collapse</span></button></div>
    </aside>
    <div class="main">
      <header class="top">
        <div class="top-row">
          <button class="iconbtn menu-btn" id="menu" aria-controls="side" aria-expanded="false" aria-label="Open navigation">${ic("menu")}</button>
          <div class="crumbs"><small id="crumb">Overview</small><h1 id="title">Dashboard</h1></div>
          <div class="search" id="search"><label class="sr" for="q">Search</label>${ic("search")}<input id="q" type="search" placeholder="Search people, errors, pages…" autocomplete="off"><span class="kbd">/</span></div>
          <button class="live" id="live" aria-label="Live updates" type="button" aria-pressed="${liveOn()}" title="Monitoring pages update themselves every 30 seconds while this is on"><i></i><span>Live</span><small id="live-at"></small></button>
          <button class="iconbtn" id="refresh" title="Refresh this page" aria-label="Refresh">${ic("refresh")}</button>
          <div style="position:relative"><button class="iconbtn" id="bell" aria-label="Notifications" aria-expanded="false">${ic("bell")}<b class="dot" id="bell-n" hidden></b></button></div>
          <span class="env ${esc(env)}" title="Which site this console is connected to">${esc(env === "production" ? "Production" : env === "unset" ? "Environment not set" : env)}</span>
          <div style="position:relative"><button class="who" id="who" aria-expanded="false" aria-label="Your account"><span class="avatar">${esc((A.me.email || "?").slice(0, 1))}</span><span class="meta"><b>${esc(A.me.email || "")}</b>${titleBadge(A.me.role, A.me.title)}</span></button></div>
        </div>
        <div class="sub-row" id="filters"></div>
      </header>
      <main class="content" id="view" tabindex="-1"></main>
    </div></div>`;
  $("#menu").onclick = () => { const o = $("#side").classList.toggle("open"); $("#menu").setAttribute("aria-expanded", o); };
  $("#side").addEventListener("click", (e) => { if (e.target.closest("a")) { $("#side").classList.remove("open"); $("#menu").setAttribute("aria-expanded", "false"); } });
  $("#collapse").onclick = () => { const m = $("#shell").classList.toggle("mini"); ls.set("mini", m); };
  $("#refresh").onclick = async () => { const b = $("#refresh"); b.classList.add("spin"); b.disabled = true;
    try { if (await route()) { toast("Refreshed."); refreshBadges(); } }
    finally { b.disabled = false; b.classList.remove("spin"); } };
  $("#who").onclick = (e) => popover(e.currentTarget, `<div style="padding:8px 8px 10px"><b>${esc(A.me.email)}</b><div style="margin-top:6px">${titleBadge(A.me.role, A.me.title)}</div><div class="muted" style="margin-top:4px">${A.me.aal === "aal2" ? "Two-step sign-in used" : "Password only"}</div></div>
    <a href="#/settings">${ic("settings")} Admin settings</a><button class="item" id="pop-out">${ic("out")} Sign out</button>`, (p) => { $("#pop-out", p).onclick = signOut; });
  $("#bell").onclick = (e) => openNotifications(e.currentTarget);
  setupSearch();
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) { if ($("#side.open")) {
      $("#side").classList.remove("open");
      $("#menu").setAttribute("aria-expanded", "false");
      $("#menu").focus();
    }
    closePop(); closeDrawer(); return; } if (e.key === "/"&& !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); const q = $("#q"); if (q && q.offsetParent) q.focus(); } }, { signal });
  window.addEventListener("hashchange", route, { signal });
  route();
  refreshBadges();
  const badges = setInterval(refreshBadges, 120000);
  $("#live").onclick = () => { const on = !liveOn(); ls.set("live", on); $("#live").setAttribute("aria-pressed", String(on)); paintLive(); toast(on ? "Live updates on." : "Live updates off."); if (on) liveTick(); };
  const ticks = setInterval(liveTick, LIVE_MS);
  const clock = setInterval(paintLive, 5000);
  signal.addEventListener("abort", () => [badges, ticks, clock].forEach((id) => clearInterval(id)));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) liveTick(); }, { signal });
}

/* Live updates: monitoring pages re-read their data every 30 seconds while the tab is visible, without a loading
   flash and keeping the scroll position. Skipped while someone is typing, or a dialog, drawer or menu is open, so
   nothing is lost. Other pages (people, team, settings, forms) update when opened or refreshed. */
const LIVE_PAGES = new Set(["dashboard", "analytics", "health", "errors", "incidents", "alerts", "ai", "support", "feedback", "doctors"]);
const LIVE_MS = 30000;
function liveOn() { return ls.get("live", true) !== false; }
function paintLive() {
  const el = $("#live-at"), b = $("#live"); if (!el || !b) return;
  const on = liveOn() && LIVE_PAGES.has(A.route);
  b.classList.toggle("idle", !on);
  el.textContent = !liveOn() ? "off" : !LIVE_PAGES.has(A.route) ? "" : A.liveAt ? `${Math.max(0, Math.round((Date.now() - A.liveAt) / 1000))}s ago` : "";
}
async function liveTick() {
  if (A.loading || !liveOn() || document.hidden || A.liveBusy || !A.route || !LIVE_PAGES.has(A.route)) return;
  if (document.querySelector("dialog[open],.drawer,.pop,#side.open")) return;
  if ($("#pilot-add input")?.value) return;
  const ae = document.activeElement;
  if (ae && /^(input|textarea|select)$/i.test(ae.tagName) && ae.id !== "q") return;
  const v = $("#view"), route0 = A.route, seq = ++A.seq, y = window.scrollY, st = v.scrollTop;
  A.liveBusy = true; A.quiet = true;
  try { await VIEWS[route0](v, seq); if (!stale(seq)) { window.scrollTo(0, y); v.scrollTop = st; A.liveAt = Date.now(); } }
  catch { /* the next tick or a manual refresh tries again */ }
  finally { A.quiet = false; A.liveBusy = false; paintLive(); }
}
async function signOut() { try { await api("session", { event: "sign_out" }); } catch {} await A.sb.auth.signOut({ scope: "local" }); renderGate("You have signed out."); }

let popEl = null;
function closePop() { if (popEl) { popEl.remove(); popEl = null; $$("[aria-expanded=true].iconbtn,[aria-expanded=true].who,[aria-expanded=true].btn").forEach((b) => b.setAttribute("aria-expanded", "false")); } }
function popover(anchor, html, init) {
  const was = popEl && popEl.parentElement === anchor.parentElement; closePop(); if (was) return;
  popEl = document.createElement("div"); popEl.className = "pop"; popEl.innerHTML = html; anchor.parentElement.appendChild(popEl); anchor.setAttribute("aria-expanded", "true");
  if (init) init(popEl);
  const mine = popEl;
  setTimeout(() => document.addEventListener("click", function off(e) { if (popEl !== mine) return document.removeEventListener("click", off); if (!mine.contains(e.target) && !anchor.contains(e.target)) { closePop(); document.removeEventListener("click", off); } }), 0);
}
async function refreshBadges() {
  try {
    if (!can("health.view")) throw 0;
    const shell = $("#shell");
    const a = await api("activity");
    if (!shell?.isConnected) return;
    A.activity = a;
    const k = (a.alerts || []).filter((x) => x.status === "open").length, i = (a.incidents || []).length;
    const bn = $("#bell-n"); if (bn) { bn.hidden = !(k + i); bn.textContent = k + i; }
    const na = $("#nav-alerts"); if (na) { na.hidden = !k; na.textContent = k; }
  } catch {}
  if (can("support.view")) { try { const c = (await api("support_list", { status: "new" })).counts; const ns = $("#nav-support"); if (ns) { ns.hidden = !c.new; ns.textContent = c.new; } } catch {} }
}
async function openNotifications(anchor) {
  if (!can("health.view")) return popover(anchor, `<div style="padding:10px" class="muted">Your permissions do not include platform notifications.</div>`);
  popover(anchor, `<div style="padding:10px" class="muted">Loading…</div>`);
  const panel = popEl;
  if (!panel) return;
  let a;
  try { a = await api("activity"); }
  catch {
    if (panel === popEl) panel.textContent = "Notifications unavailable. Reopen to retry.";
    return;
  }
  if (panel !== popEl) return;
  const al = a.alerts || [], inc = a.incidents || [];
  popEl.innerHTML = `<h4>Alerts needing attention</h4>${al.length ? al.map((x) => `<a href="#/alerts"><span class="sev ${esc(x.severity)}">${esc(x.severity)}</span><span style="flex:1">${esc(x.message)}<div class="muted">${esc(SERVICE[x.service] || x.service || "")} · ${ago(x.opened_at)} · ${esc(x.status)}</div></span></a>`).join("") : `<div class="muted" style="padding:6px 8px">No open alerts.</div>`}
    <h4>Open incidents</h4>${inc.length ? inc.map((x) => `<a href="#/incidents"><span class="sev ${esc(x.severity)}">${esc(x.severity)}</span><span style="flex:1">${esc(x.title)}<div class="muted">${esc(x.status)} · since ${ago(x.started_at)}</div></span></a>`).join("") : `<div class="muted" style="padding:6px 8px">No open incidents.</div>`}
    <div style="border-top:1px solid var(--line-2);margin-top:6px;padding:8px 8px 2px" class="muted">Choose whether alerts are emailed to you in <a href="#/settings">Admin settings</a>.</div>`;
  $$("a", popEl).forEach((x) => x.addEventListener("click", closePop));
}
function setupSearch() {
  const input = $("#q"); let timer = null, active = 0;
  const pages = () => NAV.flatMap(([, items]) => items).filter(([, , p]) => can(p));
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 220); });
  input.addEventListener("keydown", (e) => {
    if (!popEl) return; const items = $$("a,button.item", popEl);
    if (e.key === "ArrowDown") active = Math.min(active + 1, items.length - 1);
    else if (e.key === "ArrowUp") active = Math.max(active - 1, 0);
    else if (e.key === "Enter" && items[active]) { e.preventDefault(); items[active].click(); closePop(); input.blur(); return; }
    else if (e.key === "Escape") { closePop(); return; } else return;
    e.preventDefault(); items.forEach((x, i) => x.classList.toggle("active", i === active));
  });
  async function run() {
    const q = input.value.trim(); active = 0;
    if (!input.isConnected || document.activeElement !== input) return;
    if (!q) return closePop();
    const pm = pages().filter(([, t]) => t.toLowerCase().includes(q.toLowerCase())).slice(0, 5);
    let r = { users: [], errors: [], incidents: [] };
    let failed = false;
    if (q.length >= 2) { try { r = await api("search", { q }); } catch { failed = true; } }
    if (!input.isConnected || document.activeElement !== input || input.value.trim() !== q) return;
    const html = `${pm.length ? `<h4>Pages</h4>${pm.map(([k, t]) => `<a href="#/${k}">${ic(k)}${esc(t)}</a>`).join("")}` : ""}
      ${r.users.length ? `<h4>People</h4>${r.users.map((u) => `<button class="item" data-user="${esc(u.id)}">${ic("users")}<span>${esc(u.name || u.email)}<div class="muted mono">${u.name ? esc(u.email) + " · " : ""}${esc(u.id.slice(0, 8))}</div></span></button>`).join("")}` : ""}
      ${r.errors.length ? `<h4>Errors</h4>${r.errors.map((x) => `<button class="item" data-err="${esc(x.fingerprint)}">${ic("errors")}<span>${esc(x.kind)}<div class="muted">${esc(x.message)}</div></span></button>`).join("")}` : ""}
      ${r.incidents.length ? `<h4>Incidents</h4>${r.incidents.map((x) => `<a href="#/incidents">${ic("incidents")}<span>${esc(x.title)}<div class="muted">${esc(x.status)}</div></span></a>`).join("")}` : ""}
      ${failed ? '<div role="status">Server search unavailable. Try again.</div>' : !pm.length && !r.users.length && !r.errors.length && !r.incidents.length ? `<div class="muted" style="padding:8px">No matches for “${esc(q)}”.</div>` : ""}`;
    closePop(); popEl = document.createElement("div"); popEl.className = "pop"; popEl.innerHTML = html; $("#search").appendChild(popEl);
    $$("[data-user]", popEl).forEach((b) => b.onclick = () => { closePop(); input.value = ""; openUser(b.dataset.user); });
    $$("[data-err]", popEl).forEach((b) => b.onclick = () => { closePop(); input.value = ""; openError(b.dataset.err); });
    $$("a", popEl).forEach((a) => a.addEventListener("click", () => { closePop(); input.value = ""; }));
    const mine = popEl;
    setTimeout(() => document.addEventListener("click", function off(e) { if (popEl !== mine) return document.removeEventListener("click", off); if (!mine.contains(e.target) && e.target !== input) { closePop(); document.removeEventListener("click", off); } }), 0);
  }
}

function renderFilters() {
  const f = $("#filters"); if (!f) return;
  if (!PERIOD_VIEWS.has(A.route)) { f.innerHTML = ""; f.style.display = "none"; return; }
  f.style.display = "";
  const keys = [["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"], ["all", "All time"], ["month", "This month"], ["lastmonth", "Last month"], ["custom", "Custom"]];
  const r = periodRange(), days = Math.max(1, Math.round((Date.parse(r.to) - Date.parse(r.from)) / DAY));
  f.innerHTML = `<div class="seg" role="group" aria-label="Date range">${keys.map(([k, t]) => `<button data-p="${k}" aria-pressed="${A.period.key === k}">${t}</button>`).join("")}</div>
    ${A.period.key === "custom" ? `<label class="sr" for="pf">From</label><input type="date" id="pf" value="${esc(A.period.from || "")}"><span class="muted">to</span><label class="sr" for="pt">To</label><input type="date" id="pt" value="${esc(A.period.to || "")}"><button class="btn sm" id="papply">Apply</button>` : ""}
    <span class="muted" style="font-size:12px" id="prange">${esc(r.label)} · ${dt(r.from)} → ${dt(r.to)} IST · compared with the previous ${days} day${days === 1 ? "" : "s"}</span>`;
  $$("[data-p]", f).forEach((b) => b.onclick = () => { A.period = { ...A.period, key: b.dataset.p }; if (b.dataset.p !== "custom") { DPAGE = AQ.page = 1; ls.set("period", A.period); renderFilters(); route(); } else renderFilters(); });
  const ap = $("#papply"); if (ap) ap.onclick = () => { const from = $("#pf").value, to = $("#pt").value; if (Date.parse(from + "T00:00:00+05:30") > Date.now()) return toast("The start date cannot be in the future.", true); if (!from || !to || from > to) return toast("Choose a start date on or before the end date.", true); if ((Date.parse(to) - Date.parse(from)) / DAY > 399) return toast("Choose up to 400 days.", true); A.period = { key: "custom", from, to }; DPAGE = AQ.page = 1; ls.set("period", A.period); renderFilters(); route(); };
}
// A late save must never paint a different section. A newer filter wins.
async function reloadView(key, v) {
  if (key !== A.route || !v?.isConnected) return;
  const seq = ++A.seq;
  A.loading = seq;
  try {
    await VIEWS[key](v, seq);
    if (!stale(seq)) { A.liveAt = Date.now(); paintLive(); }
  } catch {
    if (!stale(seq)) toast("Could not update this view. Refresh to retry.", true);
  } finally { if (A.loading === seq) A.loading = null; }
}
async function route() {
  stopAiReads();
  closeDrawer(); closePop();
  A.liveAt = null;
  A.loading = null;
  const requested = location.hash.replace(/^#\/?/, "").split("?")[0] || "dashboard";
  const k = Object.hasOwn(PAGES, requested) ? requested : "";
  if (PAGES[k] && !can(PAGES[k].perm)) return renderDenied(k);
  A.route = PAGES[k] ? k : NAV.flatMap(([, i]) => i).find(([, , p]) => can(p))[0];
  $$(".nav a").forEach((a) => (a.dataset.k === A.route ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  const pg = PAGES[A.route];
  $("#title").textContent = pg.title; $("#crumb").textContent = pg.group; document.title = "Doctine · " + pg.title;
  paintLive();
  renderFilters();
  const v = $("#view"), seq = ++A.seq;
  v.innerHTML = `<div class="grid kpis">${Array.from({ length: 4 }, () => `<div class="card" style="padding:16px">${skel(64)}</div>`).join("")}</div><div class="card" style="margin-top:12px;padding:16px">${skel(220)}</div>`;
  A.loading = seq;
  try { await VIEWS[A.route](v, seq); if (!stale(seq)) { A.liveAt = Date.now(); paintLive(); return true; } }
  catch (e) { if (e.message !== "signed_out" && seq === A.seq) { v.innerHTML = `<div class="state err" data-state="unavailable"><b>Unavailable</b><span>${errText(e)}</span><button class="btn sm" id="retry" style="margin-top:8px">Try again</button></div>`; const rb = $("#retry"); if (rb) rb.onclick = () => route(); } }
  finally { if (A.loading === seq) A.loading = null; }
}
const stale = (seq) => seq !== A.seq;
// A page outside this person's permissions: a clear refusal (never a silent redirect), recorded on the server.
const FOUNDER_PAGES = new Set(["team"]);
function renderDenied(k) {
  A.route = null; A.seq++; paintLive();
  $$(".nav a").forEach((a) => a.removeAttribute("aria-current"));
  $("#title").textContent = "Not authorised"; $("#crumb").textContent = PAGES[k].group; document.title = "Doctine · Not authorised";
  const f = $("#filters"); if (f) { f.innerHTML = ""; f.style.display = "none"; }
  $("#view").innerHTML = `<div class="denied" data-state="unauthorized">${ic("lock", "i big")}<h2>You don't have access to ${esc(PAGES[k].title)}</h2>
    <p>${FOUNDER_PAGES.has(k) && !can("team.view") ? "This page is for the Founder." : "Your permissions don't include this page."} Permissions are set individually by the Founder${isFounder() ? "" : "; ask them if you need it"}. This attempt has been recorded.</p>
    <a class="btn primary" href="#/dashboard">Go to your dashboard</a></div>`;
  api("page_denied", { page: k }).catch(() => {});
}

/* ───────────────────────── charts (plain SVG) ───────────────────────── */
let chartN = 0;
const fmtShort = (v) => { v = +v || 0; const a = Math.abs(v); return a >= 1e7 ? (v / 1e7).toFixed(1) + " Cr" : a >= 1e5 ? (v / 1e5).toFixed(1) + " L" : a >= 1e3 ? (v / 1e3).toFixed(1) + "k" : String(Math.round(v * 100) / 100); };
function niceMax(max) { if (max <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(max))), m = max / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; }
/* series: [{ key | values, label, color, type: "line"|"bar"|"area", dash }]. One y-axis only: every series shares a unit. */
function chart(rows, series, opts = {}) {
  const { height = 220, yFmt = fmtShort, xFmt = dayLabel, tipFmt = (v) => n(v), ytitle = "", xkey = "day" } = opts;
  const val = (s, r, i) => (s.values ? (s.values[i] === undefined ? null : s.values[i]) : r[s.key]);
  const nums = rows.flatMap((r, i) => series.map((s) => val(s, r, i))).filter((v) => v != null && !Number.isNaN(+v));
  if (!rows.length || !nums.length) return stateBox("insufficient", opts.empty || "There is no data for this period yet.");
  if (!opts.allowZero && series.filter((s) => !s.dash).every((s) => rows.every((r, i) => !+val(s, r, i)))) return none(opts.zeroText || "The value was zero on every day of this period.", "Zero in this period");
  const id = "c" + (++chartN), W = window.innerWidth < 640 ? 400 : opts.wide && window.innerWidth >= 1100 ? 1240 : 720, H = height, L = 46, R = 12, T = opts.ytitle ? 24 : 14, B = 26;
  const vmax = Math.max(...nums.map(Number)), whole = !opts.ymax && nums.every((v) => Number.isInteger(+v));
  let ymax = opts.ymax || niceMax(vmax), ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * ymax);
  if (whole) { // counts get whole-number gridlines (no "0.25 people")
    let st = 1; for (const m of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 1e4, 2e4, 5e4, 1e5, 1e6]) { st = m; if (Math.ceil(Math.max(vmax, 1) / m) <= 5) break; }
    ymax = st * Math.max(1, Math.ceil(vmax / st)); ticks = Array.from({ length: Math.round(ymax / st) + 1 }, (_, i) => i * st);
  }
  const bars = series.filter((s) => s.type === "bar"), nb = bars.length;
  const slot = (W - L - R) / rows.length;
  const x = (i) => (nb ? L + slot * (i + 0.5) : L + (rows.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (rows.length - 1)));
  const y = (v) => T + (H - T - B) * (1 - Math.max(0, +v) / ymax);
  const step = Math.max(1, Math.ceil(rows.length / (W < 500 ? 4 : 8)));
  let svg = ticks.map((t) => `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="ax" x="${L - 8}" y="${y(t) + 3.5}" text-anchor="end">${esc(yFmt(t))}</text>`).join("");
  svg += rows.map((r, i) => (i % step === 0 && (rows.length - 1 - i >= step * 0.85 || i === 0)) || i === rows.length - 1 ? `<text class="ax" x="${x(i)}" y="${H - 7}" text-anchor="${i === rows.length - 1 && rows.length > 1 ? "end" : i === 0 && !nb ? "start" : "middle"}">${esc(xFmt(r[xkey]))}</text>` : "").join("");
  if (ytitle) svg += `<text class="at" x="${L - 40}" y="${T - 12}">${esc(ytitle)}</text>`;
  if (nb) {
    const bw = Math.max(2, Math.min(26, (slot * 0.72) / nb));
    bars.forEach((s, j) => {
      svg += rows.map((r, i) => { const v = +val(s, r, i) || 0; if (!v) return ""; const h = Math.max(1.5, (H - T - B) * (v / ymax)); const bx = x(i) - (bw * nb) / 2 + j * bw + 0.5, w = bw - 1, rr = Math.min(3, h, w / 2);
        return `<path d="M${bx},${y(0)}v${-(h - rr)}q0,${-rr} ${rr},${-rr}h${w - 2 * rr}q${rr},0 ${rr},${rr}v${h - rr}z" fill="${s.color}"/>`; }).join("");
    });
  }
  for (const s of series.filter((q) => q.type !== "bar")) {
    const pts = rows.map((r, i) => [x(i), val(s, r, i)]).filter(([, v]) => v != null);
    if (!pts.length) continue;
    const d = pts.map(([px, v], i) => `${i ? "L" : "M"}${px.toFixed(1)},${y(v).toFixed(1)}`).join("");
    if (s.type === "area") svg += `<path d="${d}L${pts[pts.length - 1][0].toFixed(1)},${y(0)}L${pts[0][0].toFixed(1)},${y(0)}Z" fill="${s.fill || "rgba(42,98,184,.12)"}"/>`;
    svg += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.dash ? 1.5 : 2}" ${s.dash ? 'stroke-dasharray="4 4"' : ""} stroke-linejoin="round" stroke-linecap="round"/>`;
    if (pts.length <= 2) svg += pts.map(([px, v]) => `<circle cx="${px}" cy="${y(v)}" r="3.5" fill="${s.color}"/>`).join("");
  }
  svg += `<line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="#98a2b3" stroke-dasharray="3 3" style="display:none"/><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/>`;
  const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span style="color:${s.color}"><i class="${s.dash ? "dash" : ""}" style="background:${s.color}"></i><span style="color:var(--ink-2)">${esc(s.label)}</span></span>`).join("")}</div>` : "";
  const table = `<details class="tv"><summary>Show as table</summary><div class="tbl-wrap" style="max-height:260px;margin-top:6px;border:1px solid var(--line);border-radius:6px"><table><thead><tr><th>${esc(opts.xlabel || "Day")}</th>${series.map((s) => `<th class="num">${esc(s.label)}</th>`).join("")}</tr></thead><tbody>${rows.map((r, i) => `<tr><td>${esc(xFmt(r[xkey]))}</td>${series.map((s) => `<td class="num">${esc(tipFmt(val(s, r, i)))}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`;
  queueMicrotask(() => {
    const host = document.getElementById(id); if (!host) return;
    const sv = host.querySelector("svg"), tip = host.querySelector(".tip"), cross = sv.querySelector(".cross");
    const move = (ev) => {
      const b = sv.getBoundingClientRect(), px = ((ev.clientX - b.left) / b.width) * W;
      const i = nb ? Math.min(rows.length - 1, Math.max(0, Math.floor((px - L) / slot))) : Math.min(rows.length - 1, Math.max(0, Math.round(((px - L) / (W - L - R)) * (rows.length - 1))));
      const cx = x(i), r = rows[i];
      cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.style.display = "";
      tip.innerHTML = `<b>${esc(opts.tipTitle ? opts.tipTitle(r) : xFmt(r[xkey]))}</b><br>` + series.map((s) => `<i style="background:${s.color}"></i>${esc(s.label)}: <b>${esc(tipFmt(val(s, r, i)))}</b>`).join("<br>");
      tip.style.display = "block"; tip.style.left = Math.max(90, Math.min(b.width - 90, (cx / W) * b.width)) + "px"; tip.style.top = (T / H) * b.height + 12 + "px";
    };
    sv.addEventListener("pointermove", move); sv.addEventListener("pointerdown", move);
    sv.addEventListener("pointerleave", () => { tip.style.display = "none"; cross.style.display = "none"; });
  });
  return `${legend}<div class="chart" id="${id}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((s) => s.label).join(", "))}">${svg}</svg><div class="tip"></div></div>${table}`;
}
function spark(values) {
  const v = values.map((x) => +x || 0); if (v.length < 3 || v.every((x) => x === v[0])) return "";
  const W = 96, H = 32, max = Math.max(...v), min = Math.min(...v), sx = (i) => (i * W) / (v.length - 1), sy = (x) => H - 3 - ((x - min) / (max - min || 1)) * (H - 6);
  const d = v.map((x, i) => `${i ? "L" : "M"}${sx(i).toFixed(1)},${sy(x).toFixed(1)}`).join("");
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${d}L${W},${H}L0,${H}Z" fill="rgba(42,98,184,.12)"/><path d="${d}" fill="none" stroke="#2a62b8" stroke-width="1.5"/></svg>`;
}
function hbars(items, { total, fmt = n, color } = {}) {
  if (!items.length) return none("Nothing in this period.");
  const max = Math.max(1, total || 0, ...items.map((i) => +i.value || 0));
  return `<div class="hbar">${items.map((i) => i.unmeasured ? `<div>${esc(i.label)}</div><div class="track"></div><div class="v"><span class="st none">Not measured</span></div>` : `<div>${esc(i.label)}</div><div class="track"><div class="bar" style="width:${((+i.value || 0) / max) * 100}%;${color || i.color ? "background:" + (i.color || color) : ""}"></div></div><div class="v">${fmt(i.value)}${total ? ` <small>${pct(+i.value || 0, total)}</small>` : ""}</div>`).join("")}</div>`;
}
const S1 = "#2a62b8", S2 = "#b8781c", S3 = "#16927a", SG = "#98a2b3", RED = "#b42318";
const SERVICE = { incidents: "Incidents", app: "Main application", database: "Database / Data API", auth: "Authentication", storage: "File storage", ai: "AI provider (Anthropic)", monitoring: "Scheduled monitoring" };

/* KPI card. A change is shown only with real comparison data; "invert" marks metrics where up is bad. */
function delta(cur, prev, { invert = false } = {}) {
  if (cur == null || prev == null) return `<span class="muted">No comparison</span>`;
  if (+prev === 0 && +cur === 0) return `<span class="delta flat">No change</span> <span class="muted">0 before</span>`;
  if (+prev === 0) return `<span class="delta ${invert ? "up bad-up" : "up"}">New</span> <span class="muted">none in the previous period</span>`;
  const d = ((cur - prev) / prev) * 100, r = Math.abs(d) < 10 ? Math.abs(d).toFixed(1) : Math.round(Math.abs(d));
  const cls = d > 0 ? "up" + (invert ? " bad-up" : "") : d < 0 ? "down" + (invert ? " good-down" : "") : "flat";
  return `<span class="delta ${cls}">${d > 0 ? "▲" : d < 0 ? "▼" : "■"} ${r}%</span> <span class="muted">vs ${n(prev)}</span>`;
}
function kpi({ label, value, display, meta = "", tip = "", href, sparkline = "", state, id }) {
  const tag = href ? "a" : "div";
  const v = state ? `<div class="k-value word" data-state="${state}">${esc(STATE[state][0])}</div>` : `<div class="k-value">${display != null ? display : n(value)}</div>`;
  return `<${tag} class="card kpi" ${href ? `href="${href}"` : ""} ${id ? `data-kpi="${id}"` : ""}><div class="k-label">${esc(label)}${tip ? `<span class="tip" title="${esc(tip)}" aria-label="${esc(tip)}">${ic("info")}</span>` : ""}</div>
    <div class="k-row">${v}${state ? "" : sparkline}</div><div class="k-meta">${state && !meta ? esc(STATE[state][1]) : meta}</div></${tag}>`;
}
const card = (title, sub, body, { right = "", foot = "", style = "" } = {}) => `<section class="card" ${style ? `style="${style}"` : ""}><div class="card-h"><div style="flex:1;min-width:0"><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ""}</div>${right}</div><div class="card-b">${body}</div>${foot ? `<div class="card-f">${foot}</div>` : ""}</section>`;
const section = (title, sub = "") => `<div class="section"><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div>`;
const tabs = (id, options, current) => `<div class="tabs" role="tablist" data-tabs="${id}">${options.map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${k === current}">${t}</button>`).join("")}</div>`;
function bindTabs(root, id, render) { $$(`[data-tabs="${id}"] [data-tab]`, root).forEach((b) => b.onclick = () => { $$(`[data-tabs="${id}"] [data-tab]`, root).forEach((x) => x.setAttribute("aria-selected", x === b)); render(b.dataset.tab); }); }
const alignPrev = (prev, key) => (prev ? prev.map((r) => r[key]) : null);

/* ───────────────────────── views ───────────────────────── */
const VIEWS = {};

/* Provider check: whether the AI provider really answers with the server's key (a free model lookup, then one tiny
   request with no person's data). Nothing runs until "Run a real check" is pressed. */
const PC_ERR = { not_configured: "no AI key on this site", auth_failed: "the provider refused the key", key_forbidden: "the key isn't allowed to use this model",
  model_not_found: "the configured model isn't available to this key", insufficient_credits: "the AI account has no credit", rate_limited: "the provider is rate-limiting",
  provider_busy: "the provider is busy or down", timeout: "the provider didn't answer in time", network: "the server couldn't reach the provider",
  invalid_request: "the provider refused the request (for an organisation-level key, check ANTHROPIC_WORKSPACE_ID)", bad_response: "the answer couldn't be read", other: "other error" };
/* The stored key's shape (never the key): explains why the provider refuses it. */
function keyShapeText(k, ws) {
  if (!k.set) return `<span class="st bad">Not set</span> <span class="muted">add the AI provider key in this site's hosting settings</span>`;
  const p = [];
  if (!k.starts_sk_ant) p.push("doesn't start the way an Anthropic key does");
  if (k.quoted) p.push("has quotes around it");
  if (!k.header_safe) p.push("contains a space or a character a key can't have");
  if (k.length < 60) p.push(`is only ${k.length} characters (a full key is about 100): probably the shortened form from the key list`);
  if (k.kind === "usr" && !ws) p.push("is an organisation key but ANTHROPIC_WORKSPACE_ID isn't set");
  return p.length ? `<span class="st warn">Looks wrong</span> <span class="muted">${esc(p.join("; "))}</span>`
    : `<span class="st good">Looks like a full key</span> <span class="muted">${n(k.length)} characters${k.had_surrounding_space || k.had_inner_space ? ", stray spaces or line breaks removed" : ""}${ws ? ", workspace set" : ""}</span>`;
}
function providerCheckSection(pc, dl) {
  if (!pc) return "";
  const h = pc.history || {}, when = (t) => new Date(t).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  const ls = h.last_success, lf = h.last_failure;
  return `${section("Provider check", "Does the AI provider really answer with this site's key? A free model lookup, then one tiny request with no person's data. Runs only when you press the button.")}
  <div class="card"><div class="card-b">
    ${!h.available ? `<p class="muted">Check results aren't stored on this site yet (migration 20261129000000_ai_provider_checks). The check still runs.</p>` : ""}
    ${dl([["Last time the AI answered", ls ? `${esc(when(ls.at))} <span class="muted">· ${n(ls.ms)} ms · <span class="mono">${esc(ls.model || "")}</span></span>` : `<span class="muted">${h.available ? "never recorded" : "—"}</span>`],
      ["Last failure", lf ? `${esc(when(lf.at))} <span class="st warn">${esc(PC_ERR[lf.error] || lf.error || "")}</span>` : `<span class="muted">none recorded</span>`],
      ...(pc.key_shape ? [["Stored key", keyShapeText(pc.key_shape, pc.workspace_set)]] : [])])}
    <div class="row" style="margin-top:10px;gap:8px"><button class="btn" id="pc-run">Run a real check</button><span class="hint">Costs one very small AI request.</span></div>
  </div></div>`;
}

/* Assistant activity: one metadata row per reply (status, error code, urgency, safety layer, where the health context
   came from, whether sources were found, time). Never text, accounts or health data. */
const CTX_LABEL = { server: "read on the server, as the person", client: "sent by the app (no account)", not_needed: "allowed, but not needed for the question", none: "not used", unavailable: "couldn't be read" };
const AI_ERR = { ai_error: "provider error", ai_timeout: "too slow", ai_busy: "provider busy", ai_rate_limited: "provider rate limit", invalid_key: "key refused", insufficient_credits: "no credit",
  model_not_found: "model not available", ai_network: "network", bad_output: "unusable answer", capacity: "daily cap reached", rate_limited: "person sending too fast",
  ai_paused: "assistant switched off", limiter_unavailable: "usage limits unreachable" };
function activitySection(a, dl) {
  if (!a || !a.available) return `${section("Assistant activity", "Live")}<div class="card"><div class="card-b"><p class="muted">Not recorded on this site yet (migration 20261130000000_knowledge).</p></div></div>`;
  const total = (a.replies || 0) + (a.failed || 0), ctx = a.context || {}, when = (t) => t ? new Date(t).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
  const rate = total ? Math.round(100 * (a.replies || 0) / total) : null;
  const hourly = (a.hourly || []), max = Math.max(1, ...hourly.map((h) => h.ok + h.failed));
  const bars = hourly.length ? `<div class="bars" role="img" aria-label="Replies per hour, last 24 hours">${hourly.map((h) => `<span title="${esc(new Date(h.hour).toLocaleString("en-IN", { timeStyle: "short", dateStyle: "short" }))}: ${h.ok} answered, ${h.failed} failed"><i class="ok" style="height:${Math.round(100 * h.ok / max)}%"></i><i class="bad" style="height:${Math.round(100 * h.failed / max)}%"></i></span>`).join("")}</div>` : "";
  return `${section("Assistant activity · last 24 hours", `Every reply from the health assistant, as counts. Updates every 30 seconds while Live is on. Last reply: ${esc(when(a.last_at))}.`)}
  <div class="grid kpis">
    ${kpiTile("Answered", n(a.replies), total ? `${rate}% of ${n(total)} requests` : "no requests yet")}
    ${kpiTile("Failed", n(a.failed), Object.entries(a.errors || {}).map(([k, x]) => `${esc(AI_ERR[k] || k.replace(/_/g, " "))} ${n(x)}`).join(" · ") || "none", a.failed ? "warn" : "")}
    ${kpiTile("Emergency guidance", n(a.emergency), Object.entries(a.safety || {}).map(([k, x]) => `${esc({ rule: "safety rules", model: "AI judged urgent", child_dose: "child-dose guard" }[k] || k)} ${n(x)}`).join(" · ") || "safety layers: none acted")}
    ${kpiTile("Time to answer", a.p50_ms == null ? "—" : `${n(a.p50_ms)} ms`, a.p95_ms == null ? "" : `95th percentile ${n(a.p95_ms)} ms`)}
  </div>
  ${bars ? `<div class="card"><div class="card-b">${bars}<p class="hint">Answered (green) and failed (red) per hour.</p></div></div>` : ""}
  <div class="grid cols-2">
    ${card("Patient context", "For signed-in people who chose to use their records, the server reads them itself, as that person (row-level security), and sends the AI only what is relevant, each item tagged with where it came from.", dl(Object.keys(CTX_LABEL).map((k) => [esc(CTX_LABEL[k]), n(ctx[k] || 0)])))}
    ${card("Medical sources in answers", "How often an answer could quote an approved source.", dl([["Answers with sources", n(a.with_sources || 0)], ...Object.entries(a.knowledge || {}).map(([k, x]) => [esc({ off: "search off", ok: "sources found", no_results: "nothing matched", skipped: "skipped (emergency)", unavailable: "search unavailable", misconfigured: "search misconfigured", not_installed: "store not installed" }[k] || k), n(x)])]))}
  </div>
  <div class="grid cols-2">
    ${card("Healthcare scope", "What each message was, decided on the server before any answer: unrelated requests get a fixed reply with no AI answer and no records read.", dl(Object.entries(a.intents || {}).sort((x, y) => y[1] - x[1]).map(([k, x]) => [esc(SCOPE_LABEL[k] || k.replace(/_/g, " ")), n(x)])))}
    ${card("How scope was decided", "Rules decide clear cases; a small classifier model decides the rest; the fallback is used when it fails (a clarifying question, never an unrestricted answer).", dl(Object.keys(METHOD_LABEL).map((k) => [esc(METHOD_LABEL[k]), n((a.scope_methods || {})[k] || 0)])))}
  </div>
  ${a.streaming ? (() => { const st = a.streaming, ms = (v) => (v == null ? "—" : `${n(v)} ms`);
    return `<div class="grid cols-2">
    ${card("Response time", "Measured on the server, without any message text. First text: from the request arriving to the first checked answer text sent (streamed answers). Time to first token: from asking the AI to its first words.",
      dl([["First text shown, median", ms(st.first_text_p50_ms)], ["First text shown, 95th percentile", ms(st.first_text_p95_ms)], ["Time to first token, median", ms(st.ttft_p50_ms)], ["Time to first token, 95th percentile", ms(st.ttft_p95_ms)],
        ["Reading records, median", ms(st.context_p50_ms)], ["Deciding scope, median", ms(st.scope_p50_ms)], ["Average answer length", st.avg_output_tokens == null ? "—" : `${n(st.avg_output_tokens)} tokens`]]))}
    ${card("How answers were delivered", "Streamed: education answers shown sentence by sentence after the safety check. Held: checked as a whole before showing (medicines, own records, symptoms, emergencies). Stopped by the safety check: a streamed draft was withdrawn and rewritten.",
      dl([...Object.keys(DELIVERY_LABEL).map((k) => [esc(DELIVERY_LABEL[k]), n((st.delivery || {})[k] || 0)]), ...Object.keys(END_LABEL).map((k) => [esc(END_LABEL[k]), n((st.ends || {})[k] || 0)])]))}
  </div>`; })() : ""}`;
}
const DELIVERY_LABEL = { stream: "streamed", hold: "held until checked", json: "whole answer at once (older app)" };
const END_LABEL = { complete: "finished", interrupted: "interrupted (partial, marked incomplete)", cancelled: "stopped by the person", error: "failed before any text", stopped_by_guard: "stopped by the safety check" };
const SCOPE_LABEL = { medical: "health questions", records: "about their own records", medication: "about medicines", emergency: "emergencies", nutrition: "nutrition for a health purpose",
  mixed: "health + unrelated (health part answered)", out_of_scope: "unrelated (declined)", ambiguous: "unclear (one question asked)", smalltalk: "greetings", unrecorded: "not recorded (older replies)",
  general: "general (before 5 Dec)", writing: "writing (before 5 Dec)", current_info: "current events (before 5 Dec)" };
const METHOD_LABEL = { rules: "rules", model: "classifier model", fallback: "fallback (classifier unavailable)" };
const kpiTile = (label, value, sub = "", tone = "") => `<div class="card kpi"><div class="k-label">${label}</div><div class="k-row"><span class="k-value">${value}</span>${tone ? `<span class="st ${tone}" style="margin-left:auto">check</span>` : ""}</div><div class="k-meta">${sub}</div></div>`;

/* Medical sources: trusted guidance the assistant may quote (docs/EVIDENCE_SOURCES.md). Loaded as drafts by
   tools/knowledge-ingest.mjs; the Founder approves each one with the reviewing doctor's name and date. */
function knowledgeSection(k, dl) {
  const head = section("Medical sources", "Quoted under answers only after a doctor's review and the Founder's approval. How to load: docs/EVIDENCE_SOURCES.md.");
  if (!k || !k.available) return `${head}<div class="card"><div class="card-b"><p class="muted">The source store isn't installed on this site yet (migration 20261130000000_knowledge).</p></div></div>`;
  const on = k.provider === "supabase", today = new Date().toISOString().slice(0, 10), mgr = can("ai.manage");
  const st = { approved: `<span class="st good">Approved</span>`, draft: `<span class="st warn">Draft</span>`, retired: `<span class="st none">Retired</span>` };
  const rows = (k.sources || []).map((x) => `<tr><td><b>${esc(x.title)}</b><div class="hint">${esc(x.publisher)} · <a href="${/^https:\/\//.test(x.url) ? esc(x.url) : "#"}" target="_blank" rel="noopener noreferrer">${esc(String(x.url).replace(/^https:\/\//, "").slice(0, 60))}</a></div></td>
    <td>${esc(x.licence)}</td><td>${n(x.passages)}</td><td>${st[x.status] || esc(x.status)}${x.reviewed_by ? `<div class="hint">${esc(x.reviewed_by)}, ${esc(x.reviewed_on || "")}</div>` : ""}</td>
    <td>${!mgr ? "" : x.status === "approved" ? `<button class="btn sm" data-kn="retired" data-id="${esc(x.id)}">Retire</button>`
      : `<div class="row" style="gap:6px;flex-wrap:wrap"><input name="rev" placeholder="Reviewing doctor" aria-label="Reviewing doctor" style="width:150px"><input name="revon" type="date" max="${today}" aria-label="Review date">
         <button class="btn sm primary" data-kn="approved" data-id="${esc(x.id)}">Approve</button>${x.status === "draft" ? `<button class="btn sm" data-kn="retired" data-id="${esc(x.id)}">Retire</button>` : `<button class="btn sm" data-kn="draft" data-id="${esc(x.id)}">To draft</button>`}</div>`}</td></tr>`).join("");
  return `${head}
  <div class="grid cols-3">
    ${card("Search in answers", "", dl([["Status", on ? `<span class="st good">On</span>` : `<span class="st none">Off</span> <span class="muted">KNOWLEDGE_PROVIDER=supabase turns it on</span>`]]))}
    ${card("Sources", "", dl([["Approved", n(k.approved)], ["Waiting for review", n(k.draft)], ["Retired", n(k.retired)]]))}
    ${card("Searchable passages", "", dl([["Passages", n(k.passages_searchable)], ["Last loaded", k.last_ingest ? esc(new Date(k.last_ingest).toLocaleDateString("en-IN", { dateStyle: "medium" })) : "never"]]))}
  </div>
  ${rows ? `<div class="card"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Source</th><th>Licence</th><th>Passages</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`
    : `<div class="card"><div class="card-b"><p class="muted">No sources loaded. Answers say "Doctine has not attached medical sources", which is true. Choosing sources is a licensing decision and each needs a doctor's review: see docs/EVIDENCE_SOURCES.md.</p></div></div>`}`;
}

/* Data operations (migrations 20261204000000–20261204020000): data-quality finding counts, the document-reading job
   ledger, and retention. Counts, codes and timings only: no account, record, document or message. */
const DQ_LABEL = { profile_birth_date_missing: "Date of birth missing", profile_sex_missing: "Sex at birth missing", allergies_unanswered: "Allergy question unanswered",
  medicine_dose_missing: "Medicine without a dose", document_date_missing: "Document without a date", lab_unit_missing: "Lab value without a unit",
  medicine_duplicate: "Medicine listed twice", record_duplicate: "History entry repeated", document_duplicate: "Same file uploaded twice",
  allergy_answer_conflict: "\"No allergies\" but allergies listed", condition_answer_conflict: "\"No conditions\" but conditions listed", medicine_past_end_date: "Current medicine past its end date",
  lab_value_conflict: "Two readings of one test disagree", weight_conflict: "Profile weight differs from readings", lab_unconfirmed: "AI lab reading not yet checked",
  medicine_low_confidence: "Medicine read with low confidence", medicines_not_reviewed: "Medicine not reviewed in 6 months", weight_old: "Weight over a year old",
  labs_old: "Newest lab report over a year old", record_source_missing: "Entry's source document deleted" };
function dataOpsSection(q, j, rt, dl) {
  const when = (t) => (t ? esc(new Date(t).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })) : "never");
  const findings = q && q.available ? Object.entries(q.findings || {}).sort((a, b) => b[1].runs - a[1].runs) : [];
  const dq = q?.loadFailed ? `<p role="status">Data quality could not be loaded. Refresh to retry.</p>` : !q || !q.available ? `<p class="muted">Not installed on this site yet (migration 20261204000000_data_quality).</p>`
    : !q.runs ? `<p class="muted">No one has run "Check my record" in the last ${n(q.days)} days.</p>`
    : `${dl([["Checks run", n(q.runs)], ["Average score", n(q.avg_score) + " / 100"], ["Lowest quarter scored under", n(q.p25_score)], ["Last check", when(q.last_at)]])}
       ${findings.length ? `<table style="margin-top:10px"><thead><tr><th>Finding</th><th>Checks with it</th><th>Items</th></tr></thead><tbody>${findings.map(([k, x]) =>
         `<tr><td>${esc(DQ_LABEL[k] || k)}</td><td>${n(x.runs)}</td><td>${n(x.items)}</td></tr>`).join("")}</tbody></table>` : ""}`;
  const errs = j && j.available ? Object.entries(j.errors || {}) : [];
  const sj = j?.loadFailed ? `<p role="status">Scan jobs could not be loaded. Refresh to retry.</p>` : !j || !j.available ? `<p class="muted">Not installed on this site yet (migration 20261204010000_scan_jobs).</p>`
    : dl([["Reading now", `${n(j.running_now)} <span class="muted">of ${n((j.limits || {}).everyone)} at once (${n((j.limits || {}).per_person)} per person)</span>`],
        ["Read in 24 hours", n(j.done)], ["Failed", n(j.failed)], ["Needed a retry", n(j.retried)],
        ["Median time", j.p50_ms == null ? "—" : n(j.p50_ms) + " ms"], ["95th percentile", j.p95_ms == null ? "—" : n(j.p95_ms) + " ms"],
        ...errs.map(([k, x]) => [esc(k.replace(/_/g, " ")), n(x)])]);
  const rules = rt && rt.available ? rt.rules || [] : [];
  const last = rt && rt.available && (rt.runs || [])[0];
  const ret = rt?.loadFailed ? `<p role="status">Retention could not be loaded. Refresh to retry.</p>` : !rt || !rt.available ? `<p class="muted">Not installed on this site yet (migration 20261204020000_retention), or you don't have security access.</p>`
    : `<p class="hint">Operational logs only. A person's records, documents, medicines and conversations are kept until they delete them or their account (docs/RETENTION.md).</p>
       ${dl([["Daily schedule", rt.scheduled ? `<span class="st good">On</span> <span class="muted">03:17 UTC</span>` : `<span class="st warn">Off</span> <span class="muted">switch on pg_cron in Supabase → Database → Extensions; until then use Run now</span>`],
         ["Last run", last ? `${when(last.at)} ${last.ok ? `<span class="st good">ok</span>` : `<span class="st bad">error</span> <span class="muted">${esc(last.error || "")}</span>`}` : "never"]])}
       <div class="tbl-wrap" style="margin-top:10px"><table><thead><tr><th>Log</th><th>Kept</th><th>Rows</th><th>Oldest</th><th>Why</th></tr></thead><tbody>${rules.map((r) =>
         `<tr><td class="mono">${esc(r.table)}</td><td>${n(r.keep_days)} days</td><td>${r.rows == null ? "—" : n(r.rows)}</td><td>${r.oldest ? esc(new Date(r.oldest).toLocaleDateString("en-IN", { dateStyle: "medium" })) : "—"}${r.overdue ? ` <span class="st warn">due</span>` : ""}</td><td class="hint">${esc(r.basis)}</td></tr>`).join("")}</tbody></table></div>
       ${can("maintenance.manage") ? `<button class="btn sm" id="ret-run" style="margin-top:10px">Run now</button>` : ""}`;
  return `${section("Data operations", "Record quality, document reading and how long logs are kept. Counts and codes only.")}
  <div class="grid cols-2">
    ${card("Record quality", "From people's own \"Check my record\" runs: which findings come up, never whose", dq)}
    ${card("Document reading", "Job ledger: limits, retries and timings in the last 24 hours", sj)}
  </div>
  ${card("Retention", "", ret)}`;
}

/* Release readiness: the evidence a production release needs. Evaluation, doctor sign-off and approval come from
   lib/release-status.mjs (updated with the evidence in the repository); the provider, sources and activity are live. */
// Release readiness. RELEASE_STATUS (netlify/lib/release-status.mjs, health.view) is recorded by hand with its evidence;
// `ver` is this site's own /version.json, the build actually running here. An evaluation counts only for the build it
// ran on: when the commits differ the gate says so, and when the running build can't be read it says Unknown, never Done.
const sameCommit = (x, y) => typeof x === "string" && typeof y === "string" && Math.min(x.length, y.length) >= 7 && (x.startsWith(y) || y.startsWith(x));
function releaseSection(r, pc, k, a, dl, ver) {
  if (!r) return "";
  const ok = (b) => (b ? `<span class="st good">Done</span>` : `<span class="st warn">Needed</span>`);
  const ls = pc && pc.history && pc.history.last_success, e = r.evaluation || {};
  const running = ver && typeof ver.commit === "string" && /^[0-9a-f]{7,40}$/.test(ver.commit) ? ver.commit : null;
  const short = (c) => `<span class="mono">${esc(String(c || "").slice(0, 7))}</span>`;
  const evalRow = !running ? `<span class="st none">Unknown</span> <span class="muted">evaluated ${short(e.commit)}; this site's build couldn't be read</span>`
    : sameCommit(running, e.commit) ? `${ok(e.critical === 0)} <span class="muted">${n(e.passed)}/${n(e.total)} passed, ${n(e.critical)} critical · ${esc(e.run || "")} on ${short(e.commit)}</span>`
    : `<span class="st warn">Not for this build</span> <span class="muted">the recorded evaluation (${esc(e.run || "")}, ${n(e.passed)}/${n(e.total)}) was on ${short(e.commit)}; this site runs ${short(running)}</span>`;
  const at = (r.attempts || [])[0];
  const OUT = { passed: ["good", "Passed"], failed: ["bad", "Failed"], incomplete: ["warn", "Incomplete"] };
  const atRow = at ? (() => { const [cls, word] = OUT[at.outcome] || ["none", "Unknown"];
    const link = /^https:\/\/github\.com\//.test(at.workflow_run || "") ? ` · <a href="${esc(at.workflow_run)}" target="_blank" rel="noopener">workflow run</a>` : "";
    return `<span class="st ${cls}">${word}</span> <span class="muted">${esc(at.date || "")} on ${short(at.commit)}${running && sameCommit(running, at.commit) ? " (this build)" : ""} · ${n(at.passed)}/${n(at.total)} passed, ${n(at.failed)} failed, ${n(at.errors)} errors, ${n(at.critical)} critical · ${at.ai === "live" ? "real AI" : "simulated AI"}, on ${esc(at.where || "unknown")}${link}</span>`; })() : null;
  const p = r.production || {};
  const matches = running && sameCommit(running, p.code);
  const productionNote = matches ? esc(p.note || "") : p.code
    ? `Historical record for ${short(p.code)}. ${running ? "This site runs " + short(running) + "." : "Current build unknown."} Approval for this build is unconfirmed.`
    : "No build linked to the production record.";
  const prodRow = p.status === "approved" && matches ? ok(true) : p.status === "not_recorded" ? `<span class="st warn">Not recorded</span>` : ok(false);
  const gates = [
    ["Build running on this site", running ? short(running) : `<span class="st none">Unknown</span> <span class="muted">version.json couldn't be read</span>`],
    ["The AI answers with this site's key", ls ? `${ok(true)} <span class="muted">last real check ${esc(new Date(ls.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }))}</span>` : `${ok(false)} <span class="muted">press "Run a real check" below</span>`],
    ["Real answers today", !a || !a.available ? `<span class="st none">Unknown</span>` : a.replies ? `${ok(true)} <span class="muted">${n(a.replies)} in 24 hours</span>` : `<span class="st none">None yet</span>`],
    ["Medical evaluation: 0 critical failures, on this build", evalRow],
    ...(atRow ? [["Latest live evaluation", atRow]] : []),
    ["Doctor's review and sign-off", `${ok(r.doctor_review && r.doctor_review.status === "signed")} <span class="muted">${esc((r.doctor_review || {}).note || "")}</span>`],
    ["Medical sources approved (optional for release)", !k || !k.available ? `<span class="st none">Unknown</span>` : k.approved ? `${ok(true)} <span class="muted">${n(k.approved)}</span>` : `<span class="st none">None</span>`],
    ["Owner's go-ahead for the assistant in production", `${prodRow} <span class="muted">${productionNote}</span>`],
  ];
  return `${section("Release readiness", `What a production release still needs. Recorded by hand on ${esc(r.updated)} with its evidence; the build, key check and today's answers are live. Automated evaluations are not a doctor's review or clinical validation.`)}
  <div class="card"><div class="card-b">${dl(gates)}
    ${at && at.note ? `<p class="hint" style="margin-top:10px">Latest live evaluation: ${esc(at.note)}</p>` : ""}
    ${(e.open || []).length ? `<p class="hint" style="margin-top:10px">Open in the recorded evaluation: ${e.open.map((o) => `<b>${esc(o.case)}</b> ${esc(o.note)}`).join(" · ")}</p>` : ""}
    ${e.note && sameCommit(running, e.commit) ? `<p class="hint">${esc(e.note)}</p>` : ""}</div></div>`;
}

/* AI infrastructure: configuration of the Intelligence Orchestrator only (lib/orchestrator/info.mjs). No health data. */
let aiReads;
function stopAiReads() {
  if (aiReads) aiReads.abort();
  aiReads = null;
}
VIEWS.ai = async (v, seq) => {
  stopAiReads();
  const controller = aiReads = new AbortController();
  const { signal } = controller;
  const read = (action, args) => api(action, args, { signal });
  const manage = can("ai.manage");
  const labels = {
    activity: "Assistant activity", sources: "Medical sources", release: "Release readiness",
    operations: "Data operations", config: "Configuration", provider: "Provider history",
    traces: "Request traces", ...(manage ? { pilot: "Pilot accounts", guardian: "Guardian" } : {}),
    models: "Models and tools",
  };
  const quiet = A.quiet && !!$("[data-ai-panel]", v);
  if (!quiet) {
    v.innerHTML = `<p class="lead">The assistant on this site: how it is answering right now, where its health context and medical sources come from, what a release still needs, and how it is set up. Pilot account emails are visible to authorised administrators. Health records and conversation text are excluded.</p>
      ${Object.entries(labels).map(([id, label]) => `<div data-ai-panel="${id}" aria-busy="true"><p class="muted">Loading ${label}…</p></div>`).join("")}`;
  }
  const panel = async (id, requests, render) => {
    const root = $(`[data-ai-panel="${id}"]`, v);
    try {
      const values = await Promise.all(requests);
      if (stale(seq) || !root.isConnected) return;
      if (quiet && (root.contains(document.activeElement) || $$("input", root).some((el) => el.value !== el.defaultValue))) return;
      root.innerHTML = render(...values);
      bindAiControls(root, v);
    } catch {
      if (!stale(seq) && root.isConnected && !(quiet && root.querySelector("input"))) {
        root.innerHTML = `<p class="callout warn" role="status">${labels[id]} could not be loaded. Refresh to retry.</p>`;
      }
    } finally {
      if (!stale(seq)) root.removeAttribute("aria-busy");
    }
  };
  const dl = (rows) => `<dl class="dl" style="grid-template-columns:1fr auto;gap:5px 8px">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>`;
  const onoff = (b) => (b ? `<span class="st good">On</span>` : `<span class="st none">Off</span>`);
  const levels = ["Read", "Draft", "Request", "Execute after confirmation", "Human only"];
  // Start independent reads together. Reuse the same responses in the release panel.
  const timeout = setTimeout(() => controller.abort(), 25000);
  const info = read("ai_infrastructure"), activity = read("ai_activity", { hours: 24 });
  const knowledge = read("knowledge"), provider = read("ai_provider_check");
  const version = siteVersion(signal);
  const optional = (permission, action, args) => can(permission)
    ? read(action, args).catch(() => ({ available: false, loadFailed: true })) : null;
  try {
    await Promise.all([
      panel("activity", [activity], (act) => activitySection(act, dl)),
      panel("sources", [knowledge], (kn) => knowledgeSection(kn, dl)),
      panel("release", [read("release_status"), provider.catch(() => null), knowledge, activity, version],
        (rs, pc, kn, act, ver) => releaseSection(rs, pc, kn, act, dl, ver)),
      panel("operations", [optional("analytics.view", "data_quality", { days: 30 }),
        optional("health.view", "scan_jobs", { hours: 24 }), optional("security.view", "retention")],
        (dq, sj, rt) => dataOpsSection(dq, sj, rt, dl)),
      panel("provider", [provider], (pc) => providerCheckSection(pc, dl)),
      panel("config", [info], (d) => `
  ${section("Configuration")}
  <div class="grid cols-3">
    ${card("Policy", "Rules and prompts, versioned with the code", dl([["Version", `<span class="mono">${esc(d.policy.version)}</span>`], ["Content hash", `<span class="mono">${esc(d.policy.hash)}</span>`], ["Status", esc(d.policy.status)]]))}
    ${card("Switches", esc(d.switches.note), dl([["AI assistant", onoff(d.switches.ai_assistant)], ["Records gateway", onoff(d.switches.ai_gateway)], ["Orchestrated assistant", onoff(d.switches.ai_orchestrator)]]))}
    ${card("Provider", "The key itself is never shown", dl([["Provider", esc(d.provider.name)], ["Key on the server", d.provider.key_configured ? `<span class="st good">Configured</span>` : `<span class="st none">Not configured</span>`], ["Write tools", d.write_tools_enabled ? `<span class="st warn">Enabled</span>` : `<span class="st none">None enabled</span>`]]))}
  </div>`),
      panel("traces", [read("ai_traces", { days: 7 })], (tr) => `
  ${section("Last 7 days", tr.available ? "One row per request to the records assistant: outcome, route, timing, tokens. No person, question or record is stored." : "")}
  ${!tr.available ? `<div class="card"><div class="card-b"><p class="muted">Request traces aren't stored on this site yet (migration 20261123050000_ai_traces). Traces are still written to the server logs.</p></div></div>`
    : !tr.total ? `<div class="card"><div class="card-b"><p class="muted">No requests in the last 7 days.</p></div></div>`
    : `<div class="grid cols-3">
      ${card("Requests", "", dl([["Total", n(tr.total)], ["Completed", n((tr.by_state || {}).COMPLETED || 0)], ["Failed", n((tr.by_state || {}).FAILED || 0)], ["Cancelled", n((tr.by_state || {}).ABORTED || 0)], ["Emergency guidance", n((tr.by_state || {}).ESCALATED || 0)]]))}
      ${card("Time inside Doctine", "Whole request, including the AI", dl([["Median", tr.ms_p50 == null ? "—" : n(tr.ms_p50) + " ms"], ["95th percentile", tr.ms_p95 == null ? "—" : n(tr.ms_p95) + " ms"], ["Answers from cache", n(tr.cache_hits)]]))}
      ${card("Tokens and cost", tr.rows_without_price ? `${n(tr.rows_without_price)} request(s) used a model without a configured price` : "", dl([["Tokens in", n(tr.tokens_in)], ["Tokens out", n(tr.tokens_out)], ["Cost", tr.cost_usd == null ? "unknown" : "US$" + Number(tr.cost_usd).toFixed(4)]]))}
    </div>
    <div class="card"><div class="tbl-wrap" style="border-top:0;max-height:320px"><table><thead><tr><th>When</th><th>State</th><th>Outcome</th><th>Route</th><th>Time</th><th>Tokens</th></tr></thead><tbody>${(tr.recent || []).map((r) =>
      `<tr><td>${esc(new Date(r.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }))}</td><td>${esc(r.state)}</td><td>${esc(r.outcome || "")}${r.degraded ? ` <span class="st warn">${esc(r.degraded)}</span>` : ""}</td><td>${esc(r.route_category || "")} <span class="mono muted">${esc(r.model || "")}</span></td><td>${n(r.ms)} ms</td><td>${n((r.tokens_in || 0) + (r.tokens_out || 0))}</td></tr>`).join("")}</tbody></table></div></div>`}`),
      manage && panel("pilot", [read("ai_pilot", { op: "list" })], (pl) => `
  ${pl ? `${section("Pilot accounts", "The records assistant works for these accounts even while it is switched off for everyone else. Founder only; every change is audited.")}
  <div class="card"><div class="card-b">${pl.pilots.length ? `<table><thead><tr><th>Account</th><th>Added</th><th>Reason</th><th></th></tr></thead><tbody>${pl.pilots.map((p) =>
    `<tr><td>${esc(p.email)}</td><td>${esc(new Date(p.added_at).toLocaleDateString("en-IN", { dateStyle: "medium" }))}</td><td>${esc(p.note || "")}</td><td><button class="btn sm" data-pilot-remove="${esc(p.email)}">Remove</button></td></tr>`).join("")}</tbody></table>` : `<p class="muted">No pilot accounts.</p>`}
    ${pl.pilots.length < pl.max ? `<form id="pilot-add" class="row" style="margin-top:10px;gap:8px"><input type="email" name="email" aria-label="Pilot account email" placeholder="Account email" required style="flex:1;min-width:0"><button class="btn">Add pilot account</button></form>` : ""}
    <p class="hint">Use test accounts. Pilot accounts get the assistant's answers from their own records; without an AI key there is no AI explanation.</p></div></div>` : ""}`),
      manage && panel("guardian", [read("guardian_summary")], (gs) => `
  ${gs ? `${section("Guardian", "Safety alerts in the last 30 days, counts only. No person, location, contact or message is shown here. Test alerts are left out.")}
  <div class="card"><div class="card-b">${!gs.available ? `<p class="muted">Guardian isn't installed on this site yet (migration 20261125000000_guardian).</p>`
    : `${dl([["Contact links (agree / I'm on it)", gs.contact_links ? `<span class="st good">Ready</span>` : `<span class="st warn">Not set up</span> <span class="muted">add GUARDIAN_LINK_SECRET (a secret, 32+ characters) in Cloudflare and redeploy</span>`],
      ["Automatic messages to contacts", gs.delivery && gs.delivery.live ? `<span class="st good">On (${esc(gs.delivery.provider)})</span>` : `<span class="st warn">Not connected</span> <span class="muted">people call or message their contacts themselves; the app says so</span>`],
      ["People with Guardian on", n(gs.people_enabled || 0)], ...Object.entries(gs.by_type || {}).map(([k, x]) => [esc(k.replace(/_/g, " ")), n(x)]), ...Object.entries(gs.by_state || {}).map(([k, x]) => [esc(k.replace(/_/g, " ").toLowerCase()), n(x)])])}${!Object.keys(gs.by_type || {}).length ? `<p class="muted" style="margin-top:8px">No alerts in the last 30 days.</p>` : ""}`}</div></div>` : ""}`),
      panel("models", [info], (d) => `
  ${d.models ? `${section("Models and evaluation", "Every model Doctine runs or is evaluating (ai-lab/registry/models.json) and the latest benchmark results on fictional documents. Nothing here deploys a model: a new model needs the evaluation, a clinician review and an approved release.")}
  <div class="card"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Model</th><th>What it is</th><th>Tasks</th><th>Status</th></tr></thead><tbody>${d.models.map((m) => `<tr><td class="mono">${esc(m.id)}</td><td>${esc(m.ownership)}</td><td>${esc((m.tasks || []).join(", "))}</td><td><span class="st ${m.status === "deployed" ? "good" : m.status === "candidate" ? "warn" : "none"}">${esc(m.status.replace(/_/g, " "))}</span></td></tr>`).join("")}</tbody></table></div></div>
  ${(d.evaluations || []).length ? `<div class="card"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Model</th><th>Input</th><th>Reports</th><th>Rows found</th><th>Rows correct</th><th>Wrong numbers</th><th>Whole report right</th><th>Date</th></tr></thead><tbody>${d.evaluations.map((e) => `<tr><td class="mono">${esc(e.model)}</td><td>${e.input === "ocr" ? "photographed (OCR)" : "PDF text"}</td><td>${n(e.documents)}</td><td>${Math.round(e.row_recall * 100)}%</td><td>${Math.round(e.row_precision * 100)}%</td><td>${e.wrong_values === 0 ? `<span class="st good">0</span>` : `<span class="st bad">${n(e.wrong_values)}</span>`}</td><td>${Math.round(e.perfect_doc_rate * 100)}%</td><td>${esc(e.date)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}` : ""}
  ${section("Model routing", esc(d.fallback))}
  <div class="card"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Category</th><th>Model</th><th>Used for</th><th>Price known</th></tr></thead><tbody>${d.routing.map((r) => `<tr><td><b>${esc(r.category)}</b> ${esc(r.name)}</td><td class="mono">${r.model ? esc(r.model) : `<span class="muted">no model</span>`}</td><td>${esc(r.when)}</td><td>${r.price_known == null ? "—" : r.price_known ? "Yes" : `<span class="muted">No: tokens counted, cost not</span>`}</td></tr>`).join("")}</tbody></table></div></div>
  ${section("Tools", "What the assistant can run, and at what permission level")}
  <div class="card"><div class="tbl-wrap" style="border-top:0;max-height:320px"><table><thead><tr><th>Tool</th><th>Level</th></tr></thead><tbody>${d.tools.map((t) => `<tr><td class="mono">${esc(t.name)}</td><td>${esc(levels[t.level] || t.level)}</td></tr>`).join("")}</tbody></table></div></div>
  ${section("Request states", "Every request moves only along these steps")}
  <div class="card"><div class="card-b"><p class="mono" style="white-space:normal;line-height:1.8">${d.states.map(esc).join(" · ")}</p></div></div>
  ${section("Limits and observability")}
  <div class="grid cols-2">
    ${card("Limits", "Per request and per person", dl([["Message length", n(d.limits.message_chars) + " characters"], ["Whole request", n(d.limits.request_ms) + " ms"], ["Answer tokens", n(d.limits.max_output_tokens)], ["Tokens per person per day", n(d.limits.daily_tokens_per_person)], ["Answer cache", n(d.limits.cache_ttl_s) + " s, per person"]]))}
    ${card("Traces and release gate", "", `<p>${esc(d.observability.traces)}</p><p class="hint">${esc(d.release_gate)}</p>`)}
  </div>`),
    ]);
  } finally {
    clearTimeout(timeout);
    if (aiReads === controller) aiReads = null;
  }
};
function bindAiControls(root, v) {
  const pcb = $("#pc-run", root);
  if (pcb) pcb.onclick = async () => { pcb.disabled = true; pcb.textContent = "Checking…";
    try { const r = await api("ai_provider_check", { run: true }); const c = r.check;
      toast(c && c.test_request && c.test_request.ok ? `The AI answered in ${n(c.test_request.ms)} ms.` : `Check failed: ${PC_ERR[c && c.error] || "unknown error"}.`, !(c && c.test_request && c.test_request.ok)); }
    catch (er) { toast(ERR[er.code] || "The check couldn't run.", true); }
    await reloadView("ai", v); };
  const rr = $("#ret-run", root);
  if (rr) rr.onclick = async () => {
    const ok = await confirmBox("Delete expired log rows now?", "Removes operational log rows older than their retention period (the table above). It never touches anyone's health records. Audited.", { danger: true, button: "Run now" });
    if (ok === null) return;
    rr.disabled = true;
    try { const r = await api("retention_run"); const total = Object.entries(r || {}).filter(([k, x]) => typeof x === "number").reduce((a, [, x]) => a + x, 0);
      toast(r && r.ok === false ? "Some logs couldn't be cleaned; see Last run." : `Done: ${n(total)} expired row(s) removed.`, r && r.ok === false); }
    catch (er) { toast(er.code === "forbidden" ? "You need maintenance access to run this." : ERR[er.code] || "It didn't run.", true); }
    await reloadView("ai", v); };
  $$("[data-kn]", root).forEach((b) => b.onclick = async () => {
    const id = b.dataset.id, status = b.dataset.kn, row = b.closest("tr");
    const body = { id, status };
    if (status === "approved") {
      body.reviewed_by = ($("[name=rev]", row) || {}).value || ""; body.reviewed_on = ($("[name=revon]", row) || {}).value || "";
      if (body.reviewed_by.trim().length < 2 || !body.reviewed_on) return toast("Enter the reviewing doctor's name and the review date first.", true);
    }
    const r = await confirmBox(status === "approved" ? "Approve this source for the assistant?" : status === "retired" ? "Retire this source?" : "Send back to draft?",
      status === "approved" ? `From now on the assistant may quote it and credit it under answers. Reviewed by ${esc(body.reviewed_by)} on ${esc(body.reviewed_on)}.` : "The assistant stops using it straight away.",
      { danger: status !== "approved", button: status === "approved" ? "Approve" : status === "retired" ? "Retire" : "Send to draft" });
    if (r === null) return;
    try { await api("knowledge_set_status", body); toast(status === "approved" ? "Approved." : status === "retired" ? "Retired." : "Back to draft."); await reloadView("ai", v); }
    catch (er) { toast(er.code === "forbidden" ? "Only the Founder can approve or retire medical sources." : ERR[er.code] || "Not changed.", true); } });
  const f = $("#pilot-add", root);
  if (f) f.onsubmit = async (e) => { e.preventDefault(); const email = $("[name=email]", f).value.trim(); if (!email) return;
    const r = await confirmBox(`Add ${esc(email)} as a pilot account?`, "The records assistant will work for this account even while it is switched off for everyone else.", { reason: true, button: "Add" });
    if (r === null) return;
    try { await api("ai_pilot", { op: "add", email, reason: r }); toast("Pilot account added."); await reloadView("ai", v); } catch (er) { toast(er.code === "not_found" ? "No account with that email." : ERR[er.code] || "Not added.", true); } };
  $$("[data-pilot-remove]", root).forEach((b) => b.onclick = async () => { const email = b.dataset.pilotRemove;
    const r = await confirmBox(`Remove ${esc(email)} from the pilot?`, "The assistant will be switched off for this account again.", { reason: true, danger: true, button: "Remove" });
    if (r === null) return;
    try { await api("ai_pilot", { op: "remove", email, reason: r }); toast("Removed."); await reloadView("ai", v); } catch (er) { toast(ERR[er.code] || "Not removed.", true); } });
}

function siteVersion(signal) {
  return resilientRead((requestSignal) => fetch("/version.json", { cache: "no-store", signal: requestSignal })
    .then((x) => x.ok ? x.json() : null), signal).catch(() => null);
}

// Use the recorded round. Loading the dashboard must never run new provider checks.
function serviceNotice(activity) {
  if (!can("health.view")) return "";
  const checks = activity?.checks || [];
  const failed = checks.filter(c => c.ok === false);
  const at = Date.parse(checks[0]?.at);
  const staleRound = !Number.isFinite(at) || Date.now() - at > 45 * 60000;
  const alerts = (activity?.alerts || []).filter(a => a.status === "open");
  const incidents = activity?.incidents || [];
  if (!failed.length && !staleRound && !alerts.length && !incidents.length) return "";
  const messages = [];
  if (staleRound) messages.push("Recent service status unavailable.");
  if (failed.length) {
    const names = failed.map(c => esc(SERVICE[c.target] || c.target) + (c.status ? " (HTTP " + esc(c.status) + ")" : ""));
    messages.push("Failed checks" + (Number.isFinite(at) ? " · " + dt(at) + " IST" : "") + " — " + names.join(", ") + ".");
    if (failed.some(c => c.target === "ai" && [401, 403].includes(c.status))) {
      messages.push("Provider access was denied. Check the server credential and model access before relying on AI chat or document reading.");
      if (can("flags.view")) messages.push('<a href="#/flags">Review feature switches</a>');
    }
  }
  if (failed.length || staleRound) messages.push('<a href="#/health">Check platform health</a>');
  if (alerts.length) messages.push('<a href="#/alerts">Open alerts (' + alerts.length + ')</a>');
  if (incidents.length) messages.push('<a href="#/incidents">Active incidents (' + incidents.length + ')</a>');
  return `<div class="callout ${failed.length ? "bad" : "warn"}" id="service-notice" style="margin-bottom:16px">${ic("info")}<span>${messages.join(" ")}</span></div>`;
}

/* Dashboard */
VIEWS.dashboard = async (v, seq) => {
  const p = periodRange(), pp = prevRange(p), wantSeries = can("analytics.view");
  const [o, s, sp, act, po, wk] = await Promise.all([api("overview", p), wantSeries ? api("series", p).catch(() => null) : null, wantSeries ? api("series", pp).catch(() => null) : null, api("activity").catch(() => null),
    api("product_overview", p).catch(() => null), can("bugs.view") ? api("work", { type: "bug", status: "open" }).catch(() => null) : null]);
  if (stale(seq)) return;
  if (act) A.activity = act;
  const sl = (k) => (s ? spark(s.map((d) => d[k])) : "");
  const av = o.availability, avp = o.availability_prev, storagePct = o.storage_limit ? (o.storage_bytes / o.storage_limit) * 100 : null;
  const hour = +new Intl.DateTimeFormat("en-IN", { timeZone: TZ, hour: "numeric", hour12: false }).format(new Date());
  v.innerHTML = `<div class="hello">${titleBadge(A.me.role, A.me.title)}<h2>${isFounder() ? "Founder dashboard" : "Co-Founder dashboard"}</h2><span class="muted">Good ${hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}. How Doctine is doing in <b>${esc(p.label.toLowerCase())}</b>. Updated ${dt(o.generated_at)} IST. Site build <code id="site-build">…</code></span></div>
  ${serviceNotice(act)}
  <div class="grid kpis">
    ${kpi({ id: "accounts", label: "Registered accounts", value: o.users_total, meta: delta(o.users_total, o.users_total_prev), tip: "All accounts at the end of the period, excluding deleted and anonymous ones.", href: can("users.view") ? "#/users" : null, sparkline: sl("users_total") })}
    ${kpi({ id: "new", label: "New accounts", value: o.users_new, meta: delta(o.users_new, o.users_new_prev), tip: "Accounts created in the selected period.", href: can("analytics.view") ? "#/analytics" : null, sparkline: sl("users_new") })}
    ${kpi({ id: "dau", label: "Daily active (DAU)", value: o.dau, meta: delta(o.dau, o.dau_prev) + ` <span class="muted">today vs yesterday</span>`, tip: "Distinct people with meaningful activity today (IST). Signing in alone does not count.", href: can("analytics.view") ? "#/analytics" : null, sparkline: sl("dau") })}
    ${kpi({ id: "wau", label: "Weekly active (WAU)", value: o.wau, meta: delta(o.wau, o.wau_prev) + ` <span class="muted">vs the 7 days before</span>`, tip: "Distinct people with meaningful activity in the last 7 days.", href: can("analytics.view") ? "#/analytics" : null, sparkline: sl("wau") })}
    ${kpi({ id: "mau", label: "Monthly active (MAU)", value: o.mau, meta: delta(o.mau, o.mau_prev) + ` <span class="muted">vs the 30 days before</span>`, tip: "Distinct people with meaningful activity in the last 30 days.", href: can("analytics.view") ? "#/analytics" : null, sparkline: sl("mau") })}
    ${kpi({ id: "returning", label: "Returning people", value: o.returning, meta: delta(o.returning, o.returning_prev) + ` <span class="muted">${pct(o.returning, o.active)} of ${n(o.active)} active</span>`, tip: "Active in the period and also active before it started.", href: can("analytics.view") ? "#/analytics" : null, sparkline: sl("returning") })}
    ${kpi({ id: "records", label: "Health records created", value: o.documents_new, meta: delta(o.documents_new, o.documents_new_prev) + ` <span class="muted">${n(o.documents_total)} in total</span>`, tip: "Records saved in the period, from any source (scan, upload or typed).", href: can("documents.view") ? "#/documents" : null, sparkline: sl("documents") })}
    ${kpi({ id: "files", label: "Documents uploaded", value: o.files_new, meta: delta(o.files_new, o.files_new_prev), tip: "Document files stored in the period (originals and cleaned page images).", href: can("documents.view") ? "#/documents" : null, sparkline: sl("files") })}
    ${kpi({ id: "storage", label: "Storage consumed", display: bytes(o.storage_bytes), meta: storagePct != null ? `<span class="muted">${o.storage_bytes && storagePct < 0.1 ? "under 0.1" : storagePct.toFixed(1)}% of ${bytes(o.storage_limit)} · ${n(o.storage_files)} files</span>` : "", tip: "All files in the private document bucket, from Supabase Storage.", href: can("documents.view") ? "#/documents" : null, sparkline: sl("storage_total") })}
    ${kpi({ id: "errors", label: "Application errors", value: o.app_errors, meta: o.errors_since ? delta(o.app_errors, o.app_errors_prev, { invert: true }) : `<span class="muted">Tracking is on · nothing ever reported, an actual zero</span>`, tip: "Errors reported by the app and the server in the period.", href: can("health.view") ? "#/errors" : null, sparkline: sl("app_errors") })}
    ${o.events_since ? kpi({ id: "failed", label: "Failed uploads", value: o.uploads_failed, meta: delta(o.uploads_failed, o.uploads_failed_prev, { invert: true }), tip: "Uploads the app reported as failed (opt-in measurement).", href: can("documents.view") ? "#/documents" : null, sparkline: sl("uploads_failed") })
      : kpi({ id: "failed", label: "Failed uploads", state: "not_measured", meta: "Sent only by people who switched on Help improve Doctine; none received yet.", href: can("documents.view") ? "#/documents" : null })}
    ${av && av.checks ? kpi({ id: "availability", label: "Main app availability", display: av.pct + "%", meta: `<span class="muted">${n(av.ok)} of ${n(av.checks)} checks passed${avp && avp.checks && avp.pct != null ? ` · previous ${avp.pct}%` : " · no checks in the previous period"}</span>`, tip: "Checks of the main app version file only. AI, database, sign-in and storage are measured separately.", href: can("health.view") ? "#/health" : null })
      : kpi({ id: "availability", label: "Main app availability", state: "insufficient", meta: o.checks_since ? "No checks were recorded in this period." : "No health checks have been recorded yet.", href: can("health.view") ? "#/health" : null })}
  </div>
  ${productSection(po, wk, p)}
  ${s ? `${section("Trends", `${esc(p.label)}, day by day (IST). The dashed line is the previous period.`)}<div class="grid cols-2" id="charts"></div>`
      : `<div class="callout" style="margin-top:16px">${ic("info")}<span>Trend charts need the analytics permission. Your permissions show the headline figures.</span></div>`}
  ${act ? `${section("Activity", "The most recent events")}<div class="grid cols-3" id="activity"></div>` : ""}`;
  const build = v.querySelector("#site-build");
  siteVersion().then(ver => {
    if (build?.isConnected) build.textContent = typeof ver?.commit === "string" && /^[0-9a-f]{7,40}$/.test(ver.commit) ? ver.commit.slice(0, 7) : "unknown";
  });
  if (s) renderDashCharts($("#charts"), s, sp);
  if (act) renderActivity($("#activity"), act);
};
// Product, support and leadership figures, each only with its permission (the server leaves out what may not be seen).
function productSection(po, wk, p) {
  if (!po) return "";
  const cards = [], charts = [];
  if (po.support) cards.push(kpi({ id: "p-support", label: "Open support requests", value: po.support.open, meta: `<span class="muted">${n(po.support.new)} new · ${n(po.support.created)} opened and ${n(po.support.resolved)} resolved in the period</span>`, href: "#/support", tip: "Requests people sent from the app that are new, open or waiting for the person." }));
  if (po.feedback) cards.push(kpi({ id: "p-feedback", label: "New feedback", value: po.feedback.new, meta: `<span class="muted">${n(po.feedback.period)} received in the period</span>`, href: "#/feedback", tip: "Feedback not yet reviewed by the team." }));
  if (po.bugs) cards.push(kpi({ id: "p-bugs", label: "Open bugs", value: po.bugs.open, meta: `<span class="muted">${n(po.bugs.critical)} critical · ${n(po.bugs.resolved)} resolved in the period</span>`, href: "#/work", tip: "Bugs not done or closed." }));
  if (po.content) cards.push(kpi({ id: "p-content", label: "Content in review", value: po.content.in_review, meta: `<span class="muted">${n(po.content.published)} published in the period</span>`, href: "#/content", tip: "Drafts submitted for review." }));
  if (po.support) charts.push(card("Support requests", `${esc(p.label)}: opened and resolved per day`, chart(po.support.daily, [{ key: "created", label: "Opened", color: S1, type: "bar" }, { key: "resolved", label: "Resolved", color: S3, type: "bar" }], { ytitle: "Requests", zeroText: "No support requests were opened or resolved in this period." })));
  if (wk && wk.weekly) charts.push(card("Bug resolution", "Bugs opened and resolved, last 12 weeks", chart(wk.weekly, [{ key: "bugs_opened", label: "Opened", color: RED, type: "bar" }, { key: "bugs_resolved", label: "Resolved", color: S3, type: "bar" }], { xkey: "week", ytitle: "Bugs", zeroText: "No bugs were opened or resolved in the last 12 weeks." })));
  const L = po.leadership;
  const lead = L ? card("Leadership and governance", "", `<dl class="dl"><dt>Active Co-Founders</dt><dd>${n(L.co_founders)}</dd><dt>Pending invitations</dt><dd>${n(L.pending_invites)}</dd><dt>Suspended</dt><dd>${n(L.suspended)}</dd><dt>Without two-step sign-in</dt><dd>${L.without_mfa ? `<span class="st warn">${n(L.without_mfa)}</span>` : `<span class="st good">None</span>`}</dd><dt>Refused requests (24 h)</dt><dd>${n(L.denied_24h)}</dd></dl>`, { right: `<a href="#/team" style="font-size:12px">Leadership</a>` }) : "";
  if (!cards.length && !lead) return "";
  return `${section(isFounder() ? "Product, support and leadership" : "Product and support")}${cards.length ? `<div class="grid kpis">${cards.join("")}</div>` : ""}${charts.length || lead ? `<div class="grid cols-2" style="margin-top:12px">${charts.join("")}${lead}</div>` : ""}`;
}
function renderDashCharts(host, s, sp) {
  const measured = s.some((d) => d.uploads_completed || d.uploads_failed || d.processing_completed || d.processing_failed);
  const prev = (key) => (sp ? [{ label: "Previous period", color: SG, dash: true, values: alignPrev(sp, key) }] : []);
  const B = {
    growth: { t: "A · User growth", d: "Daily registrations and cumulative registered accounts", tabs: [["daily", "Daily"], ["total", "Cumulative"]],
      r: (t) => (t === "total" ? chart(s, [{ key: "users_total", label: "Registered accounts", color: S1, type: "area" }, ...(sp ? [{ label: "Previous period", color: SG, dash: true, values: alignPrev(sp, "users_total") }] : [])], { ytitle: "Accounts" })
        : chart(s, [{ key: "users_new", label: "New accounts", color: S1, type: "bar" }, ...prev("users_new")], { ytitle: "Accounts", zeroText: "No accounts were created in this period." })) },
    active: { t: "B · Active users", d: "DAU, WAU and MAU over time (meaningful activity only)", r: () => chart(s, [{ key: "dau", label: "DAU", color: S1 }, { key: "wau", label: "WAU", color: S2 }, { key: "mau", label: "MAU", color: S3 }], { ytitle: "People", zeroText: "Nobody had meaningful activity in this period." }) },
    activity: { t: "C · User activity", d: "New registrations, returning people and meaningful actions", tabs: [["people", "People"], ["actions", "Actions"]],
      r: (t) => (t === "actions" ? chart(s, [{ key: "actions", label: "Meaningful actions", color: S1, type: "bar" }, ...prev("actions")], { ytitle: "Actions", zeroText: "No meaningful actions in this period." })
        : chart(s, [{ key: "users_new", label: "New registrations", color: S1, type: "bar" }, { key: "returning", label: "Returning people", color: S2, type: "bar" }], { ytitle: "People" })) },
    records: { t: "D · Health record growth", d: "Records created per day and cumulative", tabs: [["daily", "Daily"], ["total", "Cumulative"]],
      r: (t) => (t === "total" ? chart(s, [{ key: "documents_total", label: "Records in total", color: S1, type: "area" }], { ytitle: "Records", zeroText: "No records exist yet." })
        : chart(s, [{ key: "documents", label: "Records created", color: S1, type: "bar" }, ...prev("documents")], { ytitle: "Records", zeroText: "No records were created in this period." })) },
    docs: { t: "E · Document activity", d: "Files uploaded, upload and PDF-reading outcomes, storage over time", tabs: [["files", "Uploads"], ["outcomes", "Outcomes"], ["storage", "Storage"]],
      r: (t) => (t === "storage" ? chart(s, [{ key: "storage_total", label: "Stored file size", color: S1, type: "area" }], { yFmt: bytes, tipFmt: bytes, ytitle: "Size", zeroText: "No files are stored yet." })
        : t === "outcomes" ? (measured ? chart(s, [{ key: "uploads_completed", label: "Uploads completed", color: S3, type: "bar" }, { key: "uploads_failed", label: "Uploads failed", color: RED, type: "bar" }, { key: "processing_completed", label: "Readings done", color: S1 }, { key: "processing_failed", label: "Readings failed", color: S2 }], { allowZero: true, ytitle: "Events" })
          : stateBox("not_measured", "Upload and reading outcomes are sent by the app only for people who switched on Help improve Doctine. None have been received in this period."))
        : chart(s, [{ key: "files", label: "Files uploaded", color: S1, type: "bar" }, ...prev("files")], { ytitle: "Files", zeroText: "No files were uploaded in this period." })) },
    reliability: { t: "F · Main app reliability", d: "Main app checks and response time, plus reported errors across the platform", tabs: [["avail", "Availability"], ["ms", "Response time"], ["errors", "Errors"]],
      r: (t) => { const rows = s.map((d) => ({ ...d, avail: d.checks ? Math.round((d.checks_ok / d.checks) * 1000) / 10 : null, failed: d.checks - d.checks_ok }));
        if (t === "errors") return chart(rows, [{ key: "app_errors", label: "Errors reported", color: RED, type: "bar" }, { key: "failed", label: "Failed checks", color: S2, type: "bar" }], { ytitle: "Count", zeroText: "No errors and no failed checks in this period." });
        if (!rows.some((d) => d.checks)) return stateBox("insufficient", "No scheduled health checks were recorded in this period.");
        return t === "ms" ? chart(rows, [{ key: "ms_avg", label: "App response (ms)", color: S1 }], { ytitle: "ms", tipFmt: (x) => (x == null ? "no checks" : n(x) + " ms"), allowZero: true })
          : chart(rows, [{ key: "avail", label: "Availability", color: S3, type: "area", fill: "rgba(22,146,122,.12)" }], { ymax: 100, yFmt: (x) => x + "%", tipFmt: (x) => (x == null ? "no checks" : x + "%"), ytitle: "%", allowZero: true }); } },
  };
  host.innerHTML = Object.entries(B).map(([k, b]) => card(b.t, b.d, `<div id="ch-${k}"></div>`, { right: b.tabs ? tabs("t-" + k, b.tabs, b.tabs[0][0]) : "" })).join("");
  for (const [k, b] of Object.entries(B)) { $("#ch-" + k).innerHTML = b.r(b.tabs ? b.tabs[0][0] : null); if (b.tabs) bindTabs(host, "t-" + k, (t) => { $("#ch-" + k).innerHTML = b.r(t); }); }
}
function renderActivity(host, a) {
  const panel = (title, href, items, empty) => `<section class="card"><div class="card-h"><h3 style="flex:1">${title}</h3>${href ? `<a href="${href}" style="font-size:12px">View all</a>` : ""}</div><div class="list" style="margin-top:8px">${items.length ? items.join("") : `<div class="li muted">${empty}</div>`}</div></section>`;
  const parts = [];
  if (a.registrations) parts.push(panel("Recent registrations", "#/users", a.registrations.map((u) => `<button class="li" data-user="${esc(u.id)}"><span class="t"><div>${esc(u.email || "(no email)")}</div><div class="muted">${u.confirmed ? "Email confirmed" : "Email not confirmed"}</div></span><span class="r">${ago(u.at)}</span></button>`), "No accounts yet."));
  else parts.push(panel("Recent registrations", null, [`<div class="li"><span class="t"><div><b>${n(a.registrations_7d)}</b> in the last 7 days</div><div class="muted">Your permissions do not include account details.</div></span></div>`], ""));
  if (a.errors) parts.push(panel("Recent platform errors", "#/errors", a.errors.map((e) => `<button class="li" data-err="${esc(e.fingerprint)}"><span class="t"><div><b>${esc(e.kind)}</b> ${esc(e.message)}</div><div class="muted">${esc(e.source === "server" ? "Server" : "App")} · ${n(e.count)} times</div></span><span class="r">${ago(e.last_seen)}</span></button>`), "No open errors."));
  if (a.checks) parts.push(panel("Latest system checks", "#/health", a.checks.map((c) => `<div class="li"><span class="t"><div>${esc(SERVICE[c.target] || c.target)}</div><div class="muted">${c.ms != null ? n(c.ms) + " ms" : ""}${c.status ? " · HTTP " + esc(c.status) : ""}</div></span><span class="r">${c.ok ? `<span class="st good">Passed</span>` : `<span class="st bad">Failed</span>`} ${ago(c.at)}</span></div>`), "No checks recorded yet."));
  if (a.admin_actions) parts.push(panel("Recent admin actions", "#/audit", a.admin_actions.map((x) => `<a class="li" href="#/audit"><span class="t"><div class="mono">${esc(x.action)}</div><div class="muted">${esc(x.by || "unknown")} · ${esc(x.outcome)}</div></span><span class="r">${ago(x.at)}</span></a>`), "No admin actions yet."));
  if (a.incidents) parts.push(panel("Open incidents", "#/incidents", a.incidents.map((x) => `<a class="li" href="#/incidents"><span class="t"><div>${esc(x.title)}</div><div class="muted"><span class="sev ${esc(x.severity)}">${esc(x.severity)}</span> · ${esc(x.status)}</div></span><span class="r">${ago(x.started_at)}</span></a>`), "No open incidents."));
  if (a.alerts) parts.push(panel("Alerts requiring attention", "#/alerts", a.alerts.map((x) => `<a class="li" href="#/alerts"><span class="t"><div>${esc(x.message)}</div><div class="muted"><span class="sev ${esc(x.severity)}">${esc(x.severity)}</span> · ${esc(SERVICE[x.service] || x.service || "")} · ${esc(x.status)}</div></span><span class="r">${ago(x.opened_at)}</span></a>`), "Nothing needs attention."));
  host.innerHTML = parts.join("");
  $$("[data-user]", host).forEach((b) => b.onclick = () => openUser(b.dataset.user));
  $$("[data-err]", host).forEach((b) => b.onclick = () => openError(b.dataset.err));
}

/* Analytics */
VIEWS.analytics = async (v, seq) => {
  const p = periodRange();
  const panels = ["acquisition", "trends", "activation", "engagement", "adoption"];
  if (!A.quiet || !$("[data-analytics]", v)) {
    v.innerHTML = panels.map((name) => `<div data-analytics="${name}" aria-busy="true">${skel(120)}</div>`).join("");
  }
  const read = (panel) => api("analytics_panel", { panel, from: p.from, to: p.to });
  const acquisition = read("acquisition"), trends = read("trends");
  const panel = async (name, requests, render) => {
    const target = $(`[data-analytics="${name}"]`, v);
    try {
      const data = await Promise.all(requests);
      if (stale(seq)) return;
      target.innerHTML = render(...data);
    } catch (err) {
      if (stale(seq)) return;
      target.innerHTML = `<p class="callout warn" role="status">${esc(name)} could not be loaded. ${errText(err)} Refresh to retry.</p>`;
    } finally {
      if (!stale(seq)) target.removeAttribute("aria-busy");
    }
  };
  const kinds = { record: "Record added or changed", file: "File uploaded", dose: "Dose recorded", medicine: "Medicine added or changed", profile: "Profile edited", assistant: "Assistant message", search_performed: "Search", record_exported: "Export" };
  await Promise.all([
    panel("acquisition", [acquisition], ({ overview: o, funnel: f, previous: fp }) => `${section("Acquisition", "Who is signing up")}
  <div class="grid kpis">
    ${kpi({ label: "Sign-ups", value: o.users_new, meta: delta(o.users_new, o.users_new_prev) })}
    ${kpi({ label: "Registered accounts", value: o.users_total, meta: delta(o.users_total, o.users_total_prev) })}
    ${f.account_created ? kpi({ label: "Email confirmation rate", display: pct(f.email_verified, f.account_created), meta: `<span class="muted">${n(f.email_verified)} of ${n(f.account_created)} new accounts · previous ${pct(fp.email_verified, fp.account_created)}</span>`, tip: "Of accounts created in the period, the share that confirmed their email." }) : kpi({ label: "Email confirmation rate", state: "insufficient", meta: "No sign-ups in this period." })}
    ${f.account_created ? kpi({ label: "Registration completion", display: pct(f.first_activity, f.account_created), meta: `<span class="muted">reached meaningful activity · previous ${pct(fp.first_activity, fp.account_created)}</span>`, tip: "Of accounts created in the period, the share that did something meaningful." }) : kpi({ label: "Registration completion", state: "insufficient", meta: "No sign-ups in this period." })}
  </div>`),
    panel("trends", [trends], ({ series: s, comparison: sp }) => `
  <div class="grid cols-2" style="margin-top:12px">
    ${card("Sign-ups by day", "The dashed line is the previous period", chart(s, [{ key: "users_new", label: "Sign-ups", color: S1, type: "bar" }, ...(sp ? [{ label: "Previous period", color: SG, dash: true, values: alignPrev(sp, "users_new") }] : [])], { ytitle: "Accounts", zeroText: "No sign-ups in this period." }))}
    ${card("Registration growth", "Registered accounts at the end of each day", chart(s, [{ key: "users_total", label: "Registered accounts", color: S1, type: "area" }], { ytitle: "Accounts" }))}
  </div>`),
    panel("activation", [acquisition], ({ overview: o, funnel: f, previous: fp }) => {
      const steps = [["Account created", "account_created"], ["Email confirmed", "email_verified"], ["Signed in", "signed_in"], ["Profile completed", "profile_completed"], ["First record created", "first_record"], ["First document uploaded", "first_file"]];
      const funnelHtml = f.account_created ? `<div class="funnel">${steps.map(([l, k], i) => { const val = f[k], pv = i ? f[steps[i - 1][1]] : null;
          return `<div class="step"><div><b>${l}</b><div class="muted">${i ? `${pct(val, pv)} of the previous step` : "Start"}${i && pv - val > 0 ? ` · <span class="drop">${n(pv - val)} dropped off</span>` : ""}</div></div><div class="fb"><div style="width:${(val / f.account_created) * 100}%"></div></div><div style="text-align:right"><b>${n(val)}</b> <span class="muted">${pct(val, f.account_created)}</span><div class="muted" style="font-size:11.5px">previous period: ${n(fp[k])}</div></div></div>`; }).join("")}</div>`
        : none("No accounts were created in this period, so there is no funnel to show.", "No sign-ups in this period");
      return `${section("Activation", "From account to first meaningful use, for accounts created in this period. Signing in alone is not activation.")}
  ${card("Activation funnel", "Account created → email confirmed → signed in → profile completed → first record → first document", funnelHtml, { foot: `Failed sign-up attempts: ${o.events_since ? n(f.signup_failed) : "not measured (the app does not send them)"}` })}`;
    }),
    panel("engagement", [read("engagement"), trends], ({ current: e, previous: ep }, { series: s }) => `
  ${section("Engagement", "Meaningful activity only")}
  <div class="grid kpis">
    ${kpi({ label: "Active people", value: e.active, meta: delta(e.active, ep.active) })}
    ${e.active ? kpi({ label: "Returning rate", display: pct(e.returning, e.active), meta: `<span class="muted">${n(e.returning)} of ${n(e.active)} were active before · previous ${pct(ep.returning, ep.active)}</span>` }) : kpi({ label: "Returning rate", state: "insufficient", meta: "Nobody was active in this period." })}
    ${e.active ? kpi({ label: "Actions per active person", display: (e.actions / e.active).toFixed(1), meta: `<span class="muted">${n(e.actions)} actions · previous ${ep.active ? (ep.actions / ep.active).toFixed(1) : "—"}</span>` }) : kpi({ label: "Actions per active person", state: "insufficient", meta: "Nobody was active in this period." })}
    ${e.active ? kpi({ label: "Active days per person", display: String(e.active_days_avg), meta: `<span class="muted">average days with activity in the period</span>` }) : kpi({ label: "Active days per person", state: "insufficient", meta: "Nobody was active in this period." })}
  </div>
  <div class="grid cols-2" style="margin-top:12px">
    ${card("User activity trends", "DAU, WAU and MAU", chart(s, [{ key: "dau", label: "DAU", color: S1 }, { key: "wau", label: "WAU", color: S2 }, { key: "mau", label: "MAU", color: S3 }], { ytitle: "People", zeroText: "Nobody was active in this period." }))}
    ${card("Meaningful actions by kind", "What people did in the period", hbars(Object.entries(e.by_kind).sort((a, b) => b[1] - a[1]).map(([k, c]) => ({ label: kinds[k] || k, value: c }))), { foot: "Sessions and page views are not instrumented: Doctine does not record visits." })}
  </div>`),
    panel("adoption", [read("adoption")], ({ adoption: ad, trend: tr, cohorts: ret }) => `
  ${section("Feature adoption", `Of ${n(ad.accounts)} accounts (all are eligible). App-measured features say “Not measured” until measurements arrive.`)}
  <div class="grid cols-2">
    ${card("Adoption by feature", "People who have ever used each feature", hbars(ad.features.map((x) => ({ label: x.label, value: x.ever, unmeasured: !x.measured })), { total: ad.accounts }))}
    ${card("Historical adoption", "Cumulative people using each database-backed feature, by week", chart(tr, [{ key: "record", label: "Health records", color: S1 }, { key: "file", label: "Document upload", color: S2 }, { key: "profile", label: "Health profile", color: S3 }, { key: "dose", label: "Dose tracking", color: "#7a5af8" }], { xkey: "week", xlabel: "Week of", tipTitle: (r) => "Week of " + dayLabel(r.week), ytitle: "People", zeroText: "No feature has been used yet." }))}
  </div>
  <div class="card" style="margin-top:12px"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Feature</th><th class="num">People, ever</th><th class="num">Share of eligible</th><th class="num">Used in period</th><th>Source</th></tr></thead><tbody>
    ${ad.features.map((x) => `<tr><td>${esc(x.label)}</td>${x.measured ? `<td class="num">${n(x.ever)}</td><td class="num">${pct(x.ever, ad.accounts)}</td><td class="num">${n(x.period)}</td>` : `<td class="num" colspan="3"><span class="st none">Not measured</span></td>`}<td class="muted">${x.source === "event" ? "App measurement (opt-in)" : "Database"}</td></tr>`).join("")}</tbody></table></div></div>
  ${section("Retention", "Weekly sign-up cohorts (IST weeks starting Monday)")}
  ${card("Cohort retention", "Share of each week's new accounts with meaningful activity between day N and day N+7 after sign-up. Cells stay empty until the cohort is old enough.",
    ret.length ? `<div class="tbl-wrap" style="border:1px solid var(--line);border-radius:6px"><table class="heat"><thead><tr><th>Week of</th><th class="num">People</th><th>Day 1</th><th>Day 7</th><th>Day 30</th></tr></thead><tbody>${ret.map((r) => `<tr><td>${esc(dayLabel(r.week))}</td><td class="num">${n(r.size)}</td>${["d1", "d7", "d30"].map((k) => { const el = r[k + "_eligible"], c = r[k]; if (!el) return `<td class="muted">not old enough</td>`; return `<td style="background:rgba(42,98,184,${(0.06 + (c / el) * 0.5).toFixed(2)})"><b>${pct(c, el)}</b><div class="muted" style="font-size:11px">${n(c)} of ${n(el)}</div></td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`
      : stateBox("insufficient", "No sign-ups in the last 8 weeks."))}`),
  ]);
};

/* Reports */
VIEWS.reports = async (v, seq) => {
  const p = periodRange();
  const [st, hist] = await Promise.all([api("settings_status"), api("exports").catch(() => [])]);
  if (stale(seq)) return;
  const need = { growth: "analytics.view", engagement: "analytics.view", funnel: "analytics.view", adoption: "analytics.view", documents: "documents.view", storage: "dashboard.view", availability: "health.view", errors: "health.view", admin_activity: "audit.view", users: "users.view" };
  const list = st.reports.filter((r) => can(need[r.key] || "reports.export"));
  v.innerHTML = `<p class="lead">Reports cover <b>${esc(p.label.toLowerCase())}</b> (change it above) and compare with the previous period of the same length. They are built on the server, contain no health information, and every download is recorded in the audit log.</p>
  <div class="grid cols-3">${list.map((r) => `<section class="card" style="display:flex;flex-direction:column"><div class="card-h"><div><h3>${esc(r.title)}</h3><p>${esc(r.description)}</p></div></div>
    <div class="card-b" style="margin-top:auto"><div class="row"><button class="btn sm" data-r="${r.key}" data-f="csv">${ic("download")} CSV</button><button class="btn sm primary" data-r="${r.key}" data-f="pdf">${ic("download")} PDF</button></div></div></section>`).join("")}</div>
  ${section("Export history", "The latest 50 exports by anyone on the team")}
  <div class="card">${hist.length ? `<div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>When</th><th>Report</th><th>Format</th><th>Period</th><th>By</th><th>Outcome</th></tr></thead><tbody>${hist.map((h) => `<tr><td>${dt(h.at)}</td><td>${esc((st.reports.find((r) => r.key === h.report) || {}).title || h.report)}</td><td class="mono">${esc(h.format)}</td><td class="muted">${h.from ? dt(h.from, false) + " – " + dt(h.to, false) : "—"}</td><td>${esc(h.by || "")}</td><td>${h.outcome === "ok" ? `<span class="st good">Delivered</span>` : `<span class="st bad">Failed</span>`}</td></tr>`).join("")}</tbody></table></div>` : `<div class="card-b">${none("No reports have been exported yet.", "No exports yet")}</div>`}</div>`;
  $$("[data-r]", v).forEach((b) => b.onclick = async () => {
    b.disabled = true; const t = b.innerHTML; b.textContent = "Preparing…";
    try { await download("report", { report: b.dataset.r, format: b.dataset.f, ...p }, `doctine-${b.dataset.r}.${b.dataset.f}`); toast("Downloaded. The export was recorded."); if (A.route === "reports") reloadView("reports", v); }
    catch (e) { toast(ERR[e.code] || "The report could not be made.", true); } finally { b.disabled = false; b.innerHTML = t; }
  });
};

/* Health profile analytics: platform-wide completion, section by section, from the same calculation as the account panel. */
const PSEC_COLOR = "#2a62b8";
VIEWS.profile = async (v, seq) => {
  const p = periodRange(), win = ls.get("pinactive", 14);
  const [a, s] = await Promise.all([api("profile_analytics", { ...p, inactive_days: win }), api("series", p)]);
  if (stale(seq)) return;
  const secs = a.sections || [], started = (k) => (secs.find((x) => x.key === k) || {}).started || 0;
  const OPEN_KEY = { personal: "personal", body: "body", history: "history", medicines: "meds", allergies: "allergy", devices: "allergy", family: "family" };
  const funnel = a.started ? `<div class="funnel">${secs.map((x, i) => `<div class="step"><div><b>${esc(x.label)}</b><div class="muted">${pct(x.started, a.started)} of people who started their profile${x.stopped_here ? ` · <span class="drop">${n(x.stopped_here)} stopped here</span>` : ""}</div></div><div class="fb"><div style="width:${(x.started / Math.max(1, a.started)) * 100}%"></div></div><div style="text-align:right">${n(x.started)} started · ${n(x.completed)} complete</div></div>`).join("")}</div>`
    : none("Nobody has saved anything in their health profile yet.", "No profiles started");
  v.innerHTML = `${section("Health profile", `Completion is worked out from what each person saved, never from page visits. Successful saves are recorded from ${dt(a.tracking_since)}; earlier saves count towards completion but not in the charts over time.`)}
  <div class="grid kpis">
    ${kpi({ label: "Registered accounts", value: a.users_total, id: "pa-total" })}
    ${kpi({ label: "Started their profile", value: a.started, meta: `<span class="muted">${pct(a.started, a.users_total)} of accounts</span>`, id: "pa-started" })}
    ${kpi({ label: "Completed their profile", value: a.completed, meta: `<span class="muted">all seven sections · ${pct(a.completed, a.users_total)}</span>`, id: "pa-completed" })}
    ${kpi({ label: "Average completion", display: `${a.avg_pct}%`, meta: `<span class="muted">across every account, including 0%</span>`, id: "pa-avg" })}
  </div>
  <div class="grid cols-2" style="margin-top:12px">
    ${card("Completion distribution", "Accounts by overall health profile completion, now", hbars((a.distribution || []).map((d) => ({ label: d.label, value: d.n })), { total: a.users_total }))}
    ${card("Completion by section", "Accounts that completed each section, now", hbars(secs.map((x) => ({ label: x.label, value: x.completed })), { total: a.users_total }), { foot: secs.map((x) => `${esc(x.label)}: average ${x.avg_pct}%`).join(" · ") })}
  </div>
  ${section("Where people stop", `Of the people who started their profile, how many started each section. “Stopped here” counts people whose first incomplete section this is and who have had no meaningful activity for ${n(a.inactive_days)} days.`)}
  ${card("Section funnel", `Started = something saved or answered in the section. Inactivity window: ${n(a.inactive_days)} days.`, funnel, { right: `<label class="sr" for="pwin">Inactivity window</label><select id="pwin">${[7, 14, 30, 60, 90].map((d) => `<option value="${d}" ${+win === d ? "selected" : ""}>${d} days</option>`).join("")}</select>`,
     foot: `${n(a.stopped_total)} people stopped part-way (inactive for ${n(a.inactive_days)}+ days) · ${n(a.returned_after_save)} came back to Doctine after their last profile save.` })}
  <div class="card" style="margin-top:12px"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Section</th><th class="num">Started</th><th class="num">Completed</th><th class="num">Average</th><th class="num">Stopped here</th><th class="num">Saved in period</th><th class="num">Opened in period <span class="muted">(measured)</span></th></tr></thead><tbody>
    ${secs.map((x) => `<tr><td>${esc(x.label)}</td><td class="num">${n(x.started)}</td><td class="num">${n(x.completed)}</td><td class="num">${x.avg_pct}%</td><td class="num">${n(x.stopped_here)}</td><td class="num">${n((a.saves_by_section || {})[x.key] || 0)}</td><td class="num">${(a.opened_by_section || {})[OPEN_KEY[x.key]] != null ? n(a.opened_by_section[OPEN_KEY[x.key]]) : `<span class="muted">0</span>`}</td></tr>`).join("")}
  </tbody></table></div><p class="hint" style="padding:8px 12px">“Opened” is known only for people who allowed product measurements (${n(a.measured_people)} in this period), so it is shown apart from saves and never counted as completion. Allergies and medical devices share one section in the app.</p></div>
  ${section("Over time", "From recorded saves")}
  <div class="grid cols-2">
    ${card("Profile saves by day", "People who saved any section, and people saving for the first time", chart(a.saves_by_day || [], [{ key: "people", label: "People saving", color: S1, type: "bar" }, { key: "started", label: "First save (profile started)", color: S3 }], { ytitle: "People", zeroText: "No profile saves were recorded in this period." }))}
    ${card("Activity and engagement", "Daily active people (any meaningful action) and profile savers", chart((s || []).map((r) => ({ ...r, savers: ((a.saves_by_day || []).find((x) => String(x.day).slice(0, 10) === String(r.day).slice(0, 10)) || {}).people || 0 })), [{ key: "dau", label: "Daily active people", color: S2 }, { key: "savers", label: "Saved their profile", color: S1 }], { ytitle: "People", zeroText: "Nobody was active in this period." }))}
  </div>
  <p class="hint" style="margin-top:12px">Counts and percentages only. No profile answer reaches the console. Sample-data visits are never stored, so they never appear here.</p>`;
  const w = $("#pwin"); if (w) w.onchange = () => { ls.set("pinactive", +w.value); reloadView("profile", v); };
};

/* Users */
// Health profile completion: worked out in the database from what the person saved, section by section. The console gets
// field names and states (completed / not answered / pending / not applicable), counts and times, never an answer.
const FSTATE = { completed: ["Completed", "good"], not_answered: ["Not answered", "none"], pending: ["Said yes, nothing added yet", "warn"], not_applicable: ["Not applicable", "info"] };
const SSTATE = { complete: ["Complete", "good"], in_progress: ["In progress", "warn"], not_started: ["Not started", "none"] };
const ANSWER = { declared: "Allergies added", declared_older_note: "Allergies noted (older free-text note)", no_known: "No known allergies", not_assessed: "Never been checked", prefer_not: "Prefer not to say", pending: "Said yes, none added yet", unanswered: "Not answered", none: "Uses no medical devices", not_sure: "Not sure" };
const EVENT_SEC = { profile: "Health profile", personal: "Personal information", body: "Body & lifestyle", history: "Medical history", medicines: "Medicines", allergies: "Allergies", devices: "Medical devices", family: "Family history" };
const EVENT_ACT = { created: "created", saved: "saved", answered: "question answered", entry_added: "entry added", entry_updated: "entry changed", entry_removed: "entry removed" };
const profileTone = (p) => (p >= 100 ? "" : p >= 50 ? "warn" : "bad");
function profileCell(pct, filled) {
  if (!Number.isFinite(+pct)) return `<td><span class="muted">—</span></td>`;
  const p = Math.max(0, Math.min(100, Math.round(+pct)));
  return `<td><div class="pcell" title="Health profile ${p}% complete (average of the seven sections)"><div class="meter ${profileTone(p)}" role="img" aria-label="Profile ${p}% complete"><div style="width:${p}%"></div></div><span>${p}%</span></div></td>`;
}
const COLS = [["id", "Account ID"], ["name", "User"], ["email", "Email"], ["status", "Account status"], ["created_at", "Joined"], ["last_activity", "Last active"], ["profile", "Health profile"], ["sections", "Sections complete"], ["incomplete", "Sections incomplete"], ["records", "Records"], ["files", "Documents"], ["medicines", "Medicines"], ["verified", "Email verification"], ["last_sign_in_at", "Last sign-in"], ["role", "Role"]];
const UQ = { q: "", status: "", sort: "created_desc", page: 1, size: ls.get("usize", 25), reg_from: "", reg_to: "", cols: ls.get("ucols.v4", ["name", "email", "status", "created_at", "last_activity", "profile", "sections", "incomplete", "records", "files", "medicines"]) };
const USTATUS = [["", "All accounts"], ["profile_not_started", "Profile not started"], ["profile_lt25", "Profile below 25%"], ["profile_25_49", "Profile 25–49%"], ["profile_50_74", "Profile 50–74%"], ["profile_75_99", "Profile 75–99%"], ["profile_complete", "Profile 100% complete"], ["profile_incomplete", "Profile incomplete"],
  ["recently_active", "Recently active (7 days)"], ["inactive", "Inactive (30 days or more)"], ["active", "Account active"], ["suspended", "Suspended"], ["verified", "Email verified"], ["unverified", "Email not verified"], ["admins", "Admin team"]];
VIEWS.users = async (v, seq) => {
  const args = { q: UQ.q, status: UQ.status, sort: UQ.sort, page: UQ.page, size: UQ.size, reg_from: UQ.reg_from ? new Date(UQ.reg_from + "T00:00:00+05:30").toISOString() : null, reg_to: UQ.reg_to ? new Date(Date.parse(UQ.reg_to + "T00:00:00+05:30") + DAY).toISOString() : null };
  const d = await api("users", args);
  if (stale(seq)) return;
  const pages = Math.max(1, Math.ceil((d.total || 0) / (d.size || UQ.size || 25))), on = (c) => UQ.cols.includes(c);
  if (UQ.page > pages) { UQ.page = pages; return reloadView("users", v); }
  const sortBtn = (label, asc, desc) => `<button data-sort="${UQ.sort === desc ? asc : desc}" aria-label="Sort by ${label}">${label}${UQ.sort === desc ? " ▼" : UQ.sort === asc ? " ▲" : ""}</button>`;
  const cell = { id: (u) => `<td class="mono" title="${esc(u.id)}">${esc(u.id.slice(0, 8))}</td>`, name: (u) => `<td>${u.name ? esc(u.name) : `<span class="muted">Not given</span>`}</td>`, email: (u) => `<td>${esc(u.email || "(no email)")}</td>`, profile: (u) => profileCell(u.profile_pct, u.sections_done), sections: (u) => `<td class="num">${u.sections_total ? `${n(u.sections_done)}/${n(u.sections_total)}` : "—"}</td>`, incomplete: (u) => `<td class="num">${u.sections_total ? n(u.sections_incomplete) : "—"}</td>`, medicines: (u) => `<td class="num">${n(u.medicines)}</td>`, created_at: (u) => `<td>${dt(u.created_at, false)}</td>`,
    verified: (u) => `<td>${u.email_confirmed_at ? `<span class="st good">Verified</span>` : `<span class="st warn">Not verified</span>`}</td>`, last_sign_in_at: (u) => `<td>${u.last_sign_in_at ? ago(u.last_sign_in_at) : `<span class="muted">Never</span>`}</td>`,
    last_activity: (u) => `<td>${u.last_activity ? ago(u.last_activity) : `<span class="muted">None yet</span>`}</td>`, records: (u) => `<td class="num">${n(u.records)}</td>`, files: (u) => `<td class="num">${n(u.files)}</td>`,
    status: (u) => `<td>${u.suspended ? `<span class="st bad">Suspended</span>` : `<span class="st good">Active</span>`}</td>`, role: (u) => `<td>${u.admin_role ? titleBadge(u.admin_role) : `<span class="muted">Member</span>`}</td>` };
  const head = { id: "<th>Account ID</th>", name: `<th>${sortBtn("User", "name", "name")}</th>`, email: `<th>${sortBtn("Email", "email", "email")}</th>`, profile: `<th>${sortBtn("Health profile", "profile_asc", "profile_desc")}</th>`, sections: `<th class="num">${sortBtn("Sections", "sections_asc", "sections_desc")}</th>`, incomplete: '<th class="num">Incomplete</th>', medicines: `<th class="num">${sortBtn("Medicines", "medicines_desc", "medicines_desc")}</th>`, created_at: `<th>${sortBtn("Joined", "created_asc", "created_desc")}</th>`, verified: "<th>Email verification</th>", last_sign_in_at: "<th>Last sign-in</th>",
    last_activity: `<th>${sortBtn("Last active", "activity_asc", "activity_desc")}</th>`, records: `<th class="num">${sortBtn("Records", "records_desc", "records_desc")}</th>`, files: `<th class="num">${sortBtn("Documents", "files_desc", "files_desc")}</th>`, status: "<th>Account status</th>", role: "<th>Role</th>" };
  const filtered = UQ.q || UQ.status || UQ.reg_from || UQ.reg_to;
  v.innerHTML = `<div class="card">
    <form class="toolbar" id="uf" role="search">
      <label class="sr" for="uq">Search by name, email or account ID</label><input id="uq" type="search" placeholder="Search name, email or account ID" value="${esc(UQ.q)}" style="min-width:min(240px,100%)">
      <label class="sr" for="us">Status</label><select id="us">${USTATUS.map(([k, t]) => `<option value="${k}" ${UQ.status === k ? "selected" : ""}>${t}</option>`).join("")}</select>
      <span class="muted" style="font-size:12px">Registered</span><label class="sr" for="urf">Registered from</label><input type="date" id="urf" value="${esc(UQ.reg_from)}"><label class="sr" for="urt">Registered to</label><input type="date" id="urt" value="${esc(UQ.reg_to)}">
      <button class="btn primary sm">Apply</button>${filtered ? `<button class="btn ghost sm" type="button" id="uclear">Clear</button>` : ""}
      <span class="spacer"></span>
      <div style="position:relative"><button class="btn sm" type="button" id="ucols" aria-expanded="false">${ic("columns")} Columns</button></div>
      ${can("reports.export") ? `<button class="btn sm" type="button" id="ucsv">${ic("download")} CSV</button>` : ""}
    </form>
    <div class="tbl-wrap"><table><thead><tr>${COLS.filter(([k]) => on(k)).map(([k]) => head[k]).join("")}</tr></thead><tbody>
      ${d.rows.length ? d.rows.map((u) => `<tr class="click" data-id="${esc(u.id)}" tabindex="0">${COLS.filter(([k]) => on(k)).map(([k]) => cell[k](u)).join("")}</tr>`).join("") : `<tr><td colspan="${UQ.cols.length}">${none(filtered ? "No accounts match these filters." : "There are no accounts yet.", "No matches")}</td></tr>`}
    </tbody></table></div>
    <div class="pager"><span>${n(d.total)} account${d.total === 1 ? "" : "s"}</span><span class="spacer"></span><label for="usz">Rows per page</label><select id="usz">${[10, 25, 50, 100].map((k) => `<option ${UQ.size == k ? "selected" : ""}>${k}</option>`).join("")}</select>
      <button class="btn sm" id="pp" ${UQ.page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${UQ.page} of ${pages}</span><button class="btn sm" id="pn" ${UQ.page >= pages ? "disabled" : ""}>Next</button></div>
  </div>
  <p class="hint" style="margin-top:10px">Health profile % is the average of seven sections, worked out from what each person saved. The console shows completion only: health records, answers, files and messages are never shown here.</p>`;
  const again = () => reloadView("users", v);
  $("#uf").onsubmit = (e) => { e.preventDefault(); Object.assign(UQ, { q: $("#uq").value.trim(), status: $("#us").value, reg_from: $("#urf").value, reg_to: $("#urt").value, page: 1 }); again(); };
  const cl = $("#uclear"); if (cl) cl.onclick = () => { Object.assign(UQ, { q: "", status: "", reg_from: "", reg_to: "", page: 1 }); again(); };
  $$("[data-sort]", v).forEach((b) => b.onclick = () => { UQ.sort = b.dataset.sort; UQ.page = 1; again(); });
  $("#usz").onchange = (e) => { UQ.size = +e.target.value; ls.set("usize", UQ.size); UQ.page = 1; again(); };
  $("#pp").onclick = () => { UQ.page--; again(); }; $("#pn").onclick = () => { UQ.page++; again(); };
  $$("tr.click", v).forEach((tr) => { tr.onclick = () => openUser(tr.dataset.id); tr.onkeydown = activateRow; });
  $("#ucols").onclick = (e) => popover(e.currentTarget, `<h4>Show columns</h4>${COLS.map(([k, t]) => `<label style="display:flex;gap:8px;padding:6px 8px;cursor:pointer"><input type="checkbox" data-col="${k}" ${on(k) ? "checked" : ""}> ${t}</label>`).join("")}`, (pop) => {
    $$("[data-col]", pop).forEach((c) => c.onchange = () => { UQ.cols = $$("[data-col]", pop).filter((x) => x.checked).map((x) => x.dataset.col); if (!UQ.cols.length) UQ.cols = ["email"]; ls.set("ucols.v4", UQ.cols); closePop(); again(); });
  });
  const csvB = $("#ucsv"); if (csvB) csvB.onclick = async () => {
    const r = args.reg_from && args.reg_to ? { from: args.reg_from, to: args.reg_to } : { from: new Date(Date.now() - 399 * DAY).toISOString(), to: new Date().toISOString() };
    try { await download("report", { report: "users", format: "csv", ...r }, "doctine-users.csv"); toast(`Account list downloaded (${args.reg_from ? "registration dates as filtered" : "registered in the last 400 days"}). The export was recorded.`); } catch (e) { toast(ERR[e.code] || "Export failed.", true); }
  };
};
// Lock only the current editor. Keep previously disabled permission controls disabled.
// Opening a drawer focuses its Close button. Consume Enter before focus moves.
function activateRow(event) {
  if (event.key !== "Enter" || event.target !== event.currentTarget) return;
  event.preventDefault();
  if (!event.repeat) event.currentTarget.click();
}
function singleSave(root, handler) {
  return async (event) => {
    event.preventDefault();
    if (root.hasAttribute("aria-busy")) return;
    root.setAttribute("aria-busy", "true");
    const enabled = $$("button:enabled,input:enabled,select:enabled,textarea:enabled", root);
    enabled.forEach((el) => { el.disabled = true; });
    try { await handler(event); }
    finally {
      root.removeAttribute("aria-busy");
      enabled.forEach((el) => { el.disabled = false; });
    }
  };
}
function showEditor(d) {
  d.addEventListener("close", () => d.remove(), { once: true });
  document.body.appendChild(d);
  d.showModal();
}
function closeDrawer() { $$(".drawer,.scrim").forEach((e) => e.remove()); }
function drawer(title, sub = "") {
  closeDrawer();
  const sc = document.createElement("div"); sc.className = "scrim"; sc.onclick = closeDrawer;
  const dr = document.createElement("aside"); dr.className = "drawer"; dr.setAttribute("role", "dialog"); dr.setAttribute("aria-modal", "true"); dr.setAttribute("aria-label", title);
  dr.innerHTML = `<div class="drawer-h"><div style="flex:1;min-width:0"><h3>${esc(title)}</h3>${sub ? `<div class="muted">${sub}</div>` : ""}</div><button class="iconbtn" id="dx" aria-label="Close">${ic("x")}</button></div><div class="drawer-b">${skel(160)}</div>`;
  document.body.append(sc, dr);
  dr.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
  $("#dx", dr).onclick = closeDrawer; $("#dx", dr).focus();
  return { el: dr, body: $(".drawer-b", dr), head: $(".drawer-h h3", dr) };
}
async function openUser(id) {
  const D = drawer("Account");
  let u; try { u = await api("user", { id }); } catch (e) { D.body.innerHTML = `<div class="callout bad">${errText(e)}</div>`; return; }
  if (!u) { D.body.innerHTML = stateBox("unavailable", "Account not found."); return; }
  D.head.textContent = u.name ? `${u.name} · ${u.email || "(no email)"}` : u.email || "(no email)";
  const g = u.usage, ad = u.adoption || {};
  const chip = (ok, label) => `<span class="chip ${ok ? "yes" : "no"}">${ok ? "✓" : "–"} ${label}</span>`;
  const ps = u.profile_sections, feats = u.features || [], opened = u.profile_opened || {};
  const ageDays = Math.floor((Date.now() - Date.parse(u.created_at)) / DAY);
  const methods = (u.sign_in_methods || []).map((m) => ({ email: "Email and password", google: "Google" })[m] || m).join(", ") || "—";
  const stateChip = (st) => { const [t, c] = FSTATE[st] || [st, "none"]; return `<span class="st ${c}">${esc(t)}</span>`; };
  const OPEN_KEY = { personal: "personal", body: "body", history: "history", medicines: "meds", allergies: "allergy", devices: "allergy", family: "family" };
  const secHtml = (x) => { const [st, sc] = SSTATE[x.status] || ["", "none"];
    const head = x.key === "allergies" || x.key === "devices" ? `${esc(ANSWER[x.answer] || x.answer)}` : `${n(x.completed)}/${n(x.applicable)} — ${n(x.pct)}%`;
    const extra = [x.entries != null ? `${n(x.entries)} entr${x.entries === 1 ? "y" : "ies"}` : "", x.current != null ? `${n(x.current)} current, ${n(x.stopped)} stopped` : "", x.pending ? `${n(x.pending)} pending` : ""].filter(Boolean).join(" · ");
    const op = opened[OPEN_KEY[x.key]];
    return `<details class="psec" data-sec="${esc(x.key)}"><summary><span class="psl">${esc(x.label)}</span><span class="psv">${head}</span><span class="st ${sc}">${st}</span><div class="meter ${profileTone(x.pct)}" aria-hidden="true"><div style="width:${Math.max(0, Math.min(100, +x.pct || 0))}%"></div></div></summary>
      <dl class="dl"><dt>Applicable fields</dt><dd>${n(x.applicable)}</dd><dt>Completed</dt><dd>${n(x.completed)}</dd><dt>Incomplete</dt><dd>${n(x.incomplete)}${x.pending ? ` <span class="muted">(${n(x.pending)} said yes but added nothing yet)</span>` : ""}</dd><dt>Not applicable</dt><dd>${n(x.not_applicable)}</dd>
        ${extra ? `<dt>Entries</dt><dd>${extra}</dd>` : ""}<dt>Last updated</dt><dd>${x.updated_at ? `${dt(x.updated_at)}${x.updated_source === "before_tracking" ? ` <span class="muted">(saved before tracking began, ${dt(ps.tracking_since, false)})</span>` : ""}` : `<span class="muted">Never saved</span>`}</dd>
        <dt>Last opened</dt><dd>${op ? dt(op) : `<span class="muted">${op === undefined ? "Not recorded (measurements off or never opened)" : "—"}</span>`}</dd></dl>
      <ul class="pfields">${x.fields.map((f) => `<li class="${f.counted ? "" : "opt"}"><span>${esc(f.label)}${f.counted ? "" : ` <span class="muted">· optional, not counted</span>`}</span>${stateChip(f.state)}</li>`).join("")}</ul></details>`; };
  const actLine = (e) => `<li><b>${esc(EVENT_SEC[e.section] || e.section)}</b> · ${esc(EVENT_ACT[e.action] || e.action)}<div class="muted">${dt(e.at)}</div></li>`;
  const FST = { not_started: ["Not started", "none"], used: ["Used", "info"], active: ["Actively used", "good"] };
  D.body.innerHTML = `<div class="row" style="margin-bottom:12px">${u.suspended ? `<span class="st bad">Suspended</span>` : `<span class="st good">Active</span>`}${u.admin_role ? titleBadge(u.admin_role) : ""}<span class="mono muted">${esc(u.id)}</span></div>
    <h4>Account overview</h4><dl class="dl"><dt>Name</dt><dd>${u.name ? esc(u.name) : `<span class="muted">Not given at sign-up</span>`}</dd><dt>Email</dt><dd>${esc(u.email || "—")}</dd>
      <dt>Account created</dt><dd>${dt(u.created_at)} <span class="muted">(${ageDays < 1 ? "today" : n(ageDays) + " day" + (ageDays === 1 ? "" : "s") + " ago"})</span></dd><dt>Account status</dt><dd>${u.suspended ? "Suspended" : "Active"} · ${u.email_confirmed_at ? "email confirmed " + dt(u.email_confirmed_at, false) : "email not confirmed"}</dd>
      <dt>Last sign-in</dt><dd>${u.last_sign_in_at ? dt(u.last_sign_in_at) : "Never"}</dd><dt>Sign-in method</dt><dd>${esc(methods)}</dd><dt>Two-step sign-in</dt><dd>${u.mfa ? "On" : "Off"}</dd>
      <dt>First meaningful activity</dt><dd>${dt(u.first_activity)}</dd><dt>Last meaningful activity</dt><dd>${u.usage.last_activity ? dt(u.usage.last_activity) : "None yet"}</dd></dl>
    ${ps ? `<h4>Health profile</h4><div class="pbig"><div><b>${n(ps.pct)}%</b> complete</div><div class="muted">${n(ps.sections_done)} of ${n(ps.sections_total)} sections complete · ${n(ps.sections_started)} started${ps.last_saved ? ` · last saved ${ago(ps.last_saved)}` : ""}</div><div class="meter ${profileTone(ps.pct)}" role="img" aria-label="Health profile ${n(ps.pct)}% complete"><div style="width:${Math.max(0, Math.min(100, +ps.pct || 0))}%"></div></div></div>
      <div class="psecs">${ps.sections.map(secHtml).join("")}</div>
      <p class="hint">Shows field names and whether each was answered, never what was entered. Overall % is the average of the seven sections; explicit answers such as “No” or “No known allergies” count as answered, an unanswered question never does.</p>
      <h4>Health profile activity</h4>${u.profile_activity && u.profile_activity.length ? `<ul class="timeline">${u.profile_activity.map(actLine).join("")}</ul>` : `<p class="hint">No profile saves recorded yet.</p>`}
      <p class="hint">Successful saves are recorded from ${dt(ps.tracking_since)}. Anything saved before then shows only as “saved before tracking began” above, never as invented history.</p>` : ""}
    <h4>Usage summary (counts only)</h4><dl class="dl"><dt>Health records</dt><dd>${n(u.usage.records)} ${Object.keys(u.usage.records_by_source || {}).length ? `<span class="muted">(${Object.entries(u.usage.records_by_source).map(([k, c]) => esc(k) + " " + n(c)).join(", ")})</span>` : ""}</dd><dt>Documents stored</dt><dd>${n(u.usage.files)}</dd><dt>Storage used</dt><dd>${bytes(u.usage.file_bytes)}</dd>
      <dt>Medicines</dt><dd>${n(u.usage.medicines)}</dd><dt>Medical history entries</dt><dd>${n(u.usage.history_entries)}</dd><dt>Health readings</dt><dd>${n(u.usage.readings)}</dd><dt>Doses recorded</dt><dd>${n(u.usage.doses_recorded)}</dd>
      <dt>Active days, last 30</dt><dd>${n(u.usage.active_days_30)}</dd><dt>Failed uploads, last 30 days</dt><dd>${n(u.uploads.failed_30d)} <span class="muted">· failed readings ${n(u.uploads.processing_failed_30d)}</span></dd><dt>Last activity</dt><dd>${u.usage.last_activity ? dt(u.usage.last_activity) : "None yet"}</dd></dl>
    <h4>Feature adoption</h4>${feats.length ? `<div class="tbl-wrap"><table class="feat"><thead><tr><th>Feature</th><th>Status</th><th>Last used</th><th class="num">Days used, last 30</th></tr></thead><tbody>${feats.map((f) => { const [t, c] = FST[f.state] || ["", "none"];
      return `<tr><td>${esc(f.label)}${f.measured ? "" : ` <span class="muted">· measurement</span>`}</td><td><span class="st ${c}">${t}</span></td><td>${f.last ? dt(f.last) : "—"}</td><td class="num">${n(f.days_30)}</td></tr>`; }).join("")}</tbody></table></div>
      <p class="hint">“Used” means the feature was actually used (a record saved, a dose recorded…), not that a page was opened. “Actively used” means used on 2 or more days in the last 30. Search and export are known only for people who allowed measurements.</p>` : ""}
    <h4>Actions</h4><div class="row">
      ${can("users.reset_password") ? `<button class="btn sm" data-act="reset">Send password reset</button>` : ""}
      ${can("users.suspend") ? `<button class="btn sm" data-act="revoke">Sign out everywhere</button>${u.suspended ? `<button class="btn sm" data-act="restore">Restore account</button>` : `<button class="btn sm danger" data-act="suspend">Suspend account</button>`}` : ""}
      ${!can("users.reset_password") && !can("users.suspend") ? `<span class="muted">Your permissions show this account but do not act on it.</span>` : ""}</div>
    ${u.notes ? `<h4>Support notes</h4><form id="nf"><label class="sr" for="nt">New note</label><textarea id="nt" maxlength="1000" placeholder="A note for the team. Never write health details here."></textarea><div class="row" style="margin-top:6px"><button class="btn sm">Add note</button></div></form>
      ${u.notes.length ? u.notes.map((x) => `<div class="card" style="margin-top:8px;padding:10px 12px;box-shadow:none"><div class="muted">${dt(x.at)} · ${esc(x.author || "")}</div><div>${esc(x.body)}</div></div>`).join("") : `<p class="hint">No notes yet.</p>`}` : ""}
    <h4>Security-related account events</h4>${u.admin_actions.length ? `<ul class="timeline">${u.admin_actions.map((x) => `<li><b class="mono">${esc(x.action)}</b> · ${esc(x.outcome)}<div class="muted">${dt(x.at)} · by ${esc(x.by || "unknown")}${x.reason ? " · “" + esc(x.reason) + "”" : ""}</div></li>`).join("")}</ul>` : `<p class="hint">No administrative actions on this account.</p>`}
    <p class="hint" style="margin-top:16px">Health records, files, values and messages are never shown here. Helping someone with their own records needs a separate, consent-based support process.</p>`;
  const acts = {
    reset: { t: "Send a password reset email?", d: `Supabase will email ${esc(u.email)} a link to choose a new password. You never see or set the password.`, a: "user_reset_password", ok: "Reset email sent.", reason: false },
    revoke: { t: "Sign this person out everywhere?", d: "Every session on every device ends. They can sign in again.", a: "user_revoke_sessions", ok: "Sessions ended.", reason: true },
    suspend: { t: "Suspend this account?", d: "They are signed out everywhere and cannot sign in until restored. Their records are kept. A current sign-in token can keep working for up to an hour for their own data, but cannot be renewed.", a: "user_suspend", ok: "Account suspended.", reason: true, danger: true },
    restore: { t: "Restore this account?", d: "They will be able to sign in again.", a: "user_restore", ok: "Account restored.", reason: true },
  };
  $$("[data-act]", D.body).forEach((b) => b.onclick = async () => {
    const c = acts[b.dataset.act]; const r = await confirmBox(c.t, c.d, { reason: c.reason, danger: c.danger, button: b.textContent });
    if (r === null) return;
    try {
      const out = await api(c.a, { id: u.id, reason: r });
      if (out && out.ok === false) toast(out.error === "admin_target_needs_founder" ? "Only the Founder can act on a leadership member's account, and nobody can act on the Founder's." : out.error === "not_on_yourself" ? "You cannot do this to your own account." : out.error === "email_rate_limited" ? "The email provider is limiting emails right now. Try again later." : "That did not complete (" + out.error + ").", true);
      else toast(c.ok);
      if (D.el.isConnected) openUser(u.id);
    } catch (e) { toast(ERR[e.code] || "That did not work. Please try again.", true); }
  });
  const nfm = $("#nf", D.body);
  if (nfm) nfm.onsubmit = singleSave(D.body, async () => { const t = $("#nt", D.body).value.trim(); if (!t) return; try { await api("user_note", { id: u.id, note: t }); toast("Note added."); if (D.el.isConnected) openUser(u.id); } catch { toast("The note was not saved.", true); } });
}
function confirmBox(title, desc, { reason = false, danger = false, button = "Confirm", extra = "", reasonLabel = "Reason (recorded in the audit log)", reasonHint = "Why, in a few words. No health details." } = {}) {
  return new Promise((res) => {
    const d = document.createElement("dialog");
    d.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3><p style="color:var(--ink-2);margin:0 0 6px">${desc}</p>${extra}
      ${reason ? `<label class="f" for="cr">${esc(reasonLabel)}</label><textarea id="cr" maxlength="500" placeholder="${esc(reasonHint)}"></textarea>` : ""}
      <p class="err" id="cerr" role="alert"></p>
      <p class="hint">Acting as ${esc(A.me.email)} (${esc(A.me.title || A.me.role)}).</p>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" value="cancel" type="button" id="cc">Cancel</button><button class="btn ${danger ? "danger solid" : "primary"}" value="ok" id="co">${esc(button)}</button></div></form>`;
    showEditor(d);
    const done = (val) => { d.close(); d.remove(); res(val); };
    $("#cc", d).onclick = () => done(null);
    d.addEventListener("cancel", (e) => { e.preventDefault(); done(null); });
    $("form", d).onsubmit = (e) => { e.preventDefault(); const r = reason ? $("#cr", d).value.trim() : ""; if (reason && !r) { $("#cerr", d).textContent = "Please give a reason."; return; } done(reason ? r : ""); };
  });
}

/* Documents */
let DPAGE = 1;
VIEWS.documents = async (v, seq) => {
  const p = periodRange();
  const [d, s] = await Promise.all([api("documents", { ...p, page: DPAGE, size: 25 }), can("analytics.view") ? api("series", p).catch(() => null) : null]);
  if (stale(seq)) return;
  const x = d.summary, ev = !!x.events_since, used = x.storage_limit ? (x.storage_bytes / x.storage_limit) * 100 : 0;
  const pages = Math.max(1, Math.ceil(d.total / 25));
  if (DPAGE > pages) { DPAGE = pages; return reloadView("documents", v); }
  const kv = (o, unit) => { const e = Object.entries(o || {}); return e.length ? hbars(e.sort((a, b) => b[1] - a[1]).map(([k, c]) => ({ label: k, value: c }))) : none(`No ${unit} in this period.`); };
  const rate = (ok, bad) => (ok + bad ? pct(ok, ok + bad) : null);
  const nm = (label) => kpi({ label, state: "not_measured", meta: "Opt-in app measurement; none received yet." });
  v.innerHTML = `<div class="callout" style="margin-bottom:14px">${ic("info")}<span>Technical metadata only. Titles, providers, values, extracted text and files are never shown. Accounts appear as pseudonymous codes.</span></div>
  <div class="grid kpis">
    ${kpi({ label: "Records created", value: x.records, meta: `<span class="muted">${n(x.records_total)} in total</span>` })}
    ${kpi({ label: "Files stored", value: x.files, meta: `<span class="muted">${n(x.files_total)} in total · ${bytes(x.bytes)} this period</span>` })}
    ${kpi({ label: "Storage used", display: bytes(x.storage_bytes), meta: `<span class="muted">${used.toFixed(used < 1 ? 2 : 1)}% of ${bytes(x.storage_limit)}</span>` })}
    ${kpi({ label: "Storage remaining", display: bytes(Math.max(0, x.storage_limit - x.storage_bytes)), meta: `<span class="muted">Supabase Free plan limit</span>` })}
    ${ev ? kpi({ label: "Successful uploads", value: x.upload_completed, meta: rate(x.upload_completed, x.upload_failed) ? `<span class="muted">${rate(x.upload_completed, x.upload_failed)} success rate</span>` : "" }) : nm("Successful uploads")}
    ${ev ? kpi({ label: "Failed uploads", value: x.upload_failed }) : nm("Failed uploads")}
    ${ev ? kpi({ label: "Successful PDF readings", value: x.pdf_completed, meta: x.processing_ms_avg ? `<span class="muted">average ${n(x.processing_ms_avg)} ms</span>` : "" }) : nm("Successful PDF readings")}
    ${ev ? kpi({ label: "Failed readings", value: x.processing_failed, meta: rate(x.processing_completed, x.processing_failed) ? `<span class="muted">${rate(x.processing_completed, x.processing_failed)} success rate</span>` : "" }) : nm("Failed readings")}
  </div>
  ${card("Storage capacity", `${bytes(x.storage_bytes)} of ${bytes(x.storage_limit)} used`, `<div class="meter ${used >= 95 ? "bad" : used >= 80 ? "warn" : ""}" role="meter" aria-valuenow="${used.toFixed(2)}" aria-valuemin="0" aria-valuemax="100" aria-label="Storage used"><div style="width:${Math.max(used, 0.4)}%"></div></div><p class="hint">Alerts open at 80% (warning) and 95% (critical).${used >= 80 ? " <b>Storage is getting full.</b>" : ""}</p>`, { style: "margin-top:12px" })}
  <div class="grid cols-2" style="margin-top:12px">
    ${s ? card("Uploads over time", "Files stored per day", chart(s, [{ key: "files", label: "Files stored", color: S1, type: "bar" }], { ytitle: "Files", zeroText: "No files were stored in this period." })) : ""}
    ${s ? card("Storage growth", "Total stored file size at the end of each day", chart(s, [{ key: "storage_total", label: "Stored", color: S1, type: "area" }], { yFmt: bytes, tipFmt: bytes, ytitle: "Size", zeroText: "No files are stored yet." })) : ""}
    ${card("File types", "Stored file formats in this period", kv(x.by_type, "files"))}
    ${card("Record categories", "The category chosen for each record in this period", kv(x.by_category, "records"))}
    ${card("Upload success and failure", "With failure codes", ev ? hbars([{ label: "Completed", value: x.upload_completed, color: S3 }, { label: "Failed", value: x.upload_failed, color: RED }, ...Object.entries(x.failure_reasons).map(([k, c]) => ({ label: "↳ " + k, value: c, color: S2 }))]) : stateBox("not_measured", "Upload outcomes come from in-app measurements, which start when people switch on Help improve Doctine."))}
    ${card("PDF reading success and failure", "With failure codes", ev ? hbars([{ label: "PDF read", value: x.pdf_completed, color: S3 }, { label: "Any reading failed", value: x.processing_failed, color: RED }, ...Object.entries(x.processing_reasons).map(([k, c]) => ({ label: "↳ " + k, value: c, color: S2 }))]) : stateBox("not_measured", "Reading outcomes come from in-app measurements, which start when people switch on Help improve Doctine."))}
  </div>
  ${section("Document operations", "Stored files and reported upload and reading events in the period, newest first")}
  <div class="card">${d.rows.length ? `<div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>When</th><th>Account</th><th>File type</th><th class="num">Size</th><th>Upload</th><th>Processing</th><th>Error code</th><th class="num">Duration</th></tr></thead><tbody>${d.rows.map((r) => `<tr><td>${dt(r.at)}</td><td class="mono">${esc(r.account)}</td><td>${esc(r.file_type || "—")}</td><td class="num">${r.bytes != null ? bytes(r.bytes) : "—"}</td><td>${r.upload_status ? `<span class="st ${r.upload_status === "failed" ? "bad" : "good"}">${esc(r.upload_status)}</span>` : "—"}</td><td>${r.processing_status ? `<span class="st ${r.processing_status === "failed" ? "bad" : "good"}">${esc(r.processing_status)}</span>` : `<span class="muted">—</span>`}</td><td class="mono">${esc(r.error_code || "—")}</td><td class="num">${r.ms != null ? n(r.ms) + " ms" : "—"}</td></tr>`).join("")}</tbody></table></div>
    <div class="pager"><span>${n(d.total)} rows</span><span class="spacer"></span><button class="btn sm" id="dp" ${DPAGE <= 1 ? "disabled" : ""}>Previous</button><span>Page ${DPAGE} of ${pages}</span><button class="btn sm" id="dn" ${DPAGE >= pages ? "disabled" : ""}>Next</button></div>` : `<div class="card-b">${none("No files were stored and no upload events were reported in this period.", "Nothing in this period")}</div>`}</div>`;
  const a = $("#dp"), b = $("#dn"); if (a) a.onclick = () => { DPAGE--; reloadView("documents", v); }; if (b) b.onclick = () => { DPAGE++; reloadView("documents", v); };
};

/* Platform health */
const AI_STATE = { not_configured: ["Not configured", "none", "No AI provider key is set on the server."], disabled_responding: ["Disabled by switch", "none", "Configured and responding, but the AI switch is off."], disabled_failing: ["Disabled · check failing", "warn", "The AI switch is off, and the provider check is failing."], responding: ["Operational", "good", "Configured, switched on and responding."], failing: ["Configured but failing", "bad", "Configured and switched on, but the provider check failed."] };
function serviceState(c, t) {
  if (!c) return ["Unknown", "none"];
  if (c.ok && c.ms > 3000) return ["Degraded", "warn"];
  if (!c.ok) return ["Down", "bad"];
  if (t && t.checks_24h && t.ok_24h < t.checks_24h) return ["Degraded", "warn"];
  return ["Operational", "good"];
}
VIEWS.health = async (v, seq) => {
  v.innerHTML = `<div class="row" style="margin-bottom:12px"><p class="lead" style="margin:0">Each check runs from the server when you open this page or press Re-check, and is added to the history. Nothing is shown as operational unless it was just checked.</p><span class="spacer"></span><button class="btn" id="rc">${ic("refresh")} Re-check now</button></div><div id="hc">${skel(160)}</div><div id="uh"></div>`;
  $("#rc").onclick = () => reloadView("health", v);
  const [h, u] = await Promise.all([api("health"), api("uptime", { days: 7 })]);
  if (stale(seq)) return;
  const T = Object.fromEntries(u.targets.map((t) => [t.target, t]));
  const dl = (rows) => `<dl class="dl" style="grid-template-columns:1fr auto;gap:5px 8px">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>`;
  const svc = ["app", "database", "auth", "storage"].map((k) => { const c = h.checks.find((x) => x.target === k), t = T[k] || {}; const [label, cls] = serviceState(c, t);
    return `<section class="card" data-service="${k}"><div class="card-h"><div style="flex:1"><h3>${esc(SERVICE[k])}</h3><p>Checked ${c ? ago(c.checked_at) : "—"}</p></div><span class="st ${cls}">${label}</span></div>
      <div class="card-b">${dl([["Response time", c ? n(c.ms) + " ms" : "—"], ["Last successful check", t.last_ok ? ago(t.last_ok) : "—"], ["Failures (7 days)", n(t.failures)], ["Uptime (7 days)", t.checks ? pct(t.ok, t.checks, 2) : "No checks"], ["Latest error", t.last_failure ? `<span class="mono">${esc(((t.last_failure.status || "") + " " + (t.last_failure.error || "")).trim() || "failed")}</span>` : "—"]])}</div></section>`; });
  const ai = AI_STATE[h.ai_state] || AI_STATE.not_configured, aiC = h.checks.find((x) => x.target === "ai"), aiT = T.ai || {};
  svc.push(`<section class="card" data-service="ai"><div class="card-h"><div style="flex:1"><h3>${esc(SERVICE.ai)}</h3><p>${esc(ai[2])}</p></div><span class="st ${ai[1]}">${esc(ai[0])}</span></div><div class="card-b">${dl([["Response time", aiC ? n(aiC.ms) + " ms" : "—"], ["Failures (7 days)", aiT.checks ? n(aiT.failures) : "—"], ["Latest error", aiC && !aiC.ok ? `<span class="mono">${esc(aiC.error || aiC.status || "failed")}</span>` : "—"]])}<p class="hint">The check lists models only. It never sends health data or an AI request, and the key is never shown.</p></div></section>`);
  const last = u.last_round, behind = last && Date.now() - Date.parse(last) > 45 * 60000;
  svc.push(`<section class="card" data-service="monitoring"><div class="card-h"><div style="flex:1"><h3>${esc(SERVICE.monitoring)}</h3><p>Recorded health checks from all sources</p></div>${!last ? `<span class="st none">Unknown</span>` : behind ? `<span class="st warn">Behind schedule</span>` : `<span class="st good">Recent checks</span>`}</div><div class="card-b">${dl([["Last round", last ? ago(last) : "Never"], ["Rounds in 24 hours", u.rounds_24h == null ? "Unknown" : n(u.rounds_24h)], ["Error tracking", "On"], ["Alert email", h.config.email_provider ? `<span class="st good">Configured</span>` : `<span class="st none">Not configured</span>`]])}</div></section>`);
  $("#hc").innerHTML = `<div class="grid cols-3">${svc.join("")}</div>`;
  const strip = (t) => (t.buckets.length ? `<div class="strip" role="img" aria-label="${esc(SERVICE[t.target])} check results">${t.buckets.map((b) => { const r = b.checks ? b.ok / b.checks : null; return `<i title="${esc(dt(b.at))}: ${b.ok} of ${b.checks} passed${b.ms ? ", " + n(b.ms) + " ms" : ""}" style="background:${r == null ? "#e4e7ec" : r === 1 ? "#16927a" : r >= 0.5 ? "#dc8a12" : "#b42318"}"></i>`; }).join("")}</div>` : `<span class="muted">No checks yet</span>`);
  const msRows = (() => { const all = new Map(); for (const t of u.targets) for (const b of t.buckets) { if (!all.has(b.at)) all.set(b.at, { day: b.at }); all.get(b.at)[t.target] = b.ms; } return [...all.values()].sort((a, b) => a.day.localeCompare(b.day)); })();
  const errRows = (() => { const m = new Map(); for (const t of u.targets) for (const b of t.buckets) { if (!m.has(b.at)) m.set(b.at, { day: b.at, failed: 0 }); m.get(b.at).failed += b.checks - b.ok; } return [...m.values()].sort((a, b) => a.day.localeCompare(b.day)); })();
  $("#uh").innerHTML = `${section("Uptime history", `Last ${u.days} days · each block is ${u.bucket_hours} hour${u.bucket_hours === 1 ? "" : "s"} · ${u.since ? "recorded since " + dt(u.since) : "nothing recorded yet"}`)}
    <div class="card"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Service</th><th style="width:52%">History</th><th class="num">Uptime</th><th class="num">Typical</th><th class="num">Slowest 5%</th></tr></thead><tbody>${u.targets.map((t) => `<tr><td>${esc(SERVICE[t.target])}</td><td>${strip(t)}</td><td class="num">${t.checks ? pct(t.ok, t.checks, 2) : "—"}</td><td class="num">${t.checks && t.ms_p50 ? n(Math.round(t.ms_p50)) + " ms" : "—"}</td><td class="num">${t.checks && t.ms_p95 ? n(Math.round(t.ms_p95)) + " ms" : "—"}</td></tr>`).join("")}</tbody></table></div></div>
    <div class="grid cols-2" style="margin-top:12px">
      ${card("Response time", "Average of passing checks per block", msRows.length > 1 ? chart(msRows, [{ key: "app", label: "App", color: S1 }, { key: "database", label: "Database", color: S2 }, { key: "auth", label: "Auth", color: S3 }, { key: "storage", label: "Storage", color: "#7a5af8" }], { xFmt: hourLabel, tipTitle: (r) => dt(r.day), ytitle: "ms", tipFmt: (x) => (x == null ? "—" : n(x) + " ms"), allowZero: true, xlabel: "Time" }) : stateBox("insufficient", "Needs at least two rounds of checks."))}
      ${card("Failed service checks", "Failed checks across all services per block", errRows.length > 1 ? chart(errRows, [{ key: "failed", label: "Failed checks", color: RED, type: "bar" }], { xFmt: hourLabel, tipTitle: (r) => dt(r.day), ytitle: "Checks", zeroText: "No check failed in the last 7 days.", xlabel: "Time" }) : stateBox("insufficient", "Needs at least two rounds of checks."))}
    </div>
    ${card("Recent health checks", "The latest rounds, newest first", u.recent.length ? `<div class="tbl-wrap" style="max-height:320px;border:1px solid var(--line);border-radius:6px"><table><thead><tr><th>When</th><th>Service</th><th>Result</th><th class="num">Response</th></tr></thead><tbody>${u.recent.map((c) => `<tr><td>${dt(c.at)}</td><td>${esc(SERVICE[c.target] || c.target)}</td><td>${c.ok ? `<span class="st good">Passed</span>` : `<span class="st bad">Failed ${esc(c.status || "")} ${esc(c.error || "")}</span>`}</td><td class="num">${n(c.ms)} ms</td></tr>`).join("")}</tbody></table></div>` : stateBox("insufficient", "No checks recorded yet."), { style: "margin-top:12px" })}
    <p class="hint" style="margin-top:10px">Not measured here: database load, Supabase quota use and Cloudflare traffic (see those dashboards). Cloudflare and GitHub Actions can each run checks every 15 minutes. Opening Platform health can also record a round. The total combines these sources and cannot confirm that either scheduler ran.</p>`;
};

/* Errors */
const EF = { status: "open", cat: "", period: "all" };
VIEWS.errors = async (v, seq) => {
  const e = await api("errors", { status: EF.status });
  if (stale(seq)) return;
  const cutoff = { "24h": 1, "7d": 7, "30d": 30, all: Infinity }[EF.period] * DAY;
  const groups = e.groups.filter((g) => (!EF.cat || g.category === EF.cat) && Date.now() - Date.parse(g.last_seen) <= cutoff);
  v.innerHTML = `<div class="grid kpis">${kpi({ label: "Errors, last 24 hours", value: e.last_24h, meta: e.since ? `<span class="muted">tracking since ${dt(e.since, false)}</span>` : `<span class="muted">Tracking is on; none reported yet</span>` })}${kpi({ label: "Errors, last 7 days", value: e.last_7d })}${kpi({ label: "Errors, last 30 days", value: e.last_30d })}${kpi({ label: "Open error groups", value: e.open, meta: `<span class="muted">repeats of one error form one group</span>` })}</div>
  <div class="grid cols-2" style="margin-top:12px">
    ${card("Error frequency", "Occurrences per day, last 30 days", chart(e.daily, [{ key: "n", label: "Errors", color: RED, type: "bar" }], { ytitle: "Errors", zeroText: "No errors in the last 30 days." }))}
    ${card("Error categories", "All occurrences by category", hbars(Object.entries(e.by_category).sort((a, b) => b[1] - a[1]).map(([k, c]) => ({ label: k, value: c, color: S2 }))))}
  </div>
  <div class="card" style="margin-top:12px">
    <div class="toolbar"><div class="seg" role="group" aria-label="Status">${[["open", "Open"], ["resolved", "Resolved"], ["ignored", "Ignored"], ["", "All"]].map(([k, t]) => `<button data-es="${k}" aria-pressed="${EF.status === k}">${t}</button>`).join("")}</div>
      <label class="sr" for="ecat">Category</label><select id="ecat"><option value="">All categories</option>${Object.keys(e.by_category).map((c) => `<option ${EF.cat === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <label class="sr" for="eper">Time period</label><select id="eper">${[["24h", "Seen in 24 hours"], ["7d", "Seen in 7 days"], ["30d", "Seen in 30 days"], ["all", "Any time"]].map(([k, t]) => `<option value="${k}" ${EF.period === k ? "selected" : ""}>${t}</option>`).join("")}</select>
      <span class="spacer"></span><span class="muted" style="font-size:12px">Stored without numbers, quoted text or email addresses.</span></div>
    ${groups.length ? `<div class="tbl-wrap"><table><thead><tr><th>Error</th><th>Category</th><th class="num">24 h</th><th class="num">Total</th><th>First seen</th><th>Last seen</th><th>Status</th></tr></thead><tbody>${groups.map((g) => `<tr class="click" data-fp="${esc(g.fingerprint)}" tabindex="0"><td><b>${esc(g.kind)}</b> <span class="trunc" style="display:inline-block;vertical-align:bottom">${esc(g.message)}</span><div class="muted">${esc(g.source === "server" ? "Server" : "App")} · <span class="mono">${esc(g.location || "—")}</span></div></td><td><span class="tag">${esc(g.category || "other")}</span></td><td class="num">${n(g.last_24h)}</td><td class="num">${n(g.count)}</td><td>${dt(g.first_seen)}</td><td>${ago(g.last_seen)}</td><td><span class="st ${g.status === "open" ? "bad" : g.status === "resolved" ? "good" : "none"}">${esc(g.status)}</span></td></tr>`).join("")}</tbody></table></div>`
      : `<div class="card-b">${none("No errors match these filters.", "No matching errors")}${EF.cat || EF.period !== "all" || EF.status !== "open" ? '<button class="btn sm" id="open-errors">Show all open errors</button>' : ""}</div>`}
  </div>`;
  $$("[data-es]", v).forEach((b) => b.onclick = () => { EF.status = b.dataset.es; reloadView("errors", v); });
  const resetErrors = $("#open-errors", v);
  if (resetErrors) resetErrors.onclick = () => {
    Object.assign(EF, { status: "open", cat: "", period: "all" });
    reloadView("errors", v);
  };
  $("#ecat").onchange = (x) => { EF.cat = x.target.value; reloadView("errors", v); };
  $("#eper").onchange = (x) => { EF.period = x.target.value; reloadView("errors", v); };
  $$("tr.click", v).forEach((tr) => { tr.onclick = () => openError(tr.dataset.fp); tr.onkeydown = activateRow; });
};
async function openError(fp) {
  const D = drawer("Error");
  let g; try { g = await api("error", { id: fp }); } catch (e) { D.body.innerHTML = `<div class="callout bad">${errText(e)}</div>`; return; }
  if (!g) { D.body.innerHTML = stateBox("unavailable", "Error not found."); return; }
  D.head.textContent = `${g.kind}: ${g.message}`;
  D.body.innerHTML = `<div class="row" style="margin-bottom:10px"><span class="st ${g.status === "open" ? "bad" : g.status === "resolved" ? "good" : "none"}">${esc(g.status)}</span><span class="tag">${esc(g.category || "other")}</span><span class="tag">${esc(g.source === "server" ? "Server" : "App")}</span></div>
    ${can("alerts.manage") ? `<div class="row">${g.status !== "resolved" ? `<button class="btn sm" data-s="resolved">Resolve</button>` : ""}${g.status !== "ignored" ? `<button class="btn sm ghost" data-s="ignored">Ignore</button>` : ""}${g.status !== "open" ? `<button class="btn sm" data-s="open">Reopen</button>` : ""}</div>` : ""}
    <h4>Details</h4><dl class="dl"><dt>Where</dt><dd class="mono">${esc(g.location || "—")}</dd><dt>Route</dt><dd class="mono">${esc(g.route || "—")}</dd><dt>Environment</dt><dd>${esc(g.environment || "—")}</dd><dt>Release</dt><dd class="mono">${esc(g.release ? g.release.slice(0, 12) : "—")}</dd><dt>Latest correlation ID</dt><dd class="mono">${esc(g.last_request_id || "—")}</dd><dt>First seen</dt><dd>${dt(g.first_seen)}</dd><dt>Last seen</dt><dd>${dt(g.last_seen)}</dd><dt>Total occurrences</dt><dd>${n(g.count)}</dd>${g.updated_by_email ? `<dt>Status changed by</dt><dd>${esc(g.updated_by_email)}</dd>` : ""}</dl>
    <h4>Last 7 days</h4>${g.hourly.length ? chart(g.hourly.map((x) => ({ day: x.hour, n: x.n })), [{ key: "n", label: "Occurrences", color: RED, type: "bar" }], { xFmt: hourLabel, tipTitle: (r) => dt(r.day), height: 150, xlabel: "Hour" }) : `<p class="hint">No occurrences in the last 7 days.</p>`}
    <h4>Stack sample (cleaned)</h4>${g.sample_stack ? `<pre class="stack">${esc(g.sample_stack)}</pre>` : `<p class="hint">No stack was captured for this error.</p>`}
    <p class="hint">Before storage, numbers, quoted text, email addresses, query strings and host names are removed. No account, IP address or page content is kept.</p>
    ${g.history.length ? `<h4>History</h4><ul class="timeline">${g.history.map((x) => `<li><b class="mono">${esc(x.action)}</b><div class="muted">${dt(x.at)} · ${esc(x.by || "")}</div></li>`).join("")}</ul>` : ""}`;
  $$("[data-s]", D.body).forEach((b) => b.onclick = async () => { try { await api("error_update", { id: fp, status: b.dataset.s }); toast("Updated."); if (D.el.isConnected) openError(fp); if (A.route === "errors") reloadView("errors", $("#view")); } catch (e) { toast(ERR[e.code] || "Not updated.", true); } });
}

/* Incidents */
VIEWS.incidents = async (v, seq) => {
  const list = await api("incidents");
  if (stale(seq)) return;
  const ST = { investigating: "bad", degraded: "warn", operational: "info", resolved: "good" };
  const open = list.filter((i) => i.status !== "resolved"), done = list.filter((i) => i.status === "resolved");
  const table = (l, empty) => (l.length ? `<div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Incident</th><th>Severity</th><th>Status</th><th>Assigned</th><th>Created</th><th>Resolved / updated</th></tr></thead><tbody>${l.map((i) => `<tr class="click" data-id="${esc(i.id)}" tabindex="0"><td><b>${esc(i.title)}</b> <span class="mono muted">ref ${esc(String(i.id).slice(0, 8))}</span><div class="muted trunc">${esc(i.impact || "")}</div></td><td><span class="sev ${esc(i.severity)}">${esc(i.severity)}</span></td><td><span class="st ${ST[i.status]}">${esc(i.status)}</span></td><td>${esc(i.assigned_email || "Unassigned")}</td><td>${dt(i.started_at)}</td><td>${i.resolved_at ? dt(i.resolved_at) : ago(i.updated_at)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="card-b">${none(empty)}</div>`);
  v.innerHTML = `<div class="row" style="margin-bottom:12px"><p class="lead" style="margin:0">Incidents are an internal record of what went wrong and how it was handled. They are not shown to users. <a href="#/alerts">View alert history</a>.</p><span class="spacer"></span>${can("incidents.manage") ? `<button class="btn primary" id="ni">Open an incident</button>` : ""}</div>
    ${section("Open", `${open.length} open`)}<div class="card">${table(open, "No open incidents.")}</div>
    ${section("Resolved")}<div class="card">${table(done, "No resolved incidents yet.")}</div>`;
  const edit = (i = {}) => {
    const d = document.createElement("dialog"); d.style.width = "min(580px,calc(100% - 32px))";
    const assigned = i.assigned_email || "";
    d.innerHTML = `<form><h3>${i.id ? "Update incident" : "Open an incident"}</h3>
      <label class="f" for="it">Title</label><input id="it" type="text" maxlength="160" style="width:100%" value="${esc(i.title || "")}" required>
      <div class="row"><div><label class="f" for="isev">Severity</label><select id="isev">${["critical", "major", "minor"].map((s) => `<option ${(i.severity || "minor") === s ? "selected" : ""}>${s}</option>`).join("")}</select></div>
      <div><label class="f" for="is">Status</label><select id="is">${["investigating", "degraded", "operational", "resolved"].map((s) => `<option ${(i.status || "investigating") === s ? "selected" : ""}>${s}</option>`).join("")}</select></div>
      <div style="flex:1"><label class="f" for="ia">Assigned administrator</label><select id="ia" style="width:100%" disabled><option value="">Unassigned</option>${assigned ? `<option selected>${esc(assigned)}</option>` : ""}</select></div></div>
      <label class="f" for="ii">Description and impact on people</label><textarea id="ii" maxlength="600">${esc(i.impact || "")}</textarea>
      <label class="f" for="in">Resolution notes (internal, no health details)</label><textarea id="in" maxlength="2000">${esc(i.notes || "")}</textarea>
      <label class="f" for="iu">What changed (added to the timeline)</label><input id="iu" type="text" maxlength="300" style="width:100%" placeholder="${i.id ? "e.g. Rolled back the last deploy" : "e.g. Uploads failing for some people"}">
      ${i.id ? "" : `<p class="hint">Creating an incident queues a notice for the next scheduled check (normally every 15 minutes). Minor and major incidents trigger warnings. Critical incidents trigger critical alerts. Email includes severity and reference only, without the title or notes.</p>`}
      <p class="err" id="ierr" role="alert"></p>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" type="button" id="ic">Cancel</button><button class="btn primary">Save</button></div></form>`;
    // Only editors need the directory. Preserve an existing assignment until it arrives.
    const select = $("#ia", d);
    if (can("team.view")) api("team").then((t) => {
      if (!d.isConnected) return;
      for (const m of t.members || []) {
        if (m.status === "active" && m.email !== assigned) select.add(new Option(m.email, m.email));
      }
      select.disabled = false;
    }).catch(() => { $("#ierr", d).textContent = "Could not load administrators. The current assignment is unchanged."; });
    showEditor(d); $("#ic", d).onclick = () => { d.close(); d.remove(); };
    $("form", d).onsubmit = async (e) => { e.preventDefault();
      const save = $("button.primary", d);
      if (save.disabled) return;
      save.disabled = true;
      try { await api("incident_save", { data: { id: i.id, title: $("#it", d).value, severity: $("#isev", d).value, status: $("#is", d).value, assigned_email: $("#ia", d).value, impact: $("#ii", d).value, notes: $("#in", d).value, update_note: $("#iu", d).value } }); d.close(); d.remove(); toast("Incident saved."); reloadView("incidents", v); refreshBadges(); }
      catch (er) { save.disabled = false; $("#ierr", d).innerHTML = errText(er); } };
  };
  const ni = $("#ni"); if (ni) ni.onclick = () => edit();
  $$("tr.click", v).forEach((tr) => {
    tr.onkeydown = activateRow;
    tr.onclick = () => {
      const i = list.find((x) => x.id === tr.dataset.id); const D = drawer(i.title);
      D.body.innerHTML = `<div class="row" style="margin-bottom:10px"><span class="sev ${esc(i.severity)}">${esc(i.severity)}</span><span class="st ${ST[i.status]}">${esc(i.status)}</span>${can("incidents.manage") ? `<span class="spacer"></span><button class="btn sm" id="ied">Update</button>` : ""}</div>
        <dl class="dl"><dt>Assigned</dt><dd>${esc(i.assigned_email || "Unassigned")}</dd><dt>Opened</dt><dd>${dt(i.started_at)} by ${esc(i.created_by_email || "—")}</dd><dt>Resolved</dt><dd>${dt(i.resolved_at)}</dd></dl>
        <h4>Description</h4><p>${esc(i.impact || "—")}</p><h4>Resolution notes</h4><p style="white-space:pre-wrap">${esc(i.notes || "—")}</p>
        <h4>Timeline</h4><ul class="timeline">${i.timeline.map((x) => `<li><b>${esc(x.status || "")}</b> · <span class="sev ${esc(x.severity || "")}">${esc(x.severity || "")}</span><div>${esc(x.note || "")}</div><div class="muted">${dt(x.at)} · ${esc(x.by || "")}</div></li>`).join("") || "<li class='muted'>No changes recorded.</li>"}</ul>`;
      const b = $("#ied", D.body); if (b) b.onclick = () => { closeDrawer(); edit(i); };
    };
  });
};

/* Alerts */
const ALERT_HELP = { upload_failure_rate: "Check File storage on Platform health, then recent storage errors. Consider pausing file storage if failures continue.", login_failures: "Look for one source repeating failed sign-ins; check the Supabase Auth logs.", signup_failures: "Check the sign-up flow and Supabase Auth health; confirm email limits are not exceeded.",
  storage_near_limit: "Plan a storage upgrade or clean-up before uploads start failing (Supabase → Storage).", error_spike: "Open Errors, look at the last 24 hours, and check whether one release introduced them.", down_app: "Open the site; check the Cloudflare deployment and recent deploys. Open an incident if people are affected.",
  down_database: "Check Supabase status and the project's health; open an incident.", down_auth: "Check Supabase Auth status; sign-in may be failing for everyone.", down_storage: "Check Supabase Storage status; uploads and file viewing may fail.", down_ai: "Check the AI provider status and key; keep the assistant switched off until fixed.",
  monitor_stale: "The scheduled health round has stopped. Check the scheduler (GitHub Actions uptime workflow); meanwhile re-check Platform health by hand." };
VIEWS.alerts = async (v, seq) => {
  const [list, st] = await Promise.all([api("alerts", { evaluate: true }), api("settings_status")]);
  if (stale(seq)) return;
  const SEV = { info: "none", warning: "warn", critical: "bad" }, S = { open: "bad", acknowledged: "warn", muted: "none", resolved: "good" };
  const live = list.filter((a) => a.status !== "resolved"), old = list.filter((a) => a.status === "resolved");
  const row = (a) => `<tr><td><span class="st ${SEV[a.severity]}">${esc(a.severity)}</span></td><td>${dt(a.opened_at)}<div class="muted">updated ${ago(a.updated_at)}</div></td><td>${esc(SERVICE[a.service] || a.service || "—")}</td><td style="max-width:440px;white-space:normal"><b>${esc(a.message)}</b><div class="muted">${a.service === "incidents" ? '<a href="#/incidents">Review incidents</a>. Closing a notice leaves the incident unchanged.' : esc(ALERT_HELP[a.rule] || "")}</div>${a.notified_at ? `<div class="muted">Emailed ${dt(a.notified_at)}</div>` : ""}</td><td><span class="st ${S[a.status]}">${esc(a.status)}${a.status === "muted" && a.muted_until ? " until " + esc(dt(a.muted_until)) : ""}</span></td>
    <td>${can("alerts.manage") && a.status !== "resolved" ? `<div class="row">${a.status === "open" ? `<button class="btn sm" data-a="acknowledged" data-id="${esc(a.id)}">Acknowledge</button>` : ""}${a.status !== "muted" ? `<button class="btn sm ghost" data-a="muted" data-id="${esc(a.id)}">Mute 24 h</button>` : ""}<button class="btn sm" data-a="resolved" data-id="${esc(a.id)}">Resolve</button></div>` : ""}</td></tr>`;
  const head = `<thead><tr><th>Severity</th><th>Time</th><th>Affected service</th><th>Description and recommended action</th><th>Status</th><th></th></tr></thead>`;
  v.innerHTML = `<div class="callout ${st.config.email_provider ? "good" : "warn"}" style="margin-bottom:12px">${ic("info")}<span>${st.config.email_provider ? `Email alerts are configured. Admins who switch them on in <a href="#/settings">Admin settings</a> receive alerts at or above their selected minimum severity.` : `Email delivery is <b>not configured</b> on the server, so the console sends no alert emails. Until it is, the GitHub uptime workflow fails on new alerts, which makes GitHub email the repository owner.`}</span></div>
  <p class="lead">Rules are checked by every scheduled health round and each time this page opens. An alert opens only when there are enough measurements to judge.</p>
  <div class="card">${live.length ? `<div class="tbl-wrap" style="border-top:0"><table>${head}<tbody>${live.map(row).join("")}</tbody></table></div>` : `<div class="card-b">${none("No open, acknowledged or muted alerts. All rules were checked just now.", "Nothing needs attention")}</div>`}</div>
  ${old.length ? `${section("Resolved")}<div class="card"><div class="tbl-wrap" style="border-top:0"><table>${head}<tbody>${old.slice(0, 30).map(row).join("")}</tbody></table></div></div>` : ""}
  ${section("Alert rules", "What opens an alert")}
  <div class="card"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Category</th><th>Opens when</th><th>Severity</th><th>Measured by</th></tr></thead><tbody>
    <tr><td>Service outage</td><td>The app, database, sign-in or storage failed its last two scheduled checks</td><td><span class="sev critical">critical</span></td><td>Uptime history</td></tr>
    <tr><td>AI provider failure</td><td>The AI provider failed its last two checks (only when a key is configured)</td><td><span class="sev warning">warning</span></td><td>Uptime history</td></tr>
    <tr><td>Monitoring job failure</td><td>No scheduled health round for 45 minutes</td><td><span class="sev warning">warning</span></td><td>Uptime history</td></tr>
    <tr><td>Increased application errors</td><td>25 or more errors within about an hour</td><td><span class="sev warning">warning</span></td><td>Error tracking</td></tr>
    <tr><td>Upload failure spike</td><td>20% or more of at least 5 uploads failed in 24 hours</td><td><span class="sev warning">warning</span></td><td>App measurements (opt-in)</td></tr>
    <tr><td>Storage nearing limit</td><td>80% (warning) or 95% (critical) of the storage limit</td><td><span class="sev warning">warning</span> / <span class="sev critical">critical</span></td><td>Supabase Storage</td></tr>
    <tr><td>Sign-in failure spike</td><td>30 or more failed sign-ins in an hour</td><td><span class="sev warning">warning</span></td><td><span class="st none">Not measured</span> (the app does not send these)</td></tr>
    <tr><td>Sign-up failure spike</td><td>10 or more failed sign-ups in 24 hours</td><td><span class="sev warning">warning</span></td><td><span class="st none">Not measured</span> (the app does not send these)</td></tr>
  </tbody></table></div></div>`;
  $$("[data-a]", v).forEach((b) => b.onclick = async () => { try { await api("alert_update", { id: b.dataset.id, status: b.dataset.a }); toast(b.dataset.a === "muted" ? "Muted for 24 hours." : "Updated."); reloadView("alerts", v); refreshBadges(); } catch (e) { toast(ERR[e.code] || "Not updated.", true); } });
};

/* Doctor network (phase 1): verification queue. Credential files open through 60-second links; every opening is logged. */
const DOC_ST = { NOT_STARTED: ["Not submitted", "none"], DOCUMENTS_SUBMITTED: ["Submitted", "info"], UNDER_REVIEW: ["Under review", "warn"], INFO_REQUIRED: ["More information needed", "warn"], VERIFIED: ["Verified", "good"],
  REJECTED: ["Not verified", "bad"], SUSPENDED: ["Suspended", "bad"], EXPIRED_REQUIRES_REVERIFICATION: ["Needs re-verification", "warn"] };
// Cosmetic copy of the allowed staff moves; the database enforces the real list (netlify/lib/doctors/verification.mjs).
const DOC_MOVES = { DOCUMENTS_SUBMITTED: [["UNDER_REVIEW", "Start review"], ["INFO_REQUIRED", "Ask for more information"], ["REJECTED", "Reject"]],
  UNDER_REVIEW: [["VERIFIED", "Verify…"], ["INFO_REQUIRED", "Ask for more information"], ["REJECTED", "Reject"], ["DOCUMENTS_SUBMITTED", "Return to queue"]],
  VERIFIED: [["SUSPENDED", "Suspend"], ["EXPIRED_REQUIRES_REVERIFICATION", "Require re-verification"]], SUSPENDED: [["VERIFIED", "Reinstate"], ["REJECTED", "Reject"]] };
const DOC_KIND = { registration_certificate: "Registration certificate", degree_certificate: "Degree certificate", photo_id: "Photo ID", other: "Other" };
const docSt = (k) => { const [t, c] = DOC_ST[k] || [k, "none"]; return `<span class="st ${c}">${esc(t)}</span>`; };
const DQ = { status: "" };
VIEWS.doctors = async (v, seq) => {
  // Start the non-repeatable queue read before optional summaries.
  const queue = api("doctors", { status: DQ.status });
  const sharing = api("sharing_summary").catch(() => null);
  const flags = can("flags.view") ? api("flags").catch(() => null) : null;
  const d = await queue;
  if (stale(seq)) return;
  const c = d.counts || {};

  v.innerHTML = `<div class="callout" style="margin-bottom:12px">${ic("info")}<span>Verify a doctor only after checking their registration yourself on the official register: the NMC's National Medical Register or their State Medical Council's register. “Verified” records that check and its evidence; it is not a rating, and nothing here shows a doctor to patients. You can't review your own application. Opening a credential file is recorded in the audit log.</span></div>
  <div id="doctor-readiness" aria-busy="true">Loading readiness…</div>
  <div class="grid kpis">
    ${kpi({ id: "d-sub", label: "Waiting for review", value: c.DOCUMENTS_SUBMITTED || 0 })}
    ${kpi({ id: "d-rev", label: "Under review", value: c.UNDER_REVIEW || 0 })}
    ${kpi({ id: "d-ver", label: "Verified", value: c.VERIFIED || 0, meta: `<span class="muted">${n(c.EXPIRED_REQUIRES_REVERIFICATION || 0)} need re-verification</span>` })}
    ${kpi({ id: "d-rej", label: "Not verified or suspended", value: (c.REJECTED || 0) + (c.SUSPENDED || 0) })}
  </div>
  <div id="doctor-sharing" aria-busy="true">Loading sharing counts…</div>
  <div class="card" style="margin-top:12px"><div class="toolbar"><div class="seg" role="group" aria-label="Status">${[["", "All submitted"], ["DOCUMENTS_SUBMITTED", "Waiting"], ["UNDER_REVIEW", "Under review"], ["INFO_REQUIRED", "More information needed"], ["VERIFIED", "Verified"], ["REJECTED", "Not verified"], ["SUSPENDED", "Suspended"], ["EXPIRED_REQUIRES_REVERIFICATION", "Expired"], ["NOT_STARTED", "Drafts"]].map(([k, t]) => `<button data-ds="${k}" aria-pressed="${DQ.status === k}">${t}</button>`).join("")}</div></div>
  ${d.items.length ? `<div class="tbl-wrap"><table><thead><tr><th>Doctor</th><th>Council</th><th>Specialties</th><th>Status</th><th class="num">Files</th><th>Submitted</th></tr></thead><tbody>${d.items.map((r) => `<tr class="click" data-doc="${esc(r.user_id)}" tabindex="0"><td><b>${esc(r.full_name || "(no name yet)")}</b><div class="muted">${esc(r.email || "")}</div></td><td>${esc(r.registration_council || "—")}</td><td>${esc((r.specialties || []).join(", ") || "—")}</td><td>${docSt(r.status)}${r.status === "VERIFIED" && r.expires_at ? `<div class="muted">until ${dt(r.expires_at, false)}</div>` : ""}</td><td class="num">${n(r.documents)}</td><td>${r.submitted_at ? ago(r.submitted_at) : "—"}</td></tr>`).join("")}</tbody></table></div>`
    : `<div class="card-b">${none(DQ.status ? "No applications with this status." : "No doctor has submitted an application yet.", "No applications")}</div>`}</div>`;
  const again = () => reloadView("doctors", v);
  $$("[data-ds]", v).forEach((b) => b.onclick = () => { DQ.status = b.dataset.ds; again(); });
  $$("tr[data-doc]", v).forEach((tr) => { tr.onclick = () => openDoctor(tr.dataset.doc, again); tr.onkeydown = activateRow; });
  // The applications and filters work while the supplementary counts load.
  await Promise.all([
    Promise.resolve(flags).then((fl) => {
      if (stale(seq)) return;
      // Readiness: whether patients are offered sharing (switch) versus whether anyone can receive a share (verified doctors).
      // A switch this person can't read, or couldn't load, is Unknown, never Off. Interest-list entries are not counted here:
      // they are not applications, and reading that list is audited.
      const sw = (key) => { const f = Array.isArray(fl) ? fl.find((x) => x.key === key) : null; return f ? !!f.enabled : null; };
      const swTxt = (v) => (v === null ? `<span class="st none">Unknown</span>` : v ? `<span class="st good">On</span>` : `<span class="st none">Off</span>`);
      const shareOn = sw("record_sharing"), onboardOn = sw("doctor_onboarding"), verified = c.VERIFIED || 0;
      const ready = `<div class="card" style="margin-bottom:12px" id="d-ready"><div class="card-b"><b>Readiness</b> <span class="muted">switches from Feature switches; verified count from the applications below</span>
        <dl class="dl" style="grid-template-columns:1fr auto;gap:4px 8px;margin-top:6px"><dt>Doctors can apply (doctor_onboarding)</dt><dd>${swTxt(onboardOn)}</dd><dt>Patients are offered “Share with a doctor” (record_sharing)</dt><dd>${swTxt(shareOn)}</dd><dt>Verified doctors who can receive a share</dt><dd>${n(verified)}</dd></dl>
        ${shareOn === true && verified === 0 ? `<div class="callout warn" style="margin-top:8px" id="d-ready-warn">${ic("info")}<span>Patients can see “Share with a doctor”, but no doctor is verified, so no share can start. Review the switch in <a href="#/flags">Feature switches</a>.</span></div>` : ""}
        <p class="hint" style="margin:8px 0 0">Interest-list entries are not applications and never make anyone verified: see <a href="#/interest">Interest list</a>.</p></div></div>`;
      $("#doctor-readiness", v).outerHTML = ready;
    }),
    sharing.then((sh) => {
      if (stale(seq)) return;
      $("#doctor-sharing", v).outerHTML = `${sh && sh.available ? `<div class="card" style="margin-top:12px"><div class="card-b"><b>Record sharing use</b> <span class="muted">(how often sharing was used, not whether it is available; counts only; who shared what with whom is never shown here)</span><dl class="dl" style="grid-template-columns:1fr auto;gap:4px 8px;margin-top:6px"><dt>Active shares</dt><dd>${n(sh.active_shares)}</dd><dt>Shares started, last 30 days</dt><dd>${n(sh.shares_30d)}</dd><dt>Stopped by patients, last 30 days</dt><dd>${n(sh.stopped_30d)}</dd><dt>Times doctors opened a shared part, last 30 days</dt><dd>${n(sh.openings_30d)}</dd></dl></div></div>` : ""}`;
    }),
  ]);
};
// Interest list (website forms): doctors registering interest, and people asking to hear when consultations open.
// Read-only; every read is logged in the audit log. An entry is not an application and never makes anyone verified.
const IQ = { kind: "doctor" };
VIEWS.interest = async (v, seq) => {
  const d = await api("interest_list", { kind: IQ.kind }); if (stale(seq)) return;
  const doc = IQ.kind === "doctor", items = d.items || [];
  v.innerHTML = `<div class="callout" style="margin-bottom:12px">${ic("info")}<span>${doc ? "Doctors who registered interest on doctine.com. Registering interest is not an application or verification: anyone you contact still goes through the five checks before being listed." : "People who asked to hear once when consultations open."} Entries are removed after 12 months. Opening this page is recorded in the audit log.</span></div>
  <div class="card"><div class="toolbar"><div class="seg" role="group" aria-label="List">${[["doctor", "Doctors"], ["patient", "Consultation updates"]].map(([k, t]) => `<button data-ik="${k}" aria-pressed="${IQ.kind === k}">${t}</button>`).join("")}</div><span class="muted">${n(d.count || 0)} in total</span></div>
  ${items.length ? `<div class="tbl-wrap"><table><thead><tr><th>Name</th><th>Email</th>${doc ? "<th>Speciality</th><th>Qualification</th><th>Council</th><th>Registration no.</th>" : "<th>Interested in</th>"}<th>City</th><th>Received</th></tr></thead><tbody>${items.map((r) => `<tr><td><b>${esc(r.full_name)}</b>${r.phone ? `<div class="muted">${esc(r.phone)}</div>` : ""}</td><td>${esc(r.email)}</td>${doc ? `<td>${esc(r.speciality || "—")}</td><td>${esc(r.qualification || "—")}</td><td>${esc(r.council || "—")}</td><td class="mono">${esc(r.registration_number || "—")}</td>` : `<td>${esc(r.speciality || "—")}</td>`}<td>${esc(r.city || "—")}</td><td>${dt(r.created_at)}</td></tr>`).join("")}</tbody></table></div>`
    : `<div class="card-b">${none(doc ? "No doctor has registered interest yet." : "Nobody has asked for consultation updates yet.", "Nothing yet")}</div>`}</div>`;
  $$("[data-ik]", v).forEach((b) => b.onclick = () => { IQ.kind = b.dataset.ik; reloadView("interest", v); });
};
async function openDoctor(id, after) {
  const D = drawer("Doctor application");
  let p; try { p = await api("doctor", { id }); } catch (e) { D.body.innerHTML = `<div class="callout bad">${errText(e)}</div>`; return; }
  D.head.textContent = `${p.full_name || "(no name yet)"} · ${p.email || ""}`;
  const docs = p.documents || [];
  const moves = p.can_verify ? DOC_MOVES[p.status] || [] : [];
  D.body.innerHTML = `<div class="row" style="margin-bottom:12px">${docSt(p.status)}${p.expires_at && p.status === "VERIFIED" ? `<span class="muted">verified until ${dt(p.expires_at, false)}</span>` : ""}<span class="mono muted">${esc(p.user_id)}</span></div>
    ${p.status_reason ? `<div class="callout warn" style="margin-bottom:10px"><span><b>Reason shown to the doctor:</b> ${esc(p.status_reason)}</span></div>` : ""}
    <h4>Registration (as entered by the doctor; check every line on the register)</h4><dl class="dl"><dt>Name</dt><dd>${esc(p.full_name || "—")}</dd><dt>Registration number</dt><dd class="mono">${esc(p.registration_number || "—")}</dd>
      <dt>Council</dt><dd>${esc(p.registration_council || "—")}</dd><dt>Year of registration</dt><dd>${esc(p.registration_year || "—")}</dd></dl>
    <h4>Qualifications</h4>${(p.qualifications || []).length ? `<ul class="timeline">${p.qualifications.map((q) => `<li><b>${esc(q.degree)}</b> · ${esc(q.institution)} · ${esc(q.year)}</li>`).join("")}</ul>` : `<p class="hint">None entered.</p>`}
    <h4>Practice (self-reported, not verified)</h4><dl class="dl"><dt>Specialties</dt><dd>${esc((p.specialties || []).join(", ") || "—")}</dd><dt>Languages</dt><dd>${esc((p.languages || []).join(", ") || "—")}</dd>
      <dt>Consultation modes</dt><dd>${esc((p.consultation_modes || []).join(", ") || "—")}</dd><dt>Years of experience</dt><dd>${p.experience_years == null ? "—" : n(p.experience_years)}</dd><dt>About</dt><dd>${esc(p.bio || "—")}</dd>
      <dt>Declaration</dt><dd>${p.declaration_at ? "Confirmed " + dt(p.declaration_at) : "Not confirmed"}</dd></dl>
    <h4>Credential files</h4>${docs.length ? `<div class="tbl-wrap"><table><thead><tr><th>Kind</th><th>File</th><th>Uploaded</th><th></th></tr></thead><tbody>${docs.map((x) => `<tr><td>${esc(DOC_KIND[x.kind] || x.kind)}${x.removed_at ? ` <span class="st none">removed by doctor</span>` : ""}</td><td>${esc(x.file_name)} <span class="muted">${bytes(x.size_bytes)} · ${esc((x.mime || "").split("/")[1] || "")}</span><div class="mono muted" title="SHA-256">${esc((x.sha256 || "").slice(0, 16))}…</div></td><td>${dt(x.uploaded_at)}</td><td><button class="btn sm" data-open="${esc(x.id)}">Open</button></td></tr>`).join("")}</tbody></table></div><p class="hint">Files open in a new tab through a link that works for 60 seconds. Don't download or forward them.</p>` : `<p class="hint">No files uploaded.</p>`}
    <h4>Verification history</h4>${(p.history || []).length ? `<ul class="timeline">${p.history.map((h) => `<li>${docSt(h.from)} → ${docSt(h.to)} <span class="muted">by ${esc(h.by === "doctor" ? "the doctor" : h.by === "system" ? "Doctine (automatic)" : h.actor_email || "staff")}</span>${h.reason ? `<div>“${esc(h.reason)}”</div>` : ""}${h.evidence ? `<div class="muted">Evidence: ${esc(h.evidence.register_name)} (${esc(h.evidence.register === "nmr" ? "National Medical Register" : "State Medical Council")}) checked ${esc(h.evidence.checked_on)}${h.evidence.register_reference ? " · " + esc(h.evidence.register_reference) : ""}${h.evidence.notes ? " · " + esc(h.evidence.notes) : ""}</div>` : ""}<div class="muted">${dt(h.at)}</div></li>`).join("")}</ul>` : `<p class="hint">No changes yet.</p>`}
    <h4>Actions</h4><div class="row">${moves.length ? moves.map(([to, label]) => `<button class="btn sm ${to === "VERIFIED" ? "primary" : to === "REJECTED" || to === "SUSPENDED" ? "danger" : ""}" data-to="${to}">${esc(label)}</button>`).join("") : `<span class="muted">${p.self ? "You can't review your own application." : !p.can_verify ? "Your permissions show applications but don't change them (needs doctors.verify)." : "No action is available in this status."}</span>`}</div>`;
  $$("[data-open]", D.body).forEach((b) => b.onclick = async () => {
    const w = window.open("about:blank", "_blank");
    try { const r = await api("doctor_document", { id: p.user_id, doc: b.dataset.open }); if (w) { w.opener = null; w.location.href = r.url; } else toast("Allow pop-ups for this page to open files.", true); }
    catch (e) { if (w) w.close(); toast(ERR[e.code] || "The file couldn't be opened.", true); }
  });
  $$("[data-to]", D.body).forEach((b) => b.onclick = async () => {
    const to = b.dataset.to;
    let payload;
    if (to === "VERIFIED" && p.status === "UNDER_REVIEW") payload = await verifyBox(p);
    else {
      const txt = { UNDER_REVIEW: ["Start the review?", "Shows the doctor that a reviewer is checking their application."], REJECTED: ["Mark as not verified?", "The doctor sees your reason and can correct their details and submit again."],
        INFO_REQUIRED: ["Ask the doctor for more information?", "The doctor sees your note, can update their details or documents, and submits again. Say exactly what is missing."],
        DOCUMENTS_SUBMITTED: ["Return to the queue?", "Puts the application back in the waiting list (for example if someone else should review it). The doctor sees the reason."],
        SUSPENDED: ["Suspend this doctor's verification?", "Use when something needs investigating (a complaint, a register change). The doctor sees the reason."],
        EXPIRED_REQUIRES_REVERIFICATION: ["Require re-verification now?", "The doctor must submit again and be checked against the register again."], VERIFIED: ["Reinstate verification?", "Restores the earlier verification until its original expiry date. Check the register again first."] }[to];
      const r = await confirmBox(txt[0], esc(txt[1]), { reason: true, danger: to === "REJECTED" || to === "SUSPENDED", button: b.textContent.replace("…", ""), reasonLabel: to === "UNDER_REVIEW" ? "Note (recorded in the audit log)" : "Reason (the doctor sees this; recorded in the audit log)", reasonHint: "At least 10 characters." });
      if (r === null) return; payload = { reason: r };
    }
    if (!payload) return;
    try { await api("doctor_set_status", { id: p.user_id, to, ...payload }); toast("Updated."); if (D.el.isConnected) openDoctor(p.user_id, after); if (after) after(); }
    catch (e) { toast(e.code === "invalid" ? "Not accepted: check the reason (10+ characters) and, for a verification, every evidence item." : e.code === "forbidden" ? "Your permissions don't allow this (or it's your own application)." : ERR[e.code] || "Not changed.", true); }
  });
}
// Verification records five separate checks and the documents reviewed (20261215000000_doctor_pilot). Identity,
// registration, qualification and contact details must each be verified (Telemedicine Practice Guidelines 2020, 5.2);
// the specialty is verified or recorded as self-declared, and patients are told which. The database enforces this.
const V_CHECKS = [["identity", "Identity", "The photo ID belongs to the applicant (name and photo)."], ["registration", "Medical registration", "On the register: name, number, council and active status match (tick each below)."],
  ["qualification", "Qualification", "The degree certificate matches the qualification declared (and the register, where it shows it)."], ["contact", "Contact details", "The account email is confirmed; any phone given was checked."]];
function verifyBox(p) {
  return new Promise((res) => {
    const d = document.createElement("dialog"); const today = new Date(Date.now() + IST).toISOString().slice(0, 10);
    const docs = (p.documents || []).filter((x) => !x.removed_at);
    const sel = (k, opts) => `<select id="vc-${k}" data-ck="${k}">${opts.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}</select>`;
    const ok3 = [["not_checked", "Not checked"], ["verified", "Verified"], ["not_verified", "Could not verify"]];
    d.innerHTML = `<form method="dialog" style="max-width:620px"><h3>Verify ${esc(p.full_name || "this doctor")}</h3>
      <p style="color:var(--ink-2);margin:0 0 8px">Record each check separately. Identity, registration, qualification and contact details must all be verified; if one can't be, ask for more information or reject instead. You are the one deciding: nothing here is automatic.</p>
      <label class="f">Official source checked</label><div style="display:flex;flex-direction:column;gap:4px">
        <label class="row" style="gap:6px"><input type="radio" name="reg" value="upir" checked> NMC Unified Pan-India Registration Portal: Search Doctor (upir.nmc.org.in/search-doctor)</label>
        <label class="row" style="gap:6px"><input type="radio" name="reg" value="nmr"> NMC National Medical Register</label>
        <label class="row" style="gap:6px"><input type="radio" name="reg" value="state_council"> State Medical Council register</label></div>
      <label class="f" for="vrn">Register name as shown</label><input id="vrn" maxlength="120" value="${esc(p.registration_council || "")}">
      <label class="f" for="vdt">Date checked (IST)</label><input id="vdt" type="date" value="${today}" max="${today}">
      <label class="f" for="vref">Register reference (record ID or NMR ID, optional)</label><input id="vref" maxlength="200">
      <fieldset style="border:0;padding:0;margin:10px 0 0"><legend class="f">On the register, I confirmed</legend>
        ${[["name", `the name matches: ${esc(p.full_name || "—")}`], ["registration_number", `the registration number matches: ${esc(p.registration_number || "—")}`], ["council", `the council matches: ${esc(p.registration_council || "—")}`], ["active", "the registration is active (not suspended, removed or lapsed)"]].map(
          ([k, t]) => `<label class="row" style="gap:6px;align-items:flex-start"><input type="checkbox" data-m="${k}"> <span>${t}</span></label>`).join("")}</fieldset>
      <fieldset style="border:0;padding:0;margin:10px 0 0"><legend class="f">The five checks</legend>
        ${V_CHECKS.map(([k, t, h]) => `<div class="row" style="justify-content:space-between;gap:8px;margin-top:6px"><label for="vc-${k}"><b>${t}</b><div class="hint" style="margin:0">${esc(h)}</div></label>${sel(k, ok3)}</div>`).join("")}
        <div class="row" style="justify-content:space-between;gap:8px;margin-top:6px"><label for="vc-specialty"><b>Specialty</b> <span class="muted">${esc((p.specialties || []).join(", ") || "none declared")}</span><div class="hint" style="margin:0">Verified only if a postgraduate degree or the register supports it; otherwise patients see it as self-declared.</div></label>${sel("specialty", [["self_declared", "Self-declared"], ["verified", "Verified"]])}</div></fieldset>
      <fieldset style="border:0;padding:0;margin:10px 0 0"><legend class="f">Documents I reviewed</legend>
        ${docs.length ? docs.map((x) => `<label class="row" style="gap:6px"><input type="checkbox" data-doc="${esc(x.id)}"> ${esc(DOC_KIND[x.kind] || x.kind)}: ${esc(x.file_name)}</label>`).join("") : `<p class="hint">No files on this application.</p>`}</fieldset>
      <label class="f" for="vnv">What could not be verified (shown to later reviewers)</label><textarea id="vnv" maxlength="1000" placeholder="For example: specialty not checked, self-declared."></textarea>
      <label class="f" for="vnotes">Notes (optional)</label><textarea id="vnotes" maxlength="1000" placeholder="Anything a later reviewer should know. No patient details."></textarea>
      <p class="err" id="verr" role="alert"></p><p class="hint">Verification lasts 12 months; the next review is due then. Acting as ${esc(A.me.email)} (${esc(A.me.title || A.me.role)}).</p>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" type="button" id="vc">Cancel</button><button class="btn primary" id="vo">Verify</button></div></form>`;
    showEditor(d);
    const done = (val) => { d.close(); d.remove(); res(val); };
    $("#vc", d).onclick = () => done(null);
    d.addEventListener("cancel", (e) => { e.preventDefault(); done(null); });
    $("form", d).onsubmit = (e) => {
      e.preventDefault();
      const registration_matched = Object.fromEntries($$("[data-m]", d).map((x) => [x.dataset.m, x.checked]));
      const checks = Object.fromEntries($$("[data-ck]", d).map((x) => [x.dataset.ck, x.value]));
      const documents_reviewed = $$("[data-doc]", d).filter((x) => x.checked).map((x) => x.dataset.doc);
      const ev = { register: ($("input[name=reg]:checked", d) || {}).value, register_name: $("#vrn", d).value.trim(), checked_on: $("#vdt", d).value, register_reference: $("#vref", d).value.trim(),
        notes: $("#vnotes", d).value.trim(), not_verified: $("#vnv", d).value.trim(), registration_matched, checks, documents_reviewed };
      const err = (t) => { $("#verr", d).textContent = t; };
      if (Object.values(registration_matched).some((x) => !x)) return err("Every register item must be confirmed. If one doesn't match, ask for more information or reject instead.");
      if (V_CHECKS.some(([k]) => checks[k] !== "verified")) return err("Identity, registration, qualification and contact details must each be verified. If one can't be, don't verify.");
      const kinds = new Set(docs.filter((x) => documents_reviewed.includes(x.id)).map((x) => x.kind));
      if (!["registration_certificate", "degree_certificate", "photo_id"].every((k) => kinds.has(k))) return err("Tick the documents you reviewed: the registration certificate, degree certificate and photo ID.");
      if (ev.register_name.length < 3 || !ev.checked_on) return err("Give the register's name and the date you checked it.");
      done({ evidence: ev, reason: "Verified: checked on " + ev.register_name + " on " + ev.checked_on });
    };
  });
}

/* Feature switches */
const FLAG_INFO = {
  consultation_requests: { label: "Consultation requests (backend only)", on: "Nothing visible yet: the database accepts consultation requests and the doctor's decisions (review, accept, decline, more information, mode agreed, scheduled, completed, cancelled, referred for in-person care). No screen, booking, payment, call or prescription exists.", off: "No request can be made.", deps: "Migration 20261215000000_doctor_pilot; legal and clinical review before any screen is built.", layer: "Database (consultation_request_create / consultation_move; the doctor alone decides)." },
  doctor_directory: { label: "Doctor directory", on: "Signed-in people can browse verified doctors who chose to be listed (alphabetical, no ratings or ranking), read each doctor's registration details, and start a share with one without a code. Verified doctors see a “List me” choice at /doctor; leaving verified status unlists them automatically.", off: "The list is hidden and /api/share refuses directory searches and sharing by directory id; sharing by code works as before. Listing choices are kept.", deps: "Migration 20261214000000_doctor_directory; Patients share records with a doctor (on).", layer: "Server (/api/share, /api/doctor) and database (only verified, listed doctors are ever returned)." },
  doctor_brief: { label: "Doctor Intelligence Brief", on: "A verified doctor with an active share sees “Open brief”: one structured, read-only summary of what the patient shared (medicines current vs stopped, allergies, test results with dates and units, documents and whether they were read, and “Information to clarify”), every fact linked to its source. If the patient ticked it, a short AI overview is added, checked against the facts before it is shown.", off: "“Open brief” is hidden and /api/doctor refuses the brief actions. Doctors can still open each shared part on its own.", deps: "record_sharing on (and verified doctors). The AI overview also needs the AI key; it is only ever written for shares where the patient allowed it.", layer: "Server (/api/doctor) and database (doctor_brief_data / doctor_brief_source re-check the share, the doctor's verification and the scope on every request)" },
  record_sharing: { label: "Patients share records with a doctor", on: "Signed-in people see “Share with a doctor”: they enter a verified doctor's code, choose which parts of their record (basic details, allergies, medicines, history, test results, list of documents), for 1, 7 or 30 days, and can stop at any time. The doctor reads the live record at /doctor while the share lasts; every opening is logged and shown to the patient. Files are not shared.", off: "The screen is hidden, /api/share refuses requests, and doctors can't open shared records. Shares and the access log are kept.", deps: "Doctor verification (doctor_onboarding) with at least one verified doctor, migration 20261127000000_record_sharing, and consent wording reviewed by counsel.", layer: "Backend (server and database refuse)", sensitive: true },
  doctor_onboarding: { label: "Doctor sign-up and verification", on: "Doctors can open app.doctine.com/doctor/, enter their registration details and upload their registration certificate, degree and photo ID for verification. Reviewers with the doctors.verify permission check them against the official register in Doctor verification.", off: "/api/doctor refuses every request and the doctor page says sign-up isn't open. Applications already made are kept.", deps: "Migration 20261126000000_doctor_onboarding, a privacy notice for doctors' identity documents reviewed by counsel, and a reviewer trained on the verification checklist. Nothing is shown to patients and there are no consultations in this phase.", layer: "Backend (server refuses)", sensitive: true },
  guardian: { label: "Guardian (safety alerts)", on: "People can switch Guardian on in the app: an SOS button, \"Are you OK?\" check-ins and trusted contacts. No messages are sent automatically until a messaging provider is connected; the app shows people how to call or message their contacts themselves.", off: "Guardian is hidden in the app and /api/guardian refuses requests. Existing alerts and contacts are kept.", deps: "Migration 20261125000000_guardian, GUARDIAN_LINK_SECRET for contact links, and a clinical and legal review of the wording.", layer: "Backend (server refuses) and the app menu", sensitive: true },
  ai_actions: { label: "Assistant can propose actions", on: "The records assistant may propose a reminder time for a medicine already listed. Nothing is saved until the person reviews it in the medicine editor and presses Save; the app does the saving.", off: "Requests like \"remind me…\" get a polite refusal.", deps: "The orchestrated assistant, a server ORCHESTRATOR_SECRET, and a doctor's review of the wording.", layer: "Backend (server refuses)", sensitive: true },
  ai_orchestrator: { label: "Orchestrated records assistant", on: "Signed-in people who consent and tick “Use my saved reports” get answers from /api/assist: their own records retrieved and checked by the server, facts shown with sources, and an AI explanation that is validated before it is shown.", off: "/api/assist refuses every request. The chat assistant is unchanged.", deps: "The AI assistant and gateway switches must also be on, plus a doctor's review of its answers.", layer: "Backend (server refuses)", sensitive: true },
  ai_gateway: { label: "Health-records gateway (read-only)", on: "Signed-in people can query their own records through /api/gateway: lab history, medicines, allergies, history. Read-only; the database limits each person to their own rows.", off: "The gateway refuses every request. Nothing else changes.", deps: "Nothing extra. The assistant does not use it until it is connected and the AI switch is on.", layer: "Backend (server refuses)", sensitive: true },
  ai_assistant: { label: "AI assistant and AI document reading", on: "People who give consent can chat with the assistant and send photos for AI reading through the server.", off: "The server refuses all AI requests. Emergency guidance still works. Nothing is sent to the AI provider.", deps: "An AI provider key on the server, user consent, legal review and the provider agreement.", layer: "Backend (server refuses) and app (hides the assistant)", sensitive: true },
  document_upload: { label: "Storing document files", on: "Original documents and page images are stored in private storage.", off: "No new files are stored. Records still save; their files stay on the person's device and are stored when this is back on.", deps: "Supabase Storage. Maintenance mode also pauses this.", layer: "Backend (database storage policy) and app", sensitive: false },
  pdf_reading: { label: "Reading PDFs into records", on: "The app reads text out of uploaded PDFs to suggest record details.", off: "PDFs can still be attached; people type the details themselves.", deps: "Runs in the person's browser; no server dependency.", layer: "App only", sensitive: false },
  registrations: { label: "New account sign-ups", on: "Anyone can create a Doctine account.", off: "New accounts are refused. Existing accounts can always sign in.", deps: "The Supabase Auth hook “Before User Created” must point to public.hook_before_user_created. Until it does, this switch is not enforced.", layer: "Backend (Supabase Auth hook)", sensitive: false },
  sample_data: { label: "Sample records for new people", on: "The sign-in screen offers to explore Doctine with fictional records.", off: "The sample option is not offered.", deps: "None.", layer: "App only", sensitive: false },
};
async function waitForPropagation(key, enabled, el) {
  el.innerHTML = `<span class="st info">Checking the live app…</span>`;
  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, i ? 5000 : 1500));
    try { const c = await (await fetch("/api/config", { cache: "no-store" })).json(); if (c.features && c.features[key] === enabled) { el.innerHTML = `<span class="st good">Live in the app</span>`; return; } } catch {}
  }
  el.innerHTML = `<span class="st warn">Not confirmed yet</span> <span class="muted">Server caches can take up to a minute; reload to check.</span>`;
}
VIEWS.flags = async (v, seq) => {
  const flags = (await api("flags")).filter((f) => f.key !== "maintenance");
  if (stale(seq)) return;
  v.innerHTML = `<p class="lead">Each switch changes what Doctine actually does, at the layer shown. Every change needs a reason, is recorded in the audit log, and is confirmed against the live app.</p>
  <div class="grid cols-2">${flags.map((f) => { const i = FLAG_INFO[f.key] || { label: f.key, on: "", off: "", deps: "", layer: "" };
    return `<section class="card flag" data-flag="${esc(f.key)}"><div><h3>${esc(i.label)} ${i.sensitive ? `<span class="st warn">Sensitive</span>` : ""}</h3><div class="row" style="margin-top:4px">${f.enabled ? `<span class="st good">On</span>` : `<span class="st none">Off</span>`}<span class="muted" style="font-size:12px">${f.updated_by ? `changed by ${esc(f.updated_by)} ` : ""}${f.updated_at ? ago(f.updated_at) : "never changed"}</span></div><div id="prop-${esc(f.key)}" style="margin-top:6px"></div></div>
      <button class="switch" role="switch" aria-checked="${f.enabled}" aria-label="${esc(i.label)}" data-k="${esc(f.key)}" ${can(f.key === "ai_assistant" || f.key === "ai_gateway" || f.key === "ai_orchestrator" || f.key === "ai_actions" || f.key === "guardian" || f.key === "doctor_onboarding" || f.key === "record_sharing" || f.key === "doctor_brief" || f.key === "doctor_directory" || f.key === "consultation_requests" ? "ai.manage" : "flags.manage") ? "" : "disabled"}></button>
      ${f.key === "ai_assistant" || f.key === "ai_gateway" || f.key === "ai_orchestrator" || f.key === "ai_actions" || f.key === "guardian" || f.key === "doctor_onboarding" || f.key === "record_sharing" || f.key === "doctor_brief" || f.key === "doctor_directory" || f.key === "consultation_requests" ? `<p class="hint" style="grid-column:1/-1;margin:0">Founder only. Never switched on automatically.</p>` : ""}
      <div class="grid2"><div><b>When on</b>${esc(i.on)}</div><div><b>When off</b>${esc(i.off)}</div><div><b>Depends on</b>${esc(i.deps)}</div><div><b>Enforced by</b>${esc(i.layer)}</div></div></section>`; }).join("")}</div>
  ${can("flags.manage") ? "" : `<p class="hint" style="margin-top:10px">Your permissions show switches but do not change them.</p>`}`;
  $$(".switch[data-k]", v).forEach((b) => b.onclick = async () => {
    const k = b.dataset.k, on = b.getAttribute("aria-checked") !== "true", i = FLAG_INFO[k] || { label: k };
    const warn = k === "ai_assistant" && on ? `<div class="callout bad" style="margin:8px 0">${ic("info")}<span>Turn this on only when the provider agreement, consent wording, legal review and safety review are all in place. Health information will be sent to the AI provider for people who consent.</span></div>` : "";
    const r = await confirmBox(`Turn ${on ? "on" : "off"}: ${i.label}?`, esc(on ? i.on : i.off), { reason: true, danger: !on || i.sensitive, button: on ? "Turn on" : "Turn off", extra: warn });
    if (r === null) return;
    try { await api("set_flag", { key: k, enabled: on, reason: r }); toast("Switch changed. Checking the live app…"); await reloadView("flags", v); const el = $("#prop-" + k); if (el) waitForPropagation(k, on, el); } catch (e) { toast(ERR[e.code] || "Not changed.", true); }
  });
};

/* Maintenance */
VIEWS.maintenance = async (v, seq) => {
  const all = await api("flags"); if (stale(seq)) return;
  const m = all.find((f) => f.key === "maintenance") || { enabled: false, value: {} }, reg = all.find((f) => f.key === "registrations");
  const val = m.value || {}, win = val.starts_at && val.ends_at, onNow = m.on_now, manage = can("maintenance.manage");
  const toLocal = (s) => (s ? new Date(Date.parse(s) + IST).toISOString().slice(0, 16) : ""), fromLocal = (s) => (s ? new Date(s + ":00+05:30").toISOString() : null);
  v.innerHTML = `<div class="grid cols-2">
    ${card("Maintenance mode", "", `<div class="row" style="margin-bottom:10px">${onNow ? `<span class="st warn">On now</span>` : `<span class="st good">Off</span>`}${m.enabled ? `<span class="tag">switched on by hand</span>` : ""}${win ? `<span class="tag">window ${esc(dt(val.starts_at))} → ${esc(dt(val.ends_at))}</span>` : ""}</div>
      <p class="muted" style="margin-top:0">While on: the app shows your message to everyone; new document files are refused by the database (records still save); the AI assistant is refused by the server; new sign-ups are refused once the Auth hook is enabled. People can still sign in, read and edit their records.</p>
      <label class="f" for="mm">Message shown in the app</label><textarea id="mm" maxlength="300" ${manage ? "" : "disabled"} placeholder="For example: Doctine is being updated. File uploads pause until 10:00 IST.">${esc(val.message || "")}</textarea>
      <div class="callout warn" style="margin-top:8px"><span><b>Preview:</b> <span id="mprev">${esc(val.message || "Doctine is being updated.")}</span> Your records are safe and you can keep using Doctine; new file uploads and the assistant are paused for now.</span></div>
      ${manage ? `<div class="row" style="margin-top:12px">${m.enabled ? `<button class="btn" id="msave">Update message</button><button class="btn primary" id="moff">Turn off now</button>` : `<button class="btn danger solid" id="mon">Turn on now</button>`}</div>` : `<p class="hint">Only the Founder, or a Co-Founder given the maintenance permission, can change this.</p>`}`, { foot: `Last changed ${m.updated_by ? "by " + esc(m.updated_by) + " " : ""}${m.updated_at ? ago(m.updated_at) : "never"}` })}
    ${card("Schedule a maintenance window", "Turns on and off by itself between these times. It is checked each time the app loads, so no background job is needed.", `
      <div class="row"><div><label class="f" for="ms">Starts (IST)</label><input id="ms" type="datetime-local" value="${toLocal(val.starts_at)}" ${manage ? "" : "disabled"}></div><div><label class="f" for="me">Ends (IST)</label><input id="me" type="datetime-local" value="${toLocal(val.ends_at)}" ${manage ? "" : "disabled"}></div></div>
      ${manage ? `<div class="row" style="margin-top:12px"><button class="btn primary" id="mwin">Save window</button>${win ? `<button class="btn ghost" id="mclr">Clear window</button>` : ""}</div>` : ""}
      <div class="section" style="margin:20px 0 6px"><h2 style="font-size:13px">Related controls</h2></div>
      <div class="li" style="padding:6px 0"><span class="t"><div>New account sign-ups</div><div class="muted">${reg && reg.enabled ? "On" : "Off"} · needs the Supabase Auth hook to be enforced</div></span><a class="btn sm" href="#/flags">Feature switches</a></div>
      <div class="li" style="padding:6px 0"><span class="t"><div>Tell people in advance</div><div class="muted">Publish an announcement</div></span><a class="btn sm" href="#/announcements">Announcements</a></div>`)}
  </div>`;
  const mm = $("#mm"); mm.oninput = () => { $("#mprev").textContent = mm.value || "Doctine is being updated."; };
  const go = async (enabled, label, starts = val.starts_at || null, ends = val.ends_at || null) => {
    const r = await confirmBox(label + "?", enabled ? "Everyone using Doctine will see the message; uploads, the assistant and (with the hook) sign-ups pause." : "Doctine returns to normal unless a scheduled window is active.", { reason: true, danger: enabled, button: label });
    if (r === null) return;
    try { const out = await api("set_maintenance", { enabled, message: mm.value, starts_at: starts, ends_at: ends, reason: r }); toast(out.on_now ? "Maintenance is on." : "Maintenance is off."); reloadView("maintenance", v); } catch (e) { toast(ERR[e.code] || "Not changed.", true); }
  };
  const a = $("#mon"), b = $("#moff"), c = $("#msave"), w = $("#mwin"), x = $("#mclr");
  if (a) a.onclick = () => go(true, "Turn maintenance on"); if (b) b.onclick = () => go(false, "Turn maintenance off"); if (c) c.onclick = () => go(true, "Update the message");
  if (w) w.onclick = () => { const s = fromLocal($("#ms").value), e = fromLocal($("#me").value); if (!s || !e || e <= s) return toast("Choose a start and an end after it.", true); go(m.enabled, "Save the maintenance window", s, e); };
  if (x) x.onclick = () => go(m.enabled, "Clear the maintenance window", null, null);
};

/* Announcements */
VIEWS.announcements = async (v, seq) => {
  const list = await api("announcements"); if (stale(seq)) return;
  const stl = (a) => (a.live ? `<span class="st good">Showing now</span>` : a.status === "published" ? (a.ends_at && Date.parse(a.ends_at) < Date.now() ? `<span class="st none">Expired</span>` : `<span class="st info">Scheduled</span>`) : a.status === "archived" ? `<span class="st none">Unpublished</span>` : `<span class="st none">Draft</span>`);
  v.innerHTML = `<div class="row" style="margin-bottom:12px"><p class="lead" style="margin:0">Published announcements show as a banner in the app between their dates (checked each time the app loads). People can dismiss them.</p><span class="spacer"></span>${can("content.edit") ? `<button class="btn primary" id="na">New announcement</button>` : ""}</div>
    <div class="card">${list.length ? `<div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Title</th><th>Type</th><th>Audience</th><th>Status</th><th>Shows</th><th>Updated</th><th></th></tr></thead><tbody>${list.map((a) => `<tr><td><b>${esc(a.title)}</b><div class="muted trunc">${esc(a.body)}</div></td><td>${esc(a.kind)}</td><td>${a.audience === "all" ? "Everyone" : "Signed-in people"}</td><td>${stl(a)}</td><td class="muted">${a.starts_at ? dt(a.starts_at) : "Now"} → ${a.ends_at ? dt(a.ends_at) : "until unpublished"}</td><td>${ago(a.updated_at)}</td><td>${can("content.edit") && (a.status !== "published" || can("content.publish")) ? `<button class="btn sm" data-id="${esc(a.id)}">Edit</button>` : ""}</td></tr>`).join("")}</tbody></table></div>` : `<div class="card-b">${none("No announcements yet.", "None yet")}</div>`}</div>`;
  const toLocal = (s) => (s ? new Date(Date.parse(s) + IST).toISOString().slice(0, 16) : ""), fromLocal = (s) => (s ? new Date(s + ":00+05:30").toISOString() : "");
  const edit = (a = { kind: "product", status: "draft", audience: "signed_in" }) => {
    const d = document.createElement("dialog"); d.style.width = "min(600px,calc(100% - 32px))";
    d.innerHTML = `<form><h3>${a.id ? "Edit announcement" : "New announcement"}</h3>
      <div class="row"><div><label class="f" for="ak">Type</label><select id="ak">${[["service", "Service notice"], ["maintenance", "Maintenance"], ["product", "Product update"]].map(([k, t]) => `<option value="${k}" ${a.kind === k ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      <div><label class="f" for="aa">Audience</label><select id="aa"><option value="signed_in" ${a.audience !== "all" ? "selected" : ""}>Signed-in people</option><option value="all" ${a.audience === "all" ? "selected" : ""}>Everyone (also the sign-in screen)</option></select></div></div>
      <label class="f" for="at">Title</label><input id="at" type="text" maxlength="120" style="width:100%" value="${esc(a.title || "")}" required>
      <label class="f" for="ab">Message</label><textarea id="ab" maxlength="600">${esc(a.body || "")}</textarea>
      <div class="row"><div><label class="f" for="as">Show from (IST, optional)</label><input id="as" type="datetime-local" value="${toLocal(a.starts_at)}"></div><div><label class="f" for="ae">Until (IST, optional)</label><input id="ae" type="datetime-local" value="${toLocal(a.ends_at)}"></div></div>
      <label class="f">Preview</label><div id="apv"></div>
      <p class="err" id="aerr" role="alert"></p>
      ${can("content.publish") ? "" : `<p class="hint">You can save drafts. Publishing needs the publish permission from the Founder.</p>`}
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" type="button" id="ac">Cancel</button>${a.id && a.status === "published" && can("content.publish") ? `<button class="btn" type="button" data-s="archived">Unpublish</button>` : ""}${a.status !== "published" ? `<button class="btn" type="button" data-s="draft">Save draft</button>` : ""}${can("content.publish") ? `<button class="btn primary" type="button" data-s="published">Publish</button>` : ""}</div></form>`;
    showEditor(d);
    const pv = () => { $("#apv", d).innerHTML = `<div class="callout ${$("#ak", d).value === "maintenance" ? "warn" : ""}"><span><b>${esc($("#at", d).value || "Title")}</b>${$("#ab", d).value ? " " + esc($("#ab", d).value) : ""}</span></div>`; };
    pv(); d.addEventListener("input", pv); d.addEventListener("change", pv);
    $("#ac", d).onclick = () => { d.close(); d.remove(); };
    $$("[data-s]", d).forEach((b) => b.onclick = singleSave(d, async () => {
      if (!$("#at", d).value.trim()) { $("#aerr", d).textContent = "Add a title."; return; }
      if ($("#as", d).value && $("#ae", d).value && $("#ae", d).value <= $("#as", d).value) { $("#aerr", d).textContent = "The end must be after the start."; return; }
      try { await api("announcement_save", { data: { id: a.id, kind: $("#ak", d).value, audience: $("#aa", d).value, title: $("#at", d).value, body: $("#ab", d).value, status: b.dataset.s, starts_at: fromLocal($("#as", d).value), ends_at: fromLocal($("#ae", d).value) } }); d.close(); d.remove(); toast(b.dataset.s === "published" ? "Published." : b.dataset.s === "archived" ? "Unpublished." : "Draft saved."); reloadView("announcements", v); }
      catch (e) { $("#aerr", d).innerHTML = errText(e); }
    }));
  };
  const na = $("#na"); if (na) na.onclick = () => edit();
  $$("[data-id]", v).forEach((b) => b.onclick = () => edit(list.find((x) => x.id === b.dataset.id)));
};

/* Leadership: the Founder and Co-Founders */
const PRESETS = [["standard", "Standard (least privilege)"], ["product", "Product"], ["support", "Support lead"], ["analyst", "Analytics only"], ["auditor", "Auditor"], ["operations", "Operations (every grantable permission)"]];
function permEditor(cat, selected) {
  const groups = {}; for (const p of cat.permissions) (groups[p.group] = groups[p.group] || []).push(p);
  return `<div class="perm-ed">${Object.entries(groups).map(([g, ps]) => `<fieldset class="perm-g"><legend>${esc(g)}</legend>${ps.map((p) => `<label class="perm${p.founder_only ? " locked" : ""}"><input type="checkbox" data-perm="${esc(p.key)}" ${!p.founder_only && selected.includes(p.key) ? "checked" : ""} ${p.founder_only ? "disabled" : ""}><span>${esc(p.label)}<small class="mono">${esc(p.key)}</small></span>${p.founder_only ? `<span class="tag">Founder only</span>` : ""}</label>`).join("")}</fieldset>`).join("")}</div>`;
}
const readPerms = (root) => $$("[data-perm]", root).filter((x) => x.checked && !x.disabled).map((x) => x.dataset.perm);
function bindPresets(root, cat) {
  const sel = $("[data-preset]", root); if (!sel) return;
  sel.onchange = () => { const list = cat.presets[sel.value]; if (!list) return; $$("[data-perm]", root).forEach((x) => { if (!x.disabled) x.checked = list.includes(x.dataset.perm); }); };
}
const presetSelect = () => `<label class="f" for="pps">Start from a preset</label><select id="pps" data-preset><option value="">Choose…</option>${PRESETS.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join("")}</select>`;
const INVITE_ST = { pending: ["Pending", "info"], accepted: ["Accepted", "good"], revoked: ["Revoked", "none"], expired: ["Expired", "warn"] };
const DELIVERY = { email_sent: "Invitation email sent", email_failed: "Email not sent", existing_account: "Has an account: signs in at /admin" };
VIEWS.team = async (v, seq) => {
  const manage = can("team.manage");
  const [t, cat] = await Promise.all([api("team"), manage ? api("perm_catalog") : null]); if (stale(seq)) return;
  const meId = A.session && A.session.user.id, ms = t.members || [];
  v.innerHTML = `<div class="row" style="margin-bottom:12px"><p class="lead" style="margin:0">${manage ? "One Founder and any number of Co-Founders, each with their own permissions. Access is by invitation only, and two-step sign-in is required for everyone." : "Doctine's leadership. Only the Founder invites Co-Founders and sets their permissions."}</p><span class="spacer"></span>${manage ? `<button class="btn primary" id="tinv">Invite a Co-Founder</button>` : ""}</div>
  <div class="card"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Member</th><th>Title</th><th>Access</th><th>Two-step sign-in</th><th>Permissions</th><th>Last sign-in</th><th>Last admin action</th><th>Added</th>${manage ? "<th></th>" : ""}</tr></thead><tbody>
    ${ms.map((m) => `<tr data-member="${esc(m.user_id)}"><td>${esc(m.email)}${m.user_id === meId ? ` <span class="muted">(you)</span>` : ""}</td><td>${titleBadge(m.role, m.title)}</td><td>${m.status === "active" ? `<span class="st good">Active</span>` : `<span class="st bad">Suspended</span>`}</td><td>${m.mfa ? `<span class="st good">On</span>` : `<span class="st warn">Not set up</span>`}</td>
      <td>${m.role === "founder" ? "All, including governance" : m.permissions ? `${n(m.permissions.length)} permission${m.permissions.length === 1 ? "" : "s"}` : `<span class="muted">Visible to the Founder</span>`}</td><td>${ago(m.last_sign_in_at)}</td><td>${ago(m.last_admin_action)}</td><td>${dt(m.added_at, false)}${m.added_by ? `<div class="muted">by ${esc(m.added_by)}</div>` : ""}</td>
      ${manage ? `<td>${m.role === "founder" ? `<span class="muted" title="The Founder cannot be changed from the console">Protected</span>` : `<button class="btn sm" data-manage="${esc(m.user_id)}">Manage</button>`}</td>` : ""}</tr>`).join("")}
  </tbody></table></div></div>
  ${manage ? `${section("Invitations", "Invitations expire after 7 days. Only the invited email, once verified, can accept.")}<div class="card">${(t.invites || []).length ? `<div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Email</th><th>Status</th><th>Delivery</th><th>Permissions</th><th>Invited</th><th>Expires / accepted</th><th></th></tr></thead><tbody>${t.invites.map((i) => { const st = INVITE_ST[i.state] || [i.state, "none"]; return `<tr><td>${esc(i.email)}</td><td><span class="st ${st[1]}">${st[0]}</span></td><td class="muted">${esc(DELIVERY[i.delivery] || "—")}</td><td>${n((i.permissions || []).length)}</td><td>${dt(i.created_at)}<div class="muted">by ${esc(i.invited_by || "—")}</div></td><td>${i.accepted_at ? dt(i.accepted_at) : i.revoked_at ? "revoked " + dt(i.revoked_at) : dt(i.expires_at)}</td><td>${i.state === "pending" ? `<button class="btn sm ghost" data-revoke="${esc(i.id)}">Revoke</button>` : ""}</td></tr>`; }).join("")}</tbody></table></div>` : `<div class="card-b">${none("No invitations yet.", "None yet")}</div>`}</div>` : ""}
  ${section("How leadership access works")}
  <div class="grid cols-2">
    ${card("Founder", "", `<ul class="plain"><li>Holds every permission, including governance: inviting and removing Co-Founders, setting their permissions, security policy and the AI switch.</li><li>There is exactly one Founder. No Co-Founder can change, suspend or remove the Founder, or take ownership, from the console or by calling the server directly.</li><li>Patient medical data stays out of reach for the Founder too.</li></ul>`)}
    ${card("Co-Founders", "", `<ul class="plain"><li>Each has an individual login and individual permissions, chosen by the Founder (read-only or manage, section by section).</li><li>Changes apply on their very next request. Suspension removes access at once and ends their sessions.</li><li>Never available to a Co-Founder: managing leadership, security settings, the AI switch, secrets, database or storage settings.</li></ul>`)}
  </div>
  ${can("audit.view") ? `<p class="hint" style="margin-top:10px">Invitations, permission changes and sign-ins are recorded in the <a href="#/audit">audit log</a>.</p>` : ""}`;
  if (!manage) return;
  const reload = () => reloadView("team", v);
  $("#tinv").onclick = () => {
    const d = document.createElement("dialog"); d.className = "wide";
    d.innerHTML = `<form><h3>Invite a Co-Founder</h3><p class="muted" style="margin-top:0">They get the title ${titleBadge("co_founder")} and only the permissions you choose. Someone without a Doctine account gets an invitation email; someone with one signs in at app.doctine.com/admin to accept.</p>
      <label class="f" for="te">Email</label><input id="te" type="email" style="width:100%" required autocomplete="off">
      ${presetSelect()}${permEditor(cat, cat.presets.standard)}
      <label class="f" for="tir">Reason (recorded in the audit log)</label><textarea id="tir" maxlength="500" placeholder="For example: joining as product lead"></textarea>
      <p class="err" id="terr" role="alert"></p>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" type="button" id="x2">Cancel</button><button class="btn primary">Send invitation</button></div></form>`;
    showEditor(d); bindPresets(d, cat); $("#x2", d).onclick = () => { d.close(); d.remove(); };
    $("form", d).onsubmit = async (e) => {
      e.preventDefault(); const email = $("#te", d).value.trim(), reason = $("#tir", d).value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $("#terr", d).textContent = "Enter an email address."; return; }
      if (!reason) { $("#terr", d).textContent = "Please give a reason."; return; }
      const sb = $("button.primary", d); if (sb.disabled) return; sb.disabled = true; sb.textContent = "Sending…"; // one invitation per click
      try {
        const out = await api("invite", { email, permissions: readPerms(d), reason });
        if (out && out.ok === false) { sb.disabled = false; sb.textContent = "Send invitation"; $("#terr", d).textContent = out.error === "already_member" ? "That account is already in the leadership team." : "Not sent."; return; }
        d.close(); d.remove();
        toast(out.delivery === "email_sent" ? `Invitation emailed to ${email}. It expires in 7 days.` : out.delivery === "existing_account" ? `${email} already has a Doctine account: ask them to sign in at app.doctine.com/admin to accept.` : `Invitation recorded, but the email could not be sent (Supabase may be limiting emails). Ask ${email} to create a Doctine account and sign in at /admin, or revoke and try later.`, out.delivery === "email_failed");
        reload();
      } catch (er) { sb.disabled = false; sb.textContent = "Send invitation"; $("#terr", d).innerHTML = errText(er); }
    };
  };
  $$("[data-revoke]", v).forEach((b) => b.onclick = async () => {
    const r = await confirmBox("Revoke this invitation?", "The link stops working. No account is deleted.", { reason: true, button: "Revoke" }); if (r === null) return;
    try { await api("invite_revoke", { id: b.dataset.revoke, reason: r }); toast("Invitation revoked."); reload(); } catch (e) { toast(ERR[e.code] || "Not changed.", true); }
  });
  $$("[data-manage]", v).forEach((b) => b.onclick = () => {
    const m = ms.find((x) => x.user_id === b.dataset.manage), D = drawer(m.email, `${m.status === "active" ? "Active" : "Suspended"} · ${m.mfa ? "two-step sign-in on" : "two-step sign-in not set up"}`);
    D.body.innerHTML = `<div class="row" style="margin-bottom:10px">${titleBadge(m.role, m.title)}${m.status === "active" ? `<span class="st good">Active</span>` : `<span class="st bad">Suspended</span>`}</div>
      <h4>Permissions</h4><p class="hint" style="margin-top:0">Read-only and manage permissions are separate. Founder-only permissions can never be granted.</p>
      ${presetSelect()}${permEditor(cat, m.permissions || [])}
      <div class="row" style="margin-top:14px"><button class="btn primary" id="msave">Save permissions</button>${m.status === "active" ? `<button class="btn danger" id="msus">Suspend access</button>` : `<button class="btn" id="mre">Reactivate</button>`}<button class="btn ghost" id="mrm">Remove from leadership</button></div>
      <p class="hint">Removing ends their leadership access and sessions; their Doctine account and records are not touched.</p>`;
    bindPresets(D.body, cat);
    const set = async (status, title, danger, permissions) => {
      const r = await confirmBox(title, esc(m.email), { reason: true, danger, button: "Confirm" }); if (r === null) return;
      try { const out = await api("member_set", { id: m.user_id, status, permissions, reason: r });
        if (out && out.ok === false) return toast(out.error === "founder_protected" ? "The Founder cannot be changed." : out.error === "not_on_yourself" ? "You cannot change your own membership." : "Not changed.", true);
        toast("Saved. It applies on their next request."); if (D.el.isConnected) closeDrawer(); reload(); } catch (e) { toast(ERR[e.code] || "Not changed.", true); }
    };
    $("#msave", D.body).onclick = () => set(m.status, "Save these permissions?", false, readPerms(D.body));
    const su = $("#msus", D.body); if (su) su.onclick = () => set("suspended", "Suspend this Co-Founder's access?", true, null);
    const re = $("#mre", D.body); if (re) re.onclick = () => set("active", "Reactivate this Co-Founder?", false, null);
    $("#mrm", D.body).onclick = () => set("removed", "Remove this person from leadership?", true, null);
  });
};

/* Database overview: what is stored, never what is in it */
const AREA_ORDER = ["Health data", "Consent", "App data", "Support and product", "Administration", "Operations", "Measurements"];
VIEWS.data = async (v, seq) => {
  const p = periodRange(); const d = await api("data_overview", p); if (stale(seq)) return;
  const tables = d.tables || [], buckets = d.buckets || [], rlsOff = tables.filter((t) => !t.rls);
  const sBytes = buckets.reduce((a, b) => a + (+b.bytes || 0), 0), sFiles = buckets.reduce((a, b) => a + (+b.objects || 0), 0);
  const areas = [...new Set([...AREA_ORDER, ...tables.map((t) => t.area)])].filter((a) => tables.some((t) => t.area === a));
  const health = tables.filter((t) => t.area === "Health data");
  v.innerHTML = `<div class="callout" style="margin-bottom:12px">${ic("lock")}<span>What Doctine stores, table by table: counts, growth, size and security, never the contents. Health tables are counted, not opened, by design. Generated ${dt(d.generated_at)} IST.</span></div>
  <div class="grid kpis">
    ${kpi({ id: "d-acc", label: "Accounts", value: d.accounts, meta: `<span class="muted">${n(d.accounts_new)} new in ${esc(p.label.toLowerCase())}</span>`, href: can("users.view") ? "#/users" : undefined })}
    ${kpi({ id: "d-size", label: "Database size", display: bytes(d.database_bytes), meta: `<span class="muted">${n(tables.length)} tables</span>` })}
    ${kpi({ id: "d-files", label: "Files in storage", value: sFiles, meta: `<span class="muted">${bytes(sBytes)} in ${n(buckets.length)} bucket${buckets.length === 1 ? "" : "s"}</span>` })}
    ${kpi({ id: "d-rls", label: "Tables without row-level security", value: rlsOff.length, meta: rlsOff.length ? `<span class="st bad">Needs attention</span>` : `<span class="st good">All protected</span>` })}
  </div>
  <div class="grid cols-2" style="margin-top:12px">
    ${card("Where health data is", "Rows per health table", hbars(health.filter((t) => +t.rows > 0).sort((a, b) => b.rows - a.rows).map((t) => ({ label: t.purpose, value: +t.rows })), {}), {})}
    ${card("Storage buckets", "Files and space used", buckets.length ? `<div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Bucket</th><th>Access</th><th class="num">Files</th><th class="num">Size</th><th class="num">New</th></tr></thead><tbody>${buckets.map((b) => `<tr><td class="mono">${esc(b.id)}</td><td>${b.public ? `<span class="st bad">Public</span>` : `<span class="st good">Private</span>`}</td><td class="num">${n(b.objects)}</td><td class="num">${bytes(b.bytes)}</td><td class="num">${n(b.new_in_period)}</td></tr>`).join("")}</tbody></table></div>` : none("No storage buckets."), {})}
  </div>
  ${areas.map((a) => `${section(a)}<div class="card"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th>Table</th><th class="num">Rows</th><th class="num">New in period</th><th>Last write</th><th class="num">Size</th><th>Row-level security</th></tr></thead><tbody>
    ${tables.filter((t) => t.area === a).map((t) => `<tr data-table="${esc(t.schema + "." + t.table)}"><td><b>${esc(t.purpose)}</b><div class="muted mono">${esc(t.schema)}.${esc(t.table)}</div></td><td class="num">${t.estimated ? "≈" : ""}${n(t.rows)}</td><td class="num">${t.new_in_period == null ? `<span class="muted">—</span>` : n(t.new_in_period)}</td><td>${t.last_write ? ago(t.last_write) : `<span class="muted">—</span>`}</td><td class="num">${bytes(t.bytes)}</td>
      <td>${t.rls ? `<span class="st good">On</span> <span class="muted">${t.schema === "private" ? "server functions only" : `${n(t.policies)} polic${t.policies === 1 ? "y" : "ies"}${t.browser_access ? " · each person reaches only their own rows" : ""}`}</span>` : `<span class="st bad">Off</span>`}</td></tr>`).join("")}
  </tbody></table></div></div>`).join("")}
  <p class="hint" style="margin-top:12px">Looking inside individual rows is deliberately not possible here. The Supabase dashboard's Table Editor can, but Doctine does not record who looks there, so keep that access to the Founder and use it only when there is no other way.</p>`;
};

/* Support requests (people write in from the app's Settings → Help and feedback) */
const SUP_ST = { new: ["New", "info"], open: ["Open", "warn"], waiting: ["Waiting for the person", "none"], resolved: ["Resolved", "good"], closed: ["Closed", "none"] };
const SUP_CAT = { account: "Account", sign_in: "Signing in", records: "Records", documents: "Documents", medicines: "Medicines", privacy: "Privacy", bug: "Something broken", other: "Other" };
const SQ = { status: "", mine: false, page: 1 };
const hrs = (h) => (h == null ? null : h < 1 ? Math.round(h * 60) + " min" : h < 48 ? (Math.round(h * 10) / 10) + " h" : (Math.round(h / 2.4) / 10) + " days");
VIEWS.support = async (v, seq) => {
  const p = periodRange();
  const [d, po] = await Promise.all([api("support_list", SQ), api("product_overview", p).catch(() => null)]); if (stale(seq)) return;
  const c = d.counts, s = po && po.support, pages = Math.max(1, Math.ceil((d.total || 0) / 25));
  if (SQ.page > pages) { SQ.page = pages; return reloadView("support", v); }
  v.innerHTML = `<div class="callout" style="margin-bottom:12px">${ic("info")}<span>People write in from the app (Settings → Help and feedback). Never ask them to send medical records, results or prescriptions here: support can help without them. Opening a request is recorded in the audit log.</span></div>
  <div class="grid kpis">
    ${kpi({ id: "s-new", label: "New requests", value: c.new, meta: `<span class="muted">not yet opened by the team</span>` })}
    ${kpi({ id: "s-open", label: "Open", value: c.open, meta: `<span class="muted">${n(c.unassigned)} unassigned</span>` })}
    ${kpi({ id: "s-wait", label: "Waiting for the person", value: c.waiting })}
    ${kpi({ id: "s-first", label: "First response (30 days)", ...(c.first_response_hours == null ? { state: "insufficient", meta: "No replies sent in the last 30 days." } : { display: hrs(+c.first_response_hours), meta: `<span class="muted">average; ${n(c.resolved_30d)} resolved, typically in ${hrs(+c.resolution_hours) || "—"}</span>` }) })}
  </div>
  ${s ? card("Support requests over time", `${esc(p.label)}: opened and resolved per day (IST)`, chart(s.daily, [{ key: "created", label: "Opened", color: S1, type: "bar" }, { key: "resolved", label: "Resolved", color: S3, type: "bar" }], { ytitle: "Requests", wide: true, height: 200, zeroText: "No support requests were opened or resolved in this period." }), { style: "margin-top:12px" }) : ""}
  <div class="card" style="margin-top:12px"><div class="toolbar"><div class="seg" role="group" aria-label="Status">${[["", "All"], ["new", "New"], ["open", "Open"], ["waiting", "Waiting"], ["resolved", "Resolved"], ["closed", "Closed"]].map(([k, t]) => `<button data-ss="${k}" aria-pressed="${SQ.status === k}">${t}</button>`).join("")}</div>
    <label class="row" style="gap:6px;font-size:13px"><input type="checkbox" id="smine" ${SQ.mine ? "checked" : ""}> Assigned to me</label><span class="spacer"></span><span class="muted" style="font-size:12px">${n(d.total)} request${d.total === 1 ? "" : "s"}</span></div>
  ${d.rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>Ref</th><th>Subject</th><th>Topic</th><th>Status</th><th>Priority</th><th>Assigned</th><th>Updated</th></tr></thead><tbody>${d.rows.map((r) => `<tr class="click" data-sup="${esc(r.id)}" tabindex="0"><td class="mono">${esc(r.ref)}</td><td><b>${esc(r.subject)}</b>${r.awaiting_staff && ["new", "open"].includes(r.status) ? ` <span class="st warn">Needs a reply</span>` : ""}<div class="muted">${n(r.messages)} message${r.messages === 1 ? "" : "s"}</div></td><td>${esc(SUP_CAT[r.category] || r.category)}</td><td><span class="st ${(SUP_ST[r.status] || [0, "none"])[1]}">${esc((SUP_ST[r.status] || [r.status])[0])}</span></td><td><span class="sev ${r.priority === "urgent" ? "critical" : r.priority === "high" ? "major" : "minor"}">${esc(r.priority)}</span></td><td>${esc(r.assigned_email || "Unassigned")}</td><td>${ago(r.updated_at)}</td></tr>`).join("")}</tbody></table></div>
    <div class="pager"><button class="btn sm" id="sp" ${SQ.page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${SQ.page} of ${pages}</span><button class="btn sm" id="sn" ${SQ.page >= pages ? "disabled" : ""}>Next</button></div>`
    : `<div class="card-b">${none(SQ.status || SQ.mine ? "No requests match these filters." : "Nobody has written in yet.", "No requests")}</div>`}</div>`;
  const again = () => reloadView("support", v);
  $$("[data-ss]", v).forEach((b) => b.onclick = () => { SQ.status = b.dataset.ss; SQ.page = 1; again(); });
  $("#smine").onchange = (e) => { SQ.mine = e.target.checked; SQ.page = 1; again(); };
  const pp = $("#sp"), pn = $("#sn"); if (pp) pp.onclick = () => { SQ.page--; again(); }; if (pn) pn.onclick = () => { SQ.page++; again(); };
  $$("tr[data-sup]", v).forEach((tr) => { tr.onclick = () => openSupport(tr.dataset.sup, again); tr.onkeydown = activateRow; });
};
async function openSupport(id, after) {
  const D = drawer("Support request");
  let q; try { q = await api("support_item", { id }); } catch (e) { D.body.innerHTML = `<div class="callout bad">${errText(e)}</div>`; return; }
  D.head.textContent = `${q.ref} · ${q.subject}`;
  const st = SUP_ST[q.status] || [q.status, "none"];
  D.body.innerHTML = `<div class="row" style="margin-bottom:10px"><span class="st ${st[1]}">${esc(st[0])}</span><span class="tag">${esc(SUP_CAT[q.category] || q.category)}</span><span class="muted">opened ${dt(q.created_at)} IST</span></div>
    <h4>Person</h4><dl class="dl"><dt>Account</dt><dd>${esc(q.requester.email || "—")}${can("users.view") ? ` <button class="btn sm ghost" id="sacc">Account details</button>` : ""}</dd><dt>Registered</dt><dd>${dt(q.requester.created_at, false)}</dd><dt>Email confirmed</dt><dd>${q.requester.email_confirmed ? "Yes" : "No"}</dd></dl>
    <p class="hint">Shown for support only. Their records, files and health details are never available here.</p>
    ${can("support.respond") || can("support.assign") ? `<h4>Handling</h4><div class="row">
      ${can("support.respond") ? `<label class="sr" for="sst">Status</label><select id="sst">${Object.entries(SUP_ST).map(([k, [t]]) => `<option value="${k}" ${q.status === k ? "selected" : ""}>${t}</option>`).join("")}</select>` : ""}
      ${can("support.assign") ? `<label class="sr" for="spr">Priority</label><select id="spr">${["urgent", "high", "normal", "low"].map((k) => `<option ${q.priority === k ? "selected" : ""}>${k}</option>`).join("")}</select><label class="sr" for="sas">Assigned to</label><input id="sas" type="email" placeholder="Assignee email" value="${esc(q.assigned_email || "")}" style="min-width:200px">` : ""}
      <button class="btn sm primary" id="ssave">Save</button></div>` : ""}
    <h4>Conversation</h4><div class="thread">${q.messages.map((m) => `<div class="msg ${m.internal ? "internal" : m.from_staff ? "staff" : "person"}"><div class="muted">${m.internal ? "Internal note" : m.from_staff ? "Doctine support" : "Person"}${m.by ? " · " + esc(m.by) : ""} · ${dt(m.at)}</div><div class="body">${esc(m.body)}</div></div>`).join("")}</div>
    ${can("support.respond") ? `<form id="srep" style="margin-top:10px"><label class="f" for="sbody">Reply</label><textarea id="sbody" maxlength="2000" placeholder="Replies appear in the person's app. Never ask for medical records."></textarea>
      <div class="row" style="margin-top:6px"><label class="row" style="gap:6px;font-size:13px"><input type="checkbox" id="sint"> Internal note (the person never sees it)</label><span class="spacer"></span><button class="btn sm primary">Send</button></div></form>` : `<p class="hint">Your permissions allow reading support requests, not replying.</p>`}
    <p class="hint">First response ${q.first_response_at ? dt(q.first_response_at) : "not yet"}${q.resolved_at ? ` · resolved ${dt(q.resolved_at)}` : ""}.</p>`;
  const acc = $("#sacc", D.body); if (acc) acc.onclick = () => openUser(q.requester.id);
  const sv = $("#ssave", D.body); if (sv) sv.onclick = singleSave(D.body, async () => {
    const data = {}; const a = $("#sst", D.body), b = $("#spr", D.body), c = $("#sas", D.body);
    if (a && a.value !== q.status) data.status = a.value; if (b && b.value !== q.priority) data.priority = b.value; if (c && c.value.trim() !== (q.assigned_email || "")) data.assigned_email = c.value.trim();
    if (!Object.keys(data).length) return toast("Nothing changed.");
    try { await api("support_update", { id, data }); toast("Saved."); Object.assign(q, data); if (D.el.isConnected && !$("#sbody", D.body)?.value) openSupport(id, after); if (after) after(); } catch (e) { toast(e.code === "invalid" ? "Assign only to a leadership member who can reply to support." : ERR[e.code] || "Not saved.", true); }
  });
  const f = $("#srep", D.body);
  if (f) {
    const internal = $("#sint", f), field = $("#sbody", f);
    internal.onchange = () => {
      $("button", f).textContent = internal.checked ? "Save internal note" : "Send";
      $("label[for=sbody]", f).textContent = internal.checked ? "Internal note" : "Reply";
    };
    f.onsubmit = singleSave(D.body, async () => {
      const body = field.value.trim(), note = internal.checked;
      if (!body) return toast("Enter a message first.", true);
      try {
        await api("support_message", { id, body, internal: note });
        toast(note ? "Note added." : "Reply sent. It appears in their app.");
        if (D.el.isConnected) openSupport(id, after);
        if (after) after();
      } catch (er) { toast(ERR[er.code] || "Not sent.", true); }
    });
  }
}

/* Product feedback (pseudonymous) */
const FB_KIND = { idea: "Idea", problem: "Problem", praise: "Praise", other: "Other" }, FB_ST = { new: ["New", "info"], reviewed: ["Reviewed", "none"], planned: ["Planned", "warn"], done: ["Done", "good"], declined: ["Declined", "none"] };
const FQ = { status: "", kind: "", page: 1 };
VIEWS.feedback = async (v, seq) => {
  const d = await api("feedback", FQ); if (stale(seq)) return;
  const c = d.counts, manage = can("feedback.manage"), pages = Math.max(1, Math.ceil((d.total || 0) / 25));
  if (FQ.page > pages) { FQ.page = pages; return reloadView("feedback", v); }
  v.innerHTML = `<p class="lead">Feedback people send from the app. Shown with a short code instead of who sent it.</p>
  <div class="grid kpis">${kpi({ label: "New", value: c.new })}${kpi({ label: "Received in the last 7 days", value: c.last_7d })}${Object.entries(FB_KIND).slice(0, 2).map(([k, t]) => kpi({ label: t + "s", value: (c.by_kind || {})[k] || 0 })).join("")}</div>
  <div class="card" style="margin-top:12px"><div class="toolbar"><label class="sr" for="fst">Status</label><select id="fst"><option value="">All statuses</option>${Object.entries(FB_ST).map(([k, [t]]) => `<option value="${k}" ${FQ.status === k ? "selected" : ""}>${t}</option>`).join("")}</select>
    <label class="sr" for="fki">Kind</label><select id="fki"><option value="">All kinds</option>${Object.entries(FB_KIND).map(([k, t]) => `<option value="${k}" ${FQ.kind === k ? "selected" : ""}>${t}</option>`).join("")}</select><span class="spacer"></span><span class="muted" style="font-size:12px">${n(d.total)} item${d.total === 1 ? "" : "s"}</span></div>
  ${d.rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>Received</th><th>Kind</th><th>Area</th><th style="width:40%">Feedback</th><th>From</th><th>Status</th><th>Linked</th></tr></thead><tbody>${d.rows.map((f) => `<tr><td>${dt(f.created_at)}</td><td>${esc(FB_KIND[f.kind] || f.kind)}</td><td>${esc(f.area.replace("_", " "))}</td><td style="white-space:pre-wrap">${esc(f.body)}</td><td class="mono muted" title="Pseudonymous code">${esc(f.account)}</td>
      <td>${manage ? `<label class="sr" for="fs-${esc(f.id)}">Status</label><select id="fs-${esc(f.id)}" data-fst="${esc(f.id)}">${Object.entries(FB_ST).map(([k, [t]]) => `<option value="${k}" ${f.status === k ? "selected" : ""}>${t}</option>`).join("")}</select>` : `<span class="st ${(FB_ST[f.status] || [0, "none"])[1]}">${esc((FB_ST[f.status] || [f.status])[0])}</span>`}</td>
      <td>${f.work_ref ? `<a href="#/work" class="mono">${esc(f.work_ref)}</a>` : manage ? `<button class="btn sm" data-fwork="${esc(f.id)}">Create item</button>` : "—"}</td></tr>`).join("")}</tbody></table></div>
    <div class="pager"><button class="btn sm" id="fp" ${FQ.page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${FQ.page} of ${pages}</span><button class="btn sm" id="fn" ${FQ.page >= pages ? "disabled" : ""}>Next</button></div>`
    : `<div class="card-b">${none(FQ.status || FQ.kind ? "No feedback matches these filters." : "No feedback has been sent yet.", "No feedback")}</div>`}</div>`;
  const again = () => reloadView("feedback", v);
  $("#fst").onchange = (e) => { FQ.status = e.target.value; FQ.page = 1; again(); }; $("#fki").onchange = (e) => { FQ.kind = e.target.value; FQ.page = 1; again(); };
  const a = $("#fp"), b = $("#fn"); if (a) a.onclick = () => { FQ.page--; again(); }; if (b) b.onclick = () => { FQ.page++; again(); };
  $$("[data-fst]", v).forEach((sel) => sel.onchange = async () => { try { await api("feedback_update", { id: sel.dataset.fst, status: sel.value }); toast("Status saved."); again(); } catch (e) { toast(ERR[e.code] || "Not saved.", true); again(); } });
  $$("[data-fwork]", v).forEach((btn) => btn.onclick = () => { const f = d.rows.find((x) => x.id === btn.dataset.fwork); editWork({ type: f.kind === "problem" && can("bugs.manage") ? "bug" : "feature", title: f.body.slice(0, 80), description: "From feedback " + f.account + ": " + f.body, source_feedback: f.id }, again); });
};

/* Bugs, feature requests and tasks */
const W_ST = { backlog: "Backlog", todo: "To do", in_progress: "In progress", in_review: "In review", done: "Done", wont_do: "Won't do" }, W_TYPE = { bug: "Bug", feature: "Feature request", task: "Task" };
const WQ = { type: "", status: "open" };
VIEWS.work = async (v, seq) => {
  const d = await api("work", WQ); if (stale(seq)) return;
  const c = d.counts, sev = c.open_bugs_by_severity || {};
  const types = Object.keys(W_TYPE).filter((t) => can(t === "bug" ? "bugs.view" : "feedback.view")), canNew = can("bugs.manage") || can("feedback.manage");
  v.innerHTML = `<div class="row" style="margin-bottom:12px"><p class="lead" style="margin:0">Bugs, feature requests and internal product tasks.</p><span class="spacer"></span>${canNew ? `<button class="btn primary" id="wnew">New item</button>` : ""}</div>
  <div class="grid kpis">
    ${can("bugs.view") ? kpi({ label: "Open bugs", value: c.open_bugs, meta: `<span class="muted">${n(sev.critical || 0)} critical · ${n(sev.major || 0)} major · ${n(sev.minor || 0)} minor</span>` }) : ""}
    ${can("feedback.view") ? kpi({ label: "Open feature requests", value: c.open_features }) + kpi({ label: "Open tasks", value: c.open_tasks }) : ""}
    ${can("bugs.view") ? kpi({ label: "Bug resolution (90 days)", ...(c.bug_resolution_days == null ? { state: "insufficient", meta: "No bugs resolved in the last 90 days." } : { display: c.bug_resolution_days + " days", meta: `<span class="muted">average · ${n(c.bugs_resolved_30d)} resolved in 30 days</span>` }) }) : ""}
  </div>
  ${d.weekly ? card("Bugs opened and resolved", "Last 12 weeks (IST weeks starting Monday)", chart(d.weekly, [{ key: "bugs_opened", label: "Opened", color: RED, type: "bar" }, { key: "bugs_resolved", label: "Resolved", color: S3, type: "bar" }], { xkey: "week", ytitle: "Bugs", wide: true, height: 200, zeroText: "No bugs were opened or resolved in the last 12 weeks." }), { style: "margin-top:12px" }) : ""}
  <div class="card" style="margin-top:12px"><div class="toolbar"><div class="seg" role="group" aria-label="Type">${[["", "All"], ...types.map((t) => [t, W_TYPE[t] + "s"])].map(([k, t]) => `<button data-wt="${k}" aria-pressed="${WQ.type === k}">${t}</button>`).join("")}</div>
    <label class="sr" for="wst">Status</label><select id="wst">${[["open", "Open"], ["", "Everything"], ...Object.entries(W_ST)].map(([k, t]) => `<option value="${k}" ${WQ.status === k ? "selected" : ""}>${t}</option>`).join("")}</select></div>
  ${d.rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>Ref</th><th>Title</th><th>Type</th><th>Severity</th><th>Priority</th><th>Status</th><th>Assigned</th><th>Updated</th></tr></thead><tbody>${d.rows.map((w) => `<tr class="click" data-w="${esc(w.id)}" tabindex="0"><td class="mono">${esc(w.ref)}</td><td><b>${esc(w.title)}</b>${w.category ? `<div class="muted">${esc(w.category)}</div>` : ""}</td><td>${esc(W_TYPE[w.type])}</td><td>${w.severity ? `<span class="sev ${esc(w.severity)}">${esc(w.severity)}</span>` : "—"}</td><td>${esc(w.priority)}</td><td><span class="st ${w.status === "done" ? "good" : w.status === "wont_do" ? "none" : "info"}">${esc(W_ST[w.status])}</span></td><td>${esc(w.assigned_email || "—")}</td><td>${ago(w.updated_at)}</td></tr>`).join("")}</tbody></table></div>`
    : `<div class="card-b">${none("Nothing here with these filters.", "No items")}</div>`}</div>`;
  const again = () => reloadView("work", v);
  $$("[data-wt]", v).forEach((b) => b.onclick = () => { WQ.type = b.dataset.wt; again(); }); $("#wst").onchange = (e) => { WQ.status = e.target.value; again(); };
  const nb = $("#wnew"); if (nb) nb.onclick = () => editWork({ type: can("bugs.manage") ? "bug" : "feature" }, again);
  $$("tr[data-w]", v).forEach((tr) => { const open = () => editWork(d.rows.find((x) => x.id === tr.dataset.w), again); tr.onclick = open; tr.onkeydown = activateRow; });
};
function editWork(w, after) {
  const manage = can(w.type === "bug" ? "bugs.manage" : "feedback.manage") || (!w.id && (can("bugs.manage") || can("feedback.manage")));
  const types = Object.keys(W_TYPE).filter((t) => can(t === "bug" ? "bugs.manage" : "feedback.manage"));
  const d = document.createElement("dialog"); d.className = "wide";
  d.innerHTML = `<form><h3>${w.id ? esc(w.ref) + " · " + esc(W_TYPE[w.type]) : "New item"}</h3>
    <div class="row"><div><label class="f" for="wty">Type</label><select id="wty" ${w.id ? "disabled" : ""}>${(w.id ? [w.type] : types).map((t) => `<option value="${t}" ${w.type === t ? "selected" : ""}>${W_TYPE[t]}</option>`).join("")}</select></div>
      <div><label class="f" for="wss">Status</label><select id="wss">${Object.entries(W_ST).map(([k, t]) => `<option value="${k}" ${(w.status || "backlog") === k ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      <div><label class="f" for="wpr">Priority</label><select id="wpr">${["urgent", "high", "normal", "low"].map((k) => `<option ${(w.priority || "normal") === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
      <div id="wsevw"><label class="f" for="wsv">Severity</label><select id="wsv"><option value="">Not set</option>${["critical", "major", "minor"].map((k) => `<option ${w.severity === k ? "selected" : ""}>${k}</option>`).join("")}</select></div></div>
    <label class="f" for="wti">Title</label><input id="wti" type="text" maxlength="160" style="width:100%" value="${esc(w.title || "")}">
    <label class="f" for="wde">Description</label><textarea id="wde" maxlength="4000" rows="6" placeholder="Steps, expected and actual behaviour. Never paste anyone's health information.">${esc(w.description || "")}</textarea>
    <div class="row"><div><label class="f" for="wca">Category</label><input id="wca" type="text" maxlength="40" value="${esc(w.category || "")}" placeholder="e.g. reminders"></div><div><label class="f" for="was">Assigned to</label><input id="was" type="email" value="${esc(w.assigned_email || "")}" placeholder="Leadership member's email"></div></div>
    ${w.id ? `<p class="hint">Created by ${esc(w.created_by || "—")} ${dt(w.created_at)}${w.resolved_at ? " · resolved " + dt(w.resolved_at) : ""}.</p>` : ""}
    <p class="err" id="werr" role="alert"></p>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" type="button" id="wx">${manage ? "Cancel" : "Close"}</button>${manage ? `<button class="btn primary">Save</button>` : ""}</div></form>`;
  showEditor(d);
  const sevShow = () => { $("#wsevw", d).style.display = $("#wty", d).value === "bug" ? "" : "none"; }; sevShow(); $("#wty", d).onchange = sevShow;
  if (!manage) $$("input,select,textarea", d).forEach((x) => { x.disabled = true; });
  $("#wx", d).onclick = () => { d.close(); d.remove(); };
  $("form", d).onsubmit = singleSave(d, async () => {
    const title = $("#wti", d).value.trim(); if (title.length < 3) { $("#werr", d).textContent = "Give it a title."; return; }
    const data = { id: w.id, type: $("#wty", d).value, title, description: $("#wde", d).value, status: $("#wss", d).value, priority: $("#wpr", d).value, severity: $("#wty", d).value === "bug" ? $("#wsv", d).value : "", category: $("#wca", d).value, assigned_email: $("#was", d).value.trim(), source_feedback: w.source_feedback };
    try { await api("work_save", { data }); d.close(); d.remove(); toast("Saved."); if (after) after(); } catch (er) { $("#werr", d).innerHTML = er.code === "invalid" ? "Check the details: the assignee must be an active leadership member." : errText(er); }
  });
}

/* Content and release notes: drafting is separate from publishing; clinical content needs a recorded clinical review */
const C_TYPE = { release_note: "Release note", help_article: "Help article", education: "Educational material", internal_doc: "Internal documentation" };
const C_ST = { draft: ["Draft", "none"], in_review: ["In review", "info"], approved: ["Approved", "warn"], published: ["Published", "good"], archived: ["Archived", "none"] };
let CTYPE = "";
const pubPerm = (t) => (t === "release_note" ? "releases.manage" : "content.publish");
VIEWS.content = async (v, seq) => {
  const d = await api("content", { type: CTYPE }); if (stale(seq)) return;
  const c = d.counts, types = Object.keys(C_TYPE).filter((t) => can(t === "release_note" ? "releases.view" : "content.view"));
  v.innerHTML = `<div class="row" style="margin-bottom:12px"><p class="lead" style="margin:0">Published release notes appear in the app under Settings → What's new. Other published content is kept here for reference (the app has no help centre yet). Anything that makes a medical claim must be marked clinical and reviewed before it can be published.</p><span class="spacer"></span>${can("content.edit") ? `<button class="btn primary" id="cnew">New draft</button>` : ""}</div>
  <div class="grid kpis">${kpi({ label: "Drafts", value: c.drafts })}${kpi({ label: "In review", value: c.in_review })}${kpi({ label: "Approved, not published", value: c.approved })}${kpi({ label: "Published (30 days)", value: c.published_30d })}</div>
  <div class="card" style="margin-top:12px"><div class="toolbar"><div class="seg" role="group" aria-label="Type">${[["", "All"], ...types.map((t) => [t, C_TYPE[t] + "s"])].map(([k, t]) => `<button data-ct="${k}" aria-pressed="${CTYPE === k}">${t}</button>`).join("")}</div></div>
  ${d.rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>Title</th><th>Type</th><th>Status</th><th>Clinical review</th><th>Updated</th></tr></thead><tbody>${d.rows.map((x) => `<tr class="click" data-c="${esc(x.id)}" tabindex="0"><td><b>${esc(x.title)}</b></td><td>${esc(C_TYPE[x.type])}</td><td><span class="st ${C_ST[x.status][1]}">${C_ST[x.status][0]}</span>${x.published_at ? `<div class="muted">${dt(x.published_at)}</div>` : ""}</td><td>${x.clinical ? (x.clinical_reviewed_at ? `<span class="st good">Reviewed</span><div class="muted">${esc(x.clinical_note || "")}</div>` : `<span class="st warn">Needs review</span>`) : `<span class="muted">Not clinical</span>`}</td><td>${ago(x.updated_at)}<div class="muted">${esc(x.updated_by || "")}</div></td></tr>`).join("")}</tbody></table></div>`
    : `<div class="card-b">${none("No content yet.", "Nothing here")}</div>`}</div>`;
  const again = () => reloadView("content", v);
  $$("[data-ct]", v).forEach((b) => b.onclick = () => { CTYPE = b.dataset.ct; again(); });
  const nb = $("#cnew"); if (nb) nb.onclick = () => editContent({ type: CTYPE || (can("releases.view") ? "release_note" : "help_article"), status: "draft" }, again);
  $$("tr[data-c]", v).forEach((tr) => { const open = () => editContent(d.rows.find((x) => x.id === tr.dataset.c), again); tr.onclick = open; tr.onkeydown = activateRow; });
};
function editContent(x, after) {
  const edit = can("content.edit") && x.status !== "published", pub = can(pubPerm(x.type)), clin = can("content.clinical_review");
  const d = document.createElement("dialog"); d.className = "wide";
  const btn = (op, label, cls = "") => `<button class="btn ${cls}" type="button" data-op="${op}">${label}</button>`;
  d.innerHTML = `<form><h3>${x.id ? esc(x.title) : "New draft"}</h3>
    <div class="row">${x.id ? `<span class="tag">${esc(C_TYPE[x.type])}</span><span class="st ${C_ST[x.status][1]}">${C_ST[x.status][0]}</span>` : `<div><label class="f" for="cty">Type</label><select id="cty">${Object.keys(C_TYPE).filter((t) => can(t === "release_note" ? "releases.view" : "content.view")).map((t) => `<option value="${t}" ${x.type === t ? "selected" : ""}>${C_TYPE[t]}</option>`).join("")}</select></div>`}</div>
    <label class="f" for="cti">Title</label><input id="cti" type="text" maxlength="160" style="width:100%" value="${esc(x.title || "")}" ${edit ? "" : "disabled"}>
    <label class="f" for="cbo">Text</label><textarea id="cbo" maxlength="20000" rows="12" ${edit ? "" : "disabled"}>${esc(x.body || "")}</textarea>
    <label class="row" style="gap:8px;margin-top:8px"><input type="checkbox" id="ccl" ${x.clinical ? "checked" : ""} ${edit ? "" : "disabled"}> <span>Clinical content (makes a medical claim): needs a recorded clinical review before publishing</span></label>
    ${x.clinical ? `<p class="hint">${x.clinical_reviewed_at ? `Clinically reviewed ${dt(x.clinical_reviewed_at)} by ${esc(x.clinical_reviewed_by || "—")}: ${esc(x.clinical_note || "")}` : "Not clinically reviewed yet."} Editing the text clears the review.</p>` : ""}
    ${x.status === "published" ? `<p class="hint">Published ${dt(x.published_at)} by ${esc(x.published_by || "—")}. Unpublish to edit.</p>` : ""}
    <p class="err" id="cerr2" role="alert"></p>
    <div class="row" style="justify-content:flex-end;margin-top:14px;flex-wrap:wrap"><button class="btn" type="button" id="cx">Close</button>
      ${edit ? btn("save", "Save draft") : ""}${x.id && edit && x.status === "draft" ? btn("submit", "Submit for review") : ""}
      ${x.id && clin && x.clinical && !x.clinical_reviewed_at ? btn("clinical_review", "Record clinical review") : ""}
      ${x.id && pub && ["draft", "in_review"].includes(x.status) ? btn("approve", "Approve") : ""}
      ${x.id && pub && x.status !== "published" && x.status !== "archived" ? btn("publish", "Publish", "primary") : ""}
      ${x.id && pub && x.status === "published" ? btn("unpublish", "Unpublish") : ""}
      ${x.id && can("content.edit") && x.status !== "archived" && (x.status !== "published" || pub) ? btn("archive", "Archive", "ghost") : ""}</div></form>`;
  showEditor(d);
  $("#cx", d).onclick = () => { d.close(); d.remove(); };
  const snapshot = () => JSON.stringify([$("#cti", d).value, $("#cbo", d).value, $("#ccl", d).checked]);
  const original = snapshot();
  $("form", d).onsubmit = (e) => { e.preventDefault(); $("[data-op=save]", d)?.click(); };
  $$("[data-op]", d).forEach((b) => b.onclick = singleSave(d, async () => {
    const op = b.dataset.op, data = { id: x.id };
    if (op !== "save" && snapshot() !== original) {
      $("#cerr2", d).textContent = "Save the draft first or reopen the saved version before changing its status.";
      return;
    }
    if (op === "save") { Object.assign(data, { type: x.id ? x.type : $("#cty", d).value, title: $("#cti", d).value.trim(), body: $("#cbo", d).value, clinical: $("#ccl", d).checked }); if (data.title.length < 3) { $("#cerr2", d).textContent = "Give it a title."; return; } }
    if (op === "clinical_review") { const note = await confirmBox("Record a clinical review", "Confirm that a qualified clinician has reviewed this text.", { reason: true, reasonLabel: "Reviewer's name and qualification", reasonHint: "For example: Dr A. Name, MBBS, MD (Medicine)", button: "Record review" }); if (note === null) return; data.clinical_note = note; }
    if (["publish", "unpublish"].includes(op) && (await confirmBox(op === "publish" ? "Publish this?" : "Unpublish this?", op === "publish" && x.type === "release_note" ? "It will appear in the app under What's new." : "", { button: op === "publish" ? "Publish" : "Unpublish" })) === null) return;
    try { const out = await api("content_save", { data, op }); if (out && out.ok === false) { $("#cerr2", d).textContent = out.error === "clinical_review_required" ? "Clinical content needs a recorded clinical review before it can be published." : "Not saved."; return; }
      d.close(); d.remove(); toast({ save: "Draft saved.", submit: "Submitted for review.", clinical_review: "Clinical review recorded.", approve: "Approved.", publish: "Published.", unpublish: "Unpublished.", archive: "Archived." }[op]); if (after) after(); }
    catch (er) { $("#cerr2", d).innerHTML = er.code === "forbidden" ? "Your permissions don't include this step." : errText(er); }
  }));
}

/* Audit log */
const AQ = { admin: "", filter_action: "", target: "", page: 1 };
VIEWS.audit = async (v, seq) => {
  const p = periodRange();
  const d = await api("audit", { ...AQ, from: p.from, to: p.to, size: 50 }); if (stale(seq)) return;
  const pages = Math.max(1, Math.ceil(d.total / 50));
  if (AQ.page > pages) { AQ.page = pages; return reloadView("audit", v); }
  v.innerHTML = `<div class="card"><form class="toolbar" id="af"><label class="sr" for="aa">Administrator</label><input id="aa" type="search" placeholder="Administrator email" value="${esc(AQ.admin)}">
    <label class="sr" for="ac2">Action</label><select id="ac2">${[["", "All actions"], ["user.", "Accounts"], ["flag.", "Switches"], ["maintenance.", "Maintenance"], ["member.", "Leadership and permissions"], ["invite.", "Invitations"], ["console.", "Console sign-in and sign-out"], ["support.", "Support"], ["feedback.", "Feedback"], ["work.", "Bugs and tasks"], ["content.", "Content and releases"], ["team.", "Team (before Founder/Co-Founder)"], ["announcement.", "Announcements"], ["incident.", "Incidents"], ["alert.", "Alerts"], ["error.", "Errors"], ["report.", "Exports"], ["prefs.", "Preferences"], ["denied:", "Refused requests"]].map(([k, t]) => `<option value="${k}" ${AQ.filter_action === k ? "selected" : ""}>${t}</option>`).join("")}</select>
    <label class="sr" for="at2">Resource</label><input id="at2" type="search" placeholder="Resource id" value="${esc(AQ.target)}"><button class="btn sm primary">Filter</button>
    <span class="spacer"></span><span class="muted" style="font-size:12px">${n(d.total)} entries in ${esc(p.label.toLowerCase())} · append-only, cannot be edited or deleted</span>
    ${can("reports.export") ? `<button class="btn sm" type="button" id="aexp">${ic("download")} Export</button>` : ""}</form>
  ${d.rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>When (IST)</th><th>Administrator</th><th>Action</th><th>Resource</th><th>Reason</th><th>Outcome</th><th>Previous → new</th><th>Correlation</th></tr></thead><tbody>${d.rows.map((r) => `<tr><td>${dt(r.at)}</td><td>${esc(r.actor_email || "—")}<div class="muted">${esc(r.actor_role || "")}</div></td><td class="mono">${esc(r.action)}</td><td>${esc(r.target_type || "")}<div class="mono muted">${esc((r.target_id || "").slice(0, 36))}</div></td><td>${esc(r.reason || "")}</td><td><span class="st ${r.outcome === "ok" ? "good" : r.outcome === "denied" || r.outcome === "failed" ? "bad" : "none"}">${esc(r.outcome)}</span></td><td class="mono" style="max-width:280px;white-space:pre-wrap;word-break:break-word;font-size:11px">${r.before || r.after ? esc(JSON.stringify({ before: r.before || undefined, after: r.after || undefined })) : ""}</td><td class="mono">${esc((r.request_id || "").slice(0, 8))}</td></tr>`).join("")}</tbody></table></div>
    <div class="pager"><button class="btn sm" id="ap" ${AQ.page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${AQ.page} of ${pages}</span><button class="btn sm" id="an" ${AQ.page >= pages ? "disabled" : ""}>Next</button></div>` : `<div class="card-b">${none("No entries match these filters in this period.", "No entries")}</div>`}</div>`;
  $("#af").onsubmit = (e) => { e.preventDefault(); Object.assign(AQ, { admin: $("#aa").value.trim(), filter_action: $("#ac2").value, target: $("#at2").value.trim(), page: 1 }); reloadView("audit", v); };
  const a = $("#ap"), b = $("#an"); if (a) a.onclick = () => { AQ.page--; reloadView("audit", v); }; if (b) b.onclick = () => { AQ.page++; reloadView("audit", v); };
  const ex = $("#aexp"); if (ex) ex.onclick = async () => { try { await download("report", { report: "admin_activity", format: "csv", ...p }, "doctine-admin-activity.csv"); toast("Downloaded. The export was recorded."); } catch (e) { toast(ERR[e.code] || "Export failed.", true); } };
};

/* Security events */
VIEWS.security = async (v, seq) => {
  const s = await api("security"); if (stale(seq)) return;
  v.innerHTML = `<div class="grid kpis">
    ${kpi({ label: "Refused admin requests (24 h)", value: s.denied_24h, meta: `<span class="muted">accounts without the permission</span>` })}
    ${kpi({ label: "Sign-in failures (24 h)", state: "not_measured", meta: "The app does not report sign-in failures (they happen before consent). See Supabase → Logs → Auth." })}
    ${kpi({ label: "Suspended accounts", value: s.suspended_accounts })}
    ${kpi({ label: "Admins without two-step sign-in", value: s.admins_without_mfa, meta: s.admins_without_mfa ? `<span class="delta down">Ask them to set it up</span>` : `<span class="muted">All set</span>` })}
  </div>
  <div class="grid cols-2" style="margin-top:12px">
    ${card("Recent refused requests", "Who tried to use the console without permission", s.denied_recent.length ? `<div class="tbl-wrap" style="border:1px solid var(--line);border-radius:6px"><table><tbody>${s.denied_recent.map((x) => `<tr><td>${dt(x.at)}</td><td>${esc(x.who || "unknown account")}</td><td class="mono">${esc(x.action)}</td></tr>`).join("")}</tbody></table></div>` : none("No refused requests."))}
    ${card("How the console is protected", "", `<ul style="margin:0;padding-left:18px;line-height:1.8"><li>Admin access is checked by the database on every request; the browser holds no privileges.</li><li>Every admin action and refusal is in the append-only audit log.</li><li>Suspension blocks sign-in and ends sessions; a current token can keep working for up to an hour for the person's own data.</li><li>Password resets go through Supabase; admins never see or set passwords.</li></ul>`)}
  </div>`;
};

/* Metric definitions */
VIEWS.definitions = async (v) => {
  const D = [
    ["Account", "A Doctine sign-in (Supabase Auth user). Deleted and anonymous accounts are excluded."],
    ["New account", "An account created within the period. Days are calendar days in India Standard Time (UTC+5:30)."],
    ["Meaningful activity", "Something done with health records: adding or changing a record, uploading a file, recording a dose, adding or changing a medicine, editing the health profile after sign-up, sending an assistant message, searching, or exporting. Signing in, opening pages, refreshing and repeated sign-ins never count. Measured on the server from the database (a browser cannot fake it), except search and export, which come from opt-in app measurements."],
    ["Active user", "An account with meaningful activity in the window."],
    ["DAU", "Distinct accounts with meaningful activity today (IST). Compared with yesterday."],
    ["WAU", "Distinct accounts with meaningful activity in the last 7 × 24 hours, compared with the 7 days before. In charts: the 7 calendar days ending that day."],
    ["MAU", "As WAU, over 30 days."],
    ["Returning user", "Active in the period and also had meaningful activity before the period began. Returning rate = returning ÷ active."],
    ["Email confirmation rate", "Of accounts created in the period, the share with a confirmed email."],
    ["Registration completion", "Of accounts created in the period, the share that reached any meaningful activity."],
    ["Activation funnel", "Accounts created in the period → email confirmed → signed in at least once → profile completed (a detail beyond the name) → first record → first document file."],
    ["Retention (day N)", "Of a week's new accounts, the share with meaningful activity between N and N+7 days after sign-up. Shown only when every account in the cohort is old enough."],
    ["Feature adoption", "Accounts that have ever used a feature. Database-backed features are always measured; app-measured features (PDF reading, search, export) say “Not measured” until the first measurement arrives."],
    ["Health records created", "Rows in documents created in the period, from any source (scan, upload or typed)."],
    ["Documents uploaded", "Document files stored in the period (originals and cleaned page images)."],
    ["Storage consumed", "Total size of files in the private health-documents bucket, from Supabase Storage. The limit is the Supabase Free plan's 1 GB unless changed."],
    ["Upload success", "Uploads the app reported as completed ÷ (completed + failed). Opt-in app measurement."],
    ["PDF reading success", "PDFs read into a record ÷ (read + failed). Opt-in app measurement."],
    ["Application errors", "Occurrences reported to Doctine's own error tracker by the app and the server. Repeats of the same error are grouped."],
    ["Main app availability", "Share of checks of the main app version file that passed. AI, database, sign-in and storage are measured separately. Checks run every 15 minutes when the scheduler runs, and whenever an admin opens Platform health."],
    ["Previous period", "The same length of time immediately before the selected period. “New” means there was nothing in the previous period, so no percentage is shown."],
    ["Founder", "The single highest-authority administrator. Holds every permission, including governance (inviting and removing Co-Founders, their permissions, security policy, the AI switch). Cannot be changed by anyone from the console."],
    ["Co-Founder", "A leadership member with an individual login and individually granted permissions. Never holds Founder-only permissions. Joins only by accepting an invitation sent to their verified email."],
    ["Support first response", "Time from a person opening a request to the first reply they can see (internal notes don't count). Averaged over requests opened in the last 30 days."],
    ["Support resolution", "Time from opening to being marked resolved or closed, averaged over requests resolved in the last 30 days."],
    ["Bug resolution", "Time from a bug being created to it being marked done or won't do, averaged over the last 90 days."],
    ["Value states", "0 is an actual zero. “Not measured” means the measurement has not started. “Not configured” means the service behind it is not set up. “Insufficient data” means too little history to chart or compare. “Unavailable” means it could not be loaded."],
  ];
  v.innerHTML = `<div class="card"><div class="tbl-wrap" style="border-top:0"><table><thead><tr><th style="width:220px">Term</th><th>Definition</th></tr></thead><tbody>${D.map(([t, d]) => `<tr><td><b>${esc(t)}</b></td><td>${esc(d)}</td></tr>`).join("")}</tbody></table></div></div>
  <p class="hint" style="margin-top:10px">Never collected: document contents, test values, diagnoses, prescription or medication details, medical history, extracted text, search words, chat contents, passwords or tokens. Measurement properties are limited to short codes by the database.</p>`;
};

/* Admin settings */
VIEWS.settings = async (v, seq) => {
  const st = await api("settings_status"); if (stale(seq)) return;
  const c = st.config, pr = st.prefs;
  const yes = (b, on = "Configured", off = "Not configured") => (b ? `<span class="st good">${on}</span>` : `<span class="st none">${off}</span>`);
  v.innerHTML = `<div class="grid cols-2">
    ${card("Your access", "", `<dl class="dl"><dt>Signed in as</dt><dd>${esc(A.me.email)}</dd><dt>Title</dt><dd>${titleBadge(A.me.role, A.me.title)}</dd><dt>Two-step sign-in</dt><dd>${A.me.aal === "aal2" ? `<span class="st good">Used for this session</span>` : A.me.mfa_enrolled ? `<span class="st info">Set up</span>` : `<span class="st warn">Not set up</span>`}</dd><dt>Required</dt><dd><span class="st good">For everyone</span> <span class="muted">enforced by the server</span></dd></dl>
      <div class="section" style="margin:18px 0 8px"><h2 style="font-size:13px">Your permissions</h2></div><div class="chips">${(A.me.perms || []).map((p) => `<span class="chip">${esc(p)}</span>`).join("")}</div>
      <div class="row" style="margin-top:14px">${A.me.aal !== "aal2" && !A.me.mfa_enrolled ? `<button class="btn primary" id="mf">Set up two-step sign-in</button>` : ""}<button class="btn" id="so2">${ic("out")} Sign out</button></div>`)}
    ${card("Notification preferences", "Email for new platform alerts", !can("health.view") ? `<p class="muted">Your permissions do not include platform alerts.</p>` : `
      <div class="row"><button class="switch" role="switch" id="pe" aria-checked="${!!pr.email_alerts}" aria-label="Email me new alerts"></button><span>Email me new alerts</span></div>
      <label class="f" for="psev">Minimum severity</label><select id="psev">${[["info", "All alerts"], ["warning", "Warnings and critical"], ["critical", "Critical only"]].map(([k, t]) => `<option value="${k}" ${pr.min_severity === k ? "selected" : ""}>${t}</option>`).join("")}</select>
      <div class="callout ${c.email_provider ? "good" : "warn"}" style="margin-top:12px">${ic("info")}<span>${c.email_provider ? "Email delivery is configured on the server. Your minimum severity applies to email subscriptions. Minor and major incidents count as warnings." : "<b>Email delivery is not configured</b> on the server, so no alert emails are sent, whatever you choose here. Your choice is saved and takes effect once an email provider is set up."}</span></div>
      <div class="row" style="margin-top:12px"><button class="btn primary" id="psave">Save preferences</button>${pr.updated_at ? `<span class="muted" style="font-size:12px">saved ${ago(pr.updated_at)}</span>` : ""}</div>`)}
    ${card("Configuration status", "What the server has set up (names only, never values)", `<dl class="dl" style="grid-template-columns:1fr auto"><dt>Environment</dt><dd>${esc(c.environment)}</dd><dt>Release</dt><dd class="mono">${esc(c.release || "—")}</dd><dt>Supabase (database, auth, storage)</dt><dd>${yes(c.supabase)}</dd><dt>AI provider key</dt><dd>${yes(c.ai_key)}</dd><dt>Email provider (alerts)</dt><dd>${yes(c.email_provider)}</dd><dt>Fixed alert recipients (optional)</dt><dd>${c.alert_email_to ? yes(true) : "None"}</dd><dt>Rate-limit secret</dt><dd>${yes(c.rate_limit_secret)}</dd><dt>Google sign-in</dt><dd>${yes(c.google_sign_in, "On", "Off")}</dd><dt>Two-step sign-in required</dt><dd>${yes(c.admin_mfa_required, "Yes, for everyone", "No")}</dd></dl>`)}
    ${card("Time and data", "", `<dl class="dl"><dt>Time zone</dt><dd>India Standard Time (Asia/Kolkata) for every date and day boundary</dd><dt>Data retention</dt><dd>Measurements about 13 months · errors 180 days · checks 90 days · audit log kept</dd><dt>Health data</dt><dd>Never shown or exported by the console</dd></dl>`)}
  </div>`;
  const mf = $("#mf"); if (mf) mf.onclick = () => renderMfa();
  $("#so2").onclick = signOut;
  const pe = $("#pe"); if (pe) pe.onclick = () => pe.setAttribute("aria-checked", pe.getAttribute("aria-checked") !== "true");
  const ps = $("#psave"); if (ps) ps.onclick = singleSave(ps.parentElement.parentElement, async () => { try { await api("set_prefs", { email_alerts: pe.getAttribute("aria-checked") === "true", min_severity: $("#psev").value }); toast("Preferences saved."); await reloadView("settings", v); } catch (e) { toast(ERR[e.code] || "Not saved.", true); } });
};

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
