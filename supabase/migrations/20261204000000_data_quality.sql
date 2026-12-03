-- Doctine · data-quality checks: counts for the admin console (2026-12-04).
--
-- The checks themselves run on the server as the signed-in person (netlify/lib/quality/checks.mjs, /api/quality) and
-- the person sees their own findings. Operations only ever get one row of METADATA per check run: the version, the
-- score and how many times each finding code appeared. No account id, no record ids, no record text.
-- Additive only: one new table and two functions. Rollback: supabase/rollback/20261204000000_data_quality_down.sql

create table if not exists private.data_quality_events (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  version  text not null check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.[0-9]{1,3}$'),
  score    int not null check (score between 0 and 100),
  checked  int not null check (checked between 0 and 100),
  passed   int not null check (passed between 0 and 100 and passed <= checked),
  issues   jsonb not null default '{}'::jsonb check (jsonb_typeof(issues) = 'object' and pg_column_size(issues) <= 2000)
);
create index if not exists data_quality_events_at on private.data_quality_events (at desc);
alter table private.data_quality_events enable row level security;
alter table private.data_quality_events force row level security;
revoke all on private.data_quality_events from public, anon, authenticated;

-- Called by /api/quality with the service-role key. Unknown keys and anything that isn't "code: count" are dropped.
create or replace function public.data_quality_event_add(p_row jsonb) returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
declare v_issues jsonb := '{}'::jsonb; k text; v jsonb;
begin
  if jsonb_typeof(p_row) <> 'object' or (p_row->>'version') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.[0-9]{1,3}$'
     or (p_row->>'score') !~ '^[0-9]{1,3}$' or (p_row->>'checked') !~ '^[0-9]{1,3}$' or (p_row->>'passed') !~ '^[0-9]{1,3}$' then return false; end if;
  if jsonb_typeof(p_row->'issues') = 'object' then
    for k, v in select * from jsonb_each(p_row->'issues') loop
      if k ~ '^[a-z_]{1,40}$' and jsonb_typeof(v) = 'number' and (v::text) ~ '^[0-9]{1,3}$' then v_issues := v_issues || jsonb_build_object(k, (v::text)::int); end if;
    end loop;
  end if;
  insert into private.data_quality_events (version, score, checked, passed, issues)
  values (p_row->>'version', least((p_row->>'score')::int, 100), least((p_row->>'checked')::int, 100),
          least((p_row->>'passed')::int, (p_row->>'checked')::int, 100), v_issues);
  return true;
exception when others then return false;
end $$;

create or replace function public.admin_data_quality(p_actor uuid, p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
declare v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  perform private.require(p_actor, 'analytics.view');
  return jsonb_build_object(
    'since', v_since,
    'runs', (select count(*) from private.data_quality_events where at >= v_since),
    'avg_score', (select round(avg(score)) from private.data_quality_events where at >= v_since),
    'p25_score', (select percentile_disc(0.25) within group (order by score) from private.data_quality_events where at >= v_since),
    'last_at', (select max(at) from private.data_quality_events),
    'findings', coalesce((select jsonb_object_agg(code, jsonb_build_object('runs', runs, 'items', items)) from (
      select e.key as code, count(*) as runs, sum((e.value::text)::int) as items
      from private.data_quality_events d, jsonb_each(d.issues) e where d.at >= v_since group by e.key) f), '{}'::jsonb));
end $$;

revoke all on function public.data_quality_event_add(jsonb), public.admin_data_quality(uuid, int) from public, anon, authenticated;
grant execute on function public.data_quality_event_add(jsonb), public.admin_data_quality(uuid, int) to service_role;
