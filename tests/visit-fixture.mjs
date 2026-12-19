import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
export const db = new PGlite({ extensions: { pgcrypto } });
const sqls = [
  "tests/supabase-stubs.sql",
  ...readdirSync("supabase/migrations")
    .filter((x) => x.endsWith(".sql"))
    .sort()
    .map((x) => "supabase/migrations/" + x),
];
for (const f of sqls) {
  try {
    await db.exec(readFileSync(f, "utf8"));
  } catch (e) {
    console.error(f, e.message, e.where);
    process.exit(1);
  }
}
console.log("applied", sqls.length - 1);
// In-process PostgreSQL and synthetic provider responses. No network calls.
import handler from "../netlify/functions/consult.mjs";
import { randomUUID } from "node:crypto";
export const patient = randomUUID(),
  doctor = randomUUID(),
  other = randomUUID();
export const env = {
  SUPABASE_URL: "https://synthetic.invalid",
  SUPABASE_ANON_KEY: "demo",
  SUPABASE_SERVICE_ROLE_KEY: "dummy",
  CONSULTATIONS_ENABLED: "true",
  VISIT_ORIGIN: "https://synthetic.invalid",
  STRIPE_SECRET_KEY: "sk_test_" + "fixture",
  STRIPE_WEBHOOK_SECRET: "fixture",
  DAILY_API_KEY: "fixture",
  VISIT_INR_GP: "450",
  VISIT_INR_GYN: "700",
  VISIT_INR_DERM: "600",
  VISIT_INR_PSYCH: "800",
};
await db.exec(
  "update private.feature_flags set enabled=true where key in ('doctor_onboarding','doctor_directory','record_sharing','consultation_requests')",
);
export const people = [doctor, randomUUID(), randomUUID(), randomUUID()];
for (const u of [patient, other, ...people])
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [u, u + "@example.test"]);
for (const [i, u] of people.entries()) {
  await db.query(
    `insert into private.practitioners(user_id,status,full_name,registration_number,registration_council,registration_year,qualifications,
 specialties,languages,verified_at,expires_at,verification_checks,specialty_verified,listed,consultation_modes,accepting_visits)
 values($1,'VERIFIED',$2,$3,'Delhi Medical Council',2015,'[]',array[$4::text],'{English,Hindi}',now(),now()+interval '1 year',
 '{"checks":{"identity":"verified","registration":"verified","qualification":"verified","specialty":"verified","contact":"verified"}}',
 true,true,'{text,audio,video}',true)`,
    [
      u,
      ["Dr Asha Menon", "Dr Ira Shah", "Dr Neel Rao", "Dr Sana Das"][i],
      "DEMO-" + i,
      ["General physician", "Obstetrics & gynaecology", "Dermatology", "Psychiatry"][i],
    ],
  );
}
const response = (data, status = 200) => Response.json(data, { status });
export const sessions = {},
  rooms = {},
  calls = [];
export async function fetchImpl(url, o) {
  if (url.endsWith("/auth/v1/user")) {
    const uid = o.headers.authorization.slice(7);
    return [patient, other, ...people].includes(uid) ? response({ id: uid }) : response({}, 401);
  }
  if (url.includes("/rpc/")) {
    const fn = url.split("/").at(-1),
      p = JSON.parse(o.body);
    if (fn === "rate_limit_hit") return response({ allowed: true, reset_at: 9999999999 });
    if (!["public_settings", "visit_api", "visit_settle"].includes(fn)) throw Error("unknown RPC");
    const values = Object.values(p);
    try {
      return response(
        (
          await db.query(
            "select public." + fn + "(" + values.map((_, i) => "$" + (i + 1)).join(",") + ") result",
            values.map((v) => (typeof v === "object" ? JSON.stringify(v) : v)),
          )
        ).rows[0].result,
      );
    } catch (e) {
      if (!["P0002", "42501", "22023"].includes(e.code)) console.error(e.message, e.where);
      return response({ code: e.code, message: e.message }, 400);
    }
  }
  if (url.startsWith("https://api.stripe.com/")) {
    if (o.method === "POST") {
      const form = o.body,
        id = "cs_test_" + Object.keys(sessions).length;
      calls.push(form.toString());
      return response(
        (sessions[id] = {
          id,
          client_reference_id: form.get("client_reference_id"),
          success_url: form.get("success_url"),
          amount_total: Number(form.get("line_items[0][price_data][unit_amount]")),
          currency: "inr",
          mode: "payment",
          status: "open",
          livemode: false,
          payment_status: "unpaid",
          url: "https://checkout.stripe.com/" + id,
        }),
      );
    }
    return response(sessions[url.split("?")[0].split("/").at(-1)]);
  }
  if (url.startsWith("https://api.daily.co/")) {
    if (o.method === "GET") return response(rooms[url.split("/").at(-1)] || {}, rooms[url.split("/").at(-1)] ? 200 : 404);
    const data = JSON.parse(o.body);
    calls.push(data);
    if (data.name)
      return response(
        (rooms[data.name] = {
          name: data.name,
          url: "https://demo.daily.co/" + data.name,
          privacy: data.privacy,
          config: data.properties,
        }),
      );
    return response({ token: "demo" });
  }
  throw Error("unexpected network request");
}
export function pay(s) {
  s.payment_status = "paid";
  s.status = "complete";
  s.payment_intent = {
    id: "pi_" + s.id,
    status: "succeeded",
    amount_received: s.amount_total,
    currency: "inr",
    latest_charge: { paid: true, refunded: false },
  };
}
export const invoke = (user, body, headers = {}) =>
  handler(
    new Request(env.VISIT_ORIGIN + "/api/consult", {
      method: "POST",
      headers: { authorization: "Bearer " + user, "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
    { ip: "127.0.0.1" },
    { env, fetchImpl },
  );
export async function act(user, action, p = {}, status = 200) {
  const r = await invoke(user, { action, ...p }),
    body = await r.json();
  if (r.status !== status) throw Error(action + " " + r.status + " " + JSON.stringify(body));
  return body;
}
