-- Doctine · meaning search for APPROVED medical sources: embeddings beside the passages (2026-12-04).
--
-- Adds, only where the pgvector extension is available (Supabase has it; a plain PostgreSQL may not, and then this
-- migration changes nothing):
--   private.knowledge_chunks.embedding        vector(1024), null until made; never made of anyone's health data
--   private.knowledge_chunks.embedding_model  which model made it (search compares only vectors from the same model)
--   public.knowledge_search_hybrid(p_query, p_embedding, p_model, p_limit, p_min_similarity)
--        approved sources only; full-text and vector candidates (top 20 each, vector ones only above the similarity
--        floor) merged by reciprocal rank. Same columns as knowledge_search. Service role only (the chat server).
--   public.knowledge_embed_pending(p_model, p_limit)  passages of APPROVED sources without a vector from this model
--   public.knowledge_embed_set(p_rows jsonb)          [{id, model, embedding}] → stored. Service role only.
--   public.knowledge_vocab(p_words text[])            the words that already occur in approved guidance. Before a
--        question's search text is embedded, every other word (names, places, dates, numbers) is dropped, so the
--        embeddings provider only ever sees words from public medical guidance. Service role only. Needs no pgvector.
-- Off until EMBEDDINGS_PROVIDER is set on the server and tools/knowledge-ingest.mjs --embed has run (netlify/lib/embeddings.mjs).
-- Additive only. Rollback: supabase/rollback/20261204030000_knowledge_embeddings_down.sql

create or replace function public.knowledge_vocab(p_words text[]) returns text[]
language sql stable security definer set search_path = pg_catalog, private as $f$
  select coalesce(array_agg(w order by o), '{}') from (
    select distinct on (w) w, o from unnest(p_words[1:20]) with ordinality as u(w, o)
    where w ~ '^[a-z][a-z-]{2,30}$' and numnode(plainto_tsquery('english', w)) > 0
      and exists (select 1 from private.knowledge_chunks k join private.knowledge_sources s on s.id = k.source_id
                  where s.status = 'approved' and k.tsv @@ plainto_tsquery('english', w))
    order by w, o) x
$f$;
revoke all on function public.knowledge_vocab(text[]) from public, anon, authenticated;
grant execute on function public.knowledge_vocab(text[]) to service_role;

do $mig$
begin
  if not exists (select 1 from pg_available_extensions where name = 'vector') then
    raise notice 'pgvector is not available here: knowledge embeddings skipped';
    return;
  end if;
  if not exists (select 1 from pg_extension where extname = 'vector') then
    if exists (select 1 from pg_namespace where nspname = 'extensions') then
      create extension if not exists vector with schema extensions;
    else
      create extension if not exists vector;
    end if;
  end if;
  perform set_config('search_path', 'pg_catalog, private, public, extensions', true);

  alter table private.knowledge_chunks add column if not exists embedding vector(1024);
  alter table private.knowledge_chunks add column if not exists embedding_model text check (embedding_model is null or embedding_model ~ '^[A-Za-z0-9._/-]{2,60}$');
  create index if not exists knowledge_chunks_embedding on private.knowledge_chunks using hnsw (embedding vector_cosine_ops) where embedding is not null;

  create or replace function public.knowledge_search_hybrid(p_query text, p_embedding vector, p_model text, p_limit int default 4, p_min_similarity real default 0.5)
  returns table (chunk_id bigint, source_id uuid, publisher text, title text, url text, licence text, published date, version text, heading text, content text, rank real)
  language sql stable security definer set search_path = pg_catalog, private, public, extensions as $f$
    with q as (select websearch_to_tsquery('english', left(coalesce(p_query, ''), 500)) as tq),
    fts as (
      select k.id, row_number() over (order by ts_rank_cd(k.tsv, q.tq) desc, k.id) as r
      from q, private.knowledge_chunks k join private.knowledge_sources s on s.id = k.source_id
      where s.status = 'approved' and numnode(q.tq) > 0 and k.tsv @@ q.tq
      order by ts_rank_cd(k.tsv, q.tq) desc, k.id limit 20),
    vec as (
      select k.id, row_number() over (order by k.embedding <=> p_embedding, k.id) as r
      from private.knowledge_chunks k join private.knowledge_sources s on s.id = k.source_id
      where s.status = 'approved' and p_embedding is not null and k.embedding is not null and k.embedding_model = p_model
        and 1 - (k.embedding <=> p_embedding) >= greatest(coalesce(p_min_similarity, 0.5), 0.3)
      order by k.embedding <=> p_embedding, k.id limit 20),
    fused as (select id, sum(1.0 / (60 + r))::real as score from (select * from fts union all select * from vec) u group by id)
    select k.id, s.id, s.publisher, s.title, s.url, s.licence, s.published, s.version, k.heading, k.content, f.score
    from fused f join private.knowledge_chunks k on k.id = f.id join private.knowledge_sources s on s.id = k.source_id
    order by f.score desc, k.id
    limit least(greatest(coalesce(p_limit, 4), 1), 10)
  $f$;

  create or replace function public.knowledge_embed_pending(p_model text, p_limit int default 64)
  returns table (chunk_id bigint, heading text, content text)
  language sql stable security definer set search_path = pg_catalog, private, public, extensions as $f$
    select k.id, k.heading, k.content
    from private.knowledge_chunks k join private.knowledge_sources s on s.id = k.source_id
    where s.status = 'approved' and (k.embedding is null or k.embedding_model is distinct from p_model)
    order by k.id limit least(greatest(coalesce(p_limit, 64), 1), 256)
  $f$;

  create or replace function public.knowledge_embed_set(p_rows jsonb) returns int
  language plpgsql security definer set search_path = pg_catalog, private, public, extensions as $f$
  declare x jsonb; n int := 0;
  begin
    if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 256 then raise exception 'expected an array of at most 256 rows' using errcode = '22023'; end if;
    for x in select * from jsonb_array_elements(p_rows) loop
      if (x->>'id') !~ '^[0-9]{1,18}$' or (x->>'model') !~ '^[A-Za-z0-9._/-]{2,60}$' or jsonb_typeof(x->'embedding') <> 'array'
         or jsonb_array_length(x->'embedding') <> 1024 then raise exception 'invalid row' using errcode = '22023'; end if;
      update private.knowledge_chunks set embedding = (x->>'embedding')::vector, embedding_model = x->>'model' where id = (x->>'id')::bigint;
      n := n + 1;
    end loop;
    return n;
  end $f$;

end $mig$;

do $g$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'knowledge_search_hybrid') then
    execute 'revoke all on function public.knowledge_search_hybrid from public, anon, authenticated';
    execute 'revoke all on function public.knowledge_embed_pending(text, int), public.knowledge_embed_set(jsonb) from public, anon, authenticated';
    execute 'grant execute on function public.knowledge_search_hybrid, public.knowledge_embed_pending(text, int), public.knowledge_embed_set(jsonb) to service_role';
  end if;
end $g$;
