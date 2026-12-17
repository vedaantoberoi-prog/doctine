# Staging verification and file recovery

## Records-only candidate

Use an isolated staging worker and a different Supabase project from production. Set AI_RECORDS_ONLY=true in the staging server environment only. Keep the existing document upload and local PDF reading settings enabled, maintenance off, and outbound messaging disconnected. Leave provider credentials out of this drill. This override restricts connected web API routes. It does not control a separate offline or direct provider build. Do not distribute direct builds for this exercise.

Require /api/config to return staging, recordsOnly true, settingsSource database, accounts supabase, document_upload and pdf_reading true, aiAvailable false and all four AI flags false. Verify two synthetic accounts, manual record entry and reloading, file opening, corrections, download and logout. Ordinary chat, scan, assist, pilot, gateway and provider checks must not reach a model. Confirm the fixed emergency path separately. A paused service cannot pass live medical evaluation. Keep a separate isolated evaluation candidate and bind the clinical report to its build, flags and approved models.

Run node tools/check-environments.mjs for the public deployment comparison. A difference is expected during restricted staging. Exit 0 reports matching selected metadata only. Exit 1 means drift and 2 means incomplete evidence. Neither public metadata nor the console establishes model identity, billing balance or isolation of integrations.

For the admin release display, store the full commit and run on evaluation, doctor_review and production. Record passed, failed, total, errors and critical on evaluation. Keep attempts newest first. A matching display is informational. Gate 7 still requires independent clinical review. Avoid including any patient information in release artifacts.

## Quarantined recovery

Only a recovery operator with approved access should run this on immutable offline copies. Keep data outside the repository and public CI. Authenticate both archives before opening them. On a matching restored snapshot containing storage.objects, use psql -XAt -v ON_ERROR_STOP=1 -f tools/restore-inventory.sql with a private output file. The backup drill's schema placeholders alone are insufficient.

Run node tools/reconcile-restore.mjs RESTORED_DIRECTORY DATABASE_JSON EXCLUSIONS_JSON. The final argument is an independently reviewed array of SHA-256 keys for objects suppressed since the backup. Compute each over the UTF-8 bucket name, slash and exact object path. Even hashed inventories are sensitive. An empty list is valid only after confirming no exclusions. The tool never modifies the directory. It checks a one-to-one match, bytes and file hashes, and blocks excluded objects. It cannot establish manifest authenticity or discover missing deletion instructions on its own.

On failure, keep the snapshot isolated. Reconcile timing differences, removals and permissions independently. Capture recovery start, validated reconnect time and last recoverable write to measure downtime and data loss. Verify revoked sessions and grants before any separately approved cutover.
