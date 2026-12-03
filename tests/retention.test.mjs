/**
 * Doctine · the written retention policy (docs/RETENTION.md) and its enforcement (migration 20261204020000_retention)
 * say the same thing. Run: node tests/retention.test.mjs. The deletions themselves are tested in tests/data_ops.test.sql.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let passed = 0, failed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log("  ✓", name); } catch (e) { failed++; console.error("  ✗", name, "\n     ", e.message.split("\n")[0]); } };
const sql = readFileSync(new URL("../supabase/migrations/20261204020000_retention.sql", import.meta.url), "utf8");
const doc = readFileSync(new URL("../docs/RETENTION.md", import.meta.url), "utf8");
const rules = [...sql.matchAll(/^\s+\('([a-z_]+)',\s+'([a-z_]+)',\s+(\d+),/gm)].map((m) => ({ table: m[1], column: m[2], days: +m[3] }));
const HEALTH = ["documents", "lab_results", "medicines", "health_records", "health_profiles", "messages", "conversations", "consents", "consent_log",
  "vital_readings", "dose_events", "document_pages", "document_chunks", "prescriptions", "record_access_log", "admin_audit_log"];

console.log("retention policy");
test("the migration has rules for the operational logs", () => assert.ok(rules.length >= 10, `${rules.length} rules`));
test("no health record, consent, conversation or audit table is under an automatic deletion rule", () => {
  for (const r of rules) assert.ok(!HEALTH.includes(r.table), r.table);
});
test("every rule in the database is written in docs/RETENTION.md with the same number of days", () => {
  for (const r of rules) {
    const row = doc.split("\n").find((l) => l.startsWith("| `" + r.table + "`") || l.includes("`" + r.table + "` /") || l.includes("/ `" + r.table + "`"));
    assert.ok(row, `${r.table} is missing from the document`);
    assert.ok(row.includes(String(r.days)), `${r.table}: ${r.days} days in the database, not in the document row`);
  }
});
test("the security log keeps its legal period (at least 365 days) and is purged through its own guarded function", () => {
  const s = rules.find((r) => r.table === "security_log");
  assert.ok(s && s.days >= 365); assert.match(sql, /security_log_purge\(\)/);
});
test("deletion is by table name from the rule table only, with quoted identifiers (no text from outside)", () => {
  assert.match(sql, /format\('delete from private\.%I where %I < now\(\) - make_interval\(days => \$1\)', r\.table_name, r\.time_column\) using r\.keep_days/);
  assert.match(sql, /revoke all on private\.retention_rules from public, anon, authenticated/);
});
test("running it from the admin console needs maintenance.manage and is audited", () => {
  assert.match(sql, /private\.require\(p_actor, 'maintenance\.manage'\)/); assert.match(sql, /private\.audit\(p_actor, r, 'retention\.run'/);
});
test("the policy says it has not been reviewed by a lawyer, and lists the open legal questions", () => {
  assert.match(doc, /Not yet reviewed by a lawyer/); assert.match(doc, /Open questions for a qualified lawyer/);
});

console.log(`${passed} retention tests passed${failed ? `, ${failed} failed` : ""}`);
if (failed) process.exit(1);
