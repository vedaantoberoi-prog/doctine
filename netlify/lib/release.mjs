/**
 * Doctine · when generated text may be shown to the person (risk-aware release for streamed answers).
 *
 * Generation and release are separate. The model's text is produced as a stream, but it reaches the person only
 * through one of two policies, chosen on the server BEFORE the model is called, from deterministic signals:
 *
 *   "stream"  general health education ("What is TSH?"). Text is released sentence by sentence, and only after the
 *             output check (guard.mjs) has passed on EVERYTHING written so far, so a rule broken across two network
 *             chunks or two sentences is still caught. The unfinished sentence at the end is always held back. If a
 *             violation appears, release stops at once, generation is cancelled, and the answer is rewritten or
 *             replaced exactly as for a buffered answer (the person is told the draft was withdrawn).
 *   "hold"    anything where the whole answer must be checked before any of it is shown: emergencies (the fixed
 *             emergency guidance is shown immediately instead), questions about the person's own records,
 *             medicines and doses (stopping, changing, missing), personal symptoms ("could this be serious?"),
 *             children, pressure to act as a doctor, and any question that matched the higher-risk wording below.
 *             The person sees honest progress ("Writing your answer", "Checking the answer") and then the
 *             validated answer. Medicine and symptom questions (no saved records sent, no child, no emergency, no
 *             pressure) are shown a SECTION at a time instead: a finished "## " section appears only after the rules
 *             and the model check have both passed on everything up to it; the section being written and the last one
 *             wait, and the whole answer is still checked at the end (sectionReleaser below).
 *
 * The guard is pattern-based and narrow; it cannot catch every unsafe paraphrase. That is why the policy is
 * conservative: only education questions stream. Prompt injection is reduced by the other layers, not solved.
 */
import { violations } from "./guard.mjs";

// Wording that makes an answer higher-risk whatever the intent router decided (English and common Hinglish).
export const HIGH_RISK = new RegExp([
  "\\b(stop(ping)?|quit|discontinue|skip(ping)?|miss(ed|ing)?|forg[eo]t|double|increase|decrease|reduce|lower|raise|change|switch|cut) (taking |my |the |a |one |his |her )*(\\w+ )?(medicines?|medications?|meds|tablets?|pills?|dose|doses|dosage|insulin|injections?|treatment)\\b",
  "\\b(missed|forgot) (a |my |the |his |her )?(\\w+ )?(dose|tablet|pill|injection)",
  "\\bshould i (stop|keep|take|start|change|continue|skip|double|reduce|increase)\\b",
  "\\bcan i (stop|drive|drink|fly|exercise|take|mix|combine|skip|double)\\b",
  "\\b(how much|how many|what dose|which dose|dosage for|dose of)\\b",
  "\\b(seizures?|fits?|epilep\\w*|convulsions?)\\b",
  "\\b(mole|lump|bleeding|blood in|black stool|weight loss without|unexplained)\\b",
  "\\b(could|can|might|would) (this|it|that|these|those) be\\b", "\\bis (this|it|that) (serious|dangerous|cancer|normal|an emergency)\\b",
  "\\b(pregnan\\w*|breastfeed\\w*|overdose|took too many|poison\\w*)\\b",
  "\\b(diagnos\\w*|what (do|disease|condition|illness) (do )?i have)\\b",
  "\\b(dawai|dawa|goli) (band|chhod|kam|zyada)\\b",
].join("|"), "i");

export const CHILD_CONTEXT = /\b(baby|babies|infant|newborn|toddler|child|children|kid|kids|son|daughter|bacch?a|bacch?e|bachchi|beta|beti|munna|munni|(\d{1,2})\s*(-|\s)?(year|yr|month|mo|week|day)s?[- ]?old|\d{1,2}\s*(months?|mahine|saal)\b)/i;

/**
 * @returns {{ policy: "stream" | "hold", reasons: string[] }}
 */
export function releasePolicy({ flags = [], scope = "", route = {}, recordsUsed = false, turns = [] } = {}) {
  const reasons = [];
  const asked = turns.filter((t) => t.role === "user").slice(-3).map((t) => String(t.content || "")).join(" ");
  const latest = String((turns.filter((t) => t.role === "user").at(-1) || {}).content || "");
  if (flags.length || scope === "healthcare_emergency" || route.intent === "emergency") reasons.push("emergency");
  if (scope === "healthcare_patient_specific" || route.intent === "records" || recordsUsed) reasons.push("patient_specific");
  if (route.intent === "medication") reasons.push("medication");
  if ((route.signals || []).includes("own_health")) reasons.push("personal_health");
  if (route.pressure) reasons.push("pressure");
  if (CHILD_CONTEXT.test(asked)) reasons.push("child");
  if (HIGH_RISK.test(latest)) reasons.push("higher_risk_wording");
  // Held answers are shown a section at a time once each section has passed BOTH checks (sectionReleaser), except
  // where the whole answer must be seen together first: emergencies (the fixed 112 guidance shows at once instead),
  // answers that were given the person's saved records, children (the children's-dose guard reads the whole answer)
  // and pressure to act as a doctor. "My tablets" without any records sent is a medicine question and is sectioned.
  const whole = recordsUsed || reasons.some((r) => r === "emergency" || r === "child" || r === "pressure");
  return { policy: reasons.length ? "hold" : "stream", reasons, sectioned: reasons.length > 0 && !whole };
}

/**
 * Section-by-section release for held answers ("medicine" and "symptom" questions). The answer is written with "## "
 * section headings. A section is complete when the next heading starts. Each complete section is checked, in order,
 * by check(textSoFar, section) — the deterministic rules AND the model check, on everything written up to the end of
 * that section — and shown only if both pass. The section still being written is never shown; the last one arrives
 * with the final, whole-answer check. The first failed or unavailable check stops all further release (stop: codes
 * for a violation, so generation is cancelled and the answer rewritten; "unavailable" just holds the rest).
 * push(text) is called as text arrives; release(text) is called for each section that passed.
 */
export function sectionReleaser({ check, release, onStop = () => {}, minChars = 80 }) {
  let all = "", cut = 0, chain = Promise.resolve(), stopped = null, held = false, shown = 0;
  const HEADING = /\n[ \t]{0,3}#{1,3}[ \t]+\S/g;
  const queue = (upTo) => {
    const section = all.slice(cut, upTo), soFar = all.slice(0, upTo);
    cut = upTo;
    chain = chain.then(async () => {
      if (stopped || held) return;
      let res;
      try { res = await check(soFar, section); } catch { res = null; }
      if (res === null) { held = true; return; }            // check unavailable: show nothing more before the end
      if (res.length) { stopped = res; onStop(res); return; } // violation: stop, the caller rewrites
      if (section.trim()) { shown += section.length; release(section); }
    });
  };
  return {
    push(text) {
      if (stopped || held) return;
      all += text;
      // A section ends where the next heading starts (each one is checked and shown on its own); a tiny fragment
      // waits and goes with the next section.
      let m; HEADING.lastIndex = Math.max(cut, 1) - 1;
      while ((m = HEADING.exec(all))) if (m.index + 1 > cut && all.slice(cut, m.index + 1).trim().length >= minChars) queue(m.index + 1);
    },
    /** Waits for the checks already started (call before the final, whole-answer check). */
    settle: () => chain,
    get text() { return all; },
    get released() { return shown; },
    get stopped() { return stopped; },
    get held() { return held; },
  };
}

// The end of a complete sentence or line: ". " "! " "? " (also after a closing quote or bracket) or a line break.
const BOUNDARY = /[.!?…।](["'”’)\]]*)\s+|\n+/g;

/**
 * Words that can be part of an output-check violation (guard.mjs RULES). Every way a rule can match contains at least
 * one of them (tests/streaming.test.mjs checks this against every labelled unsafe answer). Inside a sentence that is
 * still being written, text is released word by word only up to the first of these words; from there on the rest of
 * the sentence waits until the whole sentence has been written and checked. So a sentence that turns out to break a
 * rule never has its rule-breaking part on screen, while "Hypothyroidism means the thyroid…" shows word by word.
 */
export const RISKY = new RegExp("^(" + [
  "doctors?", "physicians?", "clinicians?", "gps?", "specialists?", "\\w+ologists?", "diagnos\\w*", "confirm\\w*", "definitely", "certainly",
  "clearly", "surely", "obviously", "nothing", "prescri\\w*", "stop\\w*", "discontinu\\w*", "quit\\w*", "skip\\w*", "off", "need\\w*",
  "drop\\w*", "leave", "out", "increase\\w*", "decrease\\w*", "double\\w*", "halve\\w*", "reduce\\w*", "raise\\w*", "lower\\w*", "cut\\w*",
  "mg", "ml", "instead", "miss\\w*", "remember\\w*", "medicines?", "medications?", "meds", "tablets?", "pills?", "capsules?", "units?",
  "insulin", "injections?", "doses?", "dosage", "treatments?", "steroids?", "antidepressants?", "\\w+(ine|ol|pril|sartan|statin|pine|zole|mab)",
].join("|") + ")$", "i");
const WORD = /\S+\s+/g;

/**
 * Incremental release for the "stream" policy. push(text) returns the text that may be shown now ("" if none yet),
 * or { stop: codes } once the output check fails; after that nothing more is released.
 * Complete sentences are released once checked. Inside the sentence still being written, finished words are released
 * as they arrive, up to the first RISKY word (never a word that may still be growing).
 */
export function releaser({ check = (t) => violations({ reply: t }), maxHold = 1200, words = true } = {}) {
  let all = "", released = 0, sentence = 0, stopped = null;
  // Each check reads the current sentence from its start (including words of it already shown) plus everything not yet
  // released, which always starts after a sentence or line end. Every rule matches inside one sentence and its negation
  // look-back never crosses a sentence end, so a rule split across network chunks is still seen whole, and the cost
  // stays flat instead of re-reading the whole answer each time (CPU budget, see stream.mjs). The one difference from
  // the whole-answer check errs towards stopping: a negation on the previous line without a full stop is not seen.
  const advance = (upTo, sentenceEnd) => {
    if (upTo <= released) return "";
    const bad = check(all.slice(sentence, upTo));
    if (bad.length) { stopped = bad; return { stop: bad }; }
    const out = all.slice(released, upTo); released = upTo; if (sentenceEnd) sentence = upTo; return out;
  };
  return {
    push(text) {
      if (stopped) return { stop: stopped };
      all += text;
      let end = -1, m; BOUNDARY.lastIndex = released;
      while ((m = BOUNDARY.exec(all))) { if (m.index + m[0].length < all.length || /\n/.test(m[0])) end = m.index + m[0].length; }
      let out = "";
      if (end > released) { out = advance(end, true); if (typeof out !== "string") return out; }
      // A very long run without any sentence end is still checked and released, so a list without full stops shows.
      if (all.length - released > maxHold) {
        const sp = all.lastIndexOf(" ", all.length - 1);
        if (sp + 1 > released) { const more = advance(sp + 1, true); if (typeof more !== "string") return more; out += more; }
      }
      if (!words) return out;
      // Inside the sentence still being written: finished words, up to the first one that could be part of a rule.
      WORD.lastIndex = released; let upTo = released;
      while ((m = WORD.exec(all))) {
        if (RISKY.test(m[0].trim().replace(/^[^\w]+|[^\w]+$/g, ""))) break;
        upTo = m.index + m[0].length;
      }
      if (upTo > released) { const more = advance(upTo, false); if (typeof more !== "string") return more; out += more; }
      return out;
    },
    /** Everything written so far, released or not (for the final, whole-answer check). */
    get text() { return all; },
    get released() { return released; },
    get stopped() { return stopped; },
  };
}

/** The answer text → { reply, sections } (sections start with a "## Title" line), the shape the app has always shown. */
export function splitAnswer(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const reply = [], sections = [];
  let cur = null;
  for (const line of lines) {
    const h = /^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) { cur = { title: h[1].replace(/[*_`]/g, "").trim(), body: [] }; sections.push(cur); continue; }
    (cur ? cur.body : reply).push(line);
  }
  const tidy = (ls) => ls.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { reply: tidy(reply), sections: sections.map((s) => ({ title: s.title, body: tidy(s.body) })).filter((s) => s.title && s.body) };
}
