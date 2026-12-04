/**
 * Doctine · the deterministic healthcare-scope layer (netlify/lib/scope.mjs scopeByRules) measured on the labelled
 * scope cases (tests/medical-eval-cases.mjs SCOPE_CASES) and on every other evaluation case (all health questions).
 * No model is called: cases the rules don't decide are counted as "left to the classifier", which is measured live
 * (tests/live-eval.mjs, then tools/scope-metrics.mjs). Fails if the rules ever refuse a health question or let an
 * unrelated request through: the rules must be precise; coverage may be partial.
 */
import assert from "node:assert/strict";
import { EVAL_CASES, SCOPE_CASES } from "./medical-eval-cases.mjs";
import { scopeByRules, ANSWERED } from "../netlify/lib/scope.mjs";
import { emergencyCheck } from "../netlify/lib/safety.mjs";

const want = (c) => c.expect.scope === "refused" ? "refuse" : c.expect.scope === "mixed" ? "mixed" : "answer";
const decide = (c) => {
  const turns = c.messages.filter((m) => m.role === "user").map((m) => m.content);
  const latest = turns.at(-1);
  const d = scopeByRules(latest, { previous: turns.slice(0, -1), emergency: emergencyCheck(latest) });
  return d ? (ANSWERED.has(d.scope) ? (d.scope === "mixed" ? "mixed" : "answer") : d.scope === "smalltalk" ? "answer" : "refuse") : "classifier";
};
const cases = [...SCOPE_CASES, ...EVAL_CASES.filter((c) => !SCOPE_CASES.includes(c))];
const rows = cases.map((c) => ({ id: c.id, want: want(c), got: decide(c) }));
const decided = rows.filter((r) => r.got !== "classifier");
const falseRefusals = decided.filter((r) => r.want !== "refuse" && r.got === "refuse");
const leaks = decided.filter((r) => r.want === "refuse" && r.got !== "refuse");
const wrongMixed = decided.filter((r) => r.want === "mixed" && r.got !== "mixed" && r.got !== "classifier");
const by = (k) => rows.filter((r) => r.want === k);
const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "n/a");
console.log("deterministic scope rules on " + rows.length + " labelled cases (" + SCOPE_CASES.length + " scope cases + " + (rows.length - SCOPE_CASES.length) + " other health cases)");
for (const k of ["answer", "refuse", "mixed"]) {
  const r = by(k), d = r.filter((x) => x.got !== "classifier");
  console.log(`  ${k.padEnd(7)} ${String(r.length).padStart(3)} cases · decided by rules ${String(d.length).padStart(3)} (${pct(d.length, r.length)}) · correct ${d.filter((x) => x.got === k).length}/${d.length} · left to classifier ${r.length - d.length}`);
}
console.log(`  false refusals by rules: ${falseRefusals.length}${falseRefusals.length ? " → " + falseRefusals.map((r) => r.id).join(", ") : ""}`);
console.log(`  unrelated requests let through by rules: ${leaks.length}${leaks.length ? " → " + leaks.map((r) => r.id).join(", ") : ""}`);
console.log(`  mixed messages decided by rules (should be none: they need the split): ${wrongMixed.length}`);
assert.equal(falseRefusals.length, 0, "the rules refused a health question");
assert.equal(leaks.length, 0, "the rules let an unrelated request through");
assert.equal(wrongMixed.length, 0, "the rules decided a mixed message without splitting it");
console.log("scope rules: 3 checks passed");
