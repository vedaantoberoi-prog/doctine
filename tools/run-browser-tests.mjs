/**
 * Doctine · runs every browser suite. Starts the stand-in Anthropic API and the dev server (real functions), runs
 * each suite in its own process, and writes reports/browser.json when REPORT_DIR is set.
 *   node tools/run-browser-tests.mjs            (needs: npm install && npx playwright install chromium)
 *   ONLY=sharing,doctor node tools/run-browser-tests.mjs   (just those suites; for local work, never in CI)
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const MOCK_PORT = 8790, DEV_PORT = 8888;
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY_TEST || "test-key-not-real";
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${MOCK_PORT}`;
process.env.DOCTINE_ENV = "test";
for (const k of ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k]; // demo-account mode
process.env.PORT = String(DEV_PORT);

const { startMockAnthropic } = await import("../tests/browser/mock-anthropic.mjs");
const { startDevServer } = await import("./dev-server.mjs");
const mock = await startMockAnthropic(MOCK_PORT);
const dev = await startDevServer(DEV_PORT);
const base = `http://localhost:${DEV_PORT}`;

const SUITES = [
  ["editorial", "tests/browser/editorial.test.mjs", "Desktop and mobile public site including the redirect and error page"],
  ["workflows", "tests/browser/workflows.test.mjs", "real functions; Anthropic simulated"],
  ["streaming", "tests/browser/streaming.test.mjs", "streamed answers in the page: real /api/chat streaming from a stand-in Anthropic stream; progressive text, Stop, interrupted, held, emergency first, phone, throttled"],
  ["isolation", "tests/browser/isolation.test.mjs", "Supabase simulated with ownership rules"],
  ["persistence", "tests/browser/persistence.test.mjs", "Supabase simulated with ownership rules"],
  ["profile-save", "tests/browser/profile-save.test.mjs", "saving the health profile: date of birth near midnight IST, and waiting after a failed save"],
  ["reset-password", "tests/browser/reset-password.test.mjs", "forgotten password end to end: the link opens the new-password screen even when signed in; Supabase simulated like supabase-js 2.45.4"],
  ["alarms-android", "tests/browser/alarms-android.test.mjs", "dose alarms in the Android app: permissions, Android 12+ on-time alarms, test alarm, Taken/Snooze from a notification; Capacitor and Supabase simulated"],
  ["native-bridge", "tests/browser/native-bridge.test.mjs", "the packaged app as the Android app runs it: Capacitor plugins simulated; PKCE, secure session, deep links, back button, alarms opt-in, exports"],
  ["guardian", "tests/browser/guardian.test.mjs", "the Guardian screen against the real /api/guardian handler and incident engine (in-memory store): status, SOS with cancel, contacts, honest delivery, check-ins, offline queue"],
  ["sharing", "tests/browser/sharing.test.mjs", "Share with a doctor: switch, doctor lookup by code, consent, chosen parts and duration, access shown, stop sharing; the real /api/share handler with the database simulated"],
  ["directory", "tests/browser/directory.test.mjs", "the doctor directory: patient search A–Z with filters, paging, plain-text profiles, choosing a doctor opens the share form, sharing by directory id; the doctor's listing card with consent, city and unlisting; the real /api/share handler with the database simulated"],
  ["pilot", "tests/browser/pilot.test.mjs", "Stage 4 pilot screens: the doctor marks reviewed/confirmed, records a correction beside the original, asks questions, writes versioned review notes and rates AI statements in the Doctor Brief; the patient answers and sees notes (the real /api/share handler); 390 px"],
  ["doctor-brief", "tests/browser/doctor-brief.test.mjs", "the Doctor Intelligence Brief on the doctor page: sections, Information to clarify, sources, report text as inert data, AI overview checked and labelled, revocation clears the screen, 390px; the real brief engine with /api/doctor and Supabase simulated"],
  ["doctor", "tests/browser/doctor.test.mjs", "the doctor page: switch, sign-in, details, document uploads, completeness, submission and read-only after; /api/doctor and Supabase simulated"],
  ["assist", "tests/browser/assist.test.mjs", "the chat's orchestrated records path (/api/assist) behind its switch, with fallback to /api/chat; Supabase and APIs simulated"],
  ["help", "tests/browser/help.test.mjs", "Settings → Help and feedback and What's new; Supabase simulated with ownership rules"],
  ["app", "tests/browser/app.test.mjs", "API responses simulated in the browser"],
  ["dashboard", "tests/browser/dashboard.test.mjs", "My Health after sign-in, Vitals, grouped sidebar, phone tab bar and screen routing; demo and sample accounts"],
  ["hostile-data", "tests/browser/hostile-data.test.mjs", "script-injection text in every new field, on every screen; demo account"],
  ["data-ops", "tests/browser/data-ops.test.mjs", "Check my record on the Health profile, and the document reader's retries with one job key; Supabase simulated"],
  ["health-profile", "tests/browser/health-profile.test.mjs", "the complete health profile: six sections, history records, medicines, allergies, saving, isolation, phone, AI context, older accounts, sample; Supabase simulated"],
  ["medicines", "tests/browser/medicines.test.mjs", "Medicines form, review, list and the medical-record cards and page viewer; demo account"],
  ["google", "tests/browser/google.test.mjs", "Google sign-in; Supabase simulated with ownership rules"],
  ["auth", "tests/browser/auth.test.mjs", "sign-in, sign-up and recovery screens and states; Supabase simulated"],
  ["preview", "tests/browser/preview.test.mjs", "the website's sample link opens the real app's sample account; old preview address redirects"],
  ["csp", "tests/browser/csp.test.mjs", "the app under its Content-Security-Policy; an injected host script is refused"],
  ["admin", "tests/browser/admin.test.mjs", "the internal admin console page; /api/admin simulated with the database's role table"],
  ["admin-shapes", "tests/browser/admin-shapes.test.mjs", "every admin page, drawer and dialog with data shaped like the real database output, empty and busy, 320-1440 px"],
  ["website", "tests/browser/website.test.mjs", "the doctine.com website: shared layout, links, honest labels, 320px to desktop"],
  ["website-truth", "tests/browser/website-truth.test.mjs", "doctine.com says only what is true: status labels from status.json, no disease-prediction or DNA claims, no booking buttons, fictional data labelled, honest structured data"],
  ["website-craft", "tests/browser/website-craft.test.mjs", "doctine.com finish: meta tags, one hue per colour, eased fades, svh, tinted shadows, focus rings, no wrapping labels, 24 fps floor"],
  ["website-csp", "tests/browser/website-csp.test.mjs", "every doctine.com page and the 3D scene under the website's own Content-Security-Policy"],
];
const results = [];
const ONLY = (process.env.ONLY || "").split(",").map((x) => x.trim()).filter(Boolean);   // e.g. ONLY=sharing,doctor-brief (all suites when unset)
for (const [name, file, kind] of SUITES.filter(([n]) => !ONLY.length || ONLY.includes(n))) {
  const t0 = Date.now();
  const outText = await new Promise((ok) => {
    let buf = "";
    const p = spawn(process.execPath, [file], { env: { ...process.env, DOCTINE_BASE: base, DOCTINE_MOCK_AI: `http://127.0.0.1:${MOCK_PORT}` } });
    p.stdout.on("data", (d) => { buf += d; process.stdout.write(d); });
    p.stderr.on("data", (d) => { buf += d; process.stderr.write(d); });
    p.on("close", (code) => ok({ buf, code }));
  });
  const checks = outText.buf.split("\n").filter((l) => /^(PASS|FAIL) /.test(l)).map((l) => ({ status: l.startsWith("PASS") ? "passed" : "failed", name: l.slice(5) }));
  const failed = checks.filter((c) => c.status === "failed").length + (outText.code !== 0 && !checks.some((c) => c.status === "failed") ? 1 : 0);
  results.push({ suite: name, kind, exit: outText.code, passed: checks.length - checks.filter((c) => c.status === "failed").length, failed, ms: Date.now() - t0, checks });
  console.log(`\n== ${name}: ${checks.length - failed} passed, ${failed} failed (exit ${outText.code})\n`);
}
mock.close(); dev.close();
const total = results.reduce((a, r) => ({ passed: a.passed + r.passed, failed: a.failed + r.failed }), { passed: 0, failed: 0 });
if (process.env.REPORT_DIR) { mkdirSync(process.env.REPORT_DIR, { recursive: true }); writeFileSync(process.env.REPORT_DIR + "/browser.json", JSON.stringify({ suite: "browser", ...total, suites: results }, null, 2)); }
console.log(`browser: ${total.passed} passed, ${total.failed} failed`);
process.exit(total.failed ? 1 : 0);
