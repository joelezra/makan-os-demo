-- STOPGAP until the staff-and-permissions feature (week 2): command center
-- staff accounts and their browser sessions (cloud/src/auth/staff-accounts.ts).
-- System scope, outside the log: credentials, not business facts. Dropped,
-- not migrated, when staff-and-permissions brings its own staff records.

create table staff_accounts (
  staff_id      uuid        primary key,
  email         text        not null unique,   -- lower-cased and trimmed on the way in
  password_hash text        not null,          -- scrypt$N$r$p$salt$hash
  group_id      uuid        not null,          -- the one group this account is staff of
  created_at    timestamptz not null
);

-- A session token lives only in the browser's httpOnly cookie; here is its SHA-256.
create table staff_sessions (
  token_hash  text        primary key,
  staff_id    uuid        not null references staff_accounts (staff_id) on delete cascade,
  expires_at  timestamptz not null,
  created_at  timestamptz not null
);
create index staff_sessions_expiry on staff_sessions (expires_at);
