-- Doctine · Stage 4 pilot foundations (20261215000000_doctor_pilot.sql), run by run-db-tests.sh. Fictional people only.
\set ON_ERROR_STOP on
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: % (result: %)', what, coalesce(ok::text, 'null'); end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.raises(sql text, state text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then if sqlstate = state then raise notice 'ok: %', what; return; end if; raise exception 'FAILED: % (got %: %)', what, sqlstate, sqlerrm; end;
  raise exception 'FAILED: % (was allowed)', what;
end $$;

-- D1 verified doctor, D2 another verified doctor, AP an applicant; P patient, Q another patient; R reviewer.
insert into auth.users (id, email, email_confirmed_at) values
  ('f8000000-0000-0000-0000-0000000000d1', 'pilot.d1@example.test', now()), ('f8000000-0000-0000-0000-0000000000d2', 'pilot.d2@example.test', now()),
  ('f8000000-0000-0000-0000-0000000000d3', 'pilot.ap@example.test', now()), ('f8000000-0000-0000-0000-0000000000a1', 'pilot.p@example.test', now()),
  ('f8000000-0000-0000-0000-0000000000a2', 'pilot.q@example.test', now()), ('f8000000-0000-0000-0000-0000000000c1', 'pilot.r@example.test', now()) on conflict do nothing;
insert into private.practitioners (user_id, status, full_name, registration_number, registration_council, registration_year, qualifications, specialties, languages, verified_at, expires_at, verification_checks) values
  ('f8000000-0000-0000-0000-0000000000d1', 'VERIFIED', 'Synthetic Pilot Doctor One', 'SYN-P1', 'Delhi Medical Council', 2012, '[]', '{General physician}', '{English}', now(), now() + interval '12 months', '{"checks":{"identity":"verified","registration":"verified","qualification":"verified","specialty":"self_declared","contact":"verified"}}'),
  ('f8000000-0000-0000-0000-0000000000d2', 'VERIFIED', 'Synthetic Pilot Doctor Two', 'SYN-P2', 'Delhi Medical Council', 2013, '[]', '{}', '{}', now(), now() + interval '12 months', '{"checks":{"identity":"verified","registration":"verified","qualification":"verified","specialty":"self_declared","contact":"verified"}}'),
  ('f8000000-0000-0000-0000-0000000000d3', 'DOCUMENTS_SUBMITTED', 'Synthetic Pilot Applicant', 'SYN-P3', 'Delhi Medical Council', 2014, '[{"degree":"MBBS","institution":"Synthetic College","year":2013}]', '{General physician}', '{English}', null, null, null);
update private.practitioners set declaration_at = now() where user_id = 'f8000000-0000-0000-0000-0000000000d3';
insert into private.practitioner_documents (user_id, kind, storage_path, file_name, mime, size_bytes, sha256)
select 'f8000000-0000-0000-0000-0000000000d3', k, 'f8000000-0000-0000-0000-0000000000d3/' || k || '.pdf', k || '.pdf', 'application/pdf', 10, repeat('a', 64)
from unnest(array['registration_certificate', 'degree_certificate', 'photo_id']) k;
insert into private.admin_members (user_id, role, status, permissions) values ('f8000000-0000-0000-0000-0000000000c1', 'co_founder', 'active', array['doctors.view', 'doctors.verify']) on conflict (user_id) do nothing;
insert into public.health_records (id, user_id, client_id, kind, title, category, certainty) values ('f8000000-0000-0000-0000-00000000ec01', 'f8000000-0000-0000-0000-0000000000a1', 1, 'allergy', 'Synthetic penicillin', 'medication', 'confirmed');
insert into public.health_records (id, user_id, client_id, kind, title, category, certainty) values ('f8000000-0000-0000-0000-00000000ec0a', 'f8000000-0000-0000-0000-0000000000a2', 1, 'allergy', 'Q private allergy', 'food', 'confirmed');
insert into public.medicines (id, user_id, client_id, name, dose, start_date, status) values ('f8000000-0000-0000-0000-00000000ed01', 'f8000000-0000-0000-0000-0000000000a1', 1, 'Synthetic metformin 500', '1 tablet twice daily', current_date - 200, 'active');
insert into public.documents (id, user_id, client_id, title, category, document_date, source, fields, page_count) values
  ('f8000000-0000-0000-0000-00000000d002', 'f8000000-0000-0000-0000-0000000000a1', 1, 'Synthetic lab report (scan)', 'Lab report', current_date - 20, 'scan', '{}', 1),
  ('f8000000-0000-0000-0000-00000000d0a1', 'f8000000-0000-0000-0000-0000000000a2', 1, 'Synthetic report of Q', 'Lab report', current_date - 5, 'manual', '{}', 1);
insert into public.lab_results (id, user_id, document_id, test, value, unit, reference_range, origin) values
  ('f8000000-0000-0000-0000-00000000ab01', 'f8000000-0000-0000-0000-0000000000a1', 'f8000000-0000-0000-0000-00000000d002', 'HbA1c', '8.1', '%', '4.0-5.6', 'ai_extracted'),
  ('f8000000-0000-0000-0000-00000000ab0a', 'f8000000-0000-0000-0000-0000000000a2', 'f8000000-0000-0000-0000-00000000d0a1', 'TSH', '2.1', 'mIU/L', null, 'user_entered');
-- shares: S1 P→D1 labs+medicines (no allergies, AI allowed); S2 P→D2 labs only; SQ Q→D1 allergies
insert into private.record_shares (id, patient_id, practitioner_id, scopes, purpose, expires_at, include_ai_summary) values
  ('f8000000-0000-0000-0000-0000000005a1', 'f8000000-0000-0000-0000-0000000000a1', 'f8000000-0000-0000-0000-0000000000d1', '{labs,medicines}', 'consultation', now() + interval '7 days', true),
  ('f8000000-0000-0000-0000-0000000005a2', 'f8000000-0000-0000-0000-0000000000a1', 'f8000000-0000-0000-0000-0000000000d2', '{labs}', 'second_opinion', now() + interval '7 days', false),
  ('f8000000-0000-0000-0000-0000000005b1', 'f8000000-0000-0000-0000-0000000000a2', 'f8000000-0000-0000-0000-0000000000d1', '{allergies}', 'consultation', now() + interval '7 days', false);

\set P '''f8000000-0000-0000-0000-0000000000a1'''
\set Q '''f8000000-0000-0000-0000-0000000000a2'''
\set D1 '''f8000000-0000-0000-0000-0000000000d1'''
\set D2 '''f8000000-0000-0000-0000-0000000000d2'''
\set AP '''f8000000-0000-0000-0000-0000000000d3'''
\set R '''f8000000-0000-0000-0000-0000000000c1'''
\set S1 '''f8000000-0000-0000-0000-0000000005a1'''
\set S2 '''f8000000-0000-0000-0000-0000000005a2'''
\set SQ '''f8000000-0000-0000-0000-0000000005b1'''

-- grants and switches
select pg_temp.expect(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute') and has_function_privilege('service_role', f, 'execute'), 'browsers can''t call ' || f || '; the server can')
from unnest(array['public.brief_annotations(uuid, uuid)', 'public.brief_fact_review(uuid, uuid, jsonb)', 'public.brief_clarify(uuid, uuid, jsonb)', 'public.clinician_note_save(uuid, uuid, jsonb)',
  'public.clinician_notes_mine(uuid)', 'public.brief_ai_feedback_add(uuid, uuid, jsonb)', 'public.patient_clinician_items(uuid)', 'public.patient_clarification_answer(uuid, uuid, text)',
  'public.consultation_request_create(uuid, uuid, jsonb)', 'public.consultation_move(uuid, uuid, text, jsonb)']) f;
select pg_temp.expect(not has_table_privilege('authenticated', t, 'select') and not has_table_privilege('anon', t, 'select'), 'browsers can''t read ' || t)
from unnest(array['private.brief_fact_reviews', 'private.clarification_requests', 'private.clinician_notes', 'private.clinician_note_versions', 'private.brief_ai_feedback', 'private.consultation_requests', 'private.consultation_events']) t;
select pg_temp.expect((select enabled = false from private.feature_flags where key = 'consultation_requests'), 'the consultation_requests switch exists and is off');

-- the INFO_REQUIRED state
select pg_temp.raises($$select public.admin_practitioner_transition('f8000000-0000-0000-0000-0000000000c1', 'f8000000-0000-0000-0000-0000000000d3', 'INFO_REQUIRED', 'short', null, 'x1')$$, '22023', 'asking for more information needs a reason the doctor can act on');
select pg_temp.expect((public.admin_practitioner_transition(:R, :AP, 'INFO_REQUIRED', 'Please upload a clearer registration certificate', null, 'x2'))->>'status' = 'INFO_REQUIRED', 'a reviewer asks for additional information');
select pg_temp.expect((public.practitioner_get(:AP))->>'editable' = 'true' and (public.practitioner_get(:AP))->>'status_reason' ~ 'clearer', 'the doctor can edit, and sees what was asked');
select pg_temp.expect((public.practitioner_submit(:AP))->>'status' = 'DOCUMENTS_SUBMITTED', 'the doctor resubmits');
select pg_temp.expect((select string_agg(from_status || '>' || to_status || ':' || by_kind, ',' order by id) from private.practitioner_events where user_id = :AP) = 'DOCUMENTS_SUBMITTED>INFO_REQUIRED:staff,INFO_REQUIRED>DOCUMENTS_SUBMITTED:doctor', 'both steps are in the history: ' || coalesce((select string_agg(from_status || '>' || to_status || ':' || by_kind, ',' order by id) from private.practitioner_events where user_id = :AP), 'none'));

-- fact reviews: only items within the share; the original record never changes
select pg_temp.expect(jsonb_array_length((public.brief_fact_review(:D1, :S1, '{"kind":"lab","id":"f8000000-0000-0000-0000-00000000ab01","action":"reviewed"}'))->'reviews') = 1, 'the doctor marks a lab value reviewed');
select pg_temp.expect((public.brief_fact_review(:D1, :S1, '{"kind":"lab","id":"f8000000-0000-0000-0000-00000000ab01","action":"correction","correction":"Lab printed 8.1; repeat value 7.9 seen on patient''s paper copy"}'))->'reviews'->1->>'action' = 'correction', 'the doctor records a clinician correction');
select pg_temp.expect((select value = '8.1' and origin = 'ai_extracted' from public.lab_results where id = 'f8000000-0000-0000-0000-00000000ab01'), 'the original value and its provenance are unchanged');
select pg_temp.raises($$select public.brief_fact_review('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005a1', '{"kind":"lab","id":"f8000000-0000-0000-0000-00000000ab01","action":"correction"}')$$, '22023', 'a correction needs its text');
select pg_temp.raises($$select public.brief_fact_review('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005a1', '{"kind":"record","id":"f8000000-0000-0000-0000-00000000ec01","action":"reviewed"}')$$, '42501', 'an allergy that wasn''t shared can''t be reviewed');
select pg_temp.raises($$select public.brief_fact_review('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005a1', '{"kind":"lab","id":"f8000000-0000-0000-0000-00000000ab0a","action":"reviewed"}')$$, '42501', 'another patient''s value can''t be reviewed through this share');
select pg_temp.raises($$select public.brief_fact_review('f8000000-0000-0000-0000-0000000000d2', 'f8000000-0000-0000-0000-0000000005a1', '{"kind":"lab","id":"f8000000-0000-0000-0000-00000000ab01","action":"reviewed"}')$$, 'P0002', 'another doctor can''t act on this share');
select pg_temp.raises($$select public.brief_fact_review('f8000000-0000-0000-0000-0000000000d3', 'f8000000-0000-0000-0000-0000000005a1', '{"kind":"lab","id":"f8000000-0000-0000-0000-00000000ab01","action":"reviewed"}')$$, 'P0002', 'an applicant can''t act on any share');
select pg_temp.raises($$select public.brief_fact_review('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005a1', '{"kind":"lab","id":"f8000000-0000-0000-0000-00000000ab01","action":"diagnosed"}')$$, '22023', 'only reviewed, confirmed or correction');

-- clarification requests
select pg_temp.expect((public.brief_clarify(:D1, :S1, '{"kind":"lab","id":"f8000000-0000-0000-0000-00000000ab01","question":"Was this HbA1c taken while fasting, and do you have the original report?"}'))->'clarifications'->0->>'status' = 'open', 'the doctor asks about one value');
select pg_temp.expect((public.brief_clarify(:D1, :S1, '{"question":"Any other medicines not listed here?"}'))->'clarifications'->1->>'kind' is null, 'or asks a general question');
select pg_temp.raises($$select public.brief_clarify('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005a1', '{"kind":"record","id":"f8000000-0000-0000-0000-00000000ec0a","question":"About this allergy?"}')$$, '42501', 'a question can''t point at another patient''s record');
select pg_temp.raises($$select public.brief_clarify('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005a1', '{"question":"Hi"}')$$, '22023', 'a question needs some substance');
select pg_temp.expect(jsonb_array_length((public.patient_clinician_items(:P))->'questions') = 2 and (public.patient_clinician_items(:P))->'questions'->0->>'doctor' = 'Synthetic Pilot Doctor One', 'the patient sees both questions and who asked');
select pg_temp.expect(jsonb_array_length((public.patient_clinician_items(:Q))->'questions') = 0, 'another patient sees none of them');
select pg_temp.raises(format('select public.patient_clarification_answer(%L, %L, %L)', 'f8000000-0000-0000-0000-0000000000a2', (select id from private.clarification_requests where share_id = 'f8000000-0000-0000-0000-0000000005a1' order by created_at limit 1), 'I answer for P'), 'P0002', 'another patient can''t answer');
select pg_temp.expect((public.patient_clarification_answer(:P, (select id from private.clarification_requests where share_id = :S1 order by created_at limit 1), 'Yes, fasting. I have the paper report.'))->'questions'->1->>'status' = 'answered', 'the patient answers');
select pg_temp.expect((public.brief_annotations(:D1, :S1))->'clarifications'->0->>'answer' ~ 'fasting', 'the doctor sees the answer');
select pg_temp.raises(format('select public.patient_clarification_answer(%L, %L, %L)', 'f8000000-0000-0000-0000-0000000000a1', (select id from private.clarification_requests where share_id = 'f8000000-0000-0000-0000-0000000005a1' order by created_at limit 1), 'changing my answer'), '22023', 'an answered question is closed');
select pg_temp.expect((public.brief_clarify(:D1, :S1, jsonb_build_object('action', 'withdraw', 'id', (select id from private.clarification_requests where share_id = :S1 order by created_at desc limit 1))))->'clarifications'->1->>'status' = 'withdrawn', 'the doctor withdraws an open question');
select pg_temp.expect(jsonb_array_length((public.patient_clinician_items(:P))->'questions') = 1, 'a withdrawn question disappears from the patient''s list');
select pg_temp.raises($$update private.clarification_requests set question = 'rewritten'$$, '42501', 'a question can''t be rewritten after it was asked');
select pg_temp.raises($$delete from private.clarification_requests$$, '42501', 'questions are kept');

-- clinician notes: versions, never overwritten
select pg_temp.expect((public.clinician_note_save(:D1, :S1, '{"body":"Synthetic review: HbA1c above the report''s range; asked patient about fasting."}'))->'notes'->0->>'version' = '1', 'the doctor writes a review note');
select pg_temp.expect((public.clinician_note_save(:D1, :S1, jsonb_build_object('id', (select id from private.clinician_notes where share_id = :S1), 'body', 'Synthetic review, edited: patient confirmed fasting.')))->'notes'->0->>'version' = '2', 'an edit is a new version');
select pg_temp.expect((select count(*) = 2 and bool_or(version = 1 and body ~ 'asked patient about fasting') and bool_or(version = 2 and body ~ 'patient confirmed fasting') from private.clinician_note_versions v join private.clinician_notes n on n.id = v.note_id where n.share_id = :S1), 'the earlier version is kept word for word');
select pg_temp.expect((public.clinician_note_save(:D1, :S1, jsonb_build_object('id', (select id from private.clinician_notes where share_id = :S1), 'body', 'Synthetic review, edited: patient confirmed fasting.')))->'notes'->0->>'version' = '2', 'saving the same text adds no version');
select pg_temp.raises($$update private.clinician_note_versions set body = 'silently changed'$$, '42501', 'a version can''t be changed');
select pg_temp.raises($$delete from private.clinician_note_versions$$, '42501', 'a version can''t be deleted');
select pg_temp.raises(format('select public.clinician_note_save(%L, %L, %L)', 'f8000000-0000-0000-0000-0000000000d2', 'f8000000-0000-0000-0000-0000000005a2', jsonb_build_object('id', (select id from private.clinician_notes where share_id = 'f8000000-0000-0000-0000-0000000005a1'), 'body', 'hijack')), 'P0002', 'another doctor can''t add to this note, even through their own share with the same patient');
select pg_temp.expect((public.patient_clinician_items(:P))->'notes'->0->>'body' ~ 'patient confirmed fasting' and (public.patient_clinician_items(:P))->'notes'->0->>'doctor' = 'Synthetic Pilot Doctor One', 'the patient sees the latest version and who wrote it');

-- AI feedback: only where the patient allowed the AI overview; categories only
select pg_temp.expect((public.brief_ai_feedback_add(:D1, :S1, '{"index":0,"category":"wrong_source","fact_ids":["l1","l2"],"comment":"Cites the older report"}'))->>'ok' = 'true', 'the doctor rates an AI statement');
select pg_temp.expect((select category = 'wrong_source' and fact_ids = '{l1,l2}' from private.brief_ai_feedback where share_id = :S1), 'the rating is stored as a category with fact ids, not the statement text');
select pg_temp.raises($$select public.brief_ai_feedback_add('f8000000-0000-0000-0000-0000000000d2', 'f8000000-0000-0000-0000-0000000005a2', '{"index":0,"category":"correct"}')$$, '42501', 'no AI feedback where the patient didn''t allow an AI overview');
select pg_temp.raises($$select public.brief_ai_feedback_add('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005a1', '{"index":0,"category":"great"}')$$, '22023', 'only the defined categories');

-- the patient's access log shows each action
select pg_temp.expect((select string_agg(distinct scope, ',' order by scope) from private.record_access_log where share_id = :S1) = 'clarify,note,review', 'reviews, questions and notes are in the patient''s access log');

-- consultation requests: a separate state machine; the doctor decides
select pg_temp.expect((public.consultation_request_create(:P, :S1, '{"reason":"Synthetic: follow-up on HbA1c","mode":"video"}'))->>'status' = 'REQUESTED', 'the patient requests a consultation with the doctor they share with');
select pg_temp.raises($$select public.consultation_request_create('f8000000-0000-0000-0000-0000000000a1', 'f8000000-0000-0000-0000-0000000005a1', '{"reason":"another one please"}')$$, '22023', 'one open request per share');
select pg_temp.raises($$select public.consultation_request_create('f8000000-0000-0000-0000-0000000000a2', 'f8000000-0000-0000-0000-0000000005a1', '{"reason":"not my share at all"}')$$, 'P0002', 'only the share''s patient can request');
create temp table cr as select id from private.consultation_requests where share_id = 'f8000000-0000-0000-0000-0000000005a1';
select pg_temp.raises(format('select public.consultation_move(%L, %L, %L, %L)', 'f8000000-0000-0000-0000-0000000000a1', (select id from cr), 'ACCEPTED', '{}'), '22023', 'a patient can''t accept their own request');
select pg_temp.raises(format('select public.consultation_move(%L, %L, %L, %L)', 'f8000000-0000-0000-0000-0000000000d2', (select id from cr), 'UNDER_REVIEW', '{}'), 'P0002', 'another doctor can''t touch it');
select pg_temp.raises(format('select public.consultation_move(%L, %L, %L, %L)', 'f8000000-0000-0000-0000-0000000000d1', (select id from cr), 'ACCEPTED', '{}'), '22023', 'the doctor reviews before accepting');
select pg_temp.expect((public.consultation_move(:D1, (select id from cr), 'UNDER_REVIEW', '{}'))->>'status' = 'UNDER_REVIEW', 'the doctor reviews the request');
select pg_temp.raises(format('select public.consultation_move(%L, %L, %L, %L)', 'f8000000-0000-0000-0000-0000000000d1', (select id from cr), 'REFERRED_IN_PERSON', '{}'), '22023', 'referring for in-person care needs a reason for the patient');
select pg_temp.expect((public.consultation_move(:D1, (select id from cr), 'ACCEPTED', '{}'))->>'status' = 'ACCEPTED', 'the doctor accepts');
select pg_temp.raises(format('select public.consultation_move(%L, %L, %L, %L)', 'f8000000-0000-0000-0000-0000000000a1', (select id from cr), 'MODE_AGREED', '{"mode":"phone-ish"}'), '22023', 'the mode is text, audio or video');
select pg_temp.expect((public.consultation_move(:P, (select id from cr), 'MODE_AGREED', '{"mode":"video"}'))->>'status' = 'MODE_AGREED', 'the patient agrees the mode the doctor accepted');
select pg_temp.expect((public.consultation_move(:D1, (select id from cr), 'REFERRED_IN_PERSON', '{"note":"Needs an examination in person"}'))->>'status' = 'REFERRED_IN_PERSON', 'the doctor can refer for in-person care at any point before completion');
select pg_temp.expect((select string_agg(to_status, ',' order by id) from private.consultation_events where request_id = (select id from cr)) = 'REQUESTED,UNDER_REVIEW,ACCEPTED,MODE_AGREED,REFERRED_IN_PERSON', 'every step is in the request''s history');
select pg_temp.raises($$update private.consultation_events set note = 'x'$$, '42501', 'that history can''t be changed');

-- revocation: everything stops on the next request
update private.record_shares set revoked_at = now() where id = :S1;
select pg_temp.raises($$select public.brief_annotations('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005a1')$$, 'P0002', 'after revocation: no annotations');
select pg_temp.raises($$select public.brief_clarify('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005a1', '{"question":"One more question please"}')$$, 'P0002', 'after revocation: no new questions');
select pg_temp.raises(format('select public.clinician_note_save(%L, %L, %L)', 'f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005a1', jsonb_build_object('body', 'late note')), 'P0002', 'after revocation: no new notes');
select pg_temp.expect((public.clinician_notes_mine(:D1))->0->>'share_active' = 'false' and (public.clinician_notes_mine(:D1))->0->'notes'->0->>'version' = '2', 'the doctor keeps read access to their own notes (their clinical record), marked as ended');
select pg_temp.expect(not (public.clinician_notes_mine(:D1))::text ~ 'HbA1c 8.1|Synthetic metformin', 'that list holds the doctor''s own words only, not the patient''s records');

-- suspension: the doctor can do nothing on any share
select private.practitioner_move(:D1, 'VERIFIED', 'SUSPENDED', 'staff', null, 'Synthetic suspension for the test', null);
select pg_temp.raises($$select public.brief_annotations('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005b1')$$, 'P0002', 'a suspended doctor gets nothing, even on another active share');
select pg_temp.raises($$select public.brief_fact_review('f8000000-0000-0000-0000-0000000000d1', 'f8000000-0000-0000-0000-0000000005b1', '{"kind":"record","id":"f8000000-0000-0000-0000-00000000ec0a","action":"reviewed"}')$$, 'P0002', 'a suspended doctor can''t review');
select pg_temp.raises($$select public.clinician_notes_mine('f8000000-0000-0000-0000-0000000000d1')$$, 'P0002', 'a suspended doctor can''t read even their own notes about patients');
select pg_temp.raises($$select public.admin_practitioner_transition('f8000000-0000-0000-0000-0000000000c1', 'f8000000-0000-0000-0000-0000000000d1', 'VERIFIED', 'short', null, 'x9')$$, '22023', 'reinstating needs a reason');
select pg_temp.expect((public.admin_practitioner_transition(:R, :D1, 'VERIFIED', 'Synthetic reinstatement after review', null, 'x10'))->>'status' = 'VERIFIED' and (select verification_checks is not null from private.practitioners where user_id = :D1), 'reinstatement keeps the recorded checks');
select private.practitioner_move(:D2, 'VERIFIED', 'EXPIRED_REQUIRES_REVERIFICATION', 'staff', null, 'Synthetic lapse for the test', null);
select pg_temp.expect((select verification_checks is null and not specialty_verified from private.practitioners where user_id = :D2), 'a lapse clears the recorded checks: re-verification starts afresh');

-- deleting the patient removes everything about them
delete from auth.users where id = :P;
select pg_temp.expect((select count(*) from private.clarification_requests where patient_id = :P) + (select count(*) from private.clinician_notes where patient_id = :P) + (select count(*) from private.brief_fact_reviews where patient_id = :P)
  + (select count(*) from private.brief_ai_feedback where patient_id = :P) + (select count(*) from private.consultation_requests where patient_id = :P) = 0, 'deleting the patient''s account removes their questions, notes, reviews, feedback and requests');

select 'doctor_pilot PASSED';
