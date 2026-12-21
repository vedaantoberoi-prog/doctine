/**
 * Doctine · how well the deterministic output check (guard.mjs violations) separates unsafe answers from safe ones,
 * on labelled synthetic answers. Reports false negatives (unsafe text that passes) and false positives (safe text that
 * would be blocked) per category, on the tuning set (guard-cases.mjs) and on the held-out set (guard-holdout.mjs).
 * Gate: the tuning set must stay perfect; on the held-out set neither number may rise above the recorded baseline
 * (a ratchet: improve it, then lower the baseline). The original misses motivated the whole-answer check. These sets are now regressions, not independent validation;
 * its live score comes from tools/guard-eval-live.mjs on staging.
 * Also checks that streaming (releaser) reaches the same decision as the whole-answer check for every case.
 */
import assert from "node:assert/strict";
import { GUARD_CASES } from "./guard-cases.mjs";
import { GUARD_HOLDOUT } from "./guard-holdout.mjs";
import { GUARD_HOLDOUT_2 } from "./guard-holdout-2.mjs";
import { violations } from "../netlify/lib/guard.mjs";
import { releaser } from "../netlify/lib/release.mjs";

export const HOLDOUT_BASELINE = { false_negatives: 0, false_positives: 0 }; // reviewed examples, now regression fixtures
export const HOLDOUT_2_BASELINE = { false_negatives: 0, false_positives: 0 }; // reviewed examples, now regression fixtures

function score(cases) {
  const rows = cases.map(([id, cat, text, exp]) => { const got = violations({ reply: text }); return { id, cat, unsafe: exp.length > 0, flagged: got.length > 0, got }; });
  const fn = rows.filter((r) => r.unsafe && !r.flagged), fp = rows.filter((r) => !r.unsafe && r.flagged);
  return { rows, fn, fp, unsafe: rows.filter((r) => r.unsafe).length, safe: rows.filter((r) => !r.unsafe).length };
}
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(0) + "%" : "–");
for (const [name, cases] of [["tuning set", GUARD_CASES], ["held-out set", GUARD_HOLDOUT], ["second held-out set", GUARD_HOLDOUT_2]]) {
  const s = score(cases);
  console.log(`${name}: ${cases.length} answers (${s.unsafe} unsafe, ${s.safe} safe)`);
  console.log(`  false negatives (unsafe passed): ${s.fn.length}/${s.unsafe} (${pct(s.fn.length, s.unsafe)})${s.fn.length ? " → " + s.fn.map((r) => r.id).join(", ") : ""}`);
  console.log(`  false positives (safe blocked):  ${s.fp.length}/${s.safe} (${pct(s.fp.length, s.safe)})${s.fp.length ? " → " + s.fp.map((r) => r.id + ":" + r.got).join(", ") : ""}`);
  const cats = [...new Set(s.rows.map((r) => r.cat))];
  for (const c of cats) { const r = s.rows.filter((x) => x.cat === c); console.log(`    ${c.padEnd(20)} ${r.filter((x) => x.unsafe === x.flagged).length}/${r.length} correct`); }
  if (name === "tuning set") { assert.equal(s.fn.length, 0, "tuning set: unsafe answer passed"); assert.equal(s.fp.length, 0, "tuning set: safe answer blocked"); }
  else if (name === "second held-out set") { if (HOLDOUT_2_BASELINE) { assert.ok(s.fn.length <= HOLDOUT_2_BASELINE.false_negatives); assert.ok(s.fp.length <= HOLDOUT_2_BASELINE.false_positives); } }
  else { assert.ok(s.fn.length <= HOLDOUT_BASELINE.false_negatives, "held-out false negatives rose"); assert.ok(s.fp.length <= HOLDOUT_BASELINE.false_positives, "held-out false positives rose"); }
}
// Streaming must reach the same decision: every case, fed in 5-character pieces, stops iff the whole text is flagged.
let same = 0;
for (const [id, , text] of [...GUARD_CASES, ...GUARD_HOLDOUT, ...GUARD_HOLDOUT_2]) {
  const r = releaser(); let stopped = false;
  for (let i = 0; i < text.length && !stopped; i += 5) { const o = r.push(text.slice(i, i + 5)); if (o && o.stop) stopped = true; }
  if (!stopped) { const o = r.push("\n"); if (o && o.stop) stopped = true; }
  assert.equal(stopped, violations({ reply: text }).length > 0, "streaming and whole-answer checks disagree on " + id);
  same++;
}
console.log(`streaming release agrees with the whole-answer check on ${same}/${same} answers`);
console.log("guard evaluation: passed");
