import { AppendTooLarge, MOST_EVENTS_IN_AN_APPEND, StorageFull, partsOf, stationStream, type CommandId, type EffectMarks, type Instant, type NewEvent, type Sequence, type StationId, type StationStream, type StoredEvent, type Series, type StreamId, type TradingStamp } from '@makan/contracts';
import { stationEventStore, type CloudCopy, type Destination, type LocalEvent, type LocalPosition, type OpenResult, type ProjectionTable, type StationEventStoreAdapter, type StoreOwner } from '../port/index.ts';
import { isFull, type SqlDatabase, type SqlValue } from './sql.ts';

/**
 * The station's own log on the kiosk's disk (ADR 0012 D2: SQLite, one events
 * table), behind the same port as the emulator and passing the same cases
 * (seams/station-event-store/port/tests).
 *
 * Durable: WAL with synchronous FULL, so a write has reached the disk when
 * `append` resolves and a power cut right after a paid sale loses nothing.
 * Atomic: every write is one transaction, opened and committed within one
 * turn of the event loop (the driver is synchronous), so no other call runs
 * inside it and nothing of a write that throws is kept.
 *
 * Owned by one station in one series (fnb-pos station-stream-epoch.md
 * 2): the `station` row holds the owner, `own_streams` every own stream it
 * opened, oldest first, with what `forget` dropped of it. One cursor per own
 * stream per destination. No two events of a stream share a sequence.
 *
 * Never deletes (R1, rule V11): only `forget` removes an event, and the
 * database refuses everything else itself: a trigger aborts any UPDATE of an
 * event, any DELETE of one unless `forget` is running and the event is a
 * test one, and any INSERT of an event id or a sequence its stream holds (so
 * INSERT OR REPLACE, which deletes without firing the DELETE trigger, cannot
 * overwrite one). The cloud's held copies live in their own tables
 * (`cloud_copies`, `cloud_held`), so building and switching a copy never
 * reaches the events.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS station (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  station_id TEXT NOT NULL,
  series INTEGER NOT NULL CHECK (series >= 1),
  view TEXT,
  forgetting INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS own_streams (
  stream TEXT PRIMARY KEY,
  series INTEGER NOT NULL UNIQUE CHECK (series >= 1),
  forgotten INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS events (
  stream TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  event_id TEXT NOT NULL,
  command_id TEXT NOT NULL,
  test_epoch INTEGER,
  body TEXT NOT NULL,
  UNIQUE (stream, event_id),
  UNIQUE (stream, sequence)
);
CREATE INDEX IF NOT EXISTS events_by_command ON events (stream, command_id);
CREATE TRIGGER IF NOT EXISTS events_never_change BEFORE UPDATE ON events
BEGIN
  SELECT RAISE(ABORT, 'station event store: an event is never changed');
END;
CREATE TRIGGER IF NOT EXISTS events_only_forgotten BEFORE DELETE ON events
WHEN old.test_epoch IS NULL OR (SELECT forgetting FROM station) IS NOT 1
BEGIN
  SELECT RAISE(ABORT, 'station event store: only forget drops an event, and only a test one');
END;
CREATE TRIGGER IF NOT EXISTS events_never_replaced BEFORE INSERT ON events
WHEN EXISTS (SELECT 1 FROM events WHERE stream = new.stream AND (event_id = new.event_id OR sequence = new.sequence))
  OR (new.rowid > 0 AND EXISTS (SELECT 1 FROM events WHERE rowid = new.rowid))
BEGIN
  SELECT RAISE(ABORT, 'station event store: an event id is held once, and a held event is never replaced');
END;
CREATE TABLE IF NOT EXISTS peer_heads (
  stream TEXT PRIMARY KEY,
  first INTEGER NOT NULL,
  contiguous INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS projection_rows (
  projection TEXT NOT NULL,
  key TEXT NOT NULL,
  row TEXT,
  UNIQUE (projection, key)
);
CREATE TABLE IF NOT EXISTS cursors (
  stream TEXT NOT NULL,
  destination TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (stream, destination)
);
CREATE TABLE IF NOT EXISTS effect_marks (
  stream TEXT NOT NULL,
  effect TEXT NOT NULL,
  started INTEGER NOT NULL,
  settled INTEGER NOT NULL CHECK (settled <= started),
  started_at TEXT,
  held_since TEXT,
  PRIMARY KEY (stream, effect)
);
CREATE TABLE IF NOT EXISTS cloud_copies (
  slot TEXT PRIMARY KEY CHECK (slot IN ('in use', 'building')),
  key TEXT NOT NULL,
  through INTEGER NOT NULL,
  complete INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cloud_held (
  slot TEXT NOT NULL CHECK (slot IN ('in use', 'building')),
  sequence INTEGER NOT NULL,
  event_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  outlet_id TEXT,
  body TEXT NOT NULL,
  UNIQUE (slot, event_id)
);
CREATE INDEX IF NOT EXISTS cloud_held_by_sequence ON cloud_held (slot, sequence);
CREATE TABLE IF NOT EXISTS station_binding (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  binding TEXT NOT NULL
);
`;

export const PEER_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export interface SqliteStoreOptions {
  /** The store's clock: the recorded time of each append, and when a cursor moved (peer retention). */
  readonly clock?: () => Instant;
  /** How long a peer whose cursor has not moved still pins the floor (station setting, default 7 days). */
  readonly peerRetentionMs?: number;
}

type Slot = 'in use' | 'building';
interface StationRow {
  readonly station_id: string;
  readonly series: number;
  readonly view: string | null;
}
interface OwnStreamRow {
  readonly stream: string;
}
interface CopyRow {
  readonly key: string;
  readonly through: number;
  readonly complete: number;
}
interface BodyRow {
  readonly body: string;
}
interface TopRow {
  readonly top: number | null;
}
interface PeerHeadRow {
  readonly first: number;
  readonly contiguous: number;
}
interface ProjectionRow {
  readonly key: string;
  readonly row: string | null;
}
interface BindingRow {
  readonly binding: string;
}
interface EffectRow {
  readonly started: number;
  readonly settled: number;
  readonly started_at: string | null;
  readonly held_since: string | null;
}
interface CursorRow {
  readonly destination: string;
  readonly sequence: number;
  readonly at: string;
}

const systemClock = (): Instant => new Date().toISOString() as Instant;
const body = (row: BodyRow): StoredEvent => JSON.parse(row.body) as StoredEvent;
const testEpochOf = (event: StoredEvent): number | null => {
  const trading = (event as StoredEvent & { readonly trading?: TradingStamp }).trading;
  return trading?.mode === 'test' ? trading.epoch : null;
};
/** A projection row as kept: JSON, and SQL NULL for a row set to undefined. */
const encodeRow = (row: unknown): string | null => (row === undefined ? null : JSON.stringify(row));
const decodeRow = (text: string | null | undefined): unknown => (text === null || text === undefined ? undefined : JSON.parse(text));

/** A held value, deep-frozen, as the emulator hands its own out: a fold cannot change an event it was handed. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
}

const settle = <T>(work: () => T): Promise<T> => {
  try {
    return Promise.resolve(work());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
};

/** Opens the store on `db` (creating its tables on a new file), durable before the first write. */
export function sqliteStationEventStore(db: SqlDatabase, options: SqliteStoreOptions = {}): StationEventStoreAdapter {
  const { clock = systemClock, peerRetentionMs = PEER_RETENTION_MS } = options;
  try {
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = FULL');
    db.exec(SCHEMA);
  } catch (error) {
    try {
      db.close();
    } catch {
      // The store never opened: nothing more is held on the file.
    }
    throw isFull(error) ? new StorageFull(stationEventStore.name) : error;
  }

  /** One transaction: everything `work` writes is kept, or nothing is. SQLITE_FULL anywhere in it is StorageFull. */
  const write = <T>(work: () => T): T => {
    try {
      db.exec('BEGIN IMMEDIATE');
    } catch (error) {
      throw isFull(error) ? new StorageFull(stationEventStore.name) : error;
    }
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // SQLite already rolled back (it does on some SQLITE_FULL failures): nothing is left to undo.
      }
      throw isFull(error) ? new StorageFull(stationEventStore.name) : error;
    }
  };

  const stationRow = () => db.get('SELECT station_id, series, view FROM station WHERE one = 1') as StationRow | undefined;
  const ownerNow = (): StoreOwner | null => {
    const row = stationRow();
    return row === undefined ? null : { stationId: row.station_id as StationId, series: row.series as Series };
  };
  /** The stream the owner appends to, undefined before `open`. */
  const current = (): StationStream | undefined => {
    const owner = ownerNow();
    return owner === null ? undefined : stationStream(owner.stationId, owner.series);
  };
  const opened = (): StationStream => {
    const now = current();
    if (now === undefined) throw new Error('station event store: not opened as a station yet');
    return now;
  };
  const ownStreamsNow = (): StationStream[] => db.all('SELECT stream FROM own_streams ORDER BY series').map((row) => (row as OwnStreamRow).stream as StationStream);
  const forgottenOf = (stream: string): Sequence | 0 => ((db.get('SELECT forgotten AS top FROM own_streams WHERE stream = ?', [stream]) as TopRow | undefined)?.top ?? 0) as Sequence | 0;
  const highest = (sql: string, params: readonly SqlValue[]): number => (db.get(sql, params) as TopRow | undefined)?.top ?? 0;
  const isOwn = (stream: string): boolean => db.get('SELECT 1 AS top FROM own_streams WHERE stream = ?', [stream]) !== undefined;
  /** The highest sequence ever appended to an own stream, held or forgotten; 0 for any other stream. */
  const head = (stream: string): Sequence | 0 => (isOwn(stream) ? (Math.max(highest('SELECT MAX(sequence) AS top FROM events WHERE stream = ?', [stream]), forgottenOf(stream)) as Sequence | 0) : 0);
  const cursorOf = (stream: string, destination: Destination): Sequence | 0 => ((db.get('SELECT sequence FROM cursors WHERE stream = ? AND destination = ?', [stream, destination]) as CursorRow | undefined)?.sequence ?? 0) as Sequence | 0;
  const marksOf = (stream: string, effect: string): EffectMarks | null => {
    const row = db.get('SELECT started, settled, started_at, held_since FROM effect_marks WHERE stream = ? AND effect = ?', [stream, effect]) as EffectRow | undefined;
    return row === undefined ? null : { started: row.started, settled: row.settled, startedAt: row.started_at as Instant | null, heldSince: row.held_since as Instant | null };
  };
  const keepMarks = (stream: string, effect: string, marks: EffectMarks) =>
    write(() => db.run('INSERT INTO effect_marks (stream, effect, started, settled, started_at, held_since) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (stream, effect) DO UPDATE SET started = excluded.started, settled = excluded.settled, started_at = excluded.started_at, held_since = excluded.held_since', [stream, effect, marks.started, marks.settled, marks.startedAt, marks.heldSince]));
  const floor = (stream: string): Sequence | 0 => {
    const now = Date.parse(clock());
    const pinning = db.all('SELECT destination, sequence, at FROM cursors WHERE stream = ?', [stream]).map((row) => row as CursorRow)
      .filter((cursor) => cursor.destination === 'cloud' || now - Date.parse(cursor.at) <= peerRetentionMs)
      .map((cursor) => cursor.sequence);
    // Never above the cloud's cursor: with no cloud cursor yet, nothing may be forgotten.
    return Math.min(cursorOf(stream, 'cloud'), ...pinning) as Sequence | 0;
  };
  const events = (sql: string, params: readonly SqlValue[]): StoredEvent[] => db.all(sql, params).map((row) => body(row as BodyRow));
  const columns = (stream: string, event: StoredEvent): SqlValue[] => [stream, event.sequence, event.eventId, event.commandId, testEpochOf(event), JSON.stringify(event)];
  /** An own event: an event id or a sequence already held aborts the whole append (the events table's trigger). */
  const appendEvent = (stream: string, event: StoredEvent): number =>
    db.run('INSERT INTO events (stream, sequence, event_id, command_id, test_epoch, body) VALUES (?, ?, ?, ?, ?, ?)', columns(stream, event));
  /** A peer's event, kept only when its id and its sequence are new to the replica: the first copy wins. */
  const ingestEvent = (stream: string, event: StoredEvent): number =>
    db.run('INSERT INTO events (stream, sequence, event_id, command_id, test_epoch, body) SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM events WHERE stream = ? AND (event_id = ? OR sequence = ?))', [...columns(stream, event), stream, event.eventId, event.sequence]);
  const rowOf = (projection: string, key: string): unknown => decodeRow((db.get('SELECT row FROM projection_rows WHERE projection = ? AND key = ?', [projection, key]) as ProjectionRow | undefined)?.row);
  const setRow = (projection: string, key: string, row: unknown) => {
    db.run('INSERT INTO projection_rows (projection, key, row) VALUES (?, ?, ?) ON CONFLICT (projection, key) DO UPDATE SET row = excluded.row', [projection, key, encodeRow(row)]);
  };
  const copyIn = (slot: Slot): CloudCopy | null => {
    const row = db.get('SELECT key, through, complete FROM cloud_copies WHERE slot = ?', [slot]) as CopyRow | undefined;
    return row === undefined ? null : { key: row.key, through: row.through as Sequence | 0, complete: row.complete === 1 };
  };

  /** Spec 2.1's table: what opening as `next` answers, and the owner it leaves. */
  const open = (next: StoreOwner): OpenResult => {
    const owner = ownerNow();
    const stream = stationStream(next.stationId, next.series);
    if (owner === null) {
      if (db.get('SELECT 1 AS top FROM events LIMIT 1') !== undefined) return { status: 'refused', reason: 'store not empty' };
      write(() => {
        db.run('INSERT INTO station (one, station_id, series) VALUES (1, ?, ?)', [next.stationId, next.series]);
        db.run('INSERT INTO own_streams (stream, series) VALUES (?, ?)', [stream, next.series]);
      });
      return { status: 'opened' };
    }
    if (next.stationId !== owner.stationId) return { status: 'refused', reason: 'another station' };
    if (next.series < owner.series) return { status: 'refused', reason: 'older series' };
    if (next.series === owner.series) return { status: 'opened' };
    const previous = { series: owner.series, head: head(stationStream(owner.stationId, owner.series)) };
    write(() => {
      db.run('UPDATE station SET series = ? WHERE one = 1', [next.series]);
      db.run('INSERT INTO own_streams (stream, series) VALUES (?, ?)', [stream, next.series]);
    });
    return { status: 'rolled', previous };
  };

  return {
    open: (next) => settle(() => open(next)),
    owner: () => settle(ownerNow),
    ownStreams: () => settle(() => ownStreamsNow().map((stream) => ({ stream, head: head(stream) }))),
    append: (batch, writeProjections) =>
      settle(() => {
        const mine = opened();
        if (batch.length === 0) return [];
        if (batch.length > MOST_EVENTS_IN_AN_APPEND) throw new AppendTooLarge(stationEventStore.name, batch.length);
        const stream = batch[0]?.streamId as StreamId;
        if (batch.some((e) => e.streamId !== stream)) throw new Error('station event store: one append writes one stream');
        if (stream !== mine) throw new Error(`station event store: this store's current stream is '${mine}', not '${stream}'`);
        return write(() => {
          const recordedTime = clock();
          const start = head(mine);
          const stored = frozen(batch.map((event: NewEvent, i): StoredEvent => ({ ...event, sequence: (start + i + 1) as Sequence, recordedTime })));
          for (const event of stored) appendEvent(mine, event);
          writeProjections(stored, { get: rowOf, set: setRow });
          return stored;
        });
      }),
    row: (projection, key) => settle(() => rowOf(projection, key)),
    rows: (projection) => settle(() => new Map(db.all('SELECT key, row FROM projection_rows WHERE projection = ? ORDER BY rowid', [projection]).map((row) => row as ProjectionRow).map((r) => [r.key, decodeRow(r.row)]))),
    projectionView: () => settle(() => stationRow()?.view ?? null),
    async rebuildProjections(view, build) {
      opened();
      // Staged in memory while `build` reads the stream page by page, then kept in one transaction: no write stays open across its awaits.
      const staged = new Map<string, Map<string, unknown>>();
      const table: ProjectionTable = {
        get: (projection, key) => structuredClone(staged.get(projection)?.get(key)),
        set: (projection, key, row) => {
          const rows = staged.get(projection) ?? new Map<string, unknown>();
          rows.set(key, structuredClone(row));
          staged.set(projection, rows);
        },
      };
      await build(table);
      write(() => {
        // The projection rows are rebuilt whole; the events are never touched.
        db.run('DELETE FROM projection_rows');
        for (const [projection, rows] of staged) for (const [key, row] of rows) setRow(projection, key, row);
        db.run('UPDATE station SET view = ? WHERE one = 1', [view]);
      });
    },
    read: (stream, after, limit) => settle(() => events('SELECT body FROM events WHERE stream = ? AND sequence > ? ORDER BY sequence LIMIT ?', [stream, after, Math.min(limit, Number.MAX_SAFE_INTEGER)])),
    byCommand: (commandId: CommandId) => settle(() => events('SELECT events.body FROM events JOIN own_streams ON own_streams.stream = events.stream WHERE events.command_id = ? ORDER BY own_streams.series, events.sequence', [commandId])),
    readLocal: (after, limit) =>
      settle(() =>
        db.all('SELECT rowid AS position, body FROM events WHERE rowid > ? ORDER BY rowid LIMIT ?', [after, Math.min(limit, Number.MAX_SAFE_INTEGER)])
          .map((row) => row as BodyRow & { readonly position: number })
          .map((row): LocalEvent => ({ position: row.position as LocalPosition, event: body(row) })),
      ),
    ingest: (stream: StationStream, batch: readonly StoredEvent[], writeProjections) =>
      settle(() => {
        const owner = opened();
        if (partsOf(stream).station === partsOf(owner).station) throw new Error(`station event store: '${stream}' is this station's own stream`);
        return write(() => {
          // New by event id and by sequence: the first copy wins, a later one changes nothing.
          const taken: StoredEvent[] = [];
          for (const event of batch) if (event.streamId === stream && ingestEvent(stream, event) > 0) taken.push(event);
          // In the same transaction: a fold that throws rolls the kept events back with it.
          if (writeProjections !== undefined && taken.length > 0) writeProjections(frozen(taken), { get: rowOf, set: setRow });
          // The end of the first contiguous run, from the first sequence held: a replica restarted at an epoch starts above 1.
          // Walked on from the run's end kept last time, unless an earlier first event has arrived since.
          const first = (db.get('SELECT MIN(sequence) AS top FROM events WHERE stream = ?', [stream]) as TopRow | undefined)?.top ?? null;
          if (first === null) return 0;
          const kept = db.get('SELECT first, contiguous FROM peer_heads WHERE stream = ?', [stream]) as PeerHeadRow | undefined;
          const from = kept?.first === first ? kept.contiguous : first;
          let contiguous = from;
          while (db.get('SELECT 1 AS held FROM events WHERE stream = ? AND sequence = ?', [stream, contiguous + 1]) !== undefined) contiguous++;
          db.run('INSERT INTO peer_heads (stream, first, contiguous) VALUES (?, ?, ?) ON CONFLICT (stream) DO UPDATE SET first = excluded.first, contiguous = excluded.contiguous', [stream, first, contiguous]);
          return contiguous as Sequence | 0;
        });
      }),
    cursor: (stream, destination) => settle(() => cursorOf(stream, destination)),
    advance: (stream, destination, to) =>
      settle(() => {
        const top = head(stream);
        if (to > top) throw new Error(`station event store: cannot advance ${destination} on ${stream} to ${String(to)}, past the stream's head ${String(top)}`);
        if (to < cursorOf(stream, destination)) throw new Error(`station event store: a cursor never goes back (${destination} is at ${String(cursorOf(stream, destination))} on ${stream})`);
        write(() => db.run('INSERT INTO cursors (stream, destination, sequence, at) VALUES (?, ?, ?, ?) ON CONFLICT (stream, destination) DO UPDATE SET sequence = excluded.sequence, at = excluded.at', [stream, destination, to, clock()]));
      }),
    effectMarks: (stream, effect) => settle(() => marksOf(stream, effect)),
    // Each mark is its own transaction under synchronous FULL: on the disk before it resolves, so an at-most-once effect's `started` and hold survive a power cut.
    markEffect: (stream, effect, mark, to) =>
      settle(() => {
        if (!isOwn(stream)) throw new Error(`station event store: cannot mark ${effect} on ${stream}, not one of its own streams`);
        const now = marksOf(stream, effect) ?? { started: 0, settled: 0, startedAt: null, heldSince: null };
        const top = head(stream);
        if (to > top) throw new Error(`station event store: cannot mark ${effect} ${mark} on ${stream} at ${String(to)}, past the stream's head ${String(top)}`);
        if (to < now[mark]) throw new Error(`station event store: an effect mark never goes back (${effect} ${mark} is at ${String(now[mark])} on ${stream})`);
        if (mark === 'settled' && to > now.started) throw new Error(`station event store: ${effect} cannot be settled at ${String(to)} on ${stream}, above started ${String(now.started)}`);
        keepMarks(stream, effect, mark === 'started' ? { ...now, started: to, startedAt: clock() } : { ...now, settled: to });
      }),
    holdEffect: (stream, effect, since) =>
      settle(() => {
        const now = marksOf(stream, effect);
        if (now === null) throw new Error(`station event store: cannot hold ${effect} on ${stream}, an effect it has never seen there`);
        keepMarks(stream, effect, { ...now, heldSince: since });
      }),
    floor: (stream) => settle(() => floor(stream)),
    forget(stream, { testEpochBefore }) {
      return settle(() => {
        if (!isOwn(stream)) return 0;
        const which: readonly SqlValue[] = [stream, floor(stream), testEpochBefore];
        return write(() => {
          // The events table's trigger lets a test event go only while this flag is up, inside this one transaction.
          db.run('UPDATE station SET forgetting = 1 WHERE one = 1');
          const top = highest('SELECT MAX(sequence) AS top FROM events WHERE stream = ? AND sequence <= ? AND test_epoch IS NOT NULL AND test_epoch < ?', which);
          db.run('DELETE FROM events WHERE stream = ? AND sequence <= ? AND test_epoch IS NOT NULL AND test_epoch < ?', which);
          db.run('UPDATE own_streams SET forgotten = MAX(forgotten, ?) WHERE stream = ?', [top, stream]);
          db.run('UPDATE station SET forgetting = 0 WHERE one = 1');
          return forgottenOf(stream);
        });
      });
    },
    forgotten: (stream) => settle(() => forgottenOf(stream)),
    holdCloud: (key, batch, cursor) =>
      settle(() => {
        const inUse = copyIn('in use');
        const building = copyIn('building');
        const slot: Slot = inUse?.key === key ? 'in use' : 'building';
        const into = slot === 'in use' ? inUse : building?.key === key ? building : null;
        if (cursor.through < (into?.through ?? 0)) throw new Error(`station event store: the cloud copy '${key}' is held through ${String(into?.through ?? 0)}; a cursor never goes back to ${String(cursor.through)}`);
        write(() => {
          // A new key replaces a copy being built under another key, and the key in use drops it (the cloud went back to it).
          // Only a held copy of the cloud, never an event of the station.
          if ((slot === 'building' && into === null) || slot === 'in use') {
            db.run("DELETE FROM cloud_held WHERE slot = 'building'");
            db.run("DELETE FROM cloud_copies WHERE slot = 'building'");
          }
          for (const event of batch) {
            const outletId = (event as { readonly outletId?: string }).outletId ?? null;
            db.run('INSERT INTO cloud_held (slot, sequence, event_id, kind, outlet_id, body) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (slot, event_id) DO NOTHING', [slot, event.sequence, event.eventId, event.kind, outletId, JSON.stringify(event)]);
          }
          db.run('INSERT INTO cloud_copies (slot, key, through, complete) VALUES (?, ?, ?, ?) ON CONFLICT (slot) DO UPDATE SET key = excluded.key, through = excluded.through, complete = excluded.complete', [slot, key, cursor.through, cursor.complete ? 1 : 0]);
        });
      }),
    switchCloud: (key) =>
      settle(() => {
        const building = copyIn('building');
        if (building?.key !== key) throw new Error(`station event store: no copy '${key}' is being built`);
        if (!building.complete) throw new Error(`station event store: the cloud copy '${key}' is not complete`);
        write(() => {
          // Only the held copies' own tables: the copy in use goes, the one built beside it takes its place.
          db.run("DELETE FROM cloud_held WHERE slot = 'in use'");
          db.run("UPDATE cloud_held SET slot = 'in use' WHERE slot = 'building'");
          db.run("DELETE FROM cloud_copies WHERE slot = 'in use'");
          db.run("UPDATE cloud_copies SET slot = 'in use' WHERE slot = 'building'");
        });
      }),
    readCloud: (read) =>
      settle(() => {
        const kinds = [...read.kinds];
        const outlet = read.outletId === undefined ? '' : ' AND outlet_id = ?';
        const params: SqlValue[] = [...kinds, read.after, ...(read.outletId === undefined ? [] : [read.outletId])];
        return db.all(`SELECT body FROM cloud_held WHERE slot = 'in use' AND kind IN (${kinds.map(() => '?').join(', ')}) AND sequence > ?${outlet} ORDER BY sequence, rowid`, params).map((row) => body(row as BodyRow));
      }),
    cloudCopies: () => settle(() => ({ inUse: copyIn('in use'), building: copyIn('building') })),
    binding: () =>
      settle(() => {
        const row = db.get('SELECT binding FROM station_binding WHERE one = 1') as BindingRow | undefined;
        return row === undefined ? null : (JSON.parse(row.binding) as unknown);
      }),
    keepBinding: (binding) =>
      settle(() => {
        // As JSON: a StationLogin in it is kept as `[station login]`, never its secret.
        const text = JSON.stringify(binding) as string | undefined;
        if (text === undefined) throw new Error('station event store: a binding is a value JSON keeps');
        write(() => db.run('INSERT INTO station_binding (one, binding) VALUES (1, ?) ON CONFLICT (one) DO UPDATE SET binding = excluded.binding', [text]));
      }),
  };
}
