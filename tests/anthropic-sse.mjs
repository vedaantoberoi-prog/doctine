/**
 * Doctine · test helper: turns a scripted Anthropic message into the server-sent events the real streaming API sends
 * (message_start, content_block_start, content_block_delta, content_block_stop, message_delta, message_stop), so the
 * fake providers in the tests exercise the real streaming path in /api/chat.
 *
 * asTextAnswer(): the tests' fixtures were written when /api/chat received its answer inside the respond tool
 * ({ reply, sections, urgency, … }). The answer is now written as text and only the details come through the tool, so
 * a fixture is translated faithfully: reply and "## title" sections become the text block, the rest stays in the tool.
 */
export function asTextAnswer(msg) {
  if (!msg || !Array.isArray(msg.content)) return msg;
  const content = [];
  for (const b of msg.content) {
    if (b.type === "tool_use" && b.name === "respond" && b.input && typeof b.input.reply === "string") {
      const { reply, sections, ...details } = b.input;
      const text = [reply, ...((sections || []).map((s) => `## ${s.title}\n\n${s.body}`))].join("\n\n");
      content.push({ type: "text", text }, { ...b, input: details });
    } else content.push(b);
  }
  return { ...msg, content };
}

/** The SSE text for a message, with text split into small deltas (chunk characters each). */
export function sseText(msg, { chunk = 7, thinking = false, omitStop = false, errorAfter = null } = {}) {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  let out = ev("message_start", { message: { id: msg.id || "msg_test", type: "message", role: "assistant", model: "claude-test", content: [], usage: { input_tokens: 120, output_tokens: 1 } } });
  const blocks = [...(thinking ? [{ type: "thinking", thinking: "private reasoning that must never be shown", signature: "sig-secret" }] : []), ...(msg.content || [])];
  let n = 0;
  blocks.forEach((b, i) => {
    if (errorAfter != null && n >= errorAfter) return;
    if (b.type === "text") {
      out += ev("content_block_start", { index: i, content_block: { type: "text", text: "" } });
      for (let k = 0; k < b.text.length; k += chunk) { out += ev("content_block_delta", { index: i, delta: { type: "text_delta", text: b.text.slice(k, k + chunk) } }); n++; if (errorAfter != null && n >= errorAfter) { out += ev("error", { error: { type: "overloaded_error", message: "Overloaded" } }); return; } }
    } else if (b.type === "thinking") {
      out += ev("content_block_start", { index: i, content_block: { type: "thinking", thinking: "" } });
      out += ev("content_block_delta", { index: i, delta: { type: "thinking_delta", thinking: b.thinking } });
      out += ev("content_block_delta", { index: i, delta: { type: "signature_delta", signature: b.signature } });
    } else if (b.type === "tool_use") {
      out += ev("content_block_start", { index: i, content_block: { type: "tool_use", id: b.id || "tu_1", name: b.name, input: {} } });
      const j = JSON.stringify(b.input || {});
      for (let k = 0; k < j.length; k += 11) out += ev("content_block_delta", { index: i, delta: { type: "input_json_delta", partial_json: j.slice(k, k + 11) } });
    }
    out += ev("content_block_stop", { index: i });
  });
  if (errorAfter != null && n >= errorAfter) return out;
  out += ev("message_delta", { delta: { stop_reason: msg.stop_reason || "end_turn" }, usage: { output_tokens: 42 } });
  if (!omitStop) out += ev("message_stop", {});
  return out;
}

/** A streaming Response for a message (as the real API returns with "stream": true). */
export function sseResponse(msg, opts = {}) {
  const text = sseText(msg, opts), enc = new TextEncoder(), bytes = enc.encode(text);
  const piece = opts.bytes || 53; // network reads that cut through events and UTF-8 characters
  let i = 0;
  const body = new ReadableStream({ pull(c) { if (i >= bytes.length) return c.close(); c.enqueue(bytes.slice(i, i + piece)); i += piece; } });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream", "request-id": "req_test" } });
}
