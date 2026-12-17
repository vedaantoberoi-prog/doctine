/**
 * Doctine · streamed answers in the browser, against the REAL /api/chat (tools/dev-server.mjs, which streams) and the
 * stand-in Anthropic API sending real server-sent events with pauses (tests/browser/mock-anthropic.mjs, /__stream).
 * Proves the page shows released text while it is still being generated, keeps one assistant message, labels stopped
 * and interrupted answers as incomplete, holds higher-risk answers until checked, shows emergency guidance first,
 * and works at phone width and on a throttled connection. Mocked provider: live streaming is measured by
 * tools/latency.mjs on staging.
 */
import { chromium } from "playwright";
const BASE = process.env.DOCTINE_BASE || "http://localhost:8888";
const MOCK = process.env.DOCTINE_MOCK_AI || "http://127.0.0.1:8790";
const out = [];
const check = (n, ok, d = "") => { out.push((ok ? "PASS " : "FAIL ") + n + (d ? "  — " + d : "")); console.log(out[out.length - 1]); };
const stream = (cfg) => fetch(MOCK + "/__stream", { method: "POST", body: JSON.stringify(cfg) });
await fetch(MOCK + "/__mode", { method: "POST", body: JSON.stringify({ status: 200 }) });
const b = await chromium.launch();

async function open(viewport) {
  const ctx = await b.newContext({ viewport });
  const pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", (e) => errs.push(e.message));
  await pg.route("**/*", (r) => (r.request().url().startsWith(BASE) ? r.continue() : r.abort()));
  await pg.goto(BASE + "/"); await pg.waitForTimeout(300);
  await pg.click("[data-auth=register]"); await pg.fill("input[name=name]", "Stream Tester"); await pg.fill("input[name=email]", `stream${Date.now()}@example.com`);
  await pg.fill("input[name=pw]", "stream-pass-123"); await pg.check("input[name=ack]"); await pg.click("#rf button.pri"); await pg.waitForTimeout(300);
  await pg.evaluate("go('chat')"); await pg.waitForTimeout(100);
  return { ctx, pg, errs };
}
const ask = async (pg, q) => { await pg.fill("#ci", q); await pg.click("#cf button.pri"); };
const liveText = (pg) => pg.evaluate("(document.getElementById('live-ans')||{}).textContent||''");
const isLive = (pg) => pg.evaluate("!!document.getElementById('live-ans')");
const waitLive = async (pg, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await isLive(pg)) return true; await pg.waitForTimeout(20); } return false; };
const waitDone = async (pg, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!(await isLive(pg)) && !(await pg.evaluate("S.typing"))) return true; await pg.waitForTimeout(50); } return false; };
const assistantCards = (pg) => pg.evaluate("S.msgs.filter(m=>m.r==='a').length");

const { ctx, pg, errs } = await open({ width: 1280, height: 900 });
await ask(pg, "How can I improve my sleep?"); await pg.waitForTimeout(150);
if (await pg.$("#aiallow")) { await stream({ delay: 120 }); await pg.click("#aiallow"); }

// 1 · progressive text
await pg.waitForTimeout(250);
check("the question appears at once and an answer area opens before any text arrives", await pg.evaluate("S.msgs.some(m=>m.r==='u'&&/improve my sleep/.test(m.t))") && await isLive(pg));
const stl = () => pg.evaluate("(document.getElementById('live-stl')||{}).textContent||''");

const samples = [];
let sawWriting = false, sawThinking = false;
for (let i = 0; i < 60 && (await isLive(pg)); i++) { samples.push((await liveText(pg)).length); const l = await stl(); if (samples.at(-1) > 0 && /Writing/.test(l)) sawWriting = true; if (samples.at(-1) === 0 && /Thinking/.test(l)) sawThinking = true; await pg.waitForTimeout(100); }
const firstText = samples.findIndex((n) => n > 0);
check("once text is arriving, the indicator says Writing (same message, no second bubble)", sawWriting && (await pg.evaluate("S.msgs.filter(m=>m.live).length")) <= 1);
check("the first answer words appear while the answer is still being generated", firstText >= 0 && samples.slice(firstText).some((n, i, a) => i > 0 && n > a[0]), samples.join(","));
check("the text grows in several steps (real streaming, not one final paint)", new Set(samples.filter((n) => n > 0)).size >= 3, samples.join(","));
await waitDone(pg);
const view = await pg.textContent("#view");
check("the finished answer stays, with its section heading rendered", /steady routine/.test(view) && /When to see a doctor/.test(view) && !(await isLive(pg)));
check("one assistant message per answer (no duplicates)", (await assistantCards(pg)) === 1);
check("a finished answer is not marked incomplete", !/This answer is incomplete/.test(view));

// 2 · Stop
await stream({ delay: 150 });
await ask(pg, "Any more tips to sleep well?");
for (let i = 0; i < 60 && !(await liveText(pg)); i++) await pg.waitForTimeout(50);
await pg.click("#stop"); await pg.waitForTimeout(300);
let v = await pg.textContent("#view");
check("Stop keeps the text received so far and labels it incomplete, not finished", /This answer is incomplete/.test(v) && /You stopped it/.test(v) && /steady routine/.test(v));
check("a stopped answer is not sent back as context next time", await pg.evaluate("S.msgs.filter(m=>m.p&&m.p.incomplete).length===1"));
await stream({ delay: 5 });
await pg.click("[data-retry]"); await waitDone(pg);
v = await pg.textContent("#view");
check("Try again replaces the incomplete answer with a complete one, without duplicates", !/This answer is incomplete/.test(v) && (await assistantCards(pg)) === 2);

// 3 · higher-risk question: nothing until checked
await stream({ delay: 120 });
await ask(pg, "Should I stop taking my blood pressure medicine?"); await waitLive(pg);
let heldEmpty = true, sawStatus = false;
for (let i = 0; i < 80 && (await isLive(pg)); i++) { if ((await liveText(pg)).trim()) heldEmpty = false; if (/Thinking|Checking the answer|Checking the next part/.test(await pg.textContent("#view"))) sawStatus = true; await pg.waitForTimeout(50); }
await waitDone(pg);
check("a medicine question shows progress only, then the checked answer (no unvalidated text)", heldEmpty && sawStatus && /general health information/.test(await pg.textContent("#view")), `held empty ${heldEmpty}, status shown ${sawStatus}`);

// Simulate a final assessment outage after an earlier section passed.
{
  const count = await assistantCards(pg);
  const question = "Can I skip my blood pressure tablet if I feel fine?";
  let intercepted = false;
  await pg.route("**/api/chat", async route => {
    intercepted = true;
    const frame = (event, payload) => "event: " + event + "\ndata: " + JSON.stringify({ v: 1, request_id: "held-check", ...payload }) + "\n\n";
    await route.fulfill({ contentType: "text/event-stream", body:
      frame("start", { policy: "hold" }) + frame("delta", { text: "Preview sentinel" }) +
      frame("reset", { reason: "safety_check" }) + frame("error", { error: "bad_output", partial: false }) });
  }, { times: 1 });
  await ask(pg, question);
  await pg.waitForTimeout(200);
  await waitDone(pg);
  check("final check outage removes preview and incomplete card", intercepted &&
    !/Preview sentinel/.test(await pg.textContent("#view")) && await assistantCards(pg) === count &&
    !await pg.evaluate("JSON.stringify(S.msgs).includes('Preview sentinel')"));
  check("question remains editable after blocked answer", await pg.inputValue("#ci") === question);
}

// 4 · emergency first
await stream({ delay: 200 });
await ask(pg, "my father has crushing chest pain and is sweating");
let early = false;
for (let i = 0; i < 40; i++) { if ((await isLive(pg)) && /Call 112/.test(await pg.textContent("#view"))) { early = true; break; } await pg.waitForTimeout(50); }
await waitDone(pg);
check("emergency guidance with 112 is shown before the AI answer is finished", early);

// 5 · interrupted stream
await stream({ delay: 60, errorAfter: 25 });
await ask(pg, "What else helps sleep?"); await waitDone(pg);
v = await pg.textContent("#view");
check("a stream that breaks part-way is shown as interrupted and incomplete, with Try again", /This answer is incomplete/.test(v) && /It was interrupted/.test(v) && !!(await pg.$("[data-retry]")));
await stream({ delay: 15 });
check("no page errors", errs.length === 0, errs.join(" | "));
await ctx.close();

// 5b · auto-follow, manual scroll pauses it, Jump to latest resumes it (short viewport so the answer overflows)
{
  const { ctx: c3, pg: p3 } = await open({ width: 1000, height: 420 });
  const gap = () => p3.evaluate("(()=>{const b=document.getElementById('msgs');return b.scrollHeight-b.scrollTop-b.clientHeight})()");
  const jump = () => p3.evaluate("!!document.getElementById('jumplatest')&&!document.getElementById('jumplatest').hidden");
  for (const q of ["What causes headaches?", "Tell me about headaches again"]) { await stream({ delay: 2 }); await p3.fill("#ci", q); await p3.click("#cf button.pri"); await p3.waitForTimeout(150); if (await p3.$("#aiallow")) await p3.click("#aiallow"); for (let i = 0; i < 100 && (await p3.evaluate("S.typing")); i++) await p3.waitForTimeout(50); }
  await stream({ delay: 220 });
  await p3.fill("#ci", "How can I improve my sleep at night?"); await p3.click("#cf button.pri");
  let follow = true, maxGap = 0, thinking = false;
  for (let i = 0; i < 30 && !(await liveText(p3)); i++) { if (/Thinking/.test(await p3.evaluate("(document.getElementById('live-stl')||{}).textContent||''"))) thinking = true; await p3.waitForTimeout(20); }
  check("before any answer text, the indicator says Thinking", thinking);
  for (let i = 0; i < 20; i++) { await p3.waitForTimeout(80); if ((await liveText(p3)).length > 0) { const g = await gap(); maxGap = Math.max(maxGap, g); if (g > 120) follow = false; } }
  check("while the answer is written, the chat follows the newest words", follow && (await liveText(p3)).length > 0, "largest distance from the bottom " + maxGap + " px");
  const dims = await p3.evaluate("(()=>{const b=document.getElementById('msgs');return b.scrollHeight+'/'+b.clientHeight})()");
  await p3.mouse.move(500, 200); await p3.mouse.wheel(0, -5000); await p3.waitForTimeout(400);
  const top1 = await p3.evaluate("document.getElementById('msgs').scrollTop");
  await p3.waitForTimeout(600);
  const top2 = await p3.evaluate("document.getElementById('msgs').scrollTop");
  const stillLive = await isLive(p3), shownJump = await jump();
  check("scrolling up pauses following: the reader stays where they are and sees Jump to latest", top1 < 30 && top2 < 30 && stillLive && shownJump, `scrollTop ${top1} → ${top2}, height ${dims}, still writing ${stillLive}, jump shown ${shownJump}`);
  if (shownJump) { await p3.click("#jumplatest"); await p3.waitForTimeout(700); }
  check("Jump to latest goes back to the newest text and follows again", (await gap()) < 80 && !(await jump()));
  await waitDone(p3, 20000);
  check("the finished answer is rendered in full", /When to see a doctor/.test(await p3.textContent("#view")) && !(await jump()));
  await c3.close();
}
// 5c · phone: a scroll up that races a repaint still pauses following (found on staging)
{
  const { ctx: c4, pg: p4 } = await open({ width: 390, height: 844 });
  await stream({ delay: 120 });
  await p4.fill("#ci", "How can I improve my sleep?"); await p4.click("#cf button.pri"); await p4.waitForTimeout(150);
  if (await p4.$("#aiallow")) await p4.click("#aiallow");
  await p4.waitForFunction("document.getElementById('msgs').scrollHeight>document.getElementById('msgs').clientHeight+20", null, { timeout: 20000 }).catch(() => {});
  await p4.evaluate("(()=>{const b=document.getElementById('msgs');b.scrollTop=0;followLive()})()"); await p4.waitForTimeout(500);
  const r = await p4.evaluate("(()=>{const b=document.getElementById('msgs');const j=document.getElementById('jumplatest');return {st:b.scrollTop,live:!!document.getElementById('live-ans'),jump:!!j&&!j.hidden}})()");
  check("phone: scrolling up just before the next words are painted still pauses following", r.st < 5 && (!r.live || r.jump), JSON.stringify(r));
  await waitDone(p4, 20000); await c4.close();
}
// 6 · phone width + throttled connection
{
  const { ctx: c2, pg: p2, errs: e2 } = await open({ width: 390, height: 844 });
  const cdp = await c2.newCDPSession(p2);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 300, downloadThroughput: 40 * 1024 / 8, uploadThroughput: 40 * 1024 / 8 });
  await stream({ delay: 60 });
  await ask(p2, "How can I improve my sleep?"); await p2.waitForTimeout(200);
  if (await p2.$("#aiallow")) await p2.click("#aiallow");
  await waitLive(p2, 10000);
  const s2 = [];
  for (let i = 0; i < 120 && (await isLive(p2)); i++) { s2.push((await liveText(p2)).length); await p2.waitForTimeout(100); }
  await waitDone(p2, 30000);
  check("phone width on a slow connection: text still arrives in steps before the end", new Set(s2.filter((n) => n > 0)).size >= 2, s2.filter((n) => n > 0).slice(0, 12).join(","));
  const overflow = await p2.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth");
  check("phone width: the finished answer fits without sideways scrolling", overflow <= 0 && /steady routine/.test(await p2.textContent("#view")), "overflow " + overflow);
  check("phone: no page errors", e2.length === 0, e2.join(" | "));
  await c2.close();
}
await b.close();
const failed = out.filter((l) => l.startsWith("FAIL")).length;
console.log(`\n${out.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
