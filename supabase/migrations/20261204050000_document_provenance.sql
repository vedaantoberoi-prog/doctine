-- Doctine · document provenance in the search index (2026-12-04).
--
-- Until now, the details of a scanned document were indexed as "confirmed by the person" as soon as the AI read them,
-- even though the app shows them as "Read automatically · not yet checked" until the person uses Check details (the app
-- then saves the document with source 'manual'). The index, and through it the assistant, therefore presented
-- unchecked AI readings as confirmed facts. Now:
--   * private.index_document labels a document's details as an AI reading ('ai_extracted_unconfirmed') while its
--     source is 'scan', and as confirmed only once the person has checked them;
--   * private.reindex_document also re-indexes when the source changes (the moment the person checks the details);
--   * every scanned, unchecked document is re-indexed once, below.
-- The server code makes the same distinction (netlify/lib/gateway/labs.mjs observations()).
-- Nothing in anyone's records is changed: only the derived search pieces are rebuilt.
-- Rollback: supabase/rollback/20261204050000_document_provenance_down.sql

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
              head || ' Page ' || pg.page || '.', case when pg.source = 'ai_transcription' then 'ai_extracted_unconfirmed' else 'document_text' end);
    end loop;
  end loop;
end $$;
revoke all on function private.index_document(uuid) from public, anon, authenticated;

create or replace function private.reindex_document() returns trigger language plpgsql security definer
  set search_path = public, extensions, pg_temp as $$
begin
  if tg_table_name = 'documents' then
    if tg_op = 'UPDATE' and (new.fields, new.extraction, new.title, new.category, new.document_date, new.provider, new.source)
       is not distinct from (old.fields, old.extraction, old.title, old.category, old.document_date, old.provider, old.source) then return new; end if;
    perform private.index_document(new.id);
    return new;
  end if;
  -- document_pages: the document may already be gone (deleted with its account or by the person)
  perform private.index_document(coalesce(new.document_id, old.document_id));
  return coalesce(new, old);
end $$;
revoke all on function private.reindex_document() from public, anon, authenticated;

do $$ declare r record; begin
  for r in select id from public.documents where source = 'scan' loop perform private.index_document(r.id); end loop;
end $$;
