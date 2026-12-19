// Run against the compiled staging Worker. All upstream responses are synthetic.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import worker from "../dist/doctine-staging/_worker.js";
import { db, doctor, patient, other, env, fetchImpl, pay, sessions, calls, rooms } from "./visit-fixture.mjs";

const origin = "https://doctine-staging.pages.dev";
const bindings = {
  DOCTINE_ENV: "staging",
  SUPABASE_URL: "https://hmlxqmhqfaxfgbizcjyg.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_example",
  SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY,
};
const stripe = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: "whsec_" + "sample" };
const options = { ...bindings, ...stripe, DAILY_API_KEY: "sampleDaily" };
const config = async (opts) => {
  const res = await worker.fetch(new Request(origin + "/api/config"), opts, {});
  const body = await res.text();
  for (const key of Object.keys(options).filter((k) => /SECRET|DAILY|SERVICE_ROLE/.test(k)))
    assert(!body.includes(options[key]));
  return JSON.parse(body).stagingConsultations;
};
async function post(actor, body, status = 200, headers = {}) {
  const res = await worker.fetch(new Request(origin + "/api/consult", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + actor, ...headers },
    body: JSON.stringify(body),
  }), options, {});
  assert.equal(res.status, status, body.action || body.type);
  return res.json();
}
function event(type, object) {
  const body = { type, data: { object } };
  const t = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", stripe.STRIPE_WEBHOOK_SECRET).update(t + "." + JSON.stringify(body)).digest("hex");
  return post("", body, 200, { "stripe-signature": "t=" + t + ",v1=" + digest });
}

const network = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (url.startsWith("https://api.stripe.com/")) {
    assert.equal(opts.headers.authorization, "Bearer " + stripe.STRIPE_SECRET_KEY);
    const pi = new URL(url).searchParams.get("payment_intent");
    if (pi) return Response.json({ data: Object.values(sessions).filter(s => s.payment_intent?.id === pi) });
  }
  if (url.startsWith("https://api.daily.co/")) assert.equal(opts.headers.authorization, "Bearer " + options.DAILY_API_KEY);
  return fetchImpl(url, opts);
};
try {
  assert.deepEqual(await config(bindings), { checkout: "simulation", calls: "disabled" });
  assert.deepEqual(await config({ ...bindings, STRIPE_SECRET_KEY: stripe.STRIPE_SECRET_KEY }),
    { checkout: "disabled", calls: "disabled" });
  assert.deepEqual(await config({ ...bindings, ...stripe }), { checkout: "stripe_test", calls: "disabled" });
  assert.deepEqual(await config(options), { checkout: "stripe_test", calls: "daily" });
  assert.deepEqual(await config({ ...options, CONSULTATIONS_ENABLED: "false" }), { checkout: "disabled", calls: "disabled" });
  const list = () => post(patient, { action: "list" });
  const catalog = await list();
  assert(!catalog.simulation && catalog.test);
  for (const mode of ["audio", "video"]) {
    const { id } = await post(patient, {
      action: "request", mode, doctor: catalog.doctors[0].id, specialty: "General physician",
      fee: 45000, reason: "Synthetic test", scopes: [], confirm: true,
    });
    const visit = async () => (await list()).visits.find(v => v.id === id);
    await post(doctor, { action: "offer", id, time: new Date(Date.now() + 600000).toISOString() });
    await post(patient, { action: "agree", id });
    const { url } = await post(patient, { action: "checkout", id, confirmSimulation: true });
    assert.equal(new URL(url).origin, "https://checkout.stripe.com");
    const session = sessions[new URL(url).pathname.slice(1)];
    assert.equal(session.success_url, origin + "/consult/?return=1#" + id);
    assert.equal((await visit()).payment, "pending");
    await post(patient, { action: "call", id }, 403);
    pay(session);
    await event("checkout.session.completed", { id: session.id });
    await event("checkout.session.completed", { id: session.id });
    assert.equal((await visit()).payment, "paid");
    await post(doctor, { action: "call", id }, 403);
    await db.query("update private.consultation_requests set scheduled_for=now()-interval '1 minute' where id=$1", [id]);
    await post(other, { action: "call", id }, 403);
    const links = [];
    for (const actor of [doctor, patient]) {
      const link = new URL((await post(actor, { action: "call", id })).url);
      assert.equal(link.hostname, "demo.daily.co");
      assert(link.searchParams.has("t"));
      links.push(link.pathname);
      const props = calls.at(-1).properties;
      assert.equal(props.user_name, actor === doctor ? "Doctor" : "Patient");
      assert.deepEqual(props.permissions.canSend, mode === "audio" ? ["audio"] : ["audio", "video"]);
      assert.equal(props.room_name, link.pathname.slice(1));
      assert(props.eject_at_token_exp && props.exp === rooms[props.room_name].config.exp);
    }
    assert.equal(links[0], links[1]);
    assert.equal(rooms[links[0].slice(1)].config.max_participants, 2);
    session.payment_intent.latest_charge.refunded = true;
    await event("charge.refunded", { payment_intent: session.payment_intent.id });
    assert.equal((await visit()).payment, "refunded");
    await post(doctor, { action: "call", id }, 403);
    await post(patient, { action: "cancel", id });
    console.log("PASS simulated Stripe checkout, webhooks, private " + mode + " room, refund and access closure");
  }
} finally {
  globalThis.fetch = network;
  await db.close();
}
