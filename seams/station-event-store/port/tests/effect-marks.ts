import { describe, expect, it } from 'vitest';
import { StorageFull, type Instant, type NewEvent, type Sequence, type StationId, type StationStream, type Series } from '@makan/contracts';
import type { MakeStore, StoreUnderTest } from './cases.ts';

/**
 * A station effect's marks (@makan/contracts EffectMarks): where the effect
 * stands in each of the station's own streams (`started`, written before its
 * seam call, `settled`, after its settling command) and an at-most-once
 * effect's seam hold. Every adapter keeps them per own stream across a
 * restart and a roll, refuses to move one back or past that stream's head,
 * and keeps them apart from the sync cursors, so a printer never holds back
 * `floor()` or `forget`.
 */
const u1 = 'u1' as StationId;
const u1e1 = 'u1@1' as StationStream;
const u1e2 = 'u1@2' as StationStream;
const asU1 = (series: number) => ({ stationId: u1, series: series as Series });
let n = 0;
const event = (streamId: StationStream = u1e1): NewEvent =>
  ({
    kind: 'thing raised',
    kindVersion: 1,
    payload: { n: n++ },
    eventId: `0192a1b2-0000-7000-8000-e${String(n).padStart(11, '0')}`,
    streamId,
    commandId: '0192a1b2-0000-7000-8000-00000000c002',
    groupId: '0192a1b2-0000-7000-8000-000000000001',
    actor: { kind: 'device', stationId: u1 },
    eventTime: '2026-11-19T10:00:00+08:00',
    stationId: u1,
    trading: { mode: 'live' },
  }) as unknown as NewEvent;
const clockAt = (iso: string) => {
  let now = iso as Instant;
  return { clock: () => now, set: (to: string) => (now = to as Instant) };
};

export function effectMarkCases(name: string, make: MakeStore): void {
  const opened = async (options: { readonly clock?: () => Instant } = {}) => {
    const subject = await make(options);
    await subject.store.open(asU1(1));
    for (let i = 0; i < 3; i += 1) await subject.store.append([event()], () => undefined);
    return subject;
  };
  const restarted = async (subject: StoreUnderTest) => {
    const again = await subject.reopen();
    await again.store.open(asU1(1));
    return again.store;
  };

  describe(`${name}: a station effect's marks`, () => {
    it('holds none for an effect it has never seen', async () => {
      const { store } = await opened();
      expect(await store.effectMarks(u1e1, 'print receipt')).toBeNull();
    });

    it('moves started then settled, records when started moved, and keeps each effect apart', async () => {
      const time = clockAt('2026-11-19T10:00:00+08:00');
      const { store } = await opened({ clock: time.clock });
      await store.markEffect(u1e1, 'print receipt', 'started', 2 as Sequence);
      expect(await store.effectMarks(u1e1, 'print receipt')).toEqual({ started: 2, settled: 0, startedAt: '2026-11-19T10:00:00+08:00', heldSince: null });
      time.set('2026-11-19T10:00:05+08:00');
      await store.markEffect(u1e1, 'print receipt', 'settled', 2 as Sequence);
      await store.markEffect(u1e1, 'print receipt', 'started', 3 as Sequence);
      expect(await store.effectMarks(u1e1, 'print receipt')).toEqual({ started: 3, settled: 2, startedAt: '2026-11-19T10:00:05+08:00', heldSince: null });
      expect(await store.effectMarks(u1e1, 'charge card')).toBeNull();
    });

    it('refuses a mark that goes back, one past the head, and settled above started, and keeps the marks it had', async () => {
      const { store } = await opened();
      await store.markEffect(u1e1, 'print receipt', 'started', 2 as Sequence);
      await expect(store.markEffect(u1e1, 'print receipt', 'started', 1 as Sequence)).rejects.toThrow(/never goes back/);
      await expect(store.markEffect(u1e1, 'print receipt', 'started', 4 as Sequence)).rejects.toThrow(/past the stream's head/);
      await expect(store.markEffect(u1e1, 'print receipt', 'settled', 3 as Sequence)).rejects.toThrow(/above started/);
      expect(await store.effectMarks(u1e1, 'print receipt')).toMatchObject({ started: 2, settled: 0 });
    });

    it('writes and clears a seam hold; a hold needs an effect it has seen', async () => {
      const { store } = await opened();
      await expect(store.holdEffect(u1e1, 'charge card', '2026-11-19T10:01:00+08:00' as Instant)).rejects.toThrow(/never seen/);
      await store.markEffect(u1e1, 'charge card', 'started', 1 as Sequence);
      await store.holdEffect(u1e1, 'charge card', '2026-11-19T10:01:00+08:00' as Instant);
      expect(await store.effectMarks(u1e1, 'charge card')).toMatchObject({ started: 1, heldSince: '2026-11-19T10:01:00+08:00' });
      await store.holdEffect(u1e1, 'charge card', null);
      expect(await store.effectMarks(u1e1, 'charge card')).toMatchObject({ heldSince: null });
    });

    it('keeps the marks and the hold across a restart', async () => {
      const time = clockAt('2026-11-19T10:00:00+08:00');
      const subject = await opened({ clock: time.clock });
      await subject.store.markEffect(u1e1, 'charge card', 'started', 3 as Sequence);
      await subject.store.markEffect(u1e1, 'charge card', 'settled', 2 as Sequence);
      await subject.store.holdEffect(u1e1, 'charge card', '2026-11-19T10:01:30+08:00' as Instant);
      const again = await restarted(subject);
      expect(await again.effectMarks(u1e1, 'charge card')).toEqual({ started: 3, settled: 2, startedAt: '2026-11-19T10:00:00+08:00', heldSince: '2026-11-19T10:01:30+08:00' });
    });

    it('never moves the floor: a printer behind the cloud holds nothing back', async () => {
      const { store } = await opened();
      await store.markEffect(u1e1, 'print receipt', 'started', 1 as Sequence);
      await store.advance(u1e1, 'cloud', 3 as Sequence);
      expect(await store.floor(u1e1)).toBe(3);
    });

    it('keeps marks per own stream: a roll starts the new stream unmarked and keeps the closed one, which still moves to its own head', async () => {
      const subject = await opened();
      await subject.store.markEffect(u1e1, 'print receipt', 'started', 2 as Sequence);
      await subject.store.holdEffect(u1e1, 'print receipt', '2026-11-19T10:01:00+08:00' as Instant);
      expect(await subject.store.open(asU1(2))).toMatchObject({ status: 'rolled' });
      expect(await subject.store.effectMarks(u1e2, 'print receipt')).toBeNull();
      await subject.store.append([event(u1e2)], () => undefined);
      await subject.store.markEffect(u1e2, 'print receipt', 'started', 1 as Sequence);
      await subject.store.markEffect(u1e1, 'print receipt', 'started', 3 as Sequence);
      await expect(subject.store.markEffect(u1e2, 'print receipt', 'started', 2 as Sequence)).rejects.toThrow(/past the stream's head/);
      const again = await subject.reopen();
      await again.store.open(asU1(2));
      expect(await again.store.effectMarks(u1e1, 'print receipt')).toMatchObject({ started: 3, settled: 0, heldSince: '2026-11-19T10:01:00+08:00' });
      expect(await again.store.effectMarks(u1e2, 'print receipt')).toMatchObject({ started: 1, settled: 0, heldSince: null });
    });

    it('refuses a mark on a stream that is not its own', async () => {
      const { store } = await opened();
      await expect(store.markEffect('kds-1@1' as StationStream, 'print receipt', 'started', 0)).rejects.toThrow(/not one of its own streams/);
      await expect(store.markEffect(u1e2, 'print receipt', 'started', 0)).rejects.toThrow(/not one of its own streams/);
    });

    it('a full disk refuses a mark and a hold with StorageFull and keeps what it had', async () => {
      const subject = await opened();
      await subject.store.markEffect(u1e1, 'charge card', 'started', 1 as Sequence);
      subject.arm('disk-full');
      await expect(subject.store.markEffect(u1e1, 'charge card', 'started', 2 as Sequence)).rejects.toBeInstanceOf(StorageFull);
      await expect(subject.store.holdEffect(u1e1, 'charge card', '2026-11-19T10:01:00+08:00' as Instant)).rejects.toBeInstanceOf(StorageFull);
      subject.arm('healthy');
      expect(await subject.store.effectMarks(u1e1, 'charge card')).toMatchObject({ started: 1, heldSince: null });
    });
  });
}
