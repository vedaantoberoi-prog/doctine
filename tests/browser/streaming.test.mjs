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
const samples = [];
for (let i = 0; i < 60 && (await isLive(pg)); i++) { samples.push((await liveText(pg)).length); await pg.waitForTimeout(100); }
const firstText = samples.findIndex((n) => n > 0);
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
for (let i = 0; i < 80 && (await isLive(pg)); i++) { if ((await liveText(pg)).trim()) heldEmpty = false; if (/preparing your answer|Checking the answer/.test(await pg.textContent("#view"))) sawStatus = true; await pg.waitForTimeout(50); }
await waitDone(pg);
check("a medicine question shows progress only, then the checked answer (no unvalidated text)", heldEmpty && sawStatus && /general health information/.test(await pg.textContent("#view")), `held empty ${heldEmpty}, status shown ${sawStatus}`);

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
