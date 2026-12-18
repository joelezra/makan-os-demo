import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS, pgliteSql, type Sql } from '../src/store/pg-store.ts';

/** Each case boots a fresh PGlite and migrates it: 15 s, not 5 s. */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * 0020 opens the station ingest: a kept-aside row's `why` reads the domain's
 * `does not fit`, every event's stream is a group's or a station stream
 * (`u1@2`), and an event keeps its trading stamp. It must stop with no change
 * when a row of the old words or an event of a bare station id is already
 * held: the ingest route refused every upload before it, so neither can be.
 */
const STORE = fileURLToPath(new URL('../src/store/', import.meta.url));
const run = (sql: Sql, file: string) => sql.exec(readFileSync(`${STORE}${file}`, 'utf8'));
const BEFORE = MIGRATIONS.filter((migration) => migration.version < 20);

const GROUP = '0192a1b2-0000-7000-8000-00000000000a';
const INSERT = `insert into events (event_id, stream_id, sequence, kind, kind_version, command_id, group_id, actor, event_time, payload)
  values ($1::uuid, $2, $3::bigint, 'visit requested', 1, gen_random_uuid(), $4::uuid, '{"kind":"system"}', now(), '{}')`;
const KEEP = `insert into kept_aside_events (group_id, stream_id, sequence, event_id, why, body, sender_clock, received_at, login_hash)
  values ($1::uuid, 'u1@1', $2::bigint, $3::uuid, $4, '{}', now(), now(), repeat('a', 64))`;
const whyCheck = (sql: Sql) => sql.query<{ definition: string }>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = 'kept_aside_events_why_check'`);

describe('migration 0020: station ingest', () => {
  let sql: Sql;
  beforeEach(async () => {
    sql = await pgliteSql();
    await run(sql, 'schema.sql');
    for (const migration of BEFORE.filter((migration) => migration.file !== 'schema.sql')) await run(sql, migration.file);
  });
  afterEach(async () => {
    await sql.end();
  });

  it('stops with no change and names the rows when an append was already kept aside in the old words', async () => {
    await sql.query(KEEP, [GROUP, 4, '0192a1b2-0000-7000-8000-000000000301', 'envelope does not fit']);
    const before = await whyCheck(sql);
    await expect(run(sql, '0020-station-ingest.sql')).rejects.toThrow(/kept aside as envelope does not fit \(0192a1b2-0000-7000-8000-00000000000a u1@1 #4\)/);
    expect(await whyCheck(sql)).toEqual(before);
    expect(await sql.query(`select 1 from information_schema.columns where table_name = 'events' and column_name = 'trading'`)).toHaveLength(0);
  });

  it('stops with no change and names the rows when an event names a bare station id as its stream', async () => {
    await sql.query(INSERT, ['0192a1b2-0000-7000-8000-000000000101', 'u1', 1, GROUP]);
    await expect(run(sql, '0020-station-ingest.sql')).rejects.toThrow(/neither a group nor a station stream \(0192a1b2-0000-7000-8000-00000000000a u1 #1\)/);
    expect(await sql.query(`select 1 from pg_constraint where conname = 'events_stream_id_form'`)).toHaveLength(0);
  });

  it("runs over a group's events, in either spelling, then keeps aside in the domain's words, takes only a group's or a station stream, and keeps a trading stamp", async () => {
    await sql.query(INSERT, ['0192a1b2-0000-7000-8000-000000000201', GROUP, 1, GROUP]);
    // A group's events kept under a capital spelling before the group id was read in small letters stay where they are.
    await sql.query(INSERT, ['0192a1b2-0000-7000-8000-000000000204', GROUP.toUpperCase(), 1, GROUP]);
    await run(sql, '0020-station-ingest.sql');
    await sql.query(KEEP, [GROUP, 5, '0192a1b2-0000-7000-8000-000000000302', 'does not fit']);
    await expect(sql.query(KEEP, [GROUP, 6, '0192a1b2-0000-7000-8000-000000000303', 'envelope does not fit'])).rejects.toThrow(/kept_aside_events_why_check/);
    await sql.query(INSERT, ['0192a1b2-0000-7000-8000-000000000202', 'u1@2', 1, GROUP]);
    await expect(sql.query(INSERT, ['0192a1b2-0000-7000-8000-000000000203', 'u1', 1, GROUP])).rejects.toThrow(/events_stream_id_form/);
    expect(await sql.query(`select data_type from information_schema.columns where table_name = 'events' and column_name = 'trading'`)).toEqual([{ data_type: 'jsonb' }]);
  });
});
