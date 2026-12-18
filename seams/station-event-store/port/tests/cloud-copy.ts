import { describe, expect, it } from 'vitest';
import { StorageFull, type NewEvent, type OutletId, type Sequence, type StationId, type StationStream, type StoredEvent, type Series } from '@makan/contracts';
import type { MakeStore } from './cases.ts';

/**
 * The cloud's down events a station holds read-only (fnb-pos
 * docs/spec/station-sync.md 1.3, 1.5): a copy is extended only under the key it
 * was built for; a new key builds a new copy beside the one in use, which the
 * station keeps reading until the new one is complete and switched in. Only a
 * held copy is ever replaced: the station's own stream is untouched. The
 * emulator and the device (SQLite) adapter run these same cases.
 */
const u1 = 'u1' as StationId;
const u1e1 = 'u1@1' as StationStream;
const asU1 = { stationId: u1, series: 1 as Series };
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const here = '0192a1b2-0000-7000-8000-0000000de301' as OutletId;
const cloud = (sequence: number, kind = 'menu thing set', outletId?: OutletId): StoredEvent =>
  ({
    kind,
    kindVersion: 1,
    payload: { n: sequence },
    eventId: `0192a1b2-0000-7000-8000-${String(sequence).padStart(12, '0')}`,
    streamId: groupId,
    sequence,
    commandId: '0192a1b2-0000-7000-8000-00000000c001',
    groupId,
    actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' },
    eventTime: '2026-11-17T10:00:00+08:00',
    recordedTime: '2026-11-17T10:00:00+08:00',
    ...(outletId !== undefined && { outletId }),
  }) as unknown as StoredEvent;
const sold = (): NewEvent =>
  ({
    kind: 'thing sold',
    kindVersion: 1,
    payload: {},
    eventId: '0192a1b2-0000-7000-8000-00000000d001',
    streamId: u1e1,
    commandId: '0192a1b2-0000-7000-8000-00000000c002',
    groupId,
    actor: { kind: 'device', stationId: u1 },
    eventTime: '2026-11-17T10:00:00+08:00',
    stationId: u1,
  }) as unknown as NewEvent;
const sequences = (events: readonly StoredEvent[]) => events.map((event) => event.sequence);
const every = { kinds: ['menu thing set', 'outlet thing set'], after: 0 as const };

export function cloudCopyCases(name: string, make: MakeStore): void {
  const fresh = async () => {
    const subject = await make();
    await subject.store.open(asU1);
    return subject;
  };
  const opened = async () => (await fresh()).store;

  describe(`${name}: the cloud's held copy`, () => {
    it('holds nothing and reads nothing before the first pull', async () => {
      const store = await opened();
      expect(await store.cloudCopies()).toEqual({ inUse: null, building: null });
      expect(await store.readCloud(every)).toEqual([]);
    });

    it('builds the first copy from pulls, and the station reads it only once it is complete and switched in', async () => {
      const store = await opened();
      await store.holdCloud('k1', [cloud(3), cloud(7)], { through: 500 as Sequence, complete: false });
      expect(await store.readCloud(every)).toEqual([]);
      await store.holdCloud('k1', [cloud(612)], { through: 960 as Sequence, complete: true });
      expect((await store.cloudCopies()).building).toEqual({ key: 'k1', through: 960, complete: true });
      await store.switchCloud('k1');
      expect(sequences(await store.readCloud(every))).toEqual([3, 7, 612]);
      expect(await store.cloudCopies()).toEqual({ inUse: { key: 'k1', through: 960, complete: true }, building: null });
    });

    it('refuses to switch in a copy that is not complete, or one it is not building', async () => {
      const store = await opened();
      await store.holdCloud('k1', [cloud(3)], { through: 500 as Sequence, complete: false });
      await expect(store.switchCloud('k1')).rejects.toThrow(/not complete/);
      await expect(store.switchCloud('k2')).rejects.toThrow(/no copy 'k2' is being built/);
    });

    it('extends the copy in use under its own key, at once', async () => {
      const store = await opened();
      await store.holdCloud('k1', [cloud(3)], { through: 10 as Sequence, complete: true });
      await store.switchCloud('k1');
      await store.holdCloud('k1', [cloud(12)], { through: 20 as Sequence, complete: true });
      expect(sequences(await store.readCloud(every))).toEqual([3, 12]);
      expect((await store.cloudCopies()).inUse?.through).toBe(20);
    });

    it('holds an event it already holds once, and never moves a cursor back', async () => {
      const store = await opened();
      await store.holdCloud('k1', [cloud(3)], { through: 10 as Sequence, complete: true });
      await store.switchCloud('k1');
      await store.holdCloud('k1', [cloud(3), cloud(12)], { through: 20 as Sequence, complete: true });
      expect(sequences(await store.readCloud(every))).toEqual([3, 12]);
      await expect(store.holdCloud('k1', [], { through: 15 as Sequence, complete: true })).rejects.toThrow(/back/);
      expect((await store.cloudCopies()).inUse?.through).toBe(20);
    });

    it('builds a copy under a new key beside the one in use, which the station reads until the new one is switched in', async () => {
      const store = await opened();
      await store.holdCloud('k1', [cloud(3)], { through: 10 as Sequence, complete: true });
      await store.switchCloud('k1');
      await store.holdCloud('k2', [cloud(2, 'outlet thing set', here), cloud(3)], { through: 10 as Sequence, complete: false });
      expect(sequences(await store.readCloud(every))).toEqual([3]);
      await store.holdCloud('k2', [], { through: 10 as Sequence, complete: true });
      await store.switchCloud('k2');
      expect(sequences(await store.readCloud(every))).toEqual([2, 3]);
      expect(await store.cloudCopies()).toEqual({ inUse: { key: 'k2', through: 10, complete: true }, building: null });
    });

    it('reads by kind, after a sequence, and at an outlet when one is named', async () => {
      const store = await opened();
      await store.holdCloud('k1', [cloud(1), cloud(2, 'outlet thing set', here), cloud(3)], { through: 3 as Sequence, complete: true });
      await store.switchCloud('k1');
      expect(sequences(await store.readCloud({ kinds: ['menu thing set'], after: 1 as Sequence }))).toEqual([3]);
      expect(sequences(await store.readCloud({ kinds: ['outlet thing set'], after: 0, outletId: here }))).toEqual([2]);
    });

    it("never touches the station's own stream", async () => {
      const store = await opened();
      await store.append([sold()], () => undefined);
      await store.holdCloud('k1', [cloud(3)], { through: 3 as Sequence, complete: true });
      await store.switchCloud('k1');
      await store.holdCloud('k2', [], { through: 3 as Sequence, complete: true });
      await store.switchCloud('k2');
      expect(await store.read(u1e1, 0, 10)).toHaveLength(1);
    });

    it('refuses to hold on a full disk, and keeps what it held', async () => {
      const subject = await fresh();
      const store = subject.store;
      await store.holdCloud('k1', [cloud(3)], { through: 3 as Sequence, complete: true });
      await store.switchCloud('k1');
      subject.arm('disk-full');
      await expect(store.holdCloud('k1', [cloud(4)], { through: 4 as Sequence, complete: true })).rejects.toBeInstanceOf(StorageFull);
      expect(sequences(await store.readCloud(every))).toEqual([3]);
      expect((await store.cloudCopies()).inUse?.through).toBe(3);
    });

    it('the cloud going back to the key in use drops the copy being built, and keeps extending the one in use', async () => {
      const subject = await fresh();
      const store = subject.store;
      await store.holdCloud('k1', [cloud(3)], { through: 3 as Sequence, complete: true });
      await store.switchCloud('k1');
      await store.holdCloud('k2', [cloud(4)], { through: 4 as Sequence, complete: false });
      await store.holdCloud('k1', [cloud(5)], { through: 5 as Sequence, complete: true });
      expect(await store.cloudCopies()).toEqual({ inUse: { key: 'k1', through: 5, complete: true }, building: null });
      await expect(store.switchCloud('k2')).rejects.toThrow(/no copy 'k2' is being built/);
      expect(sequences(await store.readCloud(every))).toEqual([3, 5]);
      const again = (await subject.reopen()).store;
      await again.open(asU1);
      expect((await again.cloudCopies()).building).toBeNull();
    });

    it('a new key replaces a copy being built under another key, and leaves the one in use', async () => {
      const store = await opened();
      await store.holdCloud('k1', [cloud(3)], { through: 3 as Sequence, complete: true });
      await store.switchCloud('k1');
      await store.holdCloud('k2', [cloud(4)], { through: 4 as Sequence, complete: false });
      await store.holdCloud('k3', [cloud(5)], { through: 5 as Sequence, complete: true });
      await expect(store.switchCloud('k2')).rejects.toThrow(/no copy 'k2' is being built/);
      await store.switchCloud('k3');
      expect(sequences(await store.readCloud(every))).toEqual([5]);
    });

    it('keeps both its copies across a restart', async () => {
      const subject = await fresh();
      await subject.store.holdCloud('k1', [cloud(3)], { through: 3 as Sequence, complete: true });
      await subject.store.switchCloud('k1');
      await subject.store.holdCloud('k2', [cloud(4)], { through: 4 as Sequence, complete: false });
      const again = (await subject.reopen()).store;
      await again.open(asU1);
      expect(sequences(await again.readCloud(every))).toEqual([3]);
      expect(await again.cloudCopies()).toEqual({ inUse: { key: 'k1', through: 3, complete: true }, building: { key: 'k2', through: 4, complete: false } });
      await again.holdCloud('k2', [], { through: 4 as Sequence, complete: true });
      await again.switchCloud('k2');
      expect(sequences(await again.readCloud(every))).toEqual([4]);
    });
  });
}
