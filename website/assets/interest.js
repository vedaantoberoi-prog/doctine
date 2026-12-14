/* Doctine website · the two interest forms (doctor network, consultation updates).
   Posts to https://app.doctine.com/api/interest. Says "received" only when the server confirms the save; otherwise it
   says plainly that nothing was saved. Without this script the form shows an email address to write to instead. */
(() => {
  const ENDPOINT = "https://app.doctine.com/api/interest";
  const started = Date.now();
  document.querySelectorAll("form[data-interest]").forEach((form) => {
    const status = form.querySelector(".form-status");
    const button = form.querySelector('button[type="submit"]');
    form.hidden = false;
    const fallback = document.querySelector(`[data-interest-fallback="${form.id}"]`);
    if (fallback) fallback.hidden = true;

    const clearErrors = () => form.querySelectorAll("[aria-invalid]").forEach((el) => {
      el.removeAttribute("aria-invalid");
      const msg = document.getElementById(el.id + "-err");
      if (msg) msg.remove();
      el.removeAttribute("aria-describedby");
    });
    const showError = (name, text) => {
      const el = form.elements[name];
      if (!el || !el.id) return null;
      el.setAttribute("aria-invalid", "true");
      const msg = document.createElement("span");
      msg.className = "err-msg"; msg.id = el.id + "-err"; msg.textContent = text;
      (el.closest("label") || el.parentElement).appendChild(msg);
      el.setAttribute("aria-describedby", msg.id);
      return el;
    };
    const say = (text, ok) => { status.hidden = false; status.className = "form-status " + (ok ? "ok" : "bad"); status.textContent = text; status.focus(); };

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearErrors(); status.hidden = true;
      const data = Object.fromEntries(new FormData(form).entries());
      data.kind = form.dataset.interest;
      data.consent = form.elements.consent ? form.elements.consent.checked : false;
      data.elapsed_ms = Date.now() - started;
      // Checks the browser can make before sending; the server checks everything again.
      const local = {};
      if (!data.full_name || data.full_name.trim().length < 2) local.full_name = "Enter your full name.";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(data.email || "")) local.email = "Enter a valid email address.";
      if (!data.consent) local.consent = "Please confirm that we may contact you about this.";
      if (Object.keys(local).length) { const first = Object.entries(local).map(([k, v]) => showError(k, v)).find(Boolean); first && first.focus(); return; }

      button.disabled = true; const label = button.textContent; button.textContent = "Sending…";
      try {
        const r = await fetch(ENDPOINT, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
        const body = await r.json().catch(() => ({}));
        if (r.ok && body.stored === true) {
          form.querySelectorAll("input, select, textarea").forEach((el) => { if (el.type === "checkbox") el.checked = false; else if (el.name !== "website") el.value = ""; });
          say(form.dataset.done || "Received. We'll be in touch by email.", true);
        } else if (r.status === 400 && body.fields) {
          const first = Object.entries(body.fields).map(([k, v]) => showError(k, v)).find(Boolean);
          say("Please check the highlighted fields.", false); first && first.focus();
        } else if (r.status === 429) {
          say("Too many attempts from this connection. Please try again in an hour, or email support@doctine.com.", false);
        } else {
          say("This couldn't be saved just now, and nothing was stored. Please try again later, or email support@doctine.com.", false);
        }
      } catch {
        say("This couldn't be sent: the connection failed and nothing was stored. Please try again, or email support@doctine.com.", false);
      } finally { button.disabled = false; button.textContent = label; }
    });
  });
})();
