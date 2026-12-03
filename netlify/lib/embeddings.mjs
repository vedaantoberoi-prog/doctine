/**
 * Doctine · text embeddings for searching APPROVED medical sources by meaning (migration 20261204030000).
 *
 * OFF by default (EMBEDDINGS_PROVIDER unset or "none"): medical-source search stays Postgres full-text search.
 * Embeddings are only ever made of (a) passages from medical sources a doctor approved and (b) the search text built
 * from the person's question (knowledge.mjs searchText: the key words, not the whole message). Never of anyone's
 * records, documents or conversation. Before a query is embedded, its words are filtered to those that already occur
 * in approved guidance (knowledge_vocab), so names, places, dates and numbers never reach the provider.
 * The vectors live next to the passages in Supabase.
 *
 * Providers (EMBEDDINGS_PROVIDER):
 *   "selfhosted"  an OpenAI-compatible /v1/embeddings server Doctine runs itself, e.g. on the Oracle A1 VM with an
 *                 open model such as BAAI/bge-m3 (MIT licence, 1024 dimensions, multilingual). EMBEDDINGS_URL (https),
 *                 optional EMBEDDINGS_TOKEN (Bearer). No new outside company receives any text: the preferred choice.
 *   "voyage"      Voyage AI (voyage-3.5, 1024 dimensions), VOYAGE_API_KEY. A NEW data processor (United States) that
 *                 would receive medical words from people's questions: needs the owner's decision, a data-processing
 *                 agreement and the privacy notice updated first (docs/RETENTION.md, docs/EVIDENCE_SOURCES.md).
 * EMBEDDINGS_MODEL names the model (stored with every vector; search compares only vectors from the same model).
 * Every call has a timeout; any failure returns null and the caller falls back to full-text search.
 */
export const DIMS = 1024;
const MAX_INPUT = 2000, MAX_BATCH = 64;

export function embeddingsConfig(env = process.env) {
  const provider = String(env.EMBEDDINGS_PROVIDER || "none").toLowerCase().trim();
  if (provider === "selfhosted") {
    const url = String(env.EMBEDDINGS_URL || "").replace(/\/+$/, "");
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w./-]*)?$/i.test(url)) return { provider, ready: false, reason: "EMBEDDINGS_URL must be an https address" };
    return { provider, ready: true, url: url + (url.endsWith("/v1/embeddings") ? "" : "/v1/embeddings"), token: env.EMBEDDINGS_TOKEN || "", model: modelName(env.EMBEDDINGS_MODEL, "bge-m3") };
  }
  if (provider === "voyage") {
    if (!env.VOYAGE_API_KEY) return { provider, ready: false, reason: "VOYAGE_API_KEY is not set" };
    return { provider, ready: true, url: "https://api.voyageai.com/v1/embeddings", token: env.VOYAGE_API_KEY, model: modelName(env.EMBEDDINGS_MODEL, "voyage-3.5") };
  }
  return { provider: "none", ready: false, reason: provider === "none" ? "off" : "unknown provider" };
}
const modelName = (v, d) => (/^[A-Za-z0-9._/-]{2,60}$/.test(String(v || "")) ? String(v) : d);

/** A vector we will store or search with: exactly DIMS finite numbers, scaled to length 1. */
export function cleanVector(v) {
  if (!Array.isArray(v) || v.length !== DIMS) return null;
  let s = 0;
  for (const x of v) { if (typeof x !== "number" || !Number.isFinite(x)) return null; s += x * x; }
  if (!(s > 0)) return null;
  const n = Math.sqrt(s);
  return v.map((x) => x / n);
}
/** pgvector's text form: "[0.1,0.2,…]". */
export const toPg = (v) => "[" + v.map((x) => Number(x.toFixed(7))).join(",") + "]";

/**
 * @param {string[]} texts
 * @param {{ kind: "query"|"document" }} opt
 * @returns {Promise<{ model: string, vectors: number[][] } | null>}
 */
export async function embed(texts, { kind = "document" } = {}, { env = process.env, fetchImpl = fetch, timeoutMs } = {}) {
  const cfg = embeddingsConfig(env);
  if (!cfg.ready || !Array.isArray(texts) || !texts.length || texts.length > MAX_BATCH) return null;
  const input = texts.map((t) => String(t || "").slice(0, MAX_INPUT));
  if (input.some((t) => !t.trim())) return null;
  const body = cfg.provider === "voyage"
    ? { input, model: cfg.model, input_type: kind === "query" ? "query" : "document", output_dimension: DIMS }
    : { input, model: cfg.model };
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeoutMs || Number(env.EMBEDDINGS_TIMEOUT_MS) || (kind === "query" ? 1500 : 20000));
  try {
    const r = await fetchImpl(cfg.url, { method: "POST", signal: ac.signal,
      headers: { "content-type": "application/json", ...(cfg.token ? { authorization: "Bearer " + cfg.token } : {}) }, body: JSON.stringify(body) });
    if (!r.ok) return null;
    const raw = await r.text();
    if (raw.length > 40_000_000) return null;
    const j = JSON.parse(raw);
    const rows = j && Array.isArray(j.data) ? [...j.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)) : null;
    if (!rows || rows.length !== input.length) return null;
    const vectors = rows.map((d) => cleanVector(d && d.embedding));
    return vectors.every(Boolean) ? { model: cfg.model, vectors } : null;
  } catch { return null; } finally { clearTimeout(t); }
}
