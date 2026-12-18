-- The store's restore number (tools/tla/station-upload, finding 2): one row, 0
-- until the restore runbook first raises it. Every station upload and pull
-- answer names it; a station that sees a higher one than before checks every
-- one of its streams against the cloud again, so sales a restore lost are
-- sent again at once.
create table store_restore_number (
  one boolean primary key default true check (one),
  restore_number bigint not null default 0 check (restore_number >= 0)
);
insert into store_restore_number (one, restore_number) values (true, 0);
