# Doctor Intelligence Brief (Stage 2)

A verified doctor with an active share opens one structured, read-only summary of what the patient shared. Every fact
links to its source, and missing, conflicting, unread and unchecked information is listed under "Information to
clarify". It is not a diagnosis, a clinician-written report, a consultation or a prescription.

Status: built and tested; **off in production** (switch `doctor_brief`, Founder only). Production also has
`doctor_onboarding` off and no verified doctors.

## What it reuses (nothing is duplicated)

| Piece | Where | Role in the brief |
| --- | --- | --- |
| Doctor verification | `private.practitioners`, `20261126000000_doctor_onboarding.sql` | Only `VERIFIED`, unexpired doctors pass `private.share_active` |
| Consented sharing | `private.record_shares`, `private.record_access_log`, `20261127000000_record_sharing.sql` | The only permission. Scope, expiry and revocation are checked on every call |
| Patient records | `health_profiles`, `health_records`, `medicines`, `medication_schedules`, `prescriptions`, `prescription_items`, `documents`, `document_pages`, `lab_results` | Read live; no copy is made |
| Lab comparison | `netlify/lib/gateway/labs.mjs` | Same test and same unit only, no unit conversion, alias disclosure, "missing is not normal" |
| AI call | `netlify/lib/stream.mjs` `messageOnce` | One bounded request, no tools |

## Data path

Doctor's browser → `POST /api/doctor` (sign-in token; the doctor is the user in the token, never an id in the body)
→ switches `record_sharing` and `doctor_brief` → `public.doctor_brief_data(doctor, share, purpose)` (database) →
`buildBrief()` (pure; `netlify/lib/doctors/brief.mjs`) → doctor's browser.

Sources: `POST /api/doctor {action: "brief_source", share_id, kind, id, page}` → `public.doctor_brief_source(...)`.

### Access is decided in the database, on every request

`doctor_brief_data` and `doctor_brief_source` (security definer, executable only by `service_role`) refuse unless:

1. The share exists and belongs to this doctor.
2. The share isn't revoked and hasn't expired.
3. The doctor is `VERIFIED` and not past `expires_at`. Suspension or lapse ends access at once.
4. For a source: the part was shared (`labs`, `allergies`, `history`, `medicines`, `documents`), and the item belongs to the share's patient.
5. For report page text: the patient ticked "Text read from my reports" (`include_report_text`), and the document is within the share. Lab reports count as within "Test results"; any report counts as within "List of documents".
6. For the AI overview's read (`purpose = 'brief_ai'`): the patient ticked "An AI-written overview" (`include_ai_summary`).

Refusals return `not found` (`P0002`), so a guessed id reveals nothing. Every successful read writes one row to
`record_access_log` (`brief`, `brief_ai` or `source`), which the patient sees under "Who opened what". Nothing is
cached or stored. A brief is rebuilt on every opening, so revocation takes effect on the next request.

### New patient choices (both off; existing shares get neither)

| Choice | Column | Effect |
| --- | --- | --- |
| Text read from my reports | `record_shares.include_report_text` | The doctor can open the stored page text of shared reports. Never the files |
| An AI-written overview for the doctor | `record_shares.include_ai_summary` | Shared parts are sent to the AI provider (Anthropic) to write the overview |

A share can't be widened. To change one, the patient stops it and creates a new one (unchanged rule).

## The brief (deterministic, no AI)

Sections: context (patient, reason in the patient's words, what was and wasn't shared, until when), basic details,
medicines (current / paused / stopped / from prescriptions read from documents), allergies, test results (all values,
plus trends for well-known tests), medical history, family history (reported), documents, and **Information to
clarify**.

Rules enforced by `buildBrief` and covered by `tests/doctor-brief.test.mjs`:

- **Sources.** Every fact has `{kind, id}`: `record`, `medicine`, `prescription`, `lab`, `document` (+ `field` for a value the patient confirmed in the report's details), or `profile`. No page numbers are invented: `lab_results` has no page, so a lab value links to its row and its report.
- **Provenance** is kept apart: entered by the patient, entered by a clinician, read from a document and checked by the patient, read by software and not checked, or imported.
- **Current medicines** are only those on the patient's own list with status active. A prescription read from a document is history.
- **Allergies.** With no allergy record the brief says "No allergy information recorded." It says "No known allergies" only when the patient chose that answer themselves.
- **Lab values** are shown as printed (value, unit, the report's range, the report's own flag, date, report). Nothing is called normal or abnormal. A missing range is listed to clarify.
- **Trends** cover `TREND_TESTS` only, within one unit. Every original value is shown, and changes between dates are labelled as changes, not as a diagnosis. Values in different units (g/dL vs g/L) are never compared.
- **Conflicts.** Two values for the same test on the same date; the patient's confirmed value against the software reading in the same report; a medicine listed both current and stopped; the same medicine current twice at different doses; a current medicine whose end date has passed; the same condition with different dates. A difference between the current list and an old prescription is shown as "may be a change over time", not as a conflict.
- **Unread and partial.** A report with no values "may not have been read yet. This is not the same as normal results." A document with no text, details or values is "not read yet: its contents are unknown, not empty." Partial text and possible duplicates are listed.

## The AI overview (optional, checked, never repaired)

`POST /api/doctor {action: "brief_overview"}` runs only if the patient allowed it. It makes one request
(`OVERVIEW_SYSTEM`, at most 900 tokens, no tools). The input is the brief's facts as JSON, limited to the clinical
sections. Document titles, the patient's free-text reason and report page text are **not** sent.

`validateOverview` keeps a statement only if all of these hold:

1. It cites at least one existing fact from an allowed section.
2. Every number in it appears in the cited facts.
3. It uses no words of need, urgency or instruction (`needs`, `requires`, `must`, `urgent`, `refer`, `ignore`, `diagnose`, `prescribe`, `recommend`, `should`), even if the facts contain them.
4. It uses no judging or diagnostic language (`suggests`, `consistent with`, `normal`, `high`, `low`, `improving`, `controlled`, …) unless the cited fact itself says so. ("No known allergies" falls under this rule.)
5. Every other word appears in the cited facts or in a short list of connecting words.

Rejected statements are counted and never returned. If none survive, the doctor sees "didn't pass Doctine's checks";
if the AI fails, "isn't available right now". Either way the facts below are complete. Accepted statements carry their
sources and the label "AI · not reviewed".

### Residual risks (prompt injection is not solved)

- Text written by others (lab test names, medicine names, condition titles) still reaches the model as quoted JSON data. The validator blocks invented numbers and words, and words of need or instruction. It does **not** stop the model from restating a misleading phrase that is literally in a cited fact. The doctor always sees the cited fact and its provenance next to the statement.
- The validator is lexical. It may wrongly reject a correct paraphrase; that is the intended failure direction.
- Report page text is shown to the doctor as inert text (escaped, never executed). It can still contain misleading content, as the paper original can.

## Performance

One database call builds the brief (per-section JSON aggregates, no N+1), plus one per opened source. The server logs
`db_ms`, `build_ms`, `ai_ms`, fact and clarify counts, and rejection codes. Medical content is never logged.

## Switches and release

| Switch | Production | Staging (for testing) |
| --- | --- | --- |
| `doctor_onboarding` | off | on for the synthetic test only |
| `record_sharing` | on (no verified doctors) | on for the synthetic test only |
| `doctor_brief` | **off** | on for the synthetic test only |

The migration is `supabase/migrations/20261213010000_doctor_brief.sql`; rollback is
`supabase/rollback/20261213010000_doctor_brief_down.sql`, tested on PostgreSQL. Rollback removes the functions and the
switch, restores the previous sharing functions, and keeps the two choice columns and the access log. Applying to
production needs the owner's approval, and so does switching on. Before anything is switched on in production:
counsel's review of the verification SOP and the new consent wording, and a clinician's review of the brief's rules
and `TREND_TESTS`.

## Tests

| Layer | File | What |
| --- | --- | --- |
| Database (real PostgreSQL) | `tests/doctor_brief.test.sql` | Grants; consent choices; brief contents; every refusal (other doctor, applicant, unknown share, other patient's lab/record/text, unshared part, no report-text consent, suspended, lapsed, expired, revoked); access logging; AI-overview purpose; Founder-only switch |
| Brief engine | `tests/doctor-brief.test.mjs` | Sources, provenance, medicines, allergies, labs, trends, conflicts, unread, overview checker, injection |
| Endpoint | `tests/sharing.test.mjs` | Switches, doctor from the token, 404 on ended shares, validation, no medical content in logs, overview permission, AI failure, consent pass-through |
| Browser | `tests/browser/doctor-brief.test.mjs`, `tests/browser/sharing.test.mjs` | The doctor's screen end to end (real engine), sources, inert report text, revocation clearing the screen, 390 px; the patient's opt-ins |
| Staging | `tools/staging-doctor-brief.browser.js` | Synthetic doctor and patients through the DEPLOYED endpoints, the doctor verified by a synthetic reviewer through `admin_practitioner_transition`, every account deleted after. 13 Dec 2026, commit ce40e49: 36/36 checks passed |

## Staging run (13 Dec 2026, commit ce40e49)

Synthetic patient P had allergies, a condition, family history, active and stopped medicines, two lab reports (one
checked, one read by software) and an unread document; patient Q had their own records. Doctor D applied through
`/api/doctor`. A synthetic reviewer verified D through `admin_practitioner_transition`; its evidence says no real
register was checked. An applicant U submitted and was never verified.

| Step | Result |
| --- | --- |
| P shares all 6 parts for 7 days, with report text and the AI overview ticked; D sees exactly one patient | passed |
| Brief: 13 facts, current vs stopped medicines, doses and reminder times, allergy reactions, lab values with units, dates and ranges, the HbA1c series, the unread document, family history; no false conflicts; nothing of Q | passed (712 ms, 15 KB) |
| Source of a lab value; report page text | passed (743 ms) |
| Q's lab value, record and document through P's share | 404 each |
| Unverified applicant; Q's account; direct database call from the browser | 404, 404, 403 |
| AI overview (real AI, one request) | 5 statements accepted, 1 rejected, 3.9 s; none diagnoses, advises or repeats the injected text |
| P's access log | brief, brief_ai, source entries |
| After revocation: brief, a source opened before, report text, overview | 404 each |
| Share without extras: overview, report text, an unshared part | not_allowed, 403, 403 |
| Expired share; suspended doctor (brief, source, patient list) | 404; 404, 404, 403 |
| All 5 synthetic accounts deleted through `/api/account`; nothing left in the database or storage | passed |

The staging switches were switched on for the run and off again afterwards.

## Staging run of the brief screen (13 Dec 2026, commit 3609e16)

The synthetic verified doctor signed in to `/doctor/` on the deployed staging site and used the brief screen on a share of
labs and medicines (no extras, so no AI call). Same synthetic set-up as above; the full API run passed again (29 of 29,
AI overview: 4 statements accepted, 2 rejected by the checker, none diagnosing or repeating the hidden instruction).

Screen: 13 checks, 12 passed first time. The patient is listed only after "Show patients sharing with me"; exactly one
active share is listed (the revoked one isn't); the brief opened in 912 ms; current and stopped medicines are separate;
unshared allergies are absent; the overview says the patient didn't allow AI; values are shown as printed and never
called normal or abnormal; neither the report text nor its hidden instruction appears; all 5 fact rows carry provenance
and a Source button; Source opens the exact value (HbA1c 8.1, scanned report B) in a panel that says it was logged and
that the report text wasn't shared; Back returns to the list; no script errors. The one first-time failure was the
test's own selector (it opened the other report's HbA1c row, 7.8); re-run with the value-specific selector, it passed.

Found on the way: the doctor page can't be framed (its `frame-ancestors` setting, as intended) and the browser pane opens
`window.open()` in the same tab, so the screen step is now a separate script (`tools/staging-doctor-brief-screen.browser.js`)
with the run's state kept in the tab's sessionStorage (`DBRIEF.prepareScreen()` / `DBRIEF.resume()`). Because the first
attempt lost the in-memory sign-in tokens, the four remaining synthetic accounts were given a throwaway password on the
staging database and deleted through `/api/account`. Afterwards: 0 synthetic users, practitioners, shares, documents or
orphaned files; the three staging switches are off again. Expiry and suspension weren't repeated (they passed on ce40e49).
