/**
 * Doctine · build step for Cloudflare Pages. Stamps the commit this deploy serves (public/version.json, used by the smoke
 * check) and writes public/_headers with the same security headers as netlify.toml. Runs the server tests first, like
 * the Netlify build, so a broken commit never deploys. Cloudflare provides CF_PAGES_COMMIT_SHA.
 */
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// The backend CI job owns reports/backend.json: this run (a build gate) writes no report, or the code-quality
// artifact carries a second, different backend.json that collides with it when the release report combines them
// (the cause of the "report corrupt" failures on 11 Dec 2026).
const { REPORT_DIR: _noReport, ...buildEnv } = process.env;
execFileSync(process.execPath, ["tests/functions.test.mjs"], { stdio: "inherit", env: buildEnv });
const sha = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || "";
if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("no commit id to stamp (CF_PAGES_COMMIT_SHA)");
writeFileSync("public/version.json", JSON.stringify({ commit: sha }) + "\n");
// This build is production only (app.doctine.com), so it may connect to the production database and not staging's.
// Scripts only from this site and the two libraries' CDNs. This also keeps out anything a host injects into pages, such
// as an analytics beacon: the privacy policy says Doctine collects no analytics.
const CSP = "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; connect-src 'self' blob: data: https://ggqctflfwpfkemgehizq.supabase.co https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; font-src 'self'; frame-src 'none'; form-action 'self'";
// The admin console is stricter still (Cloudflare sends both policies; browsers enforce both): only its own script and
// the pinned Supabase library, no inline or evaluated script, and nothing that can frame it.
const ADMIN_CSP = "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://ggqctflfwpfkemgehizq.supabase.co; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
writeFileSync("public/_headers", `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(self), microphone=(), geolocation=(self), payment=()
  X-Frame-Options: DENY
  Cross-Origin-Opener-Policy: same-origin
  ! Access-Control-Allow-Origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Content-Security-Policy: ${CSP}
  X-Robots-Tag: noindex, nofollow
/admin/*
  Cache-Control: no-store
  Content-Security-Policy: ${ADMIN_CSP}
/doctor/*
  Cache-Control: no-store
  Content-Security-Policy: ${ADMIN_CSP}
/api/*
  Cache-Control: no-store
/version.json
  Cache-Control: no-store
/vendor/*
  Cache-Control: public, max-age=31536000, immutable
/fonts/*
  Cache-Control: public, max-age=2592000
/img/*
  Cache-Control: public, max-age=2592000
`);
console.log("cloudflare-build: stamped " + sha.slice(0, 12) + " and wrote _headers");
