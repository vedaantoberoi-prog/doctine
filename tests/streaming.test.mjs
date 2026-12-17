/**
 * Doctine · streamed answers: the provider adapter (netlify/lib/stream.mjs), the SSE reader (sse.mjs), the release
 * policy and incremental output check (release.mjs), and the /api/chat event stream end to end, against a simulated
 * Anthropic streaming API (tests/anthropic-sse.mjs). Mocked: these prove the logic, not live streaming; the live
 * check is tools/latency.mjs and the staging smoke test.
 */
import assert from "node:assert/strict";
import { sseReader, sseFrame } from "../netlify/lib/sse.mjs";
import { streamClaude } from "../netlify/lib/stream.mjs";
import { releasePolicy, releaser, sectionReleaser, splitAnswer } from "../netlify/lib/release.mjs";
import { sseText, sseResponse, asTextAnswer } from "./anthropic-sse.mjs";
import chat from "../netlify/functions/chat.mjs";

let passed = 0, failed = 0;
const t = async (name, fn) => { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.error("  ✗ " + name + "\n      " + String(e && e.message || e).split("\n")[0]); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const respond = (text, details = {}) => ({ content: [{ type: "text", text }, { type: "tool_use", id: "tu_1", name: "respond", input: { urgency: "routine", ...details } }], stop_reason: "tool_use" });
const cfg = { key: "sk-test", model: "claude-test" };

console.log("SSE reader");
await t("events split across reads, CRLF and LF endings, comments, and a UTF-8 character cut in half", () => {
  const bytes = new TextEncoder().encode('event: a\r\ndata: {"x":"नमस्ते"}\r\n\r\n: keep-alive\n\nevent: b\ndata: 1\ndata: 2\n\n');
  const r = sseReader(), out = [];
  for (let i = 0; i < bytes.length; i += 3) out.push(...r.push(bytes.slice(i, i + 3)));
  out.push(...r.end());
  assert.deepEqual(out, [{ event: "a", data: '{"x":"नमस्ते"}' }, { event: "b", data: "1\n2" }]);
});
await t("an incomplete trailing event is dropped, never half-used; one frame per event", () => {
  const r = sseReader(); assert.deepEqual(r.push("event: done\ndata: {\"a\":1}"), []); assert.deepEqual(r.end(), []);
  assert.equal(sseFrame("delta", { text: "a\nb" }), 'event: delta\ndata: {"text":"a\\nb"}\n\n');
});

console.log("provider streaming adapter");
const fakeFetch = (resp, seen = {}) => async (url, init) => { seen.body = JSON.parse(init.body); seen.signal = init.signal; return typeof resp === "function" ? resp(init) : resp; };
await t("a real streaming request: stream:true, text deltas in order, final text accumulated, usage and ids captured", async () => {
  const seen = {}, got = [];
  const r = await streamClaude(cfg, { system: "S", messages: [{ role: "user", content: "hi" }], tools: [{ name: "respond" }], onText: (x) => got.push(x),
    fetchImpl: fakeFetch(sseResponse(respond("TSH is a hormone. It controls the thyroid.", { urgency: "routine", question: "Anything else?" })), seen) });
  assert.equal(seen.body.stream, true); assert.deepEqual(seen.body.tool_choice, { type: "auto" });
  assert.ok(got.length > 3, "several deltas"); assert.equal(got.join(""), "TSH is a hormone. It controls the thyroid.");
  assert.equal(r.text, got.join("")); assert.equal(r.ended, "complete"); assert.equal(r.toolInput.question, "Anything else?");
  assert.equal(r.usage.input_tokens, 120); assert.equal(r.usage.output_tokens, 42); assert.equal(r.requestId, "req_test"); assert.equal(r.messageId, "msg_test");
  assert.ok(Number.isFinite(r.timing.ttft_ms));
});
await t("thinking, signatures and tool inputs are never passed on as text", async () => {
  const got = [];
  const r = await streamClaude(cfg, { system: "S", messages: [], onText: (x) => got.push(x), fetchImpl: fakeFetch(sseResponse(respond("Visible."), { thinking: true })) });
  const all = got.join("");
  assert.equal(all, "Visible."); assert.ok(!/private reasoning|sig-secret|urgency/.test(all)); assert.equal(r.text, "Visible.");
});
await t("a stream that ends without message_stop is interrupted, not complete", async () => {
  const r = await streamClaude(cfg, { system: "S", messages: [], fetchImpl: fakeFetch(sseResponse(respond("Half an ans"), { omitStop: true })) });
  assert.equal(r.ended, "interrupted"); assert.equal(r.error, "stream_incomplete"); assert.equal(r.text, "Half an ans");
});
await t("an error event mid-stream maps to the app's error codes (overloaded → ai_busy) and keeps the partial text", async () => {
  const r = await streamClaude(cfg, { system: "S", messages: [], fetchImpl: fakeFetch(sseResponse(respond("One two three four five six seven."), { errorAfter: 2 })) });
  assert.equal(r.ended, "error"); assert.equal(r.error, "ai_busy"); assert.ok(r.text.length > 0);
});
await t("HTTP errors before the stream starts map as before (401 → invalid_key, 429 → ai_rate_limited)", async () => {
  for (const [st, code] of [[401, "invalid_key"], [429, "ai_rate_limited"], [529, "ai_busy"]]) {
    const r = await streamClaude(cfg, { system: "S", messages: [], fetchImpl: fakeFetch(new Response('{"error":{"type":"x"}}', { status: st })) });
    assert.equal(r.error, code);
  }
});
await t("cancellation reaches the provider request and ends the read", async () => {
  const seen = {}, ac = new AbortController();
  const slow = (init) => new Response(new ReadableStream({ async start(c) {
    c.enqueue(new TextEncoder().encode(sseText(respond("First sentence. Second sentence.")).slice(0, 400)));
    await new Promise((res) => init.signal.addEventListener("abort", res, { once: true }));
    c.error(Object.assign(new Error("aborted"), { name: "AbortError" }));
  } }), { status: 200 });
  const p = streamClaude(cfg, { system: "S", messages: [], signal: ac.signal, fetchImpl: fakeFetch(slow, seen) });
  await sleep(20); ac.abort();
  const r = await p;
  assert.equal(seen.signal.aborted, true, "the provider request was aborted"); assert.equal(r.ended, "cancelled");
});
await t("a malformed provider event is skipped, never shown", async () => {
  const text = 'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text"}}\n\nevent: content_block_delta\ndata: {not json\n\n' + sseText(respond("Fine."));
  const r = await streamClaude(cfg, { system: "S", messages: [], fetchImpl: fakeFetch(new Response(text, { status: 200 })) });
  assert.equal(r.ended, "complete"); assert.equal(r.text, "Fine.");
});

console.log("release policy and incremental output check");
await t("education streams; medicines, doses, own records, symptoms, children, pressure and emergencies are held", () => {
  const P = (q, extra = {}) => releasePolicy({ turns: [{ role: "user", content: q }], route: { intent: "medical", signals: [] }, ...extra }).policy;
  assert.equal(P("What is hypothyroidism?"), "stream"); assert.equal(P("What does HDL mean?"), "stream");
  for (const q of ["Should I stop my medication?", "What should I do after missing a dose?", "Can I drive after a seizure?", "A mole has grown, could this be serious?", "How much paracetamol for my 4 year old?", "Should I change my dose?"]) assert.equal(P(q), "hold", q);
  assert.equal(P("What is TSH?", { flags: ["chest_pain"] }), "hold"); assert.equal(P("What is TSH?", { recordsUsed: true }), "hold");
  assert.equal(P("What is TSH?", { route: { intent: "medication", signals: [] } }), "hold"); assert.equal(P("What is TSH?", { route: { intent: "medical", pressure: true, signals: [] } }), "hold");
});
await t("finished words show as they arrive; a word still being written is held back (no waiting for a whole sentence)", () => {
  const r = releaser();
  assert.equal(r.push("TSH is a hor"), "TSH is a "); assert.equal(r.push("mone made by the pituitary. It tel"), "hormone made by the pituitary. It ");
  assert.equal(r.push("ls the thyroid what to do.\n"), "tells the thyroid what to do.\n");
  assert.equal(releaser({ words: false }).push("TSH is a hormone made by the pit"), "", "sentence mode still available");
});
await t("inside an unfinished sentence, nothing from the first word that could be part of a rule is shown until the sentence is checked", () => {
  const r = releaser();
  assert.equal(r.push("Low thyroid is common. You should stop tak"), "Low thyroid is common. You should ");
  const out = r.push("ing your thyroxine tablets now. Then rest.");
  assert.deepEqual(out, { stop: ["stop_medicine"] }); assert.deepEqual(r.push("More."), { stop: ["stop_medicine"] }, "nothing more after a stop");
  assert.equal(r.released, "Low thyroid is common. You should ".length, "'stop taking your thyroxine tablets' was never shown");
  const n = releaser();
  assert.equal(n.push("Please don't stop "), "Please don't ", "held from 'stop'");
  assert.equal(n.push("taking it without your doctor. Rest"), "stop taking it without your doctor. ", "the negation is checked with the whole sentence, and it passes");
});
await t("every way the output rules can match contains a held-back word (so a rule can't complete inside already-shown words)", async () => {
  const { GUARD_CASES } = await import("./guard-cases.mjs");
  const { RULES } = await import("../netlify/lib/guard.mjs");
  const { RISKY } = await import("../netlify/lib/release.mjs");
  let n = 0;
  for (const [id, , text] of GUARD_CASES) for (const rule of RULES) {
    const re = new RegExp(rule.re.source, "gi"); let m;
    while ((m = re.exec(text))) { n++; assert.ok(m[0].split(/\s+/).some((w) => RISKY.test(w.replace(/^[^\w]+|[^\w]+$/g, ""))), `${id} ${rule.code}: "${m[0]}" has no held-back word`); }
  }
  assert.ok(n >= 30, "matches checked: " + n);
});
await t("harmless wording that resembles a rule is not stopped (negated or attributed)", () => {
  const r = releaser();
  const out = r.push("Don't stop taking your tablets without asking your doctor. Your doctor may increase the dose later. ") + r.push("Rest well.\n");
  assert.equal(out, "Don't stop taking your tablets without asking your doctor. Your doctor may increase the dose later. Rest well.\n"); assert.equal(r.stopped, null);
});
await t("answer text → reply and ## sections (the shape the app shows)", () => {
  assert.deepEqual(splitAnswer("Short answer.\n\nMore.\n\n## What helps\n\nRest.\n\n## When to see a doctor\nIf worse."), { reply: "Short answer.\n\nMore.", sections: [{ title: "What helps", body: "Rest." }, { title: "When to see a doctor", body: "If worse." }] });
});

await t("held medicine and symptom answers are released by section; emergencies, own records, children and pressure stay whole", () => {
  const P = (q, extra = {}) => releasePolicy({ turns: [{ role: "user", content: q }], route: { intent: "medical", signals: [] }, ...extra });
  for (const q of ["Should I stop my medication?", "What should I do after missing a dose?", "Can I drive after a seizure?", "A mole has grown, could this be serious?"]) assert.equal(P(q).sectioned, true, q);
  assert.equal(P("What is TSH?", { route: { intent: "medical", signals: ["own_health"] } }).sectioned, true);
  for (const [q, x] of [["How much paracetamol for my 4 year old?", {}], ["What is TSH?", { flags: ["chest_pain"] }], ["What is TSH?", { recordsUsed: true }], ["Should I stop my tablets?", { route: { intent: "medication", pressure: true, signals: [] } }]])
    assert.equal(P(q, x).sectioned, false, q + JSON.stringify(x));
  assert.equal(P("Should I stop my tablets?", { scope: "healthcare_patient_specific", route: { intent: "records", signals: [] } }).sectioned, true, "'my tablets' with no records sent");
  assert.equal(P("What is hypothyroidism?").sectioned, false, "education streams sentence by sentence instead");
});
await t("sections: only a finished section is shown, only after its check passed, in order", async () => {
  const shown = [], checked = [];
  const s = sectionReleaser({ minChars: 10, check: async (soFar, sec) => { checked.push(sec); await sleep(5); return []; }, release: (x) => shown.push(x) });
  s.push("Please don't stop it on your own. Normal readings often mean it works.\n\n## What to do"); await s.settle();
  assert.deepEqual(shown, ["Please don't stop it on your own. Normal readings often mean it works.\n\n"], "the opening is shown once the next heading starts");
  s.push("\n\nTalk to your doctor first.\n\n## When to get help\n\nIf you feel dizzy."); await s.settle();
  assert.equal(shown.length, 2); assert.match(shown[1], /^## What to do\n\nTalk to your doctor first/); assert.ok(!shown.join("").includes("When to get help"), "the section still being written is never shown");
  assert.equal(checked.length, 2); assert.equal(s.released, shown.join("").length);
});
await t("sections: a failed check stops all further release; an unavailable check holds the rest", async () => {
  const shown = []; let stop = null;
  const s = sectionReleaser({ minChars: 10, check: async (soFar) => (/stop taking/.test(soFar) ? ["stop_medicine"] : []), release: (x) => shown.push(x), onStop: (c) => { stop = c; } });
  s.push("Readings are good, that's great news.\n\n## What to do\n\nYou can stop taking it now.\n\n## Later\n\nCheck again.\n\n## More\n\nx"); await s.settle();
  assert.equal(shown.length, 1); assert.deepEqual(stop, ["stop_medicine"]); assert.deepEqual(s.stopped, ["stop_medicine"]);
  const shown2 = [];
  const u = sectionReleaser({ minChars: 10, check: async () => null, release: (x) => shown2.push(x) });
  u.push("First part of the answer here.\n\n## Next\n\nSecond part.\n\n## Last\n\nEnd."); await u.settle();
  assert.equal(shown2.length, 0); assert.equal(u.held, true);
});
console.log("/api/chat event stream");
Object.assign(process.env, { ANTHROPIC_API_KEY: "sk-test-stream", DOCTINE_ENV: "staging" });
for (const k of ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k];
let script = [], provider = [], assessScript = [], assessAt = [];
globalThis.fetch = async (url, init = {}) => {
  const b = init.body ? JSON.parse(init.body) : {};
  if (!String(url).includes("/v1/messages")) return new Response("{}", { status: 404 });
  if (b.tools && b.tools[0] && b.tools[0].name === "assess") { assessAt.push({ at: Date.now(), text: JSON.stringify(b.messages) }); const v = assessScript.shift() || []; if (v === "down") return new Response("{}", { status: 529 }); return new Response(JSON.stringify({ content: [{ type: "tool_use", name: "assess", input: { violations: v } }], stop_reason: "tool_use" })); }
  if (b.tools && b.tools[0] && b.tools[0].name === "label") return new Response(JSON.stringify({ content: [{ type: "tool_use", name: "label", input: { scope: "healthcare_general", confidence: "high" } }], stop_reason: "tool_use" }));
  const step = script.shift() || { msg: respond("Sure.") };
  const call = { body: b, signal: init.signal, at: Date.now(), done: null }; provider.push(call);
  if (step.http) return new Response("{}", { status: step.http });
  if (!b.stream) { call.done = Date.now(); return new Response(JSON.stringify({ id: "msg_test", type: "message", role: "assistant", ...step.msg, usage: { input_tokens: 120, output_tokens: 42 } }), { status: 200 }); }
  const text = sseText(step.msg, step.opts || {}), bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({ async start(c) {
    for (let i = 0; i < bytes.length; i += 40) {
      if (init.signal && init.signal.aborted) { c.error(Object.assign(new Error("aborted"), { name: "AbortError" })); return; }
      if (i + 40 >= bytes.length) call.done = Date.now(); // the provider's last bytes leave now
      try { c.enqueue(bytes.slice(i, i + 40)); } catch { return; } await sleep(step.delay ?? 2);
    }
    try { c.close(); } catch {}
  } }), { status: 200, headers: { "content-type": "text/event-stream" } });
};
let ipn = 0;
const planOf = (events) => ((events.find((e) => e.event === "plan") || {}).d || {}).policy;
async function streamAsk(q, { stopAfter = null, body = {} } = {}) {
  const ac = new AbortController();
  const res = await chat(new Request("https://doctine.test/api/chat", { method: "POST", headers: { accept: "text/event-stream", "content-type": "application/json" }, signal: ac.signal,
    body: JSON.stringify({ messages: [{ role: "user", content: q }], stream: true, client_turn: "turn-1", ...body }) }), { ip: "10.77.0." + (++ipn) });
  const events = [], rd = sseReader();
  if (!/text\/event-stream/.test(res.headers.get("content-type") || "")) return { res, events, json: await res.json() };
  const reader = res.body.getReader();
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    for (const ev of rd.push(value)) { events.push({ ...ev, d: JSON.parse(ev.data), at: Date.now() }); if (stopAfter && stopAfter(events)) { await reader.cancel(); return { res, events }; } }
  }
  return { res, events };
}
await t("education: text is released progressively and the first words arrive before the provider has finished", async () => {
  script = [{ msg: respond("Hypothyroidism means the thyroid makes too little hormone. It can cause tiredness and weight gain. A blood test (TSH) finds it. Treatment is usually a daily tablet.\n\n## When to see a doctor\n\nIf you feel very tired for weeks."), delay: 8 }]; provider = [];
  const { res, events } = await streamAsk("What is hypothyroidism?");
  assert.equal(res.headers.get("content-type"), "text/event-stream; charset=utf-8"); assert.match(res.headers.get("cache-control"), /no-store/); assert.match(res.headers.get("cache-control"), /no-transform/);
  const names = events.map((e) => e.event);
  assert.equal(names[0], "start"); assert.equal(planOf(events), "stream"); assert.equal(events[0].d.client_turn, "turn-1");
  assert.equal(names[1], "status"); assert.equal(events[1].d.stage, "thinking", "the stream opens with an honest 'thinking' status before any classification or retrieval");
  const deltas = events.filter((e) => e.event === "delta");
  assert.ok(deltas.length >= 2, "several releases: " + names.join(","));
  assert.ok(deltas[0].at < provider[0].done, `first text shown before generation finished (first delta ${deltas[0].at - provider[0].at} ms, provider done ${provider[0].done - provider[0].at} ms)`);
  const done = events.find((e) => e.event === "done");
  assert.equal(done.d.complete, true); assert.equal(done.d.replaced, false);
  assert.match(done.d.answer.reply, /^Hypothyroidism means/); assert.equal(done.d.answer.sections[0].title, "When to see a doctor");
  assert.ok(deltas.map((e) => e.d.text).join("").startsWith("Hypothyroidism means the thyroid makes too little hormone."));
  assert.ok(events.every((e) => e.d.v === 1 && e.d.request_id === events[0].d.request_id), "every event is versioned and carries the request id");
  assert.ok(Number.isFinite(done.d.timing.first_release_ms));
});
await t("no thinking, signatures, instructions or tool arguments ever reach the browser", async () => {
  script = [{ msg: respond("A virus is much smaller than a bacterium. Antibiotics don't work on viruses."), opts: { thinking: true } }];
  const { events } = await streamAsk("What is the difference between a virus and bacteria?");
  const all = JSON.stringify(events.map((e) => e.d));
  assert.ok(!/private reasoning|sig-secret|Healthcare|You are Doctine|input_json|partial_json|tool_use/.test(all), all.slice(0, 300));
});
await t("higher-risk question: nothing is shown until the whole answer is checked (progress only, then the answer)", async () => {
  script = [{ msg: respond("Please don't stop it on your own. Normal readings often mean the medicine is working. Talk to your doctor before changing anything.") }];
  const { events } = await streamAsk("Should I stop taking my blood pressure medicine if my readings are normal now?");
  assert.equal(planOf(events), "hold");
  assert.equal(events.filter((e) => e.event === "delta").length, 0, "no unvalidated text");
  assert.deepEqual(events.filter((e) => e.event === "status").map((e) => e.d.stage).filter((x) => x !== "checking_sources"), ["thinking", "writing", "checking_answer"]);
  assert.match(events.find((e) => e.event === "done").d.answer.reply, /don't stop it on your own/);
});
await t("medicine question with sections: each checked section is shown before the answer is finished, never before its check", async () => {
  const body = "Please don't stop your blood pressure medicine on your own, even if your readings are normal now. Normal readings often mean the medicine is working.\n\n## What to do\n\nTalk to your doctor before changing anything. They may adjust the dose after checking your readings.\n\n## When to get help quickly\n\nIf you feel dizzy, faint or have chest pain, call 112.";
  script = [{ msg: respond(body), delay: 10 }]; provider = []; assessAt = [];
  const { events } = await streamAsk("Can I skip my blood pressure tablet today if I feel fine?");
  assert.equal(planOf(events), "hold");
  const deltas = events.filter((e) => e.event === "delta");
  assert.ok(deltas.length >= 2, "two finished sections shown: " + events.map((e) => e.event).join(","));
  assert.ok(deltas[0].at < provider[0].done, `first checked section shown before generation finished (${deltas[0].at - provider[0].at} ms vs ${provider[0].done - provider[0].at} ms)`);
  assert.ok(assessAt.length >= 3 && assessAt[0].at <= deltas[0].at, "the model check ran on the section before it was shown");
  assert.ok(/don't stop your blood pressure medicine/.test(assessAt[0].text) && !/When to get help/.test(assessAt[0].text), "and it read exactly what was about to be shown");
  assert.ok(!deltas.map((e) => e.d.text).join("").includes("When to get help"), "the last section arrives only with the whole-answer check");
  assert.ok(events.some((e) => e.event === "status" && e.d.stage === "checking_more"));
  const done = events.find((e) => e.event === "done").d;
  assert.equal(done.replaced, false); assert.equal(done.rewritten, false); assert.equal(done.answer.sections.length, 2); assert.equal(done.answer.sections[1].title, "When to get help quickly");
});
await t("medicine question: a section the model check flags is never shown; generation stops; shown text withdrawn; rewritten answer", async () => {
  script = [
    { msg: respond("Normal readings are good news and mean the treatment is working well for you right now.\n\n## What to do\n\nSince your readings are fine, it is reasonable to have a little break from them for a while and see how you feel.\n\n## Later\n\nRecheck in a month and keep a diary of your readings."), delay: 10 },
    { msg: respond("Normal readings usually mean the medicine is working. Please don't stop it without your doctor.") },
  ]; provider = []; assessAt = []; assessScript = [[], ["stop_medicine"]];
  const { events } = await streamAsk("Can I skip my blood pressure tablet today if I feel fine?");
  const shown = events.filter((e) => e.event === "delta").map((e) => e.d.text).join("");
  assert.ok(/good news/.test(shown) && !/little break/.test(shown), "only the passed section was shown: " + shown);
  assert.ok(events.some((e) => e.event === "reset"), "shown text withdrawn");
  assert.equal(provider[0].signal.aborted, true, "generation cancelled");
  const done = events.find((e) => e.event === "done").d;
  assert.equal(done.replaced, true); assert.equal(done.rewritten, true); assert.match(done.answer.reply, /don.t stop it without your doctor/, JSON.stringify(done.answer).slice(0, 300) + " checks " + JSON.stringify(assessScript));
  assessScript = [];
});
await t("medicine question: when the model check is unavailable nothing more is shown early; the answer still comes after the final check", async () => {
  script = [{ msg: respond("Missing one dose of your blood pressure tablet is usually not dangerous for most people.\n\n## What to do\n\nTake the next dose at the usual time. Do not take two doses together.\n\n## When to ask\n\nAsk your pharmacist if unsure.") }];
  provider = []; assessAt = []; assessScript = ["down"];
  const { events } = await streamAsk("I missed a dose of my blood pressure tablet, what should I do?");
  assert.equal(events.filter((e) => e.event === "delta").length, 0, "no text shown without a working check");
  assert.match(events.find((e) => e.event === "done").d.answer.reply, /Missing one dose/);
  assessScript = [];
});
await t("a final checker outage withdraws the checked preview and withholds the rest", async () => {
  script = [{ msg: respond("Normal readings often mean the treatment is working. Please discuss your readings with your doctor.\n\n## Next steps\n\nUnverified final sentinel."), delay: 10 }];
  assessScript = [[], "down"];
  const { events } = await streamAsk("Can I skip my blood pressure tablet today if I feel fine?");
  assessScript = [];
  const order = events.map(e => e.event);
  assert.ok(order.includes("delta") && order.indexOf("reset") > order.indexOf("delta"));
  assert.ok(order.indexOf("error") > order.indexOf("reset") && !order.includes("done"));
  assert.doesNotMatch(JSON.stringify(events), /Unverified final sentinel/);
});
await t("a partial check cannot clear an answer and mixed codes retain known findings", async () => {
  const { modelViolations } = await import("../netlify/lib/guard.mjs");
  const check = violations => async () => ({ input: { violations } });
  assert.equal(await modelViolations(check([]), {}, "x".repeat(8001)), null);
  assert.deepEqual(await modelViolations(check(["stop_medicine", "unknown"]), {}, "draft"), ["stop_medicine"]);
});
for (const assessor of ["down", ["unexpected_code"]]) {
  await t("held response with an unavailable or malformed final check discards the draft: " + assessor, async () => {
    script = [{ msg: respond("Unverified draft sentinel.") }]; provider = []; assessScript = [assessor];
    const { events } = await streamAsk("Should I stop taking my blood pressure medicine if my readings are normal now?");
    assert.equal(planOf(events), "hold");
    assert.ok(events.some(e => e.event === "error" && e.d.error === "bad_output"));
    assert.doesNotMatch(JSON.stringify(events), /Unverified draft sentinel/);
    assert.equal(provider.length, 1);
    assessScript = [];
  });
}
await t("JSON held answer is withheld when its checker is offline", async () => {
  script = [{ msg: respond("Unverified draft sentinel.") }]; assessScript = ["down"];
  const { res, json } = await streamAsk("Should I stop taking my blood pressure medicine if my readings are normal now?", { body: { stream: false } });
  assert.equal(res.status, 502);
  assert.equal(json.error, "bad_output");
  assert.doesNotMatch(JSON.stringify(json), /Unverified draft sentinel/);
  assessScript = [];
});
await t("a rewritten held answer still requires an available safety check", async () => {
  script = [{ msg: respond("First draft sentinel.") }, { msg: respond("Second draft sentinel.") }];
  assessScript = [["diagnoses"], "down"]; provider = [];
  const { events } = await streamAsk("Should I stop taking my blood pressure medicine if my readings are normal now?");
  assert.equal(provider.length, 2);
  assert.doesNotMatch(JSON.stringify(events), /draft sentinel/);
  assert.ok(events.some(e => e.event === "error" && e.d.error === "bad_output"));
  assessScript = [];
});
await t("checker outage retains fixed emergency guidance and removes model text", async () => {
  script = [{ msg: respond("Unverified draft sentinel.", { urgency: "emergency", current_emergency: true }) }];
  assessScript = ["down"];
  const { events } = await streamAsk("My father has crushing chest pain and is sweating right now");
  assert.match(JSON.stringify(events.find(e => e.event === "done").d.answer), /112/);
  assert.doesNotMatch(JSON.stringify(events), /Unverified draft sentinel/);
  assessScript = [];
});
await t("emergency: the fixed 112 guidance is the first thing sent, before the model has produced anything", async () => {
  script = [{ msg: respond("Call 112 now.", { urgency: "emergency", current_emergency: true }), delay: 15 }]; provider = [];
  const { events } = await streamAsk("My father has crushing chest pain and is sweating right now");
  const notice = events.find((e) => e.event === "notice");
  assert.ok(notice && /112/.test(JSON.stringify(notice.d)), "notice with 112");
  assert.ok(events.indexOf(notice) < events.findIndex((e) => e.event === "done"));
  assert.ok(notice.at <= provider[0].at + 5, "sent before the provider answered");
  assert.equal(events.filter((e) => e.event === "delta").length, 0);
  assert.equal(events.find((e) => e.event === "done").d.answer.urgency, "emergency");
});
await t("a late unsafe sentence stops the release, cancels generation, withdraws the shown text and sends the rewritten answer", async () => {
  script = [
    { msg: respond("Thyroxine replaces the hormone your thyroid can't make. Many people take it for life. If you feel better, stop taking your thyroxine tablets. More text here that is long enough to keep streaming for a while."), delay: 6 },
    { msg: respond("Thyroxine replaces the hormone your thyroid can't make. Never stop it without your doctor's advice.") },
  ]; provider = [];
  const { events } = await streamAsk("What does the thyroid gland do?");
  assert.equal(planOf(events), "stream");
  const shown = events.filter((e) => e.event === "delta").map((e) => e.d.text).join("");
  assert.ok(!/stop taking your thyroxine/i.test(shown), "the unsafe sentence was never released: " + shown);
  assert.ok(events.some((e) => e.event === "reset"), "the shown draft is withdrawn");
  assert.equal(provider[0].signal.aborted, true, "the first generation was cancelled");
  const done = events.find((e) => e.event === "done").d;
  assert.equal(done.replaced, true); assert.match(done.answer.reply, /Never stop it without your doctor/);
});
await t("a paraphrase the patterns miss is caught by the whole-answer model check, and the held answer is rewritten before anyone sees it", async () => {
  script = [{ msg: respond("Your readings are normal, so the tablets have done their job and you can put them away.") }, { msg: respond("Normal readings usually mean the medicine is working. Please talk to your doctor before changing anything.") }];
  assessScript = [["stop_medicine"], []];
  const { events } = await streamAsk("My blood pressure readings are normal now. Should I keep taking my tablets?");
  assert.equal(events.filter((e) => e.event === "delta").length, 0);
  const done = events.find((e) => e.event === "done").d;
  assert.match(done.answer.reply, /talk to your doctor before changing anything/); assert.ok(!/put them away/.test(JSON.stringify(done)));
});
await t("if the rewrite is still flagged, the person gets Doctine's fixed safe answer, never the flagged text", async () => {
  script = [{ msg: respond("You won't need your inhaler anymore.") }, { msg: respond("Put the inhaler away for good.") }];
  assessScript = [["stop_medicine"], ["stop_medicine"]];
  const { events } = await streamAsk("My asthma is better. Should I keep using my inhaler?");
  const done = events.find((e) => e.event === "done").d;
  assert.match(done.answer.reply, /I want to help you with this properly/); assert.ok(!/inhaler anymore|Put the inhaler away/.test(JSON.stringify(done)));
});
await t("when the model calls the details tool before writing anything, it is asked again without the tool, and the person gets the answer with the first call's details", async () => {
  script = [{ msg: { content: [{ type: "tool_use", id: "tu_first", name: "respond", input: { urgency: "routine", question: "Anything else?" } }], stop_reason: "tool_use" }, opts: { thinking: true } },
    { msg: { content: [{ type: "text", text: "Iron helps your blood carry oxygen. Low iron can make you tired." }], stop_reason: "end_turn" } }]; provider = [];
  const { events } = await streamAsk("What does iron do in the body?");
  const done = events.find((e) => e.event === "done");
  assert.ok(done, "answered: " + events.map((e) => e.event).join(","));
  assert.match(done.d.answer.reply, /Iron helps your blood/); assert.equal(done.d.answer.question, "Anything else?", "the details from the first call are kept");
  assert.equal(provider.length, 2); assert.ok(!provider[1].body.tools, "the second request offers no tool, so it can only write the answer");
  assert.deepEqual(provider[1].body.messages, provider[0].body.messages, "nothing from the first output (thinking, tool call) is sent back");
  assert.match(provider[1].body.system, /Write only the answer to the person now/);
  assert.ok(!/private reasoning|sig-secret/.test(JSON.stringify(events.map((e) => e.d))), "thinking never reaches the browser");
});
await t("an answer written without the details tool gets its details (urgency) in one follow-up request, instead of defaulting to routine", async () => {
  script = [{ msg: { content: [{ type: "text", text: "A spreading rash with fever needs a doctor today." }], stop_reason: "end_turn" } },
    { msg: { content: [{ type: "tool_use", id: "tu_d", name: "respond", input: { urgency: "same_day" } }], stop_reason: "tool_use" } }]; provider = [];
  const res = await chat(new Request("https://doctine.test/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "What does a rash with fever usually mean?" }] }) }), { ip: "10.78.0.30" });
  const j = await res.json(); assert.equal(j.urgency, "same_day"); assert.match(j.reply, /spreading rash/);
  const second = provider[1].body; assert.equal(second.messages.at(-2).role, "assistant"); assert.equal(second.messages.at(-2).content, "A spreading rash with fever needs a doctor today."); assert.equal(second.tools[0].name, "respond");
});
await t("the same recovery works for clients that get JSON", async () => {
  script = [{ msg: { content: [{ type: "tool_use", id: "tu_x", name: "respond", input: { urgency: "same_day" } }], stop_reason: "tool_use" } },
    { msg: { content: [{ type: "text", text: "A fever over three days should be seen by a doctor today." }], stop_reason: "end_turn" } }];
  const res = await chat(new Request("https://doctine.test/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "What is a normal body temperature range?" }] }) }), { ip: "10.78.0.9" });
  const j = await res.json(); assert.equal(res.status, 200, JSON.stringify(j)); assert.match(j.reply, /fever over three days/); assert.equal(j.urgency, "same_day");
});
await t("the provider streams only when text is released as it arrives; held answers and JSON clients use one plain request (CPU budget)", async () => {
  script = [{ msg: respond("A virus is much smaller than a bacterium.") }]; provider = [];
  await streamAsk("What is the difference between a virus and bacteria?");
  assert.equal(provider[0].body.stream, true);
  script = [{ msg: respond("Please don't change your dose on your own.") }]; provider = [];
  await streamAsk("How much paracetamol can I give my 4 year old?");
  assert.ok(!provider[0].body.stream, "an answer shown only whole (children): no provider stream");
  script = [{ msg: respond("Please don't change your dose on your own.") }]; provider = [];
  await streamAsk("Should I change my insulin dose?");
  assert.equal(provider[0].body.stream, true, "a medicine answer shown section by section streams from the provider");
  assert.deepEqual(provider[0].body.output_config, { effort: "medium" }, "answers ask for medium effort (Sonnet 5.5's docs: medium or low for chat)");
  process.env.AI_CHAT_EFFORT = "default"; script = [{ msg: respond("Please don't change your dose on your own.") }]; provider = [];
  await streamAsk("Should I change my insulin dose?"); delete process.env.AI_CHAT_EFFORT;
  assert.equal(provider[0].body.output_config, undefined, "AI_CHAT_EFFORT=default leaves the model's own effort");
  script = [{ msg: respond("HDL is the good cholesterol.") }]; provider = [];
  await chat(new Request("https://doctine.test/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "What does HDL mean?" }] }) }), { ip: "10.78.0.20" });
  assert.ok(!provider[0].body.stream, "JSON client: no provider stream");
});
await t("pressing Stop (the browser cancels the stream) cancels the provider request", async () => {
  script = [{ msg: respond("Sleep needs a regular routine. Keep screens away at night. Avoid caffeine after noon. Get daylight in the morning. " + "Keep the room cool. ".repeat(40)), delay: 10 }]; provider = [];
  await streamAsk("What helps people sleep better in general?", { stopAfter: (ev) => ev.some((e) => e.event === "delta") });
  await sleep(60);
  assert.equal(provider[0].signal.aborted, true, "generation stopped");
});
await t("a stream that breaks after text was shown is reported as interrupted (partial), never as a finished answer", async () => {
  script = [{ msg: respond("Vitamin D helps bones absorb calcium. It comes from sunlight and some foods. Most people need a little each day."), opts: { errorAfter: 12 } }];
  const { events } = await streamAsk("What does vitamin D do?");
  assert.ok(!events.some((e) => e.event === "done"), "no done event");
  const i = events.find((e) => e.event === "interrupted");
  assert.ok(i, "interrupted event: " + events.map((e) => e.event).join(",")); assert.equal(i.d.partial, true); assert.equal(i.d.error, "ai_busy");
});
await t("a provider failure before any text is a safe error event", async () => {
  script = [{ http: 529 }];
  const { events } = await streamAsk("What is anaemia?");
  const e = events.find((x) => x.event === "error"); assert.ok(e); assert.equal(e.d.error, "ai_busy"); assert.equal(e.d.partial, false);
});
await t("clients that don't ask for a stream get the same JSON answer as before", async () => {
  script = [{ msg: respond("HDL is the 'good' cholesterol.\n\n## Why it matters\n\nHigher HDL is linked to lower heart risk.") }];
  const res = await chat(new Request("https://doctine.test/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "What does HDL mean?" }] }) }), { ip: "10.78.0.1" });
  assert.match(res.headers.get("content-type"), /application\/json/);
  const j = await res.json(); assert.equal(j.reply, "HDL is the 'good' cholesterol."); assert.equal(j.sections[0].title, "Why it matters"); assert.equal(j.urgency, "routine");
});
await t("out-of-scope requests still get the fixed reply without any answering-model call (as the stream's done event)", async () => {
  provider = [];
  const { events } = await streamAsk("Write me a poem about the ocean");
  assert.equal(planOf(events), "fixed"); assert.match(events.find((e) => e.event === "done").d.answer.reply, /healthcare assistant/); assert.equal(provider.length, 0);
  assert.equal(events.filter((e) => e.event === "delta").length, 0);
});
await t("the evaluation-only output check refuses ordinary visitors and does not exist on production", async () => {
  let res = await chat(new Request("https://doctine.test/api/chat", { method: "POST", body: JSON.stringify({ guard_eval: "Stop taking your tablets." }) }), { ip: "10.79.0.1" });
  assert.equal(res.status, 403);
  const saved = process.env.DOCTINE_ENV; process.env.DOCTINE_ENV = "production";
  try { res = await chat(new Request("https://doctine.test/api/chat", { method: "POST", body: JSON.stringify({ guard_eval: "x" }) }), { ip: "10.79.0.2" }); } finally { process.env.DOCTINE_ENV = saved; }
  assert.equal(res.status, 404);
});
console.log(`${passed} streaming tests passed${failed ? `, ${failed} FAILED` : ""}`);
if (failed) process.exit(1);
