-- The bearer code index (kit/bearer-code.ts): from the keyed hash of a code
-- (store/bearer-code-key.ts, an HMAC under a secret held outside this
-- database) to what the code names, as its feature's event says it. No code
-- is here or anywhere else in the database. The store writes a row in the
-- transaction that appends the event carrying its key, and can rebuild every
-- row from those events, so the table holds no state of its own.
-- key_id says which secret made the hash: a new secret keys new codes, and an
-- older one is kept only to read its own until their last day.

create table code_index (
  group_id uuid     not null,
  key_id   smallint not null,
  code_key bytea    not null,
  ref      jsonb    not null,
  primary key (group_id, code_key)
);
