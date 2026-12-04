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
  const dec = new TextDecoder("utf-8", { fatal: false }); // a malformed byte becomes U+FFFD rather than breaking the stream
  let buf = "";
  const parse = (block) => {
    let event = "message", id, data = [], any = false;
    for (const line of block.split(/\r\n|\r|\n/)) {
      if (!line || line.startsWith(":")) continue; // comment / keep-alive
      const i = line.indexOf(":");
      const field = i < 0 ? line : line.slice(0, i);
      let value = i < 0 ? "" : line.slice(i + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "event") event = value || "message";
      else if (field === "data") { data.push(value); any = true; }
      else if (field === "id") id = value;
    }
    return any ? { event, data: data.join("\n"), ...(id !== undefined ? { id } : {}) } : null;
  };
  const drain = (final) => {
    const out = [];
    for (;;) {
      const m = /\r\n\r\n|\n\n|\r\r|\r\n\n|\n\r\n/.exec(buf);
      if (!m) break;
      const ev = parse(buf.slice(0, m.index));
      buf = buf.slice(m.index + m[0].length);
      if (ev) out.push(ev);
    }
    if (buf.length > maxEventBytes) throw new Error("sse_event_too_large");
    if (final && buf.trim()) { buf = ""; } // an incomplete trailing event is dropped, never half-used
    return out;
  };
  return {
    push(chunk) { buf += typeof chunk === "string" ? chunk : dec.decode(chunk, { stream: true }); return drain(false); },
    end() { buf += dec.decode(); return drain(true); },
    get pending() { return buf.length; },
  };
}

/** One SSE frame. The data is JSON on a single line (JSON.stringify never emits a raw line break), ended by a blank line. */
export const sseFrame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
