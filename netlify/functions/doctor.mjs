/**
 * Doctine · /api/doctor: a doctor's own application to join the Doctine doctor network (phase 1: identity, credentials,
 * verification). Behind the `doctor_onboarding` switch (off by default, Founder only).
 *
 *   GET                                       the person's application, its status and history, and the form's choices
 *   POST {action:"save", profile}             save details (only while the application can be edited)
 *   POST {action:"upload", kind, file_name, data}   add a credential file (base64; PDF, JPEG or PNG, at most 4 MB)
 *   POST {action:"remove_document", id}       take a file off the application (the file and its record are kept)
 *   POST {action:"submit"}                    submit for verification (the database checks it is complete)
 * With the `record_sharing` switch on too, for a VERIFIED doctor:
 *   POST {action:"share_code"}                the code patients enter to share their record with this doctor
 *   POST {action:"patients"}                  people currently sharing with this doctor (what, and until when)
 *   POST {action:"patient_record", share_id, scope}   one shared part, read live; every opening is logged for the patient
 * With the `doctor_brief` switch on as well (docs/DOCTOR_BRIEF.md):
 *   POST {action:"brief", share_id}                    the Doctor Intelligence Brief: everything shared, organised, each fact
 *                                                      with its source; built without AI; logged for the patient
 *   POST {action:"brief_overview", share_id}           a short AI-written overview, only if the patient allowed it; every
 *                                                      statement is checked against the brief's facts before it is returned
 *   POST {action:"brief_source", share_id, kind, id, page}   one source (a lab value, a record, a medicine, a prescription,
 *                                                      a document, or a page of report text if the patient shared it)
 * With the `doctor_directory` switch on too (20261214000000_doctor_directory):
 *   POST {action:"listing"}                            whether this doctor is listed, and a preview of what patients see
 *   POST {action:"set_listing", listed, confirm, city} list or unlist (only a VERIFIED doctor can list; leaving VERIFIED
 *                                                      unlists automatically and re-verification never re-lists)
 *   POST {action:"fact_review", share_id, kind, id, review:"reviewed"|"confirmed"|"correction", correction?, comment?}
 *   POST {action:"clarify", share_id, question, kind?, id?}  /  {action:"clarify_withdraw", share_id, id}
 *   POST {action:"note_save", share_id, body, id?}     a clinician review note; an edit is a new version
 *   POST {action:"notes_mine"}                          the doctor's own notes, also after a share ended
 *   POST {action:"ai_feedback", share_id, index, category, fact_ids, comment?}   evaluation data only; nothing trains on it
 * Every one of these re-checks in the database that the share is active, belongs to this doctor, the doctor is verified,
 * and the item is the share's patient's and within what was shared. Nothing is stored; medical content is never logged.
 *
 * The person is always the one in the sign-in token, never an id from the request. Files go to the private storage bucket
 * `practitioner-credentials`, which browsers can't reach; reviewers open them through the admin console, where every
 * opening is logged. The file's type is read from its bytes, not trusted from its name. A doctor appears to patients only
 * if they choose to be listed (set_listing). There are no consultations: see docs/DOCTOR_NETWORK.md.
 */
import { createHash, randomUUID } from "node:crypto";
import { json, readJson, refused } from "../lib/ai.mjs";
import { getSettings } from "../lib/settings.mjs";
import { checkRate } from "../lib/ratelimit.mjs";
import { serviceHeaders } from "../lib/supabase-keys.mjs";
import { SCOPES } from "../lib/doctors/sharing.mjs";
import { sharingOn, directoryOn } from "./share.mjs";
import { buildBrief, validateOverview, overviewMessages, OVERVIEW_SYSTEM, BRIEF_VERSION } from "../lib/doctors/brief.mjs";
import { messageOnce } from "../lib/stream.mjs";
import { settings as aiSettings } from "../lib/ai.mjs";
import { cleanProfile, sniffMime, extFor, DOCUMENT_KINDS, MAX_FILE_BYTES, STATUS_TEXT, COUNCILS, SPECIALTIES, LANGUAGES, MODES } from "../lib/doctors/verification.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY = Math.ceil(MAX_FILE_BYTES * 4 / 3) + 4096;   // a 4 MB file as base64, plus the rest of the request
export const BUCKET = "practitioner-credentials";

export async function onboardingOn(env = process.env, fetchImpl = fetch) {
  const st = await getSettings({ env, fetchImpl });
  if (st.source === "none") return true;                        // local development and tests: no switches exist
  return st.flags.doctor_onboarding === true;
}

export async function briefOn(env = process.env, fetchImpl = fetch) {
  const st = await getSettings({ env, fetchImpl });
  if (st.source === "none") return true;
  return st.flags.doctor_brief === true;
}
const SOURCE_KINDS = new Set(["lab", "record", "medicine", "prescription", "document", "page"]);
const ANNOTATABLE = new Set(["lab", "record", "medicine", "prescription", "document"]);
export const FEEDBACK = Object.freeze(["correct", "incorrect_fact", "missing_info", "misleading", "wrong_source", "poor_priority"]);

const userCache = new Map();
async function verifiedUser(token, { env, fetchImpl }) {
  if (!token || token.length > 4096) return null;
  const hit = userCache.get(token); if (hit && hit.until > Date.now()) return hit.uid;
  const base = (env.SUPABASE_URL || "").replace(/\/$/, ""), anon = env.SUPABASE_ANON_KEY || "";
  if (!base || !anon) return null;
  try {
    const r = await fetchImpl(`${base}/auth/v1/user`, { headers: { apikey: anon, authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const u = await r.json();
    if (typeof u.id !== "string" || !UUID.test(u.id) || u.is_anonymous) return null;
    userCache.set(token, { uid: u.id, until: Date.now() + 60_000 }); if (userCache.size > 2000) userCache.delete(userCache.keys().next().value);
    return u.id;
  } catch { return null; }
}
export const _resetDoctorCache = () => userCache.clear();

function store({ env, fetchImpl }) {
  const base = (env.SUPABASE_URL || "").replace(/\/$/, ""), key = env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base || !key) return null;
  async function rpc(name, args) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetchImpl(`${base}/rest/v1/rpc/${name}`, { method: "POST", signal: ac.signal, headers: serviceHeaders(key, { "content-type": "application/json" }), body: JSON.stringify(args) });
      const text = await r.text();
      if (!r.ok) {
        let code = "db_error", message = ""; try { const j = JSON.parse(text); message = String(j.message || "").slice(0, 200);
          code = j.code === "P0002" ? "not_found" : j.code === "42501" ? "forbidden" : ["22023", "23514", "22P02", "23505"].includes(j.code) ? "invalid" : j.code === "PGRST202" || j.code === "42883" ? "not_installed" : "db_error"; } catch {}
        throw Object.assign(new Error(name + " " + r.status), { code, message });
      }
      return text ? JSON.parse(text) : null;
    } finally { clearTimeout(t); }
  }
  async function put(path, bytes, mime) {
    const r = await fetchImpl(`${base}/storage/v1/object/${BUCKET}/${path}`, { method: "POST", headers: serviceHeaders(key, { "content-type": mime, "x-upsert": "false", "cache-control": "no-store" }), body: bytes });
    if (!r.ok) throw Object.assign(new Error("storage " + r.status), { code: "storage_error" });
  }
  async function drop(path) {
    await fetchImpl(`${base}/storage/v1/object/${BUCKET}`, { method: "DELETE", headers: serviceHeaders(key, { "content-type": "application/json" }), body: JSON.stringify({ prefixes: [path] }) }).catch(() => {});
  }
  return { rpc, put, drop };
}

const OPTIONS = { councils: COUNCILS, specialties: SPECIALTIES, languages: LANGUAGES, modes: MODES, document_kinds: DOCUMENT_KINDS, status_text: STATUS_TEXT, max_file_bytes: MAX_FILE_BYTES };

export default async function handler(req, context, { env = process.env, fetchImpl = fetch, aiFetch = fetch, log = (l) => console.log(JSON.stringify(l)) } = {}) {
  const t0 = Date.now();
  const done = (action, res, extra = {}) => { log({ fn: "doctor", action, status: res.status, ms: Date.now() - t0, ...extra }); return res; };
  if (req.method !== "GET" && req.method !== "POST") return done("method", json({ error: "method_not_allowed" }, 405));
  if (!(await onboardingOn(env, fetchImpl))) return done("off", json({ error: "switched_off", message: "Doctor sign-up isn't open yet." }, 503));
  const db = store({ env, fetchImpl });
  if (!db) return done("no_store", json({ error: "not_configured", message: "This site isn't connected to its database." }, 503));

  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const uid = await verifiedUser(token, { env, fetchImpl });
  if (!uid) return done("auth", json({ error: "unauthorized", message: "Please sign in again." }, 401));
  const rate = await checkRate(req, context, "doctor", { env, fetchImpl });
  if (!rate.allowed) return done("rate", refused(rate, { error: rate.error, retry_after: rate.retryAfter }));

  try {
    if (req.method === "GET") return done("status", json({ available: true, application: await db.rpc("practitioner_get", { p_user: uid }), options: OPTIONS, sharing: { on: await sharingOn(env, fetchImpl), scopes: SCOPES, brief: await briefOn(env, fetchImpl), directory: await directoryOn(env, fetchImpl) } }));

    const parsed = await readJson(req, MAX_BODY);
    if (parsed.error) return done("body", json({ error: parsed.error === "too_large" ? "too_large" : "invalid", message: parsed.error === "too_large" ? "Files can be at most 4 MB." : undefined }, parsed.status));
    const body = parsed.body && typeof parsed.body === "object" && !Array.isArray(parsed.body) ? parsed.body : {};
    const action = String(body.action || "");

    if (action === "save") {
      const c = cleanProfile(body.profile);
      if (!c.ok) return done(action, json({ error: "invalid", fields: c.errors }, 400));
      return done(action, json({ application: await db.rpc("practitioner_save", { p_user: uid, p: c.profile }) }));
    }
    if (action === "upload") {
      const kind = String(body.kind || "");
      if (!Object.prototype.hasOwnProperty.call(DOCUMENT_KINDS, kind)) return done(action, json({ error: "invalid", message: "Choose what the document is." }, 400));
      const data = typeof body.data === "string" ? body.data.replace(/^data:[^,]*,/, "") : "";
      if (!data || !/^[A-Za-z0-9+/=\s]+$/.test(data)) return done(action, json({ error: "invalid", message: "The file didn't arrive." }, 400));
      const bytes = Buffer.from(data, "base64");
      if (!bytes.length) return done(action, json({ error: "invalid", message: "The file is empty." }, 400));
      if (bytes.length > MAX_FILE_BYTES) return done(action, json({ error: "too_large", message: "Files can be at most 4 MB." }, 413));
      const mime = sniffMime(bytes.subarray(0, 16));
      if (!mime) return done(action, json({ error: "unsupported_type", message: "Upload a PDF, JPEG or PNG." }, 415));
      const name = (String(body.file_name || "document").replace(/[^\w .()-]+/g, "_").trim() || "document").slice(0, 160);
      const path = `${uid}/${randomUUID()}.${extFor(mime)}`;
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      await db.put(path, bytes, mime);
      try { await db.rpc("practitioner_document_add", { p_user: uid, p: { kind, path, file_name: name, mime, size_bytes: bytes.length, sha256 } }); }
      catch (e) { await db.drop(path); throw e; }                 // nothing half-saved: the file goes if its record didn't
      return done(action, json({ application: await db.rpc("practitioner_get", { p_user: uid }) }), { kind, bytes: bytes.length });
    }
    if (action === "remove_document") {
      if (!UUID.test(String(body.id || ""))) return done(action, json({ error: "invalid" }, 400));
      await db.rpc("practitioner_document_remove", { p_user: uid, p_id: body.id });
      return done(action, json({ application: await db.rpc("practitioner_get", { p_user: uid }) }));
    }
    if (action === "submit") {
      const r = await db.rpc("practitioner_submit", { p_user: uid });
      if (r && r.ok === false) return done(action, json({ error: r.error || "incomplete", missing: r.missing || [] }, 400));
      return done(action, json({ application: await db.rpc("practitioner_get", { p_user: uid }) }));
    }
    // The doctor's own work on a share (20261215000000_doctor_pilot): mark a fact reviewed or confirmed, record a
    // clinician correction (the original record is never changed), ask the patient a question, write a review note
    // (every edit is a new version), rate an AI overview statement. Each re-checks the share, the doctor's verification and
    // the item's scope in the database; text the doctor writes is never logged.
    if (["fact_review", "clarify", "clarify_withdraw", "note_save", "notes_mine", "ai_feedback"].includes(action)) {
      if (!(await sharingOn(env, fetchImpl)) || !(await briefOn(env, fetchImpl))) return done(action, json({ error: "switched_off", message: "The doctor brief isn't available yet." }, 503));
      if (action === "notes_mine") return done(action, json({ items: (await db.rpc("clinician_notes_mine", { p_doctor: uid })) || [] }));
      if (!UUID.test(String(body.share_id || ""))) return done(action, json({ error: "invalid" }, 400));
      const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
      const factOk = (k, id) => ANNOTATABLE.has(k) && UUID.test(String(id || ""));
      let rpcName, p;
      if (action === "fact_review") {
        if (!factOk(body.kind, body.id) || !["reviewed", "confirmed", "correction"].includes(body.review)) return done(action, json({ error: "invalid" }, 400));
        rpcName = "brief_fact_review"; p = { kind: body.kind, id: body.id, action: body.review, correction: str(body.correction, 500), comment: str(body.comment, 500) };
      } else if (action === "clarify") {
        if (body.kind != null && !factOk(body.kind, body.id)) return done(action, json({ error: "invalid" }, 400));
        rpcName = "brief_clarify"; p = { kind: body.kind || "", id: body.kind ? body.id : "", question: str(body.question, 500) };
      } else if (action === "clarify_withdraw") {
        if (!UUID.test(String(body.id || ""))) return done(action, json({ error: "invalid" }, 400));
        rpcName = "brief_clarify"; p = { action: "withdraw", id: body.id };
      } else if (action === "note_save") {
        if (body.id != null && !UUID.test(String(body.id))) return done(action, json({ error: "invalid" }, 400));
        if (typeof body.body !== "string" || body.body.length > 4000) return done(action, json({ error: "invalid", message: "A note can be at most 4000 characters." }, 400));
        rpcName = "clinician_note_save"; p = { id: body.id || "", body: body.body };
      } else {
        if (!FEEDBACK.includes(body.category) || !Number.isInteger(body.index)) return done(action, json({ error: "invalid" }, 400));
        rpcName = "brief_ai_feedback_add"; p = { index: body.index, category: body.category, comment: str(body.comment, 500), version: BRIEF_VERSION, model: str(body.model, 80),
          fact_ids: (Array.isArray(body.fact_ids) ? body.fact_ids : []).filter((x) => typeof x === "string" && /^[a-z0-9_-]{1,40}$/i.test(x)).slice(0, 12) };
      }
      const out = await db.rpc(rpcName, { p_doctor: uid, p_share: body.share_id, p });
      return done(action, json(action === "ai_feedback" ? { ok: true } : { annotations: out }), { kind: body.kind || null, review: body.review || null, category: body.category || null });
    }
    if (["brief", "brief_overview", "brief_source"].includes(action)) {
      if (!(await sharingOn(env, fetchImpl)) || !(await briefOn(env, fetchImpl))) return done(action, json({ error: "switched_off", message: "The doctor brief isn't available yet." }, 503));
      if (!UUID.test(String(body.share_id || ""))) return done(action, json({ error: "invalid" }, 400));
      if (action === "brief_source") {
        const kind = String(body.kind || ""), page = body.page == null ? null : typeof body.page === "number" ? body.page : NaN;
        if (!SOURCE_KINDS.has(kind) || !UUID.test(String(body.id || "")) || (kind === "page" ? !(Number.isInteger(page) && page >= 0 && page <= 60) : page != null)) return done(action, json({ error: "invalid" }, 400));
        const t1 = Date.now();
        const src = await db.rpc("doctor_brief_source", { p_doctor: uid, p_share: body.share_id, p_kind: kind, p_id: body.id, p_page: kind === "page" ? page : null });
        return done(action, json(src), { kind, db_ms: Date.now() - t1 });
      }
      const t1 = Date.now();
      let data;
      try { data = await db.rpc("doctor_brief_data", { p_doctor: uid, p_share: body.share_id, p_purpose: action === "brief" ? "brief" : "brief_ai" }); }
      catch (e) { if (action === "brief_overview" && e && e.code === "forbidden") return done(action, json({ status: "not_allowed" })); throw e; }
      const dbMs = Date.now() - t1, t2 = Date.now();
      const brief = buildBrief(data);
      const buildMs = Date.now() - t2;
      if (action === "brief") {
        // the doctor's own reviews, questions and notes on this share, shown beside the facts (never merged into them)
        let annotations = null; try { annotations = await db.rpc("brief_annotations", { p_doctor: uid, p_share: body.share_id }); } catch (e) { if (e && e.code !== "not_installed") throw e; }
        const res = json({ brief, annotations });
        return done(action, res, { facts: brief.counts.facts, clarify: brief.counts.clarify, db_ms: dbMs, build_ms: buildMs });
      }
      // The AI overview: one bounded request, only the brief's own facts as input, every statement checked; never repaired.
      const cfg = aiSettings("chat");
      if (!cfg.key) return done(action, json({ status: "unavailable", reason: "not_configured" }), { db_ms: dbMs });
      const t3 = Date.now();
      const r = await messageOnce(cfg, { system: OVERVIEW_SYSTEM, messages: overviewMessages(brief), maxTokens: 900, totalMs: 25000, fetchImpl: aiFetch });
      const aiMs = Date.now() - t3;
      if (r.ended !== "complete") return done(action, json({ status: "unavailable", reason: r.error || r.ended }), { db_ms: dbMs, ai_ms: aiMs, ended: r.ended });
      const v = validateOverview(r.text, brief);
      // Rejected statements are counted, never returned: they may contain exactly the unsupported claims being blocked.
      return done(action, json({ status: v.status, statements: v.statements, rejected: v.rejected.length, version: BRIEF_VERSION, model: cfg.model }),
        { db_ms: dbMs, ai_ms: aiMs, accepted: v.statements.length, rejected: v.rejected.length, reasons: v.rejected.map((x) => x.code).slice(0, 8) });
    }
    if (action === "listing" || action === "set_listing") {
      if (!(await directoryOn(env, fetchImpl))) return done(action, json({ error: "switched_off", message: "The list of doctors isn't open yet." }, 503));
      if (action === "listing") return done(action, json(await db.rpc("practitioner_listing", { p_user: uid })));
      if (typeof body.listed !== "boolean") return done(action, json({ error: "invalid", message: "Say whether to be listed." }, 400));
      if (body.city != null && (typeof body.city !== "string" || body.city.length > 60)) return done(action, json({ error: "invalid", message: "The city can be at most 60 characters." }, 400));
      const out = await db.rpc("practitioner_set_listing", { p_user: uid, p: { listed: body.listed, confirm: body.confirm === true, city: body.city || "" } });
      return done(action, json(out), { listed: !!(out && out.listed) });
    }
    if (["share_code", "patients", "patient_record"].includes(action)) {
      if (!(await sharingOn(env, fetchImpl))) return done(action, json({ error: "switched_off", message: "Record sharing isn't available yet." }, 503));
      if (action === "share_code") return done(action, json(await db.rpc("practitioner_share_code", { p_user: uid })));
      if (action === "patients") return done(action, json({ patients: (await db.rpc("doctor_shares", { p_doctor: uid })) || [] }));
      if (!UUID.test(String(body.share_id || "")) || !Object.prototype.hasOwnProperty.call(SCOPES, body.scope)) return done(action, json({ error: "invalid" }, 400));
      return done(action, json(await db.rpc("doctor_share_record", { p_doctor: uid, p_share: body.share_id, p_scope: body.scope })), { scope: body.scope });
    }
    return done("unknown", json({ error: "invalid_action" }, 400));
  } catch (e) {
    const code = (e && e.code) || "server_error";
    if (code === "invalid") return done("db", json({ error: "invalid", message: e.message && /can not|cannot|at most|qualification|only a verified|please confirm|the city|yes or no|whether to be listed|write the|the note must|reason|closed|withdrawn/i.test(e.message) ? e.message : "That wasn't accepted." }, 400));
    if (code === "not_found") return done("db", json({ error: "not_found", message: "This share has ended or doesn't exist." }, 404));
    if (code === "forbidden") return done("db", json({ error: "forbidden", message: "Only a verified doctor can do this, and only for what was shared." }, 403));
    if (code === "not_installed") return done("db", json({ error: "not_configured", message: "Doctor sign-up isn't set up on this site yet." }, 503));
    if (code === "storage_error") return done("storage", json({ error: "storage_error", message: "The file couldn't be stored. Please try again." }, 502));
    return done("error", json({ error: "server_error" }, 500), { code });
  }
}

export const config = { path: "/api/doctor" };
