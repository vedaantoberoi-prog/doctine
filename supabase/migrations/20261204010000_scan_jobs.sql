-- Doctine · document-reading job ledger: status, retries, duplicate protection and concurrency limits (2026-12-04).
--
-- Each "read this document" request carries a job key made by the app. The server (/api/scan) calls these functions
-- AS THE SIGNED-IN PERSON (their own token, not the service-role key):
--   public.scan_job_start(p_job uuid, p_pages int)          → may this reading start now? (see the states below)
--   public.scan_job_finish(p_job uuid, p_ok bool, p_error text, p_ms int)
--   public.scan_job_status(p_job uuid)                      → the person's own job: status, attempts, last error
-- States from scan_job_start:
--   started      the reading may go ahead (attempt n of 3)
--   duplicate    this job already finished successfully: the app keeps the result it has; nothing is sent again
--   running      the same job is still being read (a double tap): wait
--   user_busy    the person already has 2 readings running: wait a few seconds
--   queue_full   6 readings are running across Doctine: wait a few seconds (protects the AI budget and rate limits)
--   gave_up      3 attempts failed: the app asks the person to type the details instead
-- A reading that never reports back is counted as failed ("timeout") after 90 seconds, so a crashed request can't hold
-- a place in the queue. The ledger holds NO document content, NO images and NO reading: only the job key, timings,
-- attempt count and an error code. Rows are deleted after 30 days (retention, 20261204020000).
-- Admin: public.admin_scan_jobs(p_actor uuid, p_hours int) → counts by status and error, timings; health.view.
-- Additive only. Rollback: supabase/rollback/20261204010000_scan_jobs_down.sql

create table if not exists private.scan_jobs (
  id         bigint generated always as identity primary key,
  user_id    uuid not null,
  job_key    uuid not null,
  status     text not null check (status in ('running', 'done', 'failed')),
  attempts   int not null default 1 check (attempts between 1 and 10),
  pages      int check (pages is null or pages between 1 and 30),
  error      text check (error is null or error ~ '^[a-z_]{1,40}$'),
  ms         int check (ms is null or ms between 0 and 600000),
  created_at timestamptz not null default now(),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_key)
);
create index if not exists scan_jobs_running on private.scan_jobs (started_at) where status = 'running';
create index if not exists scan_jobs_created on private.scan_jobs (created_at desc);
alter table private.scan_jobs enable row level security;
alter table private.scan_jobs force row level security;
revoke all on private.scan_jobs from public, anon, authenticated;

create or replace function private.scan_limits() returns jsonb language sql immutable set search_path = pg_catalog as $$
  select jsonb_build_object('per_person', 2, 'everyone', 6, 'attempts', 3, 'stale_seconds', 90) $$;

create or replace function public.scan_job_start(p_job uuid, p_pages int default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private as $$
declare
  v_uid uuid := auth.uid(); v_lim jsonb := private.scan_limits(); v_row private.scan_jobs;
  v_mine int; v_all int;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_job is null then raise exception 'job key required' using errcode = '22023'; end if;
  -- one decision at a time, so two requests can't both take the last place
  perform pg_advisory_xact_lock(hashtext('doctine.scan_jobs'));
  update private.scan_jobs set status = 'failed', error = 'timeout', updated_at = now()
    where status = 'running' and started_at < now() - make_interval(secs => (v_lim->>'stale_seconds')::int);
  select * into v_row from private.scan_jobs where user_id = v_uid and job_key = p_job;
  if found then
    if v_row.status = 'done' then return jsonb_build_object('state', 'duplicate'); end if;
    if v_row.status = 'running' then return jsonb_build_object('state', 'running', 'retry_after', 5); end if;
    if v_row.attempts >= (v_lim->>'attempts')::int then return jsonb_build_object('state', 'gave_up', 'attempts', v_row.attempts); end if;
  end if;
  select count(*) filter (where user_id = v_uid), count(*) into v_mine, v_all from private.scan_jobs where status = 'running';
  if v_mine >= (v_lim->>'per_person')::int then return jsonb_build_object('state', 'user_busy', 'retry_after', 10); end if;
  if v_all >= (v_lim->>'everyone')::int then return jsonb_build_object('state', 'queue_full', 'retry_after', 5); end if;
  insert into private.scan_jobs as j (user_id, job_key, status, pages)
  values (v_uid, p_job, 'running', case when p_pages between 1 and 30 then p_pages end)
  on conflict (user_id, job_key) do update set status = 'running', attempts = j.attempts + 1, error = null, ms = null,
    started_at = now(), updated_at = now()
  returning * into v_row;
  return jsonb_build_object('state', 'started', 'attempt', v_row.attempts, 'max_attempts', (v_lim->>'attempts')::int);
end $$;

create or replace function public.scan_job_finish(p_job uuid, p_ok boolean, p_error text default null, p_ms int default null) returns boolean
language plpgsql security definer set search_path = pg_catalog, private as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  update private.scan_jobs set status = case when p_ok then 'done' else 'failed' end,
    error = case when p_ok then null when p_error ~ '^[a-z_]{1,40}$' then p_error else 'unknown' end,
    ms = case when p_ms between 0 and 600000 then p_ms end, updated_at = now()
  where user_id = v_uid and job_key = p_job and status = 'running';
  return found;
end $$;

create or replace function public.scan_job_status(p_job uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, private as $$
  select coalesce((select jsonb_build_object('status', status, 'attempts', attempts, 'max_attempts', (private.scan_limits()->>'attempts')::int,
    'error', error, 'ms', ms, 'started_at', started_at, 'updated_at', updated_at)
    from private.scan_jobs where user_id = auth.uid() and job_key = p_job), jsonb_build_object('status', 'unknown')) $$;

create or replace function public.admin_scan_jobs(p_actor uuid, p_hours int default 24) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
declare v_since timestamptz := now() - make_interval(hours => greatest(1, least(coalesce(p_hours, 24), 720)));
begin
  perform private.require(p_actor, 'health.view');
  return jsonb_build_object(
    'since', v_since, 'limits', private.scan_limits(),
    'running_now', (select count(*) from private.scan_jobs where status = 'running'),
    'done', (select count(*) from private.scan_jobs where created_at >= v_since and status = 'done'),
    'failed', (select count(*) from private.scan_jobs where created_at >= v_since and status = 'failed'),
    'retried', (select count(*) from private.scan_jobs where created_at >= v_since and attempts > 1),
    'errors', coalesce((select jsonb_object_agg(error, n) from (select error, count(*) n from private.scan_jobs where created_at >= v_since and error is not null group by error) e), '{}'::jsonb),
    'p50_ms', (select percentile_disc(0.5) within group (order by ms) from private.scan_jobs where created_at >= v_since and status = 'done'),
    'p95_ms', (select percentile_disc(0.95) within group (order by ms) from private.scan_jobs where created_at >= v_since and status = 'done'),
    'last_at', (select max(updated_at) from private.scan_jobs));
end $$;

revoke all on function public.scan_job_start(uuid, int), public.scan_job_finish(uuid, boolean, text, int), public.scan_job_status(uuid),
  public.admin_scan_jobs(uuid, int), private.scan_limits() from public, anon;
revoke all on function public.admin_scan_jobs(uuid, int) from authenticated;
grant execute on function public.scan_job_start(uuid, int), public.scan_job_finish(uuid, boolean, text, int), public.scan_job_status(uuid) to authenticated;
grant execute on function public.admin_scan_jobs(uuid, int) to service_role;
