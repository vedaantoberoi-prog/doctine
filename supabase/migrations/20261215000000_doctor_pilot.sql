-- Doctine · Stage 4: the foundations of a controlled doctor pilot (15 Dec 2026). Builds on 20261126000000_doctor_onboarding,
-- 20261127000000_record_sharing, 20261213010000_doctor_brief and 20261214000000_doctor_directory.
--
-- 1. Verification in five separate checks. VERIFIED now records, separately: identity (photo ID), medical registration
--    (on the official register: name, number, council, active), qualification, specialty, and contact details. The
--    Telemedicine Practice Guidelines 2020 (§5.2) ask a platform to verify name, qualification, registration number and
--    contact details before listing a doctor, so VERIFIED needs identity, registration, qualification and contact all
--    "verified"; a specialty may be "verified" or "self_declared" and is shown to patients as such. The reviewer names the
--    documents they reviewed; the register can be the NMC's Unified Pan-India Registration Portal (manual "Search Doctor":
--    no platform interface is documented, so nothing here automates it), the NMR, or a State Medical Council register.
--    A new state, INFO_REQUIRED ("additional information required"): staff ask, the doctor edits and resubmits.
-- 2. The directory lists a doctor only if all of that was verified, and says when a specialty is self-declared.
-- 3. The doctor's work on a share, never changing the patient's record:
--      * brief_fact_reviews: "reviewed", "confirmed" (only as the doctor's own statement) or a clinician correction; the
--        original record and its provenance stay as they were; append-only.
--      * clarification_requests: the doctor asks the patient a question (optionally about one fact); the patient answers.
--      * clinician_notes + clinician_note_versions: a doctor-authored review note; every edit is a new version; never
--        rewritten by anything else. Not a consultation, not a prescription.
--      * brief_ai_feedback: the doctor's structured rating of an AI overview statement. Stored as evaluation data only;
--        nothing trains on it, and it stores the category, not the statement's text.
--    Each is allowed only while the share is active, the doctor is verified, and the item is within what was shared;
--    each write is added to the patient's access log.
-- 4. A consultation-request state machine (backend only, switch `consultation_requests` off): request, review, accept,
--    decline, more information, mode agreed, scheduled, completed, cancelled, referred for in-person care. Separate from
--    sharing; no booking, payment, call or prescription exists.
-- All functions are executable by service_role only. Rollback: supabase/rollback/20261215000000_doctor_pilot_down.sql

-- ───────────── 1. verification ─────────────
alter table private.practitioners drop constraint if exists practitioners_status_check;
alter table private.practitioners add constraint practitioners_status_check check (status in ('NOT_STARTED', 'DOCUMENTS_SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUIRED', 'VERIFIED', 'REJECTED', 'SUSPENDED', 'EXPIRED_REQUIRES_REVERIFICATION'));
alter table private.practitioners add column if not exists verification_checks jsonb;
alter table private.practitioners add column if not exists specialty_verified boolean not null default false;

delete from private.practitioner_allowed_transition;
insert into private.practitioner_allowed_transition (from_status, to_status, by_kind) values
-- transitions:begin
  ('NOT_STARTED', 'DOCUMENTS_SUBMITTED', 'doctor'), ('REJECTED', 'DOCUMENTS_SUBMITTED', 'doctor'), ('EXPIRED_REQUIRES_REVERIFICATION', 'DOCUMENTS_SUBMITTED', 'doctor'), ('INFO_REQUIRED', 'DOCUMENTS_SUBMITTED', 'doctor'),
  ('DOCUMENTS_SUBMITTED', 'UNDER_REVIEW', 'staff'), ('DOCUMENTS_SUBMITTED', 'REJECTED', 'staff'), ('DOCUMENTS_SUBMITTED', 'INFO_REQUIRED', 'staff'),
  ('UNDER_REVIEW', 'VERIFIED', 'staff'), ('UNDER_REVIEW', 'REJECTED', 'staff'), ('UNDER_REVIEW', 'DOCUMENTS_SUBMITTED', 'staff'), ('UNDER_REVIEW', 'INFO_REQUIRED', 'staff'),
  ('VERIFIED', 'SUSPENDED', 'staff'), ('VERIFIED', 'EXPIRED_REQUIRES_REVERIFICATION', 'staff'), ('VERIFIED', 'EXPIRED_REQUIRES_REVERIFICATION', 'system'),
  ('SUSPENDED', 'VERIFIED', 'staff'), ('SUSPENDED', 'REJECTED', 'staff'), ('SUSPENDED', 'EXPIRED_REQUIRES_REVERIFICATION', 'system')
-- transitions:end
;

create or replace function private.practitioner_editable(p_status text) returns boolean language sql immutable set search_path = pg_catalog as $$
  select p_status in ('NOT_STARTED', 'REJECTED', 'EXPIRED_REQUIRES_REVERIFICATION', 'INFO_REQUIRED') $$;

-- The reviewer's note is kept for the doctor on INFO_REQUIRED too (as for REJECTED, SUSPENDED, …).
create or replace function private.practitioner_move(p_user uuid, p_from text, p_to text, p_by text, p_actor uuid, p_reason text, p_evidence jsonb)
returns void language plpgsql set search_path = pg_catalog, private as $$
begin
  if not exists (select 1 from private.practitioner_allowed_transition where from_status = p_from and to_status = p_to and by_kind = p_by) then
    raise exception 'that change is not allowed (% → % by %)', p_from, p_to, p_by using errcode = '22023';
  end if;
  update private.practitioners set status = p_to, updated_at = now(),
    status_reason = case when p_by in ('staff', 'system') and p_to in ('REJECTED', 'SUSPENDED', 'DOCUMENTS_SUBMITTED', 'EXPIRED_REQUIRES_REVERIFICATION', 'INFO_REQUIRED') then left(p_reason, 1000) else null end,
    submitted_at = case when p_to = 'DOCUMENTS_SUBMITTED' and p_by = 'doctor' then now() else submitted_at end,
    verified_at = case when p_to = 'VERIFIED' and p_from = 'UNDER_REVIEW' then now() else verified_at end,
    verified_by = case when p_to = 'VERIFIED' and p_from = 'UNDER_REVIEW' then p_actor else verified_by end,
    expires_at = case when p_to = 'VERIFIED' and p_from = 'UNDER_REVIEW' then now() + interval '12 months' when p_to in ('REJECTED', 'DOCUMENTS_SUBMITTED') then null else expires_at end
  where user_id = p_user and status = p_from;
  if not found then raise exception 'the application changed meanwhile' using errcode = '40001'; end if;
  insert into private.practitioner_events (user_id, from_status, to_status, by_kind, actor, reason, evidence)
  values (p_user, p_from, p_to, p_by, p_actor, left(nullif(trim(p_reason), ''), 1000), p_evidence);
end $$;

-- Re-verification starts from scratch: a new decision records new checks.
create or replace function private.practitioner_checks_reset() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if new.status is distinct from old.status and new.status not in ('VERIFIED', 'SUSPENDED') then new.verification_checks := null; new.specialty_verified := false; end if;
  return new;
end $$;
drop trigger if exists practitioners_checks_reset on private.practitioners;
create trigger practitioners_checks_reset before update of status on private.practitioners for each row execute function private.practitioner_checks_reset();

create or replace function public.admin_practitioner_transition(p_actor uuid, p_user uuid, p_to text, p_reason text, p_evidence jsonb, p_request text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare r text; p private.practitioners; ev jsonb := null; checked date; ck jsonb; docs uuid[]; k text;
begin
  r := private.require(p_actor, 'doctors.verify');
  if p_actor = p_user then raise exception 'you can not review your own application' using errcode = '42501'; end if;
  perform private.practitioner_expire();
  select * into p from private.practitioners where user_id = p_user for update;
  if p.user_id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if p_to in ('REJECTED', 'SUSPENDED', 'DOCUMENTS_SUBMITTED', 'EXPIRED_REQUIRES_REVERIFICATION', 'INFO_REQUIRED') and char_length(trim(coalesce(p_reason, ''))) < 10 then
    raise exception 'a reason of at least 10 characters is required' using errcode = '22023';
  end if;
  if p_to = 'VERIFIED' then
    if p.status = 'SUSPENDED' then
      if char_length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'a reason is required to reinstate' using errcode = '22023'; end if;
      if p.verification_checks is null or p.expires_at is null or p.expires_at <= now() then raise exception 'this verification has lapsed; the doctor must be checked again' using errcode = '22023'; end if;
    else
      begin checked := (p_evidence->>'checked_on')::date; exception when others then checked := null; end;
      ck := p_evidence->'checks';
      begin docs := (select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_evidence->'documents_reviewed', '[]'::jsonb)) x); exception when others then docs := null; end;
      if coalesce(p_evidence->>'register', '') not in ('upir', 'nmr', 'state_council')
         or char_length(coalesce(p_evidence->>'register_name', '')) < 3
         or checked is null or checked > current_date or checked < current_date - 30
         or jsonb_typeof(ck) is distinct from 'object'
         or ck->>'identity' is distinct from 'verified' or ck->>'registration' is distinct from 'verified'
         or ck->>'qualification' is distinct from 'verified' or ck->>'contact' is distinct from 'verified'
         or coalesce(ck->>'specialty', '') not in ('verified', 'self_declared')
         or coalesce((p_evidence->'registration_matched'->>'name')::boolean, false) is not true
         or coalesce((p_evidence->'registration_matched'->>'registration_number')::boolean, false) is not true
         or coalesce((p_evidence->'registration_matched'->>'council')::boolean, false) is not true
         or coalesce((p_evidence->'registration_matched'->>'active')::boolean, false) is not true then
        raise exception 'verification needs the official register checked within 30 days (name, number, council and active status matched) and identity, registration, qualification and contact details each verified; the specialty verified or recorded as self-declared' using errcode = '22023';
      end if;
      -- the documents named must be this doctor's own, current files, and include each kind a decision rests on
      if docs is null or exists (select 1 from unnest(docs) d where not exists (select 1 from private.practitioner_documents x where x.id = d and x.user_id = p_user and x.removed_at is null)) then
        raise exception 'the documents reviewed must be this application''s own files' using errcode = '22023';
      end if;
      foreach k in array array['registration_certificate', 'degree_certificate', 'photo_id'] loop
        if not exists (select 1 from private.practitioner_documents x where x.id = any (docs) and x.kind = k) then
          raise exception 'name the % you reviewed', replace(k, '_', ' ') using errcode = '22023';
        end if;
      end loop;
      ev := jsonb_build_object('register', p_evidence->>'register', 'register_name', left(p_evidence->>'register_name', 120), 'checked_on', checked,
        'register_reference', left(coalesce(p_evidence->>'register_reference', ''), 200), 'registration_matched', p_evidence->'registration_matched',
        'checks', jsonb_build_object('identity', ck->>'identity', 'registration', ck->>'registration', 'qualification', ck->>'qualification', 'specialty', ck->>'specialty', 'contact', ck->>'contact'),
        'documents_reviewed', to_jsonb(docs), 'not_verified', left(coalesce(p_evidence->>'not_verified', ''), 1000), 'notes', left(coalesce(p_evidence->>'notes', ''), 1000));
    end if;
  end if;
  perform private.practitioner_move(p_user, p.status, p_to, 'staff', p_actor, p_reason, ev);
  if ev is not null then
    update private.practitioners set verification_checks = jsonb_build_object('checks', ev->'checks', 'register', ev->'register', 'checked_on', ev->'checked_on', 'by', p_actor),
      specialty_verified = (ev->'checks'->>'specialty') = 'verified' where user_id = p_user;
  end if;
  perform private.audit(p_actor, r, 'doctor.status', 'practitioner', p_user::text, p_reason, jsonb_build_object('status', p.status), jsonb_build_object('status', p_to, 'evidence', ev), 'ok', p_request);
  return jsonb_build_object('ok', true, 'status', p_to);
end $$;

-- ───────────── 2. the directory: only fully checked doctors; self-declared specialties say so ─────────────
create or replace function private.directory_visible(p private.practitioners) returns boolean language sql stable set search_path = pg_catalog as $$
  select coalesce(p.listed and p.status = 'VERIFIED' and p.expires_at is not null and p.expires_at > now()
     and p.verification_checks->'checks'->>'qualification' = 'verified' and p.verification_checks->'checks'->>'identity' = 'verified'
     and p.verification_checks->'checks'->>'registration' = 'verified' and p.verification_checks->'checks'->>'contact' = 'verified', false) $$;

create or replace function private.directory_card(p private.practitioners) returns jsonb language sql stable set search_path = pg_catalog, private as $$
  select jsonb_build_object('id', p.directory_id, 'name', p.full_name, 'registration_number', p.registration_number,
    'registration_council', p.registration_council, 'registration_year', p.registration_year,
    'qualifications', (select coalesce(jsonb_agg(jsonb_build_object('degree', q->>'degree', 'institution', q->>'institution', 'year', (q->>'year')::int)), '[]'::jsonb) from jsonb_array_elements(p.qualifications) q),
    'specialties', to_jsonb(p.specialties), 'specialty_verified', p.specialty_verified, 'languages', to_jsonb(p.languages), 'experience_years', p.experience_years,
    'bio', p.bio, 'city', p.practice_city, 'verified', true, 'verified_at', p.verified_at, 'verified_until', p.expires_at,
    'checks', jsonb_build_object('identity', true, 'registration', true, 'qualification', true, 'specialty', p.specialty_verified),
    'consultations', false) $$;

create or replace function public.practitioner_listing(p_user uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare p private.practitioners; ok boolean;
begin
  perform private.practitioner_expire();
  select * into p from private.practitioners where user_id = p_user;
  if p.user_id is null then return jsonb_build_object('can_list', false, 'listed', false); end if;
  ok := coalesce(p.status = 'VERIFIED' and p.expires_at > now() and p.verification_checks->'checks'->>'qualification' = 'verified' and p.verification_checks->'checks'->>'contact' = 'verified', false);
  return jsonb_build_object('can_list', ok, 'why_not', case when ok then null when p.status = 'VERIFIED' then 'checks' else 'status' end,
    'listed', private.directory_visible(p), 'listed_at', p.listed_at, 'city', p.practice_city, 'preview', private.directory_card(p) - 'id');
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
    if cur.verification_checks->'checks'->>'qualification' is distinct from 'verified' or cur.verification_checks->'checks'->>'contact' is distinct from 'verified' then
      raise exception 'only a verified doctor whose qualification and contact details were checked can be listed' using errcode = '22023';
    end if;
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

-- ───────────── 3. the doctor's work on a share ─────────────
-- Is this item the share's patient's, and within what was shared? (the same rules as doctor_brief_source)
create or replace function private.brief_item_in_share(s private.record_shares, p_kind text, p_id uuid) returns boolean language plpgsql stable set search_path = pg_catalog, private, public as $$
declare r public.health_records; d public.documents;
begin
  if p_kind = 'lab' then
    return 'labs' = any (s.scopes) and exists (select 1 from public.lab_results l join public.documents x on x.id = l.document_id and x.user_id = s.patient_id and x.category = 'Lab report' where l.id = p_id and l.user_id = s.patient_id);
  elsif p_kind = 'record' then
    select * into r from public.health_records where id = p_id and user_id = s.patient_id;
    return r.id is not null and ((r.kind = 'allergy' and 'allergies' = any (s.scopes)) or (r.kind <> 'allergy' and 'history' = any (s.scopes)));
  elsif p_kind = 'medicine' then
    return 'medicines' = any (s.scopes) and exists (select 1 from public.medicines m where m.id = p_id and m.user_id = s.patient_id);
  elsif p_kind = 'prescription' then
    return 'medicines' = any (s.scopes) and exists (select 1 from public.prescriptions x where x.id = p_id and x.user_id = s.patient_id);
  elsif p_kind = 'document' then
    select * into d from public.documents where id = p_id and user_id = s.patient_id;
    return d.id is not null and private.brief_doc_in_scope(s, d);
  end if;
  return false;
end $$;

create table if not exists private.brief_fact_reviews (
  id             uuid primary key default gen_random_uuid(),
  share_id       uuid not null references private.record_shares (id) on delete cascade,
  patient_id     uuid not null references auth.users (id) on delete cascade,
  practitioner_id uuid not null,
  fact_kind      text not null check (fact_kind in ('lab', 'record', 'medicine', 'prescription', 'document')),
  fact_id        uuid not null,
  action         text not null check (action in ('reviewed', 'confirmed', 'correction')),
  correction     text check (correction is null or char_length(correction) between 3 and 500),
  comment        text check (comment is null or char_length(comment) <= 500),
  created_at     timestamptz not null default now(),
  check ((action = 'correction') = (correction is not null))
);
create index if not exists brief_fact_reviews_share on private.brief_fact_reviews (share_id, created_at);

create table if not exists private.clarification_requests (
  id             uuid primary key default gen_random_uuid(),
  share_id       uuid not null references private.record_shares (id) on delete cascade,
  patient_id     uuid not null references auth.users (id) on delete cascade,
  practitioner_id uuid not null,
  fact_kind      text check (fact_kind is null or fact_kind in ('lab', 'record', 'medicine', 'prescription', 'document')),
  fact_id        uuid,
  question       text not null check (char_length(question) between 5 and 500),
  status         text not null default 'open' check (status in ('open', 'answered', 'withdrawn')),
  answer         text check (answer is null or char_length(answer) between 1 and 1000),
  answered_at    timestamptz,
  withdrawn_at   timestamptz,
  created_at     timestamptz not null default now(),
  check ((fact_kind is null) = (fact_id is null)),
  check ((status = 'answered') = (answer is not null))
);
create index if not exists clarification_requests_share on private.clarification_requests (share_id, created_at);
create index if not exists clarification_requests_patient on private.clarification_requests (patient_id, created_at desc);

create table if not exists private.clinician_notes (
  id             uuid primary key default gen_random_uuid(),
  share_id       uuid not null references private.record_shares (id) on delete cascade,
  patient_id     uuid not null references auth.users (id) on delete cascade,
  practitioner_id uuid not null,
  kind           text not null default 'review_note' check (kind = 'review_note'),
  created_at     timestamptz not null default now()
);
create table if not exists private.clinician_note_versions (
  note_id        uuid not null references private.clinician_notes (id) on delete cascade,
  version        int not null check (version >= 1),
  body           text not null check (char_length(body) between 1 and 4000),
  authored_by    uuid not null,
  created_at     timestamptz not null default now(),
  primary key (note_id, version)
);

create table if not exists private.brief_ai_feedback (
  id             uuid primary key default gen_random_uuid(),
  share_id       uuid not null references private.record_shares (id) on delete cascade,
  patient_id     uuid not null references auth.users (id) on delete cascade,
  practitioner_id uuid not null,
  statement_index int not null check (statement_index between 0 and 20),
  fact_ids       text[] not null default '{}' check (cardinality(fact_ids) <= 12),
  category       text not null check (category in ('correct', 'incorrect_fact', 'missing_info', 'misleading', 'wrong_source', 'poor_priority')),
  comment        text check (comment is null or char_length(comment) <= 500),
  brief_version  text check (brief_version is null or char_length(brief_version) <= 40),
  model          text check (model is null or char_length(model) <= 80),
  created_at     timestamptz not null default now()
);

-- Append-only: rows go only with the patient's account or the share (foreign-key cascades). Clarifications change only
-- through the functions below (answer, withdraw), which set the matching timestamps.
create or replace function private.pilot_append_only() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'DELETE' and (not exists (select 1 from auth.users where id = old.patient_id) or not exists (select 1 from private.record_shares where id = old.share_id)) then return old; end if;
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end $$;
create or replace function private.note_versions_append_only() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from private.clinician_notes where id = old.note_id) then return old; end if;
  raise exception 'note versions are append-only' using errcode = '42501';
end $$;
create or replace function private.clarification_guard() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from auth.users where id = old.patient_id) or not exists (select 1 from private.record_shares where id = old.share_id) then return old; end if;
    raise exception 'clarification requests are kept' using errcode = '42501';
  end if;
  if (new.id, new.share_id, new.patient_id, new.practitioner_id, new.fact_kind, new.fact_id, new.question, new.created_at)
     is distinct from (old.id, old.share_id, old.patient_id, old.practitioner_id, old.fact_kind, old.fact_id, old.question, old.created_at)
     or old.status <> 'open' then
    raise exception 'only an open question can be answered or withdrawn' using errcode = '42501';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['brief_fact_reviews', 'clinician_notes', 'brief_ai_feedback'] loop
    execute format('drop trigger if exists %I on private.%I', t || '_append_only', t);
    execute format('create trigger %I before update or delete on private.%I for each row execute function private.pilot_append_only()', t || '_append_only', t);
  end loop;
  foreach t in array array['brief_fact_reviews', 'clarification_requests', 'clinician_notes', 'clinician_note_versions', 'brief_ai_feedback'] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('alter table private.%I force row level security', t);
    execute format('revoke all on private.%I from public, anon, authenticated', t);
  end loop;
end $$;
drop trigger if exists clinician_note_versions_append_only on private.clinician_note_versions;
create trigger clinician_note_versions_append_only before update or delete on private.clinician_note_versions for each row execute function private.note_versions_append_only();
drop trigger if exists clarification_requests_guard on private.clarification_requests;
create trigger clarification_requests_guard before update or delete on private.clarification_requests for each row execute function private.clarification_guard();

create or replace function private.pilot_log(s private.record_shares, p_doctor uuid, p_scope text) returns void language sql set search_path = pg_catalog, private as $$
  insert into private.record_access_log (share_id, patient_id, practitioner_id, scope, items) values (s.id, s.patient_id, p_doctor, p_scope, 1) $$;

-- What the doctor has done on this share (shown alongside the brief). The share must be active.
create or replace function public.brief_annotations(p_doctor uuid, p_share uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
declare s private.record_shares;
begin
  s := private.brief_share(p_doctor, p_share);
  return jsonb_build_object(
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.fact_kind, 'fact_id', r.fact_id, 'action', r.action, 'correction', r.correction, 'comment', r.comment, 'at', r.created_at) order by r.created_at)
      from private.brief_fact_reviews r where r.share_id = s.id and r.practitioner_id = p_doctor), '[]'::jsonb),
    'clarifications', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.fact_kind, 'fact_id', c.fact_id, 'question', c.question, 'status', c.status, 'answer', c.answer,
        'answered_at', c.answered_at, 'at', c.created_at) order by c.created_at) from private.clarification_requests c where c.share_id = s.id and c.practitioner_id = p_doctor), '[]'::jsonb),
    'notes', private.notes_json(s.id, p_doctor));
end $$;

create or replace function private.notes_json(p_share uuid, p_doctor uuid) returns jsonb language sql stable set search_path = pg_catalog, private as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'created_at', n.created_at, 'version', v.version, 'body', v.body, 'updated_at', v.created_at,
      'versions', (select count(*) from private.clinician_note_versions w where w.note_id = n.id)) order by n.created_at), '[]'::jsonb)
  from private.clinician_notes n
  join lateral (select * from private.clinician_note_versions w where w.note_id = n.id order by w.version desc limit 1) v on true
  where n.share_id = p_share and n.practitioner_id = p_doctor $$;

create or replace function public.brief_fact_review(p_doctor uuid, p_share uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare s private.record_shares; act text := p->>'action'; k text := p->>'kind'; fid uuid; corr text := nullif(trim(coalesce(p->>'correction', '')), ''); com text := nullif(trim(coalesce(p->>'comment', '')), '');
begin
  s := private.brief_share(p_doctor, p_share);
  begin fid := (p->>'id')::uuid; exception when others then fid := null; end;
  if act not in ('reviewed', 'confirmed', 'correction') then raise exception 'unknown review action' using errcode = '22023'; end if;
  if fid is null or not private.brief_item_in_share(s, k, fid) then raise exception 'that item is not part of this share' using errcode = '42501'; end if;
  if act = 'correction' and (corr is null or char_length(corr) not between 3 and 500) then raise exception 'write the correction (3 to 500 characters)' using errcode = '22023'; end if;
  if act <> 'correction' then corr := null; end if;
  insert into private.brief_fact_reviews (share_id, patient_id, practitioner_id, fact_kind, fact_id, action, correction, comment)
  values (s.id, s.patient_id, p_doctor, k, fid, act, corr, left(com, 500));
  perform private.pilot_log(s, p_doctor, 'review');
  return public.brief_annotations(p_doctor, p_share);
end $$;

create or replace function public.brief_clarify(p_doctor uuid, p_share uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare s private.record_shares; k text := nullif(p->>'kind', ''); fid uuid; q text := nullif(regexp_replace(trim(coalesce(p->>'question', '')), '\s+', ' ', 'g'), ''); c private.clarification_requests;
begin
  s := private.brief_share(p_doctor, p_share);
  if p->>'action' = 'withdraw' then
    select * into c from private.clarification_requests where id = (p->>'id')::uuid and share_id = s.id and practitioner_id = p_doctor;
    if c.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
    if c.status <> 'open' then raise exception 'only an open question can be withdrawn' using errcode = '22023'; end if;
    update private.clarification_requests set status = 'withdrawn', withdrawn_at = now() where id = c.id;
    return public.brief_annotations(p_doctor, p_share);
  end if;
  if q is null or char_length(q) not between 5 and 500 then raise exception 'write the question (5 to 500 characters)' using errcode = '22023'; end if;
  if k is not null then
    begin fid := (p->>'id')::uuid; exception when others then fid := null; end;
    if fid is null or not private.brief_item_in_share(s, k, fid) then raise exception 'that item is not part of this share' using errcode = '42501'; end if;
  end if;
  if (select count(*) from private.clarification_requests where share_id = s.id and status = 'open') >= 20 then raise exception 'at most 20 open questions per share' using errcode = '22023'; end if;
  insert into private.clarification_requests (share_id, patient_id, practitioner_id, fact_kind, fact_id, question) values (s.id, s.patient_id, p_doctor, k, fid, q);
  perform private.pilot_log(s, p_doctor, 'clarify');
  return public.brief_annotations(p_doctor, p_share);
end $$;

-- A note is written while the share is active; every edit adds a version. While verified, the doctor can read their own
-- notes later (their clinical record), but can't add to them once the share has ended.
create or replace function public.clinician_note_save(p_doctor uuid, p_share uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare s private.record_shares; b text := trim(coalesce(p->>'body', '')); nid uuid; v int;
begin
  s := private.brief_share(p_doctor, p_share);
  if char_length(b) not between 1 and 4000 then raise exception 'the note must be 1 to 4000 characters' using errcode = '22023'; end if;
  if nullif(p->>'id', '') is null then
    insert into private.clinician_notes (share_id, patient_id, practitioner_id) values (s.id, s.patient_id, p_doctor) returning id into nid; v := 1;
  else
    begin nid := (p->>'id')::uuid; exception when others then nid := null; end;
    if nid is null or not exists (select 1 from private.clinician_notes where id = nid and share_id = s.id and practitioner_id = p_doctor) then raise exception 'not found' using errcode = 'P0002'; end if;
    select coalesce(max(version), 0) + 1 into v from private.clinician_note_versions where note_id = nid;
    if (select body from private.clinician_note_versions where note_id = nid and version = v - 1) = b then return public.brief_annotations(p_doctor, p_share); end if;
  end if;
  insert into private.clinician_note_versions (note_id, version, body, authored_by) values (nid, v, b, p_doctor);
  perform private.pilot_log(s, p_doctor, 'note');
  return public.brief_annotations(p_doctor, p_share);
end $$;

create or replace function public.clinician_notes_mine(p_doctor uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
begin
  -- only while verified: a suspended, lapsed or rejected doctor reads nothing about patients through Doctine
  if not exists (select 1 from private.practitioners where user_id = p_doctor and status = 'VERIFIED' and expires_at > now()) then raise exception 'not found' using errcode = 'P0002'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('share_id', x.share_id, 'patient', private.patient_display(x.patient_id), 'notes', private.notes_json(x.share_id, p_doctor),
      'share_active', private.share_active(s)) order by x.last desc)
    from (select share_id, patient_id, max(created_at) last from private.clinician_notes where practitioner_id = p_doctor group by share_id, patient_id) x
    join private.record_shares s on s.id = x.share_id), '[]'::jsonb);
end $$;

create or replace function public.brief_ai_feedback_add(p_doctor uuid, p_share uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare s private.record_shares; cat text := p->>'category'; i int; fids text[];
begin
  s := private.brief_share(p_doctor, p_share);
  if not s.include_ai_summary then raise exception 'the patient did not allow an AI overview' using errcode = '42501'; end if;
  if cat not in ('correct', 'incorrect_fact', 'missing_info', 'misleading', 'wrong_source', 'poor_priority') then raise exception 'unknown feedback category' using errcode = '22023'; end if;
  begin i := (p->>'index')::int; exception when others then i := null; end;
  if i is null or i not between 0 and 20 then raise exception 'which statement?' using errcode = '22023'; end if;
  fids := (select coalesce(array_agg(left(x, 40)), '{}') from (select jsonb_array_elements_text(coalesce(p->'fact_ids', '[]'::jsonb)) x limit 12) y);
  insert into private.brief_ai_feedback (share_id, patient_id, practitioner_id, statement_index, fact_ids, category, comment, brief_version, model)
  values (s.id, s.patient_id, p_doctor, i, fids, cat, left(nullif(trim(coalesce(p->>'comment', '')), ''), 500), left(p->>'version', 40), left(p->>'model', 80));
  return jsonb_build_object('ok', true);
end $$;

-- The patient's side: every question any doctor asked them, every note written about a share, and answering.
create or replace function public.patient_clinician_items(p_patient uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
begin
  return jsonb_build_object(
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'share_id', c.share_id, 'doctor', p.full_name, 'question', c.question, 'status', c.status, 'answer', c.answer,
        'answered_at', c.answered_at, 'at', c.created_at, 'about', c.fact_kind) order by c.created_at desc)
      from private.clarification_requests c join private.practitioners p on p.user_id = c.practitioner_id where c.patient_id = p_patient and c.status <> 'withdrawn'), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'share_id', n.share_id, 'doctor', p.full_name, 'body', v.body, 'version', v.version, 'updated_at', v.created_at, 'created_at', n.created_at) order by n.created_at desc)
      from private.clinician_notes n join private.practitioners p on p.user_id = n.practitioner_id
      join lateral (select * from private.clinician_note_versions w where w.note_id = n.id order by w.version desc limit 1) v on true where n.patient_id = p_patient), '[]'::jsonb));
end $$;

create or replace function public.patient_clarification_answer(p_patient uuid, p_id uuid, p_answer text) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare c private.clarification_requests; a text := trim(coalesce(p_answer, ''));
begin
  select * into c from private.clarification_requests where id = p_id and patient_id = p_patient;
  if c.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if c.status <> 'open' then raise exception 'this question is closed' using errcode = '22023'; end if;
  if char_length(a) not between 1 and 1000 then raise exception 'write an answer (up to 1000 characters)' using errcode = '22023'; end if;
  update private.clarification_requests set status = 'answered', answer = a, answered_at = now() where id = c.id;
  return public.patient_clinician_items(p_patient);
end $$;

-- ───────────── 4. consultation requests: a state machine, backend only (switch `consultation_requests`, off) ─────────────
create table if not exists private.consultation_allowed_transition (from_status text not null, to_status text not null, by_kind text not null check (by_kind in ('patient', 'doctor')), primary key (from_status, to_status, by_kind));
alter table private.consultation_allowed_transition enable row level security;
alter table private.consultation_allowed_transition force row level security;
revoke all on private.consultation_allowed_transition from public, anon, authenticated;
delete from private.consultation_allowed_transition;
insert into private.consultation_allowed_transition (from_status, to_status, by_kind) values
-- consultation:begin
  ('REQUESTED', 'UNDER_REVIEW', 'doctor'), ('REQUESTED', 'CANCELLED', 'patient'),
  ('UNDER_REVIEW', 'ACCEPTED', 'doctor'), ('UNDER_REVIEW', 'DECLINED', 'doctor'), ('UNDER_REVIEW', 'INFO_REQUIRED', 'doctor'), ('UNDER_REVIEW', 'REFERRED_IN_PERSON', 'doctor'), ('UNDER_REVIEW', 'CANCELLED', 'patient'),
  ('INFO_REQUIRED', 'REQUESTED', 'patient'), ('INFO_REQUIRED', 'CANCELLED', 'patient'), ('INFO_REQUIRED', 'DECLINED', 'doctor'),
  ('ACCEPTED', 'MODE_AGREED', 'patient'), ('ACCEPTED', 'REFERRED_IN_PERSON', 'doctor'), ('ACCEPTED', 'CANCELLED', 'patient'), ('ACCEPTED', 'CANCELLED', 'doctor'),
  ('MODE_AGREED', 'SCHEDULED', 'doctor'), ('MODE_AGREED', 'REFERRED_IN_PERSON', 'doctor'), ('MODE_AGREED', 'CANCELLED', 'patient'), ('MODE_AGREED', 'CANCELLED', 'doctor'),
  ('SCHEDULED', 'COMPLETED', 'doctor'), ('SCHEDULED', 'REFERRED_IN_PERSON', 'doctor'), ('SCHEDULED', 'CANCELLED', 'patient'), ('SCHEDULED', 'CANCELLED', 'doctor')
-- consultation:end
;
create table if not exists private.consultation_requests (
  id             uuid primary key default gen_random_uuid(),
  patient_id     uuid not null references auth.users (id) on delete cascade,
  practitioner_id uuid not null,
  share_id       uuid not null references private.record_shares (id) on delete cascade,
  status         text not null default 'REQUESTED' check (status in ('REQUESTED', 'UNDER_REVIEW', 'INFO_REQUIRED', 'ACCEPTED', 'DECLINED', 'MODE_AGREED', 'SCHEDULED', 'COMPLETED', 'CANCELLED', 'REFERRED_IN_PERSON')),
  reason         text not null check (char_length(reason) between 5 and 500),
  proposed_mode  text check (proposed_mode is null or proposed_mode in ('text', 'audio', 'video', 'in_person')),
  agreed_mode    text check (agreed_mode is null or agreed_mode in ('text', 'audio', 'video')),
  scheduled_for  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create table if not exists private.consultation_events (
  id             bigserial primary key,
  request_id     uuid not null references private.consultation_requests (id) on delete cascade,
  from_status    text not null,
  to_status      text not null,
  by_kind        text not null check (by_kind in ('patient', 'doctor')),
  actor          uuid,
  note           text check (note is null or char_length(note) <= 500),
  at             timestamptz not null default now()
);
create or replace function private.consultation_events_append_only() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from private.consultation_requests where id = old.request_id) then return old; end if;
  raise exception 'consultation events are append-only' using errcode = '42501';
end $$;
drop trigger if exists consultation_events_no_change on private.consultation_events;
create trigger consultation_events_no_change before update or delete on private.consultation_events for each row execute function private.consultation_events_append_only();
do $$ declare t text; begin
  foreach t in array array['consultation_requests', 'consultation_events'] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('alter table private.%I force row level security', t);
    execute format('revoke all on private.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence private.consultation_events_id_seq from public, anon, authenticated;

-- A patient asks the doctor they are sharing with; the share must be active and the doctor verified.
create or replace function public.consultation_request_create(p_patient uuid, p_share uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare s private.record_shares; rid uuid; rs text := trim(coalesce(p->>'reason', '')); m text := nullif(p->>'mode', '');
begin
  select * into s from private.record_shares where id = p_share and patient_id = p_patient;
  if s.id is null or not private.share_active(s) then raise exception 'not found' using errcode = 'P0002'; end if;
  if char_length(rs) not between 5 and 500 then raise exception 'describe the reason (5 to 500 characters)' using errcode = '22023'; end if;
  if m is not null and m not in ('text', 'audio', 'video', 'in_person') then raise exception 'unknown mode' using errcode = '22023'; end if;
  if exists (select 1 from private.consultation_requests where share_id = s.id and status not in ('DECLINED', 'COMPLETED', 'CANCELLED', 'REFERRED_IN_PERSON')) then
    raise exception 'there is already an open request with this doctor' using errcode = '22023';
  end if;
  insert into private.consultation_requests (patient_id, practitioner_id, share_id, reason, proposed_mode) values (p_patient, s.practitioner_id, s.id, rs, m) returning id into rid;
  insert into private.consultation_events (request_id, from_status, to_status, by_kind, actor) values (rid, 'NONE', 'REQUESTED', 'patient', p_patient);
  return jsonb_build_object('ok', true, 'id', rid, 'status', 'REQUESTED');
end $$;

-- Every move: allowed for that role from that state; the doctor must be verified and the share still active for doctor
-- moves; the doctor alone decides acceptance, the mode's suitability, in-person referral and completion.
create or replace function public.consultation_move(p_actor uuid, p_id uuid, p_to text, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare c private.consultation_requests; s private.record_shares; who text; m text := nullif(p->>'mode', ''); n text := left(nullif(trim(coalesce(p->>'note', '')), ''), 500); at timestamptz;
begin
  select * into c from private.consultation_requests where id = p_id for update;
  if c.id is null or (p_actor <> c.patient_id and p_actor <> c.practitioner_id) then raise exception 'not found' using errcode = 'P0002'; end if;
  who := case when p_actor = c.practitioner_id then 'doctor' else 'patient' end;
  if not exists (select 1 from private.consultation_allowed_transition where from_status = c.status and to_status = p_to and by_kind = who) then
    raise exception 'that change is not allowed (% → % by %)', c.status, p_to, who using errcode = '22023';
  end if;
  select * into s from private.record_shares where id = c.share_id;
  if who = 'doctor' and p_to <> 'CANCELLED' and not private.share_active(s) then raise exception 'the share has ended or the doctor is not verified' using errcode = '42501'; end if;
  if p_to in ('DECLINED', 'INFO_REQUIRED', 'REFERRED_IN_PERSON') and n is null then raise exception 'give the patient a short reason' using errcode = '22023'; end if;
  if p_to = 'MODE_AGREED' then
    if m is null or m not in ('text', 'audio', 'video') then raise exception 'choose text, audio or video' using errcode = '22023'; end if;
  end if;
  if p_to = 'SCHEDULED' then
    begin at := (p->>'scheduled_for')::timestamptz; exception when others then at := null; end;
    if at is null or at < now() then raise exception 'choose a time in the future' using errcode = '22023'; end if;
  end if;
  update private.consultation_requests set status = p_to, agreed_mode = coalesce(case when p_to = 'MODE_AGREED' then m end, agreed_mode),
    scheduled_for = coalesce(case when p_to = 'SCHEDULED' then at end, scheduled_for), updated_at = now() where id = c.id;
  insert into private.consultation_events (request_id, from_status, to_status, by_kind, actor, note) values (c.id, c.status, p_to, who, p_actor, n);
  return jsonb_build_object('ok', true, 'id', c.id, 'status', p_to);
end $$;

-- ───────────── switch ─────────────
alter table private.feature_flags drop constraint if exists feature_flags_key_check;
alter table private.feature_flags add constraint feature_flags_key_check
  check (key in ('registrations', 'document_upload', 'pdf_reading', 'sample_data', 'ai_assistant', 'ai_gateway', 'ai_orchestrator', 'ai_actions', 'guardian', 'doctor_onboarding', 'record_sharing', 'doctor_brief', 'doctor_directory', 'consultation_requests', 'maintenance'));
insert into private.feature_flags (key, enabled) values ('consultation_requests', false) on conflict (key) do nothing;

create or replace function public.admin_set_flag(p_actor uuid, p_key text, p_enabled boolean, p_message text, p_reason text, p_request text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare r text; old jsonb;
begin
  r := private.require(p_actor, case when p_key = 'maintenance' then 'maintenance.manage' when p_key in ('ai_assistant', 'ai_gateway', 'ai_orchestrator', 'ai_actions', 'guardian', 'doctor_onboarding', 'record_sharing', 'doctor_brief', 'doctor_directory', 'consultation_requests') then 'ai.manage' else 'flags.manage' end);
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

-- ───────────── grants: the server only ─────────────
do $$
declare f text;
begin
  foreach f in array array['admin_practitioner_transition(uuid, uuid, text, text, jsonb, text)', 'practitioner_listing(uuid)', 'practitioner_set_listing(uuid, jsonb)',
    'brief_annotations(uuid, uuid)', 'brief_fact_review(uuid, uuid, jsonb)', 'brief_clarify(uuid, uuid, jsonb)', 'clinician_note_save(uuid, uuid, jsonb)', 'clinician_notes_mine(uuid)',
    'brief_ai_feedback_add(uuid, uuid, jsonb)', 'patient_clinician_items(uuid)', 'patient_clarification_answer(uuid, uuid, text)',
    'consultation_request_create(uuid, uuid, jsonb)', 'consultation_move(uuid, uuid, text, jsonb)', 'admin_set_flag(uuid, text, boolean, text, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['practitioner_editable(text)', 'practitioner_move(uuid, text, text, text, uuid, text, jsonb)', 'practitioner_checks_reset()', 'directory_visible(private.practitioners)', 'directory_card(private.practitioners)',
    'brief_item_in_share(private.record_shares, text, uuid)', 'pilot_append_only()', 'note_versions_append_only()', 'clarification_guard()', 'pilot_log(private.record_shares, uuid, text)',
    'notes_json(uuid, uuid)', 'consultation_events_append_only()'] loop
    execute format('revoke all on function private.%s from public, anon, authenticated', f);
  end loop;
end $$;
