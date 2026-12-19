> This document describes the original pilot. The later, disabled-by-default web booking and payment flow is covered in [Consultations](CONSULTATIONS.md).

# Doctine · Stage 4: foundations for a controlled doctor pilot

Status (14 Dec 2026): built and tested on staging; migration `20261215000000_doctor_pilot` (rollback
`supabase/rollback/20261215000000_doctor_pilot_down.sql`) **not applied to production**; no production switch changed.
No real doctor pilot has taken place. Nothing here enables consultations, bookings, payments, calls or prescriptions.

## 1. Current state found before this stage (verified 14 Dec 2026)

| Capability | Classification | Evidence |
|---|---|---|
| Doctor application (details, files, submit) | Implemented and verified (staging); disabled by switch in production | `doctor_onboarding` off in production; staging runs 13–14 Dec |
| Verification by a reviewer | Implemented and verified, **but recorded one combined check** (name, number, council, active, photo ID); qualification and contact details were not recorded (TPG 2020 §5.2 asks for both before listing) | `admin_practitioner_transition` in 20261126000000 |
| Record sharing by code | Implemented and verified; **on in production with no verified doctor**, so patients see "Share with a doctor" but no code exists yet | production `record_sharing=true`, 0 practitioners |
| Doctor Intelligence Brief | Implemented and verified on staging; deployed to production disabled (`doctor_brief` off) | 36/36 + 29/29 + screen 13/13 staging runs |
| Doctor directory | Implemented and verified on staging (31/31 API, 8/8 patient screen); deployed to production disabled. The doctor's listing card had **not** been tested on the deployed site; specialties were shown as if checked | DOCTOR_DIRECTORY.md |
| Reviews, corrections, questions, notes, AI feedback | Not implemented | — |
| Consultation workflow | Not implemented | — |
| Longitudinal engine | Partially implemented: the brief groups lab series by test and unit, oldest first, with cautions | `netlify/lib/gateway/labs.mjs`, brief "Over time" |
| Paid medical evaluation of the latest chat build | Not run since 11 Dec (AI credit low); the real-browser streaming check ran on every staging deploy | staging runs |
| Clinician and legal review | Blocked by an external dependency (people) | — |

Production and staging, as checked: same app commit (bd403bb), same database functions through 20261214000000;
production switches `record_sharing` on, `doctor_onboarding`, `doctor_brief`, `doctor_directory` off; no practitioners,
shares or listings in either. Staging also holds two fictional fixture accounts from 22 Nov (`…@example.test`), left as is.

## 2. Official registration checks (researched 14 Dec 2026)

- The NMC's **Unified Pan-India Registration Portal** (upir.nmc.org.in) is live. It offers a public **Search Doctor**
  page (doctor name, SMC registration number, year, NMR ID, State Medical Council). Its site and FAQ document no
  interface for platforms, so Doctine does **not** automate or scrape it.
- Reporting from 2 Oct 2026 said the National Medical Register was not yet complete or fully searchable, pending the
  State Medical Councils' data. A record that can't be found is therefore "could not verify", not "not registered".
- Verification stays a **manual check by an authorised reviewer**, recorded in Doctine.

### Verification procedure (what the reviewer does and what is recorded)

1. Open the application (Admin → Doctor verification). Open each file; every opening is logged and the link lasts 60 s.
2. **Registration**: search the doctor on the official source (default: UPIR Search Doctor; else the NMR or the State
   Medical Council register). Tick name, registration number, council and *active* only if each matches.
3. **Identity**: the photo ID matches the applicant's name and photo.
4. **Qualification**: the degree certificate matches the declared qualification (and the register, where it shows it).
5. **Contact details**: the account email is confirmed; any phone given was checked.
6. **Specialty**: "verified" only if a postgraduate degree or register entry supports it; otherwise "self-declared"
   (patients see "self-declared").
7. Tick the documents reviewed (registration certificate, degree certificate and photo ID are required), write what
   could not be verified, and verify. If anything fails: **Ask for more information** (the doctor sees the note, edits
   and resubmits) or **Reject** with a reason.

Recorded with the decision: reviewer, source, date checked (≤ 30 days before), register reference, each check, the
documents reviewed, what could not be verified, notes; the decision lasts 12 months (next review = expiry). The
database refuses a verification that lacks any required item, documents that aren't the applicant's, or an old check.
Suspension, lapse, rejection and re-verification unlist the doctor; a lapse also clears the recorded checks.

## 3. What this stage built

- **Five-check verification** and a new **INFO_REQUIRED** state (staff ask; the doctor edits and resubmits).
- **Directory**: lists only doctors with identity, registration, qualification and contact verified; cards say whether
  the specialty was checked, that listed doctors aren't Doctine employees or recommendations, and that consultations and
  appointments aren't available.
- **The doctor's work on a share**, never changing the patient's record and allowed only while the share is active and
  the doctor verified:
  - mark a fact **reviewed** or **confirmed** (the doctor's own statement), or record a **clinician correction** shown
    beside the untouched original;
  - **ask the patient** about one fact or in general; withdraw an open question;
  - write a **review note**: every edit is a new version, the earlier versions are kept, nothing rewrites it; the
    patient sees it; the doctor can read their own notes after the share ends but can't add to them;
  - **rate an AI overview statement** (correct, incorrect fact, missing information, misleading, wrong source, poorly
    prioritised). Stored as category + fact ids, not the text; nothing trains on it.
  - Each write is in the patient's access log ("asked you a question", "wrote a review note", "marked a record as
    reviewed or added a correction").
- **Patient**: "From your doctors" on the Share screen: answer questions; read review notes (clearly not a consultation,
  diagnosis or prescription).
- **Consultation requests: backend only** (switch `consultation_requests`, off; no screen). States: REQUESTED →
  UNDER_REVIEW → ACCEPTED / DECLINED / INFO_REQUIRED / REFERRED_IN_PERSON; ACCEPTED → MODE_AGREED (text, audio, video) →
  SCHEDULED → COMPLETED; CANCELLED by either side; in-person referral possible at any open step. Only the doctor accepts,
  declines, asks for information, refers, schedules or completes; declines, information requests and referrals need a
  reason for the patient. Separate from sharing; a request needs an active share.

## 4. Designs for later stages (not built)

### Consultation record
Patient; doctor and registration **as at the consultation**; date/time; mode; consent record; presenting complaint;
history; observations; assessment; advice and follow-up; investigations requested; clinician-issued prescriptions (TPG
lists O/A/B; Prohibited never); status; supporting documents; audit history. AI-written pre-consultation summaries,
doctor-authored notes, doctor-confirmed facts and patient-entered information stay separate types. AI may format a note
only on the doctor's request, shown for review before saving.

### Longitudinal health evolution
An append-only `health_events` view over existing tables (no second source of truth): patient, event type
(diagnosis recorded, medicine started/changed/stopped, lab value, symptom reported, clinician-reviewed finding, family
history, document uploaded), concept (original wording kept; any normalised code alongside), source, **source date vs
recorded date vs effective date**, units and reference range, provenance, confirmation status, author, version. Rules:
upload date is never taken as the event date; a medicine on an old prescription is history unless the patient lists it;
similar concepts are linked, never merged away; comparisons only within the same unit, showing previous and latest
value, direction, interval, gaps and conflicting sources, **without** calling a change improvement or deterioration and
without inferring a diagnosis. The brief's lab series already follows these rules for test results.

### AI for the doctor
Three separate outputs, each statement citing facts and checked against them before display: (A) patient-context
summary (exists as the optional overview), (B) information gaps (exists, built without AI as "Information to clarify"),
(C) timeline changes (to build on the events view). Doctor feedback (built) is evaluation data. Any future learning
needs lawful, consented, de-identified data, clinical review and controlled releases; Doctine does not claim to learn
from consultations.

## 5. Requirements matrix (India)

| Requirement | Official source | Doctine workflow | Implemented | Missing | Human review |
|---|---|---|---|---|---|
| Platform verifies RMP name, qualification, registration number, contact details before listing | Telemedicine Practice Guidelines 2020 §5.2 | Verification, directory | Five checks; listing requires all but specialty | Periodic re-check beyond 12-month expiry policy | Counsel: is 12 months adequate; reviewer SOP sign-off |
| Consumers consult only registered RMPs | TPG §5.1 | Directory, sharing | Only verified doctors listed or shareable | Consultations not built | — |
| AI/ML cannot counsel or prescribe | TPG §5.4 | Brief overview, chat | AI overview is checked, labelled "AI · not reviewed", never advises; no prescriptions | — | Clinician review of overview rules |
| Grievance mechanism | TPG §5.6 | App | In-app Help and feedback | A named grievance officer and published process | Counsel |
| RMP identifies self and shows registration number | TPG §3.2 | Directory card, share form | Registration number, council, year shown | Consultation and prescription documents (not built) | — |
| Patient identification; minors with an adult | TPG §3.2 | Sharing, future consultation | Sign-in account; age shown to doctor | Identity check for consultations; minors' flow | Counsel, clinician |
| Consent (implied when the patient initiates; explicit recorded otherwise) | TPG §3.4 | Sharing, extras, listing | Explicit, recorded consent for every share and each extra; doctor's listing consent | Consultation consent record (designed) | Counsel: wording |
| RMP chooses the mode; in-person when examination is needed; patient may insist on in-person | TPG §3.1, §3.5, §3.7.1 | Consultation state machine | Doctor alone accepts / refers in person; text, audio, video | Screens | Clinician |
| Emergencies: first aid advice and referral | TPG §1.4, §4.5 | Chat, future consultation | Chat shows 112 guidance first | Consultation flow | Clinician |
| Prescriptions per IMC rules; drug lists; Prohibited list never | TPG §3.7.4 | Future prescriptions | None issued; AI never prescribes | Everything | Counsel, clinician |
| Records of the interaction and patient records used | TPG §3.7.2 | Notes, access log | Versioned notes, append-only logs | Retention period ("as prescribed") | Counsel: retention |
| Fees and receipts | TPG §3.7.3 | Future payments | None (no fees shown) | Everything | Counsel |
| Notice and consent for personal data, purpose-specific | DPDP Act 2023; DPDP Rules 2025 (notified 14 Nov 2025, phased over 18 months) | Sign-up, sharing, AI extras | Purpose-specific consent per share; AI extra names the provider | Full notice review; consent-manager readiness | Counsel |
| Reasonable security safeguards; breach notice to affected people | DPDP Act; Rules | All | RLS, server-only functions, logs, alerts, backups | Formal breach runbook against the Rules | Counsel, security |
| Access, correction, erasure (respond within 90 days) | DPDP Rules | Account | Account deletion removes data; correction in-app | Formal request handling and timelines | Counsel |
| Children's data: verifiable guardian consent (healthcare exemption) | DPDP Rules | Sign-up | 18+ sign-up | Minors' flow | Counsel |

A consent checkbox does not by itself satisfy every legal requirement; this matrix records what is built, not legal
sign-off.

## 6. Security checks covered by tests

Suspended doctor; expired verification; revoked share; expired share; wrong doctor; wrong patient; unauthenticated;
direct database calls from a browser (all pilot functions are service-role only); cross-patient items through a share;
privilege escalation in the verification flow (self-review refused; missing checks refused; foreign documents
refused); malicious text in questions, notes, profiles and report text (rendered as text); AI feedback without consent.
Prompt injection is mitigated, not solved: the overview never sees document titles or report text, and every statement
is checked against facts before display.

## 7. Staging pilot (14 Dec 2026, deployed commit ce2fdf2 + the database fix in c0f9ccf)

Synthetic people only: patient P, another patient Q, doctor D, reviewer R (verification evidence labelled
"SYNTHETIC STAGING TEST - no real register was checked"). For the run the switches `doctor_onboarding`, `record_sharing`,
`doctor_brief` and `doctor_directory` were on; `consultation_requests` stayed off; afterwards all were off.
The reviewer acted on the staging database with `admin_practitioner_transition` (the admin console needs two-step
sign-in, which a synthetic reviewer can't complete); the screens were the deployed staging pages in a real browser,
signed in through their own sign-in forms. No AI was called (the patient didn't allow an AI overview).

API run: 29 checks, 28 passed, 1 failed then fixed:
- **Step 3 failed first**: the reviewer's "more information needed" note was not saved, so the doctor saw no reason
  (`practitioner_move` kept reasons only for the older states). The database tests hadn't caught it because their
  shared `expect` helper treated a NULL result as a pass. Fixed in the migration (c0f9ccf), the helper now requires
  true in all 16 test files (only the two new files had been hiding a problem), re-applied to staging, and step 3 passed.
- Steps 1–5 and 7–20 passed: two incomplete verifications refused (qualification not checked; only one document
  named); verified with the five checks; listed with consent; found and opened in the directory (specialty
  self-declared, no consultations, no account id or email); shared medicines, test results and documents (not
  allergies); the doctor saw only that; brief and sources opened, the unshared allergy refused (403); unread document
  and unchecked value flagged; question, clinician correction (original value 8.1 unchanged), note v1→v2; another
  account refused; the patient saw the question, the note and each action in their access history, another patient
  saw nothing; the doctor saw the answer; after the patient stopped sharing, the brief, source, question, note and
  review were all refused on the next request (404 ×5) while the doctor could still read their own note; after
  suspension the doctor left the directory, couldn't list, read notes (404) or see patients (403), and nobody could
  share with them from the directory (404). Brief opened in under a second.

Screens on the deployed site: 17 of 17 passed:
- doctor (/doctor/, signed in through its form): the listing card (Listed, since when, Pune; specialty
  "self-declared, not checked by Doctine"; "aren't Doctine employees or recommendations"; "consultations and
  appointments aren't available"); the status naming the four checks; the brief without allergies; the question and
  correction beside the HbA1c value with the original shown; note version 2; Mark reviewed on the medicine; a general
  question sent; the note saved from the screen as version 3; no script errors;
- patient (/, signed in through its form): "From your doctors" with both questions and who asked, the latest note
  marked edited and "Not a consultation, diagnosis or prescription"; "Who opened what" naming the summary, a record,
  the question, the review and the note; the answer sent from the screen and shown as Answered; the directory card
  (self-declared specialty, not employees or recommendations, no booking); "already sharing" instead of a second share;
  no script errors.

Clean-up: all 4 accounts deleted through `/api/account`; afterwards 0 synthetic users, practitioners, shares,
questions, notes, reviews, AI feedback, consultation requests, listing events, orphaned admin rows, documents or
files; the temporary sign-in details kept in the staging tab's storage were removed. Security advisor: no new
warnings.

Not run in this stage: the paid live medical evaluation of the chat (AI credit about $4); the AI overview and AI
feedback against the real model (covered by the browser and server tests with the real checker); the admin console's
verification dialog on the deployed site (two-step sign-in; covered by the browser test).
