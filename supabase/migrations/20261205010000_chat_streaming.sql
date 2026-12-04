-- Doctine · streamed answers in the assistant activity log (2026-12-05). Additive: nullable columns, a wider guard
-- list, and the admin summary's response-time figures. Still metadata only: no message, no answer, no account.
--   delivery          json (the whole answer at once) | stream (released sentence by sentence after the output check)
--                     | hold (streamed from the provider, shown only once the whole answer was checked)
--   stream_end        complete | interrupted | cancelled (the person pressed Stop or left) | error | stopped_by_guard
--   ttft_ms           provider request → first text from the model (time to first token)
--   first_release_ms  request received → first answer text sent to the person (streamed answers)
--   input_tokens, output_tokens   the provider's usage counts (for cost)
--   scope_ms, context_ms, knowledge_ms   time spent deciding scope, reading the person's records, searching sources
--   guard             adds stream_stopped: the output check stopped a streamed answer part-way and it was rewritten
-- Rollback: supabase/rollback/20261205010000_chat_streaming_down.sql

alter table private.ai_chat_events
  add column if not exists delivery text check (delivery is null or delivery in ('json', 'stream', 'hold')),
  add column if not exists stream_end text check (stream_end is null or stream_end in ('complete', 'interrupted', 'cancelled', 'error', 'stopped_by_guard')),
  add column if not exists ttft_ms int check (ttft_ms is null or ttft_ms between 0 and 600000),
  add column if not exists first_release_ms int check (first_release_ms is null or first_release_ms between 0 and 600000),
  add column if not exists input_tokens int check (input_tokens is null or input_tokens between 0 and 600000),
  add column if not exists output_tokens int check (output_tokens is null or output_tokens between 0 and 600000),
  add column if not exists scope_ms int check (scope_ms is null or scope_ms between 0 and 600000),
  add column if not exists context_ms int check (context_ms is null or context_ms between 0 and 600000),
  add column if not exists knowledge_ms int check (knowledge_ms is null or knowledge_ms between 0 and 600000);
alter table private.ai_chat_events drop constraint if exists ai_chat_events_guard_check;
alter table private.ai_chat_events add constraint ai_chat_events_guard_check check (guard is null or guard in ('pressure', 'output_retry', 'output_blocked', 'stream_stopped'));

create or replace function public.ai_chat_event_add(p_row jsonb) returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if jsonb_typeof(p_row) <> 'object' then return false; end if;
  insert into private.ai_chat_events (status, error, urgency, safety, context_source, context_items, knowledge, sources, ms, model, env, intent, prompt_version, guard, scope_method,
    delivery, stream_end, ttft_ms, first_release_ms, input_tokens, output_tokens, scope_ms, context_ms, knowledge_ms)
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
    case when p_row->>'guard' in ('pressure', 'output_retry', 'output_blocked', 'stream_stopped') then p_row->>'guard' end,
    case when p_row->>'scope_method' in ('rules', 'model', 'fallback') then p_row->>'scope_method' end,
    case when p_row->>'delivery' in ('json', 'stream', 'hold') then p_row->>'delivery' end,
    case when p_row->>'stream_end' in ('complete', 'interrupted', 'cancelled', 'error', 'stopped_by_guard') then p_row->>'stream_end' end,
    case when (p_row->>'ttft_ms') ~ '^[0-9]{1,7}$' then least((p_row->>'ttft_ms')::int, 600000) end,
    case when (p_row->>'first_release_ms') ~ '^[0-9]{1,7}$' then least((p_row->>'first_release_ms')::int, 600000) end,
    case when (p_row->>'input_tokens') ~ '^[0-9]{1,7}$' then least((p_row->>'input_tokens')::int, 600000) end,
    case when (p_row->>'output_tokens') ~ '^[0-9]{1,7}$' then least((p_row->>'output_tokens')::int, 600000) end,
    case when (p_row->>'scope_ms') ~ '^[0-9]{1,7}$' then least((p_row->>'scope_ms')::int, 600000) end,
    case when (p_row->>'context_ms') ~ '^[0-9]{1,7}$' then least((p_row->>'context_ms')::int, 600000) end,
    case when (p_row->>'knowledge_ms') ~ '^[0-9]{1,7}$' then least((p_row->>'knowledge_ms')::int, 600000) end);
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
    'streaming', jsonb_build_object(
      'delivery', coalesce((select jsonb_object_agg(delivery, n) from (select delivery, count(*) n from private.ai_chat_events where at >= v_since and delivery is not null group by delivery) d), '{}'::jsonb),
      'ends', coalesce((select jsonb_object_agg(stream_end, n) from (select stream_end, count(*) n from private.ai_chat_events where at >= v_since and stream_end is not null group by stream_end) e), '{}'::jsonb),
      'ttft_p50_ms', (select percentile_disc(0.5) within group (order by ttft_ms) from private.ai_chat_events where at >= v_since and ttft_ms is not null),
      'ttft_p95_ms', (select percentile_disc(0.95) within group (order by ttft_ms) from private.ai_chat_events where at >= v_since and ttft_ms is not null),
      'first_text_p50_ms', (select percentile_disc(0.5) within group (order by first_release_ms) from private.ai_chat_events where at >= v_since and first_release_ms is not null),
      'first_text_p95_ms', (select percentile_disc(0.95) within group (order by first_release_ms) from private.ai_chat_events where at >= v_since and first_release_ms is not null),
      'avg_output_tokens', (select round(avg(output_tokens)) from private.ai_chat_events where at >= v_since and output_tokens is not null),
      'context_p50_ms', (select percentile_disc(0.5) within group (order by context_ms) from private.ai_chat_events where at >= v_since and context_ms is not null),
      'scope_p50_ms', (select percentile_disc(0.5) within group (order by scope_ms) from private.ai_chat_events where at >= v_since and scope_ms is not null)),
    'hourly', coalesce((select jsonb_agg(h order by h.hour) from (
      select date_trunc('hour', at) as hour, count(*) filter (where status < 400) as ok, count(*) filter (where status >= 400) as failed
      from private.ai_chat_events where at >= v_since group by 1) h), '[]'::jsonb));
end $$;

revoke all on function public.ai_chat_event_add(jsonb), public.admin_ai_chat_activity(uuid, int) from public, anon, authenticated;
grant execute on function public.ai_chat_event_add(jsonb), public.admin_ai_chat_activity(uuid, int) to service_role;
