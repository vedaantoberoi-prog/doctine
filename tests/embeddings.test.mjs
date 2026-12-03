/**
 * Doctine · embeddings for approved medical sources (netlify/lib/embeddings.mjs, knowledge.mjs hybrid search,
 * tools/knowledge-ingest.mjs --embed). Run: node tests/embeddings.test.mjs
 * Every provider is a stand-in: no key, no network, no cost.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { embeddingsConfig, embed, cleanVector, toPg, DIMS } from "../netlify/lib/embeddings.mjs";
import { retrieve } from "../netlify/lib/knowledge.mjs";
import { embedApproved } from "../tools/knowledge-ingest.mjs";

let passed = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log("  ✓", name); } catch (e) { failed++; console.error("  ✗", name, "\n     ", e.stack.split("\n").slice(0, 3).join("\n      ")); } };
const vec = (seed = 1) => Array.from({ length: DIMS }, (_, i) => Math.sin(i * seed + 1));
const embReply = (n, seed = 1) => new Response(JSON.stringify({ data: Array.from({ length: n }, (_, i) => ({ index: i, embedding: vec(seed + i) })) }));
const selfhosted = { EMBEDDINGS_PROVIDER: "selfhosted", EMBEDDINGS_URL: "https://embed.example.in", EMBEDDINGS_MODEL: "bge-m3" };

console.log("embeddings: configuration");
await test("off by default; a bad address or a missing key keeps it off", () => {
  assert.equal(embeddingsConfig({}).ready, false); assert.equal(embeddingsConfig({}).provider, "none");
  assert.equal(embeddingsConfig({ EMBEDDINGS_PROVIDER: "selfhosted", EMBEDDINGS_URL: "http://embed.example.in" }).ready, false, "http is refused");
  assert.equal(embeddingsConfig({ EMBEDDINGS_PROVIDER: "voyage" }).ready, false);
  assert.equal(embeddingsConfig({ EMBEDDINGS_PROVIDER: "mystery" }).ready, false);
  const c = embeddingsConfig(selfhosted); assert.equal(c.ready, true); assert.equal(c.url, "https://embed.example.in/v1/embeddings"); assert.equal(c.model, "bge-m3");
});
await test("vectors must be exactly 1024 finite numbers; they are scaled to length 1", () => {
  assert.equal(cleanVector([1, 2]), null); assert.equal(cleanVector(vec().map((x, i) => (i === 3 ? NaN : x))), null); assert.equal(cleanVector(new Array(DIMS).fill(0)), null);
  const v = cleanVector(vec()); assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-9);
  assert.match(toPg([0.5, -0.25]), /^\[0\.5,-0\.25\]$/);
});
await test("embed(): sends the texts with the model, reads the vectors back in order; any problem → null", async () => {
  let sent = null;
  const ok = await embed(["a", "b"], { kind: "document" }, { env: selfhosted, fetchImpl: async (u, i) => { sent = { u, body: JSON.parse(i.body), auth: i.headers.authorization }; return embReply(2); } });
  assert.equal(ok.vectors.length, 2); assert.equal(sent.u, "https://embed.example.in/v1/embeddings"); assert.deepEqual(sent.body, { input: ["a", "b"], model: "bge-m3" }); assert.equal(sent.auth, undefined);
  assert.equal(await embed(["a"], {}, { env: selfhosted, fetchImpl: async () => new Response("{}", { status: 500 }) }), null);
  assert.equal(await embed(["a", "b"], {}, { env: selfhosted, fetchImpl: async () => embReply(1) }), null, "a missing vector");
  assert.equal(await embed(["a"], {}, { env: selfhosted, fetchImpl: async () => { throw new TypeError("fetch failed"); } }), null);
  assert.equal(await embed(["a"], {}, { env: {}, fetchImpl: async () => { throw new Error("must not be called"); } }), null, "off → no call");
});
await test("voyage asks for 1024 dimensions and labels queries and documents", async () => {
  let body = null;
  await embed(["q"], { kind: "query" }, { env: { EMBEDDINGS_PROVIDER: "voyage", VOYAGE_API_KEY: "test-not-real" }, fetchImpl: async (u, i) => { body = JSON.parse(i.body); return embReply(1); } });
  assert.deepEqual(body, { input: ["q"], model: "voyage-3.5", input_type: "query", output_dimension: 1024 });
});

console.log("embeddings: medical-source search");
const store = { KNOWLEDGE_PROVIDER: "supabase", SUPABASE_URL: "https://db.example.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test" };
const row = { title: "Dengue fever", publisher: "WHO", url: "https://www.who.int/news-room/fact-sheets/detail/dengue-and-severe-dengue", heading: "Symptoms", content: "Dengue causes high fever, headache and body aches.", source_id: "s1", version: "1" };
await test("embeddings off: full-text search only, nothing sent anywhere else", async () => {
  const hosts = [];
  const r = await retrieve({ query: "dengue fever symptoms" }, { env: store, fetchImpl: async (u) => { hosts.push(new URL(u).pathname); return new Response(JSON.stringify([row])); } });
  assert.equal(r.mode, "text"); assert.deepEqual(hosts, ["/rest/v1/rpc/knowledge_search"]); assert.equal(r.passages.length, 1);
});
await test("embeddings on: only words found in approved guidance are embedded (no names or dates), then hybrid search", async () => {
  const calls = [];
  const r = await retrieve({ query: "my daughter Riya has had dengue fever since Tuesday, what symptoms matter?" }, { env: { ...store, ...selfhosted }, fetchImpl: async (u, i) => {
    const path = new URL(u).pathname, body = JSON.parse(i.body);
    calls.push({ path, body });
    if (new URL(u).hostname === "embed.example.in") return embReply(1);
    // the stand-in for knowledge_vocab: only medical words occur in approved guidance
    if (path.endsWith("knowledge_vocab")) return new Response(JSON.stringify(body.p_words.filter((w) => ["dengue", "fever", "symptoms"].includes(w))));
    return new Response(JSON.stringify([row]));
  } });
  assert.equal(r.mode, "hybrid"); assert.deepEqual(calls.map((c) => c.path), ["/rest/v1/rpc/knowledge_vocab", "/v1/embeddings", "/rest/v1/rpc/knowledge_search_hybrid"]);
  const embedded = calls[1].body.input[0];
  assert.equal(embedded, "dengue fever symptoms");
  assert.ok(!/riya|tuesday|daughter/i.test(JSON.stringify(calls[1].body)), "no name or date reaches the embeddings provider");
  assert.equal(calls[2].body.p_model, "bge-m3"); assert.match(calls[2].body.p_embedding, /^\[/);
});
await test("a question with no word found in approved guidance is not embedded at all", async () => {
  const calls = [];
  const r = await retrieve({ query: "Ramesh Kumar 9876543210 Tuesday" }, { env: { ...store, ...selfhosted }, fetchImpl: async (u, i) => {
    const path = new URL(u).pathname; calls.push(path);
    if (path.endsWith("knowledge_vocab")) return new Response("[]");
    return new Response(JSON.stringify([]));
  } });
  assert.ok(!calls.includes("/v1/embeddings")); assert.equal(r.mode, "text");
});
await test("embeddings on but the provider fails: falls back to full-text search", async () => {
  const calls = [];
  const r = await retrieve({ query: "dengue fever symptoms" }, { env: { ...store, ...selfhosted }, fetchImpl: async (u) => {
    const p = new URL(u).pathname; calls.push(p);
    if (p.endsWith("knowledge_vocab")) return new Response('["dengue","fever"]');
    return new URL(u).hostname === "embed.example.in" ? new Response("no", { status: 503 }) : new Response(JSON.stringify([row]));
  } });
  assert.equal(r.mode, "text"); assert.deepEqual(calls, ["/rest/v1/rpc/knowledge_vocab", "/v1/embeddings", "/rest/v1/rpc/knowledge_search"]); assert.equal(r.status, "ok");
});
await test("hybrid search refused by an older database: falls back to full-text search", async () => {
  const r = await retrieve({ query: "dengue fever symptoms" }, { env: { ...store, ...selfhosted }, fetchImpl: async (u) => {
    const p = new URL(u); if (p.hostname === "embed.example.in") return embReply(1);
    if (p.pathname.endsWith("knowledge_vocab")) return new Response('["dengue","fever"]');
    return p.pathname.endsWith("knowledge_search_hybrid") ? new Response('{"message":"not found"}', { status: 404 }) : new Response(JSON.stringify([row]));
  } });
  assert.equal(r.mode, "text"); assert.equal(r.passages.length, 1);
});

console.log("embeddings: knowledge-ingest --embed");
await test("embeds only what the database lists (approved sources), in batches, and stores model + vectors", async () => {
  let pending = [[{ chunk_id: 7, heading: "Symptoms", content: "Dengue causes high fever." }, { chunk_id: 8, heading: null, content: "Drink fluids." }], []], stored = [];
  const n = await embedApproved({ ...selfhosted, SUPABASE_URL: "https://db.example.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test" }, { log: () => {}, fetchImpl: async (u, i) => {
    const p = new URL(u).pathname;
    if (p.endsWith("knowledge_embed_pending")) return new Response(JSON.stringify(pending.shift()));
    if (p.endsWith("knowledge_embed_set")) { stored.push(...JSON.parse(i.body).p_rows); return new Response("2"); }
    return embReply(JSON.parse(i.body).input.length);
  } });
  assert.equal(n, 2); assert.deepEqual(stored.map((x) => [x.id, x.model, x.embedding.length]), [["7", "bge-m3", 1024], ["8", "bge-m3", 1024]]);
});
await test("refuses to run when embeddings aren't set up", async () => {
  await assert.rejects(embedApproved({}, { log: () => {} }), /not set up/);
});
await test("the migration only touches approved sources and is skipped where pgvector is missing", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261204030000_knowledge_embeddings.sql", import.meta.url), "utf8");
  assert.match(sql, /pg_available_extensions where name = 'vector'/);
  assert.equal((sql.match(/s\.status = 'approved'/g) || []).length, 4, "vocabulary, fts, vector and pending all filter on approved");
  assert.match(sql, /grant execute on function public\.knowledge_search_hybrid, public\.knowledge_embed_pending\(text, int\), public\.knowledge_embed_set\(jsonb\) to service_role/);
  assert.ok(!/to (anon|authenticated)/.test(sql));
});

console.log(`${passed} embeddings tests passed${failed ? `, ${failed} failed` : ""}`);
if (failed) process.exit(1);
