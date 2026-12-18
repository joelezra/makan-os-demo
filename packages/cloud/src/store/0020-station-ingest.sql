-- The cloud's station ingest opens (fnb-pos docs/spec/station-stream-epoch.md
-- 10.2, 10.3, 10.9; D-026 shape addenda 4 and 6.3). Three changes, made
-- before the first upload can land:
--
-- 1. A kept-aside append's `why` reads `does not fit`, the word the domain
--    records (`stream events kept aside`), not `envelope does not fit`.
-- 2. Every event's stream is the group's own stream (a uuid, in either case:
--    a group's events kept under a capital spelling before the group id was
--    read in small letters stay where they are) or a station stream (`u1@2`),
--    never a bare station id (addendum 4: this check ships with the first
--    route that accepts an upload).
-- 3. An event of a station stream keeps the trading stamp it was sent with.
--
-- Guard: a kept-aside row with the old word, or an event whose stream is
-- neither form, stops the migration with no change and names them. The
-- ingest route answered every upload with `noStationBound` until now, so
-- neither can exist.

do $$
declare
  old_why text;
  bare_streams text;
begin
  select string_agg(format('%s %s #%s', group_id, stream_id, sequence), ', ' order by group_id, stream_id, sequence) into old_why
    from (select group_id, stream_id, sequence from kept_aside_events where why = 'envelope does not fit'
           order by group_id, stream_id, sequence limit 20) as held;
  if old_why is not null then
    raise exception 'station ingest: kept_aside_events already holds rows kept aside as envelope does not fit (%); this migration must run before the first upload', old_why;
  end if;
  select string_agg(format('%s %s #%s', group_id, stream_id, sequence), ', ' order by group_id, stream_id, sequence) into bare_streams
    from (select group_id, stream_id, sequence from events
           where stream_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             and stream_id !~ '^[a-z][a-z0-9-]{0,31}@[1-9][0-9]{0,8}$'
           order by group_id, stream_id, sequence limit 20) as held;
  if bare_streams is not null then
    raise exception 'station ingest: events name a stream that is neither a group nor a station stream (%); this migration must run before the first upload', bare_streams;
  end if;
end $$;

alter table kept_aside_events drop constraint kept_aside_events_why_check;
alter table kept_aside_events add constraint kept_aside_events_why_check check (why in ('does not fit', 'sequence conflict', 'after conflict'));

alter table events add constraint events_stream_id_form check (
  stream_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  or stream_id ~ '^[a-z][a-z0-9-]{0,31}@[1-9][0-9]{0,8}$'
);

-- The station's own stamp ({"mode":"live"} or {"mode":"test","epoch":1}); null on a group event.
alter table events add column trading jsonb;
