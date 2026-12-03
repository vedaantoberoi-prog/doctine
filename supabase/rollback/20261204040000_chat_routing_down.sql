-- Rollback for 20261204040000_chat_routing.sql. Puts back the writer and admin summary from 20261130000000_knowledge
-- (copied below) and removes the three columns. Rows with context_source
-- 'not_needed' are relabelled 'none' first so the older check can be restored. Production needs the owner's approval.
-- the writer and summary as they were
create or replace function public.ai_chat_event_add(p_row jsonb) returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if jsonb_typeof(p_row) <> 'object' then return false; end if;
  insert into private.ai_chat_events (status, error, urgency, safety, context_source, context_items, knowledge, sources, ms, model, env)
  values (case when (p_row->>'status') ~ '^[1-5][0-9]{2}$' then (p_row->>'status')::int else 500 end,
    case when (p_row->>'error') ~ '^[a-z_]{1,40}$' then p_row->>'error' end,
    case when p_row->>'urgency' in ('routine', 'same_day', 'emergency') then p_row->>'urgency' end,
    case when p_row->>'safety' in ('rule', 'model', 'child_dose') then p_row->>'safety' end,
    case when p_row->>'context_source' in ('server', 'client', 'none', 'unavailable') then p_row->>'context_source' else 'none' end,
    case when (p_row->>'context_items') ~ '^[0-9]{1,3}$' then least((p_row->>'context_items')::int, 200) else 0 end,
    case when (p_row->>'knowledge') ~ '^[a-z_]{1,20}$' then p_row->>'knowledge' else 'off' end,
    case when (p_row->>'sources') ~ '^[0-9]{1,2}$' then least((p_row->>'sources')::int, 20) else 0 end,
    case when (p_row->>'ms') ~ '^[0-9]{1,6}$' then least((p_row->>'ms')::int, 600000) end,
    nullif(left(regexp_replace(lower(coalesce(p_row->>'model', '')), '[^a-z0-9.-]', '', 'g'), 60), ''),
    nullif(left(regexp_replace(lower(coalesce(p_row->>'env', '')), '[^a-z]', '', 'g'), 20), ''));
  if random() < 0.01 then delete from private.ai_chat_events where at < now() - interval '30 days'; end if;
  return true;
end $$;

create or replace function public.admin_ai_chat_activity(p_actor uuid, p_hours int default 24) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, private, public as $$
declare v_since timestamptz := now() - make_interval(hours => greatest(1, least(coalesce(p_hours, 24), 720)));
begin
  perform private.require(p_actor, 'health.view');
  return jsonb_build_object(
    'since', v_since,
    'replies', (select count(*) from private.ai_chat_events where at >= v_since and status < 400),
    'failed', (select count(*) from private.ai_chat_events where at >= v_since and status >= 400),
    'errors', coalesce((select jsonb_object_agg(error, n) from (select error, count(*) n from private.ai_chat_events where at >= v_since and error is not null group by error) e), '{}'::jsonb),
    'emergency', (select count(*) from private.ai_chat_events where at >= v_since and urgency = 'emergency'),
    'safety', coalesce((select jsonb_object_agg(safety, n) from (select safety, count(*) n from private.ai_chat_events where at >= v_since and safety is not null group by safety) s), '{}'::jsonb),
    'context', coalesce((select jsonb_object_agg(context_source, n) from (select context_source, count(*) n from private.ai_chat_events where at >= v_since group by context_source) c), '{}'::jsonb),
    'with_sources', (select count(*) from private.ai_chat_events where at >= v_since and sources > 0),
    'knowledge', coalesce((select jsonb_object_agg(knowledge, n) from (select knowledge, count(*) n from private.ai_chat_events where at >= v_since group by knowledge) k), '{}'::jsonb),
    'p50_ms', (select percentile_disc(0.5) within group (order by ms) from private.ai_chat_events where at >= v_since and ms is not null),
    'p95_ms', (select percentile_disc(0.95) within group (order by ms) from private.ai_chat_events where at >= v_since and ms is not null),
    'last_at', (select max(at) from private.ai_chat_events),
    'hourly', coalesce((select jsonb_agg(h order by h.hour) from (
      select date_trunc('hour', at) as hour, count(*) filter (where status < 400) as ok, count(*) filter (where status >= 400) as failed
      from private.ai_chat_events where at >= v_since group by 1) h), '[]'::jsonb));
end $$;


update private.ai_chat_events set context_source = 'none' where context_source = 'not_needed';
alter table private.ai_chat_events drop constraint if exists ai_chat_events_context_source_check;
alter table private.ai_chat_events add constraint ai_chat_events_context_source_check check (context_source in ('server', 'client', 'none', 'unavailable'));
alter table private.ai_chat_events drop column if exists guard;
alter table private.ai_chat_events drop column if exists prompt_version;
alter table private.ai_chat_events drop column if exists intent;
