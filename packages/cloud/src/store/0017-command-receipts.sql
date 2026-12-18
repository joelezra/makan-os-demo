-- Command receipts (runtime/group-runtime.ts, replay): an accepted command's
-- id, bound to who issued it, its kind and a keyed hash of its parsed body.
-- A retry under the id replays only for the same issuer, kind and body, so a
-- caller who learns another's command id (a member id is the id of its join)
-- reads none of their events. The body is never kept: only its HMAC under the
-- identity-key secret, which no row can be turned back into a phone without.
-- Kept a day, as long as a retry is worth answering, then swept by the
-- dispatcher's poll; a command past its day is held to its events' issuer.
create table command_receipts (
  group_id    uuid        not null,
  command_id  uuid        not null,
  issuer      text        not null,
  kind        text        not null,
  body_key    text        not null,
  kept_at     timestamptz not null,
  primary key (group_id, command_id, issuer)
);
create index command_receipts_sweep on command_receipts (kept_at);
