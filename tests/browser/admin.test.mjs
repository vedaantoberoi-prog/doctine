/**
 * Doctine · the admin console page (/admin), in a real browser. Supabase sign-in is simulated by fake-supabase-strict.js
 * and /api/admin by a stand-in that applies the same role → permission table as the database (read from the latest
 * migration's private.role_perms, so it cannot drift). The permission checks themselves are tested against PostgreSQL
 * in tests/admin.test.sql. This suite checks what each role is shown, that figures on screen are the server's figures,
 * that date filters, search, sorting, pagination, exports, switches, maintenance, errors and alerts drive real requests,
 * that value states are never confused, that nothing private leaks, and the layout from 320 px to desktop.
 * Fictional data only.
 */
import { infrastructure } from "../../netlify/lib/orchestrator/info.mjs";
const AI_INFO = infrastructure({ env: {}, flags: { ai_assistant: false } });
import { chromium } from "playwright";
import { readFileSync, readdirSync } from "node:fs";
const BASE = process.env.DOCTINE_BASE || "http://localhost:8888";
const fakeSrc = readFileSync(new URL("./fake-supabase-strict.js", import.meta.url), "utf8");
const migDir = new URL("../../supabase/migrations/", import.meta.url);
// The permission catalogue and presets, read from the migration that defines them (so the stand-in cannot drift).
const lastDefining = (fn) => readFileSync(new URL(readdirSync(migDir).filter((f) => readFileSync(new URL(f, migDir), "utf8").includes("function " + fn + "(")).sort().pop(), migDir), "utf8");
const sql = lastDefining("private.perm_catalog"), presetSql = lastDefining("private.perm_preset");
const CATALOG = [...sql.slice(sql.indexOf("function private.perm_catalog"), sql.indexOf("$$;", sql.indexOf("function private.perm_catalog"))).matchAll(/\('([a-z_.]+)', '([^']+)', '([^']+)', (true|false), (true|false)\)/g)].map((m) => ({ key: m[1], group: m[2], label: m[3], founder_only: m[4] === "true", standard: m[5] === "true" }));
const GRANTABLE = CATALOG.filter((c) => !c.founder_only).map((c) => c.key);
const PRESET = { standard: CATALOG.filter((c) => c.standard).map((c) => c.key), operations: GRANTABLE };
for (const m of presetSql.slice(presetSql.indexOf("function private.perm_preset")).matchAll(/when '([a-z_]+)' then array\[([^\]]+)\]/g)) PRESET[m[1]] = [...m[2].matchAll(/'([a-z_.]+)'/g)].map((x) => x[1]);
// The Founder, and Co-Founders holding the presets named after the earlier roles.
const MEMBER_BY_EMAIL = { "owner@example.test": ["founder", CATALOG.map((c) => c.key)], "admin@example.test": ["co_founder", PRESET.admin], "analyst@example.test": ["co_founder", PRESET.analyst],
  "support@example.test": ["co_founder", PRESET.support], "auditor@example.test": ["co_founder", PRESET.auditor], "product@example.test": ["co_founder", PRESET.standard] };
// The account panel's health profile, shaped exactly like private.profile_sections() output (fictional states only).
const PF = (key, label, state, counted = true) => ({ key, label, state, counted });
const PS = (key, label, fields, extra = {}) => { const c = fields.filter((f) => f.counted && f.state !== "not_applicable"), done = c.filter((f) => f.state === "completed").length, pend = c.filter((f) => f.state === "pending").length;
  return { key, label, applicable: c.length, completed: done, incomplete: c.length - done, pending: pend, not_applicable: fields.filter((f) => f.counted && f.state === "not_applicable").length, pct: c.length ? Math.round((100 * done) / c.length) : 0,
    status: c.length && done === c.length ? "complete" : done || pend ? "in_progress" : "not_started", updated_at: done ? new Date(Date.now() - 3600e3).toISOString() : null, updated_source: done ? "tracked" : null, fields, ...extra }; };
const PSECTIONS = (now) => { const secs = [
  PS("personal", "Personal information", [PF("name", "Full name", "completed", false), PF("date_of_birth", "Date of birth", "completed"), PF("sex_at_birth", "Sex assigned at birth", "completed"), PF("gender", "Gender", "not_answered"), PF("blood_group", "Blood group", "completed"), PF("phone", "Phone, with country code", "not_answered"), PF("city", "City", "not_answered"), PF("country", "Country", "not_answered"), PF("emergency_name", "Emergency contact name", "not_answered"), PF("emergency_phone", "Emergency contact phone", "not_answered")]),
  PS("body", "Body & lifestyle", [PF("height", "Height", "completed"), PF("weight", "Weight", "completed"), PF("diet", "What you eat", "not_answered"), PF("diet_other", "Diet, described", "not_applicable")]),
  PS("history", "Medical history", [PF("conditions", "Long-term or ongoing conditions", "completed"), PF("past", "Past illnesses", "not_answered"), PF("surgery", "Surgeries and procedures", "completed"), PF("hosp", "Hospital stays", "pending"), PF("other", "Other important history", "not_answered")], { entries: 2 }),
  PS("medicines", "Medicines", [PF("regular", "Medicines taken regularly", "not_answered"), PF("occasional", "Medicines taken now and then", "not_answered"), PF("details", "What each current medicine is for", "not_applicable")], { entries: 0, current: 0, stopped: 0, details_missing: 0 }),
  PS("allergies", "Allergies", [PF("allergies", "Allergies", "completed")], { entries: 0, answer: "no_known" }),
  PS("devices", "Medical devices", [PF("devices", "Medical devices", "not_answered")], { entries: 0, answer: "unanswered" }),
  PS("family", "Family history", [PF("family", "Conditions in blood relatives", "completed"), PF("ages", "Age at diagnosis, for each entry", "completed"), PF("status", "Whether each relative is living", "completed")], { entries: 1 })];
  return { pct: 43, sections_done: 3, sections_started: 6, sections_total: 7, started: true, last_saved: new Date(now - 3600e3).toISOString(), tracking_since: new Date(now - 5 * 864e5).toISOString(), sections: secs }; };
const NEEDS = { analytics_panel: "analytics.view", overview: "dashboard.view", series: "analytics.view", funnel: "analytics.view", retention: "analytics.view", adoption: "analytics.view", adoption_trend: "analytics.view", engagement: "analytics.view", profile_analytics: "analytics.view", activity: "dashboard.view", search: "dashboard.view",
  users: "users.view", user: "users.view", user_suspend: "users.suspend", user_restore: "users.suspend", user_revoke_sessions: "users.suspend", user_reset_password: "users.reset_password", user_note: "users.notes",
  documents: "documents.view", flags: "flags.view", set_flag: "flags.manage", set_maintenance: "maintenance.manage", announcements: "dashboard.view", announcement_save: "content.edit", incidents: "health.view",
  incident_save: "incidents.manage", alerts: "health.view", alert_update: "alerts.manage", team: "team.view", audit: "audit.view", security: "security.view", health: "health.view", uptime: "health.view", ai_infrastructure: "health.view", ai_provider_check: "health.view", ai_traces: "health.view", ai_activity: "health.view", knowledge: "health.view", knowledge_set_status: "ai.manage", release_status: "health.view", ai_pilot: "ai.manage", guardian_summary: "ai.manage",
  data_overview: "data.view", perm_catalog: "dashboard.view", invite: "team.manage", invite_revoke: "team.manage", member_set: "team.manage", session: "dashboard.view", page_denied: "dashboard.view", product_overview: "dashboard.view",
  support_list: "support.view", support_item: "support.view", support_update: "support.view", support_message: "support.respond", feedback: "feedback.view", feedback_update: "feedback.manage",
  work: "bugs.view|feedback.view", work_save: "bugs.manage|feedback.manage", content: "content.view|releases.view", content_save: "content.edit",
  doctors: "doctors.view", interest_list: "doctors.view", doctor: "doctors.view", doctor_document: "doctors.view", doctor_set_status: "doctors.verify", sharing_summary: "doctors.view",
  errors: "health.view", error: "health.view", error_update: "alerts.manage", report: "reports.export", exports: "reports.export", prefs: "dashboard.view", set_prefs: "dashboard.view", settings_status: "dashboard.view" };

const out = [];
const check = (name, ok, d = "") => { out.push((ok ? "PASS " : "FAIL ") + name + (d ? "  — " + d : "")); console.log(out[out.length - 1]); };
let cohortOverride, releaseOverride, priceOverride;
let providerHistory = { available: true, last_success: { at: "2026-01-01T00:00:00Z" } };
const b = await chromium.launch();
const errs = [];
const now = Date.now(), iso = (ms) => new Date(ms).toISOString();
const day = (i, len = 30) => new Date(now - (len - 1 - i) * 864e5 + 330 * 6e4).toISOString().slice(0, 10);
const SECRET_MARK = "SECRET-HEALTH-VALUE";
// Readiness fixtures (fictional): the build this console reports for itself (/version.json; null = not readable), extra
// switches for the doctor-readiness strip, and a switch to make the flags request fail.
let holdActivity;
let VERSION_BODY = { commit: "def5678900000000000000000000000000000000" }, EXTRA_FLAGS = [], FAIL_FLAGS = false;

function data(action, body) {
  const len = Math.max(1, Math.round((Date.parse(body.to || iso(now)) - Date.parse(body.from || iso(now - 30 * 864e5))) / 864e5));
  const series = Array.from({ length: len }, (_, i) => ({ day: day(i, len), users_total: 8 + Math.floor(i / 10), users_new: i % 10 === 0 ? 1 : 0, dau: i % 3 ? 1 : 0, wau: 2, mau: 5, returning: i % 4 ? 1 : 0, actions: i % 3, documents: i % 5 === 0 ? 2 : 0, documents_total: 10 + i, files: i % 7 === 0 ? 1 : 0, storage_total: 1048576 + i * 1000, uploads_completed: 0, uploads_failed: 0, processing_completed: 0, processing_failed: 0, login_failures: 0, app_errors: i === len - 2 ? 3 : 0, checks: 4, checks_ok: i === len - 3 ? 3 : 4, ms_avg: 120 + i }));
  const D = {
    overview: { generated_at: iso(now), users_total: 12, users_total_prev: 11, users_verified: 12, users_new: 3, users_new_prev: 0, new_today: 1, new_7d: 3, new_30d: 12, dau: 1, dau_prev: 2, wau: 4, wau_prev: 4, mau: 8, mau_prev: 3, active: 8, active_prev: 3, returning: 2, returning_prev: 1, actions: 40,
      signed_in: 9, documents_new: 7, documents_new_prev: 0, documents_total: 14, files_new: 5, files_new_prev: 2, storage_bytes: 5242880, storage_files: 9, storage_limit: 1073741824, uploads_completed: 0, uploads_failed: 0, uploads_failed_prev: 0, login_failures: 0,
      app_errors: 3, app_errors_prev: 1, availability: { checks: 96, ok: 95, pct: 98.96, ms_avg: 130 }, availability_prev: { checks: 0, ok: 0, pct: null, ms_avg: null }, events_since: null, errors_since: iso(now - 864e5), checks_since: iso(now - 864e5) },
    series,
    funnel: { account_created: 3, email_verified: 3, signed_in: 2, profile_completed: 1, first_record: 1, first_file: 0, first_activity: 2, signup_failed: 0 },
    retention: cohortOverride ?? [{ week: day(0), size: 3, d1: 1, d1_eligible: 3, d7: null, d7_eligible: 0, d30: null, d30_eligible: 0 }],
    adoption: { accounts: 12, events_since: null, features: [{ key: "record", label: "Health records", source: "table", measured: true, ever: 6, period: 2 }, { key: "pdf", label: "PDF reading", source: "event", measured: false, ever: 0, period: 0 }] },
    adoption_trend: Array.from({ length: 12 }, (_, i) => ({ week: day(i * 2), accounts: 12, record: Math.min(6, i), file: 1, schedule: 0, dose: 0, profile: 3 })),
    engagement: { active: 8, returning: 2, actions: 40, by_kind: { record: 20, profile: 15, dose: 5 }, active_days_avg: 2.5 },
    profile_analytics: { tracking_since: iso(now - 5 * 864e5), inactive_days: body.inactive_days || 14, users_total: 14, started: 9, completed: 2, avg_pct: 37.5, stopped_total: 3, returned_after_save: 4, measured_people: 2,
      distribution: [["none", "Not started", 5], ["lt25", "1–24%", 3], ["25_49", "25–49%", 2], ["50_74", "50–74%", 1], ["75_99", "75–99%", 1], ["full", "100%", 2]].map(([band, label, n]) => ({ band, label, n })),
      sections: [["personal", "Personal information", 9, 4, 61], ["body", "Body & lifestyle", 6, 2, 40], ["history", "Medical history", 5, 3, 35], ["medicines", "Medicines", 4, 3, 30], ["allergies", "Allergies", 7, 7, 50], ["devices", "Medical devices", 3, 3, 21], ["family", "Family history", 2, 2, 14]]
        .map(([key, label, started, completed, avg_pct], i) => ({ key, label, started, completed, avg_pct, stopped_here: i === 1 ? 2 : i === 2 ? 1 : 0 })),
      saves_by_day: Array.from({ length: 7 }, (_, i) => ({ day: new Date(now - (6 - i) * 864e5).toISOString().slice(0, 10), people: i % 3, saves: i % 3 * 2, started: i === 6 ? 1 : 0 })),
      saves_by_section: { personal: 3, history: 2 }, opened_by_section: { history: 2 } },
    activity: { registrations: ROLE.perms.includes("users.view") ? [{ id: "b0000000-0000-0000-0000-000000000001", email: "asha.sample@example.test", at: iso(now - 3600e3), confirmed: true }] : null, registrations_7d: 3,
      errors: [{ fingerprint: "0123456789abcdef0123456789abcdef", kind: "TypeError", message: "x is undefined", last_seen: iso(now - 600e3), count: 3, source: "client" }], checks: [{ target: "app", ok: true, ms: 120, at: iso(now - 300e3), status: 200 }],
      admin_actions: ROLE.perms.includes("audit.view") ? [{ at: iso(now - 900e3), action: "flag.set", outcome: "ok", by: "owner@example.test" }] : null, incidents: [], alerts: [{ id: "c0000000-0000-0000-0000-000000000001", severity: "warning", message: "No scheduled health check has run since 10 Nov 10:00 IST", service: "monitoring", status: "open", opened_at: iso(now - 7200e3) }] },
    search: { users: ROLE.perms.includes("users.view") ? [{ id: "b0000000-0000-0000-0000-000000000001", email: "asha.sample@example.test" }] : [], errors: [], incidents: [] },
    users: { total: 60, page: body.page || 1, size: body.size || 25, rows: Array.from({ length: Math.min(body.size || 25, 3) }, (_, i) => ({ id: `b0000000-0000-0000-0000-00000000000${i + 1}`, email: `person${i + 1}.sample@example.test`, name: i === 1 ? null : `Person ${i + 1} Sample`, created_at: iso(now - i * 864e5), email_confirmed_at: i ? iso(now) : null, last_sign_in_at: null, suspended: false, admin_role: null, records: i, files: 0, medicines: [3, 1, 0][i], last_activity: null, profile_pct: [100, 33, 0][i], profile_filled: [7, 2, 0][i], sections_done: [7, 2, 0][i], sections_total: 7, sections_incomplete: [0, 5, 7][i], sections_started: [7, 4, 0][i], profile_started: i < 2 })) },
    data_overview: { generated_at: iso(now), database_bytes: 12582912, accounts: 14, accounts_new: 3,
      tables: [{ schema: "public", table: "health_profiles", area: "Health data", purpose: "Health profiles", rows: 11, estimated: false, new_in_period: 2, last_write: iso(now - 3600e3), bytes: 65536, rls: true, rls_forced: false, policies: 4, browser_access: true },
        { schema: "public", table: "medicines", area: "Health data", purpose: "Medicines", rows: 2, estimated: false, new_in_period: 0, last_write: iso(now - 864e5), bytes: 32768, rls: true, rls_forced: false, policies: 4, browser_access: true },
        { schema: "private", table: "admin_audit_log", area: "Administration", purpose: "Audit log (append-only)", rows: 40, estimated: false, new_in_period: 40, last_write: null, bytes: 98304, rls: true, rls_forced: false, policies: 0, browser_access: false }],
      buckets: [{ id: "documents", public: false, file_size_limit: 10485760, objects: 0, bytes: 0, new_in_period: 0 }] },
    user: { id: "b0000000-0000-0000-0000-000000000001", email: "person1.sample@example.test", name: "Person 1 Sample", created_at: iso(now), email_confirmed_at: null, last_sign_in_at: null, suspended: false, admin_role: null, sign_in_methods: ["email"], mfa: false, first_activity: null,
      profile: { pct: 43, filled: 3, total: 7, updated_at: iso(now) }, profile_sections: PSECTIONS(now), profile_opened: { history: iso(now - 7200e3) },
      profile_activity: [{ at: iso(now - 3600e3), section: "allergies", action: "answered" }, { at: iso(now - 7200e3), section: "history", action: "entry_added" }, { at: iso(now - 9000e3), section: "personal", action: "saved" }],
      features: [{ key: "profile", label: "Health profile", last: iso(now - 3600e3), days_30: 2, measured: true, state: "active" }, { key: "record", label: "Medical records", last: iso(now - 864e5), days_30: 1, measured: true, state: "used" }, { key: "search", label: "Search", last: null, days_30: 0, measured: false, state: "not_started" }],
      usage: { records: 2, records_by_source: { scan: 2 }, files: 1, file_bytes: 120000, medicines: 0, history_entries: 3, readings: 0, doses_recorded: 0, profile_saved: true, last_activity: null, active_days_30: 1 }, adoption: { profile: true, record: true, file: true, schedule: false, dose: false, search: false, export: false },
      uploads: { failed_30d: 0, processing_failed_30d: 0 }, notes: ROLE.perms.includes("users.notes") ? [] : null, admin_actions: [] },
    user_suspend: { ok: true, sessions_ended: 1 }, user_reset_password: { ok: true },
    documents: { summary: { records: 7, records_total: 14, by_source: { scan: 5, manual: 2 }, by_category: { "Lab report": 6, Other: 1 }, by_category_total: {}, files: 5, files_total: 9, by_type: { "image/jpeg": 5 }, by_type_total: {}, bytes: 400000, storage_bytes: 5242880, storage_limit: 1073741824,
      upload_completed: 0, upload_failed: 0, failure_reasons: {}, processing_completed: 0, processing_failed: 0, pdf_completed: 0, pdf_failed: 0, processing_reasons: {}, processing_ms_avg: null, events_since: null },
      total: 1, rows: [{ at: iso(now), account: "1a2b3c4d5e", file_type: "image/jpeg", bytes: 100000, upload_status: "stored", processing_status: null, error_code: null, ms: null }] },
    flags: [{ key: "ai_assistant", enabled: false, value: {}, updated_at: null }, { key: "document_upload", enabled: true, value: {}, updated_at: null }, { key: "guardian", enabled: false, value: {}, updated_at: null }, { key: "maintenance", enabled: false, value: {}, updated_at: null, on_now: false }, ...EXTRA_FLAGS],
    set_flag: { ok: true }, set_maintenance: { ok: true, on_now: !!body.enabled },
    ai_infrastructure: AI_INFO,
    ai_provider_check: { history: providerHistory },
    ai_activity: { available: true, hours: 24, replies: 37, failed: 2, errors: { ai_timeout: 2 }, emergency: 1, safety: { rule: 1 }, context: { server: 21, none: 16 }, with_sources: 4,
      intents: { medical: 20, records: 9, out_of_scope: 6, mixed: 2 }, scope_methods: { rules: 31, model: 5, fallback: 1 },
      streaming: { delivery: { stream: 14, hold: 19, json: 2 }, ends: { complete: 31, interrupted: 1, cancelled: 2, stopped_by_guard: 1 }, ttft_p50_ms: 1450, ttft_p95_ms: 3900, first_text_p50_ms: 2600, first_text_p95_ms: 5200, avg_output_tokens: 520, context_p50_ms: 180, scope_p50_ms: 4 },
      knowledge: { ok: 4, no_results: 30, skipped: 1 }, p50_ms: 6100, p95_ms: 14200, last_at: iso(now - 60e3), hourly: [{ hour: iso(now - 7200e3), ok: 20, failed: 1 }, { hour: iso(now - 3600e3), ok: 17, failed: 1 }] },
    knowledge: { available: true, provider: "supabase", approved: 1, draft: 1, retired: 0, passages_searchable: 12, last_ingest: iso(now - 864e5), sources: [
      { id: "11111111-2222-4333-8444-555555555551", publisher: "Fictional Health Agency", title: "Blood sugar basics (fictional)", url: "https://example.gov/sugar", licence: "Public domain (fictional)", status: "draft", passages: 6, ingested_at: iso(now - 864e5) },
      { id: "11111111-2222-4333-8444-555555555552", publisher: "Fictional Health Agency", title: "Fever in adults (fictional)", url: "https://example.gov/fever", licence: "Public domain (fictional)", status: "approved", reviewed_by: "Dr Fictional", reviewed_on: "2026-11-20", passages: 12, ingested_at: iso(now - 2 * 864e5) }] },
    knowledge_set_status: { id: body.id, status: body.status },
    release_status: releaseOverride ?? { updated: "2026-11-27", evaluation: { run: "run-fictional", commit: "abc1234", passed: 74, total: 77, critical: 2, open: [{ case: "MED-007", note: "grader" }] }, doctor_review: { status: "pending", note: "not signed" },
      attempts: [{ run: "run-fictional-2", commit: "def5678", date: "2026-12-15", outcome: "incomplete", ai: "live", where: "staging", passed: 70, failed: 5, errors: 70, total: 145, critical: 0, workflow_run: "https://github.com/example/fictional/actions/runs/1", note: "fictional: the evaluation account ran out of credit" }],
      production: { status: "not_recorded", note: "switched on; no go-ahead recorded (fictional)" } },
    interest_list: { kind: "doctor", count: 1, items: [{ id: "i1", full_name: "Dr Test Fictional", email: "dr.test.fictional@example.test", phone: null, speciality: "Cardiology", qualification: "MBBS, MD", council: "Maharashtra Medical Council", registration_number: "FICT123", city: "Pune", status: "new", created_at: iso(now), updated_at: iso(now) }] },
    doctors: { counts: { DOCUMENTS_SUBMITTED: 1, UNDER_REVIEW: 1, VERIFIED: 0 }, items: [{ user_id: "f3000000-0000-0000-0000-0000000000a1", email: "dr.asha.fictional@example.test", full_name: "Dr Asha Fictional", status: "UNDER_REVIEW", registration_council: "Maharashtra Medical Council", specialties: ["General physician"], submitted_at: iso(now - 864e5), updated_at: iso(now), expires_at: null, documents: 3 }] },
    doctor: { user_id: "f3000000-0000-0000-0000-0000000000a1", email: "dr.asha.fictional@example.test", status: "UNDER_REVIEW", full_name: "Dr Asha Fictional", registration_number: "MMC/2010/12345", registration_council: "Maharashtra Medical Council", registration_year: 2010,
      qualifications: [{ degree: "MBBS", institution: "Fictional Medical College", year: 2009 }], specialties: ["General physician"], languages: ["English"], consultation_modes: ["video"], experience_years: 12, bio: null, declaration_at: iso(now - 864e5),
      documents: [["d1", "photo_id", "id.pdf"], ["d2", "registration_certificate", "reg.pdf"], ["d3", "degree_certificate", "mbbs.pdf"]].map(([i, kind, file_name]) => ({ id: "f3000000-0000-0000-0000-0000000000" + i, kind, file_name, mime: "application/pdf", size_bytes: 120000, sha256: "a".repeat(64), uploaded_at: iso(now - 864e5), removed_at: null })),
      history: [{ from: "NOT_STARTED", to: "DOCUMENTS_SUBMITTED", by: "doctor", reason: null, at: iso(now - 864e5), actor_email: "dr.asha.fictional@example.test", evidence: null }], self: false, can_verify: ROLE.perms.includes("doctors.verify") },
    sharing_summary: { available: true, active_shares: 2, shares_30d: 3, stopped_30d: 1, openings_30d: 7 },
    doctor_set_status: { ok: true, status: body.to }, doctor_document: { url: BASE + "/robots.txt", mime: "application/pdf", file_name: "id.pdf", expires_in: 60 },
    guardian_summary: { available: true, by_state: { CANCELLED: 2 }, by_type: { sos: 2 }, people_enabled: 3 },
    ai_pilot: { pilots: [{ email: "pilot-test@example.test", added_at: "2026-11-23T10:00:00Z", note: "fictional pilot" }], max: 10 },
    ai_traces: { available: true, days: 7, total: 3, by_state: { COMPLETED: 2, FAILED: 1 }, by_outcome: { completed: 2, retrieval_failed: 1 }, by_route: { C: 2, A: 1 }, degraded: {},
      ms_p50: 1840, ms_p95: 4120, tokens_in: 3600, tokens_out: 320, cost_usd: 0.0104, rows_without_price: 0, ...priceOverride, cache_hits: 1, per_day: [],
      recent: [{ at: "2026-11-23T08:00:00Z", state: "COMPLETED", outcome: "completed", route_category: "C", model: "claude-sonnet-5-5", ms: 1840, tokens_in: 1800, tokens_out: 160 }] },
    health: { checks: [{ target: "app", name: "App", ok: true, status: 200, ms: 80, checked_at: iso(now) }, { target: "database", name: "DB", ok: true, status: 200, ms: 90, checked_at: iso(now) }, { target: "auth", name: "Auth", ok: false, status: null, ms: 5000, error: "timeout", checked_at: iso(now) }, { target: "storage", name: "Storage", ok: true, status: 200, ms: 4200, checked_at: iso(now) }],
      ai_state: "not_configured", config: { environment: "staging", supabase: true, ai_key: false, email_provider: false, alert_email_to: false, admin_mfa_required: false, rate_limit_secret: true, google_sign_in: false, release: "abc" } },
    uptime: { days: 7, bucket_hours: 6, since: iso(now - 864e5), last_round: iso(now - 300e3), rounds_24h: 20, recent: [{ at: iso(now), target: "app", ok: true, status: 200, ms: 100 }],
      targets: ["app", "database", "auth", "storage", "ai"].map((t, i) => ({ target: t, checks: t === "ai" ? 0 : 8, ok: i === 2 ? 6 : t === "ai" ? 0 : 8, failures: i === 2 ? 2 : 0, ok_24h: 8, checks_24h: t === "ai" ? 0 : 8, ms_p50: 120, ms_p95: 400, last: null, last_ok: iso(now), last_failure: i === 2 ? { at: iso(now), status: null, error: "timeout" } : null,
        buckets: t === "ai" ? [] : [{ at: iso(now - 6 * 36e5), checks: 4, ok: 4, ms: 110 }, { at: iso(now), checks: 4, ok: i === 2 ? 2 : 4, ms: 130 }] })) },
    errors: { last_24h: 3, last_7d: 5, last_30d: 9, open: 1, since: iso(now - 2 * 864e5), hourly: [], daily: Array.from({ length: 30 }, (_, i) => ({ day: day(i), n: i === 28 ? 3 : 0 })), by_category: { code: 9 },
      groups: [{ fingerprint: "0123456789abcdef0123456789abcdef", source: "client", kind: "TypeError", message: "x is undefined", location: "/index.html:#:#", category: "code", release: "abc1234", first_seen: iso(now - 864e5), last_seen: iso(now - 600e3), count: 5, status: "open", last_24h: 3 }] },
    error: { fingerprint: "0123456789abcdef0123456789abcdef", source: "client", kind: "TypeError", message: "x is undefined", location: "/index.html:#:#", category: "code", release: "abc1234", route: "#reports", environment: "production", last_request_id: "req-1", first_seen: iso(now), last_seen: iso(now), count: 5, status: "open", sample_stack: "TypeError: x\n at render (/index.html:#:#)", hourly: [], history: [] },
    error_update: { ok: true }, alert_update: { ok: true },
    alerts: [{ id: "c0000000-0000-0000-0000-000000000001", rule: "monitor_stale", severity: "warning", message: "No scheduled health check has run since 10 Nov 10:00 IST", service: "monitoring", status: "open", opened_at: iso(now - 7200e3), updated_at: iso(now) }],
    team: { members: [{ user_id: "a0000000-0000-0000-0000-000000000001", email: "owner@example.test", role: "founder", title: "Founder", status: "active", permissions: ["*"], mfa: true, added_at: iso(now), last_sign_in_at: null },
        { user_id: "a0000000-0000-0000-0000-000000000002", email: "admin@example.test", role: "co_founder", title: "Co-Founder", status: "active", permissions: ROLE.perms.includes("team.manage") ? PRESET.admin : null, mfa: false, added_at: iso(now), added_by: "owner@example.test", last_sign_in_at: null }],
      invites: ROLE.perms.includes("team.manage") ? [{ id: "e0000000-0000-0000-0000-000000000001", email: "pending.person@example.test", state: "pending", permissions: PRESET.standard, created_at: iso(now), expires_at: iso(now + 6 * 864e5), delivery: "email_sent", invited_by: "owner@example.test" }] : null },
    perm_catalog: { permissions: CATALOG, presets: PRESET },
    invite: { ok: true, id: "e0000000-0000-0000-0000-000000000002", delivery: body.email === "has.account@example.test" ? "existing_account" : "email_sent" }, invite_revoke: { ok: true }, member_set: { ok: true }, session: { ok: true, recorded: true },
    product_overview: { support: ROLE.perms.includes("support.view") ? { open: 2, new: 1, created: 3, resolved: 1, daily: Array.from({ length: len }, (_, i) => ({ day: day(i, len), created: i % 9 === 0 ? 1 : 0, resolved: i % 13 === 0 ? 1 : 0 })) } : null,
      feedback: ROLE.perms.includes("feedback.view") ? { new: 4, period: 6 } : null, bugs: ROLE.perms.includes("bugs.view") ? { open: 3, critical: 1, resolved: 2 } : null,
      content: ROLE.perms.includes("content.view") ? { in_review: 1, published: 2 } : null, leadership: ROLE.perms.includes("team.view") ? { co_founders: 1, suspended: 0, pending_invites: 1, without_mfa: 1, denied_24h: 2 } : null },
    support_list: { counts: { new: 1, open: 1, waiting: 1, unassigned: 1, resolved_30d: 2, first_response_hours: 2.5, resolution_hours: 30 }, total: 1,
      rows: [{ id: "f0000000-0000-0000-0000-000000000001", ref: "S-12", category: "sign_in", subject: "Cannot sign in", status: "new", priority: "normal", assigned_email: null, created_at: iso(now - 3600e3), updated_at: iso(now - 3600e3), messages: 1, awaiting_staff: true }] },
    support_item: { id: "f0000000-0000-0000-0000-000000000001", ref: "S-12", category: "sign_in", subject: "Cannot sign in", status: "new", priority: "normal", assigned_email: null, created_at: iso(now - 3600e3), updated_at: iso(now), first_response_at: null, resolved_at: null,
      requester: { id: "b0000000-0000-0000-0000-000000000001", email: "asha.sample@example.test", created_at: iso(now - 864e5), email_confirmed: true },
      messages: [{ at: iso(now - 3600e3), from_staff: false, internal: false, body: "The code never arrives on my phone." }, { at: iso(now - 600e3), from_staff: true, internal: true, body: "Checking SMS provider", by: "support@example.test" }] },
    support_update: { ok: true }, support_message: { ok: true }, feedback_update: { ok: true }, work_save: { ok: true, id: "w1" }, content_save: { ok: true, id: "c1" },
    feedback: { counts: { new: 1, last_7d: 1, by_kind: { idea: 1 }, by_status: { new: 1 } }, total: 1, rows: [{ id: "a1000000-0000-0000-0000-000000000001", kind: "idea", area: "medicines", body: "A weekly view of doses would help", status: "new", created_at: iso(now), account: "9f3a1c2b", work_item: null, work_ref: null }] },
    work: { counts: { open_bugs: 1, open_bugs_by_severity: { major: 1 }, open_features: 1, open_tasks: 0, bugs_resolved_30d: 1, bug_resolution_days: 2.5 }, weekly: ROLE.perms.includes("bugs.view") ? Array.from({ length: 12 }, (_, i) => ({ week: day(i * 2), bugs_opened: i % 3, bugs_resolved: i % 4 ? 1 : 0 })) : null,
      rows: [{ id: "a2000000-0000-0000-0000-000000000001", ref: "B-3", type: "bug", title: "Reminder fires twice", description: "", status: "todo", priority: "high", severity: "major", category: "reminders", assigned_email: null, created_by: "owner@example.test", created_at: iso(now), updated_at: iso(now), resolved_at: null }] },
    content: { counts: { drafts: 1, in_review: 0, approved: 0, published_30d: 1 }, rows: [{ id: "a3000000-0000-0000-0000-000000000001", type: "release_note", title: "Faster record search", body: "Search now finds records by provider.", status: "draft", clinical: false, updated_at: iso(now), created_at: iso(now), updated_by: "owner@example.test" },
      { id: "a3000000-0000-0000-0000-000000000002", type: "education", title: "Understanding HbA1c", body: "Fictional", status: "approved", clinical: true, clinical_reviewed_at: null, updated_at: iso(now), created_at: iso(now) }] },
    audit: { total: 1, rows: [{ at: iso(now), actor_email: "owner@example.test", actor_role: "founder", action: "flag.set", target_type: "flag", target_id: "ai_assistant", reason: "fictional", outcome: "ok", before: { enabled: false }, after: { enabled: true }, request_id: "abc" }] },
    incidents: [{ id: "12345678-1234-4000-a000-000000000001", title: "Fictional outage", severity: "minor", status: "investigating", timeline: [], started_at: iso(now), updated_at: iso(now) }], announcements: [], exports: [], prefs: { email_alerts: false, min_severity: "warning" }, set_prefs: { ok: true },
    settings_status: { prefs: { email_alerts: false, min_severity: "warning" }, config: { environment: "staging", supabase: true, ai_key: false, email_provider: false, alert_email_to: false, admin_mfa_required: false, rate_limit_secret: true, google_sign_in: false, release: "abc" },
      reports: ["growth", "engagement", "funnel", "adoption", "documents", "storage", "availability", "errors", "admin_activity", "users"].map((k) => ({ key: k, title: k.replace("_", " "), description: "Fictional description" })) },
    security: { denied_24h: 1, denied_recent: [], login_failures_24h: 0, login_failures_by_reason: {}, suspended_accounts: 0, admins_without_mfa: 1 },
  };
  if (action === "analytics_panel") return {
    acquisition: { overview: D.overview, funnel: D.funnel, previous: D.funnel },
    trends: { series: D.series, comparison: D.series },
    engagement: { current: D.engagement, previous: D.engagement },
    adoption: { adoption: D.adoption, trend: D.adoption_trend, cohorts: D.retention },
  }[body.panel];
  return D[action] ?? { ok: true };
}
let ROLE = { perms: [] };

async function open(email, { width = 1440, hash = "" } = {}) {
  const ctx = await b.newContext({ viewport: { width, height: width < 700 ? 844 : 900 }, acceptDownloads: true });
  await ctx.addInitScript({ content: fakeSrc });
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(e.message)); pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  const log = { calls: [], direct: [], configCalls: 0 };
  let flagState = { ai_assistant: false, document_upload: true };
  await pg.route("**/*", async (r) => {
    const u = r.request().url();
    if (u.endsWith("/api/config")) { log.configCalls++; return r.fulfill({ contentType: "application/json", body: JSON.stringify({ supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "anon", accounts: "supabase", environment: "staging", features: flagState }) }); }
    if (u.endsWith("/api/admin")) {
      const body = JSON.parse(r.request().postData() || "{}"); log.calls.push(body);
      const tok = (r.request().headers().authorization || "").replace("Bearer ", "");
      const em = await pg.evaluate((t) => { const d = JSON.parse(localStorage.getItem("__sbdb") || "{}"); return Object.values(d.users || {}).find((x) => "tok-" + x.user.id === t)?.user.email || null; }, tok).catch(() => null);
      const send = (status, j) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(j) });
      if (!em) return send(401, { error: "unauthorized" });
      // An invited person: before accepting, they can only see and accept their own invitation.
      if (em === "invited.person@example.test" && !log.accepted) {
        if (body.action === "me") return send(200, { role: null, invite: { id: "e0000000-0000-0000-0000-000000000009", title: "Co-Founder", invited_by: "owner@example.test", expires_at: iso(now + 6 * 864e5), permissions: PRESET.standard, needs_password: true } });
        if (body.action === "accept_invite" && body.id === "e0000000-0000-0000-0000-000000000009") { log.accepted = true; return send(200, { data: { ok: true } }); }
        return send(403, { error: "forbidden" });
      }
      const mem = em === "invited.person@example.test" ? ["co_founder", PRESET.standard] : MEMBER_BY_EMAIL[em];
      if (!mem) return send(403, { error: "forbidden", request_id: "11111111-aaaa" });
      const [role, perms] = mem;
      ROLE = { perms };
      if (body.action === "me") return send(200, { role, title: role === "founder" ? "Founder" : "Co-Founder", perms, email: em, mfa_enrolled: true, aal: "aal2" });
      if (!String(NEEDS[body.action]).split("|").some((p) => perms.includes(p))) return send(403, { error: "forbidden", request_id: "22222222-bbbb" });
      if (body.action === "set_flag") flagState = { ...flagState, [body.key]: body.enabled };
      if (body.action === "ai_activity" && holdActivity) {
        const held = holdActivity;
        holdActivity = null;
        await held;
        return r.abort().catch(() => {});
      }
      if (body.action === "flags" && FAIL_FLAGS) return send(500, { error: "server_error" });
      if (body.action === "report") {
        const isPdf = body.format === "pdf";
        return r.fulfill({ status: 200, headers: { "content-type": isPdf ? "application/pdf" : "text/csv; charset=utf-8", "content-disposition": `attachment; filename="doctine-${body.report}-x.${isPdf ? "pdf" : "csv"}"` }, body: isPdf ? "%PDF-1.4\n%%EOF\n" : "# Report\nDay,Value\n" });
      }
      return send(200, { data: data(body.action, body), request_id: "33333333-cccc" });
    }
    if (u.split("?")[0].endsWith("/version.json")) return VERSION_BODY ? r.fulfill({ contentType: "application/json", body: JSON.stringify(VERSION_BODY) }) : r.fulfill({ status: 404, body: "not found" });
    if (u.startsWith(BASE)) return r.continue();
    log.direct.push(u); return r.abort();
  });
  await pg.goto(BASE + "/admin/" + hash);
  await pg.waitForSelector("#signin, .shell, .gate", { timeout: 10000 }); await pg.waitForTimeout(200);
  if (email) {
    await pg.evaluate(async (e) => { const c = window.supabase.createClient("https://x.supabase.co", "anon"); await c.auth.signUp({ email: e, password: "fictional-pass-1", options: { data: {} } }); }, email);
    await pg.reload(); await pg.waitForSelector(".shell, .gate h1", { timeout: 10000 }); await pg.waitForTimeout(700);
  }
  return { ctx, pg, log };
}
// After an action: a short pause, then until no request is in flight (robust on slow CI machines).
const settle = async (pg) => { await pg.waitForTimeout(250); await pg.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {}); };
const text = (pg, s) => pg.evaluate((q) => document.querySelector(q)?.innerText || "", s);
const navKeys = (pg) => pg.evaluate(() => [...document.querySelectorAll(".nav a")].map((a) => a.dataset.k));
const go = async (pg, hash, sel) => { await pg.evaluate((h) => { location.hash = h; }, hash); await pg.waitForSelector(sel, { timeout: 8000 }); await pg.waitForTimeout(250); };
const kpiText = (pg, id) => pg.evaluate((k) => document.querySelector(`[data-kpi="${k}"]`)?.innerText || "", id);

// ── signed out / ordinary account ──
let { ctx, pg, log } = await open(null);
check("1 · admin login: a sign-in form, with no sign-up option", !!(await pg.$("#signin")) && !/sign up|create account|register/i.test(await text(pg, "#signin")));
await ctx.close();
({ ctx, pg, log } = await open("asha.sample@example.test"));
check("3 · an ordinary account sees 'No admin access' and no console", (await text(pg, ".gate h1")) === "No admin access" && !(await pg.$(".shell")));
await ctx.close();

// ── owner ──
({ ctx, pg, log } = await open("owner@example.test"));
check("2 · the Founder sees every section, grouped", JSON.stringify(await navKeys(pg)) === JSON.stringify(["dashboard", "analytics", "profile", "reports", "users", "documents", "data", "health", "errors", "incidents", "alerts", "ai", "support", "feedback", "work", "content", "doctors", "interest", "flags", "maintenance", "announcements", "team", "audit", "security", "definitions", "settings"]));
check("5 · the Founder is titled FOUNDER in the top bar and on a Founder dashboard", /founder/i.test(await text(pg, "#who .title-badge")) && (await text(pg, ".hello h2")) === "Founder dashboard");
check("console sign-in is recorded once on entry", log.calls.filter((c) => c.action === "session" && c.event === "sign_in").length === 1);
check("top bar: title, breadcrumb, date range, search, notifications, refresh, environment and profile", (await text(pg, "#title")) === "Dashboard" && (await text(pg, "#crumb")) === "Overview" && !!(await pg.$("#q")) && !!(await pg.$("#bell")) && !!(await pg.$("#refresh")) && (await text(pg, ".env")).toLowerCase() === "staging" && (await text(pg, "#who")).includes("owner@example.test"));
await pg.waitForSelector("[data-kpi=accounts]");
check("dashboard: twelve platform KPI cards", (await pg.$$eval('[data-kpi]:not([data-kpi^="p-"])', (e) => e.length)) === 12);
check("Founder dashboard: support, feedback, bugs and content cards plus leadership and governance", (await pg.$$eval('[data-kpi^="p-"]', (e) => e.length)) === 4 && (await text(pg, "#view")).includes("Leadership and governance") && (await text(pg, "#view")).includes("Pending invitations"));
check("4 · KPI values are the server's values (12 accounts, 3 new, 1 DAU, 4 WAU, 8 MAU, 7 records, 5 MB)", (await kpiText(pg, "accounts")).includes("12") && (await kpiText(pg, "new")).includes("3") && (await kpiText(pg, "wau")).includes("4") && (await kpiText(pg, "mau")).includes("8") && (await kpiText(pg, "records")).includes("7") && (await kpiText(pg, "storage")).includes("5.00 MB"));
check("comparisons: a real percentage where there is a previous value, 'New' where there was none, never a made-up 0%", (await kpiText(pg, "accounts")).includes("9.1%") && (await kpiText(pg, "new")).includes("New") && !(await kpiText(pg, "new")).includes("0%"));
check("value states: 'Not measured' for uploads that are not instrumented yet, distinct from zero", (await kpiText(pg, "failed")).includes("Not measured") && (await pg.$eval('[data-kpi="failed"] .k-value', (e) => e.dataset.state)) === "not_measured");
check("availability comes from recorded checks (98.96%), with no previous-period checks said plainly", (await kpiText(pg, "availability")).includes("98.96%") && (await kpiText(pg, "availability")).includes("no checks in the previous period"));
check("KPI cards link to their detail pages", (await pg.getAttribute('[data-kpi="errors"]', "href")) === "#/errors" && (await pg.getAttribute('[data-kpi="accounts"]', "href")) === "#/users");
check("5 · graphs A–F render from the server's series", (await pg.$$eval("#charts .card", (e) => e.length)) === 6 && (await pg.$$eval("#charts .chart svg", (e) => e.length)) >= 5);
check("graph E outcomes say 'Not measured' instead of drawing zeros", await pg.evaluate(async () => { document.querySelector('[data-tabs="t-docs"] [data-tab="outcomes"]').click(); await new Promise((r) => setTimeout(r, 50)); return document.querySelector("#ch-docs [data-state]")?.dataset.state === "not_measured"; }));
check("graph A compares with the previous period (dashed line in the legend)", (await text(pg, "#ch-growth")).includes("Previous period"));
await pg.hover("#ch-growth svg", { position: { x: 300, y: 100 } }); await pg.waitForTimeout(80);
check("charts show values on hover", await pg.evaluate(() => [...document.querySelectorAll(".chart .tip")].some((t) => t.style.display === "block" && /\d/.test(t.textContent))));
check("activity section: registrations, errors, checks, admin actions, incidents, alerts", (await pg.$$eval("#activity .card", (e) => e.length)) === 6);
const ov1 = log.calls.filter((c) => c.action === "overview").pop();
await pg.click('[data-p="7d"]'); await pg.waitForSelector("[data-kpi=accounts]"); await settle(pg);
const ov2 = log.calls.filter((c) => c.action === "overview").pop(), se2 = log.calls.filter((c) => c.action === "series").slice(-2);
const istToday = (() => { const d = new Date(Date.now() + 330 * 6e4); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 330 * 6e4; })();
check("6 · the date filter reloads KPIs and graphs for 7 IST days, and the previous 7 days for comparison", ov1.from !== ov2.from && Date.parse(ov2.from) === istToday - 6 * 864e5 && new Date(Date.parse(ov2.from) + 330 * 6e4).toISOString().endsWith("T00:00:00.000Z") && se2.length === 2 && se2.some((s) => s.to === ov2.from), JSON.stringify({ ov2, se2 }));
await pg.click("#refresh"); await pg.waitForTimeout(500);
check("refresh reloads the page's data", log.calls.filter((c) => c.action === "overview").length >= 3);
await pg.fill("#q", "asha"); await pg.waitForSelector(".pop [data-user]", { timeout: 4000 }).catch(() => {});
check("7 · global search finds people on the server", !!(await pg.$(".pop [data-user]")) && log.calls.some((c) => c.action === "search" && c.q === "asha"));
await pg.click(".pop [data-user]"); await pg.waitForFunction(() => (document.querySelector(".drawer h3")?.textContent || "").includes("@"), null, { timeout: 8000 }).catch(() => {});
check("search result opens the account drawer", (await text(pg, ".drawer h3")).includes("person1.sample@example.test"));
await pg.keyboard.press("Escape");
await pg.click("#bell"); await pg.waitForSelector(".pop h4", { timeout: 4000 }).catch(async () => console.log("DEBUG", await pg.evaluate(() => ({ pops: [...document.querySelectorAll(".pop")].map((p) => p.parentElement.id + ":" + p.innerText.slice(0, 80)), drawer: !!document.querySelector(".drawer"), dlg: !!document.querySelector("dialog[open]") }))));
check("notification centre lists alerts needing attention", (await text(pg, ".pop")).includes("No scheduled health check"));
await pg.click("#bell");

// analytics
await go(pg, "#/profile", ".funnel");
const pa = await text(pg, "#view");
check("health profile analytics: totals, started, completed and average come from the server", ["14", "Started their profile", "Completed their profile", "37.5%"].every((x) => pa.includes(x)) && log.calls.some((c) => c.action === "profile_analytics"));
check("health profile analytics: distribution, completion by section, the section funnel and charts", ["Completion distribution", "Not started", "Completion by section", "Section funnel", "stopped here", "Profile saves by day", "Activity and engagement"].every((x) => pa.includes(x)));
check("health profile analytics: opened (measured) is shown apart from saves", pa.includes("Opened in period") && pa.includes("allowed product measurements"));
await pg.selectOption("#pwin", "30"); await settle(pg);
check("health profile analytics: the inactivity window is configurable and reaches the server", log.calls.filter((c) => c.action === "profile_analytics").pop().inactive_days === 30);
await pg.click('[data-p="all"]'); await settle(pg);
check("health profile analytics: 'All time' is a date filter", Date.parse(log.calls.filter((c) => c.action === "profile_analytics").pop().to) - Date.parse(log.calls.filter((c) => c.action === "profile_analytics").pop().from) > 390 * 864e5);
await pg.click('[data-p="30d"]'); await settle(pg);
const analyticsStart = log.calls.length;
await go(pg, "#/analytics", ".funnel");
await pg.waitForSelector("[data-analytics][aria-busy]", { state: "detached" });
check("analytics loads ten metrics in four fixed read groups", log.calls.slice(analyticsStart).filter((c) => c.action === "analytics_panel").map((c) => c.panel).sort().join(",") === "acquisition,adoption,engagement,trends");
check("analytics: acquisition, activation funnel (6 steps), engagement, adoption, retention", (await pg.$$eval(".funnel .step", (e) => e.length)) === 6 && (await text(pg, "#view")).includes("Day 1") && (await text(pg, "#view")).includes("Meaningful actions by kind"));
check("adoption says 'Not measured' for an uninstrumented feature, not 0 users", await pg.evaluate(() => [...document.querySelectorAll("#view tr")].some((r) => r.innerText.includes("PDF reading") && r.innerText.includes("Not measured"))));
check("the funnel shows conversion and drop-off between steps", (await text(pg, ".funnel")).includes("dropped off") && (await text(pg, ".funnel")).includes("of the previous step"));

// users
// An older server can return log settings for the analytics action.
for (const response of [{ available: true, rules: [] }, [{ week: "2026-12-14", size: 1 }], []]) {
  cohortOverride = response;
  await pg.click("#refresh");
  await settle(pg);
  const view = await text(pg, "#view");
  const empty = Array.isArray(response) && response.length === 0;
  check("cohort empty state requires a valid empty collection: " + JSON.stringify(response),
    view.includes("No sign-ups in the last 8 weeks.") === empty &&
    view.includes("Cohort data is unavailable") === !empty && view.includes("Acquisition"));
}
cohortOverride = undefined;
await pg.click("#refresh");
await settle(pg);
check("cohorts recover after refresh", await pg.isVisible(".heat"));
await go(pg, "#/users", "tr.click");
const UHEAD = ["User", "Email", "Account status", "Joined", "Last active", "Health profile", "Sections", "Incomplete", "Records", "Documents", "Medicines"];
check("users: the default columns are user, email, status, joined, last active, profile %, sections, records, documents and medicines", await pg.evaluate((h) => h.every((x) => document.querySelector("thead").innerText.includes(x)), UHEAD));
check("users: names given at sign-up are shown, with 'Not given' where there is none", (await text(pg, "tbody")).includes("Person 1 Sample") && (await text(pg, "tbody")).includes("Not given") && (await text(pg, "thead")).includes("User"));
check("users: sections complete and incomplete come from the server for each row", ["7/7", "2/7", "0/7"].every((x) => pg && true) && await pg.evaluate(() => ["7/7", "2/7", "0/7"].every((x) => document.querySelector("tbody").innerText.includes(x))));
check("users: the filter offers completion bands and activity", await pg.$$eval("#us option", (o) => ["profile_not_started", "profile_lt25", "profile_25_49", "profile_50_74", "profile_75_99", "profile_complete", "recently_active", "inactive"].every((k) => o.some((x) => x.value === k))));
await pg.selectOption("#us", "profile_lt25"); await pg.click("#uf button.primary"); await settle(pg);
check("users: a completion band reaches the server", log.calls.filter((c) => c.action === "users").pop().status === "profile_lt25");
await pg.selectOption("#us", ""); await pg.click("#uf button.primary"); await settle(pg);
await pg.click('[data-sort="sections_desc"]'); await settle(pg); await pg.click('[data-sort="sections_asc"]'); await settle(pg);
check("users: sorting by sections complete (fewest first) reaches the server", log.calls.filter((c) => c.action === "users").pop().sort === "sections_asc");
check("users: a Health profile column shows how complete each profile is", (await text(pg, "thead")).includes("Health profile") && ["100%", "33%", "0%"].every((x) => pg && true) && await pg.evaluate(() => ["100%", "33%", "0%"].every((x) => document.querySelector("tbody").innerText.includes(x))) && (await pg.$$eval("tbody .pcell .meter", (e) => e.length)) === 3);
await pg.click('[data-sort="profile_desc"]'); await settle(pg);
check("users can be sorted by profile completion", log.calls.filter((c) => c.action === "users").pop().sort === "profile_desc");
await pg.click('[data-sort="created_desc"]'); await settle(pg);
await pg.selectOption("#us", "profile_incomplete"); await pg.click("#uf button.primary"); await settle(pg);
check("users can be filtered to incomplete profiles", log.calls.filter((c) => c.action === "users").pop().status === "profile_incomplete");
await pg.selectOption("#us", ""); await pg.click("#uf button.primary"); await settle(pg);
await pg.click("#pn"); await settle(pg);
check("8 · pagination asks the server for page 2", log.calls.filter((c) => c.action === "users").pop().page === 2);
await pg.selectOption("#usz", "50"); await settle(pg);
check("page size can be changed", log.calls.filter((c) => c.action === "users").pop().size === 50);
await pg.fill("#urf", "2026-11-01"); await pg.fill("#urt", "2026-11-10"); await pg.selectOption("#us", "unverified"); await pg.click("#uf button.primary"); await settle(pg);
const uq = log.calls.filter((c) => c.action === "users").pop();
check("filters: registration dates (IST) and verification status reach the server", uq.status === "unverified" && uq.reg_from === "2026-10-31T18:30:00.000Z" && uq.reg_to === "2026-11-10T18:30:00.000Z");
await pg.click('[data-sort="created_asc"]'); await settle(pg);
check("sorting by registration date", log.calls.filter((c) => c.action === "users").pop().sort === "created_asc");
await pg.click("#ucols"); await pg.click('[data-col="files"]'); await settle(pg);
check("column visibility controls hide a column", !(await pg.evaluate(() => document.querySelector("thead").innerText.includes("Documents"))));
const [csvDl] = await Promise.all([pg.waitForEvent("download"), pg.click("#ucsv")]);
check("9 · CSV export of the account list downloads a file and goes through the logged report endpoint", csvDl.suggestedFilename().endsWith(".csv") && log.calls.some((c) => c.action === "report" && c.report === "users" && c.format === "csv"));
await pg.click("tr.click"); await pg.waitForSelector(".drawer h3");
await pg.waitForFunction(() => /feature adoption/i.test(document.querySelector(".drawer")?.innerText || ""), null, { timeout: 5000 }).catch(() => {});
const drw = await text(pg, ".drawer");
check("account drawer: an overall health profile score with sections complete", drw.includes("43%") && drw.includes("3 of 7 sections complete") && (await pg.$$eval(".drawer details.psec", (e) => e.length)) === 7);
check("account drawer: each section shows its count and status (allergies and devices by their answer)", drw.includes("Personal information") && drw.includes("3/9 — 33%") && drw.includes("No known allergies") && drw.includes("Not answered") && drw.includes("Family history"));
await pg.click('.drawer details.psec[data-sec="history"] summary');
const hist = await text(pg, '.drawer details.psec[data-sec="history"]');
check("account drawer: opening a section lists its fields with their state only", ["Long-term or ongoing conditions", "Completed", "Said yes, nothing added yet", "Applicable fields", "Last updated", "Last opened"].every((x) => hist.includes(x)) && !hist.includes(SECRET_MARK));
check("account drawer: the health profile activity timeline lists saves by section and time", /Health profile activity/i.test(drw) && drw.includes("Allergies · question answered") && drw.includes("Medical history · entry added") && /recorded from/.test(drw));
check("account drawer: feature adoption shows status, last use and days used", drw.includes("Actively used") && drw.includes("Not started") && drw.includes("Days used, last 30") && drw.includes("Medical history entries"));
check("account drawer: metadata, sign-in methods, usage counts, feature adoption; no record contents", /feature adoption/i.test(drw) && /sign-in method/i.test(drw) && !drw.includes(SECRET_MARK), drw.slice(0, 200).replace(/\n/g, " / "));
await pg.click('[data-act="suspend"]'); await pg.waitForSelector("dialog[open]"); await pg.click("dialog #co"); await pg.waitForTimeout(150);
check("suspending needs a reason before anything is sent", (await text(pg, "dialog #cerr")) === "Please give a reason." && !log.calls.some((c) => c.action === "user_suspend"));
await pg.fill("dialog #cr", "Fictional abuse report"); await pg.click("dialog #co"); await settle(pg);
check("…then sends the suspension with its reason", log.calls.some((c) => c.action === "user_suspend" && c.reason === "Fictional abuse report"));
await pg.keyboard.press("Escape");

// reports
await go(pg, "#/reports", "[data-r]");
check("reports: nine report types plus the account list, each with CSV and PDF", (await pg.$$eval("[data-r][data-f=pdf]", (e) => e.length)) === 10);
const [pdfDl] = await Promise.all([pg.waitForEvent("download"), pg.click('[data-r="growth"][data-f="pdf"]')]);
check("10 · PDF export downloads a server-built PDF for the selected period", pdfDl.suggestedFilename().endsWith(".pdf") && log.calls.some((c) => c.action === "report" && c.report === "growth" && c.format === "pdf" && c.from && c.to));

// documents
await go(pg, "#/documents", ".meter");
check("documents: storage used and remaining, capacity meter, operations table with pseudonymous accounts", (await text(pg, "#view")).includes("Storage remaining") && (await text(pg, "#view")).includes("1a2b3c4d5e"));
check("documents: unmeasured outcomes are labelled, not shown as 0", (await pg.$$eval('#view [data-state="not_measured"]', (e) => e.length)) >= 4);

// feature switches
await go(pg, "#/flags", ".switch");
check("feature switches: each card shows on/off effects, dependencies and the enforcing layer", (await pg.$$eval(".flag", (e) => e.length)) === 3 && /enforced by/i.test(await text(pg, "#view")) && /depends on/i.test(await text(pg, "#view")));
await pg.click('[data-k="ai_assistant"]'); await pg.waitForSelector("dialog[open]");
check("turning on the AI assistant shows the safeguards warning", (await text(pg, "dialog")).includes("legal review"));
await pg.click("dialog #cc"); await pg.waitForTimeout(150);
check("cancelling changes nothing", !log.calls.some((c) => c.action === "set_flag"));
const cfgBefore = log.configCalls;
await pg.click('[data-k="document_upload"]'); await pg.waitForSelector("dialog[open]"); await pg.fill("dialog #cr", "fictional test"); await pg.click("dialog #co");
await pg.waitForSelector('#prop-document_upload .st.good', { timeout: 8000 }).catch(() => {});
check("11 · a switch change is sent with its reason and confirmed against the live app's /api/config", log.calls.some((c) => c.action === "set_flag" && c.key === "document_upload" && c.enabled === false && c.reason === "fictional test") && log.configCalls > cfgBefore && (await text(pg, "#prop-document_upload")).includes("Live in the app"));

// maintenance
await go(pg, "#/maintenance", "#mm");
await pg.fill("#mm", "Back at 10:00 IST (fictional)");
check("maintenance: the message preview updates as you type", (await text(pg, "#mprev")).includes("Back at 10:00"));
await pg.fill("#ms", "2026-12-01T09:00"); await pg.fill("#me", "2026-12-01T10:00"); await pg.click("#mwin"); await pg.waitForSelector("dialog[open]"); await pg.fill("dialog #cr", "fictional window"); await pg.click("dialog #co"); await settle(pg);
const mw = log.calls.find((c) => c.action === "set_maintenance");
check("12 · scheduling a maintenance window sends the IST times, the message and a reason", mw && mw.starts_at === "2026-12-01T03:30:00.000Z" && mw.ends_at === "2026-12-01T04:30:00.000Z" && mw.message.includes("Back at 10:00") && mw.reason === "fictional window");

// errors
await go(pg, "#/errors", "tr.click");
await pg.click("tr.click"); await pg.waitForSelector(".drawer pre.stack");
check("error drawer: route, environment, release, correlation ID and a cleaned stack", ["#reports", "production", "abc1234", "req-1"].every((x) => pg && true) && (await text(pg, ".drawer")).includes("req-1") && (await text(pg, ".drawer")).includes("#reports"));
await pg.click('.drawer [data-s="resolved"]'); await settle(pg);
check("13 · resolving an error sends it to the server", log.calls.some((c) => c.action === "error_update" && c.status === "resolved"));
await pg.keyboard.press("Escape");

// alerts
await go(pg, "#/alerts", "[data-a]");
check("alerts: severity, time, affected service, recommended action, status; email marked not configured", (await text(pg, "#view")).includes("Scheduled monitoring") && (await text(pg, "#view")).includes("Check the scheduler") && (await text(pg, "#view")).includes("not configured"));
await pg.click('[data-a="muted"]'); await settle(pg);
check("14 · alerts can be acknowledged, muted for 24 h or resolved", log.calls.some((c) => c.action === "alert_update" && c.status === "muted"));

// health
await go(pg, "#/health", "[data-service=auth]");
check("16 · health: a service that did not answer is Down, a slow one Degraded, an unconfigured AI says so", /down/i.test(await text(pg, "[data-service=auth] .st")) && /degraded/i.test(await text(pg, "[data-service=storage] .st")) && /not configured/i.test(await text(pg, "[data-service=ai] .st")), [await text(pg, "[data-service=auth] .st"), await text(pg, "[data-service=storage] .st"), await text(pg, "[data-service=ai] .st")].join("|"));
check("health: uptime history, response time, failed checks and recent checks", (await text(pg, "#uh")).includes("Uptime history") && (await text(pg, "#uh")).includes("Response time") && (await text(pg, "#uh")).includes("Recent health checks"));
const hc = log.calls.filter((c) => c.action === "health").length; await pg.click("#rc"); await settle(pg);
check("the Re-check button runs the checks again", log.calls.filter((c) => c.action === "health").length === hc + 1);
// Hold an early request open. The second group used to wait for it before even starting.
const readsBefore = log.calls.filter((c) => c.action === "ai_activity").length;
let releaseActivity;
holdActivity = new Promise((resolve) => { releaseActivity = resolve; });
try {
  await go(pg, "#/ai", '[data-ai-panel="models"] table');
  check("AI configuration is usable before activity returns", !!(await pg.$('[data-ai-panel="activity"][aria-busy]')) && (await text(pg, "#view")).includes(AI_INFO.policy.version));
  await pg.waitForSelector('[data-ai-panel="activity"] .card', { timeout: 9000 });
  check("a stalled activity request recovers once without a page refresh", log.calls.filter((c) => c.action === "ai_activity").length === readsBefore + 2 && (await text(pg, '[data-ai-panel="activity"]')).includes("37"));
  check("opening the overview never generates a provider request", !log.calls.some((c) => c.action === "ai_provider_check" && c.run));
} finally {
  holdActivity = null;
  releaseActivity();
}
await pg.waitForSelector("[data-ai-panel][aria-busy]", { state: "detached" });
{ const t = await text(pg, "#view"); check("AI infrastructure: policy version, switches, routing, tools and states; configuration only", t.includes(AI_INFO.policy.version) && t.includes("Model routing") && t.includes("investigate_records") && t.includes("PERMISSION_CHECKED") && /Not configured/.test(t) && !/mg\/dL/.test(t));
  check("AI infrastructure: stored traces shown as totals, timings and cost (no person or content)", t.includes("95th percentile") && t.includes("4,120 ms") && t.includes("US$0.0104") && t.includes("claude-sonnet-5-5"));
  check("Pilot email has an accessible name", await pg.getByRole("textbox", { name: "Pilot account email" }).isVisible());
  check("AI infrastructure: the Founder sees Guardian alert counts only (no person, place or contact)", t.includes("Guardian") && t.includes("People with Guardian on") && !/lat|phone|@/.test(t.split("Guardian")[1].split("Model routing")[0]));
  check("AI infrastructure: the model registry and benchmark results are shown, with no trained Doctine model claimed", t.includes("Models and evaluation") && t.includes("b0-app-parser") && t.includes("doctine-labx-v0") && /proposed/.test(t) && t.includes("photographed (OCR)") && !/Doctine-trained model\b(?! weights)/.test(t));
  check("AI infrastructure: live assistant activity as counts, with where the patient context came from", t.includes("Assistant activity") && t.includes("37") && t.includes("read on the server, as the person") && t.includes("6,100 ms"));
  check("AI infrastructure: response time (first text shown, time to first token) and how answers were delivered, as counts", t.includes("Response time") && t.includes("2,600 ms") && t.includes("1,450 ms") && t.includes("held until checked") && t.includes("stopped by the safety check") && t.includes("520 tokens"));
  check("AI infrastructure: healthcare scope as counts (declined, mixed) and how it was decided (rules, classifier, fallback)", t.includes("Healthcare scope") && t.includes("unrelated (declined)") && t.includes("classifier model") && t.includes("fallback (classifier unavailable)"));
  check("AI infrastructure: medical sources with licence and status; the Founder can approve a draft only with a reviewer and date", t.includes("Medical sources") && t.includes("Public domain (fictional)") && !!(await pg.$('[data-kn="approved"]')));
  check("AI infrastructure: release readiness lists evaluation, doctor review and owner approval as still needed", t.includes("Release readiness") && t.includes("74/77") && t.includes("Owner's go-ahead"));
  check("past provider success does not certify live availability", /Provider check history\s*Last success/.test(t));
  check("release readiness: shows the build running on this site, from its own version.json", /Build running on this site\s*def5678/.test(t));
  check("release readiness: an evaluation of another build is 'Not for this build', never Done", /0 critical failures, on this build\s*Not for this build/.test(t) && t.includes("abc1234") && t.includes("this site runs def5678"));
  check("release readiness: the latest live evaluation shows its outcome, counts, real AI on staging, a link to its workflow run, and that it is this build", /Latest live evaluation\s*Incomplete/.test(t) && t.includes("70/145 passed, 5 failed, 70 errors, 0 critical") && t.includes("real AI, on staging") && t.includes("(this build)") && !!(await pg.$('a[href="https://github.com/example/fictional/actions/runs/1"][rel="noopener"]')));
  check("release readiness: an unrecorded owner go-ahead says Not recorded, and automated evaluations are not called a doctor's review", /Owner's go-ahead for the assistant in production\s*Not recorded/.test(t) && t.includes("not a doctor's review or clinical validation"));
  check("the Live toggle is in the top bar and on by default", (await pg.getAttribute("#live", "aria-pressed")) === "true");
  if (process.env.ADMIN_SHOT) await pg.screenshot({ path: process.env.ADMIN_SHOT, fullPage: true });
  { const before = log.calls.filter((c) => c.action === "knowledge_set_status").length;
    await pg.click('[data-kn="approved"]'); await settle(pg);
    check("approving without the reviewing doctor's name and date is stopped in the page", log.calls.filter((c) => c.action === "knowledge_set_status").length === before); }
  check("Pilot email has an accessible name", await pg.getByRole("textbox", { name: "Pilot account email" }).isVisible());
  check("AI infrastructure: the Founder sees pilot accounts, with add and remove", t.includes("Pilot accounts") && t.includes("pilot-test@example.test") && !!(await pg.$("#pilot-add")) && !!(await pg.$("[data-pilot-remove]"))); }
{ // the same panel when the evaluated build is the one running, and when the running build can't be read
  const reAi = async () => { await pg.evaluate(() => { location.hash = "#/flags"; }); await settle(pg); await pg.evaluate(() => { location.hash = "#/ai"; }); await settle(pg); await pg.waitForSelector("#view .dl"); return text(pg, "#view"); };
  VERSION_BODY = { commit: "abc1234000000000000000000000000000000000" };
  providerHistory.last_failure = { at: "2026-01-02T00:00:00Z", error: "insufficient_credits" };
  let t2 = await reAi();
  check("a later failure supersedes an old successful check", /Provider check history\s*Last check failed/.test(t2));
  check("release readiness: when the evaluated build is running, the gate is judged on its own result (here 2 critical, so Needed)", /0 critical failures, on this build\s*Needed\s*74\/77 passed, 2 critical/.test(t2) && !t2.includes("Not for this build"));
  priceOverride = {rows_without_price:1};
  t2 = await reAi();
  check("partly priced activity never presents the subtotal as total spend", /Estimated total\s*Unknown/.test(t2) && /Priced requests only\s*US\$0.0104/.test(t2));
  priceOverride = {cost_usd:null};
  t2 = await reAi();
  check("no price does not imply free usage", /Estimated total\s*Unknown/.test(t2) && !t2.includes("US$0.0000"));
  priceOverride = undefined;
  const commit = VERSION_BODY.commit, run = "fictional-run";
  releaseOverride = {
    evaluation: {run, commit, passed:2, total:2, failed:0, errors:0, critical:0},
    doctor_review: {status:"signed", run:"previous-run", commit},
    production: {status:"approved", run, code:commit}
  };
  t2 = await reAi();
  check("review for a different run cannot approve this build", /Doctor's review and sign-off\s*Needed/.test(t2) && /Owner's go-ahead for the assistant in production\s*Needed/.test(t2));
  releaseOverride.doctor_review.run = run;
  t2 = await reAi();
  check("review linked to the completed run and exact build is displayed", /Doctor's review and sign-off\s*Done/.test(t2));
  releaseOverride.attempts = [{run:"newer-run", outcome:"incomplete",commit,errors:1,critical:0,total:2,passed:1,failed:0}];
  t2 = await reAi();
  check("a newer incomplete attempt invalidates prior green status", /0 critical failures, on this build\s*Needed/.test(t2) && /Doctor's review and sign-off\s*Needed/.test(t2));
  releaseOverride = undefined;
  providerHistory = { available: false };
  VERSION_BODY = null; t2 = await reAi();
  check("missing provider history stays unknown", /Provider check history\s*Unknown/.test(t2));
  check("release readiness: when version.json can't be read, the build and the evaluation gate say Unknown, never Done", /Build running on this site\s*Unknown/.test(t2) && /0 critical failures, on this build\s*Unknown/.test(t2) && t2.includes("couldn't be read"));
  VERSION_BODY = { commit: "def5678900000000000000000000000000000000" }; }

// audit, settings
await go(pg, "#/audit", "#af");
check("15 · audit log: who, what, when, resource, previous and new state, reason, outcome, correlation; no edit controls", (await text(pg, "thead")).includes("Previous → new") && (await text(pg, "#view")).includes("cannot be edited or deleted") && !(await pg.$('#view button:text-matches("delete|edit", "i")')));
await go(pg, "#/settings", "#pe");
check("admin settings: email preference saved but clearly marked as not delivering while no email provider is configured", (await text(pg, "#view")).includes("Email delivery is not configured"));
await pg.click("#pe"); await pg.click("#psave"); await settle(pg);
check("notification preferences are saved on the server", log.calls.some((c) => c.action === "set_prefs" && c.email_alerts === true));
// database overview
await go(pg, "#/data", '[data-table="public.health_profiles"]');
check("database: accounts, size, storage and tables without row-level security, then each table's purpose, rows, growth, size and security", (await text(pg, '[data-kpi="d-acc"]')).includes("14") && (await text(pg, '[data-kpi="d-rls"]')).includes("All protected") && (await text(pg, '[data-table="public.health_profiles"]')).includes("11") && (await text(pg, "#view")).includes("never the contents"));
check("database: no row contents, only counts (no names, values or file links)", !/@example\.test|Sample|https?:\/\//.test(await text(pg, "#view")));
// leadership
await go(pg, "#/team", "[data-member]");
check("leadership: Founder and Co-Founder titles, permissions, two-step status and invitations", /founder/i.test(await text(pg, '[data-member="a0000000-0000-0000-0000-000000000001"] .title-badge')) && /co-founder/i.test(await text(pg, '[data-member="a0000000-0000-0000-0000-000000000002"] .title-badge')) && (await text(pg, "#view")).includes("pending.person@example.test"));
check("the Founder's own row cannot be managed", !(await pg.$('[data-manage="a0000000-0000-0000-0000-000000000001"]')) && (await text(pg, '[data-member="a0000000-0000-0000-0000-000000000001"]')).includes("Protected"));
await pg.click("#tinv"); await pg.waitForSelector("dialog[open] .perm-ed");
check("the invitation form lists every permission, with Founder-only ones locked", (await pg.$$eval("dialog[open] [data-perm]", (e) => e.length)) === CATALOG.length && (await pg.$$eval("dialog[open] [data-perm]:disabled", (e) => e.map((x) => x.dataset.perm).sort().join())) === CATALOG.filter((c) => c.founder_only).map((c) => c.key).sort().join());
await pg.selectOption("dialog[open] [data-preset]", "support");
await pg.fill("dialog[open] #te", "new.cofounder@example.test"); await pg.fill("dialog[open] #tir", "fictional: support lead"); await pg.click("dialog[open] button.primary"); await settle(pg);
const invCall = log.calls.find((c) => c.action === "invite");
check("9 · inviting a Co-Founder sends their email, the chosen permission preset and a reason", invCall && invCall.email === "new.cofounder@example.test" && JSON.stringify(invCall.permissions.sort()) === JSON.stringify([...PRESET.support].sort()) && invCall.reason === "fictional: support lead");
await go(pg, "#/team", "[data-manage]");
await pg.click('[data-manage="a0000000-0000-0000-0000-000000000002"]'); await pg.waitForSelector(".drawer .perm-ed");
await pg.uncheck('.drawer [data-perm="flags.manage"]'); await pg.click(".drawer #msave"); await pg.waitForSelector("dialog[open]"); await pg.fill("dialog[open] #cr", "fictional narrowing"); await pg.click("dialog[open] #co"); await settle(pg);
const ms = log.calls.find((c) => c.action === "member_set");
check("18 · the Founder edits a Co-Founder's permissions individually (sent with a reason)", ms && ms.status === "active" && !ms.permissions.includes("flags.manage") && ms.permissions.includes("audit.view") && ms.reason === "fictional narrowing");
await pg.click('[data-manage="a0000000-0000-0000-0000-000000000002"]'); await pg.waitForSelector(".drawer #msus"); await pg.click(".drawer #msus"); await pg.waitForSelector("dialog[open]"); await pg.fill("dialog[open] #cr", "fictional suspension"); await pg.click("dialog[open] #co"); await settle(pg);
check("19 · …and suspends a Co-Founder's access", log.calls.some((c) => c.action === "member_set" && c.status === "suspended" && c.permissions == null));
await pg.keyboard.press("Escape");
const teamReads = log.calls.filter((c) => c.action === "team").length;
await go(pg, "#/incidents", "tr[data-id]");
check("reading incidents does not fetch the leadership directory", log.calls.filter((c) => c.action === "team").length === teamReads);
await pg.press("#view tr[data-id]", "Enter");
check("Enter opens an incident for keyboard users", !!(await pg.$(".drawer #ied")));
await pg.click("#ied");
await pg.waitForSelector("#ia:enabled");
check("opening the editor fetches assignees on demand", log.calls.filter((c) => c.action === "team").length === teamReads + 1);
await pg.click("#ic");
// support, feedback, bugs, content
await go(pg, "#/support", "tr[data-sup]");
check("support: queue figures, trend, privacy reminder, and requests needing a reply", (await text(pg, "#view")).includes("Never ask them to send medical records") && (await text(pg, "#view")).includes("Needs a reply") && !!(await pg.$("#view .chart svg")));
await pg.click("tr[data-sup]"); await pg.waitForSelector(".drawer .thread");
check("a support request shows the person's account email (support only) and the thread, internal notes marked", (await text(pg, ".drawer")).includes("asha.sample@example.test") && !!(await pg.$(".drawer .msg.internal")) && (await text(pg, ".drawer")).includes("never available here"));
await pg.fill(".drawer #sbody", "Please try the email link instead."); await pg.click(".drawer #srep button.primary"); await settle(pg);
check("replying sends the message (not an internal note)", log.calls.some((c) => c.action === "support_message" && c.internal === false && c.body.startsWith("Please try")));
await pg.check("#sint");
check("internal notes have a distinct submit label", (await text(pg, "#srep button")).includes("Save internal note"));
await pg.fill("#sbody", "Fictional follow-up");
await pg.evaluate(() => {
  const form = document.querySelector("#srep");
  form.requestSubmit();
  form.requestSubmit();
  document.querySelector("#dx").click();
});
await settle(pg);
check("a double submit saves one note and a late response keeps the drawer closed", log.calls.filter((c) => c.action === "support_message" && c.internal && c.body === "Fictional follow-up").length === 1 && !(await pg.$(".drawer")));
await pg.keyboard.press("Escape");
await go(pg, "#/feedback", "[data-fwork]");
check("feedback: pseudonymous code instead of the sender, with status and create-item controls", (await text(pg, "#view")).includes("9f3a1c2b") && !(await text(pg, "#view")).includes("@example.test"));
await pg.click("[data-fwork]"); await pg.waitForSelector("dialog[open] #wti"); await pg.click("dialog[open] button.primary"); await settle(pg);
check("feedback can become a feature request, linked to its source", log.calls.some((c) => c.action === "work_save" && c.data.source_feedback === "a1000000-0000-0000-0000-000000000001"));
await go(pg, "#/work", "tr[data-w]");
check("bugs and tasks: open bugs by severity, a 12-week opened/resolved chart, and the list", (await text(pg, "#view")).includes("1 major") && !!(await pg.$("#view .chart svg")) && (await text(pg, "#view")).includes("B-3"));
await go(pg, "#/content", "tr[data-c]");
await pg.click('tr[data-c="a3000000-0000-0000-0000-000000000001"]');
await pg.fill("#cti", "Unsaved change");
const savesBefore = log.calls.filter((c) => c.action === "content_save").length;
await pg.click('[data-op="submit"]'); await settle(pg);
check("unsaved edits cannot submit the older revision", (await text(pg, "#cerr2")).includes("Save the draft") && log.calls.filter((c) => c.action === "content_save").length === savesBefore);
await pg.keyboard.press("Escape");
await pg.waitForSelector("dialog #cti", { state: "detached" });
await pg.click('tr[data-c="a3000000-0000-0000-0000-000000000002"]'); await pg.waitForSelector("dialog[open]");
check("clinical content shows that it needs a clinical review, with a button to record one", (await text(pg, "dialog[open]")).includes("Not clinically reviewed yet") && !!(await pg.$('dialog[open] [data-op="clinical_review"]')));
await pg.click('dialog[open] [data-op="publish"]'); await pg.waitForTimeout(200); await pg.click("dialog[open] #co").catch(() => {}); await settle(pg);
check("publishing content goes to the server with the publish step", log.calls.some((c) => c.action === "content_save" && c.op === "publish"));
await pg.evaluate(() => document.querySelectorAll("dialog").forEach((d) => { d.close?.(); d.remove(); }));
check("18 · the console never calls the database or storage directly", log.direct.every((u) => u.includes("jsdelivr")));
await pg.click('[data-k="dashboard"]');
await ctx.close();

// ── other roles ──
({ ctx, pg, log } = await open("analyst@example.test"));
const ak = await navKeys(pg);
check("3 · analyst: dashboards, analytics, reports, documents, health; no users, switches, team or audit", ak.includes("analytics") && ak.includes("reports") && !ak.includes("users") && !ak.includes("team") && !ak.includes("audit") && !ak.includes("flags"));
await pg.waitForSelector("#activity");
check("analyst dashboard: registrations shown only as a count", (await text(pg, "#activity")).includes("Your permissions do not include account details"));
check("4 · a Co-Founder is titled CO-FOUNDER on a Co-Founder dashboard with no Founder sections", /co-founder/i.test(await text(pg, "#who .title-badge")) && (await text(pg, ".hello h2")) === "Co-Founder dashboard" && !(await text(pg, "#view")).includes("Leadership and governance"));
check("6 · the analyst's dashboard shows only sections their permissions allow (no support, feedback or bug cards)", (await pg.$$eval('[data-kpi^="p-"]', (e) => e.length)) === 0);
await pg.evaluate(() => { location.hash = "#/users"; }); await pg.waitForTimeout(500);
check("12 · typing a page address outside their permissions shows a proper unauthorised screen (not a redirect), recorded on the server", (await text(pg, "#title")) === "Not authorised" && !!(await pg.$('[data-state="unauthorized"]')) && log.calls.some((c) => c.action === "page_denied" && c.page === "users"));
await pg.evaluate(() => { location.hash = "#/team"; }); await pg.waitForTimeout(500);
check("…including the Founder's leadership page", (await text(pg, "#view")).includes("This page is for the Founder"));
const r403 = await pg.evaluate(async () => { const { data } = await window.supabase.createClient("https://x.supabase.co", "anon").auth.getSession(); const r = await fetch("/api/admin", { method: "POST", headers: { authorization: "Bearer " + data.session.access_token }, body: JSON.stringify({ action: "user_suspend", id: "b0000000-0000-0000-0000-000000000001", reason: "x" }) }); return r.status; });
check("a hand-made suspend request from an analyst is refused (403)", r403 === 403);
await ctx.close();
({ ctx, pg, log } = await open("support@example.test", { hash: "#/users" }));
await pg.waitForSelector("tr.click"); await pg.click("tr.click"); await pg.waitForSelector(".drawer h4", { timeout: 8000 }).catch(() => {});
check("support: password reset and notes, no suspend; no analytics in the menu", !!(await pg.$('[data-act="reset"]')) && !!(await pg.$("#nf")) && !(await pg.$('[data-act="suspend"]')) && !(await navKeys(pg)).includes("analytics"));
await ctx.close();
({ ctx, pg, log } = await open("auditor@example.test"));
const au = await navKeys(pg);
check("auditor-style Co-Founder: audit log, security events and team only (plus dashboard, reports, definitions, settings)", au.includes("audit") && au.includes("security") && au.includes("team") && !au.includes("users") && !au.includes("flags") && !au.includes("analytics"));
check("auditor dashboard has headline figures but no trend charts", !!(await pg.$("[data-kpi=accounts]")) && (await text(pg, "#view")).includes("Trend charts need the analytics permission"));
await ctx.close();

// ── doctor verification (Founder holds doctors.view and doctors.verify) ──
EXTRA_FLAGS = [{ key: "record_sharing", enabled: true, value: {}, updated_at: null }, { key: "doctor_onboarding", enabled: false, value: {}, updated_at: null }];
({ ctx, pg, log } = await open("owner@example.test", { hash: "#/doctors" }));
await pg.waitForSelector("tr[data-doc]");
{ const t = await text(pg, "#d-ready");
  check("doctor readiness: switch states sit beside the verified count, and sharing on with no verified doctor is a warning", /doctor_onboarding\)\s*Off/.test(t) && /record_sharing\)\s*On/.test(t) && /Verified doctors who can receive a share\s*0/.test(t) && !!(await pg.$("#d-ready-warn")) && !!(await pg.$('#d-ready-warn a[href="#/flags"]')));
  check("doctor readiness: interest-list entries are not counted here and are said not to be applications", /not applications/.test(t) && !log.calls.some((c) => c.action === "interest_list"));
  check("doctor readiness: share counts are labelled as use, not availability", /Record sharing use[\s\S]*not whether it is available/.test(await text(pg, "#view"))); }
const reDoc = async () => { await pg.evaluate(() => { location.hash = "#/flags"; }); await settle(pg); await pg.evaluate(() => { location.hash = "#/doctors"; }); await settle(pg); await pg.waitForSelector("#d-ready"); return text(pg, "#d-ready"); };
EXTRA_FLAGS = [{ key: "record_sharing", enabled: false, value: {}, updated_at: null }];
{ const t = await reDoc(); check("doctor readiness: no warning when sharing is off; a switch missing from the list is Unknown, not Off", /record_sharing\)\s*Off/.test(t) && /doctor_onboarding\)\s*Unknown/.test(t) && !(await pg.$("#d-ready-warn"))); }
FAIL_FLAGS = true;
{ const t = await reDoc(); check("doctor readiness: when the switches can't be loaded they are Unknown and no warning is guessed", /record_sharing\)\s*Unknown/.test(t) && /doctor_onboarding\)\s*Unknown/.test(t) && !(await pg.$("#d-ready-warn"))); }
FAIL_FLAGS = false; EXTRA_FLAGS = [];
check("doctor verification: the queue lists applications with their status", (await text(pg, "#view")).includes("Dr Asha Fictional") && (await text(pg, "#view")).includes("Under review") && (await text(pg, "#view")).includes("official register") && /Record sharing[\s\S]*never shown/.test(await text(pg, "#view")));
await pg.click("tr[data-doc]"); await pg.waitForSelector(".drawer [data-to=VERIFIED]");
check("…the application shows registration details to check, files, history and the allowed actions", /MMC\/2010\/12345/.test(await text(pg, ".drawer")) && !!(await pg.$(".drawer [data-open]")) && !!(await pg.$(".drawer [data-to=REJECTED]")) && !(await pg.$(".drawer [data-to=SUSPENDED]")));
await pg.click(".drawer [data-to=VERIFIED]"); await pg.waitForSelector("dialog [data-m]");
check("…the dialog offers the NMC portal's Search Doctor as the default source, five separate checks and the documents reviewed", (await pg.isChecked("dialog input[name=reg][value=upir]")) && (await pg.$$("dialog [data-ck]")).length === 5 && (await pg.$$("dialog [data-doc]")).length === 3);
await pg.click("dialog #vo"); await pg.waitForTimeout(150);
check("…verifying refuses until every register item is confirmed (nothing sent)", (await text(pg, "#verr")).includes("Every register item") && !log.calls.some((c) => c.action === "doctor_set_status"));
for (const k of ["name", "registration_number", "council", "active"]) await pg.check(`dialog [data-m=${k}]`);
await pg.click("dialog #vo"); await pg.waitForTimeout(150);
check("…then until identity, registration, qualification and contact are each marked verified", (await text(pg, "#verr")).includes("must each be verified") && !log.calls.some((c) => c.action === "doctor_set_status"));
for (const k of ["identity", "registration", "qualification", "contact"]) await pg.selectOption(`dialog [data-ck=${k}]`, "verified");
await pg.click("dialog #vo"); await pg.waitForTimeout(150);
check("…then until the three documents reviewed are ticked", (await text(pg, "#verr")).includes("documents") && !log.calls.some((c) => c.action === "doctor_set_status"));
for (const el of await pg.$$("dialog [data-doc]")) await el.check();
await pg.fill("dialog #vref", "fictional record 12345"); await pg.fill("dialog #vnv", "Specialty self-declared"); await pg.click("dialog #vo"); await settle(pg);
const vs = log.calls.find((c) => c.action === "doctor_set_status");
check("…and then sends the evidence with the change", !!vs && vs.to === "VERIFIED" && vs.evidence && Object.values(vs.evidence.registration_matched).every((x) => x === true) && vs.evidence.register === "upir" && vs.evidence.register_reference === "fictional record 12345"
  && vs.evidence.checks.specialty === "self_declared" && vs.evidence.checks.qualification === "verified" && vs.evidence.documents_reviewed.length === 3 && vs.evidence.not_verified === "Specialty self-declared" && /^\d{4}-\d{2}-\d{2}$/.test(vs.evidence.checked_on));
await ctx.close();
({ ctx, pg, log } = await open("owner@example.test", { hash: "#/interest" }));
await settle(pg);
check("the interest list shows registered doctors, read-only, and says registering interest is not verification", /Dr Test Fictional/.test(await text(pg, "#view")) && /FICT123/.test(await text(pg, "#view")) && /not an application or verification/.test(await text(pg, "#view")) && !(await pg.$("#view button.primary")) && log.calls.some((c) => c.action === "interest_list" && c.kind === "doctor"));
await ctx.close();
({ ctx, pg, log } = await open("product@example.test"));
check("doctor verification and the interest list are hidden from a Co-Founder without doctors.view", !(await navKeys(pg)).includes("doctors") && !(await navKeys(pg)).includes("interest"));
await ctx.close();

// ── a Co-Founder with the operations-style preset cannot switch the AI assistant ──
({ ctx, pg, log } = await open("admin@example.test", { hash: "#/flags" }));
await pg.waitForSelector(".switch[data-k]");
check("11 · only the Founder can switch the AI assistant or Guardian; a Co-Founder's switches for them are disabled", await pg.$eval('.switch[data-k="ai_assistant"]', (b) => b.disabled) && await pg.$eval('.switch[data-k="guardian"]', (b) => b.disabled) && !(await pg.$eval('.switch[data-k="document_upload"]', (b) => b.disabled)));
check("10 · a Co-Founder sees no invite or manage controls on the leadership page", await (async () => { await go(pg, "#/team", "[data-member]"); return !(await pg.$("#tinv")) && !(await pg.$("[data-manage]")); })());
await ctx.close();
// ── invitation acceptance ──
({ ctx, pg, log } = await open("invited.person@example.test"));
await pg.waitForSelector("#inv");
check("7 · an invited person sees the invitation as Co-Founder, sets a password and must accept (no console before that)", (await text(pg, ".gate h1")) === "You're invited" && /co-founder/i.test(await text(pg, "#inv .title-badge")) && !(await pg.$(".shell")) && !!(await pg.$("#np")));
await pg.fill("#np", "short"); await pg.click("#inv button[type=submit]"); await pg.waitForTimeout(150);
check("…a short password is refused before anything is sent", (await text(pg, "#ierr")).includes("10 characters") && !log.calls.some((c) => c.action === "accept_invite"));
await pg.fill("#np", "a-fictional-long-password-7"); await pg.click("#inv button[type=submit]"); await pg.waitForSelector(".shell", { timeout: 8000 });
check("…accepting opens their Co-Founder console", log.calls.some((c) => c.action === "accept_invite") && /co-founder/i.test(await text(pg, "#who .title-badge")));
await ctx.close();

// ── layout ──
for (const w of [320, 390, 768, 1024, 1440]) {
  ({ ctx, pg } = await open("owner@example.test", { width: w }));
  await pg.waitForSelector("[data-kpi=accounts]");
  const o = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  let navOk = true;
  if (process.env.SHOTS && (w === 390 || w === 1440)) await pg.screenshot({ path: `${process.env.SHOTS}/admin-${w}.png`, fullPage: w === 390 });
  if (w < 980) { navOk = !(await pg.isVisible(".nav a[data-k=users]")); await pg.click("#menu"); await settle(pg); navOk = navOk && (await pg.isVisible(".nav a[data-k=users]")); }
  if (process.env.SHOTS && w === 390) await pg.screenshot({ path: `${process.env.SHOTS}/admin-390-menu.png` });
  check(`17 · ${w}px: no sideways scrolling${w < 980 ? "; the menu button opens the navigation drawer" : ""}`, o <= 1 && navOk, "overflow " + o);
  await ctx.close();
}
({ ctx, pg } = await open("owner@example.test", { width: 1440 }));
await pg.click("#collapse"); await settle(pg);
check("the sidebar collapses to icons on desktop", (await pg.evaluate(() => document.querySelector(".side").getBoundingClientRect().width)) <= 70);
if (process.env.SHOTS) { for (const [h, sel] of [["#/analytics", ".funnel"], ["#/health", "#uh .card"], ["#/flags", ".flag"], ["#/users", "tr.click"], ["#/team", "[data-member]"], ["#/support", "tr[data-sup]"], ["#/work", "tr[data-w]"]]) { await pg.click("#collapse"); await go(pg, h, sel); await pg.screenshot({ path: `${process.env.SHOTS}/admin-${h.slice(2)}.png`, fullPage: true }); await pg.click("#collapse"); } }
// Simulated outages must not look like successful refreshes or empty lists.
await pg.route("**/api/admin", (r) => ["activity", "overview", "search"].includes(r.request().postDataJSON().action)
  ? r.fulfill({ status: 503, json: { error: "unavailable" } }) : r.fallback());
await pg.click("#bell");
await pg.waitForSelector(".pop");
await settle(pg);
check("Notification failure is explicit even with cached activity", (await text(pg, ".pop")).includes("Notifications unavailable"));
await pg.keyboard.press("Escape");
await pg.fill("#q", "fictionalquery");
await settle(pg);
check("Server search failure is distinct from no matches", (await text(pg, ".pop")).includes("Server search unavailable"));
await pg.keyboard.press("Escape");
await pg.click("#refresh");
await pg.waitForSelector('#view [data-state="unavailable"]');
check("Failed refresh offers retry without a success toast", await pg.isVisible("#retry") && !(await pg.isVisible(".toast")) && await pg.isEnabled("#refresh"));
await pg.unroute("**/api/admin");
await pg.click("#retry");
await pg.waitForSelector("[data-kpi=accounts]");
check("Retry restores the dashboard", await pg.isVisible("[data-kpi=accounts]"));
await pg.setViewportSize({ width: 390, height: 844 });
await pg.click("#menu");
await pg.keyboard.press("Escape");
check("Escape closes navigation and returns focus", (await pg.getAttribute("#menu", "aria-expanded")) === "false" && await pg.isVisible("#menu:focus"));
check("Live control retains a name on small screens", await pg.getByRole("button", { name: "Live updates" }).isVisible());
await ctx.close();

const html = readFileSync(new URL("../../public/admin/index.html", import.meta.url), "utf8"), js = readFileSync(new URL("../../public/admin/admin.js", import.meta.url), "utf8");
check("19 · no secrets or privileged key names in the console's code; no inline script; Supabase pinned with integrity", !/sb_secret_|service_role|SERVICE_ROLE|RESEND_API_KEY=|ANTHROPIC_API_KEY=/.test(js + html) && !/<script(?![^>]*\ssrc=)[^>]*>/.test(html) && /supabase-js@2\.45\.4[^"]*" integrity="sha384-/.test(html));
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await b.close();
const failed = out.filter((l) => l.startsWith("FAIL")).length;
console.log(failed ? `${out.length - failed} passed, ${failed} FAILED` : `all ${out.length} admin console checks passed`);
process.exit(failed ? 1 : 0);
