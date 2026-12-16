-- Doctine · manual incident email notice (migration 20261218000000). Synthetic incidents only.
\set ON_ERROR_STOP on
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAILED: % (got %)', what, ok; end if; raise notice 'ok: %', what; end $$;

-- 1 · each severity queues exactly one open notice; critical stays critical, major and minor are warnings
insert into private.incidents (id, title, severity, notes, impact) values
  ('11111111-0000-0000-0000-000000000001', 'SECRET-TITLE-TEXT one', 'critical', 'SECRET-NOTES-TEXT', 'SECRET-IMPACT-TEXT'),
  ('11111111-0000-0000-0000-000000000002', 'SECRET-TITLE-TEXT two', 'major', null, null),
  ('11111111-0000-0000-0000-000000000003', 'SECRET-TITLE-TEXT three', 'minor', null, null);
select pg_temp.expect((select count(*) = 3 from private.admin_alerts where rule like 'incident_created:11111111-%' and status = 'open'), 'one open notice per new incident');
select pg_temp.expect((select severity = 'critical' from private.admin_alerts where rule = 'incident_created:11111111-0000-0000-0000-000000000001'), 'critical incident gives a critical notice');
select pg_temp.expect((select bool_and(severity = 'warning') from private.admin_alerts where rule in ('incident_created:11111111-0000-0000-0000-000000000002', 'incident_created:11111111-0000-0000-0000-000000000003')), 'major and minor incidents give warning notices');
select pg_temp.expect((select bool_and(service = 'incidents') from private.admin_alerts where rule like 'incident_created:11111111-%'), 'notices are filed under incidents');

-- 2 · no text an admin typed goes into the notice
select pg_temp.expect((select bool_and(message not like '%SECRET-%' and measured::text not like '%SECRET-%') from private.admin_alerts where rule like 'incident_created:11111111-%'), 'title, notes and impact never copied into the notice');
select pg_temp.expect((select message like 'Manual incident recorded (critical, ref 11111111).%' from private.admin_alerts where rule = 'incident_created:11111111-0000-0000-0000-000000000001'), 'notice holds severity and a short reference only');

-- 3 · editing an incident does not queue another notice
update private.incidents set title = 'SECRET-TITLE-TEXT edited', status = 'degraded' where id = '11111111-0000-0000-0000-000000000002';
select pg_temp.expect((select count(*) = 3 from private.admin_alerts where rule like 'incident_created:11111111-%'), 'editing an incident queues nothing new');

-- 4 · email acceptance closes the notice, never the incident
update private.admin_alerts set notified_at = now(), notified_via = 'email' where rule = 'incident_created:11111111-0000-0000-0000-000000000001';
select pg_temp.expect((select status = 'resolved' from private.admin_alerts where rule = 'incident_created:11111111-0000-0000-0000-000000000001'), 'emailed notice is closed');
select pg_temp.expect((select status = 'investigating' and resolved_at is null from private.incidents where id = '11111111-0000-0000-0000-000000000001'), 'the incident itself stays open');

-- 5 · other ways of marking a notice leave it open
update private.admin_alerts set notified_at = now(), notified_via = 'console' where rule = 'incident_created:11111111-0000-0000-0000-000000000002';
select pg_temp.expect((select status = 'open' from private.admin_alerts where rule = 'incident_created:11111111-0000-0000-0000-000000000002'), 'a notice marked by another route stays open');

-- 6 · unrelated alerts are not touched by the email rule
select private.raise_alert('login_failures', 'warning', 'synthetic test alert', '{"failures_1h":31}'::jsonb, 'auth');
update private.admin_alerts set notified_at = now(), notified_via = 'email' where rule = 'login_failures' and status <> 'resolved';
select pg_temp.expect((select status = 'open' from private.admin_alerts where rule = 'login_failures' and notified_via = 'email'), 'an unrelated emailed alert stays open');

-- 7 · ordinary users cannot call the trigger functions
select pg_temp.expect(not has_function_privilege('authenticated', 'private.queue_incident_email()', 'execute'), 'signed-in users cannot run the queue function');
select pg_temp.expect(not has_function_privilege('anon', 'private.finish_incident_email()', 'execute'), 'visitors cannot run the finish function');

-- 8 · rollback removes the behaviour; the migration re-applies cleanly
\ir rollback_incident_email.sql
insert into private.incidents (id, title, severity) values ('11111111-0000-0000-0000-000000000009', 'after rollback', 'minor');
select pg_temp.expect((select count(*) = 0 from private.admin_alerts where rule = 'incident_created:11111111-0000-0000-0000-000000000009'), 'after rollback a new incident queues no notice');
\ir 20261218000000_manual_incident_email.sql
insert into private.incidents (id, title, severity) values ('11111111-0000-0000-0000-000000000010', 'after re-apply', 'minor');
select pg_temp.expect((select count(*) = 1 from private.admin_alerts where rule = 'incident_created:11111111-0000-0000-0000-000000000010'), 'migration re-applies after rollback');

-- clean up the synthetic rows
delete from private.admin_alerts where rule like 'incident_created:11111111-%' or (rule = 'login_failures' and message = 'synthetic test alert');
delete from private.incidents where id::text like '11111111-%';
do $$ begin raise notice 'PASSED incident_email'; end $$;
