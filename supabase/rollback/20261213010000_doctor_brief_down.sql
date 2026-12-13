-- Rollback of 20261213010000_doctor_brief.sql: removes the brief functions and the `doctor_brief` switch, and puts back
-- share_create, share_list, doctor_shares, the switch list and admin_set_flag exactly as 20261127000000_record_sharing
-- defined them. Ends all brief access immediately. The columns record_shares.include_report_text / include_ai_summary are
-- KEPT (they only record what patients chose; nothing reads them after this rollback); drop them by hand if wanted:
--   alter table private.record_shares drop constraint if exists record_shares_report_text_scope;
--   alter table private.record_shares drop column if exists include_report_text, drop column if exists include_ai_summary;
-- Access-log rows with scope 'brief' or 'source' are kept: the log is a record patients were promised.
drop function if exists public.doctor_brief_data(uuid, uuid, text);
drop function if exists public.doctor_brief_source(uuid, uuid, text, uuid, integer);
drop function if exists private.brief_doc_in_scope(private.record_shares, public.documents);
drop function if exists private.brief_share(uuid, uuid);
create or replace function public.share_create(p_patient uuid, p_code text, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare d private.practitioners; days int := (p->>'days')::int; sid uuid;
  sc text[] := (select coalesce(array_agg(distinct s), '{}') from jsonb_array_elements_text(coalesce(p->'scopes', '[]'::jsonb)) s);
begin
  select * into d from private.practitioners where share_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if d.user_id is null or d.status <> 'VERIFIED' or d.expires_at <= now() or d.user_id = p_patient then raise exception 'not found' using errcode = 'P0002'; end if;
  if days not in (1, 7, 30) then raise exception 'share for 1, 7 or 30 days' using errcode = '22023'; end if;
  if (p->>'confirm')::boolean is not true then raise exception 'please confirm' using errcode = '22023'; end if;
  if exists (select 1 from private.record_shares s where s.patient_id = p_patient and s.practitioner_id = d.user_id and s.revoked_at is null and s.expires_at > now()) then
    raise exception 'you are already sharing with this doctor; stop that share first to change it' using errcode = '22023';
  end if;
  if (select count(*) from private.record_shares s where s.patient_id = p_patient and s.revoked_at is null and s.expires_at > now()) >= 10 then
    raise exception 'at most 10 active shares' using errcode = '22023';
  end if;
  insert into private.record_shares (patient_id, practitioner_id, scopes, purpose, note, expires_at)
  values (p_patient, d.user_id, sc, p->>'purpose', nullif(left(trim(coalesce(p->>'note', '')), 300), ''), now() + make_interval(days => days)) returning id into sid;
  return jsonb_build_object('ok', true, 'id', sid);
end $$;

create or replace function public.share_list(p_patient uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
begin
  return jsonb_build_object(
    'shares', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'doctor', private.doctor_public(p), 'scopes', to_jsonb(s.scopes), 'purpose', s.purpose, 'note', s.note,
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
      'created_at', s.created_at, 'expires_at', s.expires_at) order by s.created_at desc)
    from private.record_shares s where s.practitioner_id = p_doctor and private.share_active(s)), '[]'::jsonb);
end $$;

do $$ declare f text; begin
  foreach f in array array['share_create(uuid, text, jsonb)', 'share_list(uuid)', 'doctor_shares(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
delete from private.feature_flags where key = 'doctor_brief';
alter table private.feature_flags drop constraint if exists feature_flags_key_check;
alter table private.feature_flags add constraint feature_flags_key_check
  check (key in ('registrations', 'document_upload', 'pdf_reading', 'sample_data', 'ai_assistant', 'ai_gateway', 'ai_orchestrator', 'ai_actions', 'guardian', 'doctor_onboarding', 'record_sharing', 'maintenance'));
create or replace function public.admin_set_flag(p_actor uuid, p_key text, p_enabled boolean, p_message text, p_reason text, p_request text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare r text; old jsonb;
begin
  r := private.require(p_actor, case when p_key = 'maintenance' then 'maintenance.manage' when p_key in ('ai_assistant', 'ai_gateway', 'ai_orchestrator', 'ai_actions', 'guardian', 'doctor_onboarding', 'record_sharing') then 'ai.manage' else 'flags.manage' end);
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
