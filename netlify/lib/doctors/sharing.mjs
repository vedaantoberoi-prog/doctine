/**
 * Doctine · patient-controlled record sharing with a verified doctor: the parts that can be shared, the purposes and
 * the durations. The database (20261127000000_record_sharing.sql) enforces the same lists.
 */
export const SCOPES = Object.freeze({
  profile: { label: "Basic details", hint: "Name, date of birth, age, sex, gender, blood group, height and weight." },
  allergies: { label: "Allergies", hint: "Allergies and reactions you've recorded." },
  medicines: { label: "Medicines", hint: "Current and past medicines, doses and why they were stopped. Includes prescription entries, prescriber, facility and medicine instructions in the doctor brief. No original files." },
  history: { label: "Medical history", hint: "Conditions, past illnesses, surgeries, hospital stays, devices and family history." },
  labs: { label: "Test results", hint: "Lab values from your reports, with the report and date." },
  documents: { label: "List of documents", hint: "Titles and dates of your reports and prescriptions (not the files)." },
});
// Extra choices a patient can make when sharing (20261213010000_doctor_brief). Both off unless ticked.
export const EXTRAS = Object.freeze({
  report_text: { label: "Text read from my reports", hint: "So the doctor can check a value against its page. Only for reports you share above (test results or the list of documents). Not the files." },
  ai_summary: { label: "An AI-written overview for the doctor", hint: "Doctine's AI writes a few short statements from the parts you share, each linked to its source. The parts are sent to our AI provider, Anthropic. Without this, the doctor's summary is built without AI." },
});
export const PURPOSES = Object.freeze({ consultation: "A consultation", second_opinion: "A second opinion", follow_up: "A follow-up", other: "Something else" });
export const DAYS = Object.freeze([1, 7, 30]);
export const CODE = /^[A-Za-z0-9 -]{10,16}$/;
export const cleanCode = (c) => String(c || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();

export const DIRECTORY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validates a directory search (20261214000000_doctor_directory). Returns { ok, filters } or { ok: false, error }. */
export function cleanSearch(b) {
  const f = {}, lim = { specialty: 60, language: 40, city: 60, q: 80 };
  for (const [k, n] of Object.entries(lim)) {
    const v = b && b[k];
    if (v == null || v === "") continue;
    if (typeof v !== "string") return { ok: false, error: "Unexpected search." };
    const t = v.replace(/\s+/g, " ").trim();
    if (t.length > n) return { ok: false, error: "That search is too long." };
    if (t) f[k] = t;
  }
  const off = Number(b && b.offset);
  f.offset = Number.isInteger(off) && off > 0 ? Math.min(off, 1000) : 0;
  return { ok: true, filters: f };
}

/**
 * Validates a share request from the app: to the doctor behind a code, or to a listed doctor chosen in the directory
 * (`doctor`, the directory id). Exactly one of the two. Returns { ok, share } or { ok: false, error }.
 */
export function cleanShare(b) {
  if (!b || typeof b !== "object") return { ok: false, error: "Missing details." };
  const hasCode = b.code != null && b.code !== "", hasDoctor = b.doctor != null && b.doctor !== "";
  if (hasCode === hasDoctor) return { ok: false, error: hasCode ? "Choose either a code or a doctor from the list, not both." : "Enter your doctor's code or choose a doctor from the list." };
  const code = hasCode ? cleanCode(b.code) : null, doctor = hasDoctor ? String(b.doctor) : null;
  if (hasCode && !/^[A-HJ-NP-Z2-9]{10}$/.test(code)) return { ok: false, error: "That code doesn't look right. It has 10 letters and numbers." };
  if (hasDoctor && !DIRECTORY_ID.test(doctor)) return { ok: false, error: "That doctor couldn't be found." };
  const scopes = Array.isArray(b.scopes) ? [...new Set(b.scopes.map(String))] : [];
  if (!scopes.length) return { ok: false, error: "Choose at least one part of your record." };
  if (scopes.some((s) => !Object.prototype.hasOwnProperty.call(SCOPES, s))) return { ok: false, error: "Unknown part of the record." };
  const days = Number(b.days);
  if (!DAYS.includes(days)) return { ok: false, error: "Share for 1, 7 or 30 days." };
  if (!Object.prototype.hasOwnProperty.call(PURPOSES, b.purpose)) return { ok: false, error: "Choose why you're sharing." };
  if (b.confirm !== true) return { ok: false, error: "Please confirm you want to share." };
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 300) : "";
  // Two explicit, separate choices (only an actual `true` counts): the text read from reports, and an AI-written overview.
  const report_text = b.report_text === true, ai_summary = b.ai_summary === true;
  if (report_text && !scopes.some((x) => x === "labs" || x === "documents")) return { ok: false, error: "Report text can only be shared with test results or the list of documents." };
  return { ok: true, share: { code, ...(doctor ? { doctor: doctor.toLowerCase() } : {}), scopes, days, purpose: b.purpose, note, confirm: true, report_text, ai_summary } };
}
