import { defineSeam, type SeamTraits, type Sequence, type StationId, type StationStream, type StoredEvent } from '@makan/contracts';

/** The port (docs/design/2026-11-06-pos-architecture/RATIONALE.md 3.6); its emulator is seams/peer-transport/emulator, a shared in-memory LAN; its device adapter is `lan` (seams/peer-transport/device, #282). Both run the contract in port/tests/contract.ts. */

/**
 * The shop LAN between stations (ADR 0012 peer delivery): a station's outbox
 * delivers its own streams to each peer in sequence order, and the peer answers
 * with the highest contiguous sequence it holds, or that its cursor is below
 * what the sender has forgotten. The same contract as the
 * cloud's ingest route. At least once, never reordered; nothing waits on it
 * synchronously (Joel R2). Peers sit at static, DHCP-reserved addresses. [risk]
 */
export interface PeerBatch {
  /** The sender's own stream the batch carries (`u1@2`): a peer keeps a replica per station stream (fnb-pos station-stream-epoch.md 3.2). */
  readonly from: StationStream;
  /** The sender's store `forgotten(from)`, read when the batch is built: the highest sequence of an event it actually dropped (0 if none, always at a live outlet). */
  readonly forgotten: Sequence | 0;
  /** The sender's own events in sequence order, as its store holds them (trading stamp included); a LAN device adapter parses the wire into these. */
  readonly events: readonly StoredEvent[];
}

/**
 * The receiving peer's answer. `held`: the highest contiguous sequence it now
 * holds; whenever the sender still holds the events after it, the outbox
 * delivers them from there, however long the peer was away. `below floor`:
 * only when its cursor is less than the batch's `forgotten`, so the sender can no
 * longer fill the gap. Then it does not wait at the gap (a KDS needs only
 * open tickets; paper mode covered the outage): its cursor is the end of the
 * contiguous run it holds from just after `forgotten` (`forgotten` itself when
 * it holds none past it); the outbox advances that peer's cursor to it and
 * delivers after it. There is no cloud-to-peer read path.
 */
export type PeerAnswer = { readonly status: 'held'; readonly cursor: Sequence | 0 } | { readonly status: 'below floor'; readonly cursor: Sequence | 0; readonly forgotten: Sequence };

export type PeerDelivery = PeerAnswer | { readonly status: 'unreachable' };

export interface PeerTransportAdapter {
  deliver(to: StationId, batch: PeerBatch): Promise<PeerDelivery>;
  /**
   * Batches peers deliver to `station` (this station, on its own LAN
   * address); the handler ingests and returns the answer. Returns the stop.
   */
  listen(station: StationId, onBatch: (batch: PeerBatch) => Promise<PeerAnswer>): () => void;
}

export const PEER_TRANSPORT_SCENARIOS = ['connected', 'peer-down', 'lost-ack', 'slow'] as const;
export const peerTransport = defineSeam<PeerTransportAdapter>()('peer transport', PEER_TRANSPORT_SCENARIOS);
export const peerTransportTraits = { pays: false, runsOn: 'device' } as const satisfies SeamTraits;
