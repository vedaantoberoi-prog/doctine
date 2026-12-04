-- Doctine · healthcare scope in the assistant activity log (2026-12-05). Additive: wider list of intents and one new
-- nullable column. Still metadata only: no message, no answer, no account.
--   intent        adds out_of_scope | ambiguous | smalltalk (answered with fixed text, no model) and mixed | nutrition
--   scope_method  rules | model | fallback: how netlify/lib/scope.mjs decided (deterministic rules, the classifier
--                 model, or the safe fallback when the classifier failed)
-- Rollback: supabase/rollback/20261205000000_chat_scope_down.sql

alter table private.ai_chat_events drop constraint if exists ai_chat_events_intent_check;
alter table private.ai_chat_events add constraint ai_chat_events_intent_check check (intent is null or intent in
  ('emergency', 'records', 'medication', 'medical', 'current_info', 'writing', 'general', 'nutrition', 'mixed', 'out_of_scope', 'ambiguous', 'smalltalk'));
alter table private.ai_chat_events add column if not exists scope_method text check (scope_method is null or scope_method in ('rules', 'model', 'fallback'));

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

-- the admin summary gains how scope was decided (intents already include the new values through the existing query)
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

-- document_pages: page text read by text recognition on the person's device is kept too ('ocr'), and indexed as an
-- unchecked machine reading, never as confirmed text.
alter table public.document_pages drop constraint if exists document_pages_source_check;
alter table public.document_pages add constraint document_pages_source_check check (source in ('pdf_text', 'ai_transcription', 'manual', 'ocr'));

-- the indexer: identical to 20261204050000 except that 'ocr' pages are labelled as an unchecked machine reading
create or replace function private.index_document(p_doc uuid) returns void language plpgsql security definer
  set search_path = public, extensions, pg_temp as $$
declare d public.documents; head text; pos int := 0; k text; v text; x jsonb; t text; pg record; seen text[] := '{}';
begin
  delete from public.document_chunks where document_id = p_doc;
  select * into d from public.documents where id = p_doc;
  if d.id is null then return; end if;
  head := format('%s "%s"%s, %s.', d.category, d.title, coalesce(' from ' || nullif(d.provider, ''), ''),
                 coalesce('dated ' || to_char(d.document_date, 'YYYY-MM-DD'), 'undated'));
  -- the document's details: confirmed (or typed) by the person, or, while a scanned document is unchecked
  -- (source 'scan'), the AI's suggested reading. A lab table row each, keeping name, value, unit and range together.
  for k, v in select key, value #>> '{}' from jsonb_each(coalesce(d.fields, '{}'::jsonb)) where jsonb_typeof(value) in ('string', 'number') loop
    pos := pos + 1; seen := seen || lower(k);
    insert into public.document_chunks (user_id, document_id, kind, section, parent_key, position, content, context, verification)
    values (d.user_id, d.id, case when d.category = 'Lab report' then 'lab_row' else 'field' end,
            case when d.source = 'scan' then (case when d.category = 'Lab report' then 'Lab results (AI reading, not yet checked by the person)' else 'Details (AI reading, not yet checked by the person)' end)
                 else (case when d.category = 'Lab report' then 'Lab results (confirmed by the person)' else 'Details (confirmed by the person)' end) end,
            d.id || case when d.source = 'scan' then ':ai_fields' else ':confirmed' end, pos, left(k || ': ' || v, 400),
            head || ' Section: ' || case when d.category = 'Lab report' then 'lab results' else 'details' end
                 || case when d.source = 'scan' then ', AI reading not confirmed by the person.' else '.' end,
            case when d.source = 'scan' then 'ai_extracted_unconfirmed' else 'confirmed_by_person' end);
  end loop;
  -- the AI reading, labelled unconfirmed
  if jsonb_typeof(d.extraction) = 'object' then
    for x in select * from jsonb_array_elements(case when jsonb_typeof(d.extraction->'lab_results') = 'array' then d.extraction->'lab_results' else '[]'::jsonb end) loop
      continue when coalesce(x->>'test', '') = '' or lower(x->>'test') = any (seen);
      pos := pos + 1;
      insert into public.document_chunks (user_id, document_id, kind, section, parent_key, position, content, context, verification)
      values (d.user_id, d.id, 'lab_row', 'Lab results (AI reading, unconfirmed)', d.id || ':ai_labs', pos,
              left(concat_ws(' ', (x->>'test') || ':', x->>'value', nullif(x->>'unit', ''), '(reference ' || nullif(x->>'range', '') || ')', '[' || nullif(x->>'flag', '') || ']'), 400),
              head || ' Section: lab results, AI reading not confirmed by the person.', 'ai_extracted_unconfirmed');
    end loop;
    for x in select * from jsonb_array_elements(case when jsonb_typeof(d.extraction->'medicines') = 'array' then d.extraction->'medicines' else '[]'::jsonb end) loop
      pos := pos + 1;
      insert into public.document_chunks (user_id, document_id, kind, section, parent_key, position, content, context, verification)
      values (d.user_id, d.id, 'medication_line', 'Prescription lines (AI reading, unconfirmed)', d.id || ':ai_meds', pos,
              left(concat_ws(' · ', nullif(x->>'raw', ''), nullif(concat_ws(' ', x->>'name', x->>'strength', x->>'frequency', x->>'timing', x->>'duration'), '')), 400),
              head || ' Section: prescription, AI reading not confirmed by the person.', 'ai_extracted_unconfirmed');
    end loop;
    for k in select unnest(array['diagnoses', 'complaints', 'tests_advised', 'advice']) loop
      continue when coalesce(jsonb_typeof(d.extraction->k), '') <> 'array' or jsonb_array_length(d.extraction->k) = 0;
      pos := pos + 1;
      insert into public.document_chunks (user_id, document_id, kind, section, parent_key, position, content, context, verification)
      values (d.user_id, d.id, 'section', initcap(replace(k, '_', ' ')), d.id || ':ai_' || k, pos,
              left(initcap(replace(k, '_', ' ')) || ': ' || (select string_agg(e, '; ') from jsonb_array_elements_text(d.extraction->k) e), 1200),
              head || ' Section: ' || replace(k, '_', ' ') || ', AI reading not confirmed by the person.', 'ai_extracted_unconfirmed');
    end loop;
    for t in select private.split_text(d.extraction->>'transcription') loop
      pos := pos + 1;
      insert into public.document_chunks (user_id, document_id, kind, section, parent_key, position, content, context, verification)
      values (d.user_id, d.id, 'transcription', 'Transcription (AI reading)', d.id || ':transcription', pos, t,
              head || ' Section: AI transcription of the whole document, page not known.', 'ai_extracted_unconfirmed');
    end loop;
  end if;
  -- page text kept when the document was added
  for pg in select p.page, p.text, p.source from public.document_pages p where p.document_id = d.id order by p.page, p.source loop
    for t in select private.split_text(pg.text) loop
      pos := pos + 1;
      insert into public.document_chunks (user_id, document_id, page, kind, section, parent_key, position, content, context, verification)
      values (d.user_id, d.id, pg.page, 'page_text', 'Page ' || pg.page, d.id || ':page:' || pg.page, pos, t,
              head || ' Page ' || pg.page || case when pg.source = 'ocr' then ' (text recognition, not yet checked).' else '.' end, case when pg.source in ('ai_transcription', 'ocr') then 'ai_extracted_unconfirmed' else 'document_text' end);
    end loop;
  end loop;
end $$;
revoke all on function private.index_document(uuid) from public, anon, authenticated;
