-- Rollback of 20261206000000_ai_failure_alerts.sql: evaluate_alerts as defined in 20261112030000, with the search path
-- 20261119020000 gave it. Alerts already raised stay.

create or replace function private.evaluate_alerts() returns int language plpgsql set search_path = public, extensions, pg_temp as $$
declare up_ok int; up_bad int; lf int; sf int; store bigint; cap bigint; errs bigint; cnt int := 0; t text; last_round timestamptz;
begin
  -- mutes expire
  update private.admin_alerts set status = 'open', muted_until = null, updated_at = now() where status = 'muted' and muted_until <= now();
  select count(*) filter (where name = 'document_upload_completed'), count(*) filter (where name = 'document_upload_failed'),
         count(*) filter (where name = 'login_failure' and at >= now() - interval '1 hour'), count(*) filter (where name = 'signup_failed')
    into up_ok, up_bad, lf, sf from private.analytics_events where at >= now() - interval '24 hours';
  if up_ok + up_bad >= 5 and up_bad::numeric / (up_ok + up_bad) >= 0.2 then
    cnt := cnt + private.raise_alert('upload_failure_rate', 'warning', format('%s of %s uploads failed in the last 24 hours', up_bad, up_ok + up_bad), jsonb_build_object('failed', up_bad, 'completed', up_ok), 'storage');
  end if;
  if lf >= 30 then cnt := cnt + private.raise_alert('login_failures', 'warning', format('%s failed sign-ins in the last hour', lf), jsonb_build_object('failures_1h', lf), 'auth'); end if;
  if sf >= 10 then cnt := cnt + private.raise_alert('signup_failures', 'warning', format('%s account creations failed in the last 24 hours', sf), jsonb_build_object('failures_24h', sf), 'auth'); end if;
  store := (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects where bucket_id = 'health-documents');
  cap := coalesce(((select value->>'storage_limit_bytes' from private.feature_flags where key = 'document_upload'))::bigint, 1073741824);
  if store >= cap * 0.8 then
    cnt := cnt + private.raise_alert('storage_near_limit', case when store >= cap * 0.95 then 'critical' else 'warning' end,
      format('Document storage is at %s%% of %s MB', round(store * 100.0 / cap), cap / 1048576), jsonb_build_object('bytes', store, 'limit', cap), 'storage');
  end if;
  errs := (select coalesce(sum(h.n), 0) from private.error_hits h where h.hour >= date_trunc('hour', now()) - interval '1 hour');
  if errs >= 25 then cnt := cnt + private.raise_alert('error_spike', 'warning', format('%s errors reported in the last hour or so', errs), jsonb_build_object('errors', errs), 'app'); end if;
  foreach t in array array['app', 'database', 'auth', 'storage', 'ai'] loop
    if (select count(*) = 2 and bool_and(not ok) from (select ok from private.uptime_checks where target = t order by at desc limit 2) z) then
      cnt := cnt + private.raise_alert('down_' || t, case when t = 'ai' then 'warning' else 'critical' end,
        case when t = 'ai' then 'The AI provider failed its last two checks' else format('%s failed its last two checks', initcap(t)) end,
        (select jsonb_build_object('status', status, 'at', at, 'error', error) from private.uptime_checks where target = t order by at desc limit 1), t);
    end if;
  end loop;
  -- the scheduled monitoring itself: rounds stopped (only once monitoring has ever run in the last week)
  last_round := (select max(at) from private.uptime_checks);
  if last_round is not null and last_round > now() - interval '7 days' and last_round < now() - interval '45 minutes' then
    cnt := cnt + private.raise_alert('monitor_stale', 'warning', format('No scheduled health check has run since %s', to_char(last_round at time zone 'Asia/Kolkata', 'DD Mon HH24:MI "IST"')),
      jsonb_build_object('last_round', last_round), 'monitoring');
  end if;
  return cnt;
end $$;
