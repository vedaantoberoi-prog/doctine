import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { stagingCheckout, stagingSettings } from "../tools/staging-checkout.mjs";
import { ready } from "../netlify/lib/doctors/visits.mjs";
import { act, db, people, patient, doctor, other, env, invoke, sessions, calls, pay } from "./visit-fixture.mjs";
try {
  const st = {
    source: "database",
    maintenance: { on: false },
    flags: { doctor_onboarding: true, doctor_directory: true, record_sharing: true, consultation_requests: true },
  };
  const staging = {
    ...env,
    DOCTINE_ENV: "staging",
    SUPABASE_URL: "https://hmlxqmhqfaxfgbizcjyg.supabase.co",
    VISIT_ORIGIN: "https://doctine-staging.pages.dev",
  };
  assert.equal(ready(staging, st), true);
  assert.equal(ready({ ...staging, SUPABASE_URL: "https://another.invalid" }, st), false);
  assert.equal(ready({ ...staging, VISIT_ORIGIN: "https://app.doctine.com" }, st), false);
  assert.equal(ready({ ...staging, STRIPE_SECRET_KEY: "sk_live_" + "fixture", VISIT_LIVE_PAYMENTS: "true" }, st), false);
  const demoEnv={DOCTINE_ENV:"staging", SUPABASE_URL:staging.SUPABASE_URL};
  const demoUrl=new URL(staging.VISIT_ORIGIN);
  const simulator=stagingCheckout(demoUrl,demoEnv);
  assert.equal(ready(demoEnv,st,simulator),true);
  assert.equal(stagingCheckout(new URL("https://app.doctine.com"),demoEnv),undefined);
  for(const change of [{DOCTINE_ENV:"production"},{STRIPE_SECRET_KEY:"configured"},{CONSULTATIONS_ENABLED:"false"},{SUPABASE_URL:"https://another.invalid"}]){
    assert.equal(stagingCheckout(demoUrl,{...demoEnv,...change}),undefined);
  }
  const configured = { ...demoEnv, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: "whsec_" + "example", DAILY_API_KEY: env.DAILY_API_KEY };
  const resolved = (input, url = demoUrl) => ({ ...input, ...stagingSettings(url, input) });
  assert.equal(stagingCheckout(demoUrl, configured), undefined);
  assert.equal(ready(resolved(configured), st), true);
  assert.equal(resolved(configured).VISIT_INR_GP, "450");
  assert.equal(resolved({ ...configured, VISIT_INR_GYN: "720" }).VISIT_INR_GYN, "720");
  assert.equal(ready(resolved(configured, new URL("https://app.doctine.com")), st), false);
  assert.equal(ready(resolved(configured), { ...st, maintenance: { on: true } }), false);
  for (const patch of [{ CONSULTATIONS_ENABLED: "false" }, { STRIPE_SECRET_KEY: "sk_live_" + "example" },
    { STRIPE_WEBHOOK_SECRET: undefined }, { VISIT_LIVE_PAYMENTS: "true" }, { SUPABASE_URL: "https://another.invalid" }]) {
    assert.equal(ready(resolved({ ...configured, ...patch }), st), false);
  }
  assert.equal(resolved({ ...demoEnv, DAILY_API_KEY: "example" }).DAILY_API_KEY, "");
  const list = () => act(patient, "list");
  await act("anonymous", "list", {}, 401);
  const catalog = await list();
  assert.equal(catalog.doctors.length, 4);
  assert.equal(JSON.stringify(catalog).includes(doctor), false);
  assert.equal(
    (await db.query("select has_function_privilege('authenticated','public.visit_api(uuid,text,jsonb)','execute') ok"))
      .rows[0].ok,
    false,
  );
  const request = {
    doctor: catalog.doctors[0].id,
    specialty: "General physician",
    mode: "video",
    fee: 45000,
    reason: "Synthetic reason",
    scopes: ["medicines"],
    days: 1,
    confirm: true,
  };
  await act(doctor, "availability", { enabled: false });
  await act(patient, "request", request, 400);
  await act(doctor, "availability", { enabled: true });
  for (const bad of [{ fee: 1 }, { specialty: "Dermatology", fee: 60000 }, { confirm: false }, { scopes: ["unknown"] }])
    await act(patient, "request", { ...request, ...bad }, 400);
  const { id } = await act(patient, "request", request);
  await act(patient, "request", request, 400);
  const share = (await list()).visits[0].share;
  const prescription = randomUUID(),
    docId = randomUUID();
  await db.query(
    "insert into public.documents(id,user_id,client_id,title,category,document_date,source,fields,page_count) values($1,$2,3,'Synthetic','Prescription',current_date,'scan','{}',1)",
    [docId, patient],
  );
  await db.query(
    "insert into public.prescriptions(id,user_id,document_id,doctor,prescribed_on) values($1,$2,$3,'Synthetic prescriber',current_date)",
    [prescription, patient, docId],
  );
  const brief = (await db.query("select public.doctor_brief_data($1,$2,'brief') result", [doctor, share])).rows[0].result;
  assert.equal(brief.medicines.prescriptions[0].doctor, "Synthetic prescriber");
  for (const hidden of ["history", "documents", "profile", "labs", "allergies"]) assert(!Object.hasOwn(brief, hidden));
  await assert.rejects(db.query("select public.doctor_brief_source($1,$2,'page',$3,1)", [doctor, share, docId]));
  assert.equal(
    (
      await db.query("select consent->'share'->'scopes' scopes from private.consultation_requests where id=$1", [id])
    ).rows[0].scopes.join(","),
    "medicines",
  );
  const projection = (await db.query("select public.doctor_share_record($1,$2,'medicines') result", [doctor, share])).rows[0]
    .result.patient;
  assert.deepEqual(projection, { name: "Member " + share.slice(0, 8).toUpperCase() });
  assert.deepEqual(
    (await db.query("select public.doctor_shares($1) result", [doctor])).rows[0].result[0].patient,
    projection,
  );
  await assert.rejects(db.query("select public.doctor_share_record($1,$2,'history')", [doctor, share]));
  assert.equal((await act(other, "list")).visits.length, 0);
  await act(other, "offer", { id, time: new Date().toISOString() }, 403);
  await act(patient, "checkout", { id }, 403);
  const time = new Date(Date.now() + 3600000).toISOString();
  await act(doctor, "offer", { id, time });
  await act(patient, "agree", { id });
  const second = await act(other, "request", { ...request, scopes: [] });
  await act(doctor, "offer", { id: second.id, time });
  await act(other, "agree", { id: second.id }, 400);
  await act(other, "cancel", { id: second.id });
  console.log("PASS identity, listing, four specialties, consent, record boundaries, conflict checks");
  await act(patient, "bind", { id, session: "cs_fake" }, 400);
  await act(doctor, "checkout", { id }, 403);
  await act(patient, "checkout", { id });
  await act(patient, "checkout", { id });
  assert.equal(calls.length, 1);
  assert(!calls[0].includes("Synthetic") && !calls[0].includes(patient));
  const s = sessions.cs_test_0;
  assert.equal((await act(patient, "verify", { id })).state, "pending");
  await act(patient, "call", { id }, 403);
  await act(patient, "thread", { id, after: 0 }, 403);
  pay(s);
  s.amount_total++;
  await act(patient, "verify", { id }, 503);
  s.amount_total--;
  const event = { type: "checkout.session.completed", data: { object: { id: s.id } } };
  const hook = (t, key) =>
    invoke("", event, {
      "stripe-signature":
        "t=" +
        t +
        ",v1=" +
        createHmac("sha256", key)
          .update(t + "." + JSON.stringify(event))
          .digest("hex"),
    });
  const now = Math.floor(Date.now() / 1000);
  assert.equal((await hook(now, "wrong")).status, 400);
  assert.equal((await hook(now - 600, env.STRIPE_WEBHOOK_SECRET)).status, 400);
  event.type = "checkout.session.async_payment_succeeded";
  for (let i = 0; i < 2; i++) assert.equal((await hook(now, env.STRIPE_WEBHOOK_SECRET)).status, 200);
  assert.equal((await list()).visits[0].payment, "paid");
  await act(patient, "call", { id }, 403);
  await db.query("update private.consultation_requests set scheduled_for=now()-interval '1 minute' where id=$1", [id]);
  event.type = "checkout.session.completed";
  assert.equal((await hook(now, env.STRIPE_WEBHOOK_SECRET)).status, 200);
  console.log("PASS checkout, payment verification, signed webhook retries, delayed settlement, time gate");
  const msg = { id, body: "Test message", nonce: randomUUID() };
  await act(other, "send", msg, 403);
  await act(patient, "send", msg);
  await act(patient, "send", msg);
  const thread = await act(doctor, "thread", { id, after: 0 });
  assert.equal(thread.messages.length, 1);
  assert.equal(thread.messages[0].mine, false);
  await act(patient, "call", { id });
  await act(doctor, "call", { id });
  assert.equal(calls.at(-1).properties.room_name, calls.at(-2).properties.room_name);
  assert.equal(calls[1].privacy, "private");
  for (const { properties: props } of calls.slice(-2)) {
    assert.equal(props.canAdmin, undefined);
    assert.equal(props.permissions.canAdmin, false);
    assert(props.start_video_off && props.start_audio_off && props.enable_prejoin_ui);
    assert(!props.is_owner && !props.enable_recording_ui && !props.enable_live_captions_ui);
  }
  await db.query("update private.record_shares set revoked_at=now() where id=$1", [share]);
  await act(doctor, "thread", { id, after: 0 }, 403);
  await act(patient, "call", { id }, 403);
  assert.equal(
    (await act(doctor, "list")).visits.some((v) => v.id === id),
    false,
  );
  await act(patient, "cancel", { id });
  assert.equal((await act(patient, "verify", { id })).state, "refund_due");
  s.payment_intent.latest_charge.refunded = true;
  assert.equal((await act(patient, "verify", { id })).state, "refunded");
  console.log("PASS messaging, duplicate suppression, private room, revocation and refund tracking");
  for (const [i, d] of catalog.doctors.entries()) {
    const specialty = d.specialties[0],
      mode = ["text", "audio", "video", "text"][i];
    const fee = catalog.fees[specialty];
    const r = await act(patient, "request", { ...request, doctor: d.id, specialty, mode, fee, scopes: [] });
    const practitioner = people[i];
    const item = (await act(practitioner, "list")).visits.find((v) => v.id === r.id);
    assert.equal(item.share, null);
    assert.equal(item.specialty, specialty);
    await act(practitioner, "offer", { ...r, time });
    await act(patient, "agree", r);
    await act(patient, "checkout", r);
    const session = Object.values(sessions).find((s) => s.client_reference_id === r.id);
    assert.equal(session.amount_total, fee);
    pay(session);
    assert.equal((await act(patient, "verify", r)).state, "paid");
    await db.query("update private.consultation_requests set scheduled_for=now()-interval '1 minute' where id=$1", [r.id]);
    await act(patient, "send", { ...r, body: "Synthetic question", nonce: randomUUID() });
    assert.equal((await act(practitioner, "thread", { ...r, after: 0 })).messages.length, 1);
    if (mode === "text") await act(practitioner, "call", r, 403);
    else {
      await act(practitioner, "call", r);
      assert.deepEqual(calls.at(-1).properties.permissions.canSend, mode === "audio" ? ["audio"] : ["audio", "video"]);
    }
    await act(practitioner, "complete", { ...r, note: "Synthetic next steps" });
    const completed = (await list()).visits.find((v) => v.id === r.id);
    assert.equal(completed.status, "COMPLETED");
    assert.equal(completed.reply, "Synthetic next steps");
    await act(patient, "thread", { ...r, after: 0 }, 403);
    console.log("PASS no-chart booking through follow-up", specialty, mode);
  }
  for (const [decision, status] of [
    ["decline", "DECLINED"],
    ["refer", "REFERRED_IN_PERSON"],
  ]) {
    const r = await act(patient, "request", { ...request, scopes: [] });
    await act(doctor, decision, { ...r, note: "Synthetic reply" });
    assert.equal((await list()).visits.find((v) => v.id === r.id).status, status);
    await act(patient, "checkout", r, 403);
  }
  console.log("PASS decline and in-person referral before checkout");
} finally {
  await db.close();
}
