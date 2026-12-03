-- Doctine · retention rules, enforced (2026-12-04). The written policy is docs/RETENTION.md; this is its enforcement.
--
-- Until now each log table deleted its own old rows "now and then, as new rows arrive" (a 1-in-50 chance per insert),
-- so a quiet table kept old rows indefinitely. This migration puts every operational log under one rule table and
-- one purge that runs daily, and records each run (counts only).
--
--   private.retention_rules   table → how many days its rows are kept, the timestamp column, and why (written by
--                             migrations only; nobody can change it from the app or the admin console)
--   public.retention_purge()  deletes rows past their rule, runs guardian_purge() (incident locations, closed
--                             incidents), returns and records the counts. Service role only.
--   public.admin_retention(p_actor)      security.view: the rules, rows and oldest row per table, the last runs
--   public.admin_retention_run(p_actor, p_request)   maintenance.manage: run the purge now (audited)
--
-- What this NEVER deletes: a person's health records, documents, medicines, conversations, consents or account
-- data. Those are kept until the person deletes them or their account (docs/RETENTION.md); deletion is theirs.
-- Also never: the admin audit log (append-only) and the doctor-access log of shared records (the patient's record of
-- who saw what; deleted with the patient's account).
-- Daily schedule: with the pg_cron extension switched on (Supabase → Database → Extensions), the job
-- "doctine-retention" runs at 03:17 UTC; without it, the admin console's "Run now" and the guarded inserts still apply.
-- Additive only. Rollback: supabase/rollback/20261204020000_retention_down.sql

create table if not exists private.retention_rules (
  table_name  text primary key check (table_name ~ '^[a-z_]{1,63}$'),
  time_column text not null check (time_column ~ '^[a-z_]{1,63}$'),
  keep_days   int not null check (keep_days between 1 and 3650),
  basis       text not null check (length(basis) between 5 and 300)
);
alter table private.retention_rules enable row level security;
alter table private.retention_rules force row level security;
revoke all on private.retention_rules from public, anon, authenticated;

insert into private.retention_rules (table_name, time_column, keep_days, basis) values
  ('ai_chat_events',      'at',           30,  'Assistant activity metadata (no messages). Operations only.'),
  ('ai_traces',           'at',           30,  'Per-request AI timing and cost metadata (no messages). Operations only.'),
  ('ai_provider_checks',  'at',           90,  'AI provider health checks (no person''s data).'),
  ('scan_jobs',           'created_at',   30,  'Document-reading job ledger (job keys, timings, error codes; no document content).'),
  ('data_quality_events', 'at',           365, 'Counts of data-quality findings (no account or record ids).'),
  ('uptime_checks',       'at',           90,  'Uptime history of Doctine''s own services.'),
  ('error_hits',          'hour',         90,  'Hourly error counts.'),
  ('error_groups',        'last_seen',    180, 'Error kinds and places (no person''s data).'),
  ('rate_limits',         'window_start', 8,   'Rate-limit counters (hashed subjects).'),
  ('analytics_events',    'at',           400, 'Product analytics events, about 13 months.'),
  ('security_log',        'at',           370, 'Security request log: CERT-In Directions (180 days, in India) and DPDP Rules 2025 rule 6 (at least one year).'),
  ('retention_runs',      'at',           400, 'This purge''s own record of runs.')
on conflict (table_name) do update set time_column = excluded.time_column, keep_days = excluded.keep_days, basis = excluded.basis;

create table if not exists private.retention_runs (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  trigger  text not null check (trigger in ('schedule', 'admin', 'manual')),
  deleted  jsonb not null default '{}'::jsonb check (jsonb_typeof(deleted) = 'object'),
  ms       int,
  ok       boolean not null default true,
  error    text check (error is null or length(error) <= 200)
);
create index if not exists retention_runs_at on private.retention_runs (at desc);
alter table private.retention_runs enable row level security;
alter table private.retention_runs force row level security;
revoke all on private.retention_runs from public, anon, authenticated;

-- One table at a time; a table this database doesn't have (an older migration level) is skipped, not an error.
create or replace function private.retention_apply(p_trigger text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private as $$
declare r private.retention_rules; v_n bigint; v_out jsonb := '{}'::jsonb; t0 timestamptz := clock_timestamp(); v_g jsonb; v_err text;
begin
  for r in select * from private.retention_rules order by table_name loop
    if to_regclass('private.' || r.table_name) is null then continue; end if;
    begin   -- each table on its own: one failure doesn't stop the others
      if r.table_name = 'security_log' and to_regprocedure('public.security_log_purge()') is not null then
        -- the security log is append-only and deletes only through its own purge (370 days, 20261128000000)
        execute 'select public.security_log_purge()' into v_n;
      else
        execute format('delete from private.%I where %I < now() - make_interval(days => $1)', r.table_name, r.time_column) using r.keep_days;
        get diagnostics v_n = row_count;
      end if;
      v_out := v_out || jsonb_build_object(r.table_name, v_n);
    exception when others then
      v_err := left(concat_ws('; ', v_err, r.table_name || ': ' || sqlerrm), 200);
    end;
  end loop;
  if to_regprocedure('public.guardian_purge()') is not null then
    begin
      execute 'select public.guardian_purge()' into v_g;
      v_out := v_out || jsonb_build_object('guardian', v_g);
    exception when others then v_err := left(concat_ws('; ', v_err, 'guardian: ' || sqlerrm), 200);
    end;
  end if;
  insert into private.retention_runs (trigger, deleted, ms, ok, error) values (p_trigger, v_out, (extract(epoch from clock_timestamp() - t0) * 1000)::int, v_err is null, v_err);
  return v_out || jsonb_build_object('ok', v_err is null);
end $$;

create or replace function public.retention_purge() returns jsonb
language sql security definer set search_path = pg_catalog, private as $$ select private.retention_apply('schedule') $$;

create or replace function public.admin_retention(p_actor uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
declare r private.retention_rules; v_rules jsonb := '[]'::jsonb; v_rows bigint; v_oldest timestamptz;
begin
  perform private.require(p_actor, 'security.view');
  for r in select * from private.retention_rules order by table_name loop
    v_rows := null; v_oldest := null;
    if to_regclass('private.' || r.table_name) is not null then
      execute format('select count(*), min(%I) from private.%I', r.time_column, r.table_name) into v_rows, v_oldest;
    end if;
    v_rules := v_rules || jsonb_build_object('table', r.table_name, 'keep_days', r.keep_days, 'basis', r.basis, 'rows', v_rows, 'oldest', v_oldest,
      'overdue', v_oldest is not null and v_oldest < now() - make_interval(days => r.keep_days));
  end loop;
  return jsonb_build_object('rules', v_rules,
    'scheduled', exists (select 1 from pg_extension where extname = 'pg_cron'),
    'runs', coalesce((select jsonb_agg(x order by x.at desc) from (select at, trigger, deleted, ms, ok, error from private.retention_runs order by at desc limit 10) x), '[]'::jsonb));
end $$;

create or replace function public.admin_retention_run(p_actor uuid, p_request text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare r text; v_out jsonb;
begin
  r := private.require(p_actor, 'maintenance.manage');
  v_out := private.retention_apply('admin');
  perform private.audit(p_actor, r, 'retention.run', 'retention', null, null, null, v_out, 'ok', p_request);
  return v_out;
end $$;

revoke all on function private.retention_apply(text), public.retention_purge(), public.admin_retention(uuid), public.admin_retention_run(uuid, text) from public, anon, authenticated;
grant execute on function public.retention_purge(), public.admin_retention(uuid), public.admin_retention_run(uuid, text) to service_role;

-- The daily job, only where pg_cron is already switched on (switching it on is the owner's choice in Supabase).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'doctine-retention';
    perform cron.schedule('doctine-retention', '17 3 * * *', 'select public.retention_purge()');
  end if;
end $$;
