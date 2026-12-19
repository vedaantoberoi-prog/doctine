/**
 * Doctine · Cloudflare Pages checks for the Staging, Release and Rollback workflows (replaced tools/netlify-guard.mjs when hosting moved to Cloudflare).
 *
 *   node tools/pages-guard.mjs current             the production deployment serving now (id and commit), for rollback
 *   node tools/pages-guard.mjs confirm <sha>       waits until the project's live production deployment is <sha> and
 *                                                  finished successfully; fails otherwise
 *   node tools/pages-guard.mjs rollback <id>       checks <id> is a successful production deployment OF THIS PROJECT,
 *                                                  restores it, and confirms it is the one serving
 *   node tools/pages-guard.mjs settings            fails unless the project's production settings name every required
 *                                                  variable (REQUIRED); run before a deploy so a project missing its
 *                                                  settings is never deployed to. confirm also checks the new deployment.
 *
 * Only variable NAMES are read or printed, never values. Deploys must not run wrangler next to the repo's wrangler.toml:
 * wrangler then treats that file as the project's configuration and replaces the dashboard's plain-text variables
 * (this removed DOCTINE_ENV and SUPABASE_URL from staging on 2026-12-05), so the workflows deploy from a copy in
 * $RUNNER_TEMP.
 *
 * Needs CLOUDFLARE_API_TOKEN (a token limited to "Cloudflare Pages: Edit"), CLOUDFLARE_ACCOUNT_ID and PAGES_PROJECT.
 * The token is sent only to api.cloudflare.com and is never printed; Cloudflare's error messages are shortened and any
 * long token-like string in them is masked.
 */
const API = "https://api.cloudflare.com/client/v4";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{40}$/;
export const REQUIRED = ["DOCTINE_ENV", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY"];
const missingFrom = (vars, required) => required.filter((k) => !(vars && Object.prototype.hasOwnProperty.call(vars, k)));

export const mask = (s) => String(s ?? "").replace(/[A-Za-z0-9_-]{32,}/g, "[masked]").slice(0, 300);

export function settings(env = process.env) {
  const missing = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "PAGES_PROJECT"].filter((k) => !env[k]);
  if (missing.length) throw new Error(`${missing.join(", ")} not set`);
  if (!/^[0-9a-f]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID)) throw new Error("CLOUDFLARE_ACCOUNT_ID must be the 32-character account id");
  if (!/^[a-z0-9][a-z0-9-]{0,57}$/.test(env.PAGES_PROJECT)) throw new Error("PAGES_PROJECT is not a Pages project name");
  return { token: env.CLOUDFLARE_API_TOKEN, account: env.CLOUDFLARE_ACCOUNT_ID, project: env.PAGES_PROJECT };
}

export function client({ token, account, project }, fetchImpl = fetch) {
  const base = `${API}/accounts/${account}/pages/projects/${project}`;
  const call = async (path, init = {}) => {
    const r = await fetchImpl(base + path, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } });
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok || !j || j.success === false) throw new Error(`Cloudflare ${r.status}: ${mask(j && j.errors && j.errors.map((e) => e.message).join("; ") || "no details")}`);
    return j.result;
  };
  return {
    project: () => call(""),
    deployment: (id) => call(`/deployments/${id}`),
    rollback: (id) => call(`/deployments/${id}/rollback`, { method: "POST" }),
  };
}

const commitOf = (d) => d && d.deployment_trigger && d.deployment_trigger.metadata && d.deployment_trigger.metadata.commit_hash || null;
const succeeded = (d) => !!d && d.latest_stage && d.latest_stage.status === "success";
const live = (p) => p && (p.canonical_deployment || p.latest_deployment) || null;

export async function current(cf) {
  const d = live(await cf.project());
  if (!d) throw new Error("the project has no production deployment yet");
  return { id: d.id, commit: commitOf(d), created_on: d.created_on };
}

// Only report the three documented staging bindings. Never log arbitrary names,
// values, API response objects or user-supplied type strings.
const providers = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "DAILY_API_KEY"];
export function providerBindings(vars) {
  if (!vars) return "metadata unavailable";
  return providers.map(key => {
    const kind = Object.hasOwn(vars, key) ? vars[key]?.type : null;
    let status = kind === "secret_text" ? "encrypted" : kind === "plain_text" ? "plaintext" : "present";
    if (!Object.hasOwn(vars, key)) {
      const similar = Object.keys(vars).some(k => k.trim().toUpperCase().replace(/[ -]+/g, "_") === key);
      status = similar ? "name mismatch" : "absent";
    }
    return key + "=" + status;
  }).join(", ");
}

export async function checkSettings(cf, required = REQUIRED, report = null) {
  const p = await cf.project();
  const vars = p && p.deployment_configs && p.deployment_configs.production && p.deployment_configs.production.env_vars;
  const missing = missingFrom(vars, required);
  if (missing.length) throw new Error(`the project's production settings are missing ${missing.join(", ")}; restore them in the Cloudflare dashboard before deploying`);
  if (report) {
    report("Staging project, main branch — " + providerBindings(vars));
    report("Staging project, Preview — " + providerBindings(p.deployment_configs?.preview?.env_vars));
  }
  return { names: Object.keys(vars || {}).sort() };
}

export async function confirm(cf, sha, { tries = 30, waitMs = 10000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), required = [], report = null } = {}) {
  if (!SHA.test(sha)) throw new Error("confirm needs the full 40-character commit");
  let last = null;
  for (let i = 0; i < tries; i++) {
    const p = await cf.project(); const d = live(p); last = d;
    if (d && d.environment === "production" && commitOf(d) === sha && succeeded(d)) {
      const missing = missingFrom(d.env_vars, required);
      if (missing.length) throw new Error(`deployment ${d.id} of ${sha.slice(0, 12)} is live but runs without ${missing.join(", ")}`);
      if (report) report("Active staging deployment — " + providerBindings(d.env_vars));
      return { id: d.id, commit: sha, url: d.url };
    }
    if (d && commitOf(d) === sha && d.latest_stage && d.latest_stage.status === "failure") throw new Error(`deployment ${d.id} of ${sha.slice(0, 12)} failed at ${d.latest_stage.name}`);
    if (i < tries - 1) await sleep(waitMs);
  }
  throw new Error(`the live production deployment is ${last ? `${last.id} of ${String(commitOf(last)).slice(0, 12)}` : "missing"}, not a finished deployment of ${sha.slice(0, 12)}`);
}

export async function rollback(cf, id, { project } = {}) {
  if (!ID.test(id)) throw new Error("deployment id must be a Cloudflare Pages deployment id (uuid)");
  const d = await cf.deployment(id); // 404s for an id from another project, because the path names this project
  if (!d || d.id !== id || (project && d.project_name && d.project_name !== project)) throw new Error(`deployment ${id} does not belong to this project`);
  if (d.environment !== "production") throw new Error(`deployment ${id} is a ${d.environment} deployment, not production`);
  if (!succeeded(d)) throw new Error(`deployment ${id} did not finish successfully, so it can't be restored`);
  await cf.rollback(id);
  const now = live(await cf.project());
  if (!now || now.id !== id) throw new Error(`Cloudflare accepted the rollback but ${now ? now.id : "nothing"} is serving, not ${id}`);
  return { id, commit: commitOf(d) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, arg] = process.argv.slice(2);
  try {
    const s = settings(); const cf = client(s);
    const report = s.project === "doctine-staging" ? line => console.log(line) : null;
    if (cmd === "current") { const c = await current(cf); console.log(`Live ${s.project} deployment: ${c.id} (commit ${c.commit || "unknown"}, ${c.created_on})`); }
    else if (cmd === "settings") { const c = await checkSettings(cf, REQUIRED, report); console.log(`${s.project} production settings name every required variable (${c.names.length} set)`); }
    else if (cmd === "confirm") { const c = await confirm(cf, arg, { required: REQUIRED, report }); console.log(`Cloudflare confirmed ${s.project} serves deployment ${c.id} of ${arg}`); }
    else if (cmd === "rollback") { const c = await rollback(cf, arg, s); console.log(`Cloudflare restored ${s.project} deployment ${c.id} (commit ${c.commit || "unknown"})`); }
    else throw new Error("usage: pages-guard.mjs current | settings | confirm <sha> | rollback <deployment id>");
  } catch (e) { console.error(`::error::${mask(e.message)}`); process.exit(1); }
}
