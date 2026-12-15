-- Undo 20261217000000_interest_retention.sql: the interest list goes back to opportunistic clean-up only.
delete from private.retention_rules where table_name = 'interest_list';
