import { afterEach, describe, expect, it } from 'vitest';
import type { Sequence, StationId, StationStream, StoredEvent } from '@makan/contracts';
import type { PeerAnswer, PeerBatch, PeerTransportAdapter } from '../index.ts';

/** A shop LAN under test, with the stations a case names on it; none listening yet. */
export interface LanUnderTest {
  /** The transport as `station` holds it: on the emulator the one shared LAN, on a device that station's own adapter. */
  at(station: StationId): PeerTransportAdapter;
  /** Resolves once every listener started so far takes batches (a device binds its socket after `listen` returns). */
  ready(): Promise<void>;
  close(): Promise<void>;
}

export type MakeLan = (stations: readonly StationId[]) => Promise<LanUnderTest>;

const u1 = 'u1' as StationId;
const u1e1 = 'u1@1' as StationStream;
const kds = 'kds-1' as StationId;
const soup = 'kds-2' as StationId;
const held = (cursor: number): PeerAnswer => ({ status: 'held', cursor: cursor as Sequence });

/** A kiosk event as its store holds it: trading stamp, nested payload, words in more than one script. */
const event = (sequence: number): StoredEvent =>
  ({
    eventId: `0192a1b2-0000-7000-8000-${String(sequence).padStart(12, '0')}`,
    streamId: u1e1,
    sequence,
    kind: 'toy order sent',
    kindVersion: 1,
    commandId: '0192a1b2-0000-7000-8000-00000000c001',
    groupId: '0192a1b2-0000-7000-8000-000000000001',
    outletId: '0192a1b2-0000-7000-8000-0000000de301',
    stationId: u1,
    businessDay: { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 },
    actor: { kind: 'device', stationId: u1 },
    eventTime: '2026-11-18T12:05:00+08:00',
    recordedTime: '2026-11-18T12:05:00+08:00',
    trading: { mode: 'test', epoch: 1 },
    payload: { bowls: [{ grams: 455, soup: 'Kampong Mala Soup', spice: 'Hot' }], buzzer: 12, note: 'kurang pedas, 不要香菜' },
  }) as unknown as StoredEvent;

const batchOf = (from: number, count: number, forgotten = 0): PeerBatch => ({ from: u1e1, forgotten: forgotten as Sequence | 0, events: Array.from({ length: count }, (_, i) => event(from + i)) });

/** The most a station's outbox sends a peer at once (packages/station/src/runtime/peers.ts PEER_BATCH). */
const FULL_BATCH = 200;

/**
 * The port's contract: the emulator (emulator/tests) and the LAN device
 * adapter (device/tests) run these cases, so what the outbox
 * (packages/station/src/runtime/peers.ts) relies on holds on the shop LAN as
 * it does in a recipe: a batch reaches only the station it is for, unchanged,
 * once per delivery and in the order sent; its answer comes back unchanged;
 * anything else is `unreachable`, never a made-up answer. The port's test
 * entry (tools/features/layout.json).
 */
export function peerTransportContract(name: string, make: MakeLan): void {
  describe(`${name}: the port's contract`, () => {
    const opened: LanUnderTest[] = [];
    const open = async (stations: readonly StationId[]): Promise<LanUnderTest> => {
      const lan = await make(stations);
      opened.push(lan);
      return lan;
    };
    afterEach(async () => {
      await Promise.all(opened.splice(0).map((lan) => lan.close()));
    });

    it('a batch reaches the station it is for, unchanged, and the sender gets its answer unchanged', async () => {
      const lan = await open([u1, kds]);
      const taken: PeerBatch[] = [];
      lan.at(kds).listen(kds, (batch) => {
        taken.push(batch);
        return Promise.resolve(held(3));
      });
      await lan.ready();
      expect(await lan.at(u1).deliver(kds, batchOf(1, 3))).toEqual(held(3));
      expect(taken).toEqual([batchOf(1, 3)]);
    });

    it('each delivery is taken once, in the order sent', async () => {
      const lan = await open([u1, kds]);
      const taken: PeerBatch[] = [];
      lan.at(kds).listen(kds, (batch) => {
        taken.push(batch);
        return Promise.resolve(held(batch.events.at(-1)?.sequence ?? 0));
      });
      await lan.ready();
      for (const from of [1, 3, 5]) await lan.at(u1).deliver(kds, batchOf(from, 2));
      expect(taken).toEqual([batchOf(1, 2), batchOf(3, 2), batchOf(5, 2)]);
    });

    it('a full batch and a below-floor answer cross unchanged', async () => {
      const lan = await open([u1, kds]);
      const taken: PeerBatch[] = [];
      const answer: PeerAnswer = { status: 'below floor', cursor: 40 as Sequence, forgotten: 30 as Sequence };
      lan.at(kds).listen(kds, (batch) => {
        taken.push(batch);
        return Promise.resolve(answer);
      });
      await lan.ready();
      expect(await lan.at(u1).deliver(kds, batchOf(31, FULL_BATCH, 30))).toEqual(answer);
      expect(taken).toEqual([batchOf(31, FULL_BATCH, 30)]);
    });

    it('the heartbeat, an empty batch, is delivered and answered', async () => {
      const lan = await open([u1, kds]);
      const taken: PeerBatch[] = [];
      lan.at(kds).listen(kds, (batch) => {
        taken.push(batch);
        return Promise.resolve(held(0));
      });
      await lan.ready();
      expect(await lan.at(u1).deliver(kds, batchOf(1, 0))).toEqual(held(0));
      expect(taken).toEqual([batchOf(1, 0)]);
    });

    it('a station not listening is unreachable, one that stopped is too, and one that listens again (a restart) is answered', async () => {
      const lan = await open([u1, kds]);
      expect(await lan.at(u1).deliver(kds, batchOf(1, 1))).toEqual({ status: 'unreachable' });
      const stop = lan.at(kds).listen(kds, () => Promise.resolve(held(1)));
      await lan.ready();
      expect(await lan.at(u1).deliver(kds, batchOf(1, 1))).toEqual(held(1));
      stop();
      expect(await lan.at(u1).deliver(kds, batchOf(1, 1))).toEqual({ status: 'unreachable' });
      lan.at(kds).listen(kds, () => Promise.resolve(held(1)));
      await lan.ready();
      expect(await lan.at(u1).deliver(kds, batchOf(1, 1))).toEqual(held(1));
    });

    it('a batch for one station never reaches another', async () => {
      const lan = await open([u1, kds, soup]);
      const taken: PeerBatch[] = [];
      lan.at(soup).listen(soup, (batch) => {
        taken.push(batch);
        return Promise.resolve(held(1));
      });
      await lan.ready();
      expect(await lan.at(u1).deliver(kds, batchOf(1, 1))).toEqual({ status: 'unreachable' });
      expect(taken).toEqual([]);
    });
  });
}
