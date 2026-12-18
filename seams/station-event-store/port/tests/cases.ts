import { describe, expect, it } from 'vitest';
import { FIRST_TEST_EPOCH, StorageFull, partsOf, type Instant, type NewEvent, type Sequence, type StationId, type StationStream, type StoredEvent, type Series, type TestEpoch, type TradingStamp } from '@makan/contracts';
import { StationLogin } from '../../../station-login/port/index.ts';
import type { LocalPosition, StationEventStoreAdapter, StoreOwner } from '../index.ts';

/**
 * The port's contract, for every station event store adapter: the emulator
 * (the default store of the station runtime in every test, the CLI and the
 * laptop browser) and the SQLite device adapter run these same cases. A wipe
 * never drops a live event (Joel 2026-11-06), and `forget` drops only test
 * events at or below the floor. A store belongs to one station in one stream
 * epoch, and rolls to a later one (fnb-pos station-stream-epoch.md 2).
 */
export interface StoreUnderTest {
  readonly store: StationEventStoreAdapter;
  /** The same storage read by a fresh adapter, as after a reboot: not opened as a station yet. */
  reopen(): Promise<StoreUnderTest>;
  /** Fill or free the disk. */
  arm(scenario: 'healthy' | 'disk-full'): void;
  /** Storage of its own holding `events` and no owner, as a store written before owners were kept: not opened yet. */
  unowned(events: readonly StoredEvent[]): Promise<StoreUnderTest>;
}

/** A new, empty store on storage of its own, recording times by `clock` (the system clock when absent). */
export type MakeStore = (options?: { readonly clock?: () => Instant }) => Promise<StoreUnderTest>;

const u1 = 'u1' as StationId;
const u2 = 'u2' as StationId;
const kds = 'kds-1' as StationId;
const stream = (station: StationId, series: number) => `${station}@${String(series)}` as StationStream;
const owner = (stationId: StationId, series: number): StoreOwner => ({ stationId, series: series as Series });
const u1e1 = stream(u1, 1);
const u1e2 = stream(u1, 2);
const u2e1 = stream(u2, 1);
const test1: TradingStamp = { mode: 'test', epoch: FIRST_TEST_EPOCH };
const live: TradingStamp = { mode: 'live' };
let n = 0;
const event = (trading: TradingStamp, into: StationStream = u1e1): NewEvent =>
  ({
    kind: 'thing raised',
    kindVersion: 1,
    payload: { n: n++ },
    eventId: `0192a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`,
    streamId: into,
    commandId: '0192a1b2-0000-7000-8000-00000000c001',
    groupId: '0192a1b2-0000-7000-8000-000000000001',
    actor: { kind: 'device', stationId: partsOf(into).station },
    eventTime: '2026-11-06T10:00:00+08:00',
    stationId: partsOf(into).station,
    trading,
  }) as unknown as NewEvent;
const clockAt = (iso: string) => {
  let now = iso as Instant;
  return { clock: () => now, set: (to: string) => (now = to as Instant) };
};
const appendAll = async (store: StationEventStoreAdapter, events: readonly NewEvent[]) => {
  for (const e of events) await store.append([e], () => undefined);
};
const epoch2 = 2 as TestEpoch;
const peerEvent = (e: NewEvent, sequence: number) => ({ ...e, sequence: sequence as Sequence, recordedTime: '2026-11-06T10:00:00+08:00' as Instant });
const sequences = (events: readonly StoredEvent[]) => events.map((e) => e.sequence);

export function storeContract(name: string, make: MakeStore): void {
  const fresh = async (options: { readonly clock?: () => Instant } = {}) => {
    const subject = await make(options);
    expect(await subject.store.open(owner(u1, 1))).toEqual({ status: 'opened' });
    return subject;
  };
  const opened = async (options: { readonly clock?: () => Instant } = {}) => (await fresh(options)).store;
  /** The same storage after a reboot, opened again as `as` (u1 at series 1 by default). */
  const restarted = async (subject: StoreUnderTest, as: StoreOwner = owner(u1, 1)) => {
    const again = await subject.reopen();
    await again.store.open(as);
    return again.store;
  };
  /** u1@1 with three events, rolled to u1@2 with two: a store that was bound again on the same device. */
  const rolledOnce = async (options: { readonly clock?: () => Instant } = {}) => {
    const subject = await fresh(options);
    await appendAll(subject.store, [event(test1), event(live), event(test1)]);
    expect(await subject.store.open(owner(u1, 2))).toEqual({ status: 'rolled', previous: { series: 1, head: 3 } });
    await appendAll(subject.store, [event(test1, u1e2), event(live, u1e2)]);
    return subject;
  };

  describe(`${name}: open, by owner (spec 2.1)`, () => {
    it('an empty store takes its first owner, and its first append is u1@1 sequence 1', async () => {
      const { store } = await make();
      expect(await store.owner()).toBeNull();
      expect(await store.open(owner(u1, 1))).toEqual({ status: 'opened' });
      expect(await store.owner()).toEqual(owner(u1, 1));
      const [first] = await store.append([event(live)], () => undefined);
      expect([first?.streamId, first?.sequence]).toEqual([u1e1, 1]);
    });

    it('the same owner again opens and changes nothing: the next append follows on', async () => {
      const subject = await fresh();
      await appendAll(subject.store, Array.from({ length: 5 }, () => event(live)));
      const again = await subject.reopen();
      expect(await again.store.open(owner(u1, 1))).toEqual({ status: 'opened' });
      expect(await again.store.open(owner(u1, 1))).toEqual({ status: 'opened' });
      expect(await again.store.ownStreams()).toEqual([{ stream: u1e1, head: 5 }]);
      expect((await again.store.append([event(live)], () => undefined))[0]?.sequence).toBe(6);
    });

    it('a later series rolls: the old stream is closed with its head, and the new one numbers from 1', async () => {
      const subject = await fresh();
      await appendAll(subject.store, Array.from({ length: 5 }, () => event(live)));
      const before = JSON.stringify(await subject.store.read(u1e1, 0, 10));
      expect(await subject.store.open(owner(u1, 2))).toEqual({ status: 'rolled', previous: { series: 1, head: 5 } });
      expect(await subject.store.owner()).toEqual(owner(u1, 2));
      const [first] = await subject.store.append([event(live, u1e2)], () => undefined);
      expect([first?.streamId, first?.sequence]).toEqual([u1e2, 1]);
      // Over k series at once too: the kiosk was bound twice while it was off.
      expect(await subject.store.open(owner(u1, 5))).toEqual({ status: 'rolled', previous: { series: 2, head: 1 } });
      expect(JSON.stringify(await (await restarted(subject, owner(u1, 5))).read(u1e1, 0, 10))).toBe(before);
    });

    it('an older series is refused, and nothing changes', async () => {
      const subject = await rolledOnce();
      expect(await subject.store.open(owner(u1, 1))).toEqual({ status: 'refused', reason: 'older series' });
      expect(await subject.store.owner()).toEqual(owner(u1, 2));
      expect((await subject.store.append([event(live, u1e2)], () => undefined))[0]?.sequence).toBe(3);
    });

    it('another station is refused, and nothing changes', async () => {
      const subject = await fresh();
      await subject.store.append([event(live)], () => undefined);
      const again = await subject.reopen();
      expect(await again.store.open(owner(u2, 1))).toEqual({ status: 'refused', reason: 'another station' });
      expect(await again.store.open(owner(u2, 7))).toEqual({ status: 'refused', reason: 'another station' });
      expect(await again.store.owner()).toEqual(owner(u1, 1));
      expect(await again.store.ownStreams()).toEqual([{ stream: u1e1, head: 1 }]);
    });

    it('a store holding events but no owner is refused whatever it is opened as, and keeps its events', async () => {
      const held = [peerEvent(event(live), 1), peerEvent(event(live), 2), peerEvent(event(live), 3)];
      const { store } = await (await make()).unowned(held);
      for (const as of [owner(u1, 1), owner(u1, 2), owner(u2, 1)]) expect(await store.open(as)).toEqual({ status: 'refused', reason: 'store not empty' });
      expect(await store.owner()).toBeNull();
      await expect(store.append([event(live)], () => undefined)).rejects.toThrow('not opened');
      expect(JSON.stringify(await store.read(u1e1, 0, 10))).toBe(JSON.stringify(held));
    });

    it('rolls from an empty stream with a head of 0', async () => {
      const store = await opened();
      expect(await store.open(owner(u1, 2))).toEqual({ status: 'rolled', previous: { series: 1, head: 0 } });
    });
  });

  describe(`${name}: own streams`, () => {
    it('appends only to the current stream: a closed one or another station is refused, and nothing is kept', async () => {
      const subject = await rolledOnce();
      await expect(subject.store.append([event(live)], () => undefined)).rejects.toThrow("this store's current stream is 'u1@2', not 'u1@1'");
      await expect(subject.store.append([event(live, u2e1)], () => undefined)).rejects.toThrow("this store's current stream is 'u1@2', not 'u2@1'");
      expect(await subject.store.ownStreams()).toEqual([{ stream: u1e1, head: 3 }, { stream: u1e2, head: 2 }]);
    });

    it('a closed stream still reads back byte for byte, also after a restart', async () => {
      const subject = await fresh();
      await appendAll(subject.store, [event(test1), event(live), event(test1)]);
      const before = JSON.stringify(await subject.store.read(u1e1, 0, 10));
      await subject.store.open(owner(u1, 2));
      await appendAll(subject.store, [event(live, u1e2)]);
      expect(JSON.stringify(await subject.store.read(u1e1, 0, 10))).toBe(before);
      expect(JSON.stringify(await (await restarted(subject, owner(u1, 2))).read(u1e1, 0, 10))).toBe(before);
    });

    it('owner() is null when empty, else the current owner; ownStreams() lists every own stream oldest first with its head; both survive a restart', async () => {
      const subject = await make();
      expect(await subject.store.owner()).toBeNull();
      expect(await subject.store.ownStreams()).toEqual([]);
      await subject.store.open(owner(u1, 1));
      expect(await subject.store.ownStreams()).toEqual([{ stream: u1e1, head: 0 }]);
      await appendAll(subject.store, [event(live), event(live), event(live)]);
      await subject.store.ingest(stream(kds, 2), [peerEvent(event(live, stream(kds, 2)), 1)]);
      await subject.store.open(owner(u1, 2));
      await appendAll(subject.store, [event(live, u1e2), event(live, u1e2)]);
      await subject.store.open(owner(u1, 4));
      const streams = [{ stream: u1e1, head: 3 }, { stream: u1e2, head: 2 }, { stream: stream(u1, 4), head: 0 }];
      expect(await subject.store.ownStreams()).toEqual(streams);
      const again = (await subject.reopen()).store;
      expect(await again.owner()).toEqual(owner(u1, 4));
      expect(await again.ownStreams()).toEqual(streams);
    });

    it('finds the events of a command in a closed stream: a retry after the roll appends nothing', async () => {
      const subject = await fresh();
      await subject.store.append([event(live)], () => undefined);
      await subject.store.open(owner(u1, 2));
      expect((await subject.store.byCommand(event(live).commandId)).map((e) => [e.streamId, e.sequence])).toEqual([[u1e1, 1]]);
    });
  });

  describe(`${name}: cursors, floor and forgotten, per own stream`, () => {
    it('a cursor is per (stream, destination): monotonic, never past its stream head, and kept across a restart', async () => {
      const subject = await rolledOnce();
      const store = subject.store;
      await store.advance(u1e1, 'cloud', 3 as Sequence);
      await store.advance(u1e2, 'cloud', 1 as Sequence);
      await store.advance(u1e1, kds, 2 as Sequence);
      await expect(store.advance(u1e2, 'cloud', 3 as Sequence)).rejects.toThrow("past the stream's head");
      await expect(store.advance(u1e1, 'cloud', 2 as Sequence)).rejects.toThrow('never goes back');
      await expect(store.advance(u2e1, 'cloud', 1 as Sequence)).rejects.toThrow("past the stream's head");
      const read = async (on: StationEventStoreAdapter) => [await on.cursor(u1e1, 'cloud'), await on.cursor(u1e2, 'cloud'), await on.cursor(u1e1, kds), await on.cursor(u1e2, kds)];
      expect(await read(store)).toEqual([3, 1, 2, 0]);
      expect(await read(await restarted(subject, owner(u1, 2)))).toEqual([3, 1, 2, 0]);
    });

    it('the floor is per stream and never above its cloud cursor; forget runs on one stream and drops its test events only', async () => {
      const subject = await rolledOnce();
      const store = subject.store;
      expect(await store.floor(u1e1)).toBe(0);
      await store.advance(u1e1, 'cloud', 3 as Sequence);
      await store.advance(u1e2, kds, 2 as Sequence);
      expect([await store.floor(u1e1), await store.floor(u1e2)]).toEqual([3, 0]);
      expect(await store.forget(u1e2, { testEpochBefore: epoch2 })).toBe(0);
      expect(await store.forget(u1e1, { testEpochBefore: epoch2 })).toBe(3);
      expect(sequences(await store.read(u1e1, 0, 10))).toEqual([2]);
      expect(sequences(await store.read(u1e2, 0, 10))).toEqual([1, 2]);
      const again = await restarted(subject, owner(u1, 2));
      expect([await again.forgotten(u1e1), await again.forgotten(u1e2)]).toEqual([3, 0]);
      expect(await again.ownStreams()).toEqual([{ stream: u1e1, head: 3 }, { stream: u1e2, head: 2 }]);
    });
  });

  describe(`${name}: ingest of a peer's station stream`, () => {
    it("takes a peer's kds-1@2 as its own replica", async () => {
      const store = await opened();
      const kds2 = stream(kds, 2);
      expect(await store.ingest(kds2, [peerEvent(event(live, kds2), 1), peerEvent(event(live, kds2), 2)])).toBe(2);
      expect(sequences(await store.read(kds2, 0, 10))).toEqual([1, 2]);
      expect(await store.read(stream(kds, 1), 0, 10)).toEqual([]);
    });

    it('refuses every stream of its own station, current, closed or not yet held', async () => {
      const subject = await rolledOnce();
      for (const own of [u1e1, u1e2, stream(u1, 3)]) await expect(subject.store.ingest(own, [peerEvent(event(live, own), 9)])).rejects.toThrow(`'${own}' is this station's own stream`);
      expect(await subject.store.ownStreams()).toEqual([{ stream: u1e1, head: 3 }, { stream: u1e2, head: 2 }]);
    });

    it('keeps the first event at a sequence: another event id at a held sequence changes nothing', async () => {
      const store = await opened();
      const first = peerEvent(event(live, u2e1), 1);
      expect(await store.ingest(u2e1, [first])).toBe(1);
      expect(await store.ingest(u2e1, [peerEvent(event(live, u2e1), 1)])).toBe(1);
      expect(JSON.stringify(await store.read(u2e1, 0, 10))).toBe(JSON.stringify([first]));
    });
  });

  describe(`${name}: the port's contract`, () => {
    it('numbers its own stream from 1, atomically with the projection write', async () => {
      const store = await opened();
      const stored = await store.append([event(live), event(live)], () => undefined);
      expect(stored.map((e) => e.sequence)).toEqual([1, 2]);
      await expect(store.append([event(live)], () => { throw new Error('projection broke'); })).rejects.toThrow('projection broke');
      expect((await store.append([event(live)], () => undefined)).map((e) => e.sequence)).toEqual([3]);
      expect((await store.read(u1e1, 1 as Sequence, 10)).map((e) => e.sequence)).toEqual([2, 3]);
    });

    it('takes an append of 200 events, one upload, and refuses one of 201 with AppendTooLarge, keeping nothing of it (tools/tla/station-upload finding 1)', async () => {
      const store = await opened();
      const many = (count: number) => Array.from({ length: count }, () => event(live));
      expect(await store.append(many(200), () => undefined)).toHaveLength(200);
      let folded = false;
      const answer = await store.append(many(201), () => { folded = true; }).then(
        (kept) => `kept ${String(kept.length)}`,
        (error: unknown) => (error instanceof Error ? error.name : 'not an error'),
      );
      expect(answer).toBe('AppendTooLarge');
      expect(folded).toBe(false);
      expect((await store.ownStreams()).map((own) => own.head)).toEqual([200]);
      expect((await store.append([event(live)], () => undefined)).map((e) => e.sequence)).toEqual([201]);
    });

    it('keeps the rows an append sets with its events, and none of a write that throws', async () => {
      const store = await opened();
      await store.append([event(live)], (_stored, rows) => { rows.set('things', 'a', { n: 1 }); });
      await store.append([event(live)], (_stored, rows) => {
        expect(rows.get('things', 'a')).toEqual({ n: 1 });
        rows.set('things', 'a', { n: 2 });
        expect(rows.get('things', 'a')).toEqual({ n: 2 });
      });
      await expect(store.append([event(live)], (_stored, rows) => {
        rows.set('things', 'a', { n: 99 });
        rows.set('things', 'b', { n: 99 });
        throw new Error('projection broke');
      })).rejects.toThrow('projection broke');
      expect(await store.row('things', 'a')).toEqual({ n: 2 });
      expect([...(await store.rows('things')).keys()]).toEqual(['a']);
      expect(await store.read(u1e1, 0, 10)).toHaveLength(2);
    });

    it('a fold that mutates the row it is handed and throws on its second event changes no kept row', async () => {
      const store = await opened();
      await store.append([event(live)], (_stored, rows) => { rows.set('things', 'a', { n: 1 }); });
      await expect(store.append([event(live), event(live)], (stored, rows) => {
        stored.forEach((_e, i) => {
          const current = rows.get('things', 'a') as { n: number };
          current.n += 1;
          if (i === 1) throw new Error('fold broke on the second event');
          rows.set('things', 'a', current);
        });
      })).rejects.toThrow('fold broke on the second event');
      expect(await store.row('things', 'a')).toEqual({ n: 1 });
      expect(await store.read(u1e1, 0, 10)).toHaveLength(1);
    });

    it('a rebuild replaces every row and records its view, or changes nothing when it throws; both survive a restart', async () => {
      const subject = await fresh();
      const store = subject.store;
      expect(await store.projectionView()).toBeNull();
      await store.append([event(live)], (_stored, rows) => { rows.set('things', 'old', { n: 1 }); });
      await store.rebuildProjections('live', (rows) => { rows.set('things', 'new', { n: 2 }); return Promise.resolve(); });
      await expect(store.rebuildProjections('test epoch 2', () => Promise.reject(new Error('fold broke')))).rejects.toThrow('fold broke');
      expect(await store.projectionView()).toBe('live');
      expect(Object.fromEntries(await store.rows('things'))).toEqual({ new: { n: 2 } });
      const again = await restarted(subject);
      expect(await again.projectionView()).toBe('live');
      expect(await again.row('things', 'new')).toEqual({ n: 2 });
    });

    it('disk-full writes nothing, rejects with StorageFull, and still reads', async () => {
      const subject = await fresh();
      const store = subject.store;
      await store.append([event(live)], () => undefined);
      subject.arm('disk-full');
      await expect(store.append([event(live)], () => undefined)).rejects.toBeInstanceOf(StorageFull);
      await expect(store.ingest(u2e1, [peerEvent(event(live, u2e1), 1)])).rejects.toBeInstanceOf(StorageFull);
      await expect(store.open(owner(u1, 2))).rejects.toBeInstanceOf(StorageFull);
      expect(await store.owner()).toEqual(owner(u1, 1));
      expect(await store.read(u1e1, 0, 10)).toHaveLength(1);
      expect(await store.read(u2e1, 0, 10)).toHaveLength(0);
    });

    it('disk-full refuses a rebuild and keeps the rows and view it had', async () => {
      const subject = await fresh();
      const store = subject.store;
      await store.rebuildProjections('live', (rows) => { rows.set('things', 'kept', { n: 1 }); return Promise.resolve(); });
      subject.arm('disk-full');
      await expect(store.rebuildProjections('test epoch 2', (rows) => { rows.set('things', 'new', { n: 2 }); return Promise.resolve(); })).rejects.toBeInstanceOf(StorageFull);
      expect(await store.projectionView()).toBe('live');
      expect(Object.fromEntries(await store.rows('things'))).toEqual({ kept: { n: 1 } });
    });

    it('hands out copies of its rows: a caller mutating one changes nothing kept', async () => {
      const store = await opened();
      await store.append([event(live)], (_stored, rows) => { rows.set('things', 'a', { n: 1 }); });
      ((await store.row('things', 'a')) as { n: number }).n = 99;
      ((await store.rows('things')).get('a') as { n: number }).n = 99;
      expect(await store.row('things', 'a')).toEqual({ n: 1 });
    });

    it("keeps a peer's events by event id and answers the highest contiguous sequence held", async () => {
      const store = await opened();
      const [first, second, third] = [event(live, u2e1), event(live, u2e1), event(live, u2e1)].map((e, i) => peerEvent(e, i + 1));
      if (first === undefined || second === undefined || third === undefined) throw new Error('three peer events');
      expect(await store.ingest(u2e1, [first, third])).toBe(1);
      expect(await store.ingest(u2e1, [second, first])).toBe(3);
      expect(await store.read(u2e1, 0, 10)).toHaveLength(3);
    });

    it('keeps the first copy of a peer event: a replay with other content changes nothing', async () => {
      const store = await opened();
      const first = peerEvent(event(live, u2e1), 1);
      await store.ingest(u2e1, [first]);
      await store.ingest(u2e1, [{ ...first, payload: { n: 'rewritten' } }]);
      expect(JSON.stringify(await store.read(u2e1, 0, 10))).toBe(JSON.stringify([first]));
    });

    it('the floor is the lowest of the cloud cursor and every peer cursor within retention, never above the cloud', async () => {
      const time = clockAt('2026-11-06T10:00:00+08:00');
      const store = await opened({ clock: time.clock });
      await appendAll(store, Array.from({ length: 50 }, () => event(test1)));
      expect(await store.floor(u1e1)).toBe(0);
      await store.advance(u1e1, 'cloud', 50 as Sequence);
      await store.advance(u1e1, u2, 30 as Sequence);
      expect(await store.floor(u1e1)).toBe(30);
      time.set('2026-11-14T10:00:01+08:00');
      // u2 has not moved for 8 days: past retention, it no longer pins the floor.
      expect(await store.floor(u1e1)).toBe(50);
      await expect(store.advance(u1e1, 'cloud', 49 as Sequence)).rejects.toThrow('never goes back');
      await expect(store.advance(u1e1, 'cloud', 51 as Sequence)).rejects.toThrow("past the stream's head");
    });

    it('forget drops only test events of a closed epoch at or below the floor, and forgotten only goes up', async () => {
      const time = clockAt('2026-11-06T10:00:00+08:00');
      const store = await opened({ clock: time.clock });
      await appendAll(store, Array.from({ length: 50 }, () => event(test1)));
      await store.advance(u1e1, 'cloud', 50 as Sequence);
      await store.advance(u1e1, u2, 30 as Sequence);
      expect(await store.forget(u1e1, { testEpochBefore: epoch2 })).toBe(30);
      expect((await store.read(u1e1, 0, 100)).map((e) => e.sequence)[0]).toBe(31);
      // A peer down 3 h still gets 31..50 from the station.
      expect(await store.read(u1e1, 30 as Sequence, 100)).toHaveLength(20);
      // Nothing more to drop: forgotten stays.
      expect(await store.forget(u1e1, { testEpochBefore: epoch2 })).toBe(30);
      expect(await store.forgotten(u1e1)).toBe(30);
      // Sequences continue after a forget.
      expect((await store.append([event(test1)], () => undefined))[0]?.sequence).toBe(51);
    });

    it('never forgets a live event, past retention or not', async () => {
      const time = clockAt('2026-11-06T10:00:00+08:00');
      const store = await opened({ clock: time.clock });
      await appendAll(store, [event(live), event(test1), event(live)]);
      await store.advance(u1e1, 'cloud', 3 as Sequence);
      time.set('2026-11-20T10:00:00+08:00');
      expect(await store.forget(u1e1, { testEpochBefore: epoch2 })).toBe(2);
      expect((await store.read(u1e1, 0, 10)).map((e) => e.sequence)).toEqual([1, 3]);
      // A test event of the current epoch stays too.
      await appendAll(store, [{ ...event(test1), trading: { mode: 'test', epoch: epoch2 } } as unknown as NewEvent]);
      await store.advance(u1e1, 'cloud', 4 as Sequence);
      expect(await store.forget(u1e1, { testEpochBefore: epoch2 })).toBe(2);
      expect(await store.read(u1e1, 0, 10)).toHaveLength(3);
    });

    it('continues after a restart: cursors, forgotten and sequences', async () => {
      const subject = await fresh();
      await appendAll(subject.store, [event(test1), event(live)]);
      await subject.store.advance(u1e1, 'cloud', 2 as Sequence);
      await subject.store.forget(u1e1, { testEpochBefore: epoch2 });
      const again = await restarted(subject);
      expect(await again.cursor(u1e1, 'cloud')).toBe(2);
      expect(await again.forgotten(u1e1)).toBe(1);
      expect((await again.append([event(live)], () => undefined))[0]?.sequence).toBe(3);
    });

    it("keeps its own stream after a restart when a peer's replica came first, and refuses to ingest its own stream", async () => {
      const subject = await fresh();
      const peer = peerEvent(event(live, u2e1), 1);
      await subject.store.ingest(u2e1, [peer]);
      await subject.store.append([event(live)], () => undefined);
      const again = await restarted(subject);
      expect((await again.append([event(live)], () => undefined))[0]?.sequence).toBe(2);
      const own = await again.read(u1e1, 0, 10);
      expect(own.map((e) => e.streamId)).toEqual([u1e1, u1e1]);
      const [first] = own;
      if (first === undefined) throw new Error('one own event');
      await expect(again.ingest(u1e1, [first])).rejects.toThrow("this station's own stream");
    });

    it('refuses append, ingest and a rebuild before it is opened', async () => {
      const { store } = await make();
      await expect(store.append([event(live)], () => undefined)).rejects.toThrow('not opened');
      await expect(store.ingest(u2e1, [])).rejects.toThrow('not opened');
      await expect(store.rebuildProjections('live', () => Promise.resolve())).rejects.toThrow('not opened');
    });

    it('refuses an append of two streams, or of a stream not its own, and keeps nothing of it', async () => {
      const store = await opened();
      await expect(store.append([event(live), event(live, u2e1)], () => undefined)).rejects.toThrow('one append writes one stream');
      await expect(store.append([event(live, u2e1)], () => undefined)).rejects.toThrow("this store's current stream is 'u1@1'");
      expect(await store.read(u1e1, 0, 10)).toHaveLength(0);
      expect(await store.read(u2e1, 0, 10)).toHaveLength(0);
    });

    it('refuses an append reusing an event id it holds, or one twice in its batch, and keeps nothing of it', async () => {
      const subject = await fresh();
      const first = event(live);
      await subject.store.append([first], (_stored, rows) => { rows.set('count', 'all', 1); });
      const twice = event(live);
      for (const batch of [[first], [event(live), first], [twice, twice]]) {
        await expect(subject.store.append(batch, (_stored, rows) => { rows.set('count', 'all', 2); })).rejects.toThrow('held once');
      }
      const again = await restarted(subject);
      expect((await again.read(u1e1, 0, 10)).map((e) => [e.sequence, e.eventId])).toEqual([[1, first.eventId]]);
      expect(await again.row('count', 'all')).toBe(1);
      expect((await again.append([twice], () => undefined)).map((e) => e.sequence)).toEqual([2]);
    });

    it("folds a peer's events it keeps in the ingest's own write, and none of a write that throws", async () => {
      const store = await opened();
      const [first, second] = [event(live, u2e1), event(live, u2e1)].map((e, i) => peerEvent(e, i + 1));
      if (first === undefined || second === undefined) throw new Error('two peer events');
      const folded: unknown[] = [];
      await store.ingest(u2e1, [first], (kept, rows) => {
        folded.push(...kept.map((e) => e.eventId));
        rows.set('things', 'peer', { n: kept.length });
      });
      expect(folded).toEqual([first.eventId]);
      expect(await store.row('things', 'peer')).toEqual({ n: 1 });
      // A replay keeps nothing new, so it folds nothing.
      await store.ingest(u2e1, [first], (kept) => folded.push(...kept.map((e) => e.eventId)));
      expect(folded).toEqual([first.eventId]);
      await expect(store.ingest(u2e1, [second], (_kept, rows) => {
        rows.set('things', 'peer', { n: 99 });
        throw new Error('projection broke');
      })).rejects.toThrow('projection broke');
      expect(await store.row('things', 'peer')).toEqual({ n: 1 });
      expect(await store.read(u2e1, 0, 10)).toHaveLength(1);
    });

    it('reads every event it holds in the order it took them, own and peer interleaved, across a restart', async () => {
      const subject = await fresh();
      const store = subject.store;
      const [p1, p2, p3] = [event(live, u2e1), event(live, u2e1), event(live, u2e1)].map((e, i) => peerEvent(e, i + 1));
      if (p1 === undefined || p2 === undefined || p3 === undefined) throw new Error('three peer events');
      const [a1, a2] = [event(live), event(live)];
      await store.append([a1], () => undefined);
      await store.ingest(u2e1, [p1]);
      await store.append([a2], () => undefined);
      await store.ingest(u2e1, [p3, p2, p1]);
      const taken = [a1.eventId, p1.eventId, a2.eventId, p3.eventId, p2.eventId];
      const all = await store.readLocal(0, 100);
      expect(all.map((held) => held.event.eventId)).toEqual(taken);
      const positions = all.map((held) => held.position);
      expect([...positions].sort((x, y) => x - y)).toEqual(positions);
      expect(new Set(positions).size).toBe(positions.length);
      const second = all[1];
      if (second === undefined) throw new Error('a second event');
      expect((await store.readLocal(second.position, 2)).map((held) => held.event.eventId)).toEqual(taken.slice(2, 4));
      expect((await (await restarted(subject)).readLocal(0, 100)).map((held) => held.event.eventId)).toEqual(taken);
    });

    it('a rebuild from the order it took events in gives the rows its live writes gave', async () => {
      const store = await opened();
      // A fold that depends on order: the row lists every event id in the order folded.
      const fold = (events: readonly { readonly eventId: string }[], rows: { get(p: string, k: string): unknown; set(p: string, k: string, r: unknown): void }) => {
        const seen = (rows.get('things', 'order') as { ids: string[] } | undefined)?.ids ?? [];
        rows.set('things', 'order', { ids: [...seen, ...events.map((e) => e.eventId)] });
      };
      const [p1, p2] = [event(live, u2e1), event(live, u2e1)].map((e, i) => peerEvent(e, i + 1));
      if (p1 === undefined || p2 === undefined) throw new Error('two peer events');
      await store.append([event(live)], fold);
      await store.ingest(u2e1, [p1], fold);
      await store.append([event(live), event(live)], fold);
      await store.ingest(u2e1, [p2, p1], fold);
      await store.append([event(live)], fold);
      const live_ = await store.row('things', 'order');
      await store.rebuildProjections('rebuilt', async (rows) => {
        for (let after: LocalPosition | 0 = 0; ; ) {
          const page = await store.readLocal(after, 2);
          if (page.length === 0) break;
          fold(page.map((held) => held.event), rows);
          after = page[page.length - 1]?.position ?? after;
        }
      });
      expect(await store.row('things', 'order')).toEqual(live_);
    });

    it('finds the events of a command by its id, also after a restart', async () => {
      const subject = await fresh();
      const other = { ...event(live), commandId: '0192a1b2-0000-7000-8000-00000000c002' } as unknown as NewEvent;
      await subject.store.append([event(live), event(live)], () => undefined);
      await subject.store.append([other], () => undefined);
      expect((await subject.store.byCommand(event(live).commandId)).map((e) => e.sequence)).toEqual([1, 2]);
      const again = await restarted(subject);
      expect((await again.byCommand(event(live).commandId)).map((e) => e.sequence)).toEqual([1, 2]);
      expect((await again.byCommand(other.commandId)).map((e) => e.sequence)).toEqual([3]);
    });
  });

  describe(`${name}: the kiosk's binding, kept beside its stream`, () => {
    const binding = { groupId: '0192a1b2-0000-7000-8000-00000000e001', outletId: '0192a1b2-0000-7000-8000-0000000de301', outletName: 'KM Test', stationId: 'u1', series: 1 };

    it('holds none before the first claim, then the one it keeps, across a restart', async () => {
      const subject = await fresh();
      expect(await subject.store.binding()).toBeNull();
      await subject.store.keepBinding(binding);
      expect(await subject.store.binding()).toEqual(binding);
      expect(await (await restarted(subject)).binding()).toEqual(binding);
    });

    it('a kiosk bound again keeps its new binding in place of the old one, and its stream is untouched', async () => {
      const store = await opened();
      await store.append([event(live)], () => undefined);
      await store.keepBinding(binding);
      await store.keepBinding({ ...binding, series: 2 });
      expect(await store.binding()).toEqual({ ...binding, series: 2 });
      expect(await store.read(u1e1, 0, 10)).toHaveLength(1);
    });

    it('hands out a copy: a caller changing it changes nothing kept', async () => {
      const store = await opened();
      await store.keepBinding(binding);
      ((await store.binding()) as { outletName: string }).outletName = 'changed';
      expect(await store.binding()).toEqual(binding);
    });

    it('a full disk refuses a new binding and keeps the old one', async () => {
      const subject = await fresh();
      await subject.store.keepBinding(binding);
      subject.arm('disk-full');
      await expect(subject.store.keepBinding({ ...binding, series: 2 })).rejects.toBeInstanceOf(StorageFull);
      expect(await subject.store.binding()).toEqual(binding);
    });

    it('never keeps a station login: one put in by mistake is kept as [station login], never its secret', async () => {
      const store = await opened();
      const secret = 'q3Xv7mJ0aB4cD8eF2gH6iK1lM5nP9rS3tU7wY0zA2bC';
      await store.keepBinding({ ...binding, login: new StationLogin(secret) });
      expect(await store.binding()).toEqual({ ...binding, login: '[station login]' });
    });
  });
}
