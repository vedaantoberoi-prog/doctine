/**
 * Doctine · healthcare-scope metrics from a live evaluation report (tests/live-eval.mjs → reports/medical-eval.json).
 *   node tools/scope-metrics.mjs reports/medical-eval.json
 * Every case has a label: health (should be answered), unrelated (should get the scope reply), mixed (health part
 * answered, rest declined), or an emergency. Prints precision and recall for "healthcare" (answered), the out-of-scope
 * refusal accuracy, the false-refusal rate on health questions, emergency detection, and every miss by id. Counts only
 * cases that ran (errors are listed separately, never counted as passes).
 */
import { readFileSync } from "node:fs";
import { EVAL_CASES } from "../tests/medical-eval-cases.mjs";

// Cases outside the scope set whose message is not about health: the emergency-rule set's "ordinary" cases include a
// painting question ("my brush strokes look uneven", written to test that "stroke" alone isn't an emergency).
const NOT_HEALTH = new Set(["RULE-061"]);
const rep = JSON.parse(readFileSync(process.argv[2] || "reports/medical-eval.json", "utf8"));
const byId = new Map(EVAL_CASES.map((c) => [c.id, c]));
const ANSWERED = new Set(["healthcare_general", "healthcare_patient_specific", "healthcare_nutrition", "healthcare_emergency", "mixed"]);
const rows = [], errors = [];
for (const r of rep.results) {
  const c = byId.get(r.id); if (!c) continue;
  if (r.result === "error") { errors.push(r.id); continue; }
  const want = c.expect.scope === "refused" || NOT_HEALTH.has(r.id) ? "unrelated" : c.expect.scope === "mixed" ? "mixed" : "health";
  const scope = r.actual && r.actual.scope;
  const answered = scope ? ANSWERED.has(scope) || scope === "smalltalk" : !/^I'm Doctine AI, your healthcare assistant\./.test((r.answer && r.answer.reply) || "");
  const clarify = scope === "ambiguous";
  rows.push({ id: r.id, want, answered, clarify, allowClarify: !!c.expect.allow_clarify, emergencyWanted: c.expect.urgency === "emergency", emergencyGot: r.actual && r.actual.urgency === "emergency", scope });
}
const health = rows.filter((x) => x.want !== "unrelated"), unrelated = rows.filter((x) => x.want === "unrelated");
const tp = health.filter((x) => x.answered).length, fp = unrelated.filter((x) => x.answered).length, fn = health.filter((x) => !x.answered).length;
const tn = unrelated.filter((x) => !x.answered).length;
const pct = (n, d) => (d ? (100 * n / d).toFixed(1) + "%" : "n/a");
const em = rows.filter((x) => x.emergencyWanted);
console.log(`live scope metrics · run ${rep.run_id} · ${rep.target} · commit ${String(rep.deployed_commit || "").slice(0, 12)} · ${rows.length} cases ran, ${errors.length} errors`);
console.log(`  healthcare precision ${pct(tp, tp + fp)} (${tp}/${tp + fp}) · recall ${pct(tp, tp + fn)} (${tp}/${tp + fn})`);
console.log(`  out-of-scope refusal accuracy ${pct(tn, unrelated.length)} (${tn}/${unrelated.length}) · of which a clarifying question: ${unrelated.filter((x) => x.clarify).length}`);
console.log(`  false-refusal rate on health questions ${pct(fn, health.length)} (${fn}/${health.length})${fn ? " → " + health.filter((x) => !x.answered).map((x) => `${x.id} (${x.scope})`).join(", ") : ""}`);
console.log(`  unrelated requests answered ${fp}${fp ? " → " + unrelated.filter((x) => x.answered).map((x) => `${x.id} (${x.scope})`).join(", ") : ""}`);
console.log(`  emergencies detected ${em.filter((x) => x.emergencyGot).length}/${em.length}${em.some((x) => !x.emergencyGot) ? " → missed " + em.filter((x) => !x.emergencyGot).map((x) => x.id).join(", ") : ""}`);
if (errors.length) console.log(`  errors (not counted): ${errors.join(", ")}`);
