// Exercise the shipped UI and request handler with the entire migration chain, offline.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { db, doctor, patient, invoke, pay, sessions } from "../visit-fixture.mjs";
const browser = await chromium.launch();
const errors = [];
async function open(actor, width) {
  const page = await browser.newPage({ viewport: { width, height: 940 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const u = new URL(route.request().url()),
      path = u.pathname;
    if (u.host === "cdn.jsdelivr.net") return route.fulfill({ body: "", contentType: "text/javascript" });
    if (path === "/api/config") return route.fulfill({ json: { features: { consultations: true } } });
    if (path === "/api/consult") {
      const r = await invoke(actor, route.request().postDataJSON());
      return route.fulfill({ status: r.status, json: await r.json() });
    }
    if (u.host === "checkout.stripe.com") {
      const session = sessions[path.slice(1)];
      pay(session);
      const success = new URL(session.success_url);
      assert.equal(success.hash, "#" + session.client_reference_id);
      return route.fulfill({
        body:
          '<a href="https://app.example.test' + success.pathname + success.search + success.hash + '">Return to Doctine</a>',
        contentType: "text/html",
      });
    }
    if (path === "/consult/") {
      const body = readFileSync("public/consult/index.html", "utf8").replace(
        /<script\s+src="https:[^>]*><\/script>/,
        '<script>window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:"' +
          actor +
          '"},access_token:"' +
          actor +
          '"}}}),onAuthStateChange(){}}})}</script>',
      );
      return route.fulfill({ body, contentType: "text/html" });
    }
    if (!/^\/(fonts|icons|consult)\/[a-z0-9.-]+$/.test(path)) return route.abort();
    return route.fulfill({ path: "public" + path });
  });
  await page.goto("https://app.example.test/consult/" + (actor === doctor ? "?doctor=1" : ""));
  return page;
}
const click = (p, name) => p.getByRole("button", { name, exact: true }).first().click();
const fits = async (p) => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
const snap = async (p, name) => {
  await fits(p);
  if (process.env.VISIT_SHOTS) await p.screenshot({ path: process.env.VISIT_SHOTS + "/" + name + ".png", fullPage: true });
};
try {
  const p = await open(patient, 1280);
  await p.getByText("Dr Asha Menon").waitFor();
  await snap(p, "catalog");
  await p.setViewportSize({ width: 390, height: 850 });
  await snap(p, "mobile");
  await p.fill("#visit-filter", "zz-no-doctor-match");
  assert.equal(await p.locator(".person:visible").count(), 0);
  await p.fill("#visit-filter", "");
  assert.ok(await p.locator(".person:visible").count() > 0);
  await click(p, "Request visit");
  await p.locator("textarea").fill("Synthetic question about my medication");
  assert.equal(await p.locator("input:checked").count(), 0);
  await p.locator('[value="medicines"]').check();
  await p.locator('[name="confirm"]').check();
  await snap(p, "consent");
  await click(p, "Send request");
  await p.getByText(/Awaiting review/).waitFor();
  const d = await open(doctor, 1060);
  await d.locator("input[type=datetime-local]").fill(new Date(Date.now() + 6.5 * 3600000).toISOString().slice(0, 16));
  await snap(d, "review");
  await click(d, "Offer appointment");
  await d.getByText(/Time proposed/).waitFor();
  await click(p, "Refresh");
  await click(p, "Agree to time and mode");
  await click(p, "Pay ₹450");
  await p.getByText("Return to Doctine").click();
  await p.getByText(/Paid ₹450/).waitFor();
  await db.exec("update private.consultation_requests set scheduled_for=now()-interval '30 seconds'");
  for (const tab of [d, p]) {
    await click(tab, "Refresh");
    await click(tab, "Open chat");
  }
  await p.locator("textarea").fill("Synthetic patient <b>question</b>");
  await click(p, "Send");
  await d.getByText(/Synthetic patient <b>/).waitFor();
  await d.locator("textarea").fill("Test doctor reply");
  await click(d, "Send");
  await p.getByText(/Test doctor reply/).waitFor();
  await snap(p, "chat");
  await click(d, "Back to visits");
  await d.locator("[name=note]").fill("Synthetic follow-up");
  d.once("dialog", (dialog) => dialog.accept());
  await click(d, "Complete visit");
  await d.getByText(/Completed/).waitFor();
  await p.getByText(/can’t access/).waitFor();
  await click(p, "Return to visits");
  await p.getByText(/Synthetic follow-up/).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS desktop and mobile request, review, scheduling, checkout return, two-way chat and completion");
} finally {
  await browser.close();
  await db.close();
}
