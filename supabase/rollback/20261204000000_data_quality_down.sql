-- Rollback for 20261204000000_data_quality.sql. Removes the counts-only record of data-quality check runs.
-- The checks themselves (/api/quality) keep working; only the admin console's totals go. Production needs the owner's approval.
drop function if exists public.admin_data_quality(uuid, int);
drop function if exists public.data_quality_event_add(jsonb);
drop table if exists private.data_quality_events;
