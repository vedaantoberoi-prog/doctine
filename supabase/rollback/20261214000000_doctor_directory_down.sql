-- Doctine · rollback of 20261214000000_doctor_directory (the doctor directory).
-- Unlists everyone, removes the directory functions, the listing columns and history, and the `doctor_directory`
-- switch, and restores share_create and admin_set_flag exactly as 20261213010000_doctor_brief defined them.
-- Shares already created from the directory stay (they are ordinary shares; the patient can stop them as usual).

drop function if exists public.directory_search(uuid, jsonb);
drop function if exists public.directory_doctor(uuid, uuid);
drop function if exists public.practitioner_set_listing(uuid, jsonb);
drop function if exists public.practitioner_listing(uuid);
drop trigger if exists practitioners_unlist_on_status on private.practitioners;
drop function if exists private.practitioner_unlist_on_status();
drop function if exists private.directory_card(private.practitioners);
drop function if exists private.directory_visible(private.practitioners);
drop table if exists private.practitioner_listing_events;
drop function if exists private.listing_events_append_only();
drop index if exists private.practitioners_listed;
drop index if exists private.practitioners_directory_id;
alter table private.practitioners drop constraint if exists practitioners_listed_verified;
alter table private.practitioners drop constraint if exists practitioners_practice_city_check;
alter table private.practitioners drop column if exists listed, drop column if exists listed_at, drop column if exists directory_id, drop column if exists practice_city;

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

delete from private.feature_flags where key = 'doctor_directory';
alter table private.feature_flags drop constraint if exists feature_flags_key_check;
alter table private.feature_flags add constraint feature_flags_key_check
  check (key in ('registrations', 'document_upload', 'pdf_reading', 'sample_data', 'ai_assistant', 'ai_gateway', 'ai_orchestrator', 'ai_actions', 'guardian', 'doctor_onboarding', 'record_sharing', 'doctor_brief', 'maintenance'));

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

revoke all on function public.share_create(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.share_create(uuid, text, jsonb) to service_role;
revoke all on function public.admin_set_flag(uuid, text, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_set_flag(uuid, text, boolean, text, text, text) to service_role;
