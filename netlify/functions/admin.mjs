/**
 * Doctine · /api/admin — the internal admin console's only door to data (POST, JSON { action, ...arguments }).
 *
 * 1. Who is asking comes from their own Supabase sign-in token, checked with Supabase on every request (never from the
 *    request body, user metadata or anything the browser can edit).
 * 2. Whether they may do it is decided in the database: every admin function checks the person's leadership role
 *    (Founder or Co-Founder) and their individual permissions in private.admin_members (migration
 *    20261112040000_leadership.sql) and writes the audit log in the same transaction. This file only routes; it cannot
 *    grant anything the database would refuse.
 * 3. Two-step sign-in (aal2) is required for every admin action, for everyone. Before that, a signed-in person can only
 *    ask who they are, set up two-step sign-in in the browser, and accept an invitation addressed to their verified email.
 * Needs SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY. The service key never leaves the server.
 */
import { randomUUID, createHash } from "node:crypto";
import { serviceHeaders } from "../lib/supabase-keys.mjs";
import { json, readJson, refused, providerCheck, keyShape } from "../lib/ai.mjs";
import { checkRate } from "../lib/ratelimit.mjs";
import { _resetSettingsCache, getSettings } from "../lib/settings.mjs";
import { runChecks, recordChecks, reportServerError } from "../lib/monitor.mjs";
import { buildReport, toCsv, toPdf, REPORTS } from "../lib/reports.mjs";
import { infrastructure } from "../lib/orchestrator/info.mjs";
import { linkSecret } from "../lib/guardian/links.mjs";
import { deliveryAdapter } from "../lib/guardian/delivery.mjs";
import { STATUSES as DOCTOR_STATUSES, CHECKS as DOCTOR_CHECKS } from "../lib/doctors/verification.mjs";
import { RELEASE_STATUS } from "../lib/release-status.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = 86400000;
const s = (v, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : "");
// A missing or empty date is "no date" (null). new Date(null) would be 1 January 1970, which once filtered every account out.
const iso = (v) => { if (v == null || v === "" || typeof v === "boolean") return null; const d = new Date(v); return isFinite(d) ? d.toISOString() : null; };
const int = (v, d) => (Number.isFinite(+v) ? Math.floor(+v) : d);
const uuid = (v) => { if (typeof v !== "string" || !UUID.test(v)) throw httpError(400, "invalid_id"); return v; };
const period = (b) => {
  const to = iso(b.to) || new Date().toISOString(), from = iso(b.from) || new Date(Date.parse(to) - 7 * DAY).toISOString();
  if (Date.parse(from) >= Date.parse(to) || Date.parse(to) - Date.parse(from) > 400 * DAY) throw httpError(400, "invalid_period");
  return { p_from: from, p_to: to };
};
function httpError(status, error) { return Object.assign(new Error(error), { status, error }); }

// Only retry known reads after a timeout. A write may have committed even if its response was lost.
// The practitioner list runs expiry maintenance, so allow more time but never replay it.
const IDENTITY_TIMEOUT = 1400;
const retryableReads = new Set([
  "admin_me", "admin_activity", "admin_data_quality", "admin_overview", "admin_series", "admin_adoption",
  "admin_flags", "admin_support", "admin_uptime", "admin_incidents", "admin_sharing_summary",
]);
async function call(url, init = {}, ms = 10000, retry = false, retryMs = 4000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...init, signal: ac.signal }); }
  catch (err) {
    if (!retry || err?.name !== "AbortError") throw err;
    // Keep a full second window for identity reads even when the first lookup stalls.
    return call(url, init, retryMs, false);
  } finally { clearTimeout(t); }
}

function env() {
  const base = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  return { base, anon: process.env.SUPABASE_ANON_KEY || "", service: process.env.SUPABASE_SERVICE_ROLE_KEY || "" };
}

/** Calls a database function with the server key. Database refusals come back as HTTP errors. */
async function rpc(fn, args) {
  const { base, service } = env();
  const r = await call(`${base}/rest/v1/rpc/${fn}`, {
    method: "POST", headers: serviceHeaders(service, { "content-type": "application/json" }), body: JSON.stringify(args),
  }, fn === "admin_practitioners" ? 14000 : fn === "admin_me" ? IDENTITY_TIMEOUT : 10000, retryableReads.has(fn), fn === "admin_me" ? 14000 - IDENTITY_TIMEOUT : 4000);
  const text = await r.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (r.ok) return body;
  const code = body && body.code;
  if (code === "42501") throw httpError(403, "forbidden");
  if (code === "22023" || code === "22P02" || code === "22007" || code === "23514" || code === "23505" || code === "23502") throw httpError(400, "invalid");
  if (code === "P0002") throw httpError(404, "not_found");
  if (code === "PGRST202" || code === "42883") throw httpError(503, "not_installed");
  console.error("[admin] rpc", fn, r.status, code || "");
  throw httpError(502, "database_error");
}

/** The JWT's claims. Only read AFTER Supabase has accepted the same token, so they are trustworthy. */
function claims(token) {
  try { return JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString()); } catch { return {}; }
}

/* ─────────────── platform checks (measured now, never assumed) ─────────────── */
const flagOn = (f, k) => (f.find((x) => x.key === k) || {}).enabled === true;
export function configStatus() {
  const e = process.env;
  return {
    environment: e.DOCTINE_ENV || "unset",
    supabase: Boolean(e.SUPABASE_URL && e.SUPABASE_ANON_KEY && e.SUPABASE_SERVICE_ROLE_KEY),
    ai_key: Boolean(e.ANTHROPIC_API_KEY),
    email_provider: Boolean(e.RESEND_API_KEY && e.ALERT_EMAIL_FROM),
    alert_email_to: Boolean(e.ALERT_EMAIL_TO),
    admin_mfa_required: true, // enforced for every admin by this server (no setting can turn it off)
    rate_limit_secret: Boolean(e.RATE_LIMIT_SECRET),
    google_sign_in: /^true$/i.test(e.AUTH_GOOGLE || ""),
    release: (e.CF_PAGES_COMMIT_SHA || "").slice(0, 12) || null,
  };
}
async function healthChecks(uid, origin) {
  const [checks, flags] = await Promise.all([runChecks(origin), rpc("admin_flags", { p_actor: uid }).catch(() => [])]);
  await recordChecks(checks); // also adds to the uptime history (at most one round per 4 minutes)
  const ai = checks.find((c) => c.target === "ai");
  const aiState = !process.env.ANTHROPIC_API_KEY ? "not_configured" : !flagOn(flags, "ai_assistant") ? (ai && ai.ok ? "disabled_responding" : "disabled_failing") : ai && ai.ok ? "responding" : "failing";
  return { checks, ai_state: aiState, config: configStatus() };
}

/* ─────────────── reports: CSV or PDF, built on the server, every export logged ─────────────── */
async function runReport(uid, b, rid) {
  const kind = s(b.report, 20), format = b.format === "pdf" ? "pdf" : "csv", p = period(b);
  if (!REPORTS[kind]) throw httpError(400, "invalid_report");
  const log = (outcome, detail) => rpc("admin_log_action", { p_actor: uid, p_perm: "reports.export", p_action: "report.export", p_target_type: "report", p_target_id: kind, p_reason: null,
    p_detail: { report: kind, format, from: p.p_from, to: p.p_to, ...detail }, p_outcome: outcome, p_request: rid });
  await log("requested", {}); // checks reports.export before any figure is read
  let report;
  try { report = await buildReport(kind, uid, p, rpc); }
  catch (e) { await log("failed", { error: e.error || "error" }).catch(() => {}); throw e; }
  const me = await rpc("admin_me", { p_actor: uid });
  const body = format === "pdf" ? toPdf(report, p, me) : toCsv(report, p, me);
  await log("ok", { bytes: body.length });
  return { filename: `doctine-${kind.replace("_", "-")}-${p.p_from.slice(0, 10)}-to-${p.p_to.slice(0, 10)}.${format}`, content_type: format === "pdf" ? "application/pdf" : "text/csv", body };
}

/* ─────────────── actions ─────────────── */
// The overview can read recorded results without generating a provider request.
async function providerHistory(uid, check = null) {
  let history = null;
  try {
    if (check) {
      await rpc("ai_provider_check_add", { p_row: { kind: "model_lookup", ok: check.model_accessible === true, ms: check.lookup_ms ?? null, provider: check.provider, model: check.model,
        error: check.model_accessible ? null : check.error, actor: uid } });
      if (check.test_request) await rpc("ai_provider_check_add", { p_row: { kind: "test_request", ok: check.test_request.ok, ms: check.test_request.ms, provider: check.provider, model: check.model,
        error: check.test_request.ok ? null : check.error, actor: uid } });
    }
    history = { available: true, ...(await rpc("admin_ai_provider_checks", { p_actor: uid })) };
  } catch (e) { if (e.status === 503) history = { available: false }; else throw e; }
  // The key's shape (length, prefix, stray spaces or quotes; never the key) explains a refused key without exposing it.
  return { check, history, key_shape: keyShape(process.env.ANTHROPIC_API_KEY || process.env.AI_API_KEY || ""), workspace_set: /^wrkspc_[A-Za-z0-9]{8,64}$/.test(String(process.env.ANTHROPIC_WORKSPACE_ID || "").trim()) };
}

// A failed optional read must not discard its siblings. Never forward an exception or RPC details.
async function overviewGroup(reads) {
  const entries = await Promise.all(Object.entries(reads).map(async ([key, value]) => {
    try { return [key, { data: await value }]; }
    catch (e) { return [key, { status: e.status || 502 }]; }
  }));
  return Object.fromEntries(entries);
}

const ACTIONS = {
  // Fixed, read-only groups. Keep the same database permission checks as each standalone
  // action and never pass caller-supplied operations into a write-capable action.
  ai_overview: async (uid, b, rid) => {
    switch (b.panel) {
      case "configuration": {
        await rpc("admin_incidents", { p_actor: uid }); // health.view, shared by all three reads
        return overviewGroup({
          ai_infrastructure: getSettings({ fresh: true }).then((st) => infrastructure({ flags: st.flags })),
          ai_provider_check: providerHistory(uid),
          release_status: RELEASE_STATUS,
        });
      }
      case "activity":
        return overviewGroup({
          ai_activity: ACTIONS.ai_activity(uid, { hours: 24 }),
          ai_traces: ACTIONS.ai_traces(uid, { days: 7 }),
          knowledge: ACTIONS.knowledge(uid),
        });
      case "operations":
        return overviewGroup({
          scan_jobs: ACTIONS.scan_jobs(uid, { hours: 24 }),
          ...(b.quality === true ? { data_quality: ACTIONS.data_quality(uid, { days: 30 }) } : {}),
          ...(b.retention === true ? { retention: ACTIONS.retention(uid, {}) } : {}),
        });
      case "management":
        return overviewGroup({
          ai_pilot: ACTIONS.ai_pilot(uid, { op: "list" }, rid),
          guardian_summary: ACTIONS.guardian_summary(uid),
        });
      default: throw httpError(400, "invalid");
    }
  },
  me: async () => null, // handled below
  accept_invite: async () => null, // handled below (only for people who are not yet members)
  // Fixed groups only. Each RPC still checks the signed-in actor's permissions.
  // Never accept an arbitrary list of actions or caller-selected actor IDs.
  analytics_panel: async (uid, b) => {
    const { p_from: from, p_to: to } = period(b);
    const now = { from, to };
    const prior = { from: new Date(2 * Date.parse(from) - Date.parse(to)).toISOString(), to: from };
    switch (b.panel) {
      case "acquisition": {
        const [overview, funnel, previous] = await Promise.all([
          ACTIONS.overview(uid, now), ACTIONS.funnel(uid, now), ACTIONS.funnel(uid, prior),
        ]);
        return { overview, funnel, previous };
      }
      case "trends": {
        const [series, comparison] = await Promise.all([
          ACTIONS.series(uid, now), ACTIONS.series(uid, prior),
        ]);
        return { series, comparison };
      }
      case "engagement": {
        const [current, previous] = await Promise.all([ACTIONS.engagement(uid, now), ACTIONS.engagement(uid, prior)]);
        return { current, previous };
      }
      case "adoption": {
        const [adoption, trend, cohorts] = await Promise.all([
          ACTIONS.adoption(uid, now), ACTIONS.adoption_trend(uid, { weeks: 12 }), ACTIONS.retention(uid, { weeks: 8 }),
        ]);
        return { adoption, trend, cohorts };
      }
      default: throw httpError(400, "invalid");
    }
  },
  overview: (uid, b) => rpc("admin_overview", { p_actor: uid, ...period(b) }),
  series: (uid, b) => rpc("admin_series", { p_actor: uid, ...period(b) }),
  funnel: (uid, b) => rpc("admin_funnel", { p_actor: uid, ...period(b) }),
  adoption: (uid, b) => rpc("admin_adoption", { p_actor: uid, ...period(b) }),
  adoption_trend: (uid, b) => rpc("admin_adoption_trend", { p_actor: uid, p_weeks: Math.min(Math.max(int(b.weeks, 12), 2), 52) }),
  engagement: (uid, b) => rpc("admin_engagement", { p_actor: uid, ...period(b) }),
  profile_analytics: (uid, b) => rpc("admin_profile_analytics", { p_actor: uid, ...period(b), p_inactive_days: Math.min(Math.max(int(b.inactive_days, 14), 1), 180) }),
  activity: (uid) => rpc("admin_activity", { p_actor: uid }),
  search: (uid, b) => rpc("admin_search", { p_actor: uid, p_q: s(b.q, 80) }),
  users: (uid, b) => rpc("admin_users", { p_actor: uid, p_q: s(b.q, 120) || null, p_status: s(b.status, 20) || null, p_sort: s(b.sort, 20) || null, p_page: int(b.page, 1), p_size: int(b.size, 25),
    p_from: iso(b.reg_from), p_to: iso(b.reg_to) }),
  user: (uid, b) => rpc("admin_user", { p_actor: uid, p_user: uuid(b.id) }),
  user_note: (uid, b, rid) => rpc("admin_user_action", { p_actor: uid, p_user: uuid(b.id), p_action: "note", p_reason: null, p_note: s(b.note, 1000), p_request: rid }),
  user_revoke_sessions: (uid, b, rid) => rpc("admin_user_action", { p_actor: uid, p_user: uuid(b.id), p_action: "revoke_sessions", p_reason: s(b.reason, 500), p_note: null, p_request: rid }),
  user_suspend: (uid, b, rid) => setSuspended(uid, b, rid, true),
  user_restore: (uid, b, rid) => setSuspended(uid, b, rid, false),
  user_reset_password: async (uid, b, rid) => {
    const id = uuid(b.id), { base, anon } = env();
    const req = await rpc("admin_log_action", { p_actor: uid, p_perm: "users.reset_password", p_action: "user.reset_password", p_target_type: "user", p_target_id: id, p_reason: s(b.reason, 500) || null, p_detail: null, p_outcome: "requested", p_request: rid });
    if (!req.email) throw httpError(404, "not_found");
    // Supabase's own reset email (the same one people get from "Forgot password"); no password is seen or set here.
    const r = await call(`${base}/auth/v1/recover`, { method: "POST", headers: { apikey: anon, "content-type": "application/json" }, body: JSON.stringify({ email: req.email }) });
    await rpc("admin_log_action", { p_actor: uid, p_perm: "users.reset_password", p_action: "user.reset_password", p_target_type: "user", p_target_id: id, p_reason: null, p_detail: { status: r.status }, p_outcome: r.ok ? "ok" : "failed", p_request: rid });
    return { ok: r.ok, error: r.ok ? undefined : r.status === 429 ? "email_rate_limited" : "email_failed" };
  },
  documents: (uid, b) => rpc("admin_documents", { p_actor: uid, ...period(b), p_page: int(b.page, 1), p_size: int(b.size, 25) }),
  flags: (uid) => rpc("admin_flags", { p_actor: uid }),
  set_flag: async (uid, b, rid) => { if (b.key === "maintenance") throw httpError(400, "invalid"); const r = await rpc("admin_set_flag", { p_actor: uid, p_key: s(b.key, 40), p_enabled: b.enabled === true, p_message: null, p_reason: s(b.reason, 500), p_request: rid }); _resetSettingsCache(); return r; },
  set_maintenance: async (uid, b, rid) => {
    const r = await rpc("admin_set_maintenance", { p_actor: uid, p_enabled: b.enabled === true, p_message: s(b.message, 300) || null, p_starts: iso(b.starts_at), p_ends: iso(b.ends_at), p_reason: s(b.reason, 500), p_request: rid });
    _resetSettingsCache(); return r;
  },
  announcements: (uid) => rpc("admin_announcements", { p_actor: uid }),
  announcement_save: (uid, b, rid) => {
    const d = b.data || {}, out = {};
    if (d.id) out.id = uuid(d.id);
    for (const k of ["kind", "title", "body", "status", "audience"]) if (typeof d[k] === "string") out[k] = d[k].slice(0, k === "body" ? 600 : 120);
    for (const k of ["starts_at", "ends_at"]) if (k in d) out[k] = d[k] ? iso(d[k]) : "";
    return rpc("admin_announcement_save", { p_actor: uid, p_data: out, p_request: rid });
  },
  incidents: (uid) => rpc("admin_incidents", { p_actor: uid }),
  incident_save: (uid, b, rid) => {
    const d = b.data || {}, out = {};
    if (d.id) out.id = uuid(d.id);
    for (const [k, n] of [["title", 160], ["status", 20], ["severity", 20], ["impact", 600], ["notes", 2000], ["update_note", 2000], ["assigned_email", 254]]) if (typeof d[k] === "string") out[k] = d[k].slice(0, n);
    return rpc("admin_incident_save", { p_actor: uid, p_data: out, p_request: rid });
  },
  alerts: (uid, b) => rpc("admin_alerts", { p_actor: uid, p_evaluate: b.evaluate !== false }),
  alert_update: (uid, b, rid) => rpc("admin_alert_update", { p_actor: uid, p_id: uuid(b.id), p_status: s(b.status, 20), p_request: rid }),
  team: (uid) => rpc("admin_team", { p_actor: uid }),
  perm_catalog: (uid) => rpc("admin_perm_catalog", { p_actor: uid }),
  invite: (uid, b, rid, req) => invite(uid, b, rid, req),
  invite_revoke: (uid, b, rid) => rpc("admin_invite_revoke", { p_actor: uid, p_id: uuid(b.id), p_reason: s(b.reason, 500), p_request: rid }),
  member_set: (uid, b, rid) => rpc("admin_member_set", { p_actor: uid, p_user: uuid(b.id), p_status: s(b.status, 20), p_permissions: b.permissions === undefined || b.permissions === null ? null : perms(b.permissions),
    p_reason: s(b.reason, 500), p_request: rid }),
  session: (uid, b, rid, req, token) => {
    const sid = String(claims(token).session_id || ""); if (!sid) throw httpError(400, "invalid");
    return rpc("admin_log_session", { p_actor: uid, p_event: b.event === "sign_out" ? "sign_out" : "sign_in", p_session: createHash("sha256").update(sid).digest("hex").slice(0, 16), p_request: rid });
  },
  page_denied: async (uid, b, rid) => { await rpc("admin_log_denied", { p_actor: uid, p_action: "page:" + s(b.page, 30).replace(/[^a-z_]/g, ""), p_request: rid }); return { ok: true }; },
  interest_list: (uid, b, rid) => rpc("admin_interest_list", { p_actor: uid, p_kind: b.kind === "patient" ? "patient" : "doctor", p_request: rid }),
  product_overview: (uid, b) => rpc("admin_product_overview", { p_actor: uid, ...period(b) }),
  data_overview: (uid, b) => rpc("admin_data_overview", { p_actor: uid, ...period(b) }),
  support_list: (uid, b) => rpc("admin_support", { p_actor: uid, p_status: s(b.status, 20) || null, p_mine: b.mine === true, p_page: int(b.page, 1) }),
  support_item: (uid, b, rid) => rpc("admin_support_item", { p_actor: uid, p_id: uuid(b.id), p_request: rid }),
  support_update: (uid, b, rid) => {
    const d = b.data || {}, out = {};
    for (const [k, n] of [["status", 20], ["priority", 20], ["assigned_email", 254]]) if (typeof d[k] === "string") out[k] = d[k].slice(0, n);
    return rpc("admin_support_update", { p_actor: uid, p_id: uuid(b.id), p_data: out, p_request: rid });
  },
  support_message: (uid, b, rid) => rpc("admin_support_message", { p_actor: uid, p_id: uuid(b.id), p_body: s(b.body, 2000), p_internal: b.internal === true, p_request: rid }),
  feedback: (uid, b) => rpc("admin_feedback", { p_actor: uid, p_status: s(b.status, 20) || null, p_kind: s(b.kind, 20) || null, p_page: int(b.page, 1) }),
  feedback_update: (uid, b, rid) => rpc("admin_feedback_update", { p_actor: uid, p_id: uuid(b.id), p_status: s(b.status, 20), p_request: rid }),
  work: (uid, b) => rpc("admin_work", { p_actor: uid, p_type: s(b.type, 20) || null, p_status: s(b.status, 20) || null, p_page: int(b.page, 1) }),
  work_save: (uid, b, rid) => {
    const d = b.data || {}, out = {};
    if (d.id) out.id = uuid(d.id);
    if (d.source_feedback) out.source_feedback = uuid(d.source_feedback);
    for (const [k, n] of [["type", 20], ["title", 160], ["description", 4000], ["status", 20], ["priority", 20], ["severity", 20], ["category", 40], ["assigned_email", 254]]) if (typeof d[k] === "string") out[k] = d[k].slice(0, n);
    return rpc("admin_work_save", { p_actor: uid, p_data: out, p_request: rid });
  },
  content: (uid, b) => rpc("admin_content", { p_actor: uid, p_type: s(b.type, 20) || null }),
  content_save: (uid, b, rid) => {
    const d = b.data || {}, out = {};
    if (d.id) out.id = uuid(d.id);
    for (const [k, n] of [["type", 20], ["title", 160], ["body", 20000], ["clinical_note", 500]]) if (typeof d[k] === "string") out[k] = d[k].slice(0, n);
    if (typeof d.clinical === "boolean") out.clinical = d.clinical;
    return rpc("admin_content_save", { p_actor: uid, p_data: out, p_action: s(b.op, 20), p_request: rid });
  },
  audit: (uid, b) => rpc("admin_audit", { p_actor: uid, p_admin: s(b.admin, 120) || null, p_action: s(b.filter_action, 64) || null, p_target: s(b.target, 80) || null, p_from: iso(b.from), p_to: iso(b.to), p_page: int(b.page, 1), p_size: int(b.size, 50) }),
  security: (uid) => rpc("admin_security", { p_actor: uid }),
  health: async (uid, b, rid, req) => { await rpc("admin_incidents", { p_actor: uid }); return healthChecks(uid, new URL(req.url).origin); }, // the incidents call checks health.view
  uptime: (uid, b) => rpc("admin_uptime", { p_actor: uid, p_days: Math.min(Math.max(int(b.days, 7), 1), 90) }),
  // configuration only, never health data; the incidents call checks health.view
  // stored assistant traces (codes, timings, tokens; no person or content); the function checks health.view
  ai_traces: async (uid, b) => { try { return { available: true, ...(await rpc("admin_ai_traces", { p_actor: uid, p_days: Math.min(30, Math.max(1, parseInt(b.days, 10) || 7)) })) }; }
    catch (e) { if (e.status === 503) { await rpc("admin_incidents", { p_actor: uid }); return { available: false }; } throw e; } },
  // Guardian incidents in the last 30 days, counts only (Founder only; no person, location or contact)
  guardian_summary: async (uid) => { const d = deliveryAdapter(process.env), ready = { contact_links: !!linkSecret(process.env), delivery: { provider: d.name, live: !!d.live } };
    try { return { available: true, ...(await rpc("admin_guardian_summary", { p_actor: uid })), ...ready }; }
    catch (e) { if (e.status === 503) return { available: false }; throw e; } },
  // doctor network (phase 1): the verification queue. Credential files open through a 60-second link; every opening is logged.
  doctors: (uid, b) => rpc("admin_practitioners", { p_actor: uid, p_status: DOCTOR_STATUSES.includes(b.status) ? b.status : null }),
  sharing_summary: async (uid) => { try { return { available: true, ...(await rpc("admin_sharing_summary", { p_actor: uid })) }; } catch (e) { if (e.status === 503) return { available: false }; throw e; } },
  doctor: (uid, b, rid) => rpc("admin_practitioner", { p_actor: uid, p_user: uuid(b.id), p_request: rid }),
  doctor_document: async (uid, b, rid) => {
    const d = await rpc("admin_practitioner_document", { p_actor: uid, p_user: uuid(b.id), p_doc: uuid(b.doc), p_request: rid });
    const { base, service } = env();
    const r = await call(`${base}/storage/v1/object/sign/practitioner-credentials/${String(d.path).split("/").map(encodeURIComponent).join("/")}`, { method: "POST", headers: serviceHeaders(service, { "content-type": "application/json" }), body: JSON.stringify({ expiresIn: 60 }) });
    const j = await r.json().catch(() => ({}));
    const signed = j.signedURL || j.signedUrl;
    if (!r.ok || typeof signed !== "string") throw httpError(502, "storage_error");
    return { url: base + "/storage/v1" + (signed.startsWith("/") ? signed : "/" + signed), mime: d.mime, file_name: d.file_name, expires_in: 60 };
  },
  doctor_set_status: (uid, b, rid) => {
    if (!DOCTOR_STATUSES.includes(b.to)) throw httpError(400, "invalid");
    const e = b.evidence && typeof b.evidence === "object" && !Array.isArray(b.evidence) ? b.evidence : null;
    // Five separate checks (20261215000000_doctor_pilot); only known values pass through, and the database decides.
    const m = e && e.registration_matched && typeof e.registration_matched === "object" ? e.registration_matched : {};
    const c = e && e.checks && typeof e.checks === "object" ? e.checks : {};
    const evidence = e ? { register: s(e.register, 20), register_name: s(e.register_name, 120), checked_on: s(e.checked_on, 10), register_reference: s(e.register_reference, 200), notes: s(e.notes, 1000),
      not_verified: s(e.not_verified, 1000),
      registration_matched: Object.fromEntries(["name", "registration_number", "council", "active"].map((k) => [k, m[k] === true])),
      checks: Object.fromEntries(Object.entries(DOCTOR_CHECKS).map(([k, d]) => [k, d.values.includes(c[k]) ? c[k] : "not_checked"])),
      documents_reviewed: (Array.isArray(e.documents_reviewed) ? e.documents_reviewed : []).slice(0, 20).map((x) => uuid(x)).filter(Boolean) } : null;
    return rpc("admin_practitioner_transition", { p_actor: uid, p_user: uuid(b.id), p_to: b.to, p_reason: s(b.reason, 1000) || null, p_evidence: evidence, p_request: rid });
  },
  // pilot accounts for the records assistant (Founder only; add/remove audited with a reason)
  ai_pilot: async (uid, b, rid) => { const act = ["list", "add", "remove"].includes(b.op) ? b.op : "list";
    return rpc("admin_ai_pilot", { p_actor: uid, p_action: act, p_email: act === "list" ? null : s(b.email, 200), p_reason: act === "list" ? null : s(b.reason, 500), p_request: rid }); },
  // A real provider check (health.view): the model lookup plus one tiny request with no person's data. Each result is
  // recorded (migration 20261129000000_ai_provider_checks) so the console can show the last time the AI really answered.
  ai_provider_check: async (uid, b) => {
    await rpc("admin_incidents", { p_actor: uid });
    const run = b.run === true;
    const check = run ? await providerCheck({ generate: true }) : null;
    return providerHistory(uid, check);
  },
  // Assistant activity (migration 20261130000000_knowledge): counts and codes only, from one metadata row per reply.
  ai_activity: async (uid, b) => {
    const hours = Number.isInteger(b.hours) && b.hours >= 1 && b.hours <= 720 ? b.hours : 24;
    try { return { available: true, hours, ...(await rpc("admin_ai_chat_activity", { p_actor: uid, p_hours: hours })) }; }
    catch (e) { if (e.status === 503) { await rpc("admin_incidents", { p_actor: uid }); return { available: false, hours }; } throw e; }
  },
  // Medical sources the assistant may quote: what is loaded, what a doctor approved, and whether search is switched on.
  knowledge: async (uid) => {
    const provider = String(process.env.KNOWLEDGE_PROVIDER || "none").toLowerCase().replace(/[^a-z]/g, "").slice(0, 20) || "none";
    try { return { available: true, provider, ...(await rpc("admin_knowledge_overview", { p_actor: uid })) }; }
    catch (e) { if (e.status === 503) { await rpc("admin_incidents", { p_actor: uid }); return { available: false, provider }; } throw e; }
  },
  // Approve (with the reviewing doctor's name and the review date), send back to draft, or retire. ai.manage (founder).
  knowledge_set_status: (uid, b) => {
    if (!/^[0-9a-f-]{36}$/.test(b.id || "") || !["draft", "approved", "retired"].includes(b.status)) throw httpError(400, "invalid");
    const reviewedOn = /^\d{4}-\d{2}-\d{2}$/.test(b.reviewed_on || "") ? b.reviewed_on : null;
    return rpc("admin_knowledge_set_status", { p_actor: uid, p_source: b.id, p_status: b.status, p_reviewed_by: s(b.reviewed_by, 120) || null, p_reviewed_on: reviewedOn });
  },
  // Data quality (migration 20261204000000): counts of finding codes across check runs; no account, record or text.
  data_quality: async (uid, b) => {
    const days = Number.isInteger(b.days) && b.days >= 1 && b.days <= 365 ? b.days : 30;
    try { return { available: true, days, ...(await rpc("admin_data_quality", { p_actor: uid, p_days: days })) }; }
    catch (e) { if (e.status === 503) { await rpc("admin_incidents", { p_actor: uid }); return { available: false, days }; } throw e; }
  },
  // Document-reading job ledger (migration 20261204010000): running now, done, failed, retried, error codes, timings.
  scan_jobs: async (uid, b) => {
    const hours = Number.isInteger(b.hours) && b.hours >= 1 && b.hours <= 720 ? b.hours : 24;
    try { return { available: true, hours, ...(await rpc("admin_scan_jobs", { p_actor: uid, p_hours: hours })) }; }
    catch (e) { if (e.status === 503) { await rpc("admin_incidents", { p_actor: uid }); return { available: false, hours }; } throw e; }
  },
  // Retention (migration 20261204020000): the rules, rows and oldest row per table, recent runs (security.view);
  // run the purge now (maintenance.manage, audited). It never deletes anyone's health records (docs/RETENTION.md).
  retention: async (uid, b) => {
    // Analytics requests a cohort window. The no-window overload reads log policies.
    // Each database overload enforces its own permission.
    if (Object.hasOwn(b, "weeks")) return rpc("admin_retention", { p_actor: uid, p_weeks: Math.min(Math.max(int(b.weeks, 8), 1), 26) });
    try { return { available: true, ...(await rpc("admin_retention", { p_actor: uid })) }; }
    catch (e) { if (e.status === 503) { await rpc("admin_incidents", { p_actor: uid }); return { available: false }; } throw e; }
  },
  retention_run: (uid, b, rid) => rpc("admin_retention_run", { p_actor: uid, p_request: rid }),
  release_status: async (uid) => { await rpc("admin_incidents", { p_actor: uid }); return RELEASE_STATUS; },
  ai_infrastructure: async (uid) => { await rpc("admin_incidents", { p_actor: uid }); const st = await getSettings({ fresh: true }); return infrastructure({ flags: st.flags }); },
  errors: (uid, b) => rpc("admin_errors", { p_actor: uid, p_status: s(b.status, 20) || null }),
  error: (uid, b) => { if (!/^[0-9a-f]{32}$/.test(b.id || "")) throw httpError(400, "invalid_id"); return rpc("admin_error", { p_actor: uid, p_fp: b.id }); },
  error_update: (uid, b, rid) => { if (!/^[0-9a-f]{32}$/.test(b.id || "")) throw httpError(400, "invalid_id"); return rpc("admin_error_update", { p_actor: uid, p_fp: b.id, p_status: s(b.status, 20), p_request: rid }); },
  prefs: (uid) => rpc("admin_prefs", { p_actor: uid }),
  set_prefs: (uid, b, rid) => rpc("admin_set_prefs", { p_actor: uid, p_email_alerts: b.email_alerts === true, p_min_severity: s(b.min_severity, 10) || "warning", p_request: rid }),
  settings_status: async (uid) => { const prefs = await rpc("admin_prefs", { p_actor: uid }); return { prefs, config: configStatus(), reports: Object.entries(REPORTS).map(([k, v]) => ({ key: k, ...v })) }; },
  exports: (uid) => rpc("admin_exports", { p_actor: uid }),
  report: (uid, b, rid) => runReport(uid, b, rid),
  // older names, kept for compatibility
  pdf: (uid, b, rid) => runReport(uid, { ...b, report: b.report || "growth", format: "pdf" }, rid),
  export: (uid, b, rid) => runReport(uid, { ...b, report: ({ summary: "growth", daily: "engagement", audit: "admin_activity" })[b.report] || b.report, format: "csv" }, rid),
};

const perms = (v) => { if (!Array.isArray(v) || v.length > 60 || v.some((x) => typeof x !== "string" || !/^[a-z_]+\.[a-z_]+$/.test(x))) throw httpError(400, "invalid"); return v; };

/* Founder only (checked by the database first): record the invitation, then send Supabase's invitation email to an email
   with no account yet. Someone who already has a Doctine account is told to sign in at /admin, where they accept. */
async function invite(uid, b, rid, req) {
  const email = s(b.email, 254).toLowerCase();
  const r = await rpc("admin_invite_create", { p_actor: uid, p_email: email, p_permissions: perms(b.permissions || []), p_reason: s(b.reason, 500), p_request: rid });
  if (!r || !r.ok) return r;
  let delivery = "existing_account";
  if (!r.existing_account) {
    const { base, service } = env();
    const to = new URL("/admin/", new URL(req.url).origin).toString();
    const res = await call(`${base}/auth/v1/invite?redirect_to=${encodeURIComponent(to)}`, { method: "POST", headers: serviceHeaders(service, { "content-type": "application/json" }), body: JSON.stringify({ email, data: {} }) });
    delivery = res.ok ? "email_sent" : "email_failed";
    if (!res.ok) console.error("[admin] invite email", res.status);
  }
  await rpc("admin_invite_delivery", { p_actor: uid, p_id: r.id, p_delivery: delivery, p_request: rid });
  return { ok: true, id: r.id, delivery };
}

async function setSuspended(uid, b, rid, on) {
  const id = uuid(b.id), { base, service } = env();
  const r = await rpc("admin_user_action", { p_actor: uid, p_user: id, p_action: on ? "suspend" : "restore", p_reason: s(b.reason, 500), p_note: null, p_request: rid });
  if (!r || !r.ok) return r;
  // Supabase's supported way to block sign-in: ban_duration on the Auth admin API.
  const res = await call(`${base}/auth/v1/admin/users/${id}`, { method: "PUT", headers: serviceHeaders(service, { "content-type": "application/json" }), body: JSON.stringify({ ban_duration: on ? "876000h" : "none" }) });
  await rpc("admin_log_action", { p_actor: uid, p_perm: "users.suspend", p_action: on ? "user.suspend" : "user.restore", p_target_type: "user", p_target_id: id, p_reason: null, p_detail: { status: res.status, sessions_ended: r.sessions_ended }, p_outcome: res.ok ? "ok" : "failed", p_request: rid });
  return { ok: res.ok, sessions_ended: r.sessions_ended, error: res.ok ? undefined : "auth_update_failed" };
}

export default async (req, context) => {
  if (req.method !== "POST") return json({ error: "invalid" }, 405);
  const { base, anon, service } = env();
  if (!base || !anon || !service) return json({ error: "not_configured" }, 503);
  const rl = await checkRate(req, context, "admin");
  if (!rl.allowed) return refused(rl, { error: rl.error });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || token.length > 4096) return json({ error: "unauthorized" }, 401);

  const parsed = await readJson(req, 16 * 1024);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const b = parsed.body && typeof parsed.body === "object" && !Array.isArray(parsed.body) ? parsed.body : {};
  const action = s(b && b.action, 40);
  if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) return json({ error: "invalid_action" }, 400);
  const rid = randomUUID();

  try {
    // 1. Who is this? Supabase checks the token itself (expired, signed out and banned tokens are refused).
    const who = await call(`${base}/auth/v1/user`, { headers: { apikey: anon, authorization: `Bearer ${token}` } }, IDENTITY_TIMEOUT, true, 9000 - IDENTITY_TIMEOUT);
    if (!who.ok) return json({ error: "unauthorized" }, 401);
    const user = await who.json();
    const uid = user && UUID.test(user.id || "") ? user.id : null;
    if (!uid) return json({ error: "unauthorized" }, 401);

    // 2. Are they in the leadership team? (The database decides; nothing from the browser is trusted.)
    const me = await rpc("admin_me", { p_actor: uid });
    if (!me || !me.role) {
      // Not a member. The only thing they can do is see, and accept, an invitation to their own verified email.
      if (me && me.invite && action === "me") return json({ role: null, invite: me.invite, request_id: rid });
      if (me && me.invite && action === "accept_invite") {
        const out = await rpc("admin_invite_accept", { p_actor: uid, p_id: uuid(b.id), p_request: rid });
        return json({ data: out, request_id: rid }, out && out.ok ? 200 : 403);
      }
      await rpc("admin_log_denied", { p_actor: uid, p_action: action, p_request: rid }).catch(() => {});
      return json({ error: "forbidden", suspended: !!(me && me.suspended), request_id: rid }, 403);
    }
    // 3. Two-step sign-in, always.
    const aal = claims(token).aal;
    if (aal !== "aal2") {
      if (action !== "me") return json({ error: "mfa_required", request_id: rid }, 403);
      return json({ ...me, mfa_required: true, mfa_enrolled: !!me.mfa_enrolled, request_id: rid });
    }
    if (action === "me") return json({ ...me, aal, request_id: rid });

    const out = await ACTIONS[action](uid, b, rid, req, token);
    if (out && out.content_type) return new Response(out.body, { status: 200, headers: { "content-type": out.content_type + (out.content_type.startsWith("text/") ? "; charset=utf-8" : ""), "content-disposition": `attachment; filename="${out.filename}"`, "cache-control": "no-store", "x-request-id": rid } });
    return json({ data: out, request_id: rid });
  } catch (e) {
    if (e && e.status) return json({ error: e.error, request_id: rid }, e.status);
    console.error("[admin]", action, e && e.name);
    await reportServerError("/api/admin " + action, e, rid);
    return json({ error: "server_error", request_id: rid }, 502);
  }
};

export const config = { path: "/api/admin" };
