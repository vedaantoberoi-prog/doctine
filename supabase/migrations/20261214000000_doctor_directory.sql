-- Doctine · the doctor directory (14 Dec 2026). Builds on 20261126000000_doctor_onboarding, 20261127000000_record_sharing
-- and 20261213010000_doctor_brief.
--
-- A signed-in patient can find a VERIFIED doctor who has chosen to be listed, read the registration details the
-- telemedicine guidelines ask platforms to show, and start a share with that doctor without being handed a code.
-- What this does NOT do: booking, consultations, payments, video, ratings or rankings. The list is alphabetical.
--
--   * private.practitioners.listed: the doctor's own choice (off by default; existing doctors are not listed). Only a
--     VERIFIED, unexpired doctor can turn it on, with an explicit confirmation. It turns itself off whenever the status
--     leaves VERIFIED (suspension, lapse, rejection), so re-verification never re-lists anyone silently.
--   * private.practitioners.directory_id: a separate random id used in the directory and when sharing from it, so the
--     doctor's account id never leaves the server.
--   * private.practitioners.practice_city: optional, set with the listing (the application itself is locked once verified).
--   * Every listing change is recorded in private.practitioner_listing_events (append-only), for support and audit.
--   * share_create accepts {"doctor": <directory_id>} instead of a code, for listed doctors only; every other rule of
--     sharing is unchanged (verified and unexpired, 1/7/30 days, explicit confirmation, one active share per doctor,
--     at most 10, report text only with labs/documents).
--   * The `doctor_directory` switch (off, Founder only) gates the server side; the server also requires
--     `record_sharing`, since the directory is only a way into sharing.
-- All functions are executable by service_role only; the server calls them with the id it verified from the sign-in token.
-- Rollback: supabase/rollback/20261214000000_doctor_directory_down.sql

alter table private.practitioners add column if not exists listed boolean not null default false;
alter table private.practitioners add column if not exists listed_at timestamptz;
alter table private.practitioners add column if not exists directory_id uuid not null default gen_random_uuid();
alter table private.practitioners add column if not exists practice_city text;
alter table private.practitioners drop constraint if exists practitioners_practice_city_check;
alter table private.practitioners add constraint practitioners_practice_city_check
  check (practice_city is null or (char_length(practice_city) between 2 and 60 and practice_city ~ '^[[:alpha:] .''()-]+$'));
alter table private.practitioners drop constraint if exists practitioners_listed_verified;
alter table private.practitioners add constraint practitioners_listed_verified check (not listed or status = 'VERIFIED');
create unique index if not exists practitioners_directory_id on private.practitioners (directory_id);
create index if not exists practitioners_listed on private.practitioners (listed, full_name) where listed;

create table if not exists private.practitioner_listing_events (
  id       bigserial primary key,
  user_id  uuid not null references private.practitioners (user_id) on delete cascade,
  listed   boolean not null,
  city     text,
  by_kind  text not null check (by_kind in ('doctor', 'system')),
  reason   text check (reason is null or char_length(reason) <= 300),
  at       timestamptz not null default now()
);
create index if not exists practitioner_listing_events_user on private.practitioner_listing_events (user_id, at);
alter table private.practitioner_listing_events enable row level security;
alter table private.practitioner_listing_events force row level security;
revoke all on private.practitioner_listing_events from public, anon, authenticated;
revoke all on sequence private.practitioner_listing_events_id_seq from public, anon, authenticated;
create or replace function private.listing_events_append_only() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from private.practitioners where user_id = old.user_id) then return old; end if; -- account deletion cascade
  raise exception 'listing events can not be changed' using errcode = '42501';
end $$;
drop trigger if exists practitioner_listing_events_no_change on private.practitioner_listing_events;
create trigger practitioner_listing_events_no_change before update or delete on private.practitioner_listing_events for each row execute function private.listing_events_append_only();

-- Leaving VERIFIED (suspended, lapsed, rejected, sent back) always unlists. Runs before the check constraint.
create or replace function private.practitioner_unlist_on_status() returns trigger language plpgsql set search_path = pg_catalog, private as $$
begin
  if new.status is distinct from 'VERIFIED' and old.listed then
    new.listed := false;
    insert into private.practitioner_listing_events (user_id, listed, city, by_kind, reason)
    values (new.user_id, false, new.practice_city, 'system', 'No longer verified (' || new.status || ')');
  end if;
  return new;
end $$;
drop trigger if exists practitioners_unlist_on_status on private.practitioners;
create trigger practitioners_unlist_on_status before update of status on private.practitioners for each row execute function private.practitioner_unlist_on_status();

-- Listed now: the one definition every directory read uses.
create or replace function private.directory_visible(p private.practitioners) returns boolean language sql stable set search_path = pg_catalog as $$
  select p.listed and p.status = 'VERIFIED' and p.expires_at is not null and p.expires_at > now() $$;

-- What a patient sees in the directory: registration details (as on the register) and what the doctor wrote in the
-- verified application. Never the account id, email, documents, consultation modes (consultations aren't open) or
-- anything about who shares with the doctor.
create or replace function private.directory_card(p private.practitioners) returns jsonb language sql stable set search_path = pg_catalog, private as $$
  select jsonb_build_object('id', p.directory_id, 'name', p.full_name, 'registration_number', p.registration_number,
    'registration_council', p.registration_council, 'registration_year', p.registration_year,
    'qualifications', (select coalesce(jsonb_agg(jsonb_build_object('degree', q->>'degree', 'institution', q->>'institution', 'year', (q->>'year')::int)), '[]'::jsonb) from jsonb_array_elements(p.qualifications) q),
    'specialties', to_jsonb(p.specialties), 'languages', to_jsonb(p.languages), 'experience_years', p.experience_years,
    'bio', p.bio, 'city', p.practice_city, 'verified', true, 'verified_at', p.verified_at, 'verified_until', p.expires_at) $$;

-- ───────────── the doctor's side ─────────────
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

-- ───────────── the patient's side ─────────────
-- Filters: specialty and language (exact, from the doctor's own lists), city and name (contains, case-insensitive).
-- Alphabetical by name; at most 20 per page. The patient never sees themselves.
create or replace function public.directory_search(p_patient uuid, p jsonb) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
declare lim int := 20; off int := greatest(0, least(coalesce((p->>'offset')::int, 0), 1000));
  sp text := nullif(trim(coalesce(p->>'specialty', '')), ''); lg text := nullif(trim(coalesce(p->>'language', '')), '');
  ct text := nullif(trim(coalesce(p->>'city', '')), ''); nm text := nullif(trim(coalesce(p->>'q', '')), '');
  esc text := '\'; rows jsonb; total int;
begin
  if char_length(coalesce(sp, '')) > 60 or char_length(coalesce(lg, '')) > 40 or char_length(coalesce(ct, '')) > 60 or char_length(coalesce(nm, '')) > 80 then
    raise exception 'search terms are too long' using errcode = '22023';
  end if;
  ct := replace(replace(replace(ct, esc, esc || esc), '%', esc || '%'), '_', esc || '_');
  nm := replace(replace(replace(nm, esc, esc || esc), '%', esc || '%'), '_', esc || '_');
  with hits as (
    select p2.* from private.practitioners p2
    where private.directory_visible(p2) and p2.user_id <> p_patient
      and (sp is null or sp = any (p2.specialties)) and (lg is null or lg = any (p2.languages))
      and (ct is null or p2.practice_city ilike '%' || ct || '%' escape '\')
      and (nm is null or p2.full_name ilike '%' || nm || '%' escape '\'))
  select (select count(*) from hits), (select coalesce(jsonb_agg(private.directory_card(h) order by lower(h.full_name), h.directory_id), '[]'::jsonb)
    from (select * from hits order by lower(full_name), directory_id offset off limit lim) h)
  into total, rows;
  return jsonb_build_object('doctors', rows, 'total', total, 'offset', off, 'limit', lim,
    'specialties', (select coalesce(jsonb_agg(distinct s order by s), '[]'::jsonb) from private.practitioners p3, unnest(p3.specialties) s where private.directory_visible(p3) and p3.user_id <> p_patient),
    'languages', (select coalesce(jsonb_agg(distinct l order by l), '[]'::jsonb) from private.practitioners p3, unnest(p3.languages) l where private.directory_visible(p3) and p3.user_id <> p_patient));
end $$;

create or replace function public.directory_doctor(p_patient uuid, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
declare d private.practitioners;
begin
  select * into d from private.practitioners where directory_id = p_id;
  if d.user_id is null or not private.directory_visible(d) or d.user_id = p_patient then raise exception 'not found' using errcode = 'P0002'; end if;
  return private.directory_card(d) || jsonb_build_object('already_sharing', exists (select 1 from private.record_shares s where s.patient_id = p_patient and s.practitioner_id = d.user_id and s.revoked_at is null and s.expires_at > now()));
end $$;

-- Sharing: by the doctor's code (as before) or, for a listed doctor, by directory id. Everything else unchanged.
create or replace function public.share_create(p_patient uuid, p_code text, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare d private.practitioners; days int := (p->>'days')::int; sid uuid; did uuid;
  sc text[] := (select coalesce(array_agg(distinct s), '{}') from jsonb_array_elements_text(coalesce(p->'scopes', '[]'::jsonb)) s);
  rt boolean := coalesce((p->>'report_text')::boolean, false); ai boolean := coalesce((p->>'ai_summary')::boolean, false);
begin
  if nullif(trim(coalesce(p_code, '')), '') is not null then
    select * into d from private.practitioners where share_code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
    if d.user_id is null or d.status <> 'VERIFIED' or d.expires_at <= now() or d.user_id = p_patient then raise exception 'not found' using errcode = 'P0002'; end if;
  else
    begin did := (p->>'doctor')::uuid; exception when others then did := null; end;
    if did is null then raise exception 'not found' using errcode = 'P0002'; end if;
    select * into d from private.practitioners where directory_id = did;
    if d.user_id is null or not private.directory_visible(d) or d.user_id = p_patient then raise exception 'not found' using errcode = 'P0002'; end if;
  end if;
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

-- ───────────── the `doctor_directory` switch (off, Founder only) ─────────────
alter table private.feature_flags drop constraint if exists feature_flags_key_check;
alter table private.feature_flags add constraint feature_flags_key_check
  check (key in ('registrations', 'document_upload', 'pdf_reading', 'sample_data', 'ai_assistant', 'ai_gateway', 'ai_orchestrator', 'ai_actions', 'guardian', 'doctor_onboarding', 'record_sharing', 'doctor_brief', 'doctor_directory', 'maintenance'));
insert into private.feature_flags (key, enabled) values ('doctor_directory', false) on conflict (key) do nothing;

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

-- ───────────── grants: the server only ─────────────
do $$
declare f text;
begin
  foreach f in array array['practitioner_listing(uuid)', 'practitioner_set_listing(uuid, jsonb)', 'directory_search(uuid, jsonb)', 'directory_doctor(uuid, uuid)',
    'share_create(uuid, text, jsonb)', 'admin_set_flag(uuid, text, boolean, text, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['directory_visible(private.practitioners)', 'directory_card(private.practitioners)', 'practitioner_unlist_on_status()', 'listing_events_append_only()'] loop
    execute format('revoke all on function private.%s from public, anon, authenticated', f);
  end loop;
end $$;
