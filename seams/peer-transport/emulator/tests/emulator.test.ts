import { describe, expect, it } from 'vitest';
import type { Sequence, StationId, StationStream } from '@makan/contracts';
import { PEER_TRANSPORT_SCENARIOS, type PeerAnswer, type PeerBatch } from '../../port/index.ts';
import { peerTransportContract } from '../../port/tests/contract.ts';
import { peerTransportEmulator, type PeerTransportEmulatorState } from '../index.ts';

const kds = 'kds-1' as StationId;
const u1e1 = 'u1@1' as StationStream;
const batch: PeerBatch = { from: u1e1, forgotten: 0, events: [] };
const held = (cursor: number): PeerAnswer => ({ status: 'held', cursor: cursor as Sequence });

/** A KDS listening on the LAN: it counts the batches it takes and answers `cursor`. */
const listening = (lan: ReturnType<typeof peerTransportEmulator>, cursor = 7) => {
  const taken: PeerBatch[] = [];
  const stop = lan.listen(kds, (b) => {
    taken.push(b);
    return Promise.resolve(held(cursor));
  });
  return { taken, stop };
};

describe('the peer transport emulator: the shop LAN between stations', () => {
  it('connected: a batch reaches the station it is for, and the sender gets its answer', async () => {
    const lan = peerTransportEmulator();
    const kdsSide = listening(lan);
    expect(await lan.deliver(kds, batch)).toEqual(held(7));
    expect(kdsSide.taken).toEqual([batch]);
  });

  it('a station that is not listening is unreachable, and so is one that stopped', async () => {
    const lan = peerTransportEmulator();
    expect(await lan.deliver(kds, batch)).toEqual({ status: 'unreachable' });
    const kdsSide = listening(lan);
    kdsSide.stop();
    expect(await lan.deliver(kds, batch)).toEqual({ status: 'unreachable' });
    expect(kdsSide.taken).toEqual([]);
  });

  it('peer-down: nothing reaches the peer and the sender hears nothing', async () => {
    const lan = peerTransportEmulator();
    const kdsSide = listening(lan);
    lan.arm('peer-down');
    expect(await lan.deliver(kds, batch)).toEqual({ status: 'unreachable' });
    expect(kdsSide.taken).toEqual([]);
    lan.arm('connected');
    expect(await lan.deliver(kds, batch)).toEqual(held(7));
  });

  it('lost-ack: the peer takes the batch, but its answer never comes back', async () => {
    const lan = peerTransportEmulator();
    const kdsSide = listening(lan);
    lan.arm('lost-ack');
    expect(await lan.deliver(kds, batch)).toEqual({ status: 'unreachable' });
    expect(kdsSide.taken).toEqual([batch]);
  });

  it('slow: every other delivery times out before it reaches the peer, so a retry gets through', async () => {
    const lan = peerTransportEmulator();
    const kdsSide = listening(lan);
    lan.arm('slow');
    expect(await lan.deliver(kds, batch)).toEqual({ status: 'unreachable' });
    expect(kdsSide.taken).toEqual([]);
    expect(await lan.deliver(kds, batch)).toEqual(held(7));
    expect(kdsSide.taken).toEqual([batch]);
  });

  it('plays every scenario its port declares, and refuses one it does not', () => {
    const lan = peerTransportEmulator();
    for (const scenario of PEER_TRANSPORT_SCENARIOS) expect(() => { lan.arm(scenario); }).not.toThrow();
    expect(() => { lan.arm('flooded' as never); }).toThrow("the peer transport emulator has no script for 'flooded'");
  });

  it('lists every delivery it carried, with its answer, and keeps its scenario across a restore', async () => {
    const lan = peerTransportEmulator();
    listening(lan);
    await lan.deliver(kds, batch);
    lan.arm('peer-down');
    await lan.deliver(kds, batch);
    expect(lan.observed()).toEqual([
      { to: kds, from: u1e1, events: 0, answer: held(7) },
      { to: kds, from: u1e1, events: 0, answer: { status: 'unreachable' } },
    ]);
    expect(peerTransportEmulator(JSON.parse(JSON.stringify(lan.state())) as PeerTransportEmulatorState).state().scenario).toBe('peer-down');
  });
});

peerTransportContract('the emulator', () => {
  const lan = peerTransportEmulator();
  return Promise.resolve({ at: () => lan, ready: () => Promise.resolve(), close: () => Promise.resolve() });
});
