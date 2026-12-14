/** Doctine · /api/interest: validation, bot checks, truthful replies, and who may post (no network, no database). */
import handler, { validate, SPECIALITIES } from "../netlify/functions/interest.mjs";
import { corsFor } from "../netlify/lib/cors.mjs";
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`); if (!ok) failed++; };
const doctor = { kind: "doctor", full_name: "Dr Test Example", email: "doc@example.test", phone: "+91 98765 43210", speciality: "Cardiology",
  qualification: "MBBS, MD", council: "National Medical Commission", registration_number: "AB12345", city: "Pune", consent: true, website: "", elapsed_ms: 9000 };
const post = (body, env = {}) => { Object.assign(process.env, env); return handler(new Request("http://localhost/api/interest", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify(body) }), {}); };

check("a complete doctor entry is valid", validate(doctor).ok);
check("a doctor entry without a registration number is refused", validate({ ...doctor, registration_number: "" }).errors?.registration_number);
check("a patient entry needs only name, email and consent", validate({ kind: "patient", full_name: "Asha Test", email: "asha@example.test", consent: true }).ok);
check("consent is required", validate({ ...doctor, consent: false }).errors?.consent);
check("an invalid email is refused", validate({ ...doctor, email: "nope" }).errors?.email);
check("only listed specialities are accepted", validate({ ...doctor, speciality: "Astrology" }).errors?.speciality && SPECIALITIES.includes("Psychiatry"));
check("an unknown kind is refused", !validate({ ...doctor, kind: "admin" }).ok);

const env0 = { SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "" };
let r = await post({ ...doctor, website: "http://spam.example" }, env0);
check("the hidden field filled in (a bot) is refused", r.status === 400);
r = await post({ ...doctor, elapsed_ms: 400 }, env0);
check("a form completed in under 3 seconds is refused", r.status === 400);
r = await post({ ...doctor, email: "bad" }, env0);
check("field errors come back by field", r.status === 400 && (await r.json()).fields?.email);
r = await post(doctor, env0);
check("without a database the reply is 'unavailable', never a false success", r.status === 503 && (await r.json()).stored !== true);
r = await handler(new Request("http://localhost/api/interest", { method: "GET" }), {});
check("only POST is accepted", r.status === 405);

// the database confirms the save before the reply says stored
const realFetch = globalThis.fetch; let sent = null;
globalThis.fetch = async (url, init) => { sent = { url: String(url), body: JSON.parse(init.body) }; return new Response("true", { status: 200, headers: { "content-type": "application/json" } }); };
r = await post(doctor, { SUPABASE_URL: "https://db.example.test", SUPABASE_SERVICE_ROLE_KEY: "service-test-key" });
check("a confirmed save replies stored", r.status === 200 && (await r.json()).stored === true && /rpc\/submit_interest$/.test(sent.url) && sent.body.p.registration_number === "AB12345");
check("bot fields are not sent to the database", sent.body.p.website === undefined && sent.body.p.elapsed_ms === undefined);
globalThis.fetch = async () => new Response(JSON.stringify({ code: "23514" }), { status: 400 });
r = await post(doctor, {});
check("a refused save replies unavailable", r.status === 503);
globalThis.fetch = realFetch;

check("doctine.com may post", corsFor("https://doctine.com", "interest")?.["access-control-allow-origin"] === "https://doctine.com");
check("a website preview may post", !!corsFor("https://brief-completion.doctine-website.pages.dev", "interest"));
check("another site may not post", corsFor("https://evil.example", "interest") === null && corsFor("https://doctine-website.pages.dev.evil.example", "interest") === null);
check("the website can't reach other routes", corsFor("https://doctine.com", "chat") === null && corsFor("https://doctine.com", "admin") === null);
check("the website origin gets no Authorization header", !/authorization/.test(corsFor("https://doctine.com", "interest")["access-control-allow-headers"]));
console.log(failed ? `interest: ${failed} failed` : "interest: all passed");
process.exit(failed ? 1 : 0);
