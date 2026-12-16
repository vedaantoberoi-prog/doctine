-- Queue a single notice at creation. Never copy user-entered text into mail.
-- The existing monitor applies recipient permissions, preferences and retries.
-- The notice closes after email acceptance. Only an admin closes the incident.
begin;
set local lock_timeout = '3s';
create or replace function private.queue_incident_email() returns trigger
language plpgsql security invoker set search_path = pg_catalog, private as $$
begin
  perform private.raise_alert(
    'incident_created:' || new.id::text,
    case when new.severity = 'critical' then 'critical' else 'warning' end,
    format('Manual incident recorded (%s, ref %s). Review in Admin > Incidents.',
           new.severity, left(new.id::text, 8)),
    jsonb_build_object('incident_id', new.id), 'incidents');
  return new;
end;
$$;
revoke all on function private.queue_incident_email() from public, anon, authenticated;
create or replace trigger queue_incident_email after insert on private.incidents
for each row execute function private.queue_incident_email();

create or replace function private.finish_incident_email() returns trigger
language plpgsql security invoker set search_path = pg_catalog, private as $$
begin
  new.status := 'resolved';
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.finish_incident_email() from public, anon, authenticated;
create or replace trigger finish_incident_email before update of notified_at on private.admin_alerts
for each row when (old.notified_at is null and new.notified_at is not null
  and new.notified_via = 'email' and new.status = 'open'
  and new.rule = 'incident_created:' || (new.measured ->> 'incident_id'))
execute function private.finish_incident_email();
commit;
