-- The cloud's store. One SQL text, applied by PGlite in tests and the CLI's
-- --emulator target and by managed Postgres in staging and production, so
-- there is one store implementation, not two to keep honest.

-- ADR 0005 A.3 envelope columns; ADR 0012 D2: unique (stream, sequence) and unique event id.
-- Append-only: the trigger below refuses UPDATE, DELETE and TRUNCATE for every role
-- (Store.purge, the one-off removal before launch, is the only path past it).
-- `position` is the cloud's insertion order. Every insert for a group happens
-- under that group's stream_heads lock (append and ingest alike), so within a
-- group positions commit in order and a process cursor over them never skips
-- a row that commits late. recorded_time cannot serve: it ties within a commit
-- and follows a clock that can step back.
create table events (
  event_id            uuid primary key,
  position            bigint      generated always as identity,
  stream_id           text        not null,
  sequence            bigint      not null,
  kind                text        not null,
  kind_version        int         not null,
  command_id          uuid        not null,
  group_id            uuid        not null,
  outlet_id           uuid,                       -- present iff the kind is outlet-scoped (decided per kind, never per row)
  station_id          text,                       -- present iff a station raised the kind
  business_day        jsonb,                      -- present iff outlet-scoped: {date, timezone, reportingHour}
  actor               jsonb       not null,       -- the Actor union
  event_time          timestamptz not null,       -- writer's clock
  recorded_time       timestamptz not null default now(),  -- server's clock, set on insert
  snapshot            jsonb,                      -- present iff sale-path kind
  money_rules_version int,                        -- present iff the kind carries money
  payload             jsonb       not null,
  unique (stream_id, sequence)
);
create index events_group_position on events (group_id, position);
create index events_command on events (group_id, command_id);        -- executor dedupe on command id
create index events_kind on events (group_id, kind, sequence);       -- plugin reads filtered by kind (ADR 0008)

create function events_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'events is append-only: % refused (ADR 0005 A.6: corrections are compensating events)', tg_op;
end;
$$;
create trigger events_no_update_or_delete before update or delete on events for each row execute function events_append_only();
create trigger events_no_truncate before truncate on events for each statement execute function events_append_only();

-- Stream heads: one row per stream, the writer's serialisation point.
-- The group runtime takes `select ... for update` on the group's row for the
-- length of a command's transaction; that is "one writer per stream" made literal.
create table stream_heads (
  stream_id  text primary key,
  head       bigint not null default 0
);

-- Ingest cursors: per station stream, the highest contiguous sequence held (ADR 0012 D4).
-- The command center's sync row per station reads this plus the clock offset.
create table ingest_cursors (
  stream_id        text primary key,
  cursor           bigint      not null default 0,
  last_upload_at   timestamptz,
  clock_offset_ms  bigint
);

-- Projection rows: (group, projection, key) -> row. Maintained in the same
-- transaction as the append. Rebuildable: `truncate` + fold is a valid repair.
create table projection_rows (
  group_id    uuid  not null,
  projection  text  not null,
  key         text  not null,
  row         jsonb not null,
  primary key (group_id, projection, key)
);

-- Process cursors: per process manager, the `position` of the last group event it reacted to.
create table process_cursors (
  group_id   uuid not null,
  process    text not null,
  cursor     bigint not null default 0,
  primary key (group_id, process)
);

-- Personal records (ADR 0005 Q5.2 b). Outside the log; erasable; never rebuilt.
-- `data` is the record's schema. `last_written_at` drives the sweep of records
-- whose retention is `expires` (phone challenges, 24 hours).
create table records (
  group_id        uuid        not null,
  record          text        not null,
  id              uuid        not null,
  data            jsonb,                      -- null after an erasure
  last_written_at timestamptz not null,
  erased_at       timestamptz,
  primary key (group_id, record, id)
);
create index records_sweep on records (record, last_written_at);

-- Identity index. identity_key = HMAC-SHA256(IDENTITY_KEY_SECRET, group_id || record || canonical identity JSON)
-- (cloud/src/store/identity-key.ts). No plaintext phone here. Unique per
-- (group, record kind): one open challenge per phone, one member per phone.
-- A member erasure may keep its row, so one voucher per phone survives erasure.
create table record_identities (
  group_id      uuid  not null,
  record        text  not null,
  identity_key  bytea not null,
  id            uuid  not null,
  primary key (group_id, record, identity_key),
  unique (group_id, record, id)
);
