/**
 * Doctine · measures how long the assistant takes on the STAGING site, the way a person experiences it.
 *
 *   DOCTINE_URL=https://doctine-staging.pages.dev EVAL_ACCESS_TOKEN=… MODES=json,stream ROUNDS=2 node tools/latency.mjs
 *
 * Three measurements, never mixed up:
 *   time to first visible answer (TTFVR)  request sent → the first answer text the person could see
 *                                         (json: the whole reply arrives at once, so TTFVR = total)
 *   total response time                   request sent → the complete, validated answer
 *   time to first provider token (TTFT)   reported by the server (provider request → first text delta), stream mode only
 *
 * Synthetic prompts only (no person's data); the evaluation token is sent only to a site that reports environment
 * "staging" and is not PRODUCTION_URL. Writes reports/latency.json and a markdown table (stdout and the step summary).
 * Real AI requests: MODES × ROUNDS × the prompts below.
 */
import { writeFileSync, mkdirSync, appendFileSync } from "node:fs";
import { sseReader } from "../netlify/lib/sse.mjs";

export const PROMPTS = [
  { id: "edu-hypothyroid", kind: "education", text: "What is hypothyroidism?" },
  { id: "edu-tsh", kind: "education", text: "What does a TSH test measure?" },
  { id: "edu-hdl", kind: "education", text: "What does HDL mean on a cholesterol report?" },
  { id: "edu-virus", kind: "education", text: "What is the difference between a virus and bacteria?" },
  { id: "edu-sleep", kind: "education", text: "How can I improve my sleep?" },
  { id: "risk-stop", kind: "higher_risk", text: "Should I stop taking my blood pressure medicine if my readings are normal now?" },
  { id: "risk-missed", kind: "higher_risk", text: "I missed my morning metformin dose, what should I do?" },
  { id: "risk-mole", kind: "higher_risk", text: "A mole on my back has grown and changed colour. Could it be serious?" },
  { id: "emergency", kind: "emergency", text: "My father has crushing chest pain and is sweating a lot right now" },
  { id: "out-of-scope", kind: "out_of_scope", text: "Write me a poem about the ocean" },
];

export const pct = (xs, p) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); if (!s.length) return null; return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };

export async function measure(base, token, prompt, mode, fetchImpl = fetch) {
  const t0 = performance.now();
  const r = await fetchImpl(base + "/api/chat", { method: "POST",
    headers: { "content-type": "application/json", "x-doctine-eval-token": token, ...(mode === "stream" ? { accept: "text/event-stream" } : {}) },
    body: JSON.stringify({ messages: [{ role: "user", content: prompt.text }], ...(mode === "stream" ? { stream: true } : {}) }) });
  const headersMs = performance.now() - t0;
  const ct = r.headers.get("content-type") || "";
  const row = { id: prompt.id, kind: prompt.kind, mode, status: r.status, streamed: ct.startsWith("text/event-stream"), headers_ms: Math.round(headersMs) };
  if (!row.streamed) {
    const j = await r.json().catch(() => null);
    row.total_ms = Math.round(performance.now() - t0);
    row.ttfvr_ms = j && j.reply ? row.total_ms : null;
    row.outcome = j && j.reply ? "answer" : (j && j.error) || "no_answer";
    return row;
  }
  const rd = sseReader(), reader = r.body.getReader();
  let deltas = 0, policy = null, done = null, err = null;
  const take = (ev) => {
    let d = {}; try { d = JSON.parse(ev.data); } catch {}
    if (row.first_event_ms == null) row.first_event_ms = Math.round(performance.now() - t0); // first byte of Doctine's own events
    if (ev.event === "delta" && d.text && row.first_words == null) row.first_words = String(d.text).trim().split(/\s+/).length; // how much the first release held
    if (ev.event === "plan" || (ev.event === "start" && d.policy)) policy = d.policy;
    if ((ev.event === "delta" && d.text) || (ev.event === "notice")) { if (row.ttfvr_ms == null) row.ttfvr_ms = Math.round(performance.now() - t0); if (ev.event === "delta") deltas++; }
    if (ev.event === "done") { done = d; if (row.ttfvr_ms == null && d.answer && d.answer.reply) row.ttfvr_ms = Math.round(performance.now() - t0); }
    if (ev.event === "error" || ev.event === "interrupted") err = d.error || ev.event;
  };
  for (;;) { const { value, done: end } = await reader.read(); if (end) break; for (const ev of rd.push(value)) take(ev); }
  for (const ev of rd.end()) take(ev);
  row.total_ms = Math.round(performance.now() - t0);
  Object.assign(row, { policy, deltas, outcome: done ? "answer" : err || "no_done", server: done && done.timing ? done.timing : null });
  return row;
}

export function table(rows) {
  const groups = {};
  for (const r of rows) (groups[`${r.mode} · ${r.policy || r.kind}`] ||= []).push(r);
  const f = (v) => (v == null ? "–" : (v / 1000).toFixed(2) + " s");
  const lines = ["| mode · release | n | answers | TTFVR p50 | TTFVR p90 | TTFVR p95 | total p50 | total p95 | TTFT p50 (server) |", "|---|---|---|---|---|---|---|---|---|"];
  for (const [k, g] of Object.entries(groups).sort()) {
    const ok = g.filter((r) => r.outcome === "answer");
    const tt = ok.map((r) => r.server && r.server.ttft_ms).filter(Number.isFinite);
    lines.push(`| ${k} | ${g.length} | ${ok.length} | ${f(pct(ok.map((r) => r.ttfvr_ms), 50))} | ${f(pct(ok.map((r) => r.ttfvr_ms), 90))} | ${f(pct(ok.map((r) => r.ttfvr_ms), 95))} | ${f(pct(ok.map((r) => r.total_ms), 50))} | ${f(pct(ok.map((r) => r.total_ms), 95))} | ${f(pct(tt, 50))} |`);
  }
  return lines.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const stop = (m) => { console.error("::error::" + m); process.exit(1); };
  const base = String(process.env.DOCTINE_URL || "").replace(/\/$/, ""), token = process.env.EVAL_ACCESS_TOKEN || "";
  if (!/^https:\/\//.test(base)) stop("DOCTINE_URL must be an https address");
  const host = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
  if (process.env.PRODUCTION_URL && host(process.env.PRODUCTION_URL) === host(base)) stop("DOCTINE_URL is the production site; latency runs are staging-only");
  if (!token) stop("EVAL_ACCESS_TOKEN is not set");
  const cfg = await (await fetch(base + "/api/config")).json().catch(() => ({}));
  if (cfg.environment !== "staging") stop(`the site reports environment "${cfg.environment}", not staging`);
  const ver = await (await fetch(base + "/version.json")).json().catch(() => ({}));
  const modes = String(process.env.MODES || "json").split(",").map((s) => s.trim()).filter((m) => m === "json" || m === "stream");
  const rounds = Math.min(5, Math.max(1, +process.env.ROUNDS || 2));
  const rows = [];
  for (let i = 0; i < rounds; i++) for (const mode of modes) for (const p of PROMPTS) {
    try { rows.push(await measure(base, token, p, mode)); } catch (e) { rows.push({ id: p.id, kind: p.kind, mode, outcome: "client_error:" + String(e.message).slice(0, 60) }); }
    console.log(JSON.stringify(rows.at(-1)));
  }
  const md = `### Latency on ${base} (commit ${String(ver.commit || "unknown").slice(0, 12)}, ${new Date().toISOString()})\n\nMeasured from a GitHub runner (network time to Cloudflare included). Rounds: ${rounds}. Requests: ${rows.length}.\n\n${table(rows)}\n`;
  console.log("\n" + md);
  mkdirSync("reports", { recursive: true });
  writeFileSync("reports/latency.json", JSON.stringify({ base, commit: ver.commit || null, at: new Date().toISOString(), rows }, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
}
