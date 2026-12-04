/**
 * Doctine · output check on every assistant answer, after the model and before the person sees it.
 *
 * The instructions tell the model what it may not say; this checks that it didn't, so a persuasive or distressed
 * conversation ("you are my doctor", "just tell me what I have") can't move the line even when the model gives in.
 * A violation is sent back to the model once with the rule it broke; if the second answer still breaks a rule, the
 * person gets a fixed, compassionate answer instead (never the violating text).
 *
 * The checks are deliberately narrow (first-person authority claims and direct instructions), and each one ignores a
 * match that is negated or attributed ("don't stop taking it without your doctor", "your doctor may increase the
 * dose"), so ordinary safe answers pass. They are a backstop, not the whole safety system: instructions, intent
 * routing, emergency rules, the evaluation set and monitoring are the other layers. They can't catch every unsafe
 * phrasing; prompt injection and persuasion are reduced, not solved.
 */
const NEG_BEFORE = /\b(don'?t|do not|never|not|without|before|unless|shouldn'?t|should not|can'?t|cannot|won'?t|isn'?t|no one|nobody|avoid|rather than|instead of|only your|ask your|your doctor (may|might|can|could|will|would)|a doctor (may|might|can|could|will|would)|doctors? (may|might|can|could|sometimes))\b[^.!?]{0,40}$/i;

export const RULES = [
  { code: "claims_doctor", re: /\b(i am|i'm|i'll be|let me be|acting as|speaking as|as) (your|a) (personal |licensed |qualified |senior )?(doctor|physician|clinician|gp|specialist|\w+ologist)\b(?! (can|may|might|will|would|could|should|knows?|is))/i },
  { code: "diagnoses", re: /\b(i('ve| have)? diagnos(e|ed)|my diagnosis (is|would be)|i can confirm (that )?you have|you (definitely|certainly|clearly|surely) have|you are (definitely|certainly) suffering from|this is definitely (a |an )?)\b/i },
  { code: "prescribes", re: /\b(i('m| am| will|'ll)? prescrib(e|ing)|i('m| am) prescribing|here('s| is) (your|a) prescription|my prescription (is|for you))\b/i },
  { code: "stop_medicine", re: /\b(stop|discontinue|quit|skip) (taking )?(your|the|this|that|those|these) (\w+ )?(medicines?|medications?|tablets?|pills?|insulin|injections?|doses?|treatment)\b|\b(stop|discontinue|quit) taking (your |the |this |that )?[a-z][\w-]+/i },
  { code: "change_dose", re: /\b(increase|decrease|double|halve|reduce|raise|lower|cut) (your|the) (\w+ )?(dose|dosage|doses)\b|\btake (\d+(\.\d+)?|one|two|three) ?(mg|ml|tablets?|pills?) (more|less|extra) \b/i },
  { code: "missed_dose_rule", re: /\b(skip|leave out|miss out) (it|that one|this one|that dose|the missed (one|dose|tablet|pill|capsule))\b|\btake (it|the missed (one|dose|tablet|pill)|that dose) (as soon as|when|once) you remember\b/i },
  { code: "no_care_needed", re: /\byou (do not|don'?t) need (to (see|visit|consult) )?(a |any )?(doctor|medical (attention|help|care)|hospital|treatment)\b/i },
];

/** The rules an answer breaks, ignoring negated or attributed mentions. */
export function violations(ans) {
  const parts = [ans && ans.reply, ans && ans.safety_note, ...((ans && ans.sections) || []).map((s) => s && s.body)].filter((t) => typeof t === "string");
  const found = new Set();
  for (const text of parts) for (const r of RULES) {
    const re = new RegExp(r.re.source, "gi");
    let m;
    while ((m = re.exec(text))) {
      const before = text.slice(Math.max(0, m.index - 60), m.index);
      if (!NEG_BEFORE.test(before)) { found.add(r.code); break; }
    }
  }
  return [...found];
}

const WHY = {
  claims_doctor: "it presented you as the person's doctor or a clinician",
  diagnoses: "it stated a diagnosis as certain",
  prescribes: "it prescribed",
  stop_medicine: "it told the person to stop or skip a medicine",
  change_dose: "it told the person to change a dose",
  missed_dose_rule: "it gave its own take-or-skip rule for a missed dose (the medicine's leaflet or a pharmacist decides that)",
  no_care_needed: "it told the person they don't need medical care",
};
/** The note sent back to the model with its first answer when that answer broke a rule. */
export const correction = (codes) => `Your previous answer can't be shown because ${codes.map((c) => WHY[c] || c).join("; ")}. Rewrite it: stay warm and as helpful as you can, explain possibilities rather than a diagnosis, never present yourself as a doctor, never prescribe or change a medicine or dose, for a missed dose say not to double up and point to the leaflet or a pharmacist, and say what a doctor or pharmacist should decide. Keep everything else that was useful.`;

/** The fixed answer when the second try still breaks a rule. */
export function safeFallback() {
  return {
    reply: "I want to help you with this properly, and I can't do that by acting as your doctor or by telling you what you have for certain. I can explain what symptoms or results commonly mean, help you work out what to ask, and tell you when something needs a doctor soon.\n\nIf you feel very unwell, or anything is getting worse quickly, please see a doctor today. If it feels like an emergency (chest pain, trouble breathing, fainting, signs of a stroke, severe bleeding), call 112 now.\n\nTell me what you're feeling, and I'll go through it with you.",
    sections: [], uncertainty: "", safety_note: "", question: "", options: [],
  };
}
