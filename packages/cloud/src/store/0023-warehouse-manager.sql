-- The warehouse manager (staff.warehouse-manager-scope): an account may hold
-- the role of a manager of their warehouses. Only the check widens: every row
-- the old check admitted it still admits, and `manager` stays refused (R2).
--
-- Each alter takes the table's exclusive lock for an instant. Behind a long
-- query it would wait, and every sign-in would queue behind it, so it waits
-- 5 s at most, as 0022 does: past that the migration fails, this revision does
-- not start, and the one serving carries on. migrate runs with the time limits
-- off, so the wait is set back to off after.
set local lock_timeout = '5s';
alter table staff_accounts drop constraint staff_accounts_role_check;
alter table staff_accounts add constraint staff_accounts_role_check
  check (role in ('owner', 'operations-manager', 'outlet-manager', 'warehouse-manager') or (role = 'cashier' and ended_at is not null));
set local lock_timeout = 0;
