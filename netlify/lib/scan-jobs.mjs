/**
 * Doctine · the document-reading job ledger, from the server's side (migration 20261204010000_scan_jobs).
 *
 * The database functions run AS THE SIGNED-IN PERSON (their token, via userDb.rpc), so a person can only start, finish
 * or look up their own jobs. If this database doesn't have the ledger yet, or it can't be reached, reading goes ahead
 * without it (state "unavailable"): the ledger protects capacity and gives status and retries, but a ledger outage
 * must not stop people from reading their documents. The rate limits in ratelimit.mjs still apply either way.
 */
import { json } from "./ai.mjs";

export const JOB_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function startJob(db, job, pages) {
  try {
    const r = await db.rpc("scan_job_start", { p_job: job, p_pages: Number.isInteger(pages) ? pages : null });
    return r && typeof r.state === "string" ? r : { state: "unavailable" };
  } catch { return { state: "unavailable" }; }
}

export async function finishJob(db, job, { ok, error = null, ms = null }) {
  try { await db.rpc("scan_job_finish", { p_job: job, p_ok: !!ok, p_error: ok ? null : String(error || "unknown").replace(/[^a-z_]/g, "").slice(0, 40) || "unknown", p_ms: Number.isFinite(ms) ? Math.round(ms) : null }); return true; }
  catch { return false; }
}

export async function jobStatus(db, job) {
  try { const r = await db.rpc("scan_job_status", { p_job: job }); return r && typeof r.status === "string" ? r : { status: "unknown" }; }
  catch { return { status: "unavailable" }; }
}

/** The reply for a start that may not go ahead, or null when it may (started / unavailable). */
export function refusalFor(st) {
  const wait = (n, d) => ({ "retry-after": String(Math.max(1, Math.min(60, Number.isInteger(n) ? n : d))) });
  switch (st && st.state) {
    case "duplicate": return json({ error: "duplicate", message: "This document has already been read." }, 409);
    case "running": return json({ error: "in_progress", message: "This document is still being read.", retry_after: st.retry_after || 5 }, 429, wait(st.retry_after, 5));
    case "user_busy": return json({ error: "busy", message: "You have two documents being read already. This one will start in a moment.", retry_after: st.retry_after || 10 }, 429, wait(st.retry_after, 10));
    case "queue_full": return json({ error: "busy", message: "Doctine is reading a lot of documents right now. Trying again in a moment.", retry_after: st.retry_after || 5 }, 503, wait(st.retry_after, 5));
    case "gave_up": return json({ error: "too_many_attempts", message: "This document couldn't be read after 3 tries. You can type the details in yourself." }, 429, wait(60, 60));
    default: return null;
  }
}
