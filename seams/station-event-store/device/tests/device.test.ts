import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { StorageFull, type Instant, type NewEvent, type Sequence, type StationId, type StationStream, type StoredEvent, type Series } from '@makan/contracts';
import { cloudCopyCases, effectMarkCases, neverDeletes, retentionCases, storeContract, type MakeStore, type StoreUnderTest, type Subject } from '../../port/tests/contract.ts';
import { StationLogin } from '../../../station-login/port/index.ts';
import { sqliteStationEventStore } from '../store.ts';
import type { SqlDatabase } from '../sql.ts';
import { nodeSqlite, scratch } from './node-sqlite.ts';
import { expoSqlite } from '../expo.ts';

/**
 * The SQLite device store (ADR 0012 D2) under the port's shared cases, on a
 * real SQLite file through node:sqlite: a restart closes the connection and
 * opens the same file again, as a reboot does. Then what only a real database
 * shows: a really full disk, the durability settings, and the database's own
 * refusal to change or drop an event outside `forget`.
 */
const files = scratch();
afterAll(() => {
  files.cleanUp();
});

/** expo-sqlite as the kiosk has it, on node:sqlite in this test's folder: each name the device adapter opens, and the file it opens there. */
const onDevice = vi.hoisted(() => ({ dir: '', opened: [] as string[] }));
vi.mock('expo-sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  type Value = string | number | null;
  return {
    openDatabaseSync: (name: string) => {
      onDevice.opened.push(name);
      const raw = new DatabaseSync(`${onDevice.dir}/${name}`);
      return {
        execSync: (sql: string) => {
          raw.exec(sql);
        },
        runSync: (sql: string, params: Value[]) => ({ changes: Number(raw.prepare(sql).run(...params).changes) }),
        getFirstSync: (sql: string, params: Value[]) => raw.prepare(sql).get(...params) ?? null,
        getAllSync: (sql: string, params: Value[]) => raw.prepare(sql).all(...params),
        closeSync: () => {
          raw.close();
        },
      };
    },
  };
});
onDevice.dir = dirname(files.file('device'));

function onFile(file: string, clock?: () => Instant): StoreUnderTest & Subject {
  const db = nodeSqlite(file);
  const store = sqliteStationEventStore(db, clock === undefined ? {} : { clock });
  return {
    store,
    async reopen() {
      db.close();
      return Promise.resolve(onFile(file, clock));
    },
    async restart() {
      db.close();
      return Promise.resolve(onFile(file, clock));
    },
    arm: (scenario) => {
      db.full = scenario === 'disk-full';
    },
    // A file written before owners were kept: its events, straight into the table, and no owner row.
    unowned(events) {
      const other = files.file('unowned');
      const raw = nodeSqlite(other);
      sqliteStationEventStore(raw);
      for (const e of events) raw.run('INSERT INTO events (stream, sequence, event_id, command_id, test_epoch, body) VALUES (?, ?, ?, ?, ?, ?)', [e.streamId, e.sequence, e.eventId, e.commandId, null, JSON.stringify(e)]);
      raw.close();
      return Promise.resolve(onFile(other, clock));
    },
  };
}

const device: MakeStore = (options = {}) => Promise.resolve(onFile(files.file('store'), options.clock));

storeContract('device', device);
cloudCopyCases('device', device);
retentionCases('device', device);
effectMarkCases('device', device);

const u1 = 'u1' as StationId;
const u1e1 = 'u1@1' as StationStream;
const asU1 = { stationId: u1, series: 1 as Series };
const DAY = 24 * 60 * 60 * 1000;
const sold = (n: number, size = 0): NewEvent =>
  ({
    kind: 'thing sold',
    kindVersion: 1,
    payload: { n, pad: 'x'.repeat(size) },
    eventId: `0192a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`,
    streamId: u1e1,
    commandId: '0192a1b2-0000-7000-8000-00000000c001',
    groupId: '0192a1b2-0000-7000-8000-000000000001',
    actor: { kind: 'device', stationId: u1 },
    eventTime: '2026-11-17T10:00:00+08:00',
    stationId: u1,
    trading: { mode: 'live' },
  }) as unknown as NewEvent;

describe('device: R1 at run time, no sequence of operations loses or changes an event', () => {
  it('holds over 300 random runs of 80 steps, restarts on the same file included', async () => {
    for (let seed = 1; seed <= 300; seed++) {
      // The clock moves on every read of it, up to two days a step, so peer retention lapses and returns.
      const now = { at: Date.parse('2026-11-06T02:00:00Z') };
      const clock = (): Instant => new Date((now.at += Math.floor(DAY / 7))).toISOString() as Instant;
      await neverDeletes(() => Promise.resolve(onFile(files.file('random'), clock)), seed, 80);
    }
  }, 120_000);
});

describe('device: the v2 file, keyed by series', () => {
  it("the kiosk's own database (expoSqlite) opens station-v2.db, and leaves the old station-events.db beside it untouched", async () => {
    const old = join(onDevice.dir, 'station-events.db');
    const before = nodeSqlite(old);
    before.exec("CREATE TABLE events (stream TEXT, sequence INTEGER, body TEXT); INSERT INTO events VALUES ('u1', 1, '{}')");
    before.close();
    const bytes = readFileSync(old);
    const db = expoSqlite();
    const store = sqliteStationEventStore(db);
    expect(await store.open(asU1)).toEqual({ status: 'opened' });
    await store.append([sold(1)], () => undefined);
    db.close();
    expect(onDevice.opened).toEqual(['station-v2.db']);
    expect(readFileSync(old).equals(bytes)).toBe(true);
  });
});

describe('device: what only a real database shows', () => {
  it('keeps every committed write durable: WAL with synchronous FULL', () => {
    const db = nodeSqlite(files.file('pragmas'));
    sqliteStationEventStore(db);
    expect((db.get('PRAGMA journal_mode') as { journal_mode: string } | undefined)?.journal_mode).toBe('wal');
    // 2 is FULL: a commit returns only once it is on the disk, so a power cut after a paid sale loses nothing.
    expect((db.get('PRAGMA synchronous') as { synchronous: number } | undefined)?.synchronous).toBe(2);
  });

  it('a really full disk rejects with StorageFull, keeps every event, and takes the next write once there is room', async () => {
    const file = files.file('full');
    const db = nodeSqlite(file);
    const store = sqliteStationEventStore(db);
    await store.open(asU1);
    await store.append([sold(1)], () => undefined);
    const pages = (db.get('PRAGMA page_count') as { page_count: number } | undefined)?.page_count ?? 0;
    db.exec(`PRAGMA max_page_count = ${String(pages)}`);
    let refused: unknown;
    for (let n = 2; n < 200 && refused === undefined; n++) {
      await store.append([sold(n, 4000)], () => undefined).catch((error: unknown) => {
        refused = error;
      });
    }
    expect(refused).toBeInstanceOf(StorageFull);
    const held = (await store.read(u1e1, 0, 1000)).length;
    expect(held).toBeGreaterThanOrEqual(1);
    db.exec('PRAGMA max_page_count = 1073741823');
    const [next] = await store.append([sold(500)], () => undefined);
    expect(next?.sequence).toBe(held + 1);
  });

  it('a disk too full to create the tables refuses the store with StorageFull, and the same file opens once there is room', async () => {
    const file = files.file('full-at-start');
    const refused = nodeSqlite(file);
    refused.full = true;
    expect(() => sqliteStationEventStore(refused)).toThrow(StorageFull);
    expect(refused.raw.isOpen).toBe(false);
    const store = sqliteStationEventStore(nodeSqlite(file));
    await store.open(asU1);
    const [first] = await store.append([sold(1)], () => undefined);
    expect(first?.sequence).toBe(1);
  });

  it('the database itself refuses to change an event, or drop one outside forget', async () => {
    const db = nodeSqlite(files.file('guard'));
    const store = sqliteStationEventStore(db);
    await store.open(asU1);
    await store.append([sold(1)], () => undefined);
    expect(() => db.run("UPDATE events SET body = '{}'")).toThrow(/never changed/);
    expect(() => db.run('DELETE FROM events')).toThrow(/only forget/);
    // REPLACE deletes the row it conflicts with without firing a DELETE trigger: the INSERT trigger refuses it first.
    expect(() => db.run("INSERT OR REPLACE INTO events SELECT stream, sequence, event_id, command_id, test_epoch, '{}' FROM events")).toThrow(/never replaced/);
    expect(() => db.run("INSERT OR REPLACE INTO events (rowid, stream, sequence, event_id, command_id, test_epoch, body) SELECT rowid, stream, sequence, 'other', command_id, test_epoch, '{}' FROM events")).toThrow(/never replaced/);
    // v2 holds one event per (stream, sequence): another event id at a held sequence would REPLACE it.
    expect(() => db.run("INSERT OR REPLACE INTO events (stream, sequence, event_id, command_id, test_epoch, body) SELECT stream, sequence, 'other', command_id, test_epoch, '{}' FROM events")).toThrow(/never replaced/);
    const held = await store.read(u1e1, 0, 10);
    expect(held).toHaveLength(1);
    expect(held[0]?.payload).toEqual({ n: 1, pad: '' });
  });

  it("an ingest costs what its batch costs, not what the peer's replica holds", async () => {
    const db = nodeSqlite(files.file('replica'));
    let statements = 0;
    const counted: SqlDatabase = {
      exec: (sql) => {
        db.exec(sql);
      },
      run: (sql, params) => (statements++, db.run(sql, params)),
      get: (sql, params) => (statements++, db.get(sql, params)),
      all: (sql, params) => (statements++, db.all(sql, params)),
      close: () => {
        db.close();
      },
    };
    const store = sqliteStationEventStore(counted);
    await store.open(asU1);
    const peer = (stream: string, n: number): StoredEvent =>
      ({ ...sold(n), streamId: stream, stationId: stream, sequence: n as Sequence, recordedTime: '2026-11-17T10:00:00+08:00' }) as unknown as StoredEvent;
    const long = 'u2@1' as StationStream;
    const short = 'u3@1' as StationStream;
    const LONG = 20_000;
    expect(await store.ingest(long, Array.from({ length: LONG }, (_, i) => peer(long, i + 1)))).toBe(LONG);
    expect(await store.ingest(short, Array.from({ length: 10 }, (_, i) => peer(short, i + 1)))).toBe(10);
    const cost = async (stream: StationStream, next: number) => {
      const before = statements;
      expect(await store.ingest(stream, [peer(stream, next), peer(stream, next + 1)])).toBe(next + 1);
      return statements - before;
    };
    const onShort = await cost(short, 11);
    const onLong = await cost(long, LONG + 1);
    // A re-walk from the first event, one statement a step, would issue one per held event: 20k. A re-walk inside one statement is the next test's.
    expect(onShort).toBeLessThan(20);
    expect(onLong).toBe(onShort);
  }, 60_000);

  it("an ingest into a long replica takes the time an ingest into a short one does", async () => {
    const db = nodeSqlite(files.file('replica-time'));
    const store = sqliteStationEventStore(db);
    await store.open(asU1);
    // This connection only: a commit skips the fsync and no checkpoint runs, so the time is the work SQLite does, not the disk's.
    db.exec('PRAGMA synchronous = NORMAL');
    db.exec('PRAGMA wal_autocheckpoint = 0');
    const peer = (stream: string, n: number): StoredEvent =>
      ({ ...sold(n), streamId: stream, stationId: stream, sequence: n as Sequence, recordedTime: '2026-11-17T10:00:00+08:00' }) as unknown as StoredEvent;
    const long = 'u2@1' as StationStream;
    const short = 'u3@1' as StationStream;
    const LONG = 50_000;
    expect(await store.ingest(long, Array.from({ length: LONG }, (_, i) => peer(long, i + 1)))).toBe(LONG);
    expect(await store.ingest(short, Array.from({ length: 10 }, (_, i) => peer(short, i + 1)))).toBe(10);
    const timed = async (stream: StationStream, from: number) => {
      const started = performance.now();
      for (let n = from; n < from + 200; n++) expect(await store.ingest(stream, [peer(stream, n)])).toBe(n);
      return performance.now() - started;
    };
    const onShort = await timed(short, 11);
    const onLong = await timed(long, LONG + 1);
    // A re-walk of the 50k held events, even inside one statement, costs milliseconds an ingest: seconds over 200.
    expect(onLong).toBeLessThan(onShort * 5 + 300);
  }, 60_000);

  it("switching the cloud's copy never reaches the events table", async () => {
    const db = nodeSqlite(files.file('switch'));
    const store = sqliteStationEventStore(db);
    await store.open(asU1);
    await store.append([sold(1)], () => undefined);
    const before = JSON.stringify(db.all('SELECT * FROM events'));
    const down = { ...sold(2), streamId: '0192a1b2-0000-7000-8000-000000000001', sequence: 1 as Sequence, recordedTime: '2026-11-17T10:00:00+08:00' } as unknown as StoredEvent;
    for (const key of ['k1', 'k2', 'k3']) {
      await store.holdCloud(key, [down], { through: 1 as Sequence, complete: true });
      await store.switchCloud(key);
    }
    expect(JSON.stringify(db.all('SELECT * FROM events'))).toBe(before);
  });

  it('a station login put in the binding by mistake reaches no byte of the database or its journal', async () => {
    const file = files.file('login');
    const db = nodeSqlite(file);
    const store = sqliteStationEventStore(db);
    await store.open(asU1);
    const secret = 'q3Xv7mJ0aB4cD8eF2gH6iK1lM5nP9rS3tU7wY0zA2bC';
    await store.keepBinding({ outletName: 'KM Test', login: new StationLogin(secret) });
    await store.append([{ ...sold(1), payload: { login: new StationLogin(secret) } }], () => undefined);
    // Read before closing too: the WAL file holds the writes until a checkpoint folds them into the database.
    const bytes = () => readdirSync(dirname(file)).filter((name) => name.startsWith(basename(file))).map((name) => readFileSync(join(dirname(file), name)).toString('latin1'));
    expect(bytes().some((text) => text.includes(secret))).toBe(false);
    db.close();
    expect(bytes().some((text) => text.includes(secret))).toBe(false);
    expect(bytes().join('')).toContain('[station login]');
  });
});
