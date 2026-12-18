import { describe, expect, it } from 'vitest';
import { FIRST_SERIES, StationId, stationStream, type NewEvent } from '@makan/contracts';
import { keptStore, type Shelf } from '../kept-store.ts';

/** A shelf in memory, as IndexedDB keeps it between page loads: a structured copy, never the live object. */
function memoryShelf(): Shelf & { readonly saves: () => number } {
  const held = new Map<string, unknown>();
  let saves = 0;
  return {
    load: (name) => Promise.resolve(held.has(name) ? structuredClone(held.get(name)) : undefined),
    save: (name, state) => {
      saves += 1;
      held.set(name, structuredClone(state));
      return Promise.resolve();
    },
    saves: () => saves,
  };
}

const kds = StationId.parse('kds-1');
const u1 = StationId.parse('u1');
const asKds = { stationId: kds, series: FIRST_SERIES };
const kdsStream = stationStream(kds, FIRST_SERIES);
const u1Stream = stationStream(u1, FIRST_SERIES);
const ticket = (n: number) =>
  ({
    kind: 'toy ticket received',
    kindVersion: 1,
    payload: { n },
    eventId: `0192a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`,
    streamId: kdsStream,
    commandId: `0192a1b2-0000-7000-8000-${String(900_000_000_000 + n)}`,
    groupId: '0192a1b2-0000-7000-8000-000000000001',
    actor: { kind: 'device', stationId: kds },
    eventTime: '2026-11-30T10:00:00.000+08:00',
    stationId: kds,
    trading: { mode: 'live' },
  }) as unknown as NewEvent;
const settled = () => new Promise((done) => setTimeout(done, 0));

describe("a laptop demo station's kept store", () => {
  it('comes back after a reload with its events, its rows and the cursor of the kiosk it took them from', async () => {
    const shelf = memoryShelf();
    const before = await keptStore('kds-1', shelf);
    await before.open(asKds);
    await before.append([ticket(1)], (_stored, rows) => {
      rows.set('toy-board', 'kds-1', { open: 1 });
    });
    const fromKiosk = [{ ...ticket(2), streamId: u1Stream, stationId: u1, sequence: 1, recordedTime: '2026-11-30T10:00:01.000+08:00' }] as never;
    expect(await before.ingest(u1Stream, fromKiosk)).toBe(1);
    await settled();

    const after = await keptStore('kds-1', shelf);
    await after.open(asKds);
    expect((await after.read(kdsStream, 0, 10)).map((event) => event.eventId)).toEqual([ticket(1).eventId]);
    expect(await after.row('toy-board', 'kds-1')).toEqual({ open: 1 });
    expect(await after.ingest(u1Stream, fromKiosk)).toBe(1);
  });

  it('saves after a write and never after a read', async () => {
    const shelf = memoryShelf();
    const store = await keptStore('kds-1', shelf);
    await store.open(asKds);
    await settled();
    const opened = shelf.saves();
    await store.read(kdsStream, 0, 10);
    await store.rows('toy-board');
    await settled();
    expect(shelf.saves()).toBe(opened);
    await store.append([ticket(3)], () => undefined);
    await settled();
    expect(shelf.saves()).toBe(opened + 1);
  });

  it('starts empty under a name it never kept', async () => {
    const store = await keptStore('kds-2', memoryShelf());
    await store.open({ stationId: StationId.parse('kds-2'), series: FIRST_SERIES });
    expect(await store.read(stationStream(StationId.parse('kds-2'), FIRST_SERIES), 0, 10)).toEqual([]);
  });
});
