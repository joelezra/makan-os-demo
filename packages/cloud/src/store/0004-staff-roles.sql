-- Staff roles (contracts/src/actor.ts StaffRole): every account before this was a manager.
alter table staff_accounts add column role text not null default 'manager' check (role in ('manager', 'cashier'));
