/**
 * Doctine · tools/pages-guard.mjs against a simulated Cloudflare API (no network, fictional ids).
 */
import assert from "node:assert/strict";
import { settings, client, current, confirm, rollback, mask, checkSettings, REQUIRED } from "../tools/pages-guard.mjs";

let passed = 0;
const t = async (name, fn) => { await fn(); passed++; console.log("  ✓ " + name); };
const SHA = "a".repeat(40), OLD = "b".repeat(40);
const ACC = "0123456789abcdef0123456789abcdef";
const dep = (id, commit, { env = "production", status = "success" } = {}) => ({ id, environment: env, project_name: "doctine-staging", url: `https://${id.slice(0, 8)}.doctine-staging.pages.dev`,
  created_on: "2026-12-04T00:00:00Z", latest_stage: { name: "deploy", status }, deployment_trigger: { metadata: { commit_hash: commit, branch: "main" } } });
const D1 = "11111111-1111-4111-8111-111111111111", D2 = "22222222-2222-4222-8222-222222222222", D3 = "33333333-3333-4333-8333-333333333333";

function fakeCF({ live, deployments = {}, rollbackTo = (id) => id, failRollback = false, vars = {} }) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init.method || "GET", auth: init.headers.authorization });
    const ok = (result) => ({ ok: true, status: 200, json: async () => ({ success: true, result }) });
    const path = url.replace(`https://api.cloudflare.com/client/v4/accounts/${ACC}/pages/projects/doctine-staging`, "");
    if (path === url) return { ok: false, status: 404, json: async () => ({ success: false, errors: [{ message: "Project not found" }] }) };
    if (path === "") return ok({ name: "doctine-staging", deployment_configs: { production: { env_vars: vars } }, canonical_deployment: typeof live === "function" ? live() : live });
    const m = path.match(/^\/deployments\/([^/]+)(\/rollback)?$/);
    if (m && !m[2]) return deployments[m[1]] ? ok(deployments[m[1]]) : { ok: false, status: 404, json: async () => ({ success: false, errors: [{ message: "Deployment not found" }] }) };
    if (m && m[2]) { if (failRollback) return { ok: false, status: 400, json: async () => ({ success: false, errors: [{ message: "nope " + "x".repeat(40) }] }) }; live = deployments[rollbackTo(m[1])]; return ok(live); }
    throw new Error("unexpected " + url);
  };
  return { cf: client({ token: "tok-test", account: ACC, project: "doctine-staging" }, fetchImpl), calls };
}
const fast = { tries: 3, waitMs: 0, sleep: async () => {} };

await t("settings: all three values are required, and the account id and project name are checked", () => {
  assert.throws(() => settings({}), /CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, PAGES_PROJECT not set/);
  assert.throws(() => settings({ CLOUDFLARE_API_TOKEN: "x", CLOUDFLARE_ACCOUNT_ID: "nope", PAGES_PROJECT: "doctine-staging" }), /32-character/);
  assert.throws(() => settings({ CLOUDFLARE_API_TOKEN: "x", CLOUDFLARE_ACCOUNT_ID: ACC, PAGES_PROJECT: "../x" }), /project name/);
  assert.equal(settings({ CLOUDFLARE_API_TOKEN: "x", CLOUDFLARE_ACCOUNT_ID: ACC, PAGES_PROJECT: "doctine-staging" }).project, "doctine-staging");
});
await t("the token goes only to api.cloudflare.com, as a bearer header", async () => {
  const { cf, calls } = fakeCF({ live: dep(D1, SHA) });
  await current(cf);
  assert.ok(calls.every((c) => c.url.startsWith("https://api.cloudflare.com/client/v4/") && c.auth === "Bearer tok-test"));
});
await t("current: names the live deployment and its commit", async () => {
  const { cf } = fakeCF({ live: dep(D1, OLD) });
  assert.deepEqual(await current(cf), { id: D1, commit: OLD, created_on: "2026-12-04T00:00:00Z" });
});
await t("confirm: succeeds once the live production deployment is this commit and finished", async () => {
  let n = 0; const { cf } = fakeCF({ live: () => (++n < 2 ? dep(D1, OLD) : dep(D2, SHA)) });
  assert.equal((await confirm(cf, SHA, fast)).id, D2);
});
await t("confirm: a deployment still building, or of another commit, is not confirmed", async () => {
  await assert.rejects(confirm(fakeCF({ live: dep(D2, SHA, { status: "active" }) }).cf, SHA, fast), /not a finished deployment/);
  await assert.rejects(confirm(fakeCF({ live: dep(D1, OLD) }).cf, SHA, fast), /is 1111.* of bbbbbbbbbbbb, not/);
});
await t("confirm: a failed deployment of this commit stops at once", async () => {
  await assert.rejects(confirm(fakeCF({ live: dep(D2, SHA, { status: "failure" }) }).cf, SHA, fast), /failed at deploy/);
});
await t("confirm: a preview deployment never counts as production", async () => {
  await assert.rejects(confirm(fakeCF({ live: dep(D2, SHA, { env: "preview" }) }).cf, SHA, fast), /not a finished deployment/);
});
await t("confirm: refuses a short commit", async () => { await assert.rejects(confirm(fakeCF({ live: dep(D1, SHA) }).cf, "abc123", fast), /40-character/); });
await t("rollback: restores a successful production deployment of this project and confirms it is live", async () => {
  const { cf, calls } = fakeCF({ live: dep(D2, SHA), deployments: { [D1]: dep(D1, OLD) } });
  assert.deepEqual(await rollback(cf, D1, { project: "doctine-staging" }), { id: D1, commit: OLD });
  assert.ok(calls.some((c) => c.method === "POST" && c.url.endsWith(`/deployments/${D1}/rollback`)));
});
await t("rollback: refuses ids that aren't uuids, unknown ids, other projects, previews and failed deployments (nothing is restored)", async () => {
  for (const [id, deployments, re] of [
    ["not-an-id", {}, /uuid/],
    [D3, {}, /Deployment not found/],
    [D1, { [D1]: { ...dep(D1, OLD), project_name: "doctine-app-direct" } }, /does not belong/],
    [D1, { [D1]: dep(D1, OLD, { env: "preview" }) }, /preview deployment, not production/],
    [D1, { [D1]: dep(D1, OLD, { status: "failure" }) }, /did not finish successfully/],
  ]) {
    const { cf, calls } = fakeCF({ live: dep(D2, SHA), deployments });
    await assert.rejects(rollback(cf, id, { project: "doctine-staging" }), re);
    assert.ok(!calls.some((c) => c.method === "POST"), "no rollback call for " + id);
  }
});
await t("rollback: fails if Cloudflare accepts it but another deployment is serving", async () => {
  const { cf } = fakeCF({ live: dep(D2, SHA), deployments: { [D1]: dep(D1, OLD), [D3]: dep(D3, OLD) }, rollbackTo: () => D3 });
  await assert.rejects(rollback(cf, D1, { project: "doctine-staging" }), /is serving, not/);
});
await t("Cloudflare errors are reported shortened, with long token-like strings masked", async () => {
  const { cf } = fakeCF({ live: dep(D2, SHA), deployments: { [D1]: dep(D1, OLD) }, failRollback: true });
  await assert.rejects(rollback(cf, D1), (e) => /Cloudflare 400: nope \[masked\]/.test(e.message));
  assert.equal(mask("token " + "Z".repeat(40)), "token [masked]");
});
const names = (list) => Object.fromEntries(list.map((k) => [k, { type: "plain_text", value: "fictional" }]));
await t("settings: a project missing a required variable is refused before any deploy, naming only the missing names", async () => {
  const partial = names(["ANTHROPIC_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "EVAL_ACCESS_TOKEN"]); // what wrangler left after replacing the dashboard settings
  await assert.rejects(checkSettings(fakeCF({ live: dep(D1, SHA), vars: partial }).cf), (e) => /missing DOCTINE_ENV, SUPABASE_URL, SUPABASE_ANON_KEY/.test(e.message) && !/fictional/.test(e.message));
  assert.equal((await checkSettings(fakeCF({ live: dep(D1, SHA), vars: names([...REQUIRED, "AUTH_GOOGLE"]) }).cf)).names.length, REQUIRED.length + 1);
});
await t("confirm: a live deployment of this commit that runs without its settings is not confirmed", async () => {
  const bare = { ...dep(D2, SHA), env_vars: names(["ANTHROPIC_API_KEY"]) };
  await assert.rejects(confirm(fakeCF({ live: bare }).cf, SHA, { ...fast, required: REQUIRED }), /runs without DOCTINE_ENV/);
  const full = { ...dep(D2, SHA), env_vars: names(REQUIRED) };
  assert.equal((await confirm(fakeCF({ live: full }).cf, SHA, { ...fast, required: REQUIRED })).id, D2);
});
await t("staging provider checks distinguish project, Preview and the active worker without logging values", async () => {
  const vars = { ...names(REQUIRED), STRIPE_SECRET_KEY: {type: "secret_text"},
    "daily_api_key ": {type: "secret_text"}, unrelated: {type: "fictional"} };
  Object.defineProperty(vars.STRIPE_SECRET_KEY, "value", {get() { throw Error("never read a credential"); }});
  const cf = { project: async () => ({
    deployment_configs: {production: {env_vars: vars},
      preview: {env_vars: {DAILY_API_KEY: {type:"plain_text", value:"fictional"}}}},
    canonical_deployment: {...dep(D2, SHA), env_vars: {...names(REQUIRED), STRIPE_WEBHOOK_SECRET:{type:"fictional"}}}
  }) };
  const lines = [], report = line => lines.push(line);
  await checkSettings(cf, REQUIRED, report);
  await confirm(cf, SHA, {...fast, required: REQUIRED, report});
  assert.equal(lines.length, 3);
  assert.match(lines[0], /main branch .*STRIPE_SECRET_KEY=encrypted, STRIPE_WEBHOOK_SECRET=absent, DAILY_API_KEY=name mismatch/);
  assert.match(lines[1], /Preview .*DAILY_API_KEY=plaintext/);
  assert.match(lines[2], /Active staging deployment .*STRIPE_SECRET_KEY=absent, STRIPE_WEBHOOK_SECRET=present, DAILY_API_KEY=absent/);
  assert.doesNotMatch(lines.join(" "), /fictional|unrelated|ANTHROPIC|SUPABASE/);
});
console.log(`${passed} pages-guard tests passed`);
