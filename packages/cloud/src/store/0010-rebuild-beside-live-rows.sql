-- A deploy rebuilds a changed projection beside its live rows (pg-store
-- `rebuildIfStale`), so the revision still serving is never stalled.
--
-- The indexes a rebuild and the sweep need (events_position,
-- projection_rows_projection) are not here: this file runs in the migration
-- transaction, where an index build blocks every writer, so pg-store
-- `migrate` builds them after it, concurrently (INDEXES).
--
-- projection_backlog: an event a writer did not fold because the
-- projection's recorded build is not its own definition (the old revision,
-- writing after the new one swapped its rebuild in). The owner folds a
-- group's backlog in log order before that group's next events, and the
-- dispatcher's poll folds the rest.
--
-- cloud_revisions: each deployed revision in the order its first instance
-- migrated. A revision with a later one registered is old: it rebuilds
-- nothing, so an instance of it starting after the swap leaves the newer
-- revision's builds as they are. `projections` names the definitions it
-- reads (`<projection>@<fingerprint>`) and `last_seen` is its instances'
-- heartbeat, so a store no revision still serving reads can be deleted.
--
-- projection_stores: where a definition's rows live (projection_rows.projection
-- holds `stored`, a short id such as `#12`, since every row and its key carry
-- it). A rebuild folds into a new store ('building'); the swap
-- makes it the definition's 'built' one and retires the one it replaces, so
-- a swap moves no row. Each revision reads and writes the built store of its
-- own definition. A store the build in force and no revision seen in the last
-- 10 minutes reads is deleted by the dispatcher's poll, in batches, outside
-- every lock. Rows from before this migration stay where they are: pg-store
-- `migrate` records them as the built store of the build in force.

create table projection_backlog (
  projection text not null,
  event_id   uuid not null,
  group_id   uuid not null,
  primary key (projection, event_id)
);
create index projection_backlog_group on projection_backlog (group_id, projection);

create table cloud_revisions (
  revision    text        primary key,
  registered  bigint      generated always as identity,
  projections text[]      not null default '{}',
  last_seen   timestamptz not null default now()
);

create sequence projection_store_ids;
create table projection_stores (
  stored      text        primary key default '#' || nextval('projection_store_ids'),
  projection  text        not null,
  fingerprint text        not null,
  state       text        not null check (state in ('building', 'built', 'retired')),
  created_at  timestamptz not null default now()
);
create unique index projection_stores_built on projection_stores (projection, fingerprint) where state = 'built';
