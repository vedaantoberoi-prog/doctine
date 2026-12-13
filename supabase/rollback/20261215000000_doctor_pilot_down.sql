-- Doctine · rollback of 20261215000000_doctor_pilot.
-- Restores verification, the directory and the switch function exactly as 20261126000000_doctor_onboarding and
-- 20261214000000_doctor_directory defined them; removes the pilot tables (fact reviews, clarification questions, review
-- notes, AI feedback, consultation requests) and the consultation_requests switch.
-- Data loss: those pilot rows are deleted with their tables. Export them first if they matter. Applications waiting in
-- INFO_REQUIRED go back to DOCUMENTS_SUBMITTED (recorded in their history) so the old status list accepts them.

do $$ declare r record; begin
  for r in select user_id from private.practitioners where status = 'INFO_REQUIRED' loop
    update private.practitioners set status = 'DOCUMENTS_SUBMITTED', updated_at = now() where user_id = r.user_id;
    insert into private.practitioner_events (user_id, from_status, to_status, by_kind, reason) values (r.user_id, 'INFO_REQUIRED', 'DOCUMENTS_SUBMITTED', 'system', 'Rollback of the additional-information state');
  end loop;
end $$;

drop function if exists public.consultation_move(uuid, uuid, text, jsonb);
drop function if exists public.consultation_request_create(uuid, uuid, jsonb);
drop table if exists private.consultation_events;
drop table if exists private.consultation_requests;
drop table if exists private.consultation_allowed_transition;
drop function if exists private.consultation_events_append_only();
drop function if exists public.patient_clarification_answer(uuid, uuid, text);
drop function if exists public.patient_clinician_items(uuid);
drop function if exists public.brief_ai_feedback_add(uuid, uuid, jsonb);
drop function if exists public.clinician_notes_mine(uuid);
drop function if exists public.clinician_note_save(uuid, uuid, jsonb);
drop function if exists public.brief_clarify(uuid, uuid, jsonb);
drop function if exists public.brief_fact_review(uuid, uuid, jsonb);
drop function if exists public.brief_annotations(uuid, uuid);
drop function if exists private.notes_json(uuid, uuid);
drop function if exists private.pilot_log(private.record_shares, uuid, text);
drop table if exists private.brief_ai_feedback;
drop table if exists private.clinician_note_versions;
drop table if exists private.clinician_notes;
drop table if exists private.clarification_requests;
drop table if exists private.brief_fact_reviews;
drop function if exists private.pilot_append_only();
drop function if exists private.note_versions_append_only();
drop function if exists private.clarification_guard();
drop function if exists private.brief_item_in_share(private.record_shares, text, uuid);
create or replace function private.practitioner_move(p_user uuid, p_from text, p_to text, p_by text, p_actor uuid, p_reason text, p_evidence jsonb)
returns void language plpgsql set search_path = pg_catalog, private as $$
begin
  if not exists (select 1 from private.practitioner_allowed_transition where from_status = p_from and to_status = p_to and by_kind = p_by) then
    raise exception 'that change is not allowed (% → % by %)', p_from, p_to, p_by using errcode = '22023';
  end if;
  update private.practitioners set status = p_to, updated_at = now(),
    status_reason = case when p_by in ('staff', 'system') and p_to in ('REJECTED', 'SUSPENDED', 'DOCUMENTS_SUBMITTED', 'EXPIRED_REQUIRES_REVERIFICATION') then left(p_reason, 1000) else null end,
    submitted_at = case when p_to = 'DOCUMENTS_SUBMITTED' and p_by = 'doctor' then now() else submitted_at end,
    verified_at = case when p_to = 'VERIFIED' and p_from = 'UNDER_REVIEW' then now() else verified_at end,
    verified_by = case when p_to = 'VERIFIED' and p_from = 'UNDER_REVIEW' then p_actor else verified_by end,
    expires_at = case when p_to = 'VERIFIED' and p_from = 'UNDER_REVIEW' then now() + interval '12 months' when p_to in ('REJECTED', 'DOCUMENTS_SUBMITTED') then null else expires_at end
  where user_id = p_user and status = p_from;
  if not found then raise exception 'the application changed meanwhile' using errcode = '40001'; end if;
  insert into private.practitioner_events (user_id, from_status, to_status, by_kind, actor, reason, evidence)
  values (p_user, p_from, p_to, p_by, p_actor, left(nullif(trim(p_reason), ''), 1000), p_evidence);
end $$;
revoke all on function private.practitioner_move(uuid, text, text, text, uuid, text, jsonb) from public, anon, authenticated;

drop trigger if exists practitioners_checks_reset on private.practitioners;
drop function if exists private.practitioner_checks_reset();

delete from private.practitioner_allowed_transition;
insert into private.practitioner_allowed_transition (from_status, to_status, by_kind) values
-- transitions:begin
  ('NOT_STARTED', 'DOCUMENTS_SUBMITTED', 'doctor'), ('REJECTED', 'DOCUMENTS_SUBMITTED', 'doctor'), ('EXPIRED_REQUIRES_REVERIFICATION', 'DOCUMENTS_SUBMITTED', 'doctor'),
  ('DOCUMENTS_SUBMITTED', 'UNDER_REVIEW', 'staff'), ('DOCUMENTS_SUBMITTED', 'REJECTED', 'staff'),
  ('UNDER_REVIEW', 'VERIFIED', 'staff'), ('UNDER_REVIEW', 'REJECTED', 'staff'), ('UNDER_REVIEW', 'DOCUMENTS_SUBMITTED', 'staff'),
  ('VERIFIED', 'SUSPENDED', 'staff'), ('VERIFIED', 'EXPIRED_REQUIRES_REVERIFICATION', 'staff'), ('VERIFIED', 'EXPIRED_REQUIRES_REVERIFICATION', 'system'),
  ('SUSPENDED', 'VERIFIED', 'staff'), ('SUSPENDED', 'REJECTED', 'staff'), ('SUSPENDED', 'EXPIRED_REQUIRES_REVERIFICATION', 'system')
-- transitions:end
;

alter table private.practitioners drop constraint if exists practitioners_status_check;
alter table private.practitioners add constraint practitioners_status_check check (status in ('NOT_STARTED', 'DOCUMENTS_SUBMITTED', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'SUSPENDED', 'EXPIRED_REQUIRES_REVERIFICATION'));

create or replace function private.practitioner_editable(p_status text) returns boolean language sql immutable set search_path = pg_catalog as $$
  select p_status in ('NOT_STARTED', 'REJECTED', 'EXPIRED_REQUIRES_REVERIFICATION') $$;

create or replace function public.admin_practitioner_transition(p_actor uuid, p_user uuid, p_to text, p_reason text, p_evidence jsonb, p_request text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare r text; p private.practitioners; ev jsonb := null; checked date;
begin
  r := private.require(p_actor, 'doctors.verify');
  if p_actor = p_user then raise exception 'you can not review your own application' using errcode = '42501'; end if;
  perform private.practitioner_expire();
  select * into p from private.practitioners where user_id = p_user for update;
  if p.user_id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if p_to in ('REJECTED', 'SUSPENDED', 'DOCUMENTS_SUBMITTED', 'EXPIRED_REQUIRES_REVERIFICATION') and char_length(trim(coalesce(p_reason, ''))) < 10 then
    raise exception 'a reason of at least 10 characters is required' using errcode = '22023';
  end if;
  if p_to = 'VERIFIED' then
    if p.status = 'SUSPENDED' then
      if char_length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'a reason is required to reinstate' using errcode = '22023'; end if;
    else
      begin checked := (p_evidence->>'checked_on')::date; exception when others then checked := null; end;
      if coalesce(p_evidence->>'register', '') not in ('nmr', 'state_council')
         or char_length(coalesce(p_evidence->>'register_name', '')) < 3
         or checked is null or checked > current_date or checked < current_date - 30
         or coalesce((p_evidence->'matched'->>'name')::boolean, false) is not true
         or coalesce((p_evidence->'matched'->>'registration_number')::boolean, false) is not true
         or coalesce((p_evidence->'matched'->>'council')::boolean, false) is not true
         or coalesce((p_evidence->'matched'->>'photo_id')::boolean, false) is not true
         or coalesce((p_evidence->'matched'->>'active')::boolean, false) is not true then
        raise exception 'verification needs the register checked (within 30 days) and name, number, council, active status and photo ID all matched' using errcode = '22023';
      end if;
      ev := jsonb_build_object('register', p_evidence->>'register', 'register_name', left(p_evidence->>'register_name', 120), 'checked_on', checked,
        'register_reference', left(coalesce(p_evidence->>'register_reference', ''), 200), 'matched', p_evidence->'matched', 'notes', left(coalesce(p_evidence->>'notes', ''), 1000));
    end if;
  end if;
  perform private.practitioner_move(p_user, p.status, p_to, 'staff', p_actor, p_reason, ev);
  perform private.audit(p_actor, r, 'doctor.status', 'practitioner', p_user::text, p_reason, jsonb_build_object('status', p.status), jsonb_build_object('status', p_to, 'evidence', ev), 'ok', p_request);
  return jsonb_build_object('ok', true, 'status', p_to);
end $$;

create or replace function private.directory_visible(p private.practitioners) returns boolean language sql stable set search_path = pg_catalog as $$
  select p.listed and p.status = 'VERIFIED' and p.expires_at is not null and p.expires_at > now() $$;

create or replace function private.directory_card(p private.practitioners) returns jsonb language sql stable set search_path = pg_catalog, private as $$
  select jsonb_build_object('id', p.directory_id, 'name', p.full_name, 'registration_number', p.registration_number,
    'registration_council', p.registration_council, 'registration_year', p.registration_year,
    'qualifications', (select coalesce(jsonb_agg(jsonb_build_object('degree', q->>'degree', 'institution', q->>'institution', 'year', (q->>'year')::int)), '[]'::jsonb) from jsonb_array_elements(p.qualifications) q),
    'specialties', to_jsonb(p.specialties), 'languages', to_jsonb(p.languages), 'experience_years', p.experience_years,
    'bio', p.bio, 'city', p.practice_city, 'verified', true, 'verified_at', p.verified_at, 'verified_until', p.expires_at) $$;

create or replace function public.practitioner_listing(p_user uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare p private.practitioners;
begin
  perform private.practitioner_expire();
  select * into p from private.practitioners where user_id = p_user;
  if p.user_id is null then return jsonb_build_object('can_list', false, 'listed', false); end if;
  return jsonb_build_object('can_list', p.status = 'VERIFIED' and p.expires_at > now(), 'listed', private.directory_visible(p), 'listed_at', p.listed_at,
    'city', p.practice_city, 'preview', private.directory_card(p) - 'id');
end $$;

create or replace function public.practitioner_set_listing(p_user uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare cur private.practitioners; want boolean := (p->>'listed')::boolean;
  city text := nullif(regexp_replace(trim(coalesce(p->>'city', '')), '\s+', ' ', 'g'), '');
begin
  if want is null then raise exception 'say whether to be listed' using errcode = '22023'; end if;
  perform private.practitioner_expire();
  select * into cur from private.practitioners where user_id = p_user for update;
  if cur.user_id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if want then
    if cur.status <> 'VERIFIED' or cur.expires_at is null or cur.expires_at <= now() then raise exception 'only a verified doctor can be listed' using errcode = '22023'; end if;
    if (p->>'confirm')::boolean is not true then raise exception 'please confirm' using errcode = '22023'; end if;
    if city is not null and (char_length(city) not between 2 and 60 or city !~ '^[[:alpha:] .''()-]+$') then raise exception 'the city can only contain letters, spaces and . '' ( ) -' using errcode = '22023'; end if;
    update private.practitioners set listed = true, listed_at = case when cur.listed then listed_at else now() end, practice_city = city, updated_at = now() where user_id = p_user;
  else
    update private.practitioners set listed = false, updated_at = now() where user_id = p_user;
  end if;
  if want is distinct from cur.listed or (want and city is distinct from cur.practice_city) then
    insert into private.practitioner_listing_events (user_id, listed, city, by_kind) values (p_user, want, case when want then city else cur.practice_city end, 'doctor');
  end if;
  return public.practitioner_listing(p_user);
end $$;

create or replace function public.admin_set_flag(p_actor uuid, p_key text, p_enabled boolean, p_message text, p_reason text, p_request text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare r text; old jsonb;
begin
  r := private.require(p_actor, case when p_key = 'maintenance' then 'maintenance.manage' when p_key in ('ai_assistant', 'ai_gateway', 'ai_orchestrator', 'ai_actions', 'guardian', 'doctor_onboarding', 'record_sharing', 'doctor_brief', 'doctor_directory') then 'ai.manage' else 'flags.manage' end);
  if coalesce(trim(p_reason), '') = '' then raise exception 'a reason is required' using errcode = '22023'; end if;
  select jsonb_build_object('enabled', enabled, 'value', value) into old from private.feature_flags where key = p_key for update;
  if old is null then raise exception 'no such switch' using errcode = 'P0002'; end if;
  update private.feature_flags set enabled = p_enabled, updated_at = now(), updated_by = p_actor,
    value = case when p_key = 'maintenance' then jsonb_build_object('message', left(coalesce(nullif(trim(p_message), ''), value->>'message', ''), 300)) else value end
  where key = p_key;
  perform private.audit(p_actor, r, case when p_key = 'maintenance' then 'maintenance.set' else 'flag.set' end, 'flag', p_key, p_reason, old,
    (select jsonb_build_object('enabled', enabled, 'value', value) from private.feature_flags where key = p_key), 'ok', p_request);
  return jsonb_build_object('ok', true);
end $$;

alter table private.practitioners drop column if exists verification_checks, drop column if exists specialty_verified;

delete from private.feature_flags where key = 'consultation_requests';
alter table private.feature_flags drop constraint if exists feature_flags_key_check;
alter table private.feature_flags add constraint feature_flags_key_check
  check (key in ('registrations', 'document_upload', 'pdf_reading', 'sample_data', 'ai_assistant', 'ai_gateway', 'ai_orchestrator', 'ai_actions', 'guardian', 'doctor_onboarding', 'record_sharing', 'doctor_brief', 'doctor_directory', 'maintenance'));

do $$ declare f text; begin
  foreach f in array array['admin_practitioner_transition(uuid, uuid, text, text, jsonb, text)', 'practitioner_listing(uuid)', 'practitioner_set_listing(uuid, jsonb)', 'admin_set_flag(uuid, text, boolean, text, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['practitioner_editable(text)', 'directory_visible(private.practitioners)', 'directory_card(private.practitioners)'] loop
    execute format('revoke all on function private.%s from public, anon, authenticated', f);
  end loop;
end $$;
