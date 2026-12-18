import { defineEmulator, type EmulatorControls, type StationId, type StationStream } from '@makan/contracts';
import { peerTransport, peerTransportTraits, type PEER_TRANSPORT_SCENARIOS, type PeerAnswer, type PeerBatch, type PeerDelivery, type PeerTransportAdapter } from '../port/index.ts';

type Scenario = (typeof PEER_TRANSPORT_SCENARIOS)[number];

export interface PeerTransportEmulatorState {
  readonly scenario: Scenario;
}

/** One delivery the LAN carried: to and from whom, how many events, and what the sender heard. */
export interface PeerDeliveryRecord {
  readonly to: StationId;
  /** The sender's stream the batch carried. */
  readonly from: StationStream;
  readonly events: number;
  readonly answer: PeerDelivery;
}

export interface PeerTransportEmulator extends PeerTransportAdapter, EmulatorControls<Scenario, PeerDeliveryRecord> {
  state(): PeerTransportEmulatorState;
}

/** What a scenario does with one delivery: hand it to the peer or not, and pass the peer's answer back or not. `attempt` counts this sender's tries to this peer. */
type Script = (attempt: number) => { readonly reaches: boolean; readonly answers: boolean };

const SCRIPTS: Readonly<Record<Scenario, Script>> = {
  connected: () => ({ reaches: true, answers: true }),
  'peer-down': () => ({ reaches: false, answers: false }),
  'lost-ack': () => ({ reaches: true, answers: false }),
  // Every other try times out before it reaches the peer: a retry gets through.
  slow: (attempt) => ({ reaches: attempt % 2 === 0, answers: attempt % 2 === 0 }),
};

const unreachable: PeerDelivery = { status: 'unreachable' };

/**
 * The shop LAN with no network (ADR 0012 peer delivery): one emulator is the
 * whole LAN, every station of a test or a CLI run on it. A station listens
 * on its own id; `deliver(to, batch)` hands the batch to `to`'s listener and
 * passes its answer back, as the armed scenario lets it:
 *
 *  connected  -> delivered, answered
 *  peer-down  -> not delivered, unreachable
 *  lost-ack   -> delivered (the peer ingests it), but the sender hears unreachable
 *  slow       -> every other try per sender and peer times out before delivery
 *
 * A station not listening is unreachable. `observed()` lists every delivery
 * with what the sender heard. Listeners live in memory: a restored LAN keeps
 * its scenario, and stations listen again when they boot.
 */
export function peerTransportEmulator(restored?: PeerTransportEmulatorState): PeerTransportEmulator {
  let scenario: Scenario = restored?.scenario ?? 'connected';
  let carried: PeerDeliveryRecord[] = [];
  let attempts = new Map<string, number>();
  const listeners = new Map<StationId, (batch: PeerBatch) => Promise<PeerAnswer>>();

  return {
    async deliver(to, batch) {
      const key = `${batch.from} ${to}`;
      const attempt = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, attempt);
      const script = SCRIPTS[scenario](attempt);
      const listener = listeners.get(to);
      let answer: PeerDelivery = unreachable;
      if (script.reaches && listener !== undefined) {
        const heard = await listener(batch);
        if (script.answers) answer = heard;
      }
      carried.push({ to, from: batch.from, events: batch.events.length, answer });
      return answer;
    },
    listen(station, onBatch) {
      listeners.set(station, onBatch);
      return () => {
        if (listeners.get(station) === onBatch) listeners.delete(station);
      };
    },
    arm(armed) {
      if (!Object.hasOwn(SCRIPTS, armed)) throw new Error(`the peer transport emulator has no script for '${armed}'`);
      scenario = armed;
      attempts = new Map();
    },
    observed: () => [...carried],
    state: () => ({ scenario }),
    reset() {
      scenario = 'connected';
      carried = [];
      attempts = new Map();
    },
  };
}

export const emulator = defineEmulator({
  seam: peerTransport,
  traits: peerTransportTraits,
  create: (restored?: PeerTransportEmulatorState) => peerTransportEmulator(restored),
  state: (emulator: PeerTransportEmulator) => emulator.state(),
});
