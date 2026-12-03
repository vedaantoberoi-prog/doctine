# Doctine · data retention and deletion

**Status:** written 4 Dec 2026, enforced by migration `20261204020000_retention.sql` (operational logs) and by the
existing account-deletion flow (`netlify/functions/account.mjs`). **Not yet reviewed by a lawyer**: the open legal
questions are listed at the end. Until that review, treat the periods below as Doctine's operating rules, not as a
statement of legal compliance.

## The rule in one line

A person's health information stays until **they** delete it or their account; Doctine never deletes it on a timer.
Operational logs (which hold no health information) are deleted on a fixed schedule, table by table, as listed below.

## 1. A person's own data

| What | Where | Kept | How it is deleted |
| --- | --- | --- | --- |
| Health profile, history, allergies, medicines, dose log, vital readings | `health_profiles`, `health_records`, `medicines`, `medication_schedules`, `dose_events`, `vital_readings` | Until the person removes the item or deletes their account | In the app (each item), or **Delete my account** |
| Medical documents: record, readings, page images | `documents`, `lab_results`, `prescriptions`, `document_pages`, `document_chunks`; storage bucket `health-documents` | Same | Deleting a document removes its readings, pages and search pieces (foreign keys). Account deletion removes every file in the person's folder, then the account. |
| AI readings of a document | `documents.extraction`, `lab_results` (origin `ai_extracted`) | Same as the document | With the document. They stay **unconfirmed** until the person checks them; data-quality checks say so. |
| Saved conversations | `conversations`, `messages` | Only while the person's **chat history** consent is on (the database refuses to store a chat without it); kept until the person deletes the chat or their account | In the app, or account deletion |
| Consents and their history | `consents`, `consent_log` | For the life of the account (proof of what the person agreed to, and when) | Account deletion |
| Record sharing with a doctor | `record_shares` (1, 7 or 30 days; can be stopped any time), `record_access_log` (each time the doctor opened something) | Share: until it expires or is stopped. Access log: for the life of the account, so the person can always see who saw what | Account deletion |
| Guardian emergency incidents | `guardian_incidents` and related | The location is erased 30 days after an incident closes; closed incidents are deleted after 12 months | Automatic (`guardian_purge`, run by the daily retention job) |

**Delete my account** (`DELETE /api/account`): the person's identity is taken from their own sign-in, never from the
request. Every file in their storage folder is removed first, then the sign-in account, and the database removes all of
their rows through `ON DELETE CASCADE`. It cannot be undone. It does **not** remove: the security request log (kept for
its legal period: it holds the IP address, account id and request details such as route and status, but no health data), the admin audit log, and counts that never named them.

## 2. Operational logs (no health information)

Enforced by `private.retention_rules` and `public.retention_purge()`. The daily job runs at 03:17 UTC when the
`pg_cron` extension is on; the admin console (AI infrastructure → Data operations → Retention) shows each table's
oldest row, whether anything is overdue, and has **Run now** (maintenance permission, audited).

| Log | Kept | What it holds | Why this long |
| --- | --- | --- | --- |
| `ai_chat_events` | 30 days | Outcome, safety layer, timings per assistant reply. No message, no account | Operations |
| `ai_traces` | 30 days | Per-request timing, tokens, cost. No message | Operations |
| `scan_jobs` | 30 days | Document-reading job key, attempts, timings, error code. No document content | Operations |
| `ai_provider_checks` | 90 days | AI provider health checks, no person's data | Operations |
| `uptime_checks` | 90 days | Doctine's own service checks | Operations |
| `error_hits` / `error_groups` | 90 / 180 days | Error kinds and places | Debugging |
| `rate_limits` | 8 days | Request counters for hashed subjects | Abuse protection |
| `data_quality_events` | 365 days | How often each data-quality finding appears. No account or record | Product quality |
| `security_log` | 370 days | Security request log: time, route, status, IP address, account id, hashed browser signature. No health data | CERT-In Directions of 28 Apr 2022 (180 days, kept in India) and DPDP Rules 2025 rule 6 (at least one year, from 13 May 2027) |
| `analytics_events` | 400 days | Product analytics events (with the account id; no health data) | About 13 months of trends |
| `retention_runs` | 400 days | This job's own record of what it deleted | Accountability |

Never deleted automatically: `admin_audit_log` (append-only record of every administrative action).

The tests in `tests/data_ops.test.sql` check that no health-record, consent or audit table is under an automatic
deletion rule, that a five-year-old document survives a purge, and that only an admin with maintenance permission can
run it.

## 3. Outside Doctine

| Who | What they receive | Retention |
| --- | --- | --- |
| Anthropic (AI provider, United States) | The question, the relevant parts of the person's record they chose to share with the assistant, and document images they chose to send for reading | Per Anthropic's commercial terms; check the current terms and whether zero-data-retention applies to Doctine's organisation |
| Embeddings provider (only if switched on, `netlify/lib/embeddings.mjs`) | Approved public guidance, and only words from a question that already occur in that guidance (no names, places, dates or numbers) | Self-hosted on Oracle: Doctine's own server, nothing kept. Voyage AI: a new processor; needs a decision and an agreement first |
| Supabase (database and storage, Mumbai region) and Cloudflare (app hosting) | Everything above, as Doctine's processors | Doctine's rules above; their own logs per their terms |

## 4. Open questions for a qualified lawyer (India)

1. **DPDP Act 2023, section 8(7):** personal data must be erased when the purpose is no longer served or consent is
   withdrawn. Is "until the person deletes it" acceptable for a health record the person keeps for themselves, or must
   inactive accounts be erased after a period (and the person warned beforehand, as rule 8 of the DPDP Rules 2025
   describes for some classes of data fiduciary)?
2. **Withdrawal of consent:** when someone switches off chat history or cloud storage, should their existing saved
   chats or documents be erased automatically, or only on request?
3. **Security log after account deletion:** is keeping request lines (with the IP address and account id) for the remainder of the legal period
   consistent with the erasure request?
4. **Medical-records rules:** do any rules on retaining medical records apply to Doctine as a personal health record
   (not a clinical establishment)?
5. **Cross-border transfer:** requests to Anthropic (and Voyage, if ever used) are processed in the United States.
6. **Backups:** Supabase's own backups keep deleted rows until they expire. How long, and is that acceptable?
