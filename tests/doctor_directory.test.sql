-- Doctine · the doctor directory (20261214000000_doctor_directory.sql), run by run-db-tests.sh. Fictional people only.
\set ON_ERROR_STOP on
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: % (result: %)', what, coalesce(ok::text, 'null'); end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.raises(sql text, state text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then if sqlstate = state then raise notice 'ok: %', what; return; end if; raise exception 'FAILED: % (got %: %)', what, sqlstate, sqlerrm; end;
  raise exception 'FAILED: % (was allowed)', what;
end $$;

-- Doctors: L1 "Asha" and L2 "Bina" verified (will list), V3 verified but never lists, A4 an applicant, X5 verified and
-- later suspended, Y6 verified and later lapsed. Patients: P, and Z who is also doctor L2's own account (never sees self).
insert into auth.users (id, email, email_confirmed_at) values
  ('f7000000-0000-0000-0000-0000000000c1', 'dir.l1@example.test', now()), ('f7000000-0000-0000-0000-0000000000c2', 'dir.l2@example.test', now()),
  ('f7000000-0000-0000-0000-0000000000c3', 'dir.v3@example.test', now()), ('f7000000-0000-0000-0000-0000000000c4', 'dir.a4@example.test', now()),
  ('f7000000-0000-0000-0000-0000000000c5', 'dir.x5@example.test', now()), ('f7000000-0000-0000-0000-0000000000c6', 'dir.y6@example.test', now()),
  ('f7000000-0000-0000-0000-0000000000a1', 'dir.patient@example.test', now()) on conflict do nothing;
insert into private.practitioners (user_id, status, full_name, registration_number, registration_council, registration_year, qualifications, specialties, languages, consultation_modes, experience_years, bio, verified_at, expires_at) values
  ('f7000000-0000-0000-0000-0000000000c2', 'VERIFIED', 'Synthetic Bina Rao', 'SYN-L2', 'Karnataka Medical Council', 2010, '[{"degree":"MBBS","institution":"Synthetic College","year":2009},{"degree":"MD","institution":"Synthetic Institute","year":2013}]', '{Paediatrics}', '{English,Kannada}', '{video}', 12, 'Synthetic profile.', now(), now() + interval '12 months'),
  ('f7000000-0000-0000-0000-0000000000c1', 'VERIFIED', 'Synthetic Asha Menon', 'SYN-L1', 'Delhi Medical Council', 2012, '[{"degree":"MBBS","institution":"Synthetic College","year":2011}]', '{General physician,Diabetology}', '{English,Hindi}', '{text}', 8, 'Synthetic profile, 100% fictional.', now(), now() + interval '12 months'),
  ('f7000000-0000-0000-0000-0000000000c3', 'VERIFIED', 'Synthetic Never Listed', 'SYN-V3', 'Delhi Medical Council', 2013, '[]', '{General physician}', '{English}', '{}', 3, null, now(), now() + interval '12 months'),
  ('f7000000-0000-0000-0000-0000000000c4', 'DOCUMENTS_SUBMITTED', 'Synthetic Applicant', 'SYN-A4', 'Delhi Medical Council', 2016, '[]', '{General physician}', '{English}', '{}', 1, null, null, null),
  ('f7000000-0000-0000-0000-0000000000c5', 'VERIFIED', 'Synthetic Later Suspended', 'SYN-X5', 'Delhi Medical Council', 2014, '[]', '{General physician}', '{English}', '{}', 5, null, now(), now() + interval '12 months'),
  ('f7000000-0000-0000-0000-0000000000c6', 'VERIFIED', 'Synthetic Later Lapsed', 'SYN-Y6', 'Delhi Medical Council', 2015, '[]', '{General physician}', '{English}', '{}', 6, null, now(), now() + interval '12 months');
update private.practitioners set share_code = 'ABCDEFGH23' where user_id = 'f7000000-0000-0000-0000-0000000000c3';
-- every verified fixture doctor was verified with all five checks (20261215000000_doctor_pilot); the specialty of L2 was checked
update private.practitioners set verification_checks = '{"checks":{"identity":"verified","registration":"verified","qualification":"verified","specialty":"self_declared","contact":"verified"}}'
 where status = 'VERIFIED' and user_id::text like 'f7000000-%';
update private.practitioners set specialty_verified = true, verification_checks = jsonb_set(verification_checks, '{checks,specialty}', '"verified"') where user_id = 'f7000000-0000-0000-0000-0000000000c2';
-- W8: verified before the five checks existed (no qualification or contact check recorded)
insert into auth.users (id, email, email_confirmed_at) values ('f7000000-0000-0000-0000-0000000000c8', 'dir.w8@example.test', now()) on conflict do nothing;
insert into private.practitioners (user_id, status, full_name, registration_number, registration_council, registration_year, qualifications, specialties, languages, verified_at, expires_at, verification_checks) values
  ('f7000000-0000-0000-0000-0000000000c8', 'VERIFIED', 'Synthetic Without Checks', 'SYN-W8', 'Delhi Medical Council', 2012, '[]', '{General physician}', '{English}', now(), now() + interval '12 months',
   '{"checks":{"identity":"verified","registration":"verified"}}');

\set P '''f7000000-0000-0000-0000-0000000000a1'''
\set L1 '''f7000000-0000-0000-0000-0000000000c1'''
\set L2 '''f7000000-0000-0000-0000-0000000000c2'''
\set V3 '''f7000000-0000-0000-0000-0000000000c3'''
\set A4 '''f7000000-0000-0000-0000-0000000000c4'''
\set X5 '''f7000000-0000-0000-0000-0000000000c5'''
\set Y6 '''f7000000-0000-0000-0000-0000000000c6'''

-- switch and grants
select pg_temp.expect((select enabled = false from private.feature_flags where key = 'doctor_directory'), 'the doctor_directory switch exists and is off');
select pg_temp.expect(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute') and has_function_privilege('service_role', f, 'execute'),
  'browsers can''t call ' || f || '; the server can')
from unnest(array['public.practitioner_listing(uuid)', 'public.practitioner_set_listing(uuid, jsonb)', 'public.directory_search(uuid, jsonb)', 'public.directory_doctor(uuid, uuid)', 'public.share_create(uuid, text, jsonb)']) f;
select pg_temp.expect(not has_table_privilege('authenticated', 'private.practitioner_listing_events', 'select') and not has_table_privilege('anon', 'private.practitioner_listing_events', 'select'), 'browsers can''t read the listing history');

-- nobody is listed by default
select pg_temp.expect((select count(*) from private.practitioners where listed) = 0, 'existing and new doctors are not listed');
select pg_temp.expect((public.directory_search(:P, '{}'))->>'total' = '0', 'an empty directory returns nothing');
select pg_temp.expect((select count(distinct directory_id) = count(*) from private.practitioners), 'every doctor has a distinct directory id');

-- the doctor's own choice
select pg_temp.expect((public.practitioner_listing('f7000000-0000-0000-0000-0000000000c8'))->>'can_list' = 'false' and (public.practitioner_listing('f7000000-0000-0000-0000-0000000000c8'))->>'why_not' = 'checks', 'a doctor verified without the qualification and contact checks can''t list (TPG 5.2)');
select pg_temp.raises($$select public.practitioner_set_listing('f7000000-0000-0000-0000-0000000000c8', '{"listed":true,"confirm":true}')$$, '22023', '…and is refused if they try');
update private.practitioners set listed = true where user_id = 'f7000000-0000-0000-0000-0000000000c8';
select pg_temp.expect(not (public.directory_search('f7000000-0000-0000-0000-0000000000a1', '{}'))::text ~ 'Without Checks', 'even if marked listed directly, they never appear in the directory');
update private.practitioners set listed = false where user_id = 'f7000000-0000-0000-0000-0000000000c8';
select pg_temp.raises($$select public.practitioner_set_listing('f7000000-0000-0000-0000-0000000000c4', '{"listed":true,"confirm":true}')$$, '22023', 'an applicant can''t be listed');
select pg_temp.raises($$select public.practitioner_set_listing('f7000000-0000-0000-0000-0000000000c1', '{"listed":true}')$$, '22023', 'listing needs an explicit confirmation');
select pg_temp.raises($$select public.practitioner_set_listing('f7000000-0000-0000-0000-0000000000c1', '{"confirm":true}')$$, '22023', 'listing needs a yes or no');
select pg_temp.raises($$select public.practitioner_set_listing('f7000000-0000-0000-0000-0000000000c1', '{"listed":true,"confirm":true,"city":"<script>x</script>"}')$$, '22023', 'a city with markup is refused');
select pg_temp.raises($$select public.practitioner_set_listing('f7000000-0000-0000-0000-0000000000c1', '{"listed":true,"confirm":true,"city":"Delhi1"}')$$, '22023', 'a city with digits is refused');
select pg_temp.expect((select not listed from private.practitioners where user_id = :L1), 'a refused request lists nobody');
select pg_temp.expect((public.practitioner_listing(:L1))->>'can_list' = 'true' and (public.practitioner_listing(:L1))->>'listed' = 'false', 'a verified doctor can list, and isn''t listed yet');
select pg_temp.expect((public.practitioner_listing(:A4))->>'can_list' = 'false', 'an applicant can''t list');
select pg_temp.expect((public.practitioner_set_listing(:L1, '{"listed":true,"confirm":true,"city":"  New   Delhi "}'))->>'listed' = 'true', 'a verified doctor lists themselves');
select pg_temp.expect((select practice_city = 'New Delhi' and listed_at is not null from private.practitioners where user_id = :L1), 'the city is tidied and the listing time recorded');
select pg_temp.expect((select count(*) = 1 from private.practitioner_listing_events where user_id = :L1 and listed and by_kind = 'doctor'), 'the listing is recorded in the history');
select pg_temp.expect((public.practitioner_set_listing(:L1, '{"listed":true,"confirm":true,"city":"New Delhi"}'))->>'listed' = 'true'
  and (select count(*) = 1 from private.practitioner_listing_events where user_id = :L1), 'saving the same listing again adds no history');
select pg_temp.expect((public.practitioner_set_listing(:L2, '{"listed":true,"confirm":true,"city":"Bengaluru"}'))->>'listed' = 'true', 'a second doctor lists themselves');
select pg_temp.expect(((public.practitioner_listing(:L1))->'preview') ? 'registration_number' and not ((public.practitioner_listing(:L1))->'preview') ? 'id', 'the doctor sees a preview of their card');
select pg_temp.expect((select count(*) from private.practitioner_listing_events where user_id = :L2) = 1, 'each doctor''s history is their own');

-- the patient's search
select pg_temp.expect((public.directory_search(:P, '{}'))->>'total' = '2', 'the patient sees the two listed doctors only');
select pg_temp.expect((select string_agg(d->>'name', ',' order by ord) from jsonb_array_elements((public.directory_search(:P, '{}'))->'doctors') with ordinality x(d, ord)) = 'Synthetic Asha Menon,Synthetic Bina Rao', 'alphabetical by name, not ranked');
select pg_temp.expect(not (public.directory_search(:P, '{}'))::text ~ 'SYN-V3|SYN-A4|Never Listed|Applicant', 'an unlisted verified doctor and an applicant are not shown');
select pg_temp.expect((select bool_and(not (d ? 'user_id') and not (d ? 'email') and not (d ? 'consultation_modes') and not (d ? 'share_code') and d ? 'registration_number' and d ? 'registration_council' and d ? 'verified_until')
  from jsonb_array_elements((public.directory_search(:P, '{}'))->'doctors') d), 'cards show registration details and never the account id, email, code or consultation modes');
select pg_temp.expect(not (public.directory_search(:P, '{}'))::text ~ 'f7000000-0000-0000-0000-0000000000c', 'no account id appears anywhere in the result');
select pg_temp.expect((public.directory_search(:P, '{}'))->'doctors'->1->>'specialty_verified' = 'true' and (public.directory_search(:P, '{}'))->'doctors'->0->>'specialty_verified' = 'false' and (public.directory_search(:P, '{}'))->'doctors'->0->>'consultations' = 'false', 'each card says whether the specialty was checked, and that consultations are not offered');
select pg_temp.expect((public.directory_search(:P, '{"specialty":"Paediatrics"}'))->'doctors'->0->>'name' = 'Synthetic Bina Rao' and (public.directory_search(:P, '{"specialty":"Paediatrics"}'))->>'total' = '1', 'filter by specialty');
select pg_temp.expect((public.directory_search(:P, '{"language":"Hindi"}'))->>'total' = '1' and (public.directory_search(:P, '{"language":"Hindi"}'))->'doctors'->0->>'name' = 'Synthetic Asha Menon', 'filter by language');
select pg_temp.expect((public.directory_search(:P, '{"city":"delhi"}'))->>'total' = '1', 'filter by city, ignoring case');
select pg_temp.expect((public.directory_search(:P, '{"q":"bina"}'))->>'total' = '1', 'search by name');
select pg_temp.expect((public.directory_search(:P, '{"q":"%"}'))->>'total' = '0' and (public.directory_search(:P, '{"q":"_"}'))->>'total' = '0', 'wildcards are taken literally');
select pg_temp.expect((public.directory_search(:P, '{"specialty":"Paediatrics","language":"Hindi"}'))->>'total' = '0', 'filters combine');
select pg_temp.expect((public.directory_search(:P, '{}'))->'specialties' = '["Diabetology", "General physician", "Paediatrics"]'::jsonb, 'the specialty choices come from listed doctors only');
select pg_temp.raises($$select public.directory_search('f7000000-0000-0000-0000-0000000000a1', jsonb_build_object('q', repeat('a', 81)))$$, '22023', 'an over-long search is refused');
select pg_temp.expect((public.directory_search(:P, '{"offset":1}'))->'doctors'->0->>'name' = 'Synthetic Bina Rao' and (public.directory_search(:P, '{"offset":5000}'))->>'offset' = '1000', 'paging, with a cap');
select pg_temp.expect((public.directory_search(:L2, '{}'))->>'total' = '1' and not (public.directory_search(:L2, '{}'))::text ~ 'Bina', 'a doctor searching as a patient doesn''t see themselves');

-- one profile
select pg_temp.expect((public.directory_doctor(:P, (select directory_id from private.practitioners where user_id = :L1)))->>'name' = 'Synthetic Asha Menon', 'the patient opens a listed doctor''s profile');
select pg_temp.expect((public.directory_doctor(:P, (select directory_id from private.practitioners where user_id = :L1)))->>'already_sharing' = 'false', 'the profile says whether the patient already shares');
select pg_temp.raises(format('select public.directory_doctor(%L, %L)', 'f7000000-0000-0000-0000-0000000000a1', (select directory_id from private.practitioners where user_id = 'f7000000-0000-0000-0000-0000000000c3')), 'P0002', 'an unlisted doctor''s profile can''t be opened by directory id');
select pg_temp.raises(format('select public.directory_doctor(%L, %L)', 'f7000000-0000-0000-0000-0000000000a1', gen_random_uuid()), 'P0002', 'an unknown id is not found');
select pg_temp.raises(format('select public.directory_doctor(%L, %L)', 'f7000000-0000-0000-0000-0000000000a1', 'f7000000-0000-0000-0000-0000000000c1'), 'P0002', 'the account id doesn''t work as a directory id');

-- sharing from the directory
select pg_temp.expect((public.share_create(:P, null, jsonb_build_object('doctor', (select directory_id from private.practitioners where user_id = :L1), 'scopes', '["labs","medicines"]'::jsonb, 'days', 7, 'purpose', 'consultation', 'confirm', true)))->>'ok' = 'true', 'the patient shares with a listed doctor without a code');
select pg_temp.expect((select count(*) = 1 and bool_and(not include_report_text and not include_ai_summary and scopes @> '{labs,medicines}') from private.record_shares where patient_id = :P and practitioner_id = :L1), 'the share is an ordinary share, with no extras unless ticked');
select pg_temp.expect((public.directory_doctor(:P, (select directory_id from private.practitioners where user_id = :L1)))->>'already_sharing' = 'true', 'the profile now says the patient is sharing');
select pg_temp.raises(format('select public.share_create(%L, null, %L)', 'f7000000-0000-0000-0000-0000000000a1', jsonb_build_object('doctor', (select directory_id from private.practitioners where user_id = 'f7000000-0000-0000-0000-0000000000c1'), 'scopes', '["labs"]'::jsonb, 'days', 7, 'confirm', true)), '22023', 'a second active share with the same doctor is refused');
select pg_temp.raises(format('select public.share_create(%L, null, %L)', 'f7000000-0000-0000-0000-0000000000a1', jsonb_build_object('doctor', (select directory_id from private.practitioners where user_id = 'f7000000-0000-0000-0000-0000000000c2'), 'scopes', '["labs"]'::jsonb, 'days', 7)), '22023', 'sharing from the directory still needs the confirmation');
select pg_temp.raises(format('select public.share_create(%L, null, %L)', 'f7000000-0000-0000-0000-0000000000a1', jsonb_build_object('doctor', (select directory_id from private.practitioners where user_id = 'f7000000-0000-0000-0000-0000000000c2'), 'scopes', '["profile"]'::jsonb, 'days', 7, 'confirm', true, 'report_text', true)), '22023', 'report text still needs test results or documents');
select pg_temp.raises(format('select public.share_create(%L, null, %L)', 'f7000000-0000-0000-0000-0000000000a1', jsonb_build_object('doctor', (select directory_id from private.practitioners where user_id = 'f7000000-0000-0000-0000-0000000000c3'), 'scopes', '["labs"]'::jsonb, 'days', 7, 'confirm', true)), 'P0002', 'an unlisted doctor can''t be shared with by directory id');
select pg_temp.raises($$select public.share_create('f7000000-0000-0000-0000-0000000000a1', null, '{"doctor":"not-a-uuid","scopes":["labs"],"days":7,"confirm":true}')$$, 'P0002', 'a malformed directory id is not found');
select pg_temp.raises($$select public.share_create('f7000000-0000-0000-0000-0000000000a1', null, '{"scopes":["labs"],"days":7,"confirm":true}')$$, 'P0002', 'no code and no doctor is not found');
select pg_temp.expect((public.share_create(:P, 'abcd-efgh-23', '{"scopes":["labs"],"days":1,"purpose":"second_opinion","confirm":true}'))->>'ok' = 'true', 'sharing by code still works, also with an unlisted doctor');
select pg_temp.raises(format('select public.share_create(%L, null, %L)', 'f7000000-0000-0000-0000-0000000000c2', jsonb_build_object('doctor', (select directory_id from private.practitioners where user_id = 'f7000000-0000-0000-0000-0000000000c2'), 'scopes', '["labs"]'::jsonb, 'days', 7, 'confirm', true)), 'P0002', 'a doctor can''t share with themselves from the directory');

-- leaving VERIFIED always unlists, and re-verification doesn't re-list
select public.practitioner_set_listing(:X5, '{"listed":true,"confirm":true}');
select public.practitioner_set_listing(:Y6, '{"listed":true,"confirm":true}');
select pg_temp.expect((public.directory_search(:P, '{}'))->>'total' = '4', 'four listed doctors');
select private.practitioner_move(:X5, 'VERIFIED', 'SUSPENDED', 'staff', null, 'Synthetic suspension for the test', null);
select pg_temp.expect((select not listed from private.practitioners where user_id = :X5), 'a suspended doctor is unlisted');
select pg_temp.expect((select by_kind = 'system' and not listed and reason ~ 'SUSPENDED' from private.practitioner_listing_events where user_id = :X5 order by id desc limit 1), 'the unlisting is recorded as done by the system');
select pg_temp.expect(not (public.directory_search(:P, '{}'))::text ~ 'Later Suspended', 'a suspended doctor is not in the directory');
select private.practitioner_move(:X5, 'SUSPENDED', 'VERIFIED', 'staff', null, 'Synthetic reinstatement for the test', null);
select pg_temp.expect((select not listed from private.practitioners where user_id = :X5), 'reinstatement doesn''t re-list: the doctor has to choose again');
update private.practitioners set expires_at = now() - interval '1 minute' where user_id = :Y6;
select pg_temp.expect(not (public.directory_search(:P, '{}'))::text ~ 'Later Lapsed', 'a lapsed verification drops out of the directory at once');
select private.practitioner_expire();
select pg_temp.expect((select not listed and status = 'EXPIRED_REQUIRES_REVERIFICATION' from private.practitioners where user_id = :Y6), 'when the lapse is processed the doctor is unlisted');
select pg_temp.expect((select count(*) from private.record_shares s where s.practitioner_id = :L1 and private.share_active(s)) = 1, 'existing shares are unaffected by listing changes');

-- unlisting by the doctor
select pg_temp.expect((public.practitioner_set_listing(:L2, '{"listed":false}'))->>'listed' = 'false', 'a doctor can unlist at any time, without a confirmation');
select pg_temp.expect(not (public.directory_search(:P, '{}'))::text ~ 'Bina', 'an unlisted doctor disappears from the directory');
select pg_temp.expect((select practice_city = 'Bengaluru' from private.practitioners where user_id = :L2), 'unlisting keeps the city for next time');

-- the rules hold even for direct writes, and the history can't be changed
select pg_temp.raises($$update private.practitioners set listed = true where user_id = 'f7000000-0000-0000-0000-0000000000c4'$$, '23514', 'an applicant can''t be marked listed even directly');
select pg_temp.raises($$update private.practitioner_listing_events set listed = false$$, '42501', 'the listing history can''t be changed');
select pg_temp.raises($$delete from private.practitioner_listing_events$$, '42501', 'the listing history can''t be deleted');
delete from auth.users where id = :L2;
select pg_temp.expect((select count(*) from private.practitioner_listing_events where user_id = :L2) = 0, 'deleting the doctor''s account removes their listing and its history');

select 'doctor_directory PASSED';
