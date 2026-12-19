// Compiled into the isolated staging worker only. Never modify global Worker bindings.
import { pricing } from "../netlify/lib/doctors/visits.mjs";

const origin = "https://doctine-staging.pages.dev";
const defaults = { VISIT_INR_GP: "450", VISIT_INR_GYN: "700", VISIT_INR_DERM: "600", VISIT_INR_PSYCH: "800" };
function isolated(url, env) {
  return url.origin === origin && env.DOCTINE_ENV === "staging" &&
    env.SUPABASE_URL?.replace(/\/$/, "") === "https://hmlxqmhqfaxfgbizcjyg.supabase.co" &&
    env.VISIT_LIVE_PAYMENTS !== "true" && (env.VISIT_ORIGIN === undefined || env.VISIT_ORIGIN === origin);
}

// All database switches, maintenance mode and explicit overrides still apply.
export function stagingSettings(url, env) {
  if (!isolated(url, env) || !/^sk_test_[a-zA-Z0-9]+$/.test(env.STRIPE_SECRET_KEY || "") ||
      !/^whsec_[a-zA-Z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET || "")) {
    return { CONSULTATIONS_ENABLED: "false", STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "", DAILY_API_KEY: "" };
  }
  const overrides = { VISIT_ORIGIN: origin, CONSULTATIONS_ENABLED: env.CONSULTATIONS_ENABLED ?? "true" };
  for (const [key, value] of Object.entries(defaults)) overrides[key] = env[key] ?? value;
  return overrides;
}

export function stagingCheckout(url, env) {
  if (!isolated(url, env) || env.CONSULTATIONS_ENABLED !== undefined ||
      env.STRIPE_SECRET_KEY !== undefined || env.STRIPE_WEBHOOK_SECRET !== undefined) return undefined;
  return {
    fees: pricing(defaults),
    async pay(id, visit, rpc) {
      // Server independently confirms ownership, active consent, slot, price and unpaid status.
      const { fee, session } = await visit("checkout", { id });
      const sid = "simulation_" + id;
      if (session && session !== sid) throw Error("A different checkout is already active");
      await visit("bind", { id, session: sid });
      return rpc("visit_settle", { v: id, sid, amount_paid: fee, payment: "simulation_payment_" + id, refunded: false });
    },
  };
}
