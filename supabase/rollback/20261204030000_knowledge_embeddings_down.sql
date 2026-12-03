-- Rollback for 20261204030000_knowledge_embeddings.sql. Removes meaning search and the stored vectors (made only from
-- approved public medical guidance; re-made with tools/knowledge-ingest.mjs --embed). Full-text search keeps working.
-- The pgvector extension itself is left installed. Production needs the owner's approval.
drop function if exists public.knowledge_embed_set(jsonb);
drop function if exists public.knowledge_embed_pending(text, int);
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'knowledge_search_hybrid' loop
    execute 'drop function ' || f;
  end loop;
end $$;
drop index if exists private.knowledge_chunks_embedding;
alter table private.knowledge_chunks drop column if exists embedding_model;
alter table private.knowledge_chunks drop column if exists embedding;
