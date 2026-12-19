# Doctine consultations

This is a disabled web pilot based on the cc72f12 source export. The homepage retains its public availability labels. The demo uses fictional people and prices. No doctor accounts, prices or credentials are seeded in production.

## Patient and doctor journey

1. Use separate verified Supabase accounts. A doctor completes the existing application at /doctor/. Reviewers verify the identity, registration, qualifications, specialty and contact details. The doctor lists the practice and separately opts into requests under Consultations and availability. Unlisting pauses new bookings. No automatic assignments or claims of instant availability.
2. The signed-in patient opens Consult a doctor from My Health or Share with a doctor. They pick a specialty, listed doctor and mode, describe the reason, and review the fee and consent. No chart information is required. A new share opens immediately, even if the visit is subsequently declined. The request and any new share are saved in one transaction. The patient can check who opened records and stop access under Share with a doctor. The request saves a versioned consent snapshot with the registration, fee, mode, scopes and expiry.
3. The doctor sees the reason and may offer a future time in India, decline, or recommend in-person care. The patient agrees to the exact mode and slot or cancels. Confirmation checks both calendars for conflicting 30-minute appointments. There is no automatic rescheduling. Refresh updates the roster and visits, with polling every 15 seconds when idle.
4. The patient opens hosted Stripe checkout. The server uses the stored amount in paise. Only a random visit reference and generic line item are sent by Doctine, without reason or chart data. Signed callbacks and Check payment re-fetch Stripe's checkout, intent and charge. Returning from checkout alone cannot activate care. An unpaid appointment reserves its slot until cancelled or elapsed. An expired checkout requires a fresh booking.
5. During a paid appointment both parties can chat. The app polls every 2.5 seconds when visible. Audio and video visits can open Daily in a private two-person room. The doctor can separately access each allowed scope in the audited doctor workspace. The doctor may finish with a short patient-facing follow-up. This does not issue a prescription.
6. Record access has its own lifetime. Cancellation, completion and decline do not revoke an existing record share. Stopping a linked share, expiration or loss of verification blocks further reads, messages and call token issuance. A call already joined or a join URL already issued may remain usable until the scheduled end. Leave the room to disconnect. Prior downloads, screenshots and information already seen cannot be withdrawn.

## Staging

- Run npm ci, npm run check, npm run test:server and npm run test:consult. Install Playwright Chromium and run npm run test:consult:browser. The last two use embedded PostgreSQL (PGlite) with the Supabase stubs, the migration chain and simulated external APIs. Never use real data in these tests. On a host with PostgreSQL 15+ run npm run test:db as well.
- Staging is bound to the documented doctine-staging.pages.dev site and hmlxqmhqfaxfgbizcjyg Supabase project. In an isolated staging project apply migrations in order through 20261219000000_consultations.sql, then deploy the app and its matching API. Keep production flags off. Configure the app's existing Supabase bindings and set VISIT_ORIGIN to the HTTPS app origin without a trailing slash. Set CONSULTATIONS_ENABLED=true. Configure the approved whole-rupee amounts in VISIT_INR_GP, VISIT_INR_GYN, VISIT_INR_DERM and VISIT_INR_PSYCH. Unconfigured specialties are hidden.
- Use a dedicated Stripe test account with INR card payments. Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET on the server. Subscribe the exact app URL /api/consult to checkout.session.completed and charge.refunded, preserving the raw body and Stripe-Signature. Do not share the endpoint with unrelated checkouts. Test failures, redirects, duplicate deliveries, cancellations, full refunds and delayed confirmations. Use only test cards. Verify merchant eligibility, reconciliation, fees and payout arrangements before real transactions. Live keys additionally require DOCTINE_ENV=production and VISIT_LIVE_PAYMENTS=true.
- For calls, configure DAILY_API_KEY on the server, disable recording and transcription on the provider, and validate room policies, expiry and camera/microphone behavior on two separate devices. Without this key only text mode is offered. Join links are bearer credentials. Do not log, save or share them.
- In the founder console enable doctor_onboarding, doctor_directory, record_sharing and consultation_requests. Enable doctor_brief for scoped prescription entries and review notes. The medicines scope includes structured prescription details in that brief. Documents alone shares titles and dates. Files are never supplied by checkout or chat. Existing report-text or AI permissions are shown separately. No AI summary is enabled by booking.
- Verify sign-in, doctor opt-in, availability, expiry and cross-account isolation with fictional staging accounts. Check blocked permissions, mobile networks and payment reconciliation. Confirm clinical, privacy, consent, data handling, incident response and refund policies before rollout. This pilot has no native checkout, automatic payouts, e-prescribing, notification delivery, emergency triage or final clinical record workflow.

## Operations and rollback

Disable consultation_requests to pause booking and communication. Keep the payment endpoint and keys available for outstanding events. Do not drop tables to roll back the app. Reconcile outstanding appointments before planned maintenance. Messages, reasons and notes are sensitive data stored in private tables. Set approved retention, export, deletion, access-review and backup policies before real patient use. Test revocation during a connected call with the provider before enabling calls.

Use restricted operations access to review the following queue. Refunds are manual in Stripe. Review the corresponding intent, confirm the disposition and process a full refund when appropriate. A verified refund event sets refunded. Inspect failed webhook deliveries and reconcile disputes, partial refunds, expired or cancelled checkouts, unavailable doctors, no-shows and deleted accounts separately. No automatic refund or dispute resolution is promised.

```sql
select b.visit, b.amount, b.state, b.intent, b.updated_at
from private.visit_charges b
left join private.consultation_requests v on v.id=b.visit
where b.state='refund_due'
   or (b.state='paid' and (v.id is null or (v.status='SCHEDULED' and
      (not private.visit_active(v) or v.scheduled_for+interval '30 minutes'<now()))))
order by b.updated_at;
```

### Isolated staging checkout

Only the separate staging ZIP embeds a simulated payment provider. It requires the exact doctine-staging.pages.dev origin, staging environment, staging Supabase URL, all four consultation switches on, no Stripe credentials and no CONSULTATIONS_ENABLED override. The production bundle excludes the simulator and the build checks this. The patient must explicitly confirm a simulated payment. A separate simulated payment reference is recorded in the staging database. No external transaction or money movement occurs. Example fees are ₹450, ₹700, ₹600 and ₹800 for general practice, gynaecology, dermatology and psychiatry. Keep test data fictional. To disable, switch off consultation_requests. Set CONSULTATIONS_ENABLED=false to disable the simulator independently. Use the Stripe configuration above for an actual provider test. Calls require a separate Daily key.
