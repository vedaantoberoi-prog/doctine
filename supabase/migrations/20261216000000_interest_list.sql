-- Doctine · interest list (2026-12-16). Two public forms on doctine.com write here, through /api/interest only:
--   * doctors registering interest in the doctor network (registering is NOT verification; verification is the
--     separate five-check process in 20261215000000_doctor_pilot.sql);
--   * people asking to hear when consultations open.
-- No browser can read or write the table. The server function validates and calls public.submit_interest with the
-- service key; operators with doctors.view read it through public.admin_interest_list, and every read is logged.
-- Entries are kept for 12 months, then removed. Undo: supabase/rollback/20261216000000_interest_list_down.sql.

create table if not exists private.interest_list (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('doctor', 'patient')),
  full_name text not null check (char_length(full_name) between 2 and 120),
  email text not null check (char_length(email) <= 200 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  phone text check (phone is null or phone ~ '^\+?[0-9 ()-]{7,20}$'),
  speciality text check (speciality is null or char_length(speciality) <= 80),
  qualification text check (qualification is null or char_length(qualification) <= 120),
  council text check (council is null or char_length(council) <= 120),
  registration_number text check (registration_number is null or char_length(registration_number) <= 40),
  city text check (city is null or char_length(city) <= 80),
  consent_version text not null check (char_length(consent_version) <= 20),
  status text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, email),
  -- a doctor's entry needs the details a later verification would start from; a patient's needs none of them
  check (kind <> 'doctor' or (speciality is not null and qualification is not null and council is not null and registration_number is not null and city is not null))
);
alter table private.interest_list enable row level security;
revoke all on private.interest_list from public, anon, authenticated;

create or replace function public.submit_interest(p jsonb) returns boolean
language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare
  t text := p->>'kind';
  c text := nullif(btrim(coalesce(p->>'council', '')), '');
  f text := btrim(coalesce(p->>'full_name', ''));
  e text := lower(btrim(coalesce(p->>'email', '')));
  cl  text := left(btrim(regexp_replace(coalesce(p->>'city', ''), '[[:cntrl:]]', '', 'g')), 80);
begin
  if t not in ('doctor', 'patient') then raise exception 'invalid kind' using errcode = '22023'; end if;
  insert into private.interest_list as i (kind, full_name, email, phone, speciality, qualification, council, registration_number, city, consent_version)
  values (t, left(regexp_replace(f, '[[:cntrl:]]', '', 'g'), 120), e,
          nullif(btrim(coalesce(p->>'phone', '')), ''),
          nullif(left(btrim(coalesce(p->>'speciality', '')), 80), ''),
          case when t = 'doctor' then nullif(left(btrim(coalesce(p->>'qualification', '')), 120), '') end,
          case when t = 'doctor' then left(c, 120) end,
          case when t = 'doctor' then nullif(left(upper(regexp_replace(coalesce(p->>'registration_number', ''), '[^A-Za-z0-9/-]', '', 'g')), 40), '') end,
          nullif(cl, ''),
          left(coalesce(p->>'consent_version', ''), 20))
  on conflict (kind, email) do update set full_name = excluded.full_name, phone = excluded.phone, speciality = excluded.speciality,
    qualification = excluded.qualification, council = excluded.council, registration_number = excluded.registration_number,
    city = excluded.city, consent_version = excluded.consent_version, updated_at = now();
  if random() < 0.02 then delete from private.interest_list where updated_at < now() - interval '12 months'; end if;
  return true;
end $$;

create or replace function public.admin_interest_list(p_actor uuid, p_kind text, p_request text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare r text;
begin
  r := private.require(p_actor, 'doctors.view');
  if p_kind not in ('doctor', 'patient') then raise exception 'invalid kind' using errcode = '22023'; end if;
  perform private.audit(p_actor, r, 'interest.view', 'interest_list', p_kind, null, null, null, 'ok', p_request);
  return jsonb_build_object('kind', p_kind,
    'count', (select count(*) from private.interest_list where kind = p_kind),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from
      (select id, full_name, email, phone, speciality, qualification, council, registration_number, city, status, created_at, updated_at
         from private.interest_list where kind = p_kind order by created_at desc limit 500) x), '[]'::jsonb));
end $$;

revoke all on function public.submit_interest(jsonb) from public, anon, authenticated;
revoke all on function public.admin_interest_list(uuid, text, text) from public, anon, authenticated;
grant execute on function public.submit_interest(jsonb) to service_role;
grant execute on function public.admin_interest_list(uuid, text, text) to service_role;
