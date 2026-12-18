import { describe, expect, it } from 'vitest';
import { FIRST_TEST_EPOCH, MOST_EVENTS_IN_AN_APPEND, type Instant, type NewEvent, type Sequence, type StationId, type StationStream, type StoredEvent, type Series, type TestEpoch, type TradingStamp } from '@makan/contracts';
import type { StationEventStoreAdapter } from '../index.ts';
import type { MakeStore } from './cases.ts';

/**
 * R1 (fnb-pos docs/spec/nightly-reconcile.md section 1; Joel 2026-11-06): a
 * station bound to a live outlet never deletes, truncates or overwrites an
 * event it holds, its own or a peer's, after any acknowledgement and any
 * number of days. T1.1 to T1.5 on the emulator; T1.6 is rule V11
 * (tools/boundaries/src/removals.ts). The emulator and the SQLite device
 * adapter run these same cases.
 */
const kiosk = 'u1' as StationId;
const peer = 'kds-1' as StationId;
const otherPeer = 'u2' as StationId;
const asKiosk = { stationId: kiosk, series: 1 as Series };
const own = 'u1@1' as StationStream;
const peerStream = 'kds-1@1' as StationStream;
const live: TradingStamp = { mode: 'live' };
const DAY = 24 * 60 * 60 * 1000;

const newEvent = (i: number, stream: StationId): NewEvent =>
  ({
    kind: 'thing raised',
    kindVersion: 1,
    payload: { n: i },
    eventId: `0192a1b2-0000-7000-8000-${stream === kiosk ? '1' : '2'}${String(i).padStart(11, '0')}`,
    streamId: `${stream}@1`,
    commandId: `0192a1b2-0000-7000-8000-${String(i).padStart(12, '0')}`,
    groupId: '0192a1b2-0000-7000-8000-000000000001',
    actor: { kind: 'device', stationId: stream },
    eventTime: '2026-11-06T10:00:00+08:00',
    stationId: stream,
    trading: live,
  }) as unknown as NewEvent;

const peerEvents = (count: number): readonly StoredEvent[] =>
  Array.from({ length: count }, (_, i) => ({ ...newEvent(i + 1, peer), sequence: (i + 1) as Sequence, recordedTime: '2026-11-06T10:00:00+08:00' as Instant }));

const clockFrom = (start: string) => {
  let now = Date.parse(start);
  return { clock: () => new Date(now).toISOString() as Instant, pass: (ms: number) => (now += ms) };
};

const everything = async (store: StationEventStoreAdapter) => ({ own: await store.read(own, 0, 10_000), peer: await store.read(peerStream, 0, 10_000) });
const sequences = (events: readonly StoredEvent[]) => events.map((e) => e.sequence);
const oneTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const appendInRuns = async (store: StationEventStoreAdapter, events: readonly NewEvent[]) => {
  for (let from = 0; from < events.length; from += MOST_EVENTS_IN_AN_APPEND) await store.append(events.slice(from, from + MOST_EVENTS_IN_AN_APPEND), () => undefined);
};
const ownEvents = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => newEvent(from + i, kiosk));

export function retentionCases(name: string, make: MakeStore): void {
  /** T1.1's setup: 500 own events and 200 of a peer's, every cursor at the head, then 30 days later. */
  async function acknowledgedLiveStore(options: { clock: () => Instant }) {
    const subject = await make(options);
    const store = subject.store;
    await store.open(asKiosk);
    // One append: on the device each append is a durable commit (synchronous FULL), and 500 of them on a busy CI disk took 5 to 10 s.
    await appendInRuns(store, ownEvents(1, 500));
    expect(await store.ingest(peerStream, peerEvents(200))).toBe(200);
    for (const destination of ['cloud', peer, otherPeer] as const) await store.advance(own, destination, 500 as Sequence);
    return subject;
  }

  describe(`${name}: R1, a live station never deletes an event`, () => {
    it('T1.1 keeps its own and a peer stream, byte for byte, 30 days after every destination acknowledged them', async () => {
      const time = clockFrom('2026-11-06T02:00:00Z');
      const { store } = await acknowledgedLiveStore(time);
      const before = JSON.stringify(await everything(store));
      time.pass(30 * DAY);
      const after = await everything(store);
      expect(sequences(after.own)).toEqual(oneTo(500));
      expect(sequences(after.peer)).toEqual(oneTo(200));
      expect(JSON.stringify(after)).toBe(before);
    });

    it('T1.2 forget is a no-op for live events, under every test epoch up to the current one', async () => {
      const time = clockFrom('2026-11-06T02:00:00Z');
      const { store } = await acknowledgedLiveStore(time);
      const before = JSON.stringify(await everything(store));
      time.pass(30 * DAY);
      for (let epoch = FIRST_TEST_EPOCH; epoch <= FIRST_TEST_EPOCH + 5; epoch++) expect(await store.forget(own, { testEpochBefore: epoch })).toBe(0);
      // What the outbox reads into every peer batch it builds: `forgotten: 0`.
      expect(await store.forgotten(own)).toBe(0);
      expect(JSON.stringify(await everything(store))).toBe(before);
    });

    it('T1.3 still holds everything after a restart', async () => {
      const time = clockFrom('2026-11-06T02:00:00Z');
      const subject = await acknowledgedLiveStore(time);
      const store = subject.store;
      time.pass(30 * DAY);
      await store.forget(own, { testEpochBefore: (FIRST_TEST_EPOCH + 5) as TestEpoch });
      const before = JSON.stringify(await everything(store));
      const restarted = (await subject.reopen()).store;
      await restarted.open(asKiosk);
      expect(JSON.stringify(await everything(restarted))).toBe(before);
      expect(await restarted.forgotten(own)).toBe(0);
    });

    it('T1.4 a full disk refuses the new event and drops nothing to make room', async () => {
      const time = clockFrom('2026-11-06T02:00:00Z');
      const subject = await acknowledgedLiveStore(time);
      const store = subject.store;
      const before = JSON.stringify(await everything(store));
      subject.arm('disk-full');
      await expect(store.append([newEvent(501, kiosk)], () => undefined)).rejects.toThrow('disk full');
      await expect(store.ingest(peerStream, peerEvents(201).slice(200))).rejects.toThrow('disk full');
      expect(JSON.stringify(await everything(store))).toBe(before);
    });

    it('T1.5 a peer off for 8 days still finds every event after its cursor, with nothing forgotten below it', async () => {
      const time = clockFrom('2026-11-06T02:00:00Z');
      const { store } = await make(time);
      await store.open(asKiosk);
      await store.append(ownEvents(1, 100), () => undefined);
      await store.advance(own, peer, 40 as Sequence);
      await store.advance(own, 'cloud', 100 as Sequence);
      time.pass(8 * DAY);
      await store.append(ownEvents(101, 150), () => undefined);
      await store.advance(own, 'cloud', 150 as Sequence);
      // Past peer retention the floor no longer counts the KDS; a live store still drops nothing (R2: a trim must not reuse floor()).
      expect(await store.floor(own)).toBe(150);
      expect(await store.forget(own, { testEpochBefore: (FIRST_TEST_EPOCH + 1) as TestEpoch })).toBe(0);
      // The KDS is back: its cursor (40) is not below forgotten (0), so no `below floor`, and 41..150 are all there.
      expect(await store.cursor(own, peer)).toBeGreaterThanOrEqual(await store.forgotten(own));
      expect(sequences(await store.read(own, await store.cursor(own, peer), 10_000))).toEqual(oneTo(150).slice(40));
    });
  });

  describe(`${name}: R1 across a reset on the same device`, () => {
    it('keeps the closed stream byte for byte, 30 days after a roll and every acknowledgement, and forget drops none of its live events', async () => {
      const time = clockFrom('2026-11-06T02:00:00Z');
      const subject = await acknowledgedLiveStore(time);
      const closed = JSON.stringify(await everything(subject.store));
      const next = 'u1@2' as StationStream;
      expect(await subject.store.open({ stationId: kiosk, series: 2 as Series })).toEqual({ status: 'rolled', previous: { series: 1, head: 500 } });
      for (let i = 501; i <= 510; i++) await subject.store.append([{ ...newEvent(i, kiosk), streamId: next }], () => undefined);
      await subject.store.advance(next, 'cloud', 10 as Sequence);
      time.pass(30 * DAY);
      for (const stream of [own, next]) expect(await subject.store.forget(stream, { testEpochBefore: (FIRST_TEST_EPOCH + 5) as TestEpoch })).toBe(0);
      const restarted = (await subject.reopen()).store;
      expect(await restarted.open({ stationId: kiosk, series: 2 as Series })).toEqual({ status: 'opened' });
      expect(JSON.stringify(await everything(restarted))).toBe(closed);
      expect(sequences(await restarted.read(next, 0, 100))).toEqual(oneTo(10));
      expect(await restarted.ownStreams()).toEqual([{ stream: own, head: 500 }, { stream: next, head: 10 }]);
    });
  });

  describe(`${name}: a long stream`, () => {
    // Spreading a stream into Math.max throws RangeError past about 100k arguments: 6,050 own events per 500 bills reach that in weeks.
    it('appends past 200k events and forgets 200k test events at once', async () => {
      const time = clockFrom('2026-11-06T02:00:00Z');
      const test: TradingStamp = { mode: 'test', epoch: FIRST_TEST_EPOCH };
      const { store } = await make(time);
      await store.open(asKiosk);
      const many = Array.from({ length: 200_000 }, (_, i) => ({ ...newEvent(i + 1, kiosk), trading: test }) as NewEvent);
      await appendInRuns(store, many);
      expect((await store.append([newEvent(200_001, kiosk)], () => undefined))[0]?.sequence).toBe(200_001);
      await store.advance(own, 'cloud', 200_001 as Sequence);
      expect(await store.forget(own, { testEpochBefore: (FIRST_TEST_EPOCH + 1) as TestEpoch })).toBe(200_000);
      expect(sequences(await store.read(own, 0, 10))).toEqual([200_001]);
      expect((await store.append([newEvent(200_002, kiosk)], () => undefined))[0]?.sequence).toBe(200_002);
    }, 60_000); // The device store writes 200k rows to a real file and drops them again: seconds, not milliseconds.
  });
}
