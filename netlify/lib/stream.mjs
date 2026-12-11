/**
 * Doctine · one streaming Claude request (Anthropic Messages API, "stream": true), read event by event.
 *
 * The same request shape as callClaude in ai.mjs (headers, workspace, base URL, error codes), with streaming on. Events
 * are read with the shared SSE reader (sse.mjs), so a network read is never mistaken for an event and split UTF-8 is
 * handled. Only TEXT deltas of TEXT blocks reach onText; thinking, signatures, redacted thinking, tool-use blocks and
 * their JSON inputs are kept on the server (a tool's input is parsed when its block stops and returned as toolInput).
 *
 * Event lifecycle handled: message_start, content_block_start, content_block_delta (text_delta, input_json_delta,
 * thinking_delta, signature_delta, citations_delta), content_block_stop, message_delta, message_stop, ping, error.
 * A stream that ends without message_stop is "interrupted"; an "error" event mid-stream maps to the usual error codes.
 *
 * Cancellation: `signal` (the person pressed Stop, left, or the safety check stopped the answer) aborts the provider
 * request, which ends generation on Anthropic's side; the reader is released in every case.
 *
 * Returns (never throws): { text, toolInput, toolName, toolId, stop, usage, messageId, requestId, ended, error?, timing }
 *
 * CPU: Cloudflare's free plan allows about 10 ms of CPU per request, and one answer is ~1,000 events, most of them
 * thinking. Thinking and signature deltas are recognised from the raw text and skipped without being parsed; pings
 * are skipped by name. (Measured on staging 2026-12-05: parsing every event pushed requests over the limit.)
 *   ended: "complete" | "interrupted" | "cancelled" | "error"
 *   timing: { headers_ms, ttft_ms (provider request → first text delta), total_ms }
 */
import { anthropicUrl, anthropicHeaders, providerError, providerReason } from "./ai.mjs";
import { sseReader } from "./sse.mjs";

const STREAM_ERRORS = { overloaded_error: "ai_busy", rate_limit_error: "ai_rate_limited", api_error: "ai_error", authentication_error: "invalid_key", permission_error: "key_forbidden", invalid_request_error: "ai_error", not_found_error: "model_not_found", request_too_large: "ai_error", timeout_error: "ai_timeout" };

/**
 * How much the model works on an answer (Messages API output_config.effort: low, medium, high, xhigh, max). Claude
 * Sonnet 5.5 defaults to "high"; its documentation recommends "medium" or "low" for chat and other latency-sensitive
 * work (platform.claude.com/docs/en/build-with-claude/effort, read 11 Dec 2026). Anything else: the model's default.
 */
export const effortOf = (e) => (["low", "medium", "high", "xhigh", "max"].includes(e) ? { output_config: { effort: e } } : {});

export async function streamClaude({ key, model }, { system, messages, tools, maxTokens = 4000, signal, onText, effort, idleMs = 20000, totalMs = 90000, fetchImpl = fetch, now = () => Date.now() }) {
  const t0 = now();
  const out = { text: "", toolInput: null, toolName: null, toolId: null, stop: null, usage: {}, messageId: null, requestId: null, ended: "error", timing: { headers_ms: null, ttft_ms: null, total_ms: null } };
  const ac = new AbortController();
  let why = null; // "cancelled" | "idle" | "total"
  const abort = (reason) => { if (!why) why = reason; ac.abort(); };
  const onCancel = () => abort("cancelled");
  if (signal) { if (signal.aborted) { out.ended = "cancelled"; out.error = "cancelled"; return out; } signal.addEventListener("abort", onCancel, { once: true }); }
  let idle = setTimeout(() => abort("idle"), idleMs);
  const total = setTimeout(() => abort("total"), totalMs);
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => abort("idle"), idleMs); };
  const finish = (ended, error) => {
    clearTimeout(idle); clearTimeout(total); if (signal) signal.removeEventListener("abort", onCancel);
    out.ended = ended; if (error) out.error = error; out.timing.total_ms = now() - t0; return out;
  };
  let res;
  try {
    res = await fetchImpl(anthropicUrl(), { method: "POST", signal: ac.signal,
      headers: { "content-type": "application/json", accept: "text/event-stream", ...anthropicHeaders(key) },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages, stream: true, ...(tools && tools.length ? { tools, tool_choice: { type: "auto" } } : {}), ...effortOf(effort) }) });
  } catch (e) {
    return finish(why === "cancelled" ? "cancelled" : "error", why === "cancelled" ? "cancelled" : why || (e && e.name === "AbortError") ? "ai_timeout" : "ai_network");
  }
  out.timing.headers_ms = now() - t0;
  out.requestId = res.headers.get("request-id") || null;
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const e = providerError(res.status, text, model);
    if (e.error === "ai_error") { const { type, about } = providerReason(text); console.error("[ai] anthropic error", res.status, type, "about:" + about, "(stream)"); }
    return finish("error", e.error);
  }
  if (!res.body || typeof res.body.getReader !== "function") return finish("error", "bad_output");
  const reader = res.body.getReader(), rd = sseReader();
  const blocks = new Map(); // index → { type, name, json }
  let stopped = false, failure = null;
  const handle = (ev) => {
    if (ev.event === "ping") return;
    if (ev.event === "content_block_delta" && (ev.data.indexOf('"thinking_delta"') >= 0 || ev.data.indexOf('"signature_delta"') >= 0)) return; // never needed, never parsed
    let d; try { d = JSON.parse(ev.data); } catch { return; } // a malformed event is skipped, never shown
    const type = d && d.type || ev.event;
    if (type === "message_start") { out.messageId = d.message && d.message.id || null; Object.assign(out.usage, d.message && d.message.usage || {}); }
    else if (type === "content_block_start") { const b = d.content_block || {}; blocks.set(d.index, { type: b.type, name: b.name || null, id: b.id || null, json: "" }); }
    else if (type === "content_block_delta") {
      const b = blocks.get(d.index) || { type: "text" }, delta = d.delta || {};
      if (delta.type === "text_delta" && b.type === "text" && typeof delta.text === "string" && delta.text) {
        if (out.timing.ttft_ms == null) out.timing.ttft_ms = now() - t0;
        out.text += delta.text;
        if (onText) onText(delta.text);
      } else if (delta.type === "input_json_delta" && b.type === "tool_use" && typeof delta.partial_json === "string") b.json += delta.partial_json;
      // thinking_delta, signature_delta, citations_delta and anything new: kept on the server, never forwarded
    } else if (type === "content_block_stop") {
      const b = blocks.get(d.index);
      if (b && b.type === "tool_use" && !out.toolInput) { try { out.toolInput = b.json ? JSON.parse(b.json) : {}; out.toolName = b.name; out.toolId = b.id; } catch { out.toolInput = null; } }
    } else if (type === "message_delta") { if (d.delta && d.delta.stop_reason) out.stop = d.delta.stop_reason; Object.assign(out.usage, d.usage || {}); }
    else if (type === "message_stop") stopped = true;
    else if (type === "error") failure = STREAM_ERRORS[d.error && d.error.type] || "ai_error";
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      touch();
      for (const ev of rd.push(value)) { handle(ev); if (failure || stopped) break; }
      if (failure || stopped) break;
    }
    if (!failure && !stopped) for (const ev of rd.end()) handle(ev);
  } catch (e) {
    if (why === "cancelled") return finish("cancelled", "cancelled");
    if (why) return finish("interrupted", "ai_timeout");
    return finish("interrupted", "ai_network");
  } finally {
    try { reader.cancel().catch(() => {}); } catch {}
  }
  if (why === "cancelled") return finish("cancelled", "cancelled");
  if (failure) return finish("error", failure);
  if (!stopped) return finish("interrupted", why ? "ai_timeout" : "stream_incomplete");
  return finish("complete");
}

/**
 * The same request without streaming, for answers that are only shown once complete (held answers, JSON clients and
 * rewrites). One JSON body instead of ~1,000 events keeps those requests well inside the CPU budget. Same result
 * shape as streamClaude (ttft_ms is null: there is no first token to time). Never throws.
 */
export async function messageOnce({ key, model }, { system, messages, tools, maxTokens = 4000, signal, effort, totalMs = 90000, fetchImpl = fetch, now = () => Date.now() }) {
  const t0 = now();
  const out = { text: "", toolInput: null, toolName: null, toolId: null, stop: null, usage: {}, messageId: null, requestId: null, ended: "error", timing: { headers_ms: null, ttft_ms: null, total_ms: null } };
  const ac = new AbortController(); let why = null;
  const onCancel = () => { why = "cancelled"; ac.abort(); };
  if (signal) { if (signal.aborted) { out.ended = "cancelled"; out.error = "cancelled"; return out; } signal.addEventListener("abort", onCancel, { once: true }); }
  const timer = setTimeout(() => { why = why || "total"; ac.abort(); }, totalMs);
  const finish = (ended, error) => { clearTimeout(timer); if (signal) signal.removeEventListener("abort", onCancel); out.ended = ended; if (error) out.error = error; out.timing.total_ms = now() - t0; return out; };
  let res;
  try {
    res = await fetchImpl(anthropicUrl(), { method: "POST", signal: ac.signal, headers: { "content-type": "application/json", ...anthropicHeaders(key) },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages, ...(tools && tools.length ? { tools, tool_choice: { type: "auto" } } : {}), ...effortOf(effort) }) });
  } catch (e) { return finish(why === "cancelled" ? "cancelled" : "error", why === "cancelled" ? "cancelled" : why || (e && e.name === "AbortError") ? "ai_timeout" : "ai_network"); }
  out.timing.headers_ms = now() - t0; out.requestId = res.headers.get("request-id") || null;
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const e = providerError(res.status, text, model);
    if (e.error === "ai_error") { const { type, about } = providerReason(text); console.error("[ai] anthropic error", res.status, type, "about:" + about); }
    return finish("error", e.error);
  }
  let j = null;
  try { j = await res.json(); } catch { return finish(why === "cancelled" ? "cancelled" : "interrupted", why === "cancelled" ? "cancelled" : "ai_network"); }
  if (!j || !Array.isArray(j.content)) return finish("error", "bad_output");
  out.messageId = j.id || null; out.stop = j.stop_reason || null; Object.assign(out.usage, j.usage || {});
  out.text = j.content.filter((c) => c && c.type === "text" && typeof c.text === "string").map((c) => c.text).join("");
  const t = j.content.find((c) => c && c.type === "tool_use");
  if (t) { out.toolInput = t.input && typeof t.input === "object" ? t.input : {}; out.toolName = t.name; out.toolId = t.id || null; }
  return finish("complete");
}
