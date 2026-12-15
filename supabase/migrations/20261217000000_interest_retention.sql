-- Doctine · interest list: guaranteed 12-month retention (2026-12-17).
-- 20261216000000 promised that interest-list entries are kept for 12 months, but enforced it only opportunistically
-- (2% of new submissions). If submissions stop, old entries would never be removed. This adds the table to the
-- nightly retention job (private.retention_apply, 03:17 daily), which removes entries not updated for 365 days.
-- Data change only: one row in private.retention_rules. Undo: supabase/rollback/20261217000000_interest_retention_down.sql.
insert into private.retention_rules (table_name, time_column, keep_days, basis) values
  ('interest_list', 'updated_at', 365, 'Interest-list entries (doctors and people asking about consultations): 12 months after the last update, as stated on the forms.')
on conflict (table_name) do update set time_column = excluded.time_column, keep_days = excluded.keep_days, basis = excluded.basis;
