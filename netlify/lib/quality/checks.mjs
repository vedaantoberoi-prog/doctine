/**
 * Doctine · data-quality checks on one person's own health record.
 *
 * Pure function: it gets the rows (read on the server as the signed-in person, so row-level security decides what is
 * visible) and returns a report for that person only. Nothing here changes a record, guesses a missing value or
 * decides what is medically true: each finding says what looks incomplete, repeated, contradictory, unconfirmed or
 * old, and what the person can do. AI readings are never counted as confirmed facts.
 *
 * Dimensions (Doctine AI brief, part 9): completeness, duplicates, conflicts, confirmation, freshness, provenance.
 * Each check runs only when it applies (no medicines → no medicine checks), and the score is the share of applicable
 * checks that pass, so a short, accurate record scores as well as a long one.
 *
 * Output: { score, checked, passed, dimensions: {name: {checks, passed}}, issues: [...], provenance, version }
 * issue: { code, dimension, severity: "important"|"review"|"info", count, items: [{table, id, label}], title, fix }
 * The admin side only ever receives the codes and counts (see summarize()), never items or labels.
 */
import { observations } from "../gateway/labs.mjs";

export const QUALITY_VERSION = "2026-12-04.1";
export const DIMENSIONS = ["completeness", "duplicates", "conflicts", "confirmation", "freshness", "provenance"];
const DAY = 864e5;
const MAX_ITEMS = 20;

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/\b(tab|tablet|cap|capsule|syp|syrup|inj|injection|tabs|caps)\b\.?/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const ageDays = (d, now) => { const t = Date.parse(d || ""); return Number.isFinite(t) ? Math.floor((now - t) / DAY) : null; };
const label = (s, n = 60) => String(s || "").trim().slice(0, n) || "Untitled";
const groups = (rows, key) => { const m = new Map(); for (const r of rows) { const k = key(r); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
const NUM = /^\s*[<>≤≥]?\s*-?\d+(\.\d+)?\s*$/;

/**
 * @param {object} rows { profile, records, medicines, documents, labs, vitals }
 * @param {object} [opt] { today: "YYYY-MM-DD" } (for tests)
 */
export function qualityReport(rows = {}, { today } = {}) {
  const now = today ? Date.parse(today + "T12:00:00Z") : Date.now();
  const todayStr = new Date(now).toISOString().slice(0, 10);
  const p = rows.profile || {};
  const records = Array.isArray(rows.records) ? rows.records : [];
  const meds = Array.isArray(rows.medicines) ? rows.medicines : [];
  const docs = Array.isArray(rows.documents) ? rows.documents : [];
  const labs = Array.isArray(rows.labs) ? rows.labs : [];
  const vitals = Array.isArray(rows.vitals) ? rows.vitals : [];
  // documents that have page text saved (null: page text couldn't be checked, so the unread check is skipped)
  const textDocs = Array.isArray(rows.pages) ? new Set(rows.pages.map((x) => x.document_id)) : null;
  const ans = p.history_answers && typeof p.history_answers === "object" ? p.history_answers : {};

  const dims = Object.fromEntries(DIMENSIONS.map((d) => [d, { checks: 0, passed: 0 }]));
  const issues = [];
  /** One check. `found` = the items that fail it (empty = passed). */
  const check = (dimension, code, applies, found, { severity, title, fix }) => {
    if (!applies) return;
    dims[dimension].checks++;
    if (!found.length) { dims[dimension].passed++; return; }
    issues.push({ code, dimension, severity, count: found.length, items: found.slice(0, MAX_ITEMS), title: title(found.length), fix });
  };
  const item = (table, r, text) => ({ table, id: r.id || null, label: label(text) });

  const allergies = records.filter((r) => r.kind === "allergy");
  const conditions = records.filter((r) => r.kind === "condition");
  const activeConditions = conditions.filter((r) => r.status !== "resolved");
  const ended = (m) => m.status === "completed" || (m.end_date && m.end_date < todayStr);
  const activeMeds = meds.filter((m) => (m.status || "active") === "active");

  // ── completeness ────────────────────────────────────────────────────────────
  check("completeness", "profile_birth_date_missing", true, p.date_of_birth ? [] : [{ table: "health_profiles", id: null, label: "Date of birth" }], {
    severity: "important", title: () => "Your date of birth is missing",
    fix: "Add it in your profile. Normal ranges and medicine doses depend on age." });
  check("completeness", "profile_sex_missing", true, p.sex_at_birth ? [] : [{ table: "health_profiles", id: null, label: "Sex at birth" }], {
    severity: "review", title: () => "Sex at birth isn't recorded",
    fix: "Add it in your profile, or choose \"prefer not to say\". Some test ranges differ by sex." });
  const allergyAnswered = allergies.length > 0 || String(p.allergies || "").trim() || ["yes", "no", "nka", "not_assessed", "not_sure", "prefer_not"].includes(ans.allergies);
  check("completeness", "allergies_unanswered", true, allergyAnswered ? [] : [{ table: "health_profiles", id: null, label: "Allergies" }], {
    severity: "important", title: () => "You haven't said whether you have allergies",
    fix: "Answer the allergies question in your history, even if the answer is \"none known\". An empty list is never read as \"no allergies\"." });
  const noDose = meds.filter((m) => !ended(m) && (!String(m.dose || "").trim() || /^not recorded$/i.test(String(m.dose).trim())) && !String(m.strength || "").trim());
  check("completeness", "medicine_dose_missing", activeMeds.length > 0, noDose.map((m) => item("medicines", m, m.name)), {
    severity: "review", title: (n) => `${n} current ${n === 1 ? "medicine has" : "medicines have"} no dose or strength`,
    fix: "Copy the dose exactly as written on the prescription or the pack." });
  const undated = docs.filter((d) => !d.document_date);
  check("completeness", "document_date_missing", docs.length > 0, undated.map((d) => item("documents", d, d.title)), {
    severity: "info", title: (n) => `${n} ${n === 1 ? "document has" : "documents have"} no date`,
    fix: "Add the date printed on the report or prescription, so results line up on your timeline." });
  // a document with no text, no details and no results can't be used by Doctine AI: it isn't "normal", it is unread
  const unread = textDocs ? docs.filter((d) => !textDocs.has(d.id) && !(d.fields && typeof d.fields === "object" && Object.keys(d.fields).length) && !labs.some((l) => l.document_id === d.id)) : [];
  check("completeness", "document_unread", !!textDocs && docs.length > 0, unread.map((d) => item("documents", d, d.title)), {
    severity: "important", title: (n) => `${n} ${n === 1 ? "document hasn't" : "documents haven't"} been read yet`,
    fix: "Nothing from these has been saved, so Doctine AI can't use them. In Medical records, choose \"Read them now\", or open each one and choose \"Read this document\" or \"Add details\"." });
  const noUnit = labs.filter((l) => NUM.test(String(l.value || "")) && !String(l.unit || "").trim());
  check("completeness", "lab_unit_missing", labs.length > 0, noUnit.map((l) => item("lab_results", l, l.test)), {
    severity: "review", title: (n) => `${n} lab ${n === 1 ? "value has" : "values have"} no unit`,
    fix: "Check the unit on the paper report (for example mg/dL or mmol/L). A number without its unit can be misread." });

  // ── duplicates ─────────────────────────────────────────────────────────────
  const dupMeds = [...groups(activeMeds, (m) => norm(m.name)).values()].filter((g) => g.length > 1).flat();
  check("duplicates", "medicine_duplicate", activeMeds.length > 1, dupMeds.map((m) => item("medicines", m, m.name)), {
    severity: "review", title: (n) => `${n} current medicines appear more than once`,
    fix: "If they are the same medicine, keep one entry. If you really take both (for example two strengths), keep both." });
  const dupRecs = [...groups(records.filter((r) => r.kind !== "family"), (r) => r.kind + "|" + norm(r.title)).values()].filter((g) => g.length > 1).flat();
  check("duplicates", "record_duplicate", records.length > 1, dupRecs.map((r) => item("health_records", r, r.title)), {
    severity: "info", title: (n) => `${n} history entries look repeated`,
    fix: "Merge entries that describe the same thing." });
  const dupFiles = [...groups(docs, (d) => d.file_hash || null).values()].filter((g) => g.length > 1).flat();
  check("duplicates", "document_duplicate", docs.length > 1, dupFiles.map((d) => item("documents", d, d.title)), {
    severity: "info", title: (n) => `${n} documents were uploaded more than once`,
    fix: "These have the same file. You can delete the extra copies." });

  // ── conflicts ──────────────────────────────────────────────────────────────
  const saidNone = ans.allergies === "nka" || ans.allergies === "no";
  check("conflicts", "allergy_answer_conflict", saidNone, allergies.map((r) => item("health_records", r, r.title)), {
    severity: "important", title: () => "You answered \"no known allergies\" but have allergies listed",
    fix: "Update the allergies answer, or remove entries that are wrong. Allergy information is used for safety." });
  check("conflicts", "condition_answer_conflict", ans.conditions === "no", activeConditions.map((r) => item("health_records", r, r.title)), {
    severity: "review", title: () => "You answered \"no long-term conditions\" but have conditions listed",
    fix: "Update your answer or the list so they agree." });
  const pastEnd = activeMeds.filter((m) => m.end_date && m.end_date < todayStr);
  check("conflicts", "medicine_past_end_date", activeMeds.length > 0, pastEnd.map((m) => item("medicines", m, m.name)), {
    severity: "review", title: (n) => `${n} ${n === 1 ? "medicine is" : "medicines are"} marked current but ${n === 1 ? "its" : "their"} end date has passed`,
    fix: "Mark it as finished, or change the end date if you still take it." });
  const sameTest = [...groups(labs, (l) => l.document_id && norm(l.test) ? l.document_id + "|" + norm(l.test) : null).values()]
    .filter((g) => g.length > 1 && new Set(g.map((l) => String(l.value || "").trim())).size > 1).flat();
  check("conflicts", "lab_value_conflict", labs.length > 1, sameTest.map((l) => item("lab_results", l, l.test)), {
    severity: "review", title: (n) => `${n} readings of the same test in the same report disagree`,
    fix: "Check the paper report and keep the value printed there." });
  const latestWeight = vitals.filter((v) => v.kind === "weight" && ageDays(v.measured_at, now) !== null && ageDays(v.measured_at, now) <= 90)
    .sort((a, b) => String(b.measured_at).localeCompare(String(a.measured_at)))[0];
  const w = Number(p.weight_kg);
  const weightOff = latestWeight && w > 0 && Math.abs(Number(latestWeight.value) - w) / w > 0.1;
  check("conflicts", "weight_conflict", !!(latestWeight && w > 0), weightOff ? [{ table: "health_profiles", id: null, label: "Weight" }] : [], {
    severity: "info", title: () => "The weight in your profile differs from your latest weight reading by more than 10%",
    fix: "Update the profile weight if it has changed." });

  // ── confirmation (AI readings are not facts until the person checks them) ──
  const obs = observations(docs, labs);
  const unconfirmed = obs.filter((o) => o.verification === "ai_extracted_unconfirmed");
  check("confirmation", "lab_unconfirmed", obs.length > 0, unconfirmed.map((o) => ({ table: "documents", id: o.source && o.source.document_id || null, label: label(o.test) })), {
    severity: "review", title: (n) => `${n} lab ${n === 1 ? "value was" : "values were"} read by AI and not yet checked by you`,
    fix: "Open the report and confirm each value against the paper. Unchecked AI readings are not shared with the assistant." });
  const lowConfMeds = meds.filter((m) => !ended(m) && m.source_document_id && m.source_confidence === "low");
  check("confirmation", "medicine_low_confidence", meds.some((m) => m.source_document_id), lowConfMeds.map((m) => item("medicines", m, m.name)), {
    severity: "review", title: (n) => `${n} ${n === 1 ? "medicine was" : "medicines were"} read from a prescription with low confidence`,
    fix: "Check the name and dose with your pharmacist or the prescription." });

  // ── freshness ──────────────────────────────────────────────────────────────
  const oldMeds = activeMeds.filter((m) => { const a = ageDays(m.updated_at || m.start_date, now); return a !== null && a > 180; });
  check("freshness", "medicines_not_reviewed", activeMeds.length > 0, oldMeds.map((m) => item("medicines", m, m.name)), {
    severity: "info", title: (n) => `${n} current ${n === 1 ? "medicine hasn't" : "medicines haven't"} been reviewed in over 6 months`,
    fix: "Check you still take them at the same dose." });
  const weightAge = Math.min(...[latestWeight ? ageDays(latestWeight.measured_at, now) : null, w > 0 ? ageDays(p.updated_at, now) : null].filter((x) => x !== null), Infinity);
  check("freshness", "weight_old", w > 0 || !!latestWeight, Number.isFinite(weightAge) && weightAge > 365 ? [{ table: "health_profiles", id: null, label: "Weight" }] : [], {
    severity: "info", title: () => "Your weight was last recorded over a year ago", fix: "Add a current weight." });
  const labDocs = docs.filter((d) => d.category === "Lab report" && d.document_date);
  const newestLab = labDocs.map((d) => d.document_date).sort().pop();
  check("freshness", "labs_old", labDocs.length > 0, newestLab && ageDays(newestLab, now) > 365 ? [{ table: "documents", id: null, label: "Latest lab report " + newestLab }] : [], {
    severity: "info", title: () => "Your newest lab report is over a year old",
    fix: "Nothing to fix in the record. If your doctor asked for regular tests, add the newest report." });

  // ── provenance (where each item came from; reported, and checked only for missing sources) ──
  const SRC = { user: "self_reported", import: "self_reported", clinician: "clinician", document: "from_document" };
  const provenance = { self_reported: 0, clinician: 0, from_document: 0, ai_unconfirmed: unconfirmed.length, person_confirmed: obs.length - unconfirmed.length };
  for (const r of records) provenance[SRC[r.source] || "self_reported"]++;
  for (const m of meds) provenance[m.source_document_id ? "from_document" : "self_reported"]++;
  const lostSource = records.filter((r) => r.source === "document" && !r.source_document_id);
  check("provenance", "record_source_missing", records.some((r) => r.source === "document"), lostSource.map((r) => item("health_records", r, r.title)), {
    severity: "info", title: (n) => `${n} ${n === 1 ? "entry says it" : "entries say they"} came from a document that is no longer in your record`,
    fix: "The original document was deleted. Keep the entry only if you can still check it." });

  const checked = Object.values(dims).reduce((a, d) => a + d.checks, 0), passed = Object.values(dims).reduce((a, d) => a + d.passed, 0);
  const order = { important: 0, review: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count);
  return { version: QUALITY_VERSION, score: checked ? Math.round((100 * passed) / checked) : 100, checked, passed, dimensions: dims, issues, provenance };
}

/** What may leave the person's report for operations: the codes and counts only (no items, labels or ids). */
export function summarize(report) {
  const issues = {};
  for (const i of report.issues || []) issues[i.code] = Math.min(i.count, 999);
  return { version: report.version, score: report.score, checked: report.checked, passed: report.passed, issues };
}
