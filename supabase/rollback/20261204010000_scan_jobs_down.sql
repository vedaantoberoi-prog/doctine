-- Rollback for 20261204010000_scan_jobs.sql. Removes the document-reading job ledger (job keys, timings and error codes;
-- no document content). /api/scan keeps working without it (it reads without the ledger when these functions are
-- missing). Production needs the owner's approval.
drop function if exists public.admin_scan_jobs(uuid, int);
drop function if exists public.scan_job_status(uuid);
drop function if exists public.scan_job_finish(uuid, boolean, text, int);
drop function if exists public.scan_job_start(uuid, int);
drop function if exists private.scan_limits();
drop table if exists private.scan_jobs;
