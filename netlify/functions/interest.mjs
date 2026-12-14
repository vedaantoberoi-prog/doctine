/**
 * Doctine · /api/interest — the two interest forms on doctine.com (POST, JSON):
 *   kind "doctor":  a registered practitioner registering interest in the doctor network. This is NOT verification:
 *                   nobody is shown as verified until the separate five-check process is complete.
 *   kind "patient": someone asking to hear when consultations open.
 * Accepted only from doctine.com and its previews (netlify/lib/cors.mjs), rate-limited per visitor, checked here and
 * again in the database (supabase/migrations/20261216000000_interest_list.sql). The reply says "stored" only when the
 * database confirmed the save; otherwise the page says it could not be saved. No documents are accepted.
 */
import { json, readJson, refused, str } from "../lib/ai.mjs";
import { checkRate } from "../lib/ratelimit.mjs";
import { rpc } from "../lib/monitor.mjs";

export const CONSENT_VERSION = "2026-12";
export const SPECIALITIES = Object.freeze(["General medicine", "Internal medicine", "Obstetrics and gynaecology", "Dermatology", "Paediatrics",
  "Cardiology", "Endocrinology", "Orthopaedics", "Neurology", "Psychiatry", "ENT", "Ophthalmology", "Pulmonology", "Gastroenterology",
  "Nephrology", "Other speciality"]);
const EMAIL = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/;
const PHONE = /^\+?[0-9 ()-]{7,20}$/;

/** Checks a submission. Returns { ok, value } or { ok:false, errors:{ field: message } }. */
export function validate(b) {
  const e = {}, kind = b && b.kind;
  if (kind !== "doctor" && kind !== "patient") return { ok: false, errors: { kind: "invalid" } };
  const v = { kind, full_name: str(b.full_name, 120), email: str(b.email, 200).toLowerCase(), phone: str(b.phone, 20), city: str(b.city, 80),
    speciality: str(b.speciality, 80), consent_version: CONSENT_VERSION };
  if (v.full_name.length < 2) e.full_name = "Enter your full name.";
  if (!EMAIL.test(v.email)) e.email = "Enter a valid email address.";
  if (v.phone && !PHONE.test(v.phone)) e.phone = "Enter a phone number with digits only, and an optional +.";
  if (v.speciality && !SPECIALITIES.includes(v.speciality)) e.speciality = "Choose a speciality from the list.";
  if (b.consent !== true) e.consent = "Please confirm that we may contact you about this.";
  if (kind === "doctor") {
    Object.assign(v, { qualification: str(b.qualification, 120), council: str(b.council, 120), registration_number: str(b.registration_number, 40) });
    if (!v.speciality) e.speciality = "Choose your speciality.";
    if (v.qualification.length < 2) e.qualification = "Enter your medical qualification, for example MBBS, MD.";
    if (v.council.length < 2) e.council = "Choose the council you are registered with.";
    if (!/^[A-Za-z0-9 /-]{2,40}$/.test(v.registration_number)) e.registration_number = "Enter your registration number as it appears on your certificate.";
    if (v.city.length < 2) e.city = "Enter the city where you practise.";
  }
  return Object.keys(e).length ? { ok: false, errors: e } : { ok: true, value: v };
}

export default async (req, context) => {
  if (req.method !== "POST") return json({ error: "invalid" }, 405);
  const rl = await checkRate(req, context, "interest");
  if (!rl.allowed) return refused(rl, { error: rl.error });
  const parsed = await readJson(req, 4096);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const b = parsed.body || {};
  // Bots: a field people never see, and a form completed faster than a person could.
  if (str(b.website, 200) || !(Number(b.elapsed_ms) >= 3000)) return json({ error: "invalid" }, 400);
  const v = validate(b);
  if (!v.ok) return json({ error: "invalid_fields", fields: v.errors }, 400);
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: "unavailable" }, 503);
  const r = await rpc("submit_interest", { p: v.value }, 6000);
  return r.ok && r.data === true ? json({ stored: true }) : json({ error: "unavailable" }, 503);
};

export const config = { path: "/api/interest" };
