-- Staff roles become owner and outlet manager (fnb-pos docs/spec/staff-roles.md
-- section 4). Every manager held the whole group, so each becomes an owner; a
-- cashier is ended, and its sessions with it. Each account held now is marked
-- `carry_over`; the staff list records each marked account at the cloud's next
-- start (auth/carry-staff-over.ts), as events by the system actor `migration`,
-- and the transaction that folds them clears the mark. An account added after
-- this migration is never marked.
--
-- Guard: a group whose accounts would leave no owner stops the migration with
-- no change, naming the groups, so an owner is added first.
do $$
declare
  stranded text;
begin
  select string_agg(group_id::text, ', ' order by group_id) into stranded
    from (select group_id from staff_accounts group by group_id having bool_and(role <> 'manager')) as without_manager;
  if stranded is not null then
    raise exception 'staff roles: group % would have no owner; give it a manager account first', stranded;
  end if;
end $$;

alter table staff_accounts drop constraint staff_accounts_role_check;
alter table staff_accounts alter column role drop default;
alter table staff_accounts add column ended_at timestamptz;
alter table staff_accounts add column carry_over boolean not null default false;

update staff_accounts set carry_over = true;

update staff_accounts set ended_at = now() where role = 'cashier';
delete from staff_sessions where staff_id in (select staff_id from staff_accounts where role = 'cashier');
update staff_accounts set role = 'owner' where role = 'manager';

-- An account is an owner or an outlet manager; a cashier only as the migration ended it.
alter table staff_accounts add constraint staff_accounts_role_check
  check (role in ('owner', 'outlet-manager') or (role = 'cashier' and ended_at is not null));
