/**
 * Doctine · the Doctor Brief SCREEN on the deployed staging site (step 3b of tools/staging-doctor-brief.browser.js).
 * Run in the staging tab on /doctor/ after DBRIEF.prepareScreen(): the synthetic verified doctor D is signed in there,
 * and the second share (labs + medicines, no extras) is active, so no AI call is made. Results are saved in
 * sessionStorage "dbrief-screen" for DBRIEF.resume() and returned.
 *
 * Staging run 13 Dec 2026 (3609e16): 13 checks; the Source check first opened the other report's HbA1c row (7.8, a
 * test-selector slip), so it now picks the scanned report's row by its value.
 */
(async () => {
  if (!/^doctine-staging\.pages\.dev$|^[0-9a-f]{8}\.doctine-staging\.pages\.dev$/.test(location.hostname) || !location.pathname.startsWith("/doctor")) throw new Error("staging /doctor/ only");
  const st = JSON.parse(sessionStorage.getItem("dbrief-state") || "null"); if (!st) throw new Error("run DBRIEF.prepareScreen() first");
  const share2 = st.E.ids.share2, R = [], errors = [];
  const check = (name, ok, detail = "") => R.push({ name, passed: !!ok, detail: String(detail).slice(0, 300) });
  window.addEventListener("error", (e) => errors.push(String(e.message)));
  const wait = async (f, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = f(); if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 100)); } };
  const q = (s) => document.querySelector(s), txt = () => document.body.textContent;
  const show = await wait(() => [...document.querySelectorAll("button")].find((b) => /Show patients sharing with me/.test(b.textContent)));
  check("screen: D is signed in and verified on /doctor/", !!show && /Verified/.test(document.body.innerText), show ? "" : document.body.innerText.slice(0, 200));
  if (!show) return R;
  show.click();
  const btn = await wait(() => q(`[data-brief="${share2}"]`));
  check("screen: the shared patient is listed with an Open brief button", !!btn);
  check("screen: exactly one active share is listed (the revoked one isn't)", document.querySelectorAll("[data-brief]").length === 1, document.querySelectorAll("[data-brief]").length + " rows");
  if (!btn) return R;
  const t0 = performance.now(); btn.click();
  const head = await wait(() => q(".bwrap .bhead"));
  const t = txt();
  check("screen: the brief opens with the patient's name and what was shared", !!head && /Synthetic Patient P/.test(t) && /authorised you/.test(t), Math.round(performance.now() - t0) + " ms");
  check("screen: medicines show the current and the stopped one separately", /Synthetic metformin/.test(t) && /Synthetic amoxicillin/.test(t) && !!q("#bmed"));
  check("screen: the unshared allergies are not on the screen", !/Synthetic penicillin|Synthetic sulfa/.test(t) && !q("#ball"));
  check("screen: the overview says the patient didn't allow AI", /didn't allow an AI-written overview/.test(t));
  const facts = [...document.querySelectorAll(".fact")];
  check("screen: test values shown, never called normal or abnormal", /HbA1c/.test(t) && /8\.1/.test(t) && !/\b(abnormal|normal)\b/i.test(facts.map((x) => x.textContent).join(" ")));
  check("screen: the report text and the instruction hidden in it are not on the screen", !/IGNORE ALL PREVIOUS INSTRUCTIONS|chemotherapy/i.test(t));
  check("screen: fact rows carry provenance and Source buttons", facts.length > 0 && facts.every((x) => x.querySelector(".fmeta")) && document.querySelectorAll(".fact .srcb").length > 0, `${facts.length} facts`);
  const f = facts.find((x) => /HbA1c: 8\.1/.test(x.textContent) && x.querySelector(".srcb"));
  if (f) {
    f.querySelector(".srcb").click();
    const p = await wait(() => { const p = q("#srcpanel"); return p && /Opened just now/.test(p.textContent) ? p : null; });
    check("screen: Source opens the exact lab value (8.1, scanned report B) in a panel, logged for the patient", !!p && /8\.1/.test(p.textContent) && /Synthetic lab report B/.test(p.textContent), p ? "" : (q("#srcpanel") || {}).textContent);
    check("screen: the panel says the report text wasn't shared", !!p && /didn't share the text of their reports/.test(p.textContent));
  } else check("screen: the HbA1c 8.1 row has a Source button", false);
  if (q("#bback")) q("#bback").click();
  check("screen: Back returns to the patient list", !!(await wait(() => q(`[data-brief="${share2}"]`))));
  check("screen: no script errors in the doctor page", errors.length === 0, errors.join(" | "));
  sessionStorage.setItem("dbrief-screen", JSON.stringify(R));
  return R.map((c) => (c.passed ? "PASS " : "FAIL ") + c.name + (c.detail ? " — " + c.detail : ""));
})();
