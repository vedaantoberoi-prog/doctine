-- Undo 20261218000000_manual_incident_email.sql: new manual incidents stop queueing an email notice.
-- Existing incidents and alerts are left as they are (an open notice stays open until an admin resolves it).
begin;
set local lock_timeout = '3s';
drop trigger if exists finish_incident_email on private.admin_alerts;
drop trigger if exists queue_incident_email on private.incidents;
drop function if exists private.finish_incident_email();
drop function if exists private.queue_incident_email();
commit;
