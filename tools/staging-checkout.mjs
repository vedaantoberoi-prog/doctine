// Bundled only by build-direct --staging. No credential, live payment or provider callback.
const fees = { "General physician": 45000, "Obstetrics & gynaecology": 70000, Dermatology: 60000, Psychiatry: 80000 };
export function stagingCheckout(url, env) {
  if (url.origin !== "https://doctine-staging.pages.dev" || env.DOCTINE_ENV !== "staging" ||
      env.SUPABASE_URL?.replace(/\/$/, "") !== "https://hmlxqmhqfaxfgbizcjyg.supabase.co" ||
      env.CONSULTATIONS_ENABLED !== undefined || env.STRIPE_SECRET_KEY || env.STRIPE_WEBHOOK_SECRET ||
      env.VISIT_LIVE_PAYMENTS === "true") return undefined;
  return {
    fees,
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
