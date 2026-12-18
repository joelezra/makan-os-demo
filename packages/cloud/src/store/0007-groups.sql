-- The groups that exist (R-022): a group is opened when it is provisioned
-- (its first staff account, the staff dev token's group, the emulator's
-- group), never by a command. A command for a group not here is answered
-- `unknown group`, decides nothing and writes no outcome row, so a made-up
-- group id in a public URL creates nothing. Nothing deletes a row.

create table groups (
  group_id  uuid        primary key,
  opened_at timestamptz not null
);

-- Every group that already holds an event or a staff account was opened.
insert into groups (group_id, opened_at)
  select group_id, min(at) from (
    select group_id, recorded_time as at from events
    union all
    select group_id, created_at as at from staff_accounts
  ) known
  group by group_id;
