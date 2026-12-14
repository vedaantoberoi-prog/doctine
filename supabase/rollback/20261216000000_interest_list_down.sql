-- Rollback for 20261216000000_interest_list.sql. Removes the interest list and its two functions. It deletes any
-- entries people have submitted, so it refuses to run while entries exist unless they have been exported first.
do $$ begin
  if exists (select 1 from private.interest_list) then
    raise exception 'Rollback stopped: % interest entr(ies) exist. Export them first.', (select count(*) from private.interest_list);
  end if;
end $$;
drop function if exists public.admin_interest_list(uuid, text, text);
drop function if exists public.submit_interest(jsonb);
drop table if exists private.interest_list;
