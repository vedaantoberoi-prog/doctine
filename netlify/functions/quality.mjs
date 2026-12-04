/**
 * Doctine · /api/quality — data-quality check of the signed-in person's own record.
 *
 * GET (Authorization: Bearer <their Supabase token>) → the report from netlify/lib/quality/checks.mjs.
 * Reads use the person's own token and the public key (userDb), so row-level security limits them to their own rows;
 * the service-role key is used only to record the counts (codes and numbers, no user id, no record content) for the
 * admin console. Nothing is changed in the record.
 */
import { json, refused } from "../lib/ai.mjs";
import { checkRate } from "../lib/ratelimit.mjs";
import { userDb, GatewayError } from "../lib/gateway/db.mjs";
import { qualityReport, summarize } from "../lib/quality/checks.mjs";
import { serviceHeaders } from "../lib/supabase-keys.mjs";

/** Read the person's rows. A table this database doesn't have yet is treated as empty. */
export async function readRows(db) {
  const soft = (p) => p.catch((e) => { if (e instanceof GatewayError && e.code === "not_available") return []; throw e; });
  const [profiles, records, medicines, documents, labs, vitals, pages] = await Promise.all([
    soft(db.select("health_profiles", { columns: "date_of_birth,sex_at_birth,allergies,history_answers,weight_kg,updated_at", limit: 1 })),
    soft(db.select("health_records", { columns: "id,kind,title,status,source,source_document_id,updated_at", limit: 500 })),
    soft(db.select("medicines", { columns: "id,name,dose,strength,status,start_date,end_date,source_document_id,source_confidence,updated_at", limit: 300 })),
    soft(db.select("documents", { columns: "id,client_id,title,category,document_date,provider,fields,file_hash,source", limit: 500 })),
    soft(db.select("lab_results", { columns: "id,document_id,test,value,unit,reference_range,flag,confidence,origin", limit: 1000 })),
    soft(db.select("vital_readings", { columns: "kind,value,measured_at", filters: [["kind", "eq", "weight"]], order: "measured_at.desc", limit: 5 })),
    db.select("document_pages", { columns: "document_id", limit: 3000 }).catch(() => null),
  ]);
  return { profile: profiles[0] || null, records, medicines, documents, labs, vitals, pages };
}

export async function recordQualityEvent(summary, { env = process.env, fetchImpl = fetch } = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return false;
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 2500);
  try {
    const r = await fetchImpl(`${String(env.SUPABASE_URL).replace(/\/$/, "")}/rest/v1/rpc/data_quality_event_add`, { method: "POST", signal: ac.signal,
      headers: serviceHeaders(env.SUPABASE_SERVICE_ROLE_KEY, { "content-type": "application/json" }), body: JSON.stringify({ p_row: summary }) });
    return r.ok;
  } catch { return false; } finally { clearTimeout(t); }
}

export default async function handler(req, context, { env = process.env, fetchImpl = fetch } = {}) {
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "sign_in_required", message: "Please sign in to check your record." }, 401);
  const rl = await checkRate(req, context, "quality", { env, fetchImpl });
  if (!rl.allowed) return refused(rl, { error: rl.error, retry_after: rl.retryAfter });
  if (rl.who !== "user") return json({ error: "sign_in_required", message: "Please sign in again." }, 401);
  let rows;
  try {
    const db = userDb({ base: env.SUPABASE_URL, anon: env.SUPABASE_ANON_KEY, token, fetchImpl, timeoutMs: 4000 });
    rows = await readRows(db);
  } catch (e) {
    if (e instanceof GatewayError) return json({ error: e.code, message: e.message }, e.status);
    throw e;
  }
  const report = qualityReport(rows);
  const ev = recordQualityEvent(summarize(report), { env, fetchImpl });
  if (context && typeof context.waitUntil === "function") context.waitUntil(ev);
  return json(report);
}

export const config = { path: "/api/quality" };
