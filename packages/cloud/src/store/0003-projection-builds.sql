-- The definition each projection's rows were folded by (pg-store.ts, migrate):
-- a projection whose definition changed, or that is new, is rebuilt from the
-- log before the store serves.
create table projection_builds (
  projection  text        primary key,
  fingerprint text        not null,
  built_at    timestamptz not null default now()
);
