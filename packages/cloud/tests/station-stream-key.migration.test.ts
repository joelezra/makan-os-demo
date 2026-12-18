import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS, pgliteSql, type Sql } from '../src/store/pg-store.ts';

/** Each case boots a fresh PGlite and migrates it: 15 s, not 5 s. */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * 0019 moves the group into the key of station streams. It must refuse to run
 * once any station stream is held, because the keys would then change under
 * live events; and once run, the same station id in two groups is two streams.
 */
const STORE = fileURLToPath(new URL('../src/store/', import.meta.url));
const run = (sql: Sql, file: string) => sql.exec(readFileSync(`${STORE}${file}`, 'utf8'));
const BEFORE = MIGRATIONS.filter((migration) => migration.version < 19);

const GROUP_A = '0192a1b2-0000-7000-8000-00000000000a';
const GROUP_B = '0192a1b2-0000-7000-8000-00000000000b';
const event = (eventId: string, groupId: string, streamId: string, sequence: number) => [eventId, streamId, sequence, groupId];
const INSERT = `insert into events (event_id, stream_id, sequence, kind, kind_version, command_id, group_id, actor, event_time, payload)
  values ($1::uuid, $2, $3::bigint, 'visit requested', 1, gen_random_uuid(), $4::uuid, '{"kind":"system"}', now(), '{}')`;

describe('migration 0019: station stream key', () => {
  let sql: Sql;
  beforeEach(async () => {
    sql = await pgliteSql();
    await run(sql, 'schema.sql');
    for (const migration of BEFORE.filter((migration) => migration.file !== 'schema.sql')) await run(sql, migration.file);
  });
  afterEach(async () => {
    await sql.end();
  });

  it('stops with no change and names the rows when a station stream is already held', async () => {
    await sql.query(INSERT, event('0192a1b2-0000-7000-8000-000000000101', GROUP_A, 'u1', 1));
    await expect(run(sql, '0019-station-stream-key.sql')).rejects.toThrow(/events already hold station streams \(0192a1b2-0000-7000-8000-00000000000a u1 #1\)/);
    expect(await sql.query(`select 1 from pg_constraint where conname = 'events_stream_id_sequence_key'`)).toHaveLength(1);
    expect(await sql.query(`select 1 from information_schema.tables where table_name = 'kept_aside_events'`)).toHaveLength(0);
  });

  it('stops with no change when an ingest cursor exists', async () => {
    await sql.query(`insert into ingest_cursors (stream_id, cursor) values ('u1', 1)`);
    await expect(run(sql, '0019-station-stream-key.sql')).rejects.toThrow(/ingest_cursors is not empty \(u1\)/);
    expect(await sql.query(`select 1 from information_schema.columns where table_name = 'ingest_cursors' and column_name = 'group_id'`)).toHaveLength(0);
  });

  it('runs over group streams, then keeps one station id in two groups apart', async () => {
    await sql.query(INSERT, event('0192a1b2-0000-7000-8000-000000000201', GROUP_A, GROUP_A, 1));
    await run(sql, '0019-station-stream-key.sql');
    await sql.query(INSERT, event('0192a1b2-0000-7000-8000-000000000202', GROUP_A, 'u1', 1));
    await sql.query(INSERT, event('0192a1b2-0000-7000-8000-000000000203', GROUP_B, 'u1', 1));
    await expect(sql.query(INSERT, event('0192a1b2-0000-7000-8000-000000000204', GROUP_A, 'u1', 1))).rejects.toThrow(/events_group_stream_sequence_key/);
    await sql.query(`insert into ingest_cursors (group_id, stream_id, cursor) values ($1::uuid, 'u1', 1), ($2::uuid, 'u1', 1)`, [GROUP_A, GROUP_B]);
    expect(await sql.query('select group_id from ingest_cursors order by group_id')).toHaveLength(2);
  });

  it('keeps aside insert-only', async () => {
    await run(sql, '0019-station-stream-key.sql');
    const keep = `insert into kept_aside_events (group_id, stream_id, sequence, event_id, why, body, sender_clock, received_at, login_hash)
      values ($1::uuid, $2, 6, '0192a1b2-0000-7000-8000-000000000301', $3, '{}', now(), now(), repeat('a', 64))`;
    await sql.query(keep, [GROUP_A, 'u1@1', 'envelope does not fit']);
    await expect(sql.query(keep, [GROUP_A, 'u1', 'envelope does not fit'])).rejects.toThrow(/check/);
    await expect(sql.query(keep, [GROUP_B, 'u1@1', 'lost'])).rejects.toThrow(/check/);
    await expect(sql.query(`update kept_aside_events set why = 'sequence conflict'`)).rejects.toThrow(/insert-only: UPDATE refused/);
    await expect(sql.query('delete from kept_aside_events')).rejects.toThrow(/insert-only: DELETE refused/);
    await expect(sql.exec('truncate kept_aside_events')).rejects.toThrow(/insert-only: TRUNCATE refused/);
  });
});
