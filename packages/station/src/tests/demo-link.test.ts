import { describe, expect, it } from 'vitest';
import type { Sequence, StationId, StationStream, StoredEvent } from '@makan/contracts';
import { wireTransport, type DemoMessage, type DemoWire } from '../demo-link.ts';

/** One wire shared by every station on it, as BroadcastChannel is: a message reaches every other member, never its sender, as a copy. */
function hub() {
  const members = new Set<(message: DemoMessage) => void>();
  return (): DemoWire => {
    const mine = new Set<(message: DemoMessage) => void>();
    return {
      send: (message) => {
        const copy = structuredClone(message);
        for (const deliver of members) {
          if (!mine.has(deliver))
            queueMicrotask(() => {
              deliver(copy);
            });
        }
      },
      receive: (handler) => {
        mine.add(handler);
        members.add(handler);
        return () => {
          mine.delete(handler);
          members.delete(handler);
        };
      },
    };
  };
}

const kds = 'kds-1' as StationId;
const kds2 = 'kds-2' as StationId;
// Kiosk u1's first series.
const u1Stream = 'u1@1' as StationStream;
const event = { eventId: '0192a1b2-0000-7000-8000-000000000001', streamId: u1Stream, sequence: 1, kind: 'toy order sent', payload: { note: 'kurang pedas, 不要香菜' } } as unknown as StoredEvent;
const batch = { from: u1Stream, forgotten: 0 as const, events: [event] };
const held = (cursor: number) => ({ status: 'held' as const, cursor: cursor as Sequence });

/** The shop LAN over a demo wire: the stations' own delivery and answers ride on it as on the outlet's LAN (peer-transport port). */
describe('the demo wire', () => {
  it('a batch reaches the station it is for, unchanged, and its answer comes back to the sender', async () => {
    const join = hub();
    const kiosk = wireTransport(join(), () => 'b1', 200);
    const kitchen = wireTransport(join(), () => 'b2', 200);
    const taken: unknown[] = [];
    kitchen.listen(kds, (incoming) => {
      taken.push(incoming);
      return Promise.resolve(held(1));
    });
    expect(await kiosk.deliver(kds, batch)).toEqual(held(1));
    expect(taken).toEqual([batch]);
  });

  it('a station nobody listens for is unreachable, and so is one that stopped', async () => {
    const join = hub();
    const kiosk = wireTransport(join(), () => `b${String(Math.random())}`, 100);
    const kitchen = wireTransport(join(), () => 'k', 100);
    expect(await kiosk.deliver(kds, batch)).toEqual({ status: 'unreachable' });
    const stop = kitchen.listen(kds, () => Promise.resolve(held(1)));
    expect(await kiosk.deliver(kds, batch)).toEqual(held(1));
    stop();
    expect(await kiosk.deliver(kds, batch)).toEqual({ status: 'unreachable' });
  });

  it('a batch for one station is never taken by another', async () => {
    const join = hub();
    const kiosk = wireTransport(join(), () => 'b1', 100);
    const soup = wireTransport(join(), () => 's', 100);
    const taken: unknown[] = [];
    soup.listen(kds2, (incoming) => {
      taken.push(incoming);
      return Promise.resolve(held(1));
    });
    expect(await kiosk.deliver(kds, batch)).toEqual({ status: 'unreachable' });
    expect(taken).toEqual([]);
  });

  it('each answer goes to the batch it answers, with several on the wire at once', async () => {
    const join = hub();
    let n = 0;
    const kiosk = wireTransport(join(), () => `b${String((n += 1))}`, 200);
    const kitchen = wireTransport(join(), () => 'k', 200);
    kitchen.listen(kds, (incoming) => Promise.resolve(held(incoming.events.length)));
    const answers = await Promise.all([kiosk.deliver(kds, { ...batch, events: [] }), kiosk.deliver(kds, batch)]);
    expect(answers).toEqual([held(0), held(1)]);
  });
});
