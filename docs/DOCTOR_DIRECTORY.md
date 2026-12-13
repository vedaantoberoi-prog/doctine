# Doctine doctor directory

Status: **built and tested on staging, switch `doctor_directory` off, not in production** (14 Dec 2026).
Migration `20261214000000_doctor_directory` (rollback `supabase/rollback/20261214000000_doctor_directory_down.sql`).

## What it is, and what it is not

A signed-in patient can find a **verified** doctor who **chose to be listed**, read the registration details the
Telemedicine Practice Guidelines ask platforms to show, and start the usual share of their record with that doctor
without being handed a code. It is a way into record sharing and the Doctor Brief, nothing more.

Not included: booking, consultations, video, payments, prescriptions, ratings, reviews, rankings or "top doctor"
labels. The list is alphabetical by name. Being listed says only that Doctine checked the registration on the official
register; it is not a recommendation.

## The doctor's choice

- Off by default. Existing doctors are not listed. Only a doctor whose status is `VERIFIED` and whose verification has
  not lapsed can list, and only with an explicit confirmation of this text (shown on /doctor):
  > List me. I agree that signed-in Doctine users can see the details above in Doctine's list of verified doctors and
  > can choose to share their records with me. Patients can't book or consult with me through Doctine. I can stop being
  > listed at any time, and I'm unlisted automatically if my verification is suspended or lapses.
- The doctor sees a preview of exactly what patients will see, and may add the city where they practise (letters,
  spaces and `. ' ( ) -` only). Everything else comes from the verified application, which can't be edited once verified.
- Unlisting needs no confirmation and is immediate. Existing shares are not affected (the patient controls those).
- **Leaving `VERIFIED` always unlists** (suspension, lapse after 12 months, rejection, sent back), by a database trigger,
  so it can't be forgotten. **Re-verification never re-lists**: the doctor has to choose again.
- Every change is kept in `private.practitioner_listing_events` (append-only; removed only with the doctor's account).

## What patients see

Name, registration number, council and year, qualifications (degree, institution, year), specialties, languages, years
of experience, "about" text, city, and when the registration was checked and until when. Never: the account id, email,
documents, the sharing code, consultation modes (consultations aren't open), or anything about who shares with whom.
A doctor is identified in the directory by a separate random `directory_id`, so the account id never leaves the server.

Search: name and city (contains, any case; `%` and `_` are taken literally), specialty and language (exact, from the
listed doctors' own lists), 20 per page, alphabetical. A doctor searching as a patient never sees themselves. Only which
filters were used is logged, never what was typed.

## Sharing from the directory

`POST /api/share {action:"create", doctor:<directory_id>, …}`. The database (`share_create`) accepts a code or a
directory id, never both; a directory id works only while the doctor is listed and verified. Every other sharing rule is
unchanged: 1/7/30 days, explicit confirmation, one active share per doctor, at most 10 shares, report text only with
test results or documents, no extras unless ticked.

## Switches and enforcement

| Layer | Rule |
|---|---|
| Server | `/api/share` directory actions and sharing by directory id need `record_sharing` **and** `doctor_directory`; `/api/doctor` listing actions need `doctor_directory`. Sharing by code works with the directory off. |
| Database | Only `private.directory_visible()` doctors (listed, VERIFIED, not lapsed) are ever returned; a check constraint stops anyone non-verified being marked listed; all functions are executable by `service_role` only. |
| App | The list appears under the code box only when the server says the directory is on; doctor and patient text is shown as text, never markup. |

## Tests

- Database: `tests/doctor_directory.test.sql` (71 checks): defaults, grants, consent, city validation, search filters
  and ordering, no ids or emails in results, self-exclusion, profiles, sharing by directory id and every refusal,
  suspension/lapse unlisting, reinstatement doesn't re-list, direct writes, append-only history, account deletion.
  Rollback tested: removes everything, sharing and Brief tests still pass, re-apply passes.
- Server: `tests/directory.test.mjs` (11 tests).
- Browser: `tests/browser/directory.test.mjs` (32 checks), patient and doctor sides, 390 px.
- Staging: `tools/staging-doctor-directory.browser.js` (results below).

## Before production

1. Counsel: the listing consent text above, and whether showing registration details to all signed-in users needs
   anything further under the DPDP Rules and the telemedicine guidelines.
2. Clinician/operations: confirm what "about" text a doctor may publish (it was reviewed at verification).
3. Founder approval to apply the migration to production (switch stays off), then to switch it on once at least one
   real verified doctor has chosen to be listed.
