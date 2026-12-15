-- Doctine · interest list (2026-12-16): the doctor-network and consultation interest forms. Fictional people only.
\set ON_ERROR_STOP on
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAILED: % (got %)', what, ok; end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.fails(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'ok: %', what; return; end;
  raise exception 'FAILED: % (was accepted)', what;
end $$;
create or replace function pg_temp.denied(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when insufficient_privilege then raise notice 'ok: %', what; return; end;
  raise exception 'FAILED: % (was allowed)', what;
end $$;

-- 1 · a doctor's interest is stored with registration details, normalised
select pg_temp.expect(public.submit_interest('{"kind":"doctor","full_name":"Dr Test Example","email":" Doc@Example.TEST ","phone":"+91 98765 43210","speciality":"Cardiology","qualification":"MBBS, MD","council":"National Medical Commission","registration_number":"ab 12345","city":"Pune","consent_version":"2026-12"}'::jsonb), 'doctor interest accepted');
select pg_temp.expect((select email = 'doc@example.test' and registration_number = 'AB12345' and status = 'new' from private.interest_list where kind = 'doctor'), 'email lower-cased, registration number cleaned, status new');

-- 2 · a second submission with the same email updates the entry instead of duplicating it
select public.submit_interest('{"kind":"doctor","full_name":"Dr Test Example","email":"doc@example.test","speciality":"Cardiology","qualification":"MBBS, MD, DM","council":"National Medical Commission","registration_number":"AB12345","city":"Mumbai","consent_version":"2026-12"}'::jsonb);
select pg_temp.expect((select count(*) = 1 and max(city) = 'Mumbai' from private.interest_list where kind = 'doctor'), 'same email updates one entry');

-- 3 · a doctor's entry without registration details is refused
select pg_temp.fails($$select public.submit_interest('{"kind":"doctor","full_name":"No Registration","email":"noreg@example.test","speciality":"Dermatology","city":"Delhi","consent_version":"2026-12"}'::jsonb)$$, 'doctor without registration details refused');

-- 4 · a patient's entry needs only name and email, and never keeps registration fields
select pg_temp.expect(public.submit_interest('{"kind":"patient","full_name":"Asha Test","email":"asha@example.test","speciality":"Endocrinology","registration_number":"SHOULD-NOT-KEEP","consent_version":"2026-12"}'::jsonb), 'patient interest accepted');
select pg_temp.expect((select registration_number is null and council is null and qualification is null from private.interest_list where email = 'asha@example.test'), 'patient entry keeps no registration fields');

-- 5 · bad input is refused
select pg_temp.fails($$select public.submit_interest('{"kind":"admin","full_name":"X Y","email":"x@example.test","consent_version":"1"}'::jsonb)$$, 'unknown kind refused');
select pg_temp.fails($$select public.submit_interest('{"kind":"patient","full_name":"X Y","email":"not-an-email","consent_version":"1"}'::jsonb)$$, 'invalid email refused');
select pg_temp.fails($$select public.submit_interest('{"kind":"patient","full_name":"X Y","email":"p@example.test","phone":"call me maybe","consent_version":"1"}'::jsonb)$$, 'invalid phone refused');

-- 6 · browsers can't touch the table or the functions
set role anon;
select pg_temp.denied('select * from private.interest_list', 'anon cannot read the list');
select pg_temp.denied($$select public.submit_interest('{"kind":"patient","full_name":"X Y","email":"z@example.test","consent_version":"1"}'::jsonb)$$, 'anon cannot call submit_interest directly');
reset role;
set role authenticated;
select pg_temp.denied('select * from private.interest_list', 'a signed-in person cannot read the list');
select pg_temp.denied($$select public.admin_interest_list('e0000000-0000-0000-0000-0000000000b1', 'doctor', 'r1')$$, 'a signed-in person cannot call the admin list');
reset role;

-- 7 · operators: only doctors.view may read, and each read is logged
insert into auth.users (id, email, raw_user_meta_data) values
  ('e0000000-0000-0000-0000-0000000000b1', 'interest-reader@example.test', '{}'),
  ('e0000000-0000-0000-0000-0000000000b2', 'interest-noperm@example.test', '{}') on conflict do nothing;
insert into private.admin_members (user_id, role, status, permissions) values
  ('e0000000-0000-0000-0000-0000000000b1', 'co_founder', 'active', array['doctors.view']),
  ('e0000000-0000-0000-0000-0000000000b2', 'co_founder', 'active', array['health.view'])
  on conflict (user_id) do nothing;
select pg_temp.expect((public.admin_interest_list('e0000000-0000-0000-0000-0000000000b1', 'doctor', 'req-interest-1')->>'count')::int = 1, 'an operator with doctors.view reads the doctor list');
select pg_temp.expect(exists (select 1 from private.admin_audit_log where action = 'interest.view' and request_id = 'req-interest-1'), 'the read is logged');
select pg_temp.denied($$select public.admin_interest_list('e0000000-0000-0000-0000-0000000000b2', 'doctor', 'r2')$$, 'an operator without doctors.view is refused');

-- 8 · undo script runs cleanly once the entries are gone
delete from private.interest_list;
\ir rollback_interest.sql
select pg_temp.expect(to_regclass('private.interest_list') is null, 'rollback removes the table');
\ir 20261216000000_interest_list.sql
select pg_temp.expect(to_regclass('private.interest_list') is not null, 'migration re-applies after rollback');
-- 9 · the nightly retention job removes entries not updated for 12 months, and keeps recent ones
insert into private.interest_list (kind, full_name, email, consent_version, updated_at, created_at) values
  ('patient', 'Old Entry', 'old-entry@example.test', 'v1', now() - interval '400 days', now() - interval '400 days'),
  ('patient', 'Recent Entry', 'recent-entry@example.test', 'v1', now() - interval '30 days', now() - interval '30 days');
select pg_temp.expect(exists (select 1 from private.retention_rules where table_name = 'interest_list' and keep_days = 365), 'the interest list has a 12-month retention rule');
select pg_temp.expect((public.retention_purge()->>'interest_list')::int = 1, 'the nightly job removes one entry older than 12 months');
select pg_temp.expect(not exists (select 1 from private.interest_list where email = 'old-entry@example.test'), 'the old entry is gone');
select pg_temp.expect(exists (select 1 from private.interest_list where email = 'recent-entry@example.test'), 'the recent entry stays');
\echo PASSED interest_list
