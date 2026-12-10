-- Doctine · routine jobs run by the database itself (pg_cron, and pg_net for the health round).
--
-- Why: two jobs never ran on their own schedule.
--   1. The daily retention purge (20261204020000) is scheduled only where pg_cron is switched on, and it was not, so
--      nothing older than its keep period was ever deleted automatically.
--   2. The health round (/api/monitor: checks, alert rules, alert email) is called by .github/workflows/uptime.yml
--      "every 15 minutes", but GitHub runs that schedule only about twice a day, so an alert could wait ~12 hours.
-- This switches on pg_cron and pg_net where the server offers them (Supabase does; a plain PostgreSQL may not, and
-- then nothing here changes), schedules the retention purge daily, and adds private.schedule_jobs(site), which the
-- owner runs once per environment with that environment's own address to schedule the health round every 10 minutes.
-- The round sends no patient information: /api/monitor ignores the request and replies with counts only.
-- Non-destructive. Rollback: supabase/rollback/20261211000000_scheduled_jobs_down.sql.

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') and not exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin create extension pg_cron with schema pg_catalog; exception when others then create extension pg_cron; end;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') and not exists (select 1 from pg_extension where extname = 'pg_net') then
    begin create extension pg_net with schema extensions; exception when others then create extension pg_net; end;
  end if;
end $$;

-- (Re)schedules Doctine's jobs. p_site = this environment's own address (https only), or null to leave the health
-- round unscheduled. Returns what is scheduled. Only the database owner can run it (no API role can).
create or replace function private.schedule_jobs(p_site text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private as $$
declare v_cron boolean := exists (select 1 from pg_extension where extname = 'pg_cron');
        v_net boolean := exists (select 1 from pg_extension where extname = 'pg_net');
        v_jobs jsonb := '[]'::jsonb;
begin
  if p_site is not null and p_site !~ '^https://[a-z0-9.-]+$' then raise exception 'site must be https://host, without a path'; end if;
  if not v_cron then return jsonb_build_object('cron', false, 'net', v_net, 'jobs', v_jobs); end if;
  execute $q$select cron.unschedule(jobid) from cron.job where jobname in ('doctine-retention', 'doctine-monitor')$q$;
  execute $q$select cron.schedule('doctine-retention', '17 3 * * *', 'select public.retention_purge()')$q$;
  if p_site is not null and v_net then
    execute format($q$select cron.schedule('doctine-monitor', '*/10 * * * *', %L)$q$,
      format('select net.http_get(url := %L, timeout_milliseconds := 25000)', p_site || '/api/monitor'));
  end if;
  execute $q$select coalesce(jsonb_agg(jsonb_build_object('job', jobname, 'schedule', schedule, 'active', active) order by jobname), '[]'::jsonb)
             from cron.job where jobname like 'doctine-%'$q$ into v_jobs;
  return jsonb_build_object('cron', true, 'net', v_net, 'jobs', v_jobs);
end $$;
revoke all on function private.schedule_jobs(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function private.schedule_jobs(text) from anon, authenticated, service_role; end if;
end $$;

-- The retention purge needs no address: schedule it now wherever pg_cron is on.
select private.schedule_jobs(null);
