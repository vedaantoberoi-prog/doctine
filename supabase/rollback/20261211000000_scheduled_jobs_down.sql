-- Rollback of 20261211000000_scheduled_jobs.sql: stops Doctine's scheduled jobs and removes the scheduling function.
-- pg_cron and pg_net stay switched on (other things may use them); switch them off in Supabase → Database → Extensions
-- if nothing else does. No data is touched.

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.unschedule(jobid) from cron.job where jobname in ('doctine-retention', 'doctine-monitor')$q$;
  end if;
end $$;
drop function if exists private.schedule_jobs(text);
