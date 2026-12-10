-- Rollback of 20261211010000_rls_initplan.sql: rules read the user per row again ("auth.uid()"), same meaning.
do $$
declare p record; v_using text; v_check text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check from pg_policies
    where schemaname in ('public', 'private', 'storage')
      and (coalesce(qual, '') ~ '\( SELECT auth\.(uid|jwt|role)\(\) AS \w+\)' or coalesce(with_check, '') ~ '\( SELECT auth\.(uid|jwt|role)\(\) AS \w+\)')
  loop
    v_using := regexp_replace(p.qual, '\( SELECT auth\.(uid|jwt|role)\(\) AS \w+\)', 'auth.\1()', 'g');
    v_check := regexp_replace(p.with_check, '\( SELECT auth\.(uid|jwt|role)\(\) AS \w+\)', 'auth.\1()', 'g');
    begin
      if v_using is not null and v_check is not null then
        execute format('alter policy %I on %I.%I using (%s) with check (%s)', p.policyname, p.schemaname, p.tablename, v_using, v_check);
      elsif v_using is not null then execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, v_using);
      else execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, v_check); end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
