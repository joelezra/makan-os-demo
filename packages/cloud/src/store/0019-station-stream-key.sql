-- Station streams join the group in their key, and the cloud gets a table for
-- the station events it keeps aside (fnb-pos docs/spec/station-stream-epoch.md
-- section 5, sections 10.2 and 10.3; D-026 shape addendum, 2026-11-28).
--
-- A station id is short (`u1`) and `bind station` does not make it unique
-- across groups, so two groups that both bind `u1` would share one station
-- stream key. The group joins the key of `events` and of `ingest_cursors`
-- now, while no station stream is held: the cloud has never accepted a
-- station upload (the ingest route answers every upload with `noStationBound`).
--
-- Guard: any event of a station stream (a stream id that is not a uuid) or any
-- ingest cursor stops the migration with no change and names them. Changing
-- the keys under held station events would mean rewriting live stream ids.

do $$
declare
  station_rows text;
  cursor_rows text;
begin
  select string_agg(format('%s %s #%s', group_id, stream_id, sequence), ', ' order by group_id, stream_id, sequence) into station_rows
    from (select group_id, stream_id, sequence from events
           where stream_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           order by group_id, stream_id, sequence limit 20) as held;
  if station_rows is not null then
    raise exception 'station stream key: events already hold station streams (%); this migration must run before the first upload', station_rows;
  end if;
  select string_agg(stream_id, ', ' order by stream_id) into cursor_rows
    from (select stream_id from ingest_cursors order by stream_id limit 20) as held;
  if cursor_rows is not null then
    raise exception 'station stream key: ingest_cursors is not empty (%); this migration must run before the first upload', cursor_rows;
  end if;
end $$;

alter table events drop constraint events_stream_id_sequence_key;
alter table events add constraint events_group_stream_sequence_key unique (group_id, stream_id, sequence);

alter table ingest_cursors drop constraint ingest_cursors_pkey;
alter table ingest_cursors add column group_id uuid not null;
alter table ingest_cursors add constraint ingest_cursors_pkey primary key (group_id, stream_id);

-- Kept aside: a station event the cloud holds but never books. `why` is
-- `envelope does not fit` (its station, outlet or trading stamp is not its
-- stream's binding), `sequence conflict` (another event already holds its
-- sequence) or `after conflict` (the rest of a stream after its clash). The
-- event id is in the key because a conflict is two event ids at one
-- sequence. Insert-only: never projected and never deleted; the nightly
-- reconciliation lists every row with its money.
create table kept_aside_events (
  group_id     uuid        not null,
  stream_id    text        not null check (stream_id ~ '^[a-z][a-z0-9-]{0,31}@[1-9][0-9]{0,8}$'),
  sequence     bigint      not null check (sequence > 0),
  event_id     uuid        not null,
  why          text        not null check (why in ('envelope does not fit', 'sequence conflict', 'after conflict')),
  body         jsonb       not null,       -- the envelope as the station sent it
  trading      jsonb,                      -- its trading stamp, as sent; null on a kind without one
  sender_clock timestamptz not null,       -- the station's clock when it sent the batch
  received_at  timestamptz not null,       -- the cloud's clock when the batch landed
  login_hash   text        not null check (login_hash ~ '^[0-9a-f]{64}$'),
  primary key (group_id, stream_id, sequence, event_id)
);

create function kept_aside_insert_only() returns trigger language plpgsql as $$
begin
  raise exception 'kept_aside_events is insert-only: % refused (station-stream-epoch.md 10.2: kept aside, never deleted)', tg_op;
end;
$$;
create trigger kept_aside_no_update_or_delete before update or delete on kept_aside_events for each row execute function kept_aside_insert_only();
create trigger kept_aside_no_truncate before truncate on kept_aside_events for each statement execute function kept_aside_insert_only();
