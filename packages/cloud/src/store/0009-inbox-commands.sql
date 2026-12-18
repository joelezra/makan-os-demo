-- The command ids of deferred commands whose events were put in the inbox
-- (kit/feature.ts `deferred`, R-022): a retry under the same command id puts
-- nothing, however much later it lands, while event_inbox still keeps one
-- event per kind, payload and minute across different command ids. The sweep
-- deletes rows after a day, past any client's retry.
create table inbox_commands (
  group_id   uuid        not null,
  command_id uuid        not null,
  put_at     timestamptz not null default now(),
  primary key (group_id, command_id)
);
create index inbox_commands_put_at on inbox_commands (put_at);
