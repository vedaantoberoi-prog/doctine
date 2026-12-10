-- Doctine · data-quality counts, the scan job ledger and retention (migrations 20261204000000–20261204020000),
-- run by run-db-tests.sh. Fictional accounts only.
\set ON_ERROR_STOP on
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAILED: % (got %)', what, ok; end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.denied(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when insufficient_privilege then raise notice 'ok: %', what; return; end;
  raise exception 'FAILED: % (was allowed)', what;
end $$;

insert into auth.users (id, email) values
  ('d0000000-0000-0000-0000-0000000000f1', 'ops-founder@example.test'),
  ('d0000000-0000-0000-0000-0000000000a1', 'ops-person-a@example.test'),
  ('d0000000-0000-0000-0000-0000000000b1', 'ops-person-b@example.test')
  on conflict do nothing;
insert into private.admin_members (user_id, role, status, permissions) values ('d0000000-0000-0000-0000-0000000000f1', 'co_founder', 'active',
  array['analytics.view', 'health.view', 'security.view', 'maintenance.manage'])
  on conflict (user_id) do update set role = 'co_founder', status = 'active', permissions = array['analytics.view', 'health.view', 'security.view', 'maintenance.manage'];
delete from private.data_quality_events; delete from private.scan_jobs; delete from private.retention_runs;

-- ── data-quality counts ──
select pg_temp.expect(public.data_quality_event_add('{"version":"2026-12-04.1","score":75,"checked":12,"passed":9,"issues":{"lab_unconfirmed":3,"medicine_duplicate":2}}'::jsonb), 'a summary is recorded');
select pg_temp.expect(public.data_quality_event_add('{"version":"2026-12-04.1","score":50,"checked":4,"passed":2,"issues":{"lab_unconfirmed":1,"Penicillin allergy!":1,"medicine_duplicate":"two"}}'::jsonb), 'junk finding codes and non-numbers are dropped');
select pg_temp.expect((select issues from private.data_quality_events order by id desc limit 1) = '{"lab_unconfirmed":1}'::jsonb, 'only "code: count" pairs are kept');
select pg_temp.expect(public.data_quality_event_add('{"version":"x","score":1,"checked":1,"passed":1}'::jsonb) = false, 'a bad version is refused');
select pg_temp.expect(public.data_quality_event_add('{"version":"2026-12-04.1","score":90,"checked":3,"passed":9}'::jsonb), 'passed is capped at checked');
select pg_temp.expect((select passed from private.data_quality_events order by id desc limit 1) = 3, 'passed never exceeds checked');
select pg_temp.expect(public.admin_data_quality('d0000000-0000-0000-0000-0000000000f1', 30)->'findings'->'lab_unconfirmed'->>'items' = '4', 'the admin view adds up findings');
select pg_temp.expect((public.admin_data_quality('d0000000-0000-0000-0000-0000000000f1', 30)->>'runs')::int = 3, 'three runs counted');
select pg_temp.denied($q$select public.admin_data_quality('d0000000-0000-0000-0000-0000000000a1', 30)$q$, 'a non-admin cannot see the counts');
select pg_temp.expect(not exists (select 1 from information_schema.columns where table_schema = 'private' and table_name = 'data_quality_events' and column_name ~ 'user|account|email'), 'no account column exists');

-- ── scan job ledger, as person A ──
set role authenticated;
select set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-0000000000a1', false);
select pg_temp.expect(public.scan_job_start('11111111-1111-4111-8111-111111111111', 2)->>'state' = 'started', 'a first reading starts');
select pg_temp.expect(public.scan_job_start('11111111-1111-4111-8111-111111111111', 2)->>'state' = 'running', 'the same job again while running: "running" (a double tap)');
select pg_temp.expect(public.scan_job_start('22222222-2222-4222-8222-222222222222', 1)->>'state' = 'started', 'a second document starts');
select pg_temp.expect(public.scan_job_start('33333333-3333-4333-8333-333333333333', 1)->>'state' = 'user_busy', 'a third at once: user_busy (2 per person)');
select pg_temp.expect(public.scan_job_finish('11111111-1111-4111-8111-111111111111', true, null, 4200), 'the first finishes');
select pg_temp.expect(public.scan_job_start('11111111-1111-4111-8111-111111111111', 2)->>'state' = 'duplicate', 'a finished job is not read again');
select pg_temp.expect(public.scan_job_finish('22222222-2222-4222-8222-222222222222', false, 'ai_timeout', 26000), 'the second fails');
select pg_temp.expect(public.scan_job_start('22222222-2222-4222-8222-222222222222', 1)->>'attempt' = '2', 'a retry with the same key is attempt 2');
select public.scan_job_finish('22222222-2222-4222-8222-222222222222', false, 'Robert''); drop table x;--', null);
select pg_temp.expect(public.scan_job_status('22222222-2222-4222-8222-222222222222')->>'error' = 'unknown', 'an error that is not a plain code is stored as "unknown"');
select pg_temp.expect(public.scan_job_start('22222222-2222-4222-8222-222222222222', 1)->>'attempt' = '3', 'attempt 3');
select public.scan_job_finish('22222222-2222-4222-8222-222222222222', false, 'ai_busy', null);
select pg_temp.expect(public.scan_job_start('22222222-2222-4222-8222-222222222222', 1)->>'state' = 'gave_up', 'after 3 failed attempts: gave_up');
select pg_temp.expect(public.scan_job_status('11111111-1111-4111-8111-111111111111')->>'status' = 'done', 'the person sees their own job');
select pg_temp.denied('select count(*) from private.scan_jobs', 'a person cannot read the ledger table directly');
select pg_temp.denied($q$select public.admin_scan_jobs('d0000000-0000-0000-0000-0000000000f1', 24)$q$, 'a person cannot call the admin view');

-- person B can't see or finish A's jobs; the 6-reading limit across everyone
select set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-0000000000b1', false);
select pg_temp.expect(public.scan_job_status('11111111-1111-4111-8111-111111111111')->>'status' = 'unknown', 'B cannot see A''s job');
select pg_temp.expect(public.scan_job_finish('11111111-1111-4111-8111-111111111111', false, 'x', null) = false, 'B cannot finish A''s job');
reset role;
insert into private.scan_jobs (user_id, job_key, status) select gen_random_uuid(), gen_random_uuid(), 'running' from generate_series(1, 6);
set role authenticated;
select pg_temp.expect(public.scan_job_start('44444444-4444-4444-8444-444444444444', 1)->>'state' = 'queue_full', 'with 6 readings running anywhere: queue_full');
reset role;
update private.scan_jobs set started_at = now() - interval '5 minutes' where status = 'running';
set role authenticated;
select pg_temp.expect(public.scan_job_start('44444444-4444-4444-8444-444444444444', 1)->>'state' = 'started', 'readings that never reported back stop holding places after 90 s');
reset role;
select pg_temp.expect((select count(*) from private.scan_jobs where error = 'timeout') = 6, 'those are recorded as timed out');
select set_config('request.jwt.claim.sub', '', false);
set role anon;
select pg_temp.denied($q$select public.scan_job_start('55555555-5555-4555-8555-555555555555', 1)$q$, 'an anonymous visitor cannot start a job');
reset role;
select pg_temp.expect((public.admin_scan_jobs('d0000000-0000-0000-0000-0000000000f1', 24)->>'done')::int = 1, 'the admin view counts finished readings');
select pg_temp.expect(public.admin_scan_jobs('d0000000-0000-0000-0000-0000000000f1', 24)->'errors' ? 'timeout', 'and error codes');
select pg_temp.expect(not exists (select 1 from information_schema.columns where table_schema = 'private' and table_name = 'scan_jobs' and column_name ~ 'image|text|content|doc|title'), 'the ledger has no column for document content');

-- ── retention ──
insert into private.ai_chat_events (at, status) values (now() - interval '40 days', 200), (now() - interval '1 day', 200);
insert into private.scan_jobs (user_id, job_key, status, created_at, started_at) values (gen_random_uuid(), gen_random_uuid(), 'done', now() - interval '31 days', now() - interval '31 days');
insert into private.security_log (at, route, method, status) values (now() - interval '371 days', 'chat', 'POST', 200), (now() - interval '200 days', 'chat', 'POST', 200);
insert into public.documents (user_id, client_id, title, created_at) values ('d0000000-0000-0000-0000-0000000000a1', 900001, 'Old report – fictional', now() - interval '5 years');
select pg_temp.denied($q$select public.admin_retention('d0000000-0000-0000-0000-0000000000a1')$q$, 'a non-admin cannot see retention');
select pg_temp.expect((select (x->>'overdue')::boolean from jsonb_array_elements(public.admin_retention('d0000000-0000-0000-0000-0000000000f1')->'rules') x where x->>'table' = 'ai_chat_events'), 'the admin view shows overdue rows');
select pg_temp.expect((public.admin_retention_run('d0000000-0000-0000-0000-0000000000f1', 'req-1')->>'ai_chat_events')::int >= 1, 'run now: the 40-day-old assistant event is deleted');
select pg_temp.expect(coalesce((select ok from private.retention_runs order by id desc limit 1), false), 'every table was purged without error');
select pg_temp.expect(exists (select 1 from private.ai_chat_events where at > now() - interval '2 days') and not exists (select 1 from private.ai_chat_events where at < now() - interval '30 days'), 'the recent one stays, nothing older than 30 days is left');
select pg_temp.expect(not exists (select 1 from private.scan_jobs where created_at < now() - interval '30 days'), 'scan jobs older than 30 days are deleted');
select pg_temp.expect((select count(*) from private.security_log where route = 'chat' and at < now() - interval '199 days') = 1, 'security log: 371 days deleted, 200 days kept (370-day rule)');
select pg_temp.expect(exists (select 1 from public.documents where client_id = 900001), 'a person''s document is never deleted by retention, however old');
select pg_temp.expect(exists (select 1 from private.admin_audit_log where action = 'retention.run' and request_id = 'req-1'), 'running it is audited');
select pg_temp.expect((select trigger = 'admin' and ok from private.retention_runs order by id desc limit 1), 'the run is recorded, with no table failing');
select pg_temp.denied($q$select public.admin_retention_run('d0000000-0000-0000-0000-0000000000a1', null)$q$, 'a non-admin cannot run it');
set role authenticated;
select pg_temp.denied('select public.retention_purge()', 'a signed-in person cannot run the purge');
select pg_temp.denied('select * from private.retention_rules', 'nor read or change the rules');
reset role;
select pg_temp.expect(not exists (select 1 from private.retention_rules where table_name in ('documents', 'lab_results', 'medicines', 'health_records', 'messages', 'conversations', 'consents', 'admin_audit_log', 'record_access_log')),
  'no health-record, consent or audit table is under an automatic deletion rule');
select pg_temp.expect((public.retention_purge()->>'ai_chat_events')::int = 0, 'the scheduled purge runs (nothing left to delete)');

delete from public.documents where client_id = 900001;
delete from private.data_quality_events; delete from private.scan_jobs;

-- ── document provenance in the search index (20261204050000) ──
insert into public.documents (user_id, client_id, title, category, source, fields) values
  ('d0000000-0000-0000-0000-0000000000a1', 900101, 'Thyroid profile – fictional lab', 'Lab report', 'scan', '{"TSH": "6.8 uIU/mL (ref 0.4-4.0)"}');
select pg_temp.expect((select verification from public.document_chunks c join public.documents d on d.id = c.document_id where d.client_id = 900101 and c.content like 'TSH:%')
  = 'ai_extracted_unconfirmed', 'an unchecked scan''s details are indexed as an AI reading, not as confirmed');
select pg_temp.expect((select section from public.document_chunks c join public.documents d on d.id = c.document_id where d.client_id = 900101 and c.content like 'TSH:%') ~ 'not yet checked',
  'and labelled so in the section');
update public.documents set source = 'manual' where client_id = 900101;
select pg_temp.expect((select verification from public.document_chunks c join public.documents d on d.id = c.document_id where d.client_id = 900101 and c.content like 'TSH:%')
  = 'confirmed_by_person', 'once the person checks it (source manual), the same details are indexed as confirmed');
delete from public.documents where client_id = 900101;

-- ── assistant reply metadata: intent, instruction version, guard (20261204040000) ──
delete from private.ai_chat_events;
select pg_temp.expect(public.ai_chat_event_add('{"status":200,"context_source":"not_needed","intent":"general","prompt_version":"2026-12-04.1","guard":"output_retry"}'::jsonb), 'a reply with routing metadata is recorded');
select pg_temp.expect((select (context_source, intent, prompt_version, guard)::text from private.ai_chat_events) = '(not_needed,general,2026-12-04.1,output_retry)', 'all four are stored');
select pg_temp.expect(public.ai_chat_event_add('{"status":200,"intent":"diagnose me","prompt_version":"latest; drop","guard":"anything"}'::jsonb), 'junk values are accepted as a row...');
select pg_temp.expect((select intent is null and prompt_version is null and guard is null from private.ai_chat_events order by id desc limit 1), '...but never stored as values');
select pg_temp.expect(public.admin_ai_chat_activity('d0000000-0000-0000-0000-0000000000f1', 24)->'guards'->>'output_retry' = '1', 'the admin summary counts guard events');
select pg_temp.expect(public.admin_ai_chat_activity('d0000000-0000-0000-0000-0000000000f1', 24)->'intents'->>'general' = '1', 'and intents');
delete from private.ai_chat_events;

-- ── healthcare scope metadata and text-recognition pages (20261205000000) ──
select pg_temp.expect(public.ai_chat_event_add('{"status":200,"intent":"out_of_scope","scope_method":"rules","prompt_version":"2026-12-05.1"}'::jsonb), 'a fixed healthcare-scope reply is recorded');
select pg_temp.expect((select (intent, scope_method)::text from private.ai_chat_events) = '(out_of_scope,rules)', 'with its intent and how scope was decided');
select pg_temp.expect(public.ai_chat_event_add('{"status":200,"intent":"mixed","scope_method":"model"}'::jsonb) and public.ai_chat_event_add('{"status":200,"intent":"healthcare_general","scope_method":"guess"}'::jsonb), 'other values are accepted as rows...');
select pg_temp.expect((select intent is null and scope_method is null from private.ai_chat_events order by id desc limit 1), '...but an unknown intent or method is never stored');
select pg_temp.expect(public.admin_ai_chat_activity('d0000000-0000-0000-0000-0000000000f1', 24)->'scope_methods'->>'model' = '1', 'the admin summary counts how scope was decided');
select pg_temp.expect(not has_function_privilege('authenticated', 'public.ai_chat_event_add(jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.admin_ai_chat_activity(uuid,int)', 'execute'), 'neither is callable from a browser');
delete from private.ai_chat_events;

-- ── streamed answers: delivery, how the stream ended, response times and token counts (20261205010000) ──
select pg_temp.expect(public.ai_chat_event_add('{"status":200,"delivery":"stream","stream_end":"complete","ttft_ms":900,"first_release_ms":2100,"input_tokens":3200,"output_tokens":410,"scope_ms":5,"context_ms":0,"knowledge_ms":0}'::jsonb)
  and public.ai_chat_event_add('{"status":200,"delivery":"hold","stream_end":"stopped_by_guard","guard":"stream_stopped","ttft_ms":1100,"output_tokens":600}'::jsonb), 'streamed and held replies are recorded');
select pg_temp.expect((select (delivery, stream_end, ttft_ms, first_release_ms, output_tokens)::text from private.ai_chat_events where delivery = 'stream') = '(stream,complete,900,2100,410)', 'with delivery, ending, timings and token counts');
select pg_temp.expect((select guard from private.ai_chat_events where delivery = 'hold') = 'stream_stopped', 'a stream stopped by the output check is recorded as such');
select pg_temp.expect(public.ai_chat_event_add('{"status":200,"delivery":"teletype","stream_end":"sort of","ttft_ms":"fast","output_tokens":-4,"first_release_ms":99999999}'::jsonb), 'junk timing values are accepted as a row...');
select pg_temp.expect((select delivery is null and stream_end is null and ttft_ms is null and output_tokens is null and first_release_ms is null from private.ai_chat_events order by id desc limit 1), '...but never stored');
select pg_temp.expect(public.admin_ai_chat_activity('d0000000-0000-0000-0000-0000000000f1', 24)->'streaming'->>'ttft_p50_ms' = '900'
  and public.admin_ai_chat_activity('d0000000-0000-0000-0000-0000000000f1', 24)->'streaming'->'delivery'->>'stream' = '1'
  and public.admin_ai_chat_activity('d0000000-0000-0000-0000-0000000000f1', 24)->'streaming'->'ends'->>'stopped_by_guard' = '1', 'the admin summary reports streaming, endings and time to first token');

-- ── alerts from real answers (20261206000000): an empty Anthropic balance must not go unnoticed ──
delete from private.ai_chat_events; delete from private.admin_alerts where rule like 'ai\_answer%';
select private.evaluate_alerts();
select pg_temp.expect(not exists (select 1 from private.admin_alerts where rule like 'ai\_answer%'), 'no AI answer alert without failed answers');
select public.ai_chat_event_add('{"status":502,"error":"insufficient_credits"}'::jsonb);
select private.evaluate_alerts();
select pg_temp.expect((select severity = 'critical' and message like '%out of credit%Claude Console%' and measured->>'error' = 'insufficient_credits' from private.admin_alerts where rule = 'ai_answers_blocked' and status <> 'resolved'),
  'one answer refused for credit opens a critical alert that names the fix');
select private.evaluate_alerts();
select pg_temp.expect((select count(*) from private.admin_alerts where rule = 'ai_answers_blocked' and status <> 'resolved') = 1, 're-checking does not duplicate it');
delete from private.ai_chat_events; delete from private.admin_alerts where rule like 'ai\_answer%';
select public.ai_chat_event_add('{"status":200}'::jsonb), public.ai_chat_event_add('{"status":200}'::jsonb), public.ai_chat_event_add('{"status":200}'::jsonb),
       public.ai_chat_event_add('{"status":502,"error":"ai_busy"}'::jsonb), public.ai_chat_event_add('{"status":502,"error":"bad_output"}'::jsonb);
select private.evaluate_alerts();
select pg_temp.expect((select severity = 'warning' and message = '2 of 5 assistant answers failed in the last hour' from private.admin_alerts where rule = 'ai_answer_failures'), '40% of answers failing raises a warning');
select pg_temp.expect(not exists (select 1 from private.admin_alerts where rule = 'ai_answers_blocked'), 'busy or malformed answers are not reported as a billing or key problem');
select pg_temp.expect((select string_agg(measured::text, '') from private.admin_alerts where rule like 'ai\_answer%') !~ '[a-z]{12,} [a-z]', 'alerts hold codes and counts only');
delete from private.admin_alerts where rule like 'ai\_answer%';
delete from private.ai_chat_events;
insert into public.documents (user_id, client_id, title, category, source, fields) values
  ('d0000000-0000-0000-0000-0000000000a1', 900201, 'Thyroid test – fictional lab (scanned)', 'Lab report', 'upload', '{}');
insert into public.document_pages (user_id, document_id, page, text, source, extractor)
  select 'd0000000-0000-0000-0000-0000000000a1', id, 1, 'THYROID PROFILE TSH 7.2 uIU/mL (0.4 - 4.0)', 'ocr', 'tesseract.js-5.1.1' from public.documents where client_id = 900201;
select private.index_document(id) from public.documents where client_id = 900201;
select pg_temp.expect((select verification from public.document_chunks c join public.documents d on d.id = c.document_id where d.client_id = 900201 and c.kind = 'page_text')
  = 'ai_extracted_unconfirmed', 'text-recognition page text is indexed as an unchecked machine reading, never as confirmed');
select pg_temp.expect((select context from public.document_chunks c join public.documents d on d.id = c.document_id where d.client_id = 900201 and c.kind = 'page_text') ~ 'text recognition, not yet checked',
  'and its context line says so');
do $$ begin
  begin insert into public.document_pages (user_id, document_id, page, text, source) select 'd0000000-0000-0000-0000-0000000000a1', id, 2, 'x', 'whatever' from public.documents where client_id = 900201;
    raise exception 'FAILED: an unknown page source was accepted';
  exception when check_violation then null; end;
end $$;
delete from public.documents where client_id = 900201;
-- scheduled jobs (20261211000000): without pg_cron nothing is scheduled; bad addresses are refused; no API role may run it
select pg_temp.expect((select private.schedule_jobs('https://app.example.test')->>'cron') = 'false', 'without pg_cron, schedule_jobs schedules nothing and says so');
do $$ begin
  begin perform private.schedule_jobs('http://example.test/api'); raise exception 'FAILED: a non-https address with a path was accepted';
  exception when raise_exception then if sqlerrm like 'FAILED%' then raise; end if; end;
end $$;
select pg_temp.expect(not has_function_privilege('anon', 'private.schedule_jobs(text)', 'execute') and not has_function_privilege('authenticated', 'private.schedule_jobs(text)', 'execute')
  and not has_function_privilege('service_role', 'private.schedule_jobs(text)', 'execute'), 'no API role can change the schedule');
-- row-security rules read the signed-in user once per query (20261211010000)
select pg_temp.expect(not exists (select 1 from pg_policies where schemaname in ('public','private','storage')
  and (coalesce(qual,'') || coalesce(with_check,'')) ~ '(?<!SELECT )auth\.(uid|jwt|role)\(\)'), 'every owner rule reads the user once per query');
select pg_temp.expect((select count(*) from pg_policies where schemaname = 'public' and (coalesce(qual,'') || coalesce(with_check,'')) ~ 'SELECT auth\.uid\(\)') >= 40, 'and the owner rules are all still there');
\echo 'data_ops tests: all passed'
