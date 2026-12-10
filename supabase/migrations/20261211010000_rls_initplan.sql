-- Doctine · row-security rules evaluate the signed-in user once per query, not once per row (Supabase performance
-- advisor "auth_rls_initplan", 62 warnings on production, 11 Dec 2026).
--
-- Every owner rule reads "user_id = auth.uid()". PostgreSQL re-runs auth.uid() for each row it checks; written as
-- "(select auth.uid())" it runs once per query and the result is reused. Same meaning, same rows allowed: only the
-- way the rule is evaluated changes. Each rule is changed in place (ALTER POLICY), so nothing is dropped and there
-- is never a moment without the rule. Rules already in the fast form are left alone. A rule the database won't let
-- this role change (none expected) is skipped and reported, and stays as it was.
-- Rollback: supabase/rollback/20261211010000_rls_initplan_down.sql.

do $$
declare p record; v_using text; v_check text; v_done int := 0; v_skipped text := '';
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check from pg_policies
    where schemaname in ('public', 'private', 'storage')
      and (coalesce(qual, '') ~ 'auth\.(uid|jwt|role)\(\)' or coalesce(with_check, '') ~ 'auth\.(uid|jwt|role)\(\)')
  loop
    -- leave rules that already read the user once ("( SELECT auth.uid() AS uid)")
    v_using := regexp_replace(p.qual, '(?<!SELECT )auth\.(uid|jwt|role)\(\)', '(select auth.\1())', 'g');
    v_check := regexp_replace(p.with_check, '(?<!SELECT )auth\.(uid|jwt|role)\(\)', '(select auth.\1())', 'g');
    if v_using is not distinct from p.qual and v_check is not distinct from p.with_check then continue; end if;
    begin
      if v_using is not null and v_check is not null then
        execute format('alter policy %I on %I.%I using (%s) with check (%s)', p.policyname, p.schemaname, p.tablename, v_using, v_check);
      elsif v_using is not null then
        execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, v_using);
      else
        execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, v_check);
      end if;
      v_done := v_done + 1;
    exception when insufficient_privilege then
      v_skipped := v_skipped || format(' %s.%s "%s"', p.schemaname, p.tablename, p.policyname);
    end;
  end loop;
  raise notice 'row-security rules changed to read the user once per query: %', v_done;
  if v_skipped <> '' then raise notice 'left unchanged (not owned by this role):%', v_skipped; end if;
end $$;
