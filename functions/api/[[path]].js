/**
 * Doctine · runs the app's server functions on Cloudflare Pages (the same code Netlify runs, from netlify/functions).
 * /api/config, /api/account, /api/chat, /api/scan, /api/admin, /api/events, /api/monitor, /api/errors, /api/gateway, /api/assist, /api/guardian, /api/doctor, /api/share, /api/quality and /api/interest are routed to their handlers; Cloudflare's settings are copied into
 * process.env, where the handlers read them; the visitor's IP comes from Cloudflare's cf-connecting-ip header.
 * Needs the nodejs_compat compatibility flag (wrangler.toml), for process and node:crypto.
 */
import config from "../../netlify/functions/config.mjs";
import account from "../../netlify/functions/account.mjs";
import chat from "../../netlify/functions/chat.mjs";
import scan from "../../netlify/functions/scan.mjs";
import admin from "../../netlify/functions/admin.mjs";
import events from "../../netlify/functions/events.mjs";
import monitor from "../../netlify/functions/monitor.mjs";
import errors from "../../netlify/functions/errors.mjs";
import gateway from "../../netlify/functions/gateway.mjs";
import assist from "../../netlify/functions/assist.mjs";
import guardian from "../../netlify/functions/guardian.mjs";
import doctor from "../../netlify/functions/doctor.mjs";
import consult from "../../netlify/functions/consult.mjs";
import share from "../../netlify/functions/share.mjs";
import quality from "../../netlify/functions/quality.mjs";
import interest from "../../netlify/functions/interest.mjs";
import { reportServerError } from "../../netlify/lib/monitor.mjs";
import { corsFor } from "../../netlify/lib/cors.mjs";
import { securityLine, recordSecurity, securityLogOn } from "../../netlify/lib/seclog.mjs";

import { medicalFile } from "../../tools/medical-file.mjs";
import { answerAtlas } from "../../tools/atlas-ai.mjs";
import names from "../../public/anatomy/names.json" with { type: "json" };
import { checkRate } from "../../netlify/lib/ratelimit.mjs";
import { getSettings } from "../../netlify/lib/settings.mjs";

export function workersTarget(request, env) {
  if (env?.DOCTINE_WORKERS_AI_ENABLED !== "true" || typeof env.DOCTINE_ATLAS_AI?.run !== "function" || !env.SUPABASE_ANON_KEY) return null;
  const target = env.DOCTINE_ENV === "production"
    ? {host:"app.doctine.com", project:"https://ggqctflfwpfkemgehizq.supabase.co"}
    : env.DOCTINE_ENV === "staging"
    ? {host:"doctine-staging.pages.dev", project:"https://hmlxqmhqfaxfgbizcjyg.supabase.co"} : null;
  if (!target || env.SUPABASE_URL !== target.project || new URL(request.url).origin !== "https://" + target.host) return null;
  return {...target, names};
}
const ROUTES = { consult, config, account, chat, scan, admin, events, monitor, errors, gateway, assist, guardian, doctor, share, quality, interest };
// Production answers /api only at its real addresses. Cloudflare keeps every past deployment reachable at
// <id>.doctine-app-direct.pages.dev with the production settings, so without this an old copy of the server code
// (missing later fixes) could still be used against the live database. APP_HOSTS (comma-separated) overrides the list.
const PRODUCTION_HOSTS = ["app.doctine.com", "doctine-app-direct.pages.dev"];
export function hostAllowed(request, env) {
  if (String((env && env.DOCTINE_ENV) || "").toLowerCase() !== "production") return true;
  const list = env.APP_HOSTS ? String(env.APP_HOSTS).split(",").map((h) => h.trim().toLowerCase()).filter(Boolean) : PRODUCTION_HOSTS;
  let host = "";
  try { host = new URL(request.url).hostname.toLowerCase(); } catch { return false; }
  return list.includes(host);
}
const notFound = () => new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function onRequest(ctx) {
  const t0 = Date.now(), { request, env, params, waitUntil } = ctx;
  for (const [k, v] of Object.entries(env || {})) if (typeof v === "string") process.env[k] = v;
  const res = await route(ctx);
  // Security log (netlify/lib/seclog.mjs): one line per request, written after the reply so it never delays or breaks it.
  if (typeof waitUntil === "function" && securityLogOn(process.env)) {
    const name = String([].concat(params && params.path || [])[0] || "").slice(0, 40);
    const known = Object.prototype.hasOwnProperty.call(ROUTES, name) && [].concat(params.path).length === 1 ? name : "unknown";
    const label = res.status === 421 ? "wrong_address:" + known : known;
    waitUntil(recordSecurity([securityLine(request, { route: label, status: res.status, ms: Date.now() - t0 })]));
  }
  return res;
}

async function route({ request, env, params, waitUntil, testCheckout, visitSettings }) {
  if (!hostAllowed(request, env)) return new Response(JSON.stringify({ error: "wrong_address", message: "Use https://app.doctine.com." }), { status: 421, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const name = [].concat(params && params.path || [])[0];
  const privateDownloads = env?.DOCTINE_PRIVATE_DOWNLOADS === "true";
  if (privateDownloads && new URL(request.url).pathname === "/api/medical-file") return medicalFile(request,env);
  const target = workersTarget(request, env);
  if (target && ["atlas","free-chat","meaning"].includes(name) && new URL(request.url).pathname === "/api/" + name) {
    const deny = (error,status) => Response.json({error},{status,headers:{"cache-control":"no-store"}});
    if (request.method !== "POST" || request.headers.get("origin") !== "https://" + target.host) return deny("forbidden",403);
    try {
      const rate = await checkRate(request,{ip:request.headers.get("cf-connecting-ip")},"chat",{ai:true,env});
      if (!rate.allowed) return deny(rate.error,rate.status);
      if (rate.mode !== "shared") return deny("limiter_unavailable",503);
      if (rate.who !== "user") return deny("sign_in_required",401);
      const st = await getSettings();
      if (st.source !== "database" || st.maintenance.on || !st.flags.ai_assistant) return deny("ai_paused",503);
      return await answerAtlas(request,env,{waitUntil},target);
    } catch { return deny("unavailable",503); }
  }
  const handler = Object.prototype.hasOwnProperty.call(ROUTES, name) ? ROUTES[name] : null;
  if (!handler || [].concat(params.path).length !== 1) return notFound();
  // The Doctine apps (see netlify/lib/cors.mjs): answer the browser's preflight, and label replies for them.
  const cors = corsFor(request.headers.get("origin"), name);
  if (request.method === "OPTIONS") return new Response(null, { status: cors ? 204 : 403, headers: { ...(cors || {}), "cache-control": "no-store" } });
  let res;
  try { res = await handler(request, { privateDownloads, workersAI: !!target, testCheckout, visitSettings, ip: request.headers.get("cf-connecting-ip") || undefined, waitUntil: typeof waitUntil === "function" ? waitUntil : undefined }); }
  catch (e) { // an unhandled server error: recorded for the error tracker (kind and place only), then a plain 500
    await reportServerError("/api/" + name, e);
    return new Response(JSON.stringify({ error: "server_error" }), { status: 500, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  }
  const out = new Response(res.body, res);
  // A streamed answer (server-sent events) keeps "no-transform", so no proxy compresses or buffers it.
  out.headers.set("cache-control", /^text\/event-stream/i.test(out.headers.get("content-type") || "") ? "no-store, no-transform" : "no-store");
  if (cors) for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
  return out;
}
