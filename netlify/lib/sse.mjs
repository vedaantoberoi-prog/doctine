/**
 * Doctine · incremental server-sent-events reader, shared by the Anthropic streaming adapter (netlify/lib/stream.mjs),
 * the latency tool (tools/latency.mjs) and the tests. The browser has its own copy in public/index.html (sseReader).
 *
 * A network read is NOT an event: bytes arrive in arbitrary pieces, a UTF-8 character can be split across two reads,
 * and an event ends only at a blank line. So bytes go through one TextDecoder in streaming mode, text is kept until a
 * blank line completes an event, and "\r\n", "\r" and "\n" line endings are all accepted (the SSE specification).
 *
 *   const r = sseReader(); for (const ev of r.push(bytes)) …; for (const ev of r.end()) …
 *   ev = { event: "message" | <name>, data: "<data lines joined by \n>", id? }
 */
export function sseReader({ maxEventBytes = 1_000_000 } = {}) {
  // Cheap on purpose: Cloudflare's free plan allows about 10 ms of CPU per request and an answer is ~1,000 events.
  // Line endings are normalised once per read, events are found with indexOf, and the buffer is sliced once per read.
  const dec = new TextDecoder("utf-8", { fatal: false }); // a malformed byte becomes U+FFFD rather than breaking the stream
  let buf = "";
  const parse = (block) => {
    let event = "message", id, data = null;
    let start = 0;
    while (start <= block.length) {
      let end = block.indexOf("\n", start); if (end < 0) end = block.length;
      const line = block.slice(start, end); start = end + 1;
      if (!line || line.charCodeAt(0) === 58 /* ":" */) continue; // comment / keep-alive
      const i = line.indexOf(":");
      const field = i < 0 ? line : line.slice(0, i);
      let value = i < 0 ? "" : line.slice(i + 1);
      if (value.charCodeAt(0) === 32) value = value.slice(1);
      if (field === "event") event = value || "message";
      else if (field === "data") data = data === null ? value : data + "\n" + value;
      else if (field === "id") id = value;
    }
    return data !== null ? { event, data, ...(id !== undefined ? { id } : {}) } : null;
  };
  const drain = (final) => {
    const out = [];
    let pos = 0;
    for (;;) {
      const k = buf.indexOf("\n\n", pos);
      if (k < 0) break;
      const ev = parse(buf.slice(pos, k));
      if (ev) out.push(ev);
      pos = k + 2;
    }
    if (pos) buf = buf.slice(pos);
    if (buf.length > maxEventBytes) throw new Error("sse_event_too_large");
    if (final) buf = ""; // an incomplete trailing event is dropped, never half-used
    return out;
  };
  let cr = false; // a "\r" at the end of the last read may be the first half of "\r\n"
  const add = (text) => {
    if (cr) { text = "\r" + text; cr = false; }
    if (text.indexOf("\r") >= 0) {
      if (text.charCodeAt(text.length - 1) === 13) { cr = true; text = text.slice(0, -1); }
      text = text.replace(/\r\n?/g, "\n");
    }
    buf += text;
  };
  return {
    push(chunk) { add(typeof chunk === "string" ? chunk : dec.decode(chunk, { stream: true })); return drain(false); },
    end() { add(dec.decode()); if (cr) { buf += "\n"; cr = false; } return drain(true); },
    get pending() { return buf.length; },
  };
}

/** One SSE frame. The data is JSON on a single line (JSON.stringify never emits a raw line break), ended by a blank line. */
export const sseFrame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
