-- Doctine · admin console database tests (run by run-db-tests.sh). Fictional people only.
\set ON_ERROR_STOP on
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: % (result: %)', what, coalesce(ok::text, 'null'); end if; raise notice 'ok: %', what; end $$;
-- Runs sql and passes only if it fails with "forbidden" (42501).
create or replace function pg_temp.denied(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when insufficient_privilege then raise notice 'ok: %', what; return; end;
  raise exception 'FAILED: % (was allowed)', what;
end $$;

-- Start from an empty set of accounts (this throw-away database was used by the earlier test files).
delete from auth.users;

-- Fictional accounts: one per role, two ordinary people and a suspended admin.
insert into auth.users (id, email, created_at, email_confirmed_at, last_sign_in_at) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@example.test', now() - interval '60 days', now() - interval '60 days', now()),
  ('a0000000-0000-0000-0000-000000000002', 'admin@example.test', now() - interval '50 days', now() - interval '50 days', now()),
  ('a0000000-0000-0000-0000-000000000003', 'ops@example.test', now() - interval '40 days', now() - interval '40 days', now()),
  ('a0000000-0000-0000-0000-000000000004', 'analyst@example.test', now() - interval '30 days', now() - interval '30 days', now()),
  ('a0000000-0000-0000-0000-000000000005', 'support@example.test', now() - interval '20 days', now() - interval '20 days', now()),
  ('a0000000-0000-0000-0000-000000000006', 'auditor@example.test', now() - interval '10 days', now() - interval '10 days', now()),
  ('a0000000-0000-0000-0000-000000000007', 'former@example.test', now() - interval '10 days', now() - interval '10 days', now()),
  ('b0000000-0000-0000-0000-000000000001', 'asha.sample@example.test', now() - interval '3 days', now() - interval '3 days', now() - interval '1 day'),
  ('b0000000-0000-0000-0000-000000000002', 'ravi.sample@example.test', now() - interval '2 hours', null, null);
-- One Founder; Co-Founders holding the presets named after the earlier roles (admin, analyst, support, auditor).
insert into private.admin_members (user_id, role, status, permissions) values
  ('a0000000-0000-0000-0000-000000000001', 'founder', 'active', '{}'),
  ('a0000000-0000-0000-0000-000000000002', 'co_founder', 'active', private.perm_preset('admin')),
  ('a0000000-0000-0000-0000-000000000003', 'co_founder', 'active', private.perm_preset('admin')),
  ('a0000000-0000-0000-0000-000000000004', 'co_founder', 'active', private.perm_preset('analyst')),
  ('a0000000-0000-0000-0000-000000000005', 'co_founder', 'active', private.perm_preset('support')),
  ('a0000000-0000-0000-0000-000000000006', 'co_founder', 'active', private.perm_preset('auditor')),
  ('a0000000-0000-0000-0000-000000000007', 'co_founder', 'suspended', private.perm_preset('admin'));
insert into public.documents (user_id, client_id, title, category, provider, source, fields, page_count)
  values ('b0000000-0000-0000-0000-000000000001', 1, 'SECRET-TITLE Sample CBC', 'Lab report', 'SECRET-PROVIDER Sample Lab', 'scan', '{"Haemoglobin":"SECRET-VALUE 13.1"}', 1);
insert into public.document_files (user_id, document_id, kind, page, storage_path, content_type, size_bytes)
  select user_id, id, 'original', 0, user_id || '/x.jpg', 'image/jpeg', 120000 from public.documents;
insert into public.health_profiles (user_id, full_name, allergies) values ('b0000000-0000-0000-0000-000000000001', 'SECRET-NAME', 'SECRET-ALLERGY');
insert into auth.sessions (user_id) values ('b0000000-0000-0000-0000-000000000001'), ('b0000000-0000-0000-0000-000000000001');

\set owner '''a0000000-0000-0000-0000-000000000001'''
\set adm '''a0000000-0000-0000-0000-000000000002'''
\set ops '''a0000000-0000-0000-0000-000000000003'''
\set analyst '''a0000000-0000-0000-0000-000000000004'''
\set support '''a0000000-0000-0000-0000-000000000005'''
\set auditor '''a0000000-0000-0000-0000-000000000006'''
\set former '''a0000000-0000-0000-0000-000000000007'''
\set asha '''b0000000-0000-0000-0000-000000000001'''
\set ravi '''b0000000-0000-0000-0000-000000000002'''

-- ── nobody but the server can reach any of it ──
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select pg_temp.denied($$select public.admin_me('a0000000-0000-0000-0000-000000000001')$$, 'a signed-in browser (even the owner''s) cannot call admin functions');
select pg_temp.denied($$select public.admin_overview('a0000000-0000-0000-0000-000000000001', now() - interval '7 days', now())$$, 'a signed-in browser cannot read the dashboard');
select pg_temp.denied($$select * from private.admin_members$$, 'a signed-in browser cannot read the admin team');
select pg_temp.denied($$select * from private.admin_audit_log$$, 'a signed-in browser cannot read the audit log');
select pg_temp.denied($$select * from private.analytics_events$$, 'a signed-in browser cannot read analytics');
select pg_temp.denied($$insert into private.admin_members values ('b0000000-0000-0000-0000-000000000001', 'founder')$$, 'a signed-in browser cannot make itself an admin');
select pg_temp.denied($$update private.admin_members set permissions = '{team.manage}'$$, 'a signed-in browser cannot edit permission records');
select pg_temp.denied($$select public.admin_member_set('a0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002', 'active', '{team.manage}', 'x', null)$$, 'a signed-in browser cannot call the permission function');
select pg_temp.denied($$select public.record_event('b0000000-0000-0000-0000-000000000001', 'login_success', '{}', 'k1')$$, 'a signed-in browser cannot write analytics directly');
select pg_temp.denied($$select public.public_settings()$$, 'a signed-in browser cannot call the settings function directly');
reset role;
set role anon;
select pg_temp.denied($$select public.admin_me('a0000000-0000-0000-0000-000000000001')$$, 'signed-out visitors cannot call admin functions');
select pg_temp.denied($$select public.admin_invite_create('a0000000-0000-0000-0000-000000000001', 'x@example.test', '{}', 'x', null)$$, 'signed-out visitors cannot invite admins');
select pg_temp.denied($$select public.support_submit('account', 'Help please', 'I cannot sign in at all')$$, 'signed-out visitors cannot open support requests');
reset role;

-- ── the server, acting for each role ──
set role service_role;
select pg_temp.expect((public.admin_me(:asha)->>'role') is null, 'an ordinary account has no admin role');
select pg_temp.expect((public.admin_me(:former)->>'role') is null, 'a suspended admin has no admin role');
select pg_temp.denied(format('select public.admin_overview(%L, now() - interval ''7 days'', now())', :asha), 'an ordinary account is refused the dashboard');
select pg_temp.denied(format('select public.admin_users(%L, null, null, null, 1, 25, null, null)', :former), 'a suspended admin is refused the user list');
select pg_temp.expect((public.admin_me(:owner)->>'role') = 'founder' and public.admin_me(:owner)->>'title' = 'Founder', 'the Founder is recognised, titled Founder');
select pg_temp.expect(public.admin_me(:analyst)->>'title' = 'Co-Founder' and (public.admin_me(:analyst)->'perms') ? 'analytics.view', 'a Co-Founder is titled Co-Founder and holds their own permissions');
select pg_temp.expect((public.admin_overview(:analyst, now() - interval '7 days', now())->>'users_total')::int = 9, 'analysts see the dashboard (9 accounts)');
select pg_temp.expect((public.admin_overview(:owner, now() - interval '7 days', now())->>'users_new')::int = 2, 'new accounts in the period are counted (2)');
select pg_temp.expect((public.admin_overview(:owner, now() - interval '7 days', now())->>'active')::int = 1, 'one person had qualifying activity this week');
-- Nine fictional accounts are 60, 50, 40, 30, 20, 10, 10, 3 days and 2 hours old.
-- Seven, five and three respectively have completed the eight, fourteen and thirty-seven day windows.
select pg_temp.expect((
  select sum((c->>'size')::int) = 9
     and sum((c->>'d1_eligible')::int) = 7
     and sum((c->>'d7_eligible')::int) = 5
     and sum((c->>'d30_eligible')::int) = 3
     and bool_and((c->>'d30_eligible')::int > 0 or c->'d30' = 'null'::jsonb)
  from jsonb_array_elements(public.admin_retention(:analyst, 26)) c
), 'cohort totals reconcile to all nine signups and eligible accounts only');
select pg_temp.denied(format('select public.admin_retention(%L,26)', :auditor), 'security audit access does not grant cohort analytics');
select pg_temp.expect(jsonb_array_length(public.admin_series(:analyst, now() - interval '7 days', now())) between 7 and 8, 'daily series covers the period');
select pg_temp.denied(format('select public.admin_series(%L, now() - interval ''7 days'', now())', :support), 'support cannot see analytics charts');
select pg_temp.denied(format('select public.admin_users(%L, null, null, null, 1, 25, null, null)', :analyst), 'analysts cannot see the user list');
select pg_temp.expect((public.admin_users(:support, 'sample', null, null, 1, 25, null, null)->>'total')::int = 2, 'support can search people by email');
-- names come from sign-up details only (never the health profile, whose full_name holds SECRET-NAME here)
reset role;
update auth.users set raw_user_meta_data = '{"full_name":"Asha Sample"}' where id = 'b0000000-0000-0000-0000-000000000001';
set role service_role;
select pg_temp.expect((select r->>'name' from jsonb_array_elements(public.admin_users(:support, null, null, null, 1, 25, null, null)->'rows') r where r->>'email' = 'asha.sample@example.test') = 'Asha Sample', 'the account list shows the name given at sign-up');
select pg_temp.expect((public.admin_users(:support, 'asha samp', null, null, 1, 25, null, null)->>'total')::int = 1 and public.admin_user(:support, :asha)->>'name' = 'Asha Sample', 'people can be found by name, and the account panel shows it');
select pg_temp.expect(public.admin_search(:support, 'Asha S')->'users'->0->>'name' = 'Asha Sample', 'global search finds people by name');
select pg_temp.expect((public.admin_users(:support, $$'; drop table private.admin_members; --$$, null, null, 1, 25, null, null)->>'total')::int = 0 and exists (select 1 from pg_tables where schemaname = 'private' and tablename = 'admin_members'), 'search text is data, never SQL');
select pg_temp.expect((public.admin_users(:support, '%', null, null, 1, 25, null, null)->>'total')::int = 0 and (public.admin_users(:support, '_', null, null, 1, 25, null, null)->>'total')::int = 0
  and (public.admin_users(:support, '\', null, null, 1, 25, null, null)->>'total')::int = 0 and jsonb_array_length(public.admin_search(:support, '%%')->'users') = 0, 'wildcards in search text match literally, not as patterns');
select pg_temp.expect((public.admin_audit(:owner, '%', null, null, null, null, 1, 50)->>'total')::int = 0, 'audit filters match literally too');
reset role;
update auth.users set raw_user_meta_data = jsonb_build_object('full_name', repeat('A very long name ', 40)) where id = 'b0000000-0000-0000-0000-000000000002';
set role service_role;
select pg_temp.expect(char_length(public.admin_user(:support, :ravi)->>'name') <= 120, 'names are cut to 120 characters');
select pg_temp.denied(format('select public.admin_data_overview(%L, now() - interval ''1 day'', now())', :adm), 'the database overview needs its own permission');
select pg_temp.expect((select (t->>'rows')::int = 1 and t->>'area' = 'Health data' and not (t ? 'sample') from jsonb_array_elements(public.admin_data_overview(:owner, now() - interval '30 days', now() + interval '1 hour')->'tables') t where t->>'table' = 'health_profiles'), 'the Founder sees each table''s purpose and row count, not its rows');
select pg_temp.expect((select bool_and((t->>'rls')::boolean) from jsonb_array_elements(public.admin_data_overview(:owner, now() - interval '30 days', now() + interval '1 hour')->'tables') t), 'the overview reports row-level security for every table');

-- profile completion (20261122020000): seven sections, field states only, never values
select pg_temp.expect((public.admin_user(:support, :asha)->'profile_sections'->>'sections_total')::int = 7, 'the account panel has the seven health profile sections');
select pg_temp.expect(not exists (select 1 from jsonb_array_elements(public.admin_user(:support, :asha)->'profile_sections'->'sections') s, jsonb_array_elements(s->'fields') f
  where f->>'state' not in ('completed', 'not_answered', 'pending', 'not_applicable')), 'each field reaches the console only as a state (completed, not answered, pending, not applicable)');
select pg_temp.expect((select s->'fields'->0->>'state' = 'completed' and s->>'answer' = 'declared_older_note' from jsonb_array_elements(public.admin_user(:support, :asha)->'profile_sections'->'sections') s where s->>'key' = 'allergies'),
  'an older free-text allergy note counts as answered');
select pg_temp.expect((public.admin_users(:support, null, null, 'profile_desc', 1, 1, null, null)->'rows'->0->>'id') = 'b0000000-0000-0000-0000-000000000001', 'accounts can be sorted by profile completion');
select pg_temp.expect((public.admin_users(:support, null, 'profile_complete', null, 1, 100, null, null)->>'total')::int = 0
  and (public.admin_users(:support, null, 'profile_incomplete', null, 1, 100, null, null)->>'total')::int = (public.admin_users(:support, null, null, null, 1, 100, null, null)->>'total')::int, 'accounts can be filtered by complete or incomplete profile');
select pg_temp.denied('select private.profile_sections(null)', 'the completion calculation is not callable from outside');
select pg_temp.expect((select t->>'purpose' like 'Medical history:%' and t->>'area' = 'Health data' from jsonb_array_elements(public.admin_data_overview(:owner, now() - interval '30 days', now() + interval '1 hour')->'tables') t where t->>'table' = 'health_records'),
  'the database overview describes the medical-history table');
select pg_temp.expect(not exists (select 1 from jsonb_array_elements(public.admin_data_overview(:owner, now() - interval '30 days', now() + interval '1 hour')->'tables') t where t->>'table' in ('health_records', 'health_record_changes', 'vital_readings') and t->>'purpose' = 'Not described yet'),
  'every health table in the overview has a description');
-- no health information leaves the database through any admin function
do $$ declare blob text; begin
  blob := concat_ws(' ', public.admin_users('a0000000-0000-0000-0000-000000000001', null, null, null, 1, 100, null, null),
    public.admin_user('a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001'),
    public.admin_documents('a0000000-0000-0000-0000-000000000001', now() - interval '30 days', now() + interval '1 hour', 1, 100),
    public.admin_overview('a0000000-0000-0000-0000-000000000001', now() - interval '30 days', now()),
    public.admin_adoption('a0000000-0000-0000-0000-000000000001', now() - interval '30 days', now()),
    public.admin_search('a0000000-0000-0000-0000-000000000001', 'sample'),
    public.admin_data_overview('a0000000-0000-0000-0000-000000000001', now() - interval '30 days', now() + interval '1 hour'));
  if blob like '%SECRET-%' then raise exception 'FAILED: an admin function returned health information'; end if;
  raise notice 'ok: no titles, providers, values, names or allergies appear in any admin response';
end $$;
select pg_temp.expect(public.admin_documents(:analyst, now() - interval '1 day', now() + interval '1 hour', 1, 10)->'rows'->0->>'account' !~ '-', 'analysts see a short code, not the account id, on documents');

-- user actions
select pg_temp.denied(format('select public.admin_user_action(%L, %L, ''suspend'', ''test'', null, null)', :analyst, :asha), 'analysts cannot suspend accounts');
select pg_temp.denied(format('select public.admin_user_action(%L, %L, ''suspend'', ''test'', null, null)', :support, :asha), 'support cannot suspend accounts');
do $$ begin
  begin perform public.admin_user_action('a0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000001', 'suspend', '', null, null);
    raise exception 'FAILED: suspended without a reason';
  exception when invalid_parameter_value then raise notice 'ok: a reason is required to suspend'; end;
end $$;
select pg_temp.expect((public.admin_user_action(:ops, :asha, 'suspend', 'fictional abuse report', null, 'req-1')->>'apply_ban') = 'on', 'an admin can suspend an ordinary account');
reset role;
select pg_temp.expect(not exists (select 1 from auth.sessions where user_id = :asha), 'suspending ends the person''s sessions');
set role service_role;
select pg_temp.expect((public.admin_user_action(:ops, :adm, 'suspend', 'x', null, null)->>'error') = 'admin_target_needs_founder', 'a Co-Founder cannot suspend another Co-Founder (only the Founder can)');
select pg_temp.expect((public.admin_user_action(:owner, :owner, 'suspend', 'x', null, null)->>'error') = 'not_on_yourself', 'nobody can suspend themselves');
select pg_temp.expect((public.admin_user_action(:support, :asha, 'note', null, 'Asked about export (fictional)', null)->>'ok')::boolean, 'support can add a note');
select pg_temp.expect(jsonb_array_length(public.admin_user(:support, :asha)->'notes') = 1, 'support sees notes');
select pg_temp.denied(format('select public.admin_user(%L, %L)', :auditor, :asha), 'auditors cannot open a person''s account');
select pg_temp.denied(format('select public.admin_user(%L, %L)', :analyst, :asha), 'analysts cannot open a person''s account');
select pg_temp.denied(format('select public.admin_log_action(%L, ''users.reset_password'', ''user.reset_password'', ''user'', %L, null, null, ''requested'', null)', :analyst, :asha), 'analysts cannot send password resets');
select pg_temp.expect((public.admin_log_action(:support, 'users.reset_password', 'user.reset_password', 'user', :asha, null, null, 'requested', null)->>'email') = 'asha.sample@example.test', 'support can request a password reset');

-- switches and maintenance
select pg_temp.denied(format('select public.admin_set_flag(%L, ''document_upload'', false, null, ''x'', null)', :auditor), 'auditors cannot change switches');
select pg_temp.denied(format('select public.admin_set_flag(%L, ''document_upload'', false, null, ''x'', null)', :support), 'support cannot change switches');
select pg_temp.denied(format('select public.admin_set_flag(%L, ''maintenance'', true, ''x'', ''x'', null)', :analyst), 'analysts cannot turn on maintenance');
select pg_temp.expect((public.admin_set_flag(:adm, 'document_upload', false, null, 'fictional storage incident', null)->>'ok')::boolean, 'an admin can switch uploads off');
select pg_temp.expect(not public.uploads_allowed(), 'the upload switch is enforced by the storage policy check');
select pg_temp.expect((public.public_settings()->'flags'->>'document_upload')::boolean = false, 'the app is told uploads are off');
select public.admin_set_flag(:adm, 'document_upload', true, null, 'resolved', null);
select public.admin_set_flag(:owner, 'maintenance', true, 'Back at 10:00 IST', 'fictional upgrade', null);
select pg_temp.expect(not public.uploads_allowed() and (public.public_settings()->'maintenance'->>'on')::boolean, 'maintenance blocks uploads and is announced to the app');
select public.admin_set_flag(:owner, 'maintenance', false, null, 'done', null);
select pg_temp.expect((public.public_settings()->'flags'->>'ai_assistant')::boolean = false, 'the assistant switch starts off');

-- announcements: drafts and expired ones are never shown to people
select public.admin_announcement_save(:ops, '{"kind":"product","title":"Draft only"}', null);
select public.admin_announcement_save(:ops, jsonb_build_object('kind','service','title','Expired','status','published','starts_at', now() - interval '2 days','ends_at', now() - interval '1 day'), null);
select public.admin_announcement_save(:ops, '{"kind":"service","title":"Live notice","status":"published"}', null);
select pg_temp.expect(jsonb_array_length(public.public_settings()->'announcements') = 1 and public.public_settings()->'announcements'->0->>'title' = 'Live notice', 'only live published announcements reach the app');
select pg_temp.denied(format('select public.admin_announcement_save(%L, ''{"kind":"product","title":"x"}'', null)', :analyst), 'analysts cannot publish announcements');

-- leadership: only the Founder manages Co-Founders (full tests in the leadership section below)
select pg_temp.denied(format('select public.admin_invite_create(%L, ''ravi.sample@example.test'', ''{}'', ''x'', null)', :adm), 'a Co-Founder cannot invite');
select pg_temp.denied(format('select public.admin_member_set(%L, %L, ''active'', ''{analytics.view}'', ''x'', null)', :adm, :analyst), 'a Co-Founder cannot change another Co-Founder''s permissions');
select pg_temp.expect((public.admin_member_set(:owner, :owner, 'active', '{}', 'x', null)->>'error') = 'not_on_yourself', 'the Founder cannot change their own membership (refusal recorded)');
select pg_temp.expect((public.admin_user_action(:adm, :owner, 'revoke_sessions', 'x', null, null)->>'error') = 'admin_target_needs_founder', 'a Co-Founder cannot end the Founder''s sessions (refusal recorded)');

-- audit log: everything is recorded and nothing can be altered, even by the server
select pg_temp.denied($$update private.admin_audit_log set reason = 'edited'$$, 'the audit log cannot be edited');
select pg_temp.denied($$delete from private.admin_audit_log$$, 'the audit log cannot be deleted');
select pg_temp.denied($$truncate private.admin_audit_log$$, 'the audit log cannot be emptied');
select pg_temp.denied(format('select public.admin_audit(%L, null, null, null, null, null, 1, 10)', :analyst), 'analysts cannot read the audit log');
select pg_temp.denied(format('select public.admin_audit(%L, null, null, null, null, null, 1, 10)', :support), 'support cannot read the audit log');
select pg_temp.expect((public.admin_audit(:auditor, null, null, null, null, null, 1, 10)->>'total')::int > 5, 'auditors can read the audit log');
select pg_temp.denied(format('select public.admin_user_action(%L, %L, ''suspend'', ''x'', null, null)', :auditor, :ravi), 'auditors cannot act on accounts');
select pg_temp.expect((public.admin_audit(:owner, null, null, null, null, null, 1, 10)->>'total')::int > 5, 'the owner can read the audit log');
reset role;
-- even the database owner cannot quietly edit history
select pg_temp.expect((select count(*) from private.admin_audit_log where action = 'user.suspend' and outcome = 'requested' and request_id = 'req-1') = 1, 'the suspension is in the audit log');
select pg_temp.expect((select count(*) from private.admin_audit_log where outcome = 'denied') >= 3, 'refusals by rule are in the audit log');
select pg_temp.expect((select count(*) from private.admin_audit_log where action like 'flag.%' or action like 'maintenance.%') >= 4, 'switch changes are in the audit log');
do $$ begin
  begin update private.admin_audit_log set reason = 'x'; raise exception 'FAILED: the database owner edited the audit log';
  exception when insufficient_privilege then raise notice 'ok: the audit log refuses edits from the database owner too'; end;
end $$;

-- analytics events: fixed names, short codes only, retries counted once
set role service_role;
select pg_temp.expect(public.record_event(:asha, 'record_exported', '{"format":"pdf"}', 'exp-1'), 'a valid event is recorded');
select pg_temp.expect(not public.record_event(:asha, 'record_exported', '{"format":"pdf"}', 'exp-1'), 'a retried event is counted once');
do $$ begin
  begin perform public.record_event('b0000000-0000-0000-0000-000000000001', 'document_upload_failed', '{"reason":"Haemoglobin 13.1 g/dL"}', 'k2');
    raise exception 'FAILED: free text was accepted in an event';
  exception when invalid_parameter_value then raise notice 'ok: free text is refused in event properties'; end;
  begin perform public.record_event('b0000000-0000-0000-0000-000000000001', 'search_performed', '{"query":"diabetes"}', 'k3');
    raise exception 'FAILED: an unlisted property was accepted';
  exception when invalid_parameter_value then raise notice 'ok: properties outside the allow-list are refused'; end;
  begin perform public.record_event(null, 'chat_message', '{}', 'k4');
    raise exception 'FAILED: an unknown event was accepted';
  exception when invalid_parameter_value then raise notice 'ok: unknown event names are refused'; end;
end $$;
select pg_temp.expect((public.admin_overview(:owner, now() - interval '7 days', now() + interval '1 minute')->>'active')::int = 1, 'an export counts as activity');

-- alerts only from measurements
select public.record_event(null, 'document_upload_failed', '{"reason":"network"}', 'f' || g) from generate_series(1, 4) g;
select public.record_event(null, 'document_upload_completed', '{"kind":"image"}', 'c' || g) from generate_series(1, 6) g;
select pg_temp.expect(exists (select 1 from jsonb_array_elements(public.admin_alerts(:analyst, true)) a where a->>'rule' = 'upload_failure_rate'), 'a 40% upload failure rate opens an alert');
select pg_temp.expect((select count(*) from jsonb_array_elements(public.admin_alerts(:analyst, true)) a where a->>'rule' = 'upload_failure_rate') = 1, 're-checking does not duplicate an open alert');
select pg_temp.expect(not exists (select 1 from jsonb_array_elements(public.admin_alerts(:analyst, true)) a where a->>'rule' = 'login_failures'), 'no alert without measurements behind it');
select pg_temp.denied(format('select public.admin_alert_update(%L, gen_random_uuid(), ''resolved'', null)', :support), 'support cannot resolve alerts');
reset role;

-- error tracking: cleaned, grouped, reopened when they come back
set role service_role;
select public.report_error('client', 'TypeError', 'Cannot read "Haemoglobin 13.1" for asha.sample@example.test at 42', '/index.html:120:7?x=SECRET', 'abc123');
select public.report_error('client', 'TypeError', 'Cannot read "something else 9.9" for ravi@example.test at 7', '/index.html:120:9', 'abc123');
reset role;
select pg_temp.expect((select count(*) from private.error_groups) = 1 and (select count from private.error_groups) = 2, 'the same error is grouped, whatever values were in it');
select pg_temp.expect((select message from private.error_groups) !~ '(13|Haemoglobin|example|42)' and (select location from private.error_groups) !~ 'SECRET', 'values, quoted text, emails and query strings are removed before storage');
set role service_role;
select pg_temp.expect((public.admin_errors(:analyst, null)->>'last_24h')::int = 2, 'analysts see error counts');
select pg_temp.denied(format('select public.admin_errors(%L, null)', :asha), 'ordinary accounts cannot see errors');
select public.admin_error_update(:ops, (select fingerprint from jsonb_to_recordset(public.admin_errors(:ops, null)->'groups') x(fingerprint text)), 'resolved', null);
select public.report_error('server', 'x', 'y', null, null);
select public.report_error('client', 'TypeError', 'Cannot read "z" for a@b.c at 1', '/index.html:120:1', null);
select pg_temp.expect((select count(*) from jsonb_to_recordset(public.admin_errors(:ops, 'open')->'groups') x(fingerprint text)) = 2, 'a resolved error that happens again is reopened');
do $$ begin
  begin perform public.report_error('browser', 'x', 'y', null, null); raise exception 'FAILED: unknown source accepted';
  exception when invalid_parameter_value then raise notice 'ok: only client or server errors are accepted'; end;
end $$;
reset role;
set role authenticated;
select pg_temp.denied($$select public.report_error('client', 'x', 'y', null, null)$$, 'browsers cannot write errors directly (only through the rate-limited server)');
reset role;

-- uptime history and scheduled alerts
set role service_role;
select pg_temp.expect(public.record_uptime('[{"target":"app","ok":true,"status":200,"ms":120},{"target":"database","ok":false,"status":503,"ms":900},{"target":"nonsense","ok":true}]'), 'a round of checks is recorded');
select pg_temp.expect(not public.record_uptime('[{"target":"app","ok":true,"status":200,"ms":1}]'), 'a second round within 4 minutes is ignored');
reset role;
select pg_temp.expect((select count(*) from private.uptime_checks) = 2, 'unknown targets are dropped');
update private.uptime_checks set at = at - interval '10 minutes';
set role service_role;
select public.record_uptime('[{"target":"app","ok":true,"status":200,"ms":110},{"target":"database","ok":false,"status":503,"ms":900}]');
select pg_temp.expect((select (t->>'checks')::int = 2 and (t->>'ok')::int = 0 from jsonb_array_elements(public.admin_uptime(:analyst, 7)->'targets') t where t->>'target' = 'database'), 'uptime history per service');
select pg_temp.denied(format('select public.admin_uptime(%L, 7)', :asha), 'ordinary accounts cannot see uptime history');
select pg_temp.expect((public.monitor_run()->>'opened')::int >= 1, 'two failed database checks in a row open an alert on the scheduled run');
select pg_temp.expect(exists (select 1 from jsonb_array_elements(public.monitor_run()->'to_notify') a where a->>'message' like 'Database failed%'), '…which is waiting to be emailed');
select public.monitor_mark_notified(array(select (a->>'id')::uuid from jsonb_array_elements(public.monitor_run()->'to_notify') a), 'github');
select pg_temp.expect(jsonb_array_length(public.monitor_run()->'to_notify') = 0, 'nobody is emailed twice about the same alert');
reset role;
-- ── v2: roles, measures, activity, search, preferences, incidents, alerts, maintenance window, errors ──
set role service_role;
select pg_temp.expect((public.admin_me(:auditor)->'perms') ? 'audit.view' and not ((public.admin_me(:auditor)->'perms') ? 'users.view'), 'auditors read audit and security history only');
do $$ begin
  begin perform public.admin_invite_create('a0000000-0000-0000-0000-000000000001', 'ravi.sample@example.test', '{team.manage}', 'x', null);
    raise exception 'FAILED: a Founder-only permission was granted';
  exception when invalid_parameter_value then raise notice 'ok: Founder-only permissions cannot be granted to a Co-Founder'; end;
end $$;
select pg_temp.expect((public.admin_overview(:owner, now() - interval '7 days', now() + interval '1 minute') ?& array['users_total_prev','returning_prev','files_new','app_errors','availability','checks_since']), 'the overview carries previous-period and reliability figures');
select pg_temp.expect((select bool_and(d ?& array['documents_total','storage_total','returning','checks','app_errors']) from jsonb_array_elements(public.admin_series(:analyst, now() - interval '7 days', now())) d), 'the daily series carries records, storage, returning people, checks and errors');
select pg_temp.expect((public.admin_funnel(:owner, now() - interval '30 days', now() + interval '1 minute') ?& array['profile_completed','first_record','first_file']), 'the activation funnel has all six steps');
select pg_temp.expect((public.admin_funnel(:owner, now() - interval '30 days', now() + interval '1 minute')->>'first_record')::int = 1, '…counting the person who added a record');
select pg_temp.expect((select (f->>'measured')::boolean from jsonb_array_elements(public.admin_adoption(:analyst, now() - interval '30 days', now())->'features') f where f->>'key' = 'record'), 'table-backed features are always measured');
select pg_temp.expect(jsonb_array_length(public.admin_adoption_trend(:analyst, 8)) = 8, 'adoption trend: one point per week');
select pg_temp.expect((public.admin_engagement(:analyst, now() - interval '30 days', now() + interval '1 minute')->>'actions')::int >= 2, 'engagement counts meaningful actions');
select pg_temp.denied(format('select public.admin_engagement(%L, now() - interval ''7 days'', now())', :support), 'support cannot see engagement analytics');
select pg_temp.expect((public.admin_users(:owner, null, null, null, 1, 25, now() - interval '4 days', now())->>'total')::int = 2, 'users can be filtered by registration date');
select pg_temp.expect((public.admin_activity(:analyst)->'registrations') = 'null'::jsonb and jsonb_typeof(public.admin_activity(:owner)->'registrations') = 'array', 'recent registrations (with emails) only for roles that may see accounts');
select pg_temp.expect((public.admin_activity(:support)->'admin_actions') = 'null'::jsonb, 'recent admin actions only for roles that may read the audit log');
select pg_temp.expect(jsonb_array_length(public.admin_search(:owner, 'asha')->'users') = 1 and jsonb_array_length(public.admin_search(:analyst, 'asha')->'users') = 0, 'search returns only what the role may see');
select pg_temp.expect((public.admin_user(:owner, :asha)->'adoption'->>'record')::boolean, 'account detail shows feature adoption (yes or no only)');
select pg_temp.denied(format('select public.admin_documents(%L, now() - interval ''1 day'', now(), 1, 10)', :support), 'support no longer sees document operations');
select pg_temp.expect((select bool_and(r->>'account' ~ '^[0-9a-f]{10}$') from jsonb_array_elements(public.admin_documents(:owner, now() - interval '1 day', now() + interval '1 hour', 1, 10)->'rows') r), 'document operations use a pseudonymous account code for every role');

-- notification preferences and who is emailed
select public.admin_set_prefs(:owner, true, 'warning', null);
select pg_temp.expect(exists (select 1 from jsonb_array_elements(public.monitor_run()->'recipients') r where r->>'email' = 'owner@example.test'), 'an admin who opts in is emailed new alerts');
do $$ begin
  begin perform public.admin_set_prefs('a0000000-0000-0000-0000-000000000006', true, 'warning', null); raise exception 'FAILED: an auditor subscribed to operational alerts';
  exception when insufficient_privilege then raise notice 'ok: only roles that see platform health can subscribe to alerts'; end;
end $$;

-- alerts: mute for 24 hours, then back
select public.admin_alert_update(:ops, (select (a->>'id')::uuid from jsonb_array_elements(public.admin_alerts(:ops, false)) a where a->>'status' = 'open' limit 1), 'muted', null);
reset role;
select pg_temp.expect(exists (select 1 from private.admin_alerts where status = 'muted' and muted_until > now() + interval '23 hours'), 'an alert can be muted for 24 hours');
update private.admin_alerts set muted_until = now() - interval '1 minute' where status = 'muted';
set role service_role;
select public.monitor_run();
reset role;
select pg_temp.expect(not exists (select 1 from private.admin_alerts where status = 'muted'), 'an expired mute reopens the alert');
-- monitoring stopped
update private.uptime_checks set at = at - interval '2 hours';
set role service_role;
select public.monitor_run();
reset role;
select pg_temp.expect(exists (select 1 from private.admin_alerts where rule = 'monitor_stale' and service = 'monitoring'), 'no health round for 45 minutes opens a "monitoring stopped" alert');
set role service_role;
select pg_temp.expect(public.record_uptime('[{"target":"ai","ok":false,"status":401,"ms":300,"error":"auth_failed"}]'), 'the AI provider can be part of the uptime history');

-- incidents: severity, assignee, timeline
select pg_temp.expect((public.admin_incident_save(:ops, '{"title":"Uploads slow (fictional)","severity":"major","assigned_email":"admin@example.test","update_note":"Looking into it"}', null)->>'ok')::boolean, 'an incident opens with severity and an assignee');
do $$ begin
  begin perform public.admin_incident_save('a0000000-0000-0000-0000-000000000003', '{"title":"x","assigned_email":"asha.sample@example.test"}', null);
    raise exception 'FAILED: an ordinary account was assigned an incident';
  exception when invalid_parameter_value then raise notice 'ok: incidents can only be assigned to active admins'; end;
end $$;
select public.admin_incident_save(:ops, jsonb_build_object('id', (select i->>'id' from jsonb_array_elements(public.admin_incidents(:ops)) i limit 1), 'status', 'resolved', 'severity', 'major', 'update_note', 'Fixed'), null);
select pg_temp.expect((select jsonb_array_length(i->'timeline') = 2 and i->>'assigned_email' = 'admin@example.test' and i->>'status' = 'resolved' from jsonb_array_elements(public.admin_incidents(:analyst)) i limit 1), 'the incident keeps a timeline of every change');

-- maintenance window and announcement audience
select pg_temp.expect((public.admin_set_maintenance(:owner, false, 'Planned upgrade', now() - interval '1 minute', now() + interval '1 hour', 'fictional window', null)->>'on_now')::boolean, 'a scheduled maintenance window is on during the window');
select pg_temp.expect(not public.uploads_allowed() and (public.public_settings()->'maintenance'->>'on')::boolean, '…and enforced like manual maintenance');
select public.admin_set_maintenance(:owner, false, null, null, null, 'end window', null);
select pg_temp.expect(public.uploads_allowed(), 'clearing the window ends it');
select pg_temp.denied(format('select public.admin_set_maintenance(%L, true, null, null, null, ''x'', null)', :analyst), 'analysts cannot schedule maintenance');
select public.admin_announcement_save(:ops, '{"kind":"service","title":"Everyone notice","status":"published","audience":"all"}', null);
select pg_temp.expect(exists (select 1 from jsonb_array_elements(public.public_settings()->'announcements') a where a->>'audience' = 'all'), 'announcements carry their audience to the app');

-- errors: detail with a cleaned stack sample
select public.report_error('client', 'TypeError', 'x is undefined', '/index.html:9:1', 'abc', 'TypeError: x\n at render (https://app.doctine.com/index.html?token=SECRET:9:1) "Haemoglobin 13.1"', '#reports', 'production', 'req-123');
reset role;
select pg_temp.expect((select (public.admin_error(:analyst, fingerprint)->>'sample_stack') !~ '(SECRET|13|Haemoglobin|https)' from private.error_groups where kind = 'TypeError' and message like 'x is%'), 'stack samples keep no query strings, hosts, numbers or quoted text');
select pg_temp.expect((select public.admin_error(:analyst, fingerprint)->>'route' = '#reports' and public.admin_error(:analyst, fingerprint)->>'category' = 'code' from private.error_groups where message like 'x is%'), 'errors keep route and a category');

set role service_role;
-- report history
select public.admin_log_action(:analyst, 'reports.export', 'report.export', 'report', 'daily', null, '{"report":"daily","format":"csv"}', 'ok', null);
select pg_temp.expect(jsonb_array_length(public.admin_exports(:analyst)) >= 1, 'exports are listed in the report history');
select pg_temp.denied(format('select public.admin_exports(%L)', :support), 'support has no report history');
reset role;

-- ── leadership: Founder and Co-Founders, invitations, per-person permissions ──
-- Fictional: ravi.sample is invited as a Co-Founder; new.person has no account yet.
select set_config('t.std', private.perm_preset('standard')::text, false);
set role service_role;
select pg_temp.expect((public.admin_invite_create(:owner, 'ravi.sample@example.test', current_setting('t.std')::text[], 'fictional invite', 'req-inv')->>'existing_account')::boolean, 'the Founder can invite an existing account');
select pg_temp.expect((public.admin_invite_create(:owner, 'new.person@example.test', '{analytics.view}', 'fictional invite', null)->>'existing_account')::boolean = false, '…or an email with no account yet (the database creates no account)');
select pg_temp.expect((public.admin_invite_create(:owner, 'admin@example.test', '{}', 'x', null)->>'error') = 'already_member', 'an existing member cannot be invited again');
select pg_temp.expect(public.admin_me(:ravi)->>'invite' is null, 'an invitation is not offered until the email is verified');
reset role;
update auth.users set email_confirmed_at = now() where id = 'b0000000-0000-0000-0000-000000000002';
set role service_role;
select pg_temp.expect(public.admin_me(:ravi)->'invite'->>'title' = 'Co-Founder', 'once verified, the invited person sees a Co-Founder invitation');
select pg_temp.expect((public.admin_me(:ravi)->>'role') is null, '…and holds no access until they accept');
select pg_temp.expect(public.admin_invite_accept(:asha, (public.admin_me(:ravi)->'invite'->>'id')::uuid, null)->>'error' = 'not_invited', 'nobody else can accept someone''s invitation');
select pg_temp.expect((public.admin_invite_accept(:ravi, (public.admin_me(:ravi)->'invite'->>'id')::uuid, 'req-acc')->>'ok')::boolean, 'the invited person accepts');
select pg_temp.expect(public.admin_me(:ravi)->>'role' = 'co_founder' and public.admin_me(:ravi)->>'title' = 'Co-Founder', '…and is a Co-Founder');
select pg_temp.expect((select p ? 'dashboard.view' and p ? 'feedback.view' and not (p ? 'users.suspend') and not (p ? 'support.view') and not (p ? 'team.manage') and not (p ? 'audit.view')
  from (select public.admin_me(:ravi)->'perms' p) x), 'with the least-privilege standard permissions (no account actions, support or governance)');
reset role;
select pg_temp.expect((select status from private.admin_invites where email = 'ravi.sample@example.test') = 'accepted', 'the invitation is marked accepted');
select pg_temp.expect((select (public.admin_invite_accept('b0000000-0000-0000-0000-000000000002', id, null)->>'error') = 'not_invited' from private.admin_invites where email = 'ravi.sample@example.test'), 'an accepted invitation cannot be used again');
set role service_role;

-- the Founder's protections
select pg_temp.expect((public.admin_member_set(:owner, :owner, 'suspended', null, 'x', null)->>'error') = 'not_on_yourself', 'the Founder cannot suspend or change themselves here');
select pg_temp.denied(format('select public.admin_member_set(%L, %L, ''suspended'', null, ''takeover'', null)', :adm, :owner), 'a Co-Founder cannot suspend the Founder');
select pg_temp.denied(format('select public.admin_member_set(%L, %L, ''active'', ''{team.manage,audit.view}'', ''self-promotion'', null)', :ravi, :ravi), 'a Co-Founder cannot change their own permissions');
select pg_temp.expect((public.admin_user_action(:adm, :owner, 'suspend', 'takeover', null, null)->>'error') = 'admin_target_needs_founder', 'a Co-Founder cannot suspend the Founder''s account');
select pg_temp.expect((public.admin_user_action(:adm, :ravi, 'revoke_sessions', 'x', null, null)->>'error') = 'admin_target_needs_founder', '…or another Co-Founder''s account');
reset role;
do $$ begin
  begin insert into private.admin_members (user_id, role) values ('b0000000-0000-0000-0000-000000000001', 'founder');
    raise exception 'FAILED: a second Founder was created';
  exception when unique_violation then raise notice 'ok: there can only be one Founder'; end;
end $$;
set role service_role;
select pg_temp.denied(format('select public.admin_set_flag(%L, ''ai_assistant'', true, null, ''x'', null)', :adm), 'only the Founder can switch the AI assistant');
select pg_temp.expect((public.public_settings()->'flags'->>'ai_gateway')::boolean = false, 'the health-records gateway switch exists and starts off');
select pg_temp.denied(format('select public.admin_set_flag(%L, ''ai_gateway'', true, null, ''x'', null)', :adm), 'only the Founder can switch the health-records gateway');
select pg_temp.expect((public.admin_set_flag(:owner, 'ai_gateway', true, null, 'fictional test', null)->>'ok')::boolean, 'the Founder can switch the gateway on');
select pg_temp.expect((public.public_settings()->'flags'->>'ai_gateway')::boolean, '...and the app sees it on');
select public.admin_set_flag(:owner, 'ai_gateway', false, null, 'fictional test done', null);
select pg_temp.expect((public.public_settings()->'flags'->>'ai_orchestrator')::boolean = false, 'the orchestrated assistant switch exists and starts off');
select pg_temp.denied(format('select public.admin_set_flag(%L, ''ai_orchestrator'', true, null, ''x'', null)', :adm), 'only the Founder can switch the orchestrated assistant');
select pg_temp.expect((public.admin_set_flag(:owner, 'ai_orchestrator', true, null, 'fictional test', null)->>'ok')::boolean, 'the Founder can switch the orchestrated assistant on');
select public.admin_set_flag(:owner, 'ai_orchestrator', false, null, 'fictional test done', null);
select public.admin_set_flag(:adm, 'sample_data', false, null, 'fictional', null);
select public.admin_set_flag(:adm, 'sample_data', true, null, 'fictional', null);

-- permission changes apply on the very next request; suspension removes access; reactivation restores it
select pg_temp.expect(jsonb_array_length(public.admin_series(:ravi, now() - interval '7 days', now())) > 0, 'a Co-Founder with analytics sees charts');
select pg_temp.expect((public.admin_member_set(:owner, :ravi, 'active', array_remove(current_setting('t.std')::text[], 'analytics.view'), 'narrow access (fictional)', 'req-perm')->>'ok')::boolean, 'the Founder changes a Co-Founder''s permissions');
select pg_temp.denied(format('select public.admin_series(%L, now() - interval ''7 days'', now())', :ravi), '…and the removed permission is refused at once');
select pg_temp.expect((public.admin_member_set(:owner, :ravi, 'suspended', null, 'fictional suspension', null)->>'ok')::boolean, 'the Founder suspends a Co-Founder');
select pg_temp.denied(format('select public.admin_overview(%L, now() - interval ''7 days'', now())', :ravi), 'a suspended Co-Founder loses all access');
select pg_temp.expect(public.admin_me(:ravi)->>'invite' is null and (public.admin_me(:ravi)->>'suspended')::boolean, '…and cannot re-enter through an old invitation');
select public.admin_member_set(:owner, :ravi, 'active', null, 'reinstated', null);
select pg_temp.expect(public.admin_me(:ravi)->>'role' = 'co_founder' and not ((public.admin_me(:ravi)->'perms') ? 'analytics.view'), 'reactivation restores the same permissions');
do $$ begin
  begin perform public.admin_member_set('a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002', 'active', '{security.manage}', 'x', null);
    raise exception 'FAILED: security.manage was granted';
  exception when invalid_parameter_value then raise notice 'ok: security and AI controls stay Founder-only'; end;
end $$;

-- invitations: revoke, expiry, and the sign-up hook lets only a pending invitee through while sign-ups are paused
select pg_temp.expect((select (public.admin_invite_revoke(:owner, (i->>'id')::uuid, 'changed my mind', null)->>'ok')::boolean from jsonb_array_elements(public.admin_team(:owner)->'invites') i where i->>'email' = 'new.person@example.test'), 'the Founder revokes a pending invitation');
select pg_temp.expect((select i->>'state' from jsonb_array_elements(public.admin_team(:owner)->'invites') i where i->>'email' = 'new.person@example.test') = 'revoked', 'the invitation list shows it revoked');
select public.admin_invite_create(:owner, 'later.person@example.test', '{}', 'fictional', null);
select public.admin_set_flag(:owner, 'registrations', false, null, 'fictional pause', null);
reset role;
select pg_temp.expect(public.hook_before_user_created('{"user":{"email":"later.person@example.test"}}') = '{}'::jsonb, 'while sign-ups are paused, a pending invitee can still create their account');
select pg_temp.expect(public.hook_before_user_created('{"user":{"email":"stranger@example.test"}}') ? 'error', '…but nobody else can');
set role service_role;
select public.admin_set_flag(:owner, 'registrations', true, null, 'resume', null);
reset role;
update private.admin_invites set expires_at = now() - interval '1 minute' where email = 'later.person@example.test';
set role service_role;
select pg_temp.expect((select i->>'state' from jsonb_array_elements(public.admin_team(:owner)->'invites') i where i->>'email' = 'later.person@example.test') = 'expired', 'invitations expire after their week');
select pg_temp.expect(public.admin_team(:adm)->'invites' = 'null'::jsonb or public.admin_team(:adm)->>'invites' is null, 'a Co-Founder who can see the team does not see invitations or others'' permissions');
select pg_temp.expect((select bool_and(m->>'permissions' is null) from jsonb_array_elements(public.admin_team(:adm)->'members') m where m->>'role' = 'co_founder' and m->>'user_id' <> :adm), '…nor other Co-Founders'' permission lists');

-- sessions are recorded once per session
select pg_temp.expect((public.admin_log_session(:adm, 'sign_in', '0123456789abcdef', null)->>'recorded')::boolean, 'console sign-in is recorded');
select pg_temp.expect(not (public.admin_log_session(:adm, 'sign_in', '0123456789abcdef', null)->>'recorded')::boolean, '…once per session, not on every page load');
select pg_temp.expect((public.admin_log_session(:adm, 'sign_out', '0123456789abcdef', null)->>'recorded')::boolean, 'console sign-out is recorded');
select pg_temp.denied(format('select public.admin_log_session(%L, ''sign_in'', ''0123456789abcdef'', null)', :asha), 'non-members cannot write session events');
reset role;
select pg_temp.expect((select count(*) from private.admin_audit_log where action in ('invite.create', 'invite.accept', 'invite.revoke', 'member.permissions', 'member.suspend', 'member.reactivate', 'console.sign_in', 'console.sign_out')) >= 9, 'invitations, permission changes, suspensions and sessions are in the audit log');
select pg_temp.expect((select actor_role = 'founder' and before ? 'permissions' and after ? 'permissions' from private.admin_audit_log where action = 'member.permissions' order by at desc limit 1), 'permission changes record the role at the time and the before and after permissions');
select pg_temp.expect((select count(*) from private.admin_audit_log where action = 'invite.accept' and outcome = 'denied') >= 1, 'a refused invitation acceptance is recorded');

-- ── support requests: people write in from the app; staff with support permissions reply ──
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000001","is_anonymous":false}', false);
select pg_temp.expect((public.support_submit('sign_in', 'Cannot sign in', 'The code never arrives on my phone')->>'ref') ~ '^S-\d+$', 'a signed-in person opens a support request');
select pg_temp.expect(jsonb_array_length(public.support_mine()) = 1 and jsonb_array_length(public.support_mine()->0->'messages') = 1, '…and sees it with their message');
select pg_temp.denied($$select * from private.support_requests$$, 'people cannot read the support table directly');
select pg_temp.denied($$select public.admin_support('b0000000-0000-0000-0000-000000000001', null, false, 1)$$, 'people cannot call staff support functions');
do $$ begin
  begin perform public.support_submit('records', 'x', 'too short body text here'); raise exception 'FAILED: a 1-letter subject was accepted';
  exception when check_violation then raise notice 'ok: support requests are validated'; end;
end $$;
select public.support_submit('other', 'Second request', 'Fictional request number two');
select public.support_submit('other', 'Third request', 'Fictional request number three');
select public.support_submit('other', 'Fourth request', 'Fictional request number four');
select public.support_submit('other', 'Fifth request', 'Fictional request number five');
select pg_temp.expect(public.support_submit('other', 'Sixth request', 'Fictional request number six')->>'error' = 'too_many', 'at most five new requests a day per person');
select pg_temp.expect((public.feedback_submit('idea', 'medicines', 'A weekly view of doses would help')->>'ok')::boolean, 'a signed-in person sends product feedback');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000001","is_anonymous":true}', false);
select pg_temp.denied($$select public.support_submit('other', 'Anon', 'An anonymous visitor writing in')$$, 'anonymous sessions cannot open requests');
reset role;
select set_config('t.asha_req', (select id::text from private.support_requests where subject = 'Cannot sign in'), false);
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000002","is_anonymous":false}', false);
select pg_temp.expect(jsonb_array_length(public.support_mine()) = 0, 'people see only their own requests');
do $$ begin
  begin perform public.support_reply(current_setting('t.asha_req')::uuid, 'Replying to someone else');
    raise exception 'FAILED: replied to another person''s request';
  exception when no_data_found then raise notice 'ok: people cannot reply to someone else''s request'; end;
end $$;
reset role;
set role anon;
select pg_temp.denied($$select public.feedback_submit('idea', 'other', 'anonymous')$$, 'signed-out visitors cannot send feedback');
reset role;

set role service_role;
select pg_temp.denied(format('select public.admin_support(%L, null, false, 1)', :analyst), 'support requests need the support permission');
select pg_temp.expect((public.admin_support(:support, null, false, 1)->'counts'->>'new')::int = 5, 'support staff see the queue');
select pg_temp.expect(public.admin_support_item(:support, (select (r->>'id')::uuid from jsonb_array_elements(public.admin_support(:support, null, false, 1)->'rows') r where r->>'subject' = 'Cannot sign in'), 'req-sup')->'requester'->>'email' = 'asha.sample@example.test', 'opening a request shows who wrote in');
select public.admin_support_message(:support, (select (r->>'id')::uuid from jsonb_array_elements(public.admin_support(:support, null, false, 1)->'rows') r where r->>'subject' = 'Cannot sign in'), 'Please try the email link instead.', false, null);
select public.admin_support_message(:support, (select (r->>'id')::uuid from jsonb_array_elements(public.admin_support(:support, null, false, 1)->'rows') r where r->>'subject' = 'Cannot sign in'), 'Internal: check SMS provider', true, null);
select pg_temp.expect((select r->>'status' = 'waiting' and r->>'first_response_at' is not null from jsonb_array_elements(public.admin_support(:support, null, false, 1)->'rows') r where r->>'subject' = 'Cannot sign in'), 'a reply records the first response and waits for the person');
select pg_temp.expect((public.admin_support_update(:support, (select (r->>'id')::uuid from jsonb_array_elements(public.admin_support(:support, null, false, 1)->'rows') r where r->>'subject' = 'Cannot sign in'), '{"assigned_email":"support@example.test","priority":"high"}', null)->>'ok')::boolean, 'support staff assign and prioritise');
do $$ begin
  begin perform public.admin_support_update('a0000000-0000-0000-0000-000000000005', current_setting('t.asha_req')::uuid, '{"assigned_email":"analyst@example.test"}', null);
    raise exception 'FAILED: assigned to someone who cannot respond';
  exception when invalid_parameter_value then raise notice 'ok: requests are only assigned to people who can respond'; end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000001","is_anonymous":false}', false);
select pg_temp.expect((select jsonb_array_length(r->'messages') = 2 and r->'messages'->1->>'from' = 'Doctine support' and r->>'status' = 'waiting' from jsonb_array_elements(public.support_mine()) r where r->>'subject' = 'Cannot sign in'), 'the person sees the reply, never the internal note');
select public.support_reply((select (r->>'id')::uuid from jsonb_array_elements(public.support_mine()) r where r->>'subject' = 'Cannot sign in'), 'Thanks, that worked');
select pg_temp.expect((select r->>'status' from jsonb_array_elements(public.support_mine()) r where r->>'subject' = 'Cannot sign in') = 'open', 'their reply reopens the request for staff');
reset role;
set role service_role;
select pg_temp.expect((select count(*) from jsonb_array_elements(public.admin_support_item(:support, (select (r->>'id')::uuid from jsonb_array_elements(public.admin_support(:support, null, false, 1)->'rows') r where r->>'subject' = 'Cannot sign in'), null)->'messages') m where (m->>'internal')::boolean) = 1, 'staff see their internal notes');

-- ── feedback, bugs and tasks ──
select pg_temp.denied(format('select public.admin_feedback(%L, null, null, 1)', :analyst), 'feedback needs the feedback permission');
select pg_temp.expect((select f->>'account' ~ '^[0-9a-f]{8}$' and not (f::text ilike '%asha%') from jsonb_array_elements(public.admin_feedback(:ravi, null, null, 1)->'rows') f limit 1), 'feedback shows a pseudonymous code, never who sent it');
select pg_temp.expect((public.admin_work_save(:ravi, jsonb_build_object('type', 'feature', 'title', 'Weekly dose view', 'source_feedback', (select f->>'id' from jsonb_array_elements(public.admin_feedback(:ravi, null, null, 1)->'rows') f limit 1)), null)->>'ok')::boolean, 'a Co-Founder turns feedback into a feature request');
select pg_temp.expect((select f->>'status' = 'planned' and f->>'work_ref' ~ '^F-\d+$' from jsonb_array_elements(public.admin_feedback(:ravi, null, null, 1)->'rows') f limit 1), '…which links the feedback and marks it planned');
select public.admin_work_save(:ravi, '{"type":"bug","title":"Reminder fires twice","severity":"major","category":"reminders"}', null);
select pg_temp.denied(format('select public.admin_work_save(%L, ''{"type":"bug","title":"Analyst bug"}'', null)', :analyst), 'creating bugs needs bugs.manage');
select pg_temp.expect((public.admin_work(:ravi, 'bug', 'open', 1)->'counts'->>'open_bugs')::int = 1 and jsonb_array_length(public.admin_work(:ravi, null, null, 1)->'weekly') = 12, 'open bugs are counted, with a 12-week trend');
select public.admin_work_save(:ravi, jsonb_build_object('id', (select r->>'id' from jsonb_array_elements(public.admin_work(:ravi, 'bug', null, 1)->'rows') r limit 1), 'status', 'done'), null);
select pg_temp.expect((select r->>'resolved_at' is not null from jsonb_array_elements(public.admin_work(:ravi, 'bug', null, 1)->'rows') r limit 1), 'closing a bug records when it was resolved');

-- ── content and release notes: drafting is separate from publishing; clinical content needs review ──
select pg_temp.expect((public.admin_content_save(:ravi, '{"type":"release_note","title":"Faster record search","body":"Search now finds records by provider."}', 'save', null)->>'ok')::boolean, 'a Co-Founder drafts release notes');
select pg_temp.denied(format('select public.admin_content_save(%L, %L, ''publish'', null)', :ravi, jsonb_build_object('id', (select r->>'id' from jsonb_array_elements(public.admin_content(:ravi, 'release_note')->'rows') r limit 1))), 'publishing release notes needs explicit permission');
select public.admin_content_save(:owner, jsonb_build_object('id', (select r->>'id' from jsonb_array_elements(public.admin_content(:owner, 'release_note')->'rows') r limit 1)), 'publish', null);
select pg_temp.expect(public.public_settings()->'whats_new'->0->>'title' = 'Faster record search', 'published release notes reach the app''s What''s new');
select public.admin_content_save(:owner, '{"type":"education","title":"Understanding HbA1c","body":"Fictional educational text.","clinical":true}', 'save', null);
select pg_temp.expect((public.admin_content_save(:owner, jsonb_build_object('id', (select r->>'id' from jsonb_array_elements(public.admin_content(:owner, 'education')->'rows') r limit 1)), 'publish', null)->>'error') = 'clinical_review_required', 'clinical content cannot be published without a clinical review');
select public.admin_content_save(:owner, jsonb_build_object('id', (select r->>'id' from jsonb_array_elements(public.admin_content(:owner, 'education')->'rows') r limit 1), 'clinical_note', 'Dr A. Sample, MBBS (fictional)'), 'clinical_review', null);
select pg_temp.expect((public.admin_content_save(:owner, jsonb_build_object('id', (select r->>'id' from jsonb_array_elements(public.admin_content(:owner, 'education')->'rows') r limit 1)), 'publish', null)->>'ok')::boolean, '…and can be published once reviewed');
select pg_temp.expect((public.admin_announcement_save(:ravi, '{"kind":"product","title":"Draft by a Co-Founder"}', null)->>'ok')::boolean, 'a Co-Founder drafts an announcement');
select pg_temp.denied(format('select public.admin_announcement_save(%L, ''{"kind":"product","title":"Go live","status":"published"}'', null)', :ravi), '…but cannot publish it without content.publish');

-- ── dashboards show only what each person may see ──
select pg_temp.expect(public.admin_product_overview(:ravi, now() - interval '30 days', now() + interval '1 minute')->>'support' is null and public.admin_product_overview(:ravi, now() - interval '30 days', now() + interval '1 minute')->'bugs' is not null, 'a Co-Founder''s dashboard omits sections they have no permission for');
select pg_temp.expect((public.admin_product_overview(:owner, now() - interval '30 days', now() + interval '1 minute')->'leadership'->>'co_founders')::int = 6, 'the Founder''s dashboard includes leadership figures');
select pg_temp.expect((public.admin_product_overview(:owner, now() - interval '30 days', now() + interval '1 minute')->'support'->>'created')::int = 5, '…and support volume');
select pg_temp.expect((select bool_and(p->>'founder_only' = 'true') from jsonb_array_elements(public.admin_perm_catalog(:owner)->'permissions') p where p->>'key' in ('team.manage', 'security.manage', 'ai.manage')), 'the permission catalogue marks Founder-only permissions');
reset role;

-- No admin function is callable by browsers; only the four people-facing functions are, and only when signed in.
select pg_temp.expect(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'admin\_%'
  and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 'no admin function can be called from a browser');
select pg_temp.expect((select bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('support_submit', 'support_mine', 'support_reply', 'feedback_submit')), 'support and feedback functions are for signed-in people only');

select pg_temp.expect(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private' and c.relkind = 'r' and not c.relrowsecurity), 'every private table has row-level security on');

-- ===== Health profile completion, section by section (20261122020000) =====
-- Fresh fictional accounts, so nothing above is affected.
insert into auth.users (id, email, created_at, email_confirmed_at, last_sign_in_at) values
  ('c0000000-0000-0000-0000-000000000001', 'new.person@example.test', now() - interval '1 day', now(), now()),
  ('c0000000-0000-0000-0000-000000000002', 'filling.in@example.test', now() - interval '1 day', now(), now()),
  ('c0000000-0000-0000-0000-000000000003', 'other.person@example.test', now() - interval '1 day', now(), now());
\set newp '''c0000000-0000-0000-0000-000000000001'''
\set fill '''c0000000-0000-0000-0000-000000000002'''
\set other '''c0000000-0000-0000-0000-000000000003'''
create or replace function pg_temp.sec(p_user uuid, k text) returns jsonb language sql as $$ select s from jsonb_array_elements(private.profile_sections(p_user)->'sections') s where s->>'key' = k $$;
create or replace function pg_temp.fld(p_user uuid, k text, f text) returns text language sql as $$ select x->>'state' from jsonb_array_elements(pg_temp.sec(p_user, k)->'fields') x where x->>'key' = f $$;

-- Test 1: a new account starts at 0 %, even after the app saves its name
select pg_temp.expect((private.profile_sections(:newp)->>'pct')::int = 0 and not (private.profile_sections(:newp)->>'started')::boolean, 'a new account with nothing saved is at 0 % and not started');
insert into public.health_profiles (user_id, full_name) values (:newp, 'Fictional New');
select pg_temp.expect((private.profile_sections(:newp)->>'pct')::int = 0 and pg_temp.fld(:newp, 'personal', 'name') = 'completed',
  'the name from sign-up is shown as added but not counted, so the score stays 0 %');
select pg_temp.expect((select count(*) from private.profile_events where user_id = :newp and section = 'profile' and action = 'created') = 1
  and not exists (select 1 from private.profile_events where user_id = :newp and section <> 'profile'), 'creating the profile is recorded once; no section counts as saved yet');

-- Test 2: personal information
insert into public.health_profiles (user_id, date_of_birth, sex_at_birth, gender, blood_group, phone, city, country)
  values (:fill, '1990-01-01', 'female', 'prefer_not_to_say', 'O+', '+91 90000 00000', 'Pune', 'India');
select pg_temp.expect((pg_temp.sec(:fill, 'personal')->>'completed')::int = 7 and (pg_temp.sec(:fill, 'personal')->>'applicable')::int = 9 and (pg_temp.sec(:fill, 'personal')->>'pct')::int = 78,
  'personal information: 7 of 9 counted fields saved = 78 % ("Prefer not to say" counts as answered)');
select pg_temp.expect((private.profile_sections(:fill)->>'pct')::int = 11, 'the overall score is the average of the seven sections (78 % ÷ 7 = 11 %)');
select pg_temp.expect((select count(*) from private.profile_events where user_id = :fill and section = 'personal' and action = 'saved') = 1, 'the personal-information save is recorded');
update public.health_profiles set emergency_name = 'Fictional Contact', emergency_phone = '+91 90000 00001' where user_id = :fill;
select pg_temp.expect((pg_temp.sec(:fill, 'personal')->>'status') = 'complete', 'with the emergency contact added, the section is complete');
update public.health_profiles set city = city where user_id = :fill;
select pg_temp.expect((select count(*) from private.profile_events where user_id = :fill and section = 'personal') = 2, 'a save that changes nothing is not recorded');
update public.health_profiles set emergency_name = '   ' where user_id = :fill;
select pg_temp.expect(pg_temp.fld(:fill, 'personal', 'emergency_name') = 'not_answered', 'blank or whitespace-only values never count');
update public.health_profiles set emergency_name = 'Fictional Contact' where user_id = :fill;

-- Test 3: body & lifestyle, with the conditional "diet, described"
update public.health_profiles set height_cm = 160, weight_kg = 60, lifestyle = '{"diet":"vegetarian","activity":"light","smoking":"never","alcohol":"prefer_not"}' where user_id = :fill;
select pg_temp.expect(pg_temp.fld(:fill, 'body', 'diet_other') = 'not_applicable' and (pg_temp.sec(:fill, 'body')->>'applicable')::int = 11 and (pg_temp.sec(:fill, 'body')->>'completed')::int = 6,
  'body & lifestyle: 6 of 11 applicable fields; the diet description does not apply');
update public.health_profiles set lifestyle = lifestyle || '{"diet":"other"}' where user_id = :fill;
select pg_temp.expect(pg_temp.fld(:fill, 'body', 'diet_other') = 'not_answered' and (pg_temp.sec(:fill, 'body')->>'applicable')::int = 12,
  'choosing "Other" makes the diet description applicable (12 fields)');
select pg_temp.expect((select count(*) from private.profile_events where user_id = :fill and section = 'body') = 2, 'each body & lifestyle save is recorded');

-- Test 4: medical history, partly answered
insert into public.health_records (user_id, client_id, kind, title, status) values (:fill, 1, 'condition', 'SECRET-CONDITION', 'active');
update public.health_profiles set history_answers = '{"surgery":"no","hosp":"yes"}' where user_id = :fill;
select pg_temp.expect(pg_temp.fld(:fill, 'history', 'conditions') = 'completed' and pg_temp.fld(:fill, 'history', 'surgery') = 'completed'
  and pg_temp.fld(:fill, 'history', 'hosp') = 'pending' and pg_temp.fld(:fill, 'history', 'past') = 'not_answered' and (pg_temp.sec(:fill, 'history')->>'pct')::int = 40,
  'medical history: an entry or an explicit "No" completes a question; "Yes" with no entry is pending; unanswered stays unanswered (2 of 5 = 40 %)');
select pg_temp.expect((select count(*) from private.profile_events where user_id = :fill and section = 'history') = 2, 'adding a condition and answering a question are both recorded');

-- Test 5: medicines: add, edit, delete
insert into public.medicines (user_id, client_id, name, dose, start_date) values (:fill, 1, 'SECRET-MED', '1 tablet', current_date);
select pg_temp.expect(pg_temp.fld(:fill, 'medicines', 'regular') = 'completed' and pg_temp.fld(:fill, 'medicines', 'details') = 'not_answered'
  and (pg_temp.sec(:fill, 'medicines')->>'entries')::int = 1, 'a regular medicine answers that question; "what it is for" now applies and is missing');
update public.medicines set reason = 'SECRET-REASON' where user_id = :fill;
select pg_temp.expect(pg_temp.fld(:fill, 'medicines', 'details') = 'completed', 'adding what it is for completes that field');
delete from public.medicines where user_id = :fill;
select pg_temp.expect(pg_temp.fld(:fill, 'medicines', 'regular') = 'not_answered' and pg_temp.fld(:fill, 'medicines', 'details') = 'not_applicable'
  and (pg_temp.sec(:fill, 'medicines')->>'entries')::int = 0, 'deleting the medicine stops it counting');
select pg_temp.expect((select array_agg(action order by id) from private.profile_events where user_id = :fill and section = 'medicines') = array['entry_added', 'entry_updated', 'entry_removed'],
  'adding, editing and deleting a medicine are each recorded');

-- Test 6: allergies are never confused
select pg_temp.expect(pg_temp.sec(:other, 'allergies')->>'answer' = 'unanswered' and pg_temp.fld(:other, 'allergies', 'allergies') = 'not_answered', 'an unanswered allergy section is "unanswered", not "no allergies"');
insert into public.health_profiles (user_id, history_answers) values (:other, '{"allergies":"nka"}');
select pg_temp.expect(pg_temp.sec(:other, 'allergies')->>'answer' = 'no_known' and pg_temp.fld(:other, 'allergies', 'allergies') = 'completed', '"No known allergies" is its own completed answer');
update public.health_profiles set history_answers = '{"allergies":"yes"}' where user_id = :other;
select pg_temp.expect(pg_temp.sec(:other, 'allergies')->>'answer' = 'pending' and pg_temp.fld(:other, 'allergies', 'allergies') = 'pending', '"I have allergies" with none added yet is pending');
insert into public.health_records (user_id, client_id, kind, title, category, certainty) values (:other, 1, 'allergy', 'SECRET-ALLERGEN', 'food', 'confirmed');
select pg_temp.expect(pg_temp.sec(:other, 'allergies')->>'answer' = 'declared' and (pg_temp.sec(:other, 'allergies')->>'entries')::int = 1, 'with an allergy added, the answer is "declared" with 1 entry');

-- Test 7: medical devices
select pg_temp.expect(pg_temp.sec(:fill, 'devices')->>'answer' = 'unanswered', 'devices: unanswered');
update public.health_profiles set history_answers = history_answers || '{"devices":"no"}' where user_id = :fill;
select pg_temp.expect(pg_temp.sec(:fill, 'devices')->>'answer' = 'none' and (pg_temp.sec(:fill, 'devices')->>'pct')::int = 100, 'devices: an explicit "No" completes the section');
insert into public.health_records (user_id, client_id, kind, title, category) values (:other, 2, 'device', 'SECRET-DEVICE', 'wearable');
select pg_temp.expect(pg_temp.sec(:other, 'devices')->>'answer' = 'declared' and (pg_temp.sec(:other, 'devices')->>'entries')::int = 1, 'devices: an entry is "declared"');

-- Test 8: family history, with per-entry details only once there are entries
select pg_temp.expect(pg_temp.fld(:fill, 'family', 'ages') = 'not_applicable', 'family: per-entry details do not apply before any entry');
insert into public.health_records (user_id, client_id, kind, title, category) values (:fill, 2, 'family', 'SECRET-FAMILY', 'father');
select pg_temp.expect(pg_temp.fld(:fill, 'family', 'family') = 'completed' and pg_temp.fld(:fill, 'family', 'ages') = 'not_answered' and pg_temp.fld(:fill, 'family', 'status') = 'not_answered'
  and (pg_temp.sec(:fill, 'family')->>'pct')::int = 33, 'family: 1 of 3 applicable fields once an entry exists without age or status (33 %)');
update public.health_records set details = '{"age":"50"}', status = 'living' where user_id = :fill and kind = 'family';
select pg_temp.expect((pg_temp.sec(:fill, 'family')->>'status') = 'complete', 'family: complete once each entry has an age and a status');

-- Test 10: accounts are independent
select pg_temp.expect((private.profile_sections(:newp)->>'pct')::int = 0 and (private.profile_sections(:fill)->>'pct')::int > 0, 'each account has its own score');

-- List and account panel use the same numbers
select pg_temp.expect((select (r->>'profile_pct')::int = (private.profile_sections(:fill)->>'pct')::int and (r->>'sections_done')::int = (private.profile_sections(:fill)->>'sections_done')::int
  from jsonb_array_elements(public.admin_users(:support, 'filling.in', null, null, 1, 10, null, null)->'rows') r)
  and (public.admin_user(:support, :fill)->'profile_sections'->>'pct')::int = (private.profile_sections(:fill)->>'pct')::int, 'the list and the account panel show the same score');
select pg_temp.expect((select count(*) from jsonb_array_elements(public.admin_users(:support, null, 'profile_not_started', null, 1, 100, null, null)->'rows') r where r->>'id' = 'c0000000-0000-0000-0000-000000000001') = 1
  and (select count(*) from jsonb_array_elements(public.admin_users(:support, null, 'profile_lt25', null, 1, 100, null, null)->'rows') r where r->>'id' = 'c0000000-0000-0000-0000-000000000001') = 0,
  'filters: a profile with nothing saved is "not started", not "below 25 %"');
select pg_temp.expect((public.admin_users(:support, null, null, 'profile_asc', 1, 1, null, null)->'rows'->0->>'profile_pct')::int = 0, 'sorting lowest completion first works');
select pg_temp.expect((public.admin_users(:support, null, 'recently_active', null, 1, 100, null, null)->>'total')::int >= 1, 'the "recently active" filter finds accounts with recent activity');
select pg_temp.expect((public.admin_user(:support, :fill)->'profile_activity'->0) ? 'section' and not (public.admin_user(:support, :fill)->'profile_activity')::text ilike '%SECRET%',
  'the account panel lists profile saves by section and time, never content');
select pg_temp.expect((select f->>'state' from jsonb_array_elements(public.admin_user(:support, :fill)->'features') f where f->>'key' = 'profile') in ('used', 'active')
  and (select f->>'state' from jsonb_array_elements(public.admin_user(:support, :newp)->'features') f where f->>'key' = 'record') = 'not_started', 'feature adoption shows used / not started with the last use');

-- Test 11: analytics totals match the accounts
select pg_temp.expect((select (a->>'users_total')::int = (select count(*) from auth.users where not is_anonymous and deleted_at is null)
     and (select sum((d->>'n')::int) from jsonb_array_elements(a->'distribution') d) = (a->>'users_total')::int
     and (a->>'started')::int = (select count(*) from auth.users u where not is_anonymous and deleted_at is null and (private.profile_sections(u.id)->>'started')::boolean)
     and (a->>'avg_pct')::numeric = (select round(avg((private.profile_sections(u.id)->>'pct')::int), 1) from auth.users u where not is_anonymous and deleted_at is null)
   from (select public.admin_profile_analytics(:owner, now() - interval '30 days', now() + interval '1 hour', 14) a) x),
  'analytics: the distribution adds up to every account, and "started" and the average match the accounts one by one');
select pg_temp.expect((select (s->>'completed')::int from jsonb_array_elements(public.admin_profile_analytics(:owner, now() - interval '30 days', now() + interval '1 hour', 14)->'sections') s where s->>'key' = 'personal')
   = (select count(*) from auth.users u where not is_anonymous and deleted_at is null and pg_temp.sec(u.id, 'personal')->>'status' = 'complete'), 'analytics: section completions match the accounts');
select pg_temp.expect((select max((d->>'people')::int) from jsonb_array_elements(public.admin_profile_analytics(:owner, now() - interval '1 day', now() + interval '1 hour', 14)->'saves_by_day') d) >= 2, 'analytics: saves per day come from the recorded saves');
select pg_temp.expect((public.admin_profile_analytics(:owner, now() - interval '1 day', now() + interval '1 hour', 14)->>'stopped_total')::int = 0,
  'nobody is counted as having stopped while they are still within the inactivity window');
select pg_temp.expect((public.admin_profile_analytics(:owner, now() - interval '1 day', now() + interval '1 hour', 0)->>'inactive_days')::int = 1, 'the inactivity window is configurable (and at least one day)');
-- opening a section is a measurement (only with consent), never a save
select public.record_event(:fill::uuid, 'profile_section_opened', '{"section":"history"}', 'sec:history:1');
select pg_temp.expect((public.admin_profile_analytics(:owner, now() - interval '1 day', now() + interval '1 hour', 14)->'opened_by_section'->>'history')::int = 1
  and (public.admin_user(:support, :fill)->'profile_opened') ? 'history', 'opening a section is recorded separately from saving it');
do $$ begin
  begin perform public.record_event('c0000000-0000-0000-0000-000000000002', 'profile_section_opened', '{"section":"Penicillin allergy"}', 'sec:x:1'); raise exception 'FAILED: free text in a section event';
  exception when invalid_parameter_value then raise notice 'ok: a section event carries only a known section name, never free text'; end;
end $$;

-- Test 12: permissions and privacy
select pg_temp.denied(format('select public.admin_profile_analytics(%L, now() - interval ''1 day'', now(), 14)', :support), 'the profile analytics need the analytics permission');
select pg_temp.expect(not has_function_privilege('authenticated', 'public.admin_profile_analytics(uuid,timestamptz,timestamptz,integer)', 'execute')
  and not has_function_privilege('anon', 'public.admin_profile_analytics(uuid,timestamptz,timestamptz,integer)', 'execute'), 'browsers cannot call the profile analytics');
do $$ declare blob text; begin
  blob := concat_ws(' ', public.admin_users('a0000000-0000-0000-0000-000000000001', null, null, null, 1, 100, null, null),
    public.admin_user('a0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000002'), public.admin_user('a0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000003'),
    public.admin_profile_analytics('a0000000-0000-0000-0000-000000000001', now() - interval '30 days', now() + interval '1 hour', 14));
  if blob like '%SECRET-%' or blob like '%Pune%' or blob like '%+91%' or blob like '%1990-01-01%' then raise exception 'FAILED: a profile answer reached the console'; end if;
  raise notice 'ok: no profile answer (condition, medicine, allergy, device, relative, city, phone, date of birth) appears in the list, the panel or the analytics';
end $$;
reset role;
select pg_temp.expect(not exists (select 1 from information_schema.role_table_grants where table_schema = 'private' and table_name in ('profile_events', 'profile_tracking') and grantee in ('anon', 'authenticated', 'PUBLIC')),
  'nobody but the database itself can read or write the profile save log');
delete from auth.users where id = 'c0000000-0000-0000-0000-000000000002';
select pg_temp.expect(not exists (select 1 from private.profile_events where user_id = 'c0000000-0000-0000-0000-000000000002'), 'deleting an account deletes its profile save log');
\echo ALL ADMIN TESTS PASSED
