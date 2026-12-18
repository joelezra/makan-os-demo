-- Race answers wiped (Eugene and Joel, 2026-11-11): sign-up stopped asking
-- race, and the race a member record still holds from when it did (29 Oct to
-- 11 Nov 2026) is removed. Only that key goes: every other field, the last
-- write time and erased records stay as they are, and no event, projection
-- row or outcome row ever held race (T05, F06). Running it again changes
-- nothing. If any record still holds race afterwards, the migration fails and
-- its transaction rolls back, so a deploy that did not wipe every one never
-- comes up.
update records set data = data - 'race' where record = 'member' and data ? 'race';
do $$
begin
  if exists (select 1 from records where record = 'member' and data ? 'race') then
    raise exception 'migration 0011: a member record still holds race';
  end if;
end;
$$;
