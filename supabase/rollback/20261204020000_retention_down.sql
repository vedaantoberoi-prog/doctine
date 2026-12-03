-- Rollback for 20261204020000_retention.sql. Removes the central retention rules, the daily job and the record of runs.
-- No data is restored or deleted by this rollback; the older per-table "now and then" deletions keep working.
-- Production needs the owner's approval.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'doctine-retention';
  end if;
end $$;
drop function if exists public.admin_retention_run(uuid, text);
drop function if exists public.admin_retention(uuid);
drop function if exists public.retention_purge();
drop function if exists private.retention_apply(text);
drop table if exists private.retention_runs;
drop table if exists private.retention_rules;
