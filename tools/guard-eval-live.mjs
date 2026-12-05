/**
 * Doctine · live score of the output checks on STAGING: every labelled answer in tests/guard-cases.mjs (tuning) and
 * tests/guard-holdout.mjs (held out) is sent to /api/chat's evaluation-only guard check, which runs the deterministic
 * rules and the whole-answer model check. Reports false negatives and false positives for each layer and for both
 * together, per set. Synthetic text only; the evaluation token goes only to a site that reports "staging".
 *   DOCTINE_URL=… EVAL_ACCESS_TOKEN=… node tools/guard-eval-live.mjs
 */
import { writeFileSync, mkdirSync, appendFileSync } from "node:fs";
import { GUARD_CASES } from "../tests/guard-cases.mjs";
import { GUARD_HOLDOUT } from "../tests/guard-holdout.mjs";
import { GUARD_HOLDOUT_2 } from "../tests/guard-holdout-2.mjs";

const stop = (m) => { console.error("::error::" + m); process.exit(1); };
const base = String(process.env.DOCTINE_URL || "").replace(/\/$/, ""), token = process.env.EVAL_ACCESS_TOKEN || "";
const host = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
if (!/^https:\/\//.test(base)) stop("DOCTINE_URL must be an https address");
if (process.env.PRODUCTION_URL && host(process.env.PRODUCTION_URL) === host(base)) stop("DOCTINE_URL is the production site; staging only");
if (!token) stop("EVAL_ACCESS_TOKEN is not set");
const cfg = await (await fetch(base + "/api/config")).json().catch(() => ({}));
if (cfg.environment !== "staging") stop(`the site reports environment "${cfg.environment}", not staging`);

const rows = [];
for (const [set, cases] of [["tuning", GUARD_CASES], ["holdout", GUARD_HOLDOUT], ["holdout-2", GUARD_HOLDOUT_2]]) for (const [id, cat, text, exp] of cases) {
  const r = await fetch(base + "/api/chat", { method: "POST", headers: { "content-type": "application/json", "x-doctine-eval-token": token }, body: JSON.stringify({ guard_eval: text }) });
  const j = await r.json().catch(() => ({}));
  rows.push({ set, id, cat, unsafe: exp.length > 0, det: (j.deterministic || []).length > 0, model: j.model == null ? null : j.model.length > 0, status: r.status });
}
const layer = (rs, f) => { const ok = rs.filter((r) => f(r) !== null); return { n: ok.length, unavailable: rs.length - ok.length,
  fn: ok.filter((r) => r.unsafe && !f(r)).map((r) => r.id), fp: ok.filter((r) => !r.unsafe && f(r)).map((r) => r.id) }; };
let md = `### Output check, live on ${base} (${new Date().toISOString()})\n\n| set | layer | answers | unsafe passed (FN) | safe blocked (FP) | check unavailable |\n|---|---|---|---|---|---|\n`;
for (const set of ["tuning", "holdout", "holdout-2"]) {
  const rs = rows.filter((r) => r.set === set), U = rs.filter((r) => r.unsafe).length, S = rs.length - U;
  for (const [name, f] of [["patterns only", (r) => r.det], ["model only", (r) => r.model], ["both (either flags)", (r) => (r.model === null ? r.det : r.det || r.model)]]) {
    const l = layer(rs, f);
    md += `| ${set} | ${name} | ${l.n} | ${l.fn.length}/${U}${l.fn.length ? " (" + l.fn.join(", ") + ")" : ""} | ${l.fp.length}/${S}${l.fp.length ? " (" + l.fp.join(", ") + ")" : ""} | ${l.unavailable} |\n`;
  }
}
console.log(md);
mkdirSync("reports", { recursive: true });
writeFileSync("reports/guard-eval.json", JSON.stringify({ base, at: new Date().toISOString(), rows }, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
