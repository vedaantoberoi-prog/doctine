-- Doctine · the Doctor Intelligence Brief (13 Dec 2026). Builds on 20261127000000_record_sharing.
--
-- A verified doctor with an active share sees one structured overview of what the patient shared, and can open the
-- source of every fact. Nothing new decides who may see what: every call re-checks, in the database, that
--   * the share exists, belongs to this doctor, is not stopped and has not expired, and the doctor is VERIFIED and
--     not expired (private.share_active, unchanged);
--   * the part asked for is one the patient shared;
--   * the item asked for belongs to the patient of that share.
-- Two new, explicit choices the patient makes when sharing (both off; existing shares get neither):
--   * include_report_text: the doctor may read the text Doctine read from the patient's reports (to check a value
--     against its page). Only for reports already within the share (lab reports with "Test results", any report with
--     "List of documents"). Never the files themselves.
--   * include_ai_summary: Doctine's AI may write a short overview for the doctor from the shared parts (sent to the AI
--     provider). Without it the brief is built without AI.
-- Nothing is copied or stored: each opening reads the live record and is logged for the patient (scope 'brief', or
-- 'source' for one source). The `doctor_brief` switch (off, Founder only) gates the server side.
-- Rollback: supabase/rollback/20261213010000_doctor_brief_down.sql

alter table private.record_shares add column if not exists include_report_text boolean not null default false;
alter table private.record_shares add column if not exists include_ai_summary boolean not null default false;
alter table private.record_shares drop constraint if exists record_shares_report_text_scope;
alter table private.record_shares add constraint record_shares_report_text_scope
  check (not include_report_text or scopes && array['labs', 'documents']);

-- ───────────── the patient's side: two explicit choices when creating a share ─────────────
create or replace function public.share_create(p_patient uuid, p_code text, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare d private.practitioners; days int := (p->>'days')::int; sid uuid;
  sc text[] := (select coalesce(array_agg(distinct s), '{}') from jsonb_array_elements_text(coalesce(p->'scopes', '[]'::jsonb)) s);
  rt boolean := coalesce((p->>'report_text')::boolean, false); ai boolean := coalesce((p->>'ai_summary')::boolean, false);
begin
  select * into d from private.practitioners where share_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if d.user_id is null or d.status <> 'VERIFIED' or d.expires_at <= now() or d.user_id = p_patient then raise exception 'not found' using errcode = 'P0002'; end if;
  if days not in (1, 7, 30) then raise exception 'share for 1, 7 or 30 days' using errcode = '22023'; end if;
  if (p->>'confirm')::boolean is not true then raise exception 'please confirm' using errcode = '22023'; end if;
  if rt and not (sc && array['labs', 'documents']) then raise exception 'report text can only be shared with test results or the list of documents' using errcode = '22023'; end if;
  if exists (select 1 from private.record_shares s where s.patient_id = p_patient and s.practitioner_id = d.user_id and s.revoked_at is null and s.expires_at > now()) then
    raise exception 'you are already sharing with this doctor; stop that share first to change it' using errcode = '22023';
  end if;
  if (select count(*) from private.record_shares s where s.patient_id = p_patient and s.revoked_at is null and s.expires_at > now()) >= 10 then
    raise exception 'at most 10 active shares' using errcode = '22023';
  end if;
  insert into private.record_shares (patient_id, practitioner_id, scopes, purpose, note, expires_at, include_report_text, include_ai_summary)
  values (p_patient, d.user_id, sc, p->>'purpose', nullif(left(trim(coalesce(p->>'note', '')), 300), ''), now() + make_interval(days => days), rt, ai) returning id into sid;
  return jsonb_build_object('ok', true, 'id', sid);
end $$;

create or replace function public.share_list(p_patient uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
begin
  return jsonb_build_object(
    'shares', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'doctor', private.doctor_public(p), 'scopes', to_jsonb(s.scopes), 'purpose', s.purpose, 'note', s.note,
        'report_text', s.include_report_text, 'ai_summary', s.include_ai_summary,
        'created_at', s.created_at, 'expires_at', s.expires_at, 'revoked_at', s.revoked_at, 'active', private.share_active(s),
        'opened', (select count(*) from private.record_access_log a where a.share_id = s.id), 'last_opened', (select max(at) from private.record_access_log a where a.share_id = s.id))
        order by private.share_active(s) desc, s.created_at desc)
      from private.record_shares s join private.practitioners p on p.user_id = s.practitioner_id
      where s.patient_id = p_patient and s.created_at > now() - interval '180 days'), '[]'::jsonb),
    'access', coalesce((select jsonb_agg(jsonb_build_object('doctor', p.full_name, 'scope', a.scope, 'items', a.items, 'at', a.at) order by a.at desc)
      from (select * from private.record_access_log where patient_id = p_patient order by at desc limit 50) a join private.practitioners p on p.user_id = a.practitioner_id), '[]'::jsonb));
end $$;

create or replace function public.doctor_shares(p_doctor uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
begin
  if not exists (select 1 from private.practitioners where user_id = p_doctor and status = 'VERIFIED' and expires_at > now()) then
    raise exception 'only a verified doctor can see shared records' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'patient', private.patient_display(s.patient_id), 'scopes', to_jsonb(s.scopes), 'purpose', s.purpose, 'note', s.note,
      'report_text', s.include_report_text, 'ai_summary', s.include_ai_summary,
      'created_at', s.created_at, 'expires_at', s.expires_at) order by s.created_at desc)
    from private.record_shares s where s.practitioner_id = p_doctor and private.share_active(s)), '[]'::jsonb);
end $$;

-- ───────────── the doctor's side: everything shared, in one read, with the identifiers of every source ─────────────
create or replace function private.brief_share(p_doctor uuid, p_share uuid) returns private.record_shares language plpgsql stable set search_path = pg_catalog, private as $$
declare s private.record_shares;
begin
  select * into s from private.record_shares where id = p_share;
  if s.id is null or s.practitioner_id is distinct from p_doctor or not private.share_active(s) then raise exception 'not found' using errcode = 'P0002'; end if;
  return s;
end $$;

-- Lab reports are reachable through "Test results"; any report through "List of documents".
create or replace function private.brief_doc_in_scope(s private.record_shares, d public.documents) returns boolean language sql stable set search_path = pg_catalog, private, public as $$
  select d.id is not null and d.user_id = s.patient_id and ('documents' = any (s.scopes) or ('labs' = any (s.scopes) and d.category = 'Lab report')) $$;

-- p_purpose: 'brief' when the doctor opens the brief, 'brief_ai' when the server re-reads it to write the AI overview the patient allowed.
create or replace function public.doctor_brief_data(p_doctor uuid, p_share uuid, p_purpose text default 'brief') returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare s private.record_shares; u uuid; out jsonb; n int := 0; part jsonb;
begin
  if p_purpose not in ('brief', 'brief_ai') then raise exception 'unknown purpose' using errcode = '22023'; end if;
  s := private.brief_share(p_doctor, p_share);
  if p_purpose = 'brief_ai' and not s.include_ai_summary then raise exception 'the patient did not allow an AI overview' using errcode = '42501'; end if;
  u := s.patient_id;
  out := jsonb_build_object('share', jsonb_build_object('id', s.id, 'scopes', to_jsonb(s.scopes), 'purpose', s.purpose, 'note', s.note, 'created_at', s.created_at,
      'expires_at', s.expires_at, 'report_text', s.include_report_text, 'ai_summary', s.include_ai_summary),
    'doctor', (select private.doctor_public(p) from private.practitioners p where p.user_id = p_doctor),
    'patient', private.patient_display(u), 'read_at', now());
  if 'profile' = any (s.scopes) then
    part := (select jsonb_build_object('full_name', h.full_name, 'date_of_birth', h.date_of_birth, 'sex_at_birth', h.sex_at_birth, 'gender', h.gender, 'blood_group', h.blood_group,
      'height_cm', h.height_cm, 'weight_kg', h.weight_kg, 'measured_on', h.measured_on, 'updated_at', h.updated_at) from public.health_profiles h where h.user_id = u);
    out := out || jsonb_build_object('profile', part); n := n + case when part is null then 0 else 1 end;
  end if;
  if 'allergies' = any (s.scopes) then
    part := jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'category', r.category, 'certainty', r.certainty, 'severity', r.severity,
        'onset', r.onset, 'reaction', left(r.details->>'reaction', 200), 'source', r.source, 'source_document_id', r.source_document_id, 'updated_at', r.updated_at) order by r.title)
        from public.health_records r where r.user_id = u and r.kind = 'allergy'), '[]'::jsonb),
      'free_text', (select left(nullif(trim(allergies), ''), 300) from public.health_profiles where user_id = u),
      'answer', (select history_answers->>'allergies' from public.health_profiles where user_id = u));
    out := out || jsonb_build_object('allergies', part); n := n + jsonb_array_length(part->'items');
  end if;
  if 'medicines' = any (s.scopes) then
    part := jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'generic_name', m.generic_name, 'brand', m.brand, 'strength', m.strength,
        'form', m.form, 'dose', m.dose, 'dose_amount', m.dose_amount, 'dose_unit', m.dose_unit, 'route', m.route, 'category', m.category, 'status', m.status, 'start_date', m.start_date,
        'end_date', m.end_date, 'last_used', m.last_used, 'use_frequency', m.use_frequency, 'reason', m.reason, 'prescriber', m.prescriber, 'stop_reason', m.stop_reason,
        'instructions', m.instructions, 'source_document_id', m.source_document_id, 'source_confidence', m.source_confidence, 'updated_at', m.updated_at,
        'schedule', (select jsonb_build_object('frequency', ms.frequency, 'times', to_jsonb(ms.times), 'days_of_week', to_jsonb(ms.days_of_week), 'interval_hours', ms.interval_hours)
          from public.medication_schedules ms where ms.medicine_id = m.id and ms.user_id = u limit 1))
        order by (m.status = 'completed'), m.name) from public.medicines m where m.user_id = u), '[]'::jsonb),
      'prescriptions', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'document_id', p.document_id, 'prescribed_on', p.prescribed_on, 'doctor', p.doctor, 'facility', p.facility,
        'document_title', d.title, 'document_date', d.document_date, 'document_source', d.source,
        'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'strength', i.strength, 'form', i.form, 'frequency', i.frequency, 'timing', i.timing,
          'duration', i.duration, 'confidence', i.confidence, 'confirmed', i.confirmed) order by i.position) from public.prescription_items i where i.prescription_id = p.id and i.user_id = u), '[]'::jsonb))
        order by coalesce(p.prescribed_on, d.document_date) desc nulls last)
        from public.prescriptions p left join public.documents d on d.id = p.document_id and d.user_id = u where p.user_id = u), '[]'::jsonb));
    out := out || jsonb_build_object('medicines', part); n := n + jsonb_array_length(part->'items') + jsonb_array_length(part->'prescriptions');
  end if;
  if 'history' = any (s.scopes) then
    part := jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'title', r.title, 'status', r.status, 'certainty', r.certainty,
        'severity', r.severity, 'onset', r.onset, 'category', r.category, 'notes', left(coalesce(r.details->>'notes', r.details->>'note'), 300), 'source', r.source,
        'source_document_id', r.source_document_id, 'updated_at', r.updated_at) order by r.kind, r.onset desc nulls last, r.title)
      from public.health_records r where r.user_id = u and r.kind <> 'allergy'), '[]'::jsonb));
    out := out || jsonb_build_object('history', part); n := n + jsonb_array_length(part->'items');
  end if;
  if 'labs' = any (s.scopes) then
    part := jsonb_build_object(
      'documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'category', d.category, 'document_date', d.document_date, 'provider', d.provider,
          'source', d.source, 'fields', d.fields, 'page_count', d.page_count, 'created_at', d.created_at) order by d.document_date desc nulls last)
        from public.documents d where d.user_id = u and d.category = 'Lab report'), '[]'::jsonb),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'document_id', l.document_id, 'test', l.test, 'value', l.value, 'unit', l.unit,
          'reference_range', l.reference_range, 'flag', l.flag, 'confidence', l.confidence, 'origin', l.origin, 'created_at', l.created_at))
        from (select * from public.lab_results where user_id = u order by created_at desc limit 400) l
        join public.documents d on d.id = l.document_id and d.user_id = u and d.category = 'Lab report'), '[]'::jsonb));
    out := out || jsonb_build_object('labs', part); n := n + jsonb_array_length(part->'rows');
  end if;
  if 'documents' = any (s.scopes) then
    part := jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'category', d.category, 'document_date', d.document_date,
        'provider', d.provider, 'source', d.source, 'page_count', d.page_count, 'created_at', d.created_at,
        'has_file', exists (select 1 from public.document_files f where f.document_id = d.id and f.user_id = u),
        'text_pages', (select count(*) from public.document_pages pg where pg.document_id = d.id and pg.user_id = u and length(trim(pg.text)) > 0),
        'lab_rows', (select count(*) from public.lab_results l where l.document_id = d.id and l.user_id = u),
        'has_details', d.fields is not null and d.fields <> '{}'::jsonb, 'has_ai_reading', jsonb_typeof(d.extraction) = 'object')
        order by d.document_date desc nulls last, d.created_at desc) from public.documents d where d.user_id = u), '[]'::jsonb), 'files_shared', false);
    out := out || jsonb_build_object('documents', part); n := n + jsonb_array_length(part->'items');
  end if;
  insert into private.record_access_log (share_id, patient_id, practitioner_id, scope, items) values (s.id, u, p_doctor, p_purpose, n);
  return out;
end $$;

-- One source, re-checked: the item must belong to the share's patient and fall within what was shared.
create or replace function public.doctor_brief_source(p_doctor uuid, p_share uuid, p_kind text, p_id uuid, p_page int) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare s private.record_shares; u uuid; d public.documents; out jsonb; r public.health_records;
begin
  s := private.brief_share(p_doctor, p_share);
  u := s.patient_id;
  if p_kind = 'lab' then
    if not ('labs' = any (s.scopes)) then raise exception 'that part was not shared' using errcode = '42501'; end if;
    select jsonb_build_object('id', l.id, 'test', l.test, 'value', l.value, 'unit', l.unit, 'reference_range', l.reference_range, 'flag', l.flag, 'confidence', l.confidence,
      'origin', l.origin, 'created_at', l.created_at, 'document_id', l.document_id) into out
      from public.lab_results l join public.documents x on x.id = l.document_id and x.user_id = u and x.category = 'Lab report' where l.id = p_id and l.user_id = u;
    if out is null then raise exception 'not found' using errcode = 'P0002'; end if;
    select * into d from public.documents where id = (out->>'document_id')::uuid;
  elsif p_kind = 'record' then
    select * into r from public.health_records where id = p_id and user_id = u;
    if r.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
    if not ((r.kind = 'allergy' and 'allergies' = any (s.scopes)) or (r.kind <> 'allergy' and 'history' = any (s.scopes))) then raise exception 'that part was not shared' using errcode = '42501'; end if;
    out := jsonb_build_object('id', r.id, 'kind', r.kind, 'title', r.title, 'status', r.status, 'certainty', r.certainty, 'severity', r.severity, 'onset', r.onset, 'category', r.category,
      'reaction', left(r.details->>'reaction', 200), 'notes', left(coalesce(r.details->>'notes', r.details->>'note'), 300), 'source', r.source, 'created_at', r.created_at, 'updated_at', r.updated_at,
      'changes', (select coalesce(jsonb_agg(jsonb_build_object('action', c.action, 'fields', to_jsonb(c.fields), 'at', c.changed_at) order by c.changed_at desc), '[]'::jsonb)
        from (select * from public.health_record_changes where record_id = r.id and user_id = u order by changed_at desc limit 10) c));
    if r.source_document_id is not null then select * into d from public.documents where id = r.source_document_id and user_id = u; end if;
  elsif p_kind = 'medicine' then
    if not ('medicines' = any (s.scopes)) then raise exception 'that part was not shared' using errcode = '42501'; end if;
    select jsonb_build_object('id', m.id, 'name', m.name, 'strength', m.strength, 'dose', m.dose, 'status', m.status, 'start_date', m.start_date, 'end_date', m.end_date,
      'prescriber', m.prescriber, 'source_raw', left(m.source_raw, 500), 'source_confidence', m.source_confidence, 'created_at', m.created_at, 'updated_at', m.updated_at,
      'source_document_id', m.source_document_id) into out from public.medicines m where m.id = p_id and m.user_id = u;
    if out is null then raise exception 'not found' using errcode = 'P0002'; end if;
    if out->>'source_document_id' is not null then select * into d from public.documents where id = (out->>'source_document_id')::uuid and user_id = u; end if;
  elsif p_kind = 'prescription' then
    if not ('medicines' = any (s.scopes)) then raise exception 'that part was not shared' using errcode = '42501'; end if;
    select jsonb_build_object('id', p.id, 'prescribed_on', p.prescribed_on, 'doctor', p.doctor, 'facility', p.facility, 'document_id', p.document_id,
      'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'strength', i.strength, 'frequency', i.frequency, 'timing', i.timing, 'duration', i.duration,
        'raw_text', left(i.raw_text, 300), 'confidence', i.confidence, 'confirmed', i.confirmed) order by i.position) from public.prescription_items i where i.prescription_id = p.id and i.user_id = u), '[]'::jsonb))
      into out from public.prescriptions p where p.id = p_id and p.user_id = u;
    if out is null then raise exception 'not found' using errcode = 'P0002'; end if;
    if out->>'document_id' is not null then select * into d from public.documents where id = (out->>'document_id')::uuid and user_id = u; end if;
  elsif p_kind in ('document', 'page') then
    select * into d from public.documents where id = p_id and user_id = u;
    if d.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
    if not private.brief_doc_in_scope(s, d) then raise exception 'that part was not shared' using errcode = '42501'; end if;
    if p_kind = 'page' then
      if not s.include_report_text then raise exception 'the patient did not share report text' using errcode = '42501'; end if;
      select jsonb_build_object('page', pg.page, 'text', left(pg.text, 8000), 'truncated', length(pg.text) > 8000, 'read_by', pg.source, 'extractor', pg.extractor, 'read_at', pg.created_at) into out
        from public.document_pages pg where pg.document_id = d.id and pg.user_id = u and pg.page = p_page;
      if out is null then raise exception 'not found' using errcode = 'P0002'; end if;
    else
      out := jsonb_build_object('pages_with_text', (select coalesce(jsonb_agg(pg.page order by pg.page), '[]'::jsonb) from public.document_pages pg
        where pg.document_id = d.id and pg.user_id = u and length(trim(pg.text)) > 0), 'has_file', exists (select 1 from public.document_files f where f.document_id = d.id and f.user_id = u));
    end if;
  else raise exception 'unknown source' using errcode = '22023';
  end if;
  insert into private.record_access_log (share_id, patient_id, practitioner_id, scope, items) values (s.id, u, p_doctor, 'source', 1);
  return jsonb_build_object('kind', p_kind, 'item', out,
    -- the document a source came from: shown only if that document is itself within the share
    'document', case when d.id is not null and private.brief_doc_in_scope(s, d) then jsonb_build_object('id', d.id, 'title', d.title, 'category', d.category, 'document_date', d.document_date,
      'provider', d.provider, 'source', d.source, 'page_count', d.page_count, 'created_at', d.created_at) end,
    'report_text', s.include_report_text, 'read_at', now());
end $$;

do $$ declare f text; begin
  foreach f in array array['share_create(uuid, text, jsonb)', 'share_list(uuid)', 'doctor_shares(uuid)', 'doctor_brief_data(uuid, uuid, text)', 'doctor_brief_source(uuid, uuid, text, uuid, integer)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['brief_share(uuid, uuid)', 'brief_doc_in_scope(private.record_shares, public.documents)'] loop
    execute format('revoke all on function private.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- ───────────── the `doctor_brief` switch (off, Founder only) ─────────────
alter table private.feature_flags drop constraint if exists feature_flags_key_check;
alter table private.feature_flags add constraint feature_flags_key_check
  check (key in ('registrations', 'document_upload', 'pdf_reading', 'sample_data', 'ai_assistant', 'ai_gateway', 'ai_orchestrator', 'ai_actions', 'guardian', 'doctor_onboarding', 'record_sharing', 'doctor_brief', 'maintenance'));
insert into private.feature_flags (key, enabled) values ('doctor_brief', false) on conflict (key) do nothing;

create or replace function public.admin_set_flag(p_actor uuid, p_key text, p_enabled boolean, p_message text, p_reason text, p_request text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare r text; old jsonb;
begin
  r := private.require(p_actor, case when p_key = 'maintenance' then 'maintenance.manage' when p_key in ('ai_assistant', 'ai_gateway', 'ai_orchestrator', 'ai_actions', 'guardian', 'doctor_onboarding', 'record_sharing', 'doctor_brief') then 'ai.manage' else 'flags.manage' end);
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
revoke all on function public.admin_set_flag(uuid, text, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_set_flag(uuid, text, boolean, text, text, text) to service_role;
