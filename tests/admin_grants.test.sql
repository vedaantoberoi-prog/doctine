-- Doctine · who can call the admin functions (2026-12-05). The admin console's figures come from public.admin_*
-- functions that take the caller's id (p_actor). They must be callable ONLY by the server (service_role), which first
-- checks the signed-in admin itself; a browser must never be able to call them, with any id. Supabase grants EXECUTE
-- on new public functions to anon and authenticated by default (tests/supabase-stubs.sql reproduces that), so every
-- admin function has to revoke it explicitly. Fictional accounts only.
\set ON_ERROR_STOP on
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAILED: % (got %)', what, ok; end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.denied(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when insufficient_privilege then raise notice 'ok: %', what; return; end;
  raise exception 'FAILED: % (was allowed)', what;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('e0000000-0000-0000-0000-0000000000a1', 'grants-admin@example.test', '{}'),
  ('e0000000-0000-0000-0000-0000000000a2', 'grants-revoked@example.test', '{}'),
  ('e0000000-0000-0000-0000-0000000000a3', 'grants-deleted@example.test', '{}'),
  ('e0000000-0000-0000-0000-0000000000c1', 'grants-person@example.test', '{"role":"admin","is_admin":true}')
  on conflict do nothing;
insert into private.admin_members (user_id, role, status, permissions) values
  ('e0000000-0000-0000-0000-0000000000a1', 'co_founder', 'active', array['health.view']),
  ('e0000000-0000-0000-0000-0000000000a2', 'co_founder', 'active', array['health.view']),
  ('e0000000-0000-0000-0000-0000000000a3', 'co_founder', 'active', array['health.view'])
  on conflict (user_id) do update set status = 'active', permissions = array['health.view'];
insert into private.scan_jobs (user_id, job_key, status, ms) values ('e0000000-0000-0000-0000-0000000000c1', gen_random_uuid(), 'done', 1200);

-- 1 · catalogue: no admin function is executable by anon, authenticated or PUBLIC
select pg_temp.expect(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'admin\_%'
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'no public.admin_* function can be executed by anon or authenticated (' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'admin\_%') || ' functions checked)');
select pg_temp.expect(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  where n.nspname = 'public' and p.proname like 'admin\_%' and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
  'and none keeps the default EXECUTE grant to PUBLIC');
select pg_temp.expect(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'admin\_%' and p.prosecdef and (p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))),
  'every security-definer admin function pins its search_path');
select pg_temp.expect((select prosecdef from pg_proc where oid = 'public.admin_scan_jobs(uuid,int)'::regprocedure), 'admin_scan_jobs runs as its owner (security definer), so the grant is the only door');

-- 2 · admin_scan_jobs, caller by caller
set role anon;
select pg_temp.denied($q$select public.admin_scan_jobs('e0000000-0000-0000-0000-0000000000a1', 24)$q$, 'anonymous visitor, passing an admin''s id: refused');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', 'e0000000-0000-0000-0000-0000000000c1', false);
select pg_temp.denied($q$select public.admin_scan_jobs('e0000000-0000-0000-0000-0000000000c1', 24)$q$, 'signed-in person, passing their own id: refused');
select pg_temp.denied($q$select public.admin_scan_jobs('e0000000-0000-0000-0000-0000000000a1', 24)$q$, 'signed-in person, passing an admin''s id: refused');
select set_config('request.jwt.claims', '{"sub":"e0000000-0000-0000-0000-0000000000c1","role":"service_role","app_metadata":{"role":"admin"}}', false);
select pg_temp.denied($q$select public.admin_scan_jobs('e0000000-0000-0000-0000-0000000000a1', 24)$q$, 'signed-in person with forged admin claims in the token: refused (the database role decides, not the claims)');
select set_config('request.jwt.claims', '', false); select set_config('request.jwt.claim.sub', '', false);
reset role;

set role service_role;
select pg_temp.expect((public.admin_scan_jobs('e0000000-0000-0000-0000-0000000000a1', 24)->>'done')::int >= 1, 'the server, for an active admin with health.view: allowed');
select pg_temp.expect(not (public.admin_scan_jobs('e0000000-0000-0000-0000-0000000000a1', 24)::text ~ 'e0000000-0000-0000-0000-0000000000c1|grants-person|example\.test'), 'the summary holds counts only: no account id or email');
create or replace function pg_temp.forbidden(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when sqlstate '42501' then raise notice 'ok: %', what; return; end;
  raise exception 'FAILED: % (was allowed)', what;
end $$;
select pg_temp.forbidden($q$select public.admin_scan_jobs('e0000000-0000-0000-0000-0000000000c1', 24)$q$, 'the server, for an ordinary person (even with admin-looking metadata): forbidden');
reset role;
update private.admin_members set status = 'suspended' where user_id = 'e0000000-0000-0000-0000-0000000000a2';
delete from auth.users where id = 'e0000000-0000-0000-0000-0000000000a3';
set role service_role;
select pg_temp.forbidden($q$select public.admin_scan_jobs('e0000000-0000-0000-0000-0000000000a2', 24)$q$, 'the server, for a revoked admin: forbidden');
select pg_temp.forbidden($q$select public.admin_scan_jobs('e0000000-0000-0000-0000-0000000000a3', 24)$q$, 'the server, for an admin whose account was deleted: forbidden');
reset role;
delete from private.scan_jobs where user_id = 'e0000000-0000-0000-0000-0000000000c1';
select 'ADMIN GRANT TESTS PASSED';
