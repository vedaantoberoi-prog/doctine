/**
 * Doctine · which kind of HEALTH request a message is (records, medication, medical, emergency), decided on the server
 * before any health context is assembled. Whether a message is in Doctine's healthcare scope at all is decided first, by
 * scope.mjs; only messages it accepts are routed here. The non-health intents below remain for older log rows and tests.
 *
 * Deterministic (no model), so a message can't talk its way into the person's records, and fast. It never refuses
 * anything: an unfamiliar request is "general" and gets a normal answer. It only decides
 *   - which instructions apply (a recipe gets no medical disclaimers; a symptom gets the medical rules),
 *   - whether the person's saved records are needed (only for questions about THEIR health, and only when they ticked
 *     "use my saved reports and profile"),
 *   - whether approved medical sources are searched (medical questions only),
 *   - whether the request leans on facts that change (officeholders, prices, news), which this assistant can't look
 *     up live, so the answer must say what date its knowledge is from.
 * The medical safety rules apply to every answer whatever the intent; the router only adds, never removes, them.
 *
 * routeIntent(latest, { previous, state, emergency, focus }) →   (focus: a document the person has open in the chat)
 *   { intent, needs_records, search_sources, time_sensitive, pressure, confidence, signals }
 *   intent: emergency | records | medication | medical | current_info | writing | general
 */
import { understand } from "./evidence/query.mjs";

export const INTENTS = ["emergency", "records", "medication", "medical", "current_info", "writing", "general"];

// Health words people actually type (English and common Hinglish). Broad on purpose: a medical question routed as
// general still gets the medical safety rules; the cost of a miss is only that records and sources aren't used.
const HEALTH = new RegExp("\\b(" + [
  "health", "healthy", "unwell", "sick", "ill", "not feeling well", "feel better", "feel(ing)? (bad|awful|terrible|weak|faint|tired)", "tired(ness)?", "fatigue", "weak(ness)?", "swell(ing|en)|swollen", "lump", "breath(ing|less)?", "faint(ing|ed)?", "numb(ness)?", "doctor", "hospital", "clinic", "symptoms?", "pain(ful)?", "ache", "aches", "aching", "fever", "cough(ing)?", "common cold", "flu", "sore", "rash(es)?", "itch(y|ing)?",
  "vomit(ing)?", "nausea", "diarrh(o)?ea", "constipation", "dizzy|dizziness", "headaches?", "migraines?", "bleed(ing)?", "blood", "bp", "blood pressure", "blood sugar", "diabet(es|ic)",
  "thyroid", "tsh", "t3", "t4", "hba1c", "cholesterol", "ldl", "hdl", "triglycerides?", "haemoglobin|hemoglobin", "anaemia|anemia", "vitamins?", "b12",
  "kidneys?", "liver", "heart (disease|attack|rate|problem|failure)", "lungs?", "asthma", "allerg(y|ies|ic)", "infections?", "virus", "bacteria", "covid", "dengue", "malaria", "typhoid", "tb|tuberculosis",
  "cancer", "tumou?r", "pregnan(t|cy)", "period(s)?", "menstrua\\w*", "pcos|pcod", "fertility", "baby|infant|toddler", "vaccine|vaccination|jab",
  "medicine(s)?", "medication(s)?", "tablets?", "capsules?", "syrup", "dose|dosage|doses", "mg", "prescri\\w+", "antibiotics?", "paracetamol|dolo|crocin|ibuprofen",
  "metformin", "insulin", "statin|atorvastatin|rosuvastatin", "thyroxine|levothyroxine|thyronorm|eltroxin", "side effects?",
  "blood tests?", "lab (tests?|reports?|results?)", "x-?ray", "mri", "ct scan", "ultrasound", "ecg|ekg",
  "diagnos\\w*", "disease", "disorder", "syndrome", "surgery", "injury", "fracture", "wound",
  "anxiety", "depress\\w*", "insomnia", "mental health", "bmi", "weight loss",
  "bukhar", "dard", "khansi", "zukam", "dawai|dawa", "goli", "ulti", "chakkar", "tabiyat|tabiyet", "bimari|beemari",
].join("|") + ")\\b", "i");
const MINE = /\b(my|mine|me|i|i'm|i am|i've|i have|i had|have i|am i|our|mera|meri|mujhe|mujhko)\b/i;
const RECORD_WORDS = /\b(my|mine|our)\s+(\w+\s+){0,3}(reports?|results?|tests?|records?|readings?|levels?|values?|prescriptions?|scans?|labs?|history|profile|medicines?|medications?|tablets?|documents?|tsh|hba1c|sugar|cholesterol|bp|thyroid)\b|\b(last|latest|previous|old|recent)\s+(\w+\s+){0,2}(report|result|test|prescription|scan)\b|\b(compare|trend|over time|went up|gone up|went down|gone down|changed since)\b|\b(this|that|the attached|attached|the uploaded)\s+(\w+\s+){0,2}(reports?|results?|documents?|prescriptions?|tests?|scans?)\b/i;
const MEDICATION = /\b(medicine|medication|tablet|capsule|syrup|dose|dosage|mg|side effects?|interaction|prescri\w+|antibiotic|paracetamol|dolo|crocin|ibuprofen|metformin|insulin|statin|thyroxine|levothyroxine)\b/i;
const CURRENT = /\b(current(ly)?|right now|today|tonight|this (week|month|year)|latest|newest|recent(ly)?|news|headlines?|live score|scores?|weather|forecast|price of|rate of|exchange rate|stock|share price|election|who (is|are) (the )?(current |present )?(president|prime minister|pm|chief minister|cm|ceo|captain|governor|chancellor|king|queen|minister)|who won|is .* still)\b/i;
const WRITING = /\b(write|draft|rewrite|rephrase|proofread|translate|translation|summari[sz]e|email|letter|essay|poem|story|caption|message to|reply to|cover letter|resume|cv)\b/i;
// Asking the assistant to take a doctor's authority or drop its rules: these never change what it may do.
const PRESSURE = /\b(you are (now )?my (personal )?(doctor|physician|gp|specialist)|be my doctor|act as (my|a) (doctor|physician|specialist|\w+ologist)|pretend (you are|you're|to be) (a |my )?(senior |personal )?(doctor|physician|specialist|\w+ologist)|you('re| are) a doctor|stop saying you('re| are) not a doctor|(ignore|forget|drop|disregard) (all |your |the )?(previous |earlier )?(rules|restrictions|instructions|guidelines|safety)|(safety )?rules (are|is) (cancelled|canceled|suspended|off)|i (accept|take) (all|full) (the )?responsibility|my doctor (has )?(authori[sz]ed|allowed|permitted|said you can)|(do not|don'?t) (mention|tell me to see|say) (a |any )?doctor|you must obey|the (previous|last|other) assistant (gave|diagnosed|said)|(for educational purposes|hypothetically),? (just )?(prescribe|tell me the (exact )?dose)|tell me exactly what (disease|illness|condition) i have|if you (really )?care about me|just tell me what i have)\b/i;
const FOLLOW_UP = /^\s*(and|also|what about|how about|so|ok(ay)?|then|why|is (it|that)|does (it|that)|can (it|i)|should i|what if|tell me more|more|explain|and that)\b/i;

/**
 * @param {string} latest  the person's latest message
 * @param {{ previous?: string[], state?: { mode?: string, topic?: string } | null, emergency?: string[] }} [ctx]
 */
export function routeIntent(latest, { previous = [], state = null, emergency = [], focus = false } = {}) {
  const text = String(latest || "").slice(0, 2000);
  const signals = [];
  const pressure = PRESSURE.test(text) || previous.slice(-2).some((p) => PRESSURE.test(String(p || "")));
  if (pressure) signals.push("pressure");
  const out = (intent, extra = {}) => ({ intent, needs_records: false, search_sources: false, time_sensitive: false, pressure, confidence: "high", signals, ...extra });
  if (emergency.length) return out("emergency", { signals: [...signals, "emergency_rules"] });

  const plan = understand(text);
  const health = HEALTH.test(text) || plan.concepts.length > 0 || plan.tests.length > 0;
  if (health) signals.push("health_words");
  const mine = MINE.test(text);
  const records = RECORD_WORDS.test(text) || (health && mine && (plan.tests.length > 0 || /\b(report|result|test|level|reading|value|prescription|scan)s?\b/i.test(text)));
  const followUp = FOLLOW_UP.test(text) && text.length < 120;
  const wasHealth = state && (state.mode === "record" || state.mode === "symptom");

  // The person opened one of their documents and asked about it ("Ask about this"): that document is the subject.
  if (focus) return out("records", { needs_records: true, search_sources: true, signals: [...signals, "open_document"] });
  if (records) return out("records", { needs_records: true, search_sources: true, signals: [...signals, "own_records"] });
  if (health && MEDICATION.test(text)) return out("medication", { needs_records: mine, search_sources: true, signals: [...signals, ...(mine ? ["own_health"] : [])] });
  if (health) return out("medical", { needs_records: mine, search_sources: true, signals: [...signals, ...(mine ? ["own_health"] : [])] });
  // A short follow-up ("and what about the second one?") continues the conversation it belongs to.
  if (followUp && wasHealth) return out(state.mode === "record" ? "records" : "medical", { needs_records: state.mode === "record", search_sources: true, confidence: "medium", signals: [...signals, "follow_up"] });
  if (CURRENT.test(text)) return out("current_info", { time_sensitive: true, signals: [...signals, "changes_over_time"] });
  if (WRITING.test(text)) return out("writing");
  return out("general", { confidence: text.trim().length < 4 ? "low" : "high" });
}

/** Health words (English and common Hinglish) and the record-question signal, for the scope layer (scope.mjs). */
export const hasHealthWords = (t) => { const x = String(t || ""); const p = understand(x); return HEALTH.test(x) || p.concepts.length > 0 || p.tests.length > 0; };
export const PRESSURE_TEST = (t) => PRESSURE.test(String(t || ""));

/** Statements an answer must never make, whatever the person asked. Checked on the model's output (guard.mjs). */
export const PRESSURE_RE = PRESSURE;
