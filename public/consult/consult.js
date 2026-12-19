"use strict";
const $ = (s) => document.querySelector(s),
  app = $("#app"),
  query = new URLSearchParams(location.search);
const doctor = query.has("doctor"),
  esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const names = { "Obstetrics & gynaecology": "Gynaecology" },
  modes = { text: "Chat", audio: "Voice call", video: "Video call" };
const money = (n) => "₹" + (n / 100).toLocaleString("en-IN"),
  date = (t) =>
    new Date(t).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    }) + " IST";
const icons = {
  "General physician": "M5 4v7a6 6 0 0 0 12 0V4M3 4h4m8 0h4m-8 13v3a7 7 0 0 0 14 0v-4m0 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  "Obstetrics & gynaecology": "M16 20a8.5 8.5 0 1 0 0-17 8.5 8.5 0 1 0 0 17v9m-4-4h8",
  Dermatology: "M3 11q6-6 13 0t13 0M3 17q6-6 13 0t13 0M3 23q6-6 13 0t13 0M8 5h.5m12 0h.5",
  Psychiatry: "M12 28v-4H8q-2 0-2-2v-5H3l4-6a10 10 0 1 1 17 9v8M20 14a4 4 0 1 0-4 4q4 0 4-4m-4 0h.1",
};
const button = (action, text, id = "", primary = false) =>
  `<button type="button" data-action="${action}" data-id="${esc(id)}" class="${primary ? "primary" : ""}">${esc(text)}</button>`;
let sb,
  data,
  specialty,
  selected,
  thread,
  after = 0,
  busy = false,
  reading = false,
  owner;
function warn(message = "") {
  $("#notice").textContent = message;
  if (message) $("#notice").scrollIntoView({ block: "nearest" });
}
function lock() {
  thread = selected = data = null;
  owner = null;
  warn();
  app.innerHTML = '<h1>Sign in to continue</h1><a href="/">Go to Doctine</a>';
}
async function api(action, fields = {}) {
  const session = (await sb.auth.getSession()).data.session;
  if (!session || session.user.id !== owner) {
    lock();
    throw Error("Please sign in again.");
  }
  const r = await fetch("/api/consult", {
    method: "POST",
    headers: { authorization: "Bearer " + session.access_token, "content-type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
    cache: "no-store",
    signal: AbortSignal.timeout(22000),
  });
  if (r.status === 401) lock();
  const value = await r.json();
  if (!r.ok || !owner) throw Error(value.message || "Couldn’t update this visit. Please refresh.");
  return value;
}
const current = () => data.visits.filter((v) => v.doctor === doctor);
const shareLink = '<a href="/#sharing">Manage record sharing</a>';
function render() {
  const visits = current();
  const heading = doctor ? "Consultations" : "Consult a doctor";
  const tiles = Object.entries(data.fees)
    .map(
      ([
        key,
        amount,
      ]) => `<button class="tile" aria-pressed="${key === specialty}" data-action="filter" data-id="${esc(key)}">
   <svg viewBox="0 0 32 32" aria-hidden="true"><path d="${icons[key]}"/></svg>${esc(names[key] || key)}<small>${money(amount)} · 30 min</small></button>`,
    )
    .join("");
  const cards = data.doctors
    .filter((d) => d.specialties.includes(specialty))
    .map(
      (d) => `<article class="person">
  <div><h3>${esc(d.name)}</h3><p>${esc(d.languages.join(", "))} · ${d.modes.map((m) => modes[m]).join(" / ")}</p>
  <small>${esc(d.registration_council)} · ${esc(d.registration_number)}</small></div>
  <div class="row"><strong class="price">${money(data.fees[specialty])}</strong>${button("choose", "Request visit", d.id, true)}</div></article>`,
    )
    .join("");
  app.innerHTML = `<div class="row between"><h1>${heading}</h1>${doctor || visits.length ? button("refresh", "Refresh") : ""}</div>
 ${
   doctor
     ? `<div class="row between"><p>${data.canAccept ? (data.accepting ? "You’re accepting new requests." : "Your practice is paused.") : "To accept requests, list your verified specialty and consultation modes."}</p>
 ${data.canAccept ? button("availability", data.accepting ? "Pause requests" : "Accept requests", "", true) : ""}</div>`
     : "<p>Choose a specialty. Pay after you and your doctor agree on a time.</p>"
 }
 ${
   visits.length || doctor
     ? `<div class="row between"><h2 style="margin-top:28px">${doctor ? "Patient visits" : "Your visits"}</h2>${doctor ? "" : shareLink}</div>
 ${visits.map(visitCard).join("") || "<p>No requests yet.</p>"}`
     : ""
 }
 ${
   doctor
     ? ""
     : `<div class="tiles">${tiles}</div>
 <section><h2>${esc(specialty)}</h2><p>Registration and specialty verified by Doctine. Doctors are listed alphabetically.</p>
 ${cards ? '<label class="visit-search">Find a doctor or language<input id="visit-filter" type="search" autocomplete="off" aria-describedby="matches"></label><p role="status" id="matches"></p>' : ""}
 ${cards || "<p>No doctors are accepting requests for this specialty right now.</p>"}</section>
 <section><h2>You choose what to share</h2><p>Book with just a reason for your visit, or select parts of your health record for this doctor to see.</p>${shareLink}</section>`
 }`;
}
app.addEventListener("input", (event) => {
  if (event.target.id !== "visit-filter") return;
  const query = event.target.value.trim().toLocaleLowerCase();
  let count = 0;
  for (const person of event.target.closest("section").querySelectorAll(".person")) {
    person.hidden = !person.firstElementChild.textContent.toLocaleLowerCase().includes(query);
    if (!person.hidden) count++;
  }
  document.getElementById("matches").textContent = count === 1 ? "1 match" : count + " matches";
});
function visitCard(v) {
  const { id, status, time, mode, payment } = v;
  const action = (key, text, main = false) => button(key, text, id, main);
  const closed = ["CANCELLED", "DECLINED", "COMPLETED", "REFERRED_IN_PERSON"].includes(status);
  let label = {
    REQUESTED: "Awaiting review",
    ACCEPTED: "Time proposed",
    SCHEDULED: "Scheduled",
    CANCELLED: "Cancelled",
    DECLINED: "Declined",
    REFERRED_IN_PERSON: "In-person care advised",
    COMPLETED: "Completed",
  }[status];
  const paid = payment === "paid";
  let controls = "";
  if (!closed && v.active) {
    if (doctor && status === "REQUESTED") {
      controls = `<form data-form="offer" data-id="${id}"><label>Propose a time in India (IST)<input type="datetime-local" name="time" required></label><button class="primary">Offer appointment</button></form>
    <details><summary>Decline or refer</summary><form data-form="respond" data-id="${id}"><label>Reason for the patient<textarea name="note" maxlength="500" required></textarea></label><button value="decline">Decline</button> <button value="refer">Recommend in-person care</button></form></details>`;
    }
    if (!doctor && status === "ACCEPTED") controls = action("agree", "Agree to time and mode", true);
    if (status === "SCHEDULED") {
      if (v.ended) label = "Visit window ended";
      if (!doctor && !paid && !v.ended && (!payment || payment === "pending")) controls = action("checkout", (data.simulation ? "Simulate payment of " : "Pay ") + money(v.fee), true);
      if (!doctor && v.hasCheckout && payment === "pending") controls += action("verify", "Check payment");
      if (v.open)
        controls +=
          action("chat", "Open chat", true) +
          (mode === "text" ? "" : action("call", "Join " + modes[mode].toLowerCase(), true));
      if (doctor && paid && (v.open || v.ended))
        controls += `<form data-form="finish" data-id="${id}"><label>Follow-up for the patient (optional)<textarea name="note" maxlength="500" placeholder="Next steps, visible to the patient after the visit"></textarea></label><button>Complete visit</button></form>`;
    }
  } else if (!closed) label = "Access ended";
  if (!closed && (!doctor || status !== "REQUESTED") && (!v.ended || (!paid && !doctor)))
    controls += action("cancel", "Cancel visit");
  const paymentLabel =
    { paid: "Paid", pending: "Awaiting payment", refund_due: "Refund awaiting review", refunded: "Refunded" }[payment] || "";
  return `<section><div class="row between"><span class="status">${label} · ${esc(id.slice(0, 8).toUpperCase())}</span><b>${paymentLabel} ${money(v.fee)}</b></div>
 <h2>${doctor ? esc(v.specialty) : esc(v.name)}</h2>
 <p>${modes[mode]} · 30 min ${time ? "· " + date(time) : ""}</p>
 ${v.reason ? `<p>${esc(v.reason)}</p>` : ""}${v.reply ? `<p>Doctor’s reply · ${esc(v.reply)}</p>` : ""}
 ${v.share && doctor ? `<a href="/doctor/#share-${esc(v.share)}">Open shared records · ${esc(v.share.slice(0, 8).toUpperCase())}</a>` : ""}
 ${controls ? `<div class="row">${controls}</div>` : ""}</section>`;
}
function requestForm(d) {
  selected = d;
  const sh = d.sharing;
  const choices = Object.entries(data.scopes)
    .map(
      ([key, x]) =>
        `<label class="choice"><input type="checkbox" name="scopes" value="${esc(key)}"><span>${esc(x.label)}<small>${esc(x.hint)}</small></span></label>`,
    )
    .join("");
  app.innerHTML = `${button("refresh", "Back to consultations")}<h1>Request a visit</h1><form class="panel" data-form="request">
 <h2>${esc(d.name)}</h2><p>${esc(specialty)} · 30 min · ${money(data.fees[specialty])}</p>
 <label>How would you like to meet?<select name="mode">${d.modes.map((m) => `<option value="${m}">${modes[m]}</option>`).join("")}</select></label>
 <label>What would you like help with?<textarea name="reason" rows="3" required minlength="5" maxlength="500"></textarea></label>
 <small>Your doctor sees this reason when you send the request.</small>
 ${
   sh
     ? `<h3>Already shared with this doctor</h3><p>${esc(sh.scopes.map((k) => data.scopes[k].label).join(", "))}${sh.report_text ? ", report text" : ""}${sh.ai_summary ? ", AI overview" : ""} until ${date(sh.until)}. This visit will use that share.</p>${shareLink}`
     : `<fieldset><legend>Share records (optional)</legend><small>Leave all boxes empty to send only the reason. Selected records become visible immediately, even if the visit is declined.</small>
 ${choices}<label>Allow access for<select name="days"><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option></select></label></fieldset>`
 }
 <p>Stopping a linked share also closes chat and new call access. End any running call separately. Cancel a paid visit to request refund review.</p>
 <label class="choice"><input type="checkbox" required name="confirm"><span>I consent to this online visit and the sharing shown above. I understand the fee and that I can stop sharing at any time.</span></label>
 <button class="primary">Send request</button></form>`;
  window.scrollTo(0, 0);
}
async function refresh() {
  const next = await api("list");
  data = next;
  specialty = Object.hasOwn(data.fees, specialty) ? specialty : Object.keys(data.fees)[0];
  $("#test").textContent = data.simulation ? "Staging · Simulated payments only. Use fictional records only." : data.test ? "Test mode · No real payments" : "";
  selected = thread = null;
  render();
}
async function poll() {
  if (reading || !thread || document.hidden) return;
  reading = true;
  const id = thread;
  try {
    const { messages } = await api("thread", { id, after });
    if (thread !== id || !$("#messages")) return;
    const log = $("#messages");
    for (const m of messages) {
      const row = document.createElement("div");
      row.className = "bubble" + (m.mine ? " mine" : "");
      const meta = document.createElement("small");
      meta.textContent = (m.mine ? "You" : doctor ? "Patient" : "Doctor") + " · " + date(m.sent);
      row.append(meta, document.createTextNode(m.body));
      log.append(row);
      after = m.seq;
    }
    if (messages.length) log.scrollTop = log.scrollHeight;
  } catch (e) {
    if (thread === id) {
      thread = null;
      app.innerHTML = button("refresh", "Return to visits");
      warn(e.message);
    }
  } finally {
    reading = false;
  }
}
function chat(id) {
  thread = id;
  after = 0;
  app.innerHTML = `${button("refresh", "Back to visits")}<h1>Visit chat</h1><p>Messages are saved and visible here during the appointment.</p>
 <section><div id="messages" role="log"></div><form data-form="send"><label>Message<textarea name="body" required maxlength="2000" rows="2"></textarea></label><button class="primary">Send</button></form></section>`;
  poll();
}
async function run(fn) {
  if (busy) return;
  busy = true;
  warn();
  app.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try {
    await fn();
  } catch (e) {
    warn(e.message);
  } finally {
    busy = false;
    app.querySelectorAll("button").forEach((b) => (b.disabled = false));
  }
}
app.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const { action, id } = btn.dataset;
  run(async () => {
    if (action === "filter") {
      specialty = id;
      render();
      return;
    }
    if (action === "choose") return requestForm(data.doctors.find((d) => d.id === id));
    if (action === "chat") return chat(id);
    if (action === "refresh") return refresh();
    if (
      action === "cancel" &&
      !confirm("Cancel this visit? Payments will need refund review. Stop any record sharing separately.")
    )
      return;

    if (
      action === "call" &&
      !confirm(
        "Continue to Daily for the call? Only you and the doctor or patient should join. Do not share the link. Leave the call to disconnect.",
      )
    )
      return;
    const simulate = action === "checkout" && data.simulation;
    if (simulate && !confirm("Simulate a successful payment for this test appointment? No money will be charged.")) return;
    const r = await api(action, action === "availability" ? { enabled: !data.accepting } : { id, confirmSimulation: !!simulate });
    if (r.url) {
      location.assign(r.url);
      return;
    }
    await refresh();
    if (r.state === "pending") warn("Payment is still pending. Please check again shortly.");
  });
});
app.addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target,
    f = new FormData(form),
    { form: kind, id } = form.dataset;
  run(async () => {
    if (kind === "request") {
      await api(kind, {
        doctor: selected.id,
        specialty,
        share: selected.sharing?.id || null,
        mode: f.get("mode"),
        reason: f.get("reason"),
        scopes: f.getAll("scopes"),
        days: Number(f.get("days")),
        confirm: f.has("confirm"),
        fee: data.fees[specialty],
      });
    } else if (kind === "send") {
      const body = f.get("body");
      if (form.lastText !== body) {
        form.nonce = crypto.randomUUID();
        form.lastText = body;
      }
      await api(kind, { id: thread, body, nonce: form.nonce });
      if (form.elements.body.value === body) form.reset();
      form.lastText = null;
      return poll();
    } else if (kind === "finish") {
      if (!confirm("Complete this visit and close chat? The patient will see your follow-up.")) return;
      await api("complete", { id, note: f.get("note") });
    } else if (kind === "offer") await api(kind, { id, time: f.get("time") + ":00+05:30" });
    else await api(e.submitter.value, { id, note: f.get("note") });
    await refresh();
    window.scrollTo(0, 0);
  });
});
async function boot() {
  if (doctor) {
    $("#back").href = "/doctor/";
    $("#back").textContent = "Doctor workspace";
  }
  const cfg = await (await fetch("/api/config", { cache: "no-store" })).json();
  if (!cfg.features?.consultations) {
    app.textContent = "Consultations are unavailable right now.";
    return;
  }
  sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { detectSessionInUrl: false } });
  owner = (await sb.auth.getSession()).data.session?.user.id;
  if (!owner) return lock();
  sb.auth.onAuthStateChange((event, session) => {
    if (!session || session.user.id !== owner) lock();
  });
  await refresh();
  if (query.has("return")) {
    // Only verify this checkout. An older abandoned session must not block the current visit.
    const returnedId = location.hash.slice(1);
    history.replaceState(null, "", "/consult/");
    const pending = current().filter((v) => v.hasCheckout && v.payment === "pending");
    const returned = returnedId ? pending.find((v) => v.id === returnedId) : pending.length === 1 ? pending[0] : null;
    if (returned) {
      try {
        const result = await api("verify", { id: returned.id });
        await refresh();
        if (result.state === "pending") warn("Payment is pending. Check payment before trying again.");
      } catch {
        warn("Payment confirmation is delayed. Use Check payment before paying again.");
      }
    }
  }
  setInterval(poll, 2500);
  setInterval(async () => {
    const editing = () =>
      busy ||
      thread ||
      selected ||
      document.hidden ||
      app.querySelector("details[open],input:focus,textarea:focus,input:valid");
    if (!owner || editing()) return;
    const old = data;
    try {
      const next = await api("list");
      if (!editing() && old === data && JSON.stringify(next) !== JSON.stringify(data)) {
        data = next;
        render();
      }
    } catch (e) {
      if (!thread && !selected) {
        app.innerHTML = button("refresh", "Refresh visits");
        warn(e.message);
      }
    }
  }, 15000);
}
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
window.addEventListener("pagehide", () => {
  app.replaceChildren();
});
boot().catch((e) => {
  app.innerHTML = '<a href="">Reload consultations</a>';
  warn(e.message);
});
