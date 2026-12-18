import { partsOf, type Instant, type Sequence, type StationId, type StationStream } from '@makan/contracts';
import type { StationAdapters } from './adapters.ts';
import type { StationExecutor } from './executor.ts';

type Transport = Pick<StationAdapters['peer transport'], 'deliver' | 'listen'>;
type PeerBatch = Parameters<Transport['deliver']>[1];
type PeerAnswer = Awaited<ReturnType<Parameters<Transport['listen']>[1]>>;
type Store = Pick<StationAdapters['station event store'], 'read' | 'ownStreams' | 'cursor' | 'advance' | 'forgotten'>;

/** How many of its own events a station sends a peer in one batch. */
export const PEER_BATCH = 200;

/** One peer after a delivery round: the own stream delivered to it, whether the batch reached it (its answer came back), the cursor this station holds for it on that stream, and whether that cursor moved. */
export interface PeerStatus {
  readonly peer: StationId;
  readonly stream: StationStream;
  readonly reached: boolean;
  readonly cursor: Sequence | 0;
  readonly moved: boolean;
}

export interface PeerLink {
  /**
   * Send each peer the station's own events after that peer's cursor on one
   * own stream (an empty batch of the current stream when there are none: the
   * heartbeat), and move that cursor to what it answers it holds. Streams go
   * oldest first: a closed stream drains to a peer before the current one gets
   * its turn (fnb-pos station-stream-epoch.md 3.3). A peer that does not answer keeps its cursor:
   * the next round sends the same events again, and the peer keeps each once.
   */
  deliverOnce(): Promise<readonly PeerStatus[]>;
  /** When this station last took a batch from each peer, by this station's clock. */
  heardFrom(): ReadonlyMap<StationId, Instant>;
  /** Stop listening on the LAN. */
  stop(): void;
}

/**
 * A station's link to its peers on the shop LAN (ADR 0012 peer delivery):
 * one outbox per peer over the station's own stream, at least once, in
 * sequence order, never waited on by a sale (Joel R2); and a listener that
 * takes each peer's batch through the executor, so its new events fold into
 * this station's projections and the reactions they make due run at once.
 *
 * A batch's `forgotten` above what this station holds means the sender can no
 * longer fill the gap (only a test outlet ever forgets): the answer is `below
 * floor`, with how far this station holds the sender's stream on from
 * `forgotten`, and the sender moves on past it.
 */
export function linkPeers(deps: {
  readonly self: StationId;
  /** The peers bound at this station's outlet, read each round. */
  readonly peers: () => readonly StationId[];
  readonly store: Store;
  readonly transport: Transport;
  readonly executor: Pick<StationExecutor, 'ingest'>;
  readonly clock: () => Instant;
  readonly batch?: number;
}): PeerLink {
  const { self, peers, store, transport, executor, clock, batch = PEER_BATCH } = deps;
  const heard = new Map<StationId, Instant>();
  /** Per peer stream, how far its held run past the sender's floor was found, and from which floor: a held peer event is never dropped, so the next scan resumes there. */
  const runs = new Map<StationStream, { readonly forgotten: Sequence; readonly through: Sequence }>();

  const answer = async (incoming: PeerBatch): Promise<PeerAnswer> => {
    heard.set(partsOf(incoming.from).station, clock());
    const cursor = await executor.ingest(incoming.from, incoming.events);
    if (incoming.forgotten <= cursor) return { status: 'held', cursor };
    // The gap below the sender's floor never fills and the store keeps counting from below it, so the answer is how far this station holds on past the floor.
    return { status: 'below floor', cursor: await heldOnFrom(incoming.from, incoming.forgotten as Sequence), forgotten: incoming.forgotten as Sequence };
  };
  /** The end of the contiguous run of `stream` this station holds from just after `from`. */
  const heldOnFrom = async (stream: StationStream, from: Sequence): Promise<Sequence> => {
    const known = runs.get(stream);
    let through = known !== undefined && known.forgotten <= from && known.through > from ? known.through : from;
    for (;;) {
      const page = await store.read(stream, through, batch);
      let gap = false;
      for (const event of page) {
        if (event.sequence !== through + 1) {
          gap = true;
          break;
        }
        through = event.sequence;
      }
      if (gap || page.length < batch) break;
    }
    runs.set(stream, { forgotten: from, through });
    return through;
  };
  const stop = transport.listen(self, answer);

  /** The own stream a peer gets this round, with its cursor there: the oldest it has not acknowledged whole, else the current one (the heartbeat). */
  const nextFor = async (peer: StationId): Promise<{ readonly stream: StationStream; readonly cursor: Sequence | 0 }> => {
    const own = await store.ownStreams();
    for (const { stream, head } of own) {
      const cursor = await store.cursor(stream, peer);
      if (cursor < head) return { stream, cursor };
    }
    const current = own.at(-1);
    if (current === undefined) throw new Error(`station ${self} holds no stream of its own: its store is not opened`);
    return { stream: current.stream, cursor: await store.cursor(current.stream, peer) };
  };
  const deliverTo = async (peer: StationId): Promise<PeerStatus> => {
    const { stream, cursor } = await nextFor(peer);
    const events = await store.read(stream, cursor, batch);
    const delivery = await transport.deliver(peer, { from: stream, forgotten: await store.forgotten(stream), events });
    if (delivery.status === 'unreachable') return { peer, stream, reached: false, cursor, moved: false };
    // Never past what was sent: a peer that answers more (it kept this station's events from before a reset) moves the cursor only as far as this batch.
    const sentThrough = events.at(-1)?.sequence ?? cursor;
    const holds = Math.min(delivery.cursor, sentThrough);
    // Below floor: the peer cannot have what this station forgot, so its cursor moves past it.
    const to = (delivery.status === 'below floor' ? Math.max(delivery.forgotten, holds) : holds) as Sequence | 0;
    if (to <= cursor) return { peer, stream, reached: true, cursor, moved: false };
    await store.advance(stream, peer, to as Sequence);
    return { peer, stream, reached: true, cursor: to, moved: true };
  };

  return {
    async deliverOnce() {
      const statuses: PeerStatus[] = [];
      for (const peer of peers()) statuses.push(await deliverTo(peer));
      return statuses;
    },
    heardFrom: () => new Map(heard),
    stop,
  };
}

/** How often a station delivers to its peers and asks what the clock made due: the 1 s tick. */
export const PEER_TICK_MS = 1_000;

/**
 * Keep a station on the LAN: every second it delivers its new events to each
 * peer (an empty batch is its heartbeat) and runs the reactions and day steps
 * the clock made due, so "30 s with no answer from the KDS" is taken with no
 * one tapping. One round at a time; a failed round is reported to `onError`
 * and the next second tries again. Returns the stop.
 */
export function keepPeersRunning(deps: {
  readonly link: Pick<PeerLink, 'deliverOnce'>;
  readonly executor: Pick<StationExecutor, 'keepDay'>;
  readonly onError?: (error: unknown) => void;
  readonly everyMs?: number;
}): () => void {
  const { link, executor, onError = () => undefined, everyMs = PEER_TICK_MS } = deps;
  let busy = false;
  const round = async () => {
    if (busy) return;
    busy = true;
    try {
      await link.deliverOnce();
      await executor.keepDay();
    } catch (error) {
      onError(error);
    } finally {
      busy = false;
    }
  };
  const tick = setInterval(() => void round(), everyMs);
  return () => {
    clearInterval(tick);
  };
}
