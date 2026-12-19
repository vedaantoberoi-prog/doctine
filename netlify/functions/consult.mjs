import { json, readJson, refused } from "../lib/ai.mjs";
import { getSettings } from "../lib/settings.mjs";
import { checkRate } from "../lib/ratelimit.mjs";
import { verifiedUser, rpcClient } from "./share.mjs";
import { SCOPES, DIRECTORY_ID as uuid, DAYS } from "../lib/doctors/sharing.mjs";
import { ready, pricing, checkout, reconcile, eventUpdate, room, signed } from "../lib/doctors/visits.mjs";

export const config = { path: "/api/consult" };
const invalid = () => json({ error: "invalid", message: "Check your selection and try again." }, 400);
const unavailable = () => json({ error: "unavailable", message: "Consultations are unavailable right now." }, 503);
const isId = (x) => typeof x === "string" && uuid.test(x);
const valid = (x, min, max) => typeof x === "string" && x.trim().length >= min && x.length <= max;

export default async function handler(req, context, { env = process.env, fetchImpl = fetch } = {}) {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (context?.visitSettings) env = { ...env, ...context.visitSettings };
  const opts = { env, fetchImpl },
    rpc = rpcClient(opts);
  if (!rpc) return unavailable();
  if (req.headers.has("stripe-signature")) {
    if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) return unavailable();
    if (Number(req.headers.get("content-length")) > 131072) return invalid();
    const raw = await req.text();
    if (raw.length > 131072 || !signed(raw, req.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET))
      return invalid();
    try {
      await eventUpdate(JSON.parse(raw), rpc, env, fetchImpl);
      return json({ received: true });
    } catch {
      return unavailable();
    } // Ask Stripe to retry, even when patient-facing switches are off.
  }
  const testCheckout = context?.testCheckout;
  if (!ready(env, await getSettings(opts), testCheckout)) return unavailable();
  const actor = await verifiedUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""), opts);
  if (!actor) return json({ error: "unauthorized" }, 401);
  const parsed = await readJson(req, 12000);
  if (parsed.error || !parsed.body) return invalid();
  const b = parsed.body,
    { action, id } = b;
  const rate = await checkRate(req, context, ["list", "thread"].includes(action) ? "visitread" : "visit", opts);
  if (!rate.allowed) return refused(rate, { error: rate.error, retry_after: rate.retryAfter });
  const visit = (op, p) => rpc("visit_api", { actor, op, p });
  const fees = testCheckout?.fees || pricing(env);
  try {
    if (action === "list") {
      const data = await visit(action, {});
      for (const d of data.doctors) {
        d.modes = d.modes.filter((m) => m === "text" || env.DAILY_API_KEY);
        d.specialties = d.specialties.filter((s) => Object.hasOwn(fees, s));
      }
      data.doctors = data.doctors.filter((d) => d.modes.length && d.specialties.length);
      return json({ ...data, fees, scopes: SCOPES, simulation: !!testCheckout, test: !!testCheckout || env.STRIPE_SECRET_KEY.startsWith("sk_test_") });
    }
    if (action === "availability" && typeof b.enabled === "boolean")
      return json(await visit(action, { enabled: b.enabled }));
    if (action === "request") {
      const { doctor, specialty, mode, reason, scopes, days, confirm, share } = b;
      if (
        !isId(doctor) ||
        (share != null && !isId(share)) ||
        typeof specialty !== "string" ||
        !Object.hasOwn(fees, specialty) ||
        fees[specialty] !== b.fee ||
        !valid(reason, 5, 500) ||
        !["text", "audio", "video"].includes(mode) ||
        (mode !== "text" && !env.DAILY_API_KEY) ||
        confirm !== true ||
        !Array.isArray(scopes) ||
        scopes.some((s) => typeof s !== "string" || !Object.hasOwn(SCOPES, s)) ||
        (scopes.length && (share || !DAYS.includes(days)))
      )
        return invalid();
      return json(
        await visit(action, { doctor, specialty, mode, reason, scopes, days, confirm, share, fee: fees[specialty] }),
      );
    }
    if (!isId(id)) return invalid();
    if (action === "checkout") {
      if (testCheckout) return b.confirmSimulation === true ? json(await testCheckout.pay(id, visit, rpc)) : invalid();
      return json(await checkout(id, visit, env, fetchImpl));
    }
    if (action === "verify" && testCheckout) return invalid();
    if (action === "verify") return json(await reconcile((await visit(action, { id })).session, rpc, env, fetchImpl, id));
    if (action === "call") return json(await room(id, visit, env, fetchImpl));
    if (action === "offer" && typeof b.time === "string" && Number.isFinite(Date.parse(b.time)))
      return json(await visit(action, { id, time: new Date(b.time).toISOString() }));
    if (["decline", "refer"].includes(action) && valid(b.note, 1, 500))
      return json(await visit(action, { id, note: b.note }));
    if (action === "send" && isId(b.nonce) && valid(b.body, 1, 2000))
      return json(await visit(action, { id, nonce: b.nonce, body: b.body }));
    if (action === "thread" && Number.isSafeInteger(b.after) && b.after >= 0)
      return json(await visit(action, { id, after: b.after }));
    if (action === "complete" && (b.note == null || (typeof b.note === "string" && b.note.length <= 500)))
      return json(await visit(action, { id, note: b.note || "" }));
    if (["agree", "cancel"].includes(action)) return json(await visit(action, { id }));
    return invalid();
  } catch (e) {
    if (e.code === "invalid") return json({ error: "invalid", message: e.message }, 400);
    if (["forbidden", "not_found"].includes(e.code))
      return json({ error: "closed", message: "You can’t access this visit now." }, 403);
    return unavailable();
  }
}
