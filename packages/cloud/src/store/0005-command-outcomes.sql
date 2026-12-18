-- The command outcome log (runtime/outcome-log.ts, blueprint ruling R-002):
-- one row per answered command, refusals included. Beside the event log, not
-- in a stream: a refused or spam request takes no stream lock and never
-- reaches replay. `row` is the CommandOutcomeRow without its position; the
-- runtime keeps no body, so nothing personal lands here. Rows are deleted
-- after 3 years by the dispatcher's poll; nothing updates one.
create table command_outcomes (
  position    bigint      generated always as identity primary key,
  group_id    uuid        not null,
  decided_at  timestamptz not null,
  row         jsonb       not null
);
create index command_outcomes_group on command_outcomes (group_id, position);
create index command_outcomes_sweep on command_outcomes (decided_at);

create function command_outcomes_no_update() returns trigger language plpgsql as $$
begin
  raise exception 'command_outcomes is append-only: an answer is never rewritten';
end;
$$;
create trigger command_outcomes_no_update before update on command_outcomes for each row execute function command_outcomes_no_update();

-- What the outcome log does not hold one row each for (R-022): a request for a
-- group that does not exist, and a request the per-IP limit turned away, are
-- counted per reason, route and hour. Bounded by routes times hours, however
-- many requests a flood sends. Deleted after 3 years with the outcome rows.
create table rejection_counts (
  reason        text        not null check (reason in ('unknown group', 'rate limited')),
  route         text        not null,
  window_start  timestamptz not null,
  count         bigint      not null,
  primary key (reason, route, window_start)
);
