-- A staff account's credential generation (auth/staff-accounts.ts, G60). A
-- reset's new password moves it on, in the transaction that appends the reset
-- and ends the sessions; a session opens only at the generation its sign-in checked
-- the password at, and is live only while the account is still there. So a
-- sign-in that checked the old password while a reset ran holds no session
-- after the reset.
--
-- Additive, for a deploy with no downtime: a constant default adds each
-- column without rewriting the table, and the revision still serving, which
-- names neither column, reads and writes both tables as before. A session it
-- opens is at generation 0: live here while its account is too, so only an
-- account reset by this revision during the rollout signs in again here.
--
-- Each alter takes its table's exclusive lock for an instant. Behind a long
-- query it would wait, and every sign-in would queue behind it, so it waits
-- 5 s at most: past that the migration fails, this revision does not start,
-- and the one serving carries on. migrate runs with the time limits off, so
-- the wait is set back to off after.
set local lock_timeout = '5s';
alter table staff_accounts add column credential_generation int not null default 0;
alter table staff_sessions add column credential_generation int not null default 0;
set local lock_timeout = 0;
