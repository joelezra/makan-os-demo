-- Station sync (fnb-pos docs/spec/station-sync.md 5): when each station last
-- pulled its cloud, how far its copy holds the group stream, and the event its
-- app could not read, if any. An operational row, not an event: a kiosk pulls
-- every 30 s, and one event per pull would bury the log. Read by the command
-- center's station list (Latest or Outdated). Overwritten by each pull;
-- nothing else reads it, so losing it only shows a station as never synced
-- until its next pull.

create table station_sync_seen (
  group_id   uuid        not null,
  station_id text        not null,
  pulled_at  timestamptz not null,
  through    bigint      not null,
  blocked    jsonb,
  primary key (group_id, station_id)
);
