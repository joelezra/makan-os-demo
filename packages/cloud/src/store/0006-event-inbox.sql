-- Events of deferred commands (kit/feature.ts `deferred`, R-022), waiting for
-- the group's lock: a public beacon is decided without it, so a flood of join
-- page opens never queues sign-ups and redeems. One row per kind, payload and
-- minute (`dedupe`), so the stream grows by at most that, however many opens
-- arrive; a row stays after it is taken, to keep its minute, and the sweep
-- deletes taken rows after a day.
create table event_inbox (
  seq        bigint      generated always as identity primary key,
  group_id   uuid        not null,
  dedupe     text        not null,
  event      jsonb       not null,
  queued_at  timestamptz not null default now(),
  taken_at   timestamptz,
  unique (group_id, dedupe)
);
create index event_inbox_waiting on event_inbox (group_id, seq) where taken_at is null;
