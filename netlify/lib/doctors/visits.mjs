import { createHmac, timingSafeEqual } from "node:crypto";
import { DIRECTORY_ID } from "./sharing.mjs";

const fields = {
  "General physician": "GP",
  "Obstetrics & gynaecology": "GYN",
  Dermatology: "DERM",
  Psychiatry: "PSYCH",
};
export function pricing(env) {
  const fees = {};
  for (const [name, code] of Object.entries(fields)) {
    const n = Number(env["VISIT_INR_" + code]);
    if (Number.isInteger(n) && n >= 1 && n <= 100000) fees[name] = n * 100;
  }
  return fees;
}
export function ready(env, st, testCheckout) {
  if (testCheckout) return st.source === "database" && !st.maintenance.on &&
    ["doctor_onboarding", "doctor_directory", "record_sharing", "consultation_requests"].every(k => st.flags[k] === true);
  if (
    env.DOCTINE_ENV === "staging" &&
    (env.VISIT_ORIGIN !== "https://doctine-staging.pages.dev" ||
      env.SUPABASE_URL?.replace(/\/$/, "") !== "https://hmlxqmhqfaxfgbizcjyg.supabase.co")
  )
    return false;
  return !!(
    env.CONSULTATIONS_ENABLED === "true" &&
    st.source === "database" &&
    !st.maintenance.on &&
    ["doctor_onboarding", "doctor_directory", "record_sharing", "consultation_requests"].every(
      (k) => st.flags[k] === true,
    ) &&
    /^https:\/\/[a-z0-9.-]+$/i.test(env.VISIT_ORIGIN) &&
    Object.keys(pricing(env)).length &&
    env.STRIPE_SECRET_KEY &&
    env.STRIPE_WEBHOOK_SECRET &&
    (env.STRIPE_SECRET_KEY.startsWith("sk_test_") ||
      (env.DOCTINE_ENV === "production" &&
        env.VISIT_LIVE_PAYMENTS === "true" &&
        env.STRIPE_SECRET_KEY.startsWith("sk_live_")))
  );
}
export function signed(raw, header, secret) {
  const parts = String(header).split(","),
    ts = parts.find((x) => x.startsWith("t="))?.slice(2);
  if (!secret || !/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const mac = createHmac("sha256", secret)
    .update(ts + "." + raw)
    .digest("hex");
  return parts.some(
    (v) =>
      /^v1=[a-f0-9]{64}$/.test(v) && timingSafeEqual(new TextEncoder().encode(mac), new TextEncoder().encode(v.slice(3))),
  );
}
async function stripe(path, env, fetchImpl, body, key) {
  const res = await fetchImpl("https://api.stripe.com/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: "Bearer " + env.STRIPE_SECRET_KEY,
      ...(body ? { "content-type": "application/x-www-form-urlencoded", "Idempotency-Key": key } : {}),
    },
    body,
    signal: AbortSignal.timeout(9000),
    redirect: "error",
  });
  if (!res.ok) throw Error("payment provider");
  return res.json();
}
export async function checkout(id, visit, env, fetchImpl) {
  const { fee, session } = await visit("checkout", { id });
  const url = env.VISIT_ORIGIN + "/consult/";
  const s = session
    ? await stripe("checkout/sessions/" + encodeURIComponent(session), env, fetchImpl)
    : await stripe(
        "checkout/sessions",
        env,
        fetchImpl,
        new URLSearchParams({
          mode: "payment",
          client_reference_id: id,
          success_url: url + "?return=1#" + id,
          cancel_url: url,
          "payment_method_types[0]": "card",
          "line_items[0][price_data][currency]": "inr",
          "line_items[0][price_data][unit_amount]": String(fee),
          "line_items[0][quantity]": "1",
          "line_items[0][price_data][product_data][name]": "Doctine appointment",
        }),
        "visit-" + id,
      );
  if (
    s.status !== "open" ||
    s.livemode !== env.STRIPE_SECRET_KEY.startsWith("sk_live_") ||
    !/^cs_[\w]+$/.test(s.id) ||
    s.amount_total !== fee ||
    s.currency !== "inr" ||
    s.client_reference_id !== id ||
    new URL(s.url).origin !== "https://checkout.stripe.com"
  )
    throw Object.assign(Error("Check payment status. If checkout expired, cancel and request another time."), {
      code: "invalid",
    });
  await visit("bind", { id, session: s.id });
  return { url: s.url };
}
export async function reconcile(session, rpc, env, fetchImpl, expected) {
  if (!/^cs_[\w]+$/.test(session)) throw Error("bad session");
  const s = await stripe("checkout/sessions/" + session + "?expand[]=payment_intent.latest_charge", env, fetchImpl);
  const v = s.client_reference_id,
    pi = s.payment_intent,
    charge = pi?.latest_charge;
  if (
    s.id !== session ||
    !DIRECTORY_ID.test(v) ||
    (expected && v !== expected) ||
    s.livemode !== env.STRIPE_SECRET_KEY.startsWith("sk_live_") ||
    s.currency !== "inr" ||
    s.mode !== "payment"
  )
    throw Error("checkout mismatch");
  if (s.payment_status !== "paid") return { state: "pending" };
  if (
    pi?.status !== "succeeded" ||
    pi.amount_received !== s.amount_total ||
    pi.currency !== "inr" ||
    !charge?.paid ||
    charge.disputed ||
    (charge.amount_refunded && !charge.refunded)
  )
    throw Error("payment needs review");
  return rpc("visit_settle", { v, sid: session, amount_paid: s.amount_total, payment: pi.id, refunded: !!charge.refunded });
}
export async function eventUpdate(event, rpc, env, fetchImpl) {
  const obj = event.data?.object;
  if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) return reconcile(obj.id, rpc, env, fetchImpl);
  if (event.type === "charge.refunded" && /^pi_\w+$/.test(obj.payment_intent)) {
    const sessions = await stripe("checkout/sessions?payment_intent=" + obj.payment_intent, env, fetchImpl);
    if (sessions.data[0]) return reconcile(sessions.data[0].id, rpc, env, fetchImpl);
  }
  return { received: true };
}

export async function room(id, visit, env, fetchImpl) {
  if (!env.DAILY_API_KEY) throw Error("calls offline");
  const info = await visit("call", { id });
  const name = "v" + createHmac("sha256", env.DAILY_API_KEY).update(id).digest("hex").slice(0, 36);
  const api = (path, data) =>
    fetchImpl("https://api.daily.co/v1/" + path, {
      method: data ? "POST" : "GET",
      signal: AbortSignal.timeout(6500),
      redirect: "error",
      headers: { authorization: "Bearer " + env.DAILY_API_KEY, "content-type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
    });
  let r = await api("rooms/" + name);
  if (r.status === 404) {
    r = await api("rooms", {
      name,
      privacy: "private",
      properties: {
        exp: info.ends,
        eject_at_room_exp: true,
        max_participants: 2,
        enable_knocking: false,
        enable_chat: false,
        enable_screenshare: false,
        start_video_off: true,
      },
    });
    if (!r.ok) r = await api("rooms/" + name);
  }
  if (!r.ok) throw Error("call provider");
  const room = await r.json(),
    url = new URL(room.url);
  if (
    room.privacy !== "private" ||
    room.name !== name ||
    url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
    !url.hostname.endsWith(".daily.co") ||
    url.pathname !== "/" + name ||
    room.config?.exp !== info.ends ||
    !room.config.eject_at_room_exp ||
    room.config.max_participants !== 2 ||
    room.config.enable_knocking || room.config.enable_chat || room.config.enable_screenshare ||
    room.config.enable_recording || room.config.enable_transcription_storage
  )
    throw Error("room mismatch");
  await visit("call", { id });
  const token = await api("meeting-tokens", {
    properties: {
      room_name: name,
      exp: info.ends,
      eject_at_token_exp: true,
      is_owner: false,
      user_name: info.doctor ? "Doctor" : "Patient",
      start_audio_off: true,
      start_video_off: true,
      enable_prejoin_ui: true,
      enable_recording_ui: false,
      enable_live_captions_ui: false,
      permissions: { canAdmin: false, canSend: info.mode === "audio" ? ["audio"] : ["audio", "video"] },
    },
  });
  const value = token.ok && (await token.json()).token;
  if (typeof value !== "string" || !value) throw Error("call provider");
  // Consent, verification and payment may change during the token request.
  await visit("call", { id });
  url.searchParams.set("t", value);
  return { url: url.href };
}
