import { FIRST_TEST_EPOCH, partsOf, stationStream, type NewEvent, type Sequence, type StationId, type StationStream, type StoredEvent, type Series, type TestEpoch, type TradingStamp } from '@makan/contracts';
import type { Destination, StationEventStoreAdapter } from '../index.ts';

/**
 * R1's run-time invariant, for any station event store adapter (the emulator
 * and the SQLite device store): drive it through every public operation in a
 * random order, rollovers to a later series included, with a caller
 * that also tampers with what it passed in and what it got back, and after
 * every step assert that
 *
 *  - every event the store ever held is still held, byte for byte,
 *  - no stream's event count and no stream's highest sequence ever goes down,
 *  - a new own event never reuses a (stream, sequence), and no event is held twice,
 *  - an older series never takes the store back,
 *
 * except that `forget` may drop test events of the own stream it is given,
 * of an epoch before the one it is given, at or below the `floor()` it ran
 * under (never above that stream's cloud cursor). Nothing here knows how the
 * store is built: whatever way an adapter finds to lose an event, this sees it.
 */
export interface Subject {
  readonly store: StationEventStoreAdapter;
  /** The same storage reopened by a fresh adapter, as after a reboot: not opened as a station yet. */
  restart(): Promise<Subject>;
  /** Fill or free the disk, where the adapter can (the emulator's scenarios). */
  arm?(scenario: 'healthy' | 'disk-full'): void;
  /** Event arrays the adapter hands out beyond the port (the emulator's state and observed): the caller tampers with them too. */
  exposed?(): readonly (readonly unknown[])[];
}

export const kiosk = 'u1' as StationId;
const peers = ['kds-1@1', 'u2@1', 'kds-1@2'] as const satisfies readonly string[];

/** A small seeded generator (mulberry32), so a failing run names the seed that replays it. */
export function random(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (below: number): number => Math.floor(next() * below);
  return { next, int, pick: <T>(from: readonly T[]): T => from[int(from.length)] as T };
}

interface Kept {
  readonly stream: string;
  readonly sequence: number;
  readonly json: string;
  readonly trading: TradingStamp;
}

const json = (event: StoredEvent): string => JSON.stringify(event);
/** A deep copy: the caller's own object, apart from anything the store holds. */
const copy = (event: StoredEvent): StoredEvent => JSON.parse(JSON.stringify(event)) as StoredEvent;
const tradingOf = (event: StoredEvent): TradingStamp => (event as StoredEvent & { trading?: TradingStamp }).trading ?? { mode: 'live' };

/** Tries to change an event or array in place; a frozen one refuses, which is what a store should do. */
function tamper(target: unknown): void {
  try {
    if (Array.isArray(target)) {
      target.pop();
      target.length = 0;
      return;
    }
    const event = target as { payload?: Record<string, unknown>; sequence?: number };
    if (event.payload !== undefined) event.payload['n'] = 'tampered';
    if (event.sequence !== undefined) event.sequence = 0;
  } catch {
    // Frozen: refused.
  }
}

export type Step = (what: string) => void;

/** One random run of `steps` operations; throws with the seed and the step on the first broken invariant. */
export async function neverDeletes(start: () => Promise<Subject>, seed: number, steps: number, log: Step = () => undefined): Promise<void> {
  const rnd = random(seed);
  let subject = await start();
  const kept = new Map<string, Kept>();
  const counts = new Map<string, number>();
  const highest = new Map<string, number>();
  /** The highest sequence each own stream has handed out: a new own event above it, or it is reused. */
  const ownHead = new Map<string, number>();
  let series = 1 as Series;
  const current = () => stationStream(kiosk, series);
  /** Every own stream opened, oldest first: the current one last. */
  const own: StationStream[] = [current()];
  let made = 0;
  const peerEvents = new Map<string, StoredEvent[]>(peers.map((p) => [p, []]));
  const epochs = [FIRST_TEST_EPOCH, (FIRST_TEST_EPOCH + 1) as TestEpoch, (FIRST_TEST_EPOCH + 2) as TestEpoch];

  const history: string[] = [];
  const fail = (step: number, what: string, why: string): never => {
    throw new Error(`seed ${String(seed)}, step ${String(step)} (${what}): ${why}\n  after: ${history.slice(-8).join(' | ')}`);
  };
  const event = (stream: StationStream, n: number): NewEvent => {
    const trading: TradingStamp = rnd.int(3) === 0 ? { mode: 'live' } : { mode: 'test', epoch: rnd.pick(epochs) };
    const station = partsOf(stream).station;
    return {
      kind: 'thing raised',
      kindVersion: 1,
      payload: { n, note: rnd.int(1000) },
      eventId: `0192a1b2-0000-7000-8${String(peers.indexOf(stream as (typeof peers)[number]) + 1).padStart(3, '0')}-${String(n).padStart(12, '0')}`,
      streamId: stream,
      commandId: `0192a1b2-0000-7000-8000-${String(n % 7).padStart(12, '0')}`,
      groupId: '0192a1b2-0000-7000-8000-000000000001',
      actor: { kind: 'device', stationId: station },
      eventTime: '2026-11-06T10:00:00+08:00',
      stationId: station,
      trading,
    } as unknown as NewEvent;
  };
  const held = async (): Promise<Map<string, readonly StoredEvent[]>> => new Map(await Promise.all([...own, ...peers].map(async (stream) => [stream, await subject.store.read(stream as StationStream, 0, Number.MAX_SAFE_INTEGER)] as const)));

  /** Checks every invariant; `mayDrop` is the set of event ids this step's forget may drop. */
  const check = async (step: number, what: string, mayDrop: ReadonlySet<string> = new Set()) => {
    const now = await held();
    const byId = new Map<string, StoredEvent>();
    for (const events of now.values())
      for (const e of events) {
        const twin = byId.get(e.eventId);
        if (twin !== undefined) fail(step, what, `event ${e.eventId} is held twice: ${json(twin)} and ${json(e)}`);
        byId.set(e.eventId, e);
      }
    for (const [id, was] of kept) {
      const is = byId.get(id);
      if (is === undefined) {
        if (!mayDrop.has(id)) fail(step, what, `event ${id} (${was.stream} #${String(was.sequence)}, ${JSON.stringify(was.trading)}) is gone`);
        kept.delete(id);
        continue;
      }
      if (json(is) !== was.json) fail(step, what, `event ${id} changed:\n  was ${was.json}\n  is  ${json(is)}`);
    }
    for (const [stream, events] of now) {
      const mine = own.includes(stream as StationStream);
      const sequences = new Set<number>();
      for (const e of events) {
        if (sequences.has(e.sequence)) fail(step, what, `${stream} holds two events at #${String(e.sequence)}`);
        sequences.add(e.sequence);
        if (!kept.has(e.eventId)) kept.set(e.eventId, { stream, sequence: e.sequence, json: json(e), trading: tradingOf(e) });
      }
      const count = events.length;
      const dropped = [...mayDrop].filter((id) => !byId.has(id) && mine).length;
      if (count < (counts.get(stream) ?? 0) - dropped) fail(step, what, `${stream} held ${String(counts.get(stream))} events, now ${String(count)}`);
      counts.set(stream, count);
      const top = Math.max(mine ? await subject.store.forgotten(stream as StationStream) : 0, ...events.map((e) => e.sequence).slice(-1), 0);
      if (top < (highest.get(stream) ?? 0)) fail(step, what, `${stream}'s highest sequence went from ${String(highest.get(stream))} to ${String(top)}`);
      highest.set(stream, top);
    }
    const owner = await subject.store.owner();
    if (owner?.stationId !== kiosk || owner.series !== series) fail(step, what, `the store's owner is ${JSON.stringify(owner)}, not ${current()}`);
  };

  await subject.store.open({ stationId: kiosk, series });
  for (let step = 1; step <= steps; step++) {
    const roll = rnd.int(17);
    let what = '';
    let mayDrop: ReadonlySet<string> = new Set();
    const later: unknown[] = [];
    try {
      switch (roll) {
        case 0:
        case 1:
        case 2: {
          const into = current();
          const batch = Array.from({ length: 1 + rnd.int(4) }, () => event(into, ++made));
          const throws = rnd.int(6) === 0;
          what = `append ${String(batch.length)} to ${into}${throws ? ' (projection throws)' : ''}`;
          const stored = await subject.store.append(batch, (events, rows) => {
            for (const e of events) rows.set('count', e.eventId, e.sequence);
            if (throws) throw new Error('projection failed');
          });
          for (const e of stored) {
            const top = ownHead.get(e.streamId) ?? 0;
            if (e.streamId !== into || e.sequence <= top) fail(step, what, `${e.streamId} #${String(e.sequence)} reused (${into}'s head was ${String(top)})`);
            ownHead.set(e.streamId, e.sequence);
          }
          // The caller keeps both what it sent and what it got back, and changes them once the step is checked.
          if (rnd.int(2) === 0) later.push(...batch, ...stored);
          break;
        }
        case 3:
        case 4: {
          const stream = rnd.pick(peers);
          const all = peerEvents.get(stream) ?? [];
          for (let i = rnd.int(4); i > 0; i--) {
            const n = all.length + 1;
            all.push({ ...event(stream as StationStream, n), sequence: n as Sequence, recordedTime: '2026-11-06T10:00:00+08:00' } as StoredEvent);
          }
          peerEvents.set(stream, all);
          const batch = Array.from({ length: rnd.int(5) }, () => copy(rnd.pick(all))).filter(Boolean);
          // A replay of a held event with other content, another event at a held sequence, and an event of another stream: none may change what is held.
          const held0 = all[rnd.int(all.length)];
          if (held0 !== undefined && rnd.int(2) === 0) batch.push({ ...copy(held0), payload: { n: 'rewritten' } });
          if (held0 !== undefined && rnd.int(3) === 0) batch.push({ ...copy(held0), eventId: `0192a1b2-0000-7000-8999-${String(++made).padStart(12, '0')}` } as StoredEvent);
          if (rnd.int(4) === 0 && all[0] !== undefined) batch.push({ ...copy(all[0]), streamId: rnd.pick(peers.filter((p) => p !== stream)) } as StoredEvent);
          what = `ingest ${String(batch.length)} into ${stream}`;
          await subject.store.ingest(stream as StationStream, batch);
          if (rnd.int(2) === 0) later.push(...batch);
          break;
        }
        case 5: {
          const stream = rnd.pick(own);
          const to = rnd.int((ownHead.get(stream) ?? 0) + 1) as Sequence;
          const destination: Destination = rnd.pick(['cloud', 'kds-1', 'u2'] as const) as Destination;
          what = `advance ${destination} on ${stream} to ${String(to)}`;
          await subject.store.advance(stream, destination, to);
          break;
        }
        case 6:
        case 7: {
          const stream = rnd.pick(own);
          const before = (FIRST_TEST_EPOCH + rnd.int(4)) as TestEpoch;
          // forget runs under its own floor(), which moves with the clock (peer retention), but never above the stream's cloud cursor.
          const below = await subject.store.cursor(stream, 'cloud');
          what = `forget ${stream} before test epoch ${String(before)}, cloud at ${String(below)}`;
          mayDrop = new Set(
            [...kept]
              .filter(([, k]) => k.stream === stream && k.sequence <= below && k.trading.mode === 'test' && k.trading.epoch < before)
              .map(([id]) => id),
          );
          await subject.store.forget(stream, { testEpochBefore: before });
          break;
        }
        case 8: {
          const throws = rnd.int(3) === 0;
          what = `rebuild projections${throws ? ' (build throws)' : ''}`;
          await subject.store.rebuildProjections(`view-${String(step)}`, async (rows) => {
            for (const e of await subject.store.read(current(), 0, 50)) rows.set('count', e.eventId, e.sequence);
            if (throws) throw new Error('build failed');
          });
          break;
        }
        case 9: {
          what = 'restart';
          subject = await subject.restart();
          await subject.store.open({ stationId: kiosk, series });
          break;
        }
        case 10: {
          const scenario = rnd.pick(['healthy', 'disk-full'] as const);
          what = `disk ${scenario}`;
          subject.arm?.(scenario);
          break;
        }
        case 11: {
          what = 'tamper with what the store hands out';
          const reads = [await subject.store.read(rnd.pick(own), 0, 20), await subject.store.read(rnd.pick(peers) as StationStream, 0, 20), await subject.store.byCommand(`0192a1b2-0000-7000-8000-${String(rnd.int(7)).padStart(12, '0')}` as StoredEvent['commandId'])];
          for (const events of [...reads, ...(subject.exposed?.() ?? [])]) {
            for (const e of events) tamper(e);
            tamper(events);
          }
          break;
        }
        case 12: {
          const stream = rnd.pick(own);
          what = `reads of ${stream}`;
          await subject.store.floor(stream);
          await subject.store.cursor(stream, 'cloud');
          await subject.store.ownStreams();
          await subject.store.rows('count');
          await subject.store.projectionView();
          break;
        }
        case 13: {
          // The cloud's held copy (station-sync.md 1.5): building, extending and switching copies never touches a station stream.
          const key = rnd.pick(['k1', 'k2'] as const);
          const through = (made + rnd.int(3)) as Sequence;
          const complete = rnd.int(2) === 0;
          what = `hold cloud copy ${key} through ${String(through)}${complete ? ' (complete)' : ''}, then maybe switch`;
          const cloudEvent = { ...event(current(), ++made), streamId: '0192a1b2-0000-7000-8000-000000000001', sequence: through, recordedTime: '2026-11-06T10:00:00+08:00' } as unknown as StoredEvent;
          await subject.store.holdCloud(key, [cloudEvent], { through, complete });
          if (rnd.int(2) === 0) await subject.store.switchCloud(key);
          break;
        }
        case 14: {
          // A reset: the kiosk bound again, once or twice while it was off. The current stream closes, every event of it stays.
          const next = (series + 1 + rnd.int(2)) as Series;
          what = `roll to ${stationStream(kiosk, next)}`;
          const opened = await subject.store.open({ stationId: kiosk, series: next });
          if (opened.status !== 'rolled') fail(step, what, `opening a later series answered ${JSON.stringify(opened)}`);
          series = next;
          own.push(current());
          break;
        }
        case 15: {
          if (series === 1) break;
          const older = (1 + rnd.int(series - 1)) as Series;
          what = `open the older ${stationStream(kiosk, older)}`;
          const opened = await subject.store.open({ stationId: kiosk, series: older });
          if (opened.status !== 'refused') fail(step, what, `opening an older series answered ${JSON.stringify(opened)}`);
          break;
        }
        default: {
          what = 'the store reopens as itself';
          await subject.store.open({ stationId: kiosk, series });
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith(`seed ${String(seed)},`)) throw error;
      // A refused write (disk full, a cursor that would go back, a failed projection) is allowed; losing an event is not.
    }
    log(what);
    history.push(what);
    await check(step, what, mayDrop);
    for (const target of later) tamper(target);
  }
}
