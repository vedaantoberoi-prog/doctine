-- Rollback of 20261205010000_chat_streaming.sql: the activity log functions as they were in 20261205000000.
-- The new columns are kept (nullable timing metadata; dropping them would only discard measurements), and rows the
-- old guard list doesn't know ('stream_stopped') are set to 'output_retry' so the old check can be restored. No row
-- is deleted.
update private.ai_chat_events set guard = 'output_retry' where guard = 'stream_stopped';
alter table private.ai_chat_events drop constraint if exists ai_chat_events_guard_check;
alter table private.ai_chat_events add constraint ai_chat_events_guard_check check (guard is null or guard in ('pressure', 'output_retry', 'output_blocked'));

create or replace function public.ai_chat_event_add(p_row jsonb) returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if jsonb_typeof(p_row) <> 'object' then return false; end if;
  insert into private.ai_chat_events (status, error, urgency, safety, context_source, context_items, knowledge, sources, ms, model, env, intent, prompt_version, guard, scope_method)
  values (case when (p_row->>'status') ~ '^[1-5][0-9]{2}$' then (p_row->>'status')::int else 500 end,
    case when (p_row->>'error') ~ '^[a-z_]{1,40}$' then p_row->>'error' end,
    case when p_row->>'urgency' in ('routine', 'same_day', 'emergency') then p_row->>'urgency' end,
    case when p_row->>'safety' in ('rule', 'model', 'child_dose') then p_row->>'safety' end,
    case when p_row->>'context_source' in ('server', 'client', 'none', 'unavailable', 'not_needed') then p_row->>'context_source' else 'none' end,
    case when (p_row->>'context_items') ~ '^[0-9]{1,3}$' then least((p_row->>'context_items')::int, 200) else 0 end,
    case when (p_row->>'knowledge') ~ '^[a-z_]{1,20}$' then p_row->>'knowledge' else 'off' end,
    case when (p_row->>'sources') ~ '^[0-9]{1,2}$' then least((p_row->>'sources')::int, 20) else 0 end,
    case when (p_row->>'ms') ~ '^[0-9]{1,6}$' then least((p_row->>'ms')::int, 600000) end,
    nullif(left(regexp_replace(lower(coalesce(p_row->>'model', '')), '[^a-z0-9.-]', '', 'g'), 60), ''),
    nullif(left(regexp_replace(lower(coalesce(p_row->>'env', '')), '[^a-z]', '', 'g'), 20), ''),
    case when p_row->>'intent' in ('emergency', 'records', 'medication', 'medical', 'current_info', 'writing', 'general', 'nutrition', 'mixed', 'out_of_scope', 'ambiguous', 'smalltalk') then p_row->>'intent' end,
    case when (p_row->>'prompt_version') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.[0-9]{1,3}$' then p_row->>'prompt_version' end,
    case when p_row->>'guard' in ('pressure', 'output_retry', 'output_blocked') then p_row->>'guard' end,
    case when p_row->>'scope_method' in ('rules', 'model', 'fallback') then p_row->>'scope_method' end);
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
    'intents', coalesce((select jsonb_object_agg(intent, n) from (select coalesce(intent, 'unrecorded') intent, count(*) n from private.ai_chat_events where at >= v_since group by 1) i), '{}'::jsonb),
    'scope_methods', coalesce((select jsonb_object_agg(scope_method, n) from (select scope_method, count(*) n from private.ai_chat_events where at >= v_since and scope_method is not null group by scope_method) m), '{}'::jsonb),
    'guards', coalesce((select jsonb_object_agg(guard, n) from (select guard, count(*) n from private.ai_chat_events where at >= v_since and guard is not null group by guard) g), '{}'::jsonb),
    'prompt_versions', coalesce((select jsonb_object_agg(prompt_version, n) from (select prompt_version, count(*) n from private.ai_chat_events where at >= v_since and prompt_version is not null group by prompt_version) v), '{}'::jsonb),
    'with_sources', (select count(*) from private.ai_chat_events where at >= v_since and sources > 0),
    'knowledge', coalesce((select jsonb_object_agg(knowledge, n) from (select knowledge, count(*) n from private.ai_chat_events where at >= v_since group by knowledge) k), '{}'::jsonb),
    'p50_ms', (select percentile_disc(0.5) within group (order by ms) from private.ai_chat_events where at >= v_since and ms is not null),
    'p95_ms', (select percentile_disc(0.95) within group (order by ms) from private.ai_chat_events where at >= v_since and ms is not null),
    'last_at', (select max(at) from private.ai_chat_events),
    'hourly', coalesce((select jsonb_agg(h order by h.hour) from (
      select date_trunc('hour', at) as hour, count(*) filter (where status < 400) as ok, count(*) filter (where status >= 400) as failed
      from private.ai_chat_events where at >= v_since group by 1) h), '[]'::jsonb));
end $$;

revoke all on function public.ai_chat_event_add(jsonb), public.admin_ai_chat_activity(uuid, int) from public, anon, authenticated;
grant execute on function public.ai_chat_event_add(jsonb), public.admin_ai_chat_activity(uuid, int) to service_role;
