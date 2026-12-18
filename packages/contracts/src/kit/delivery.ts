import type { StoredEvent } from '../envelope.ts';
import type { Instant, Sequence, StationStream } from '../ids.ts';

/**
 * The most events one upload carries. An outbox sends a stream in runs of
 * this size, and the cloud's ingest route refuses a longer one.
 */
export const MOST_EVENTS_IN_AN_UPLOAD = 200;

/**
 * The most events one append (one command's events) may hold: one upload's.
 * The cloud takes an append whole only when it fits one upload (it withholds
 * the last append of an upload the station says goes on), so a longer one
 * would land in halves or be kept aside twice (tools/tla/station-upload,
 * finding 1). Every station event store refuses a longer append with
 * AppendTooLarge.
 */
export const MOST_EVENTS_IN_AN_APPEND = MOST_EVENTS_IN_AN_UPLOAD;

/** A station event store refused an append of more than MOST_EVENTS_IN_AN_APPEND events, and kept none of it. */
export class AppendTooLarge extends Error {
  constructor(store: string, events: number) {
    super(`${store}: an append holds at most ${String(MOST_EVENTS_IN_AN_APPEND)} events, one upload's, not ${String(events)}`);
    this.name = 'AppendTooLarge';
  }
}

/**
 * The cloud store's restore number: a whole number from 0 that only the restore
 * runbook raises (`POST /api/ops/store-restore-number`), never lowered and never
 * repeated, since a raise takes the later of one past the held value and the
 * time in milliseconds. The ingest and pull answers name it. A station that
 * sees a higher one than it saw before re-checks every one of its streams
 * against the cloud's cursor, so sales a restore lost are sent again at once,
 * not at its next boot (tools/tla/station-upload, finding 2).
 */
export type StoreRestoreNumber = number;

/**
 * A run of one station stream's events, contiguous after `after`, as an
 * outbox sends it to one destination (the cloud now, a peer later).
 */
export interface StreamBatch {
  readonly stream: StationStream;
  readonly after: Sequence | 0;
  /** The sender's `forgotten(stream)`: a peer answers `below floor` against it; the cloud never reads it (the floor is never above the cloud cursor). */
  readonly forgotten: Sequence | 0;
  readonly events: readonly StoredEvent[];
  readonly senderClock: Instant;
  /** How many events of this stream the sender still holds unsent for this destination past the batch, and the station time of the oldest (null for none). */
  readonly unsent: number;
  readonly oldestUnsentAt: Instant | null;
}

/**
 * What a destination did with a batch. Every link that delivers a station
 * stream answers in these words: the cloud link's `upload` now, the peer
 * transport's `deliver` when peers land. Never thrown.
 */
export type Delivery =
  /** It holds the stream contiguously through `cursor`. Lower than `batch.after` means it holds less than the sender thought (a restored database): resend from there. The cloud names its `storeRestoreNumber`; a peer names none. */
  | { readonly status: 'held'; readonly cursor: Sequence | 0; readonly storeRestoreNumber?: StoreRestoreNumber }
  /** Peers only: its cursor is below what the sender forgot; it restarted its replica at `forgotten`. */
  | { readonly status: 'below floor'; readonly forgotten: Sequence }
  /** 422 `sequence held by another event`: it holds `at` under another event id. Loud, never retried. */
  | { readonly status: 'conflict'; readonly at: Sequence; readonly cursor: Sequence | 0 }
  /** 400 or another 422: an envelope it does not take (an app newer than the cloud, a defect), or the safety stop holds the stream back (`held back`). Retried slowly. */
  | { readonly status: 'refused'; readonly cause: string }
  /** 403 typed `replaced`: the station was bound again, so this login is upload only: it may send its own series' stream and no other. */
  | { readonly status: 'replaced' }
  /** 403 typed: this login may not send this stream (another station's, or a later series than its binding). */
  | { readonly status: 'not its stream' }
  /** 401 typed `login expired`: an upload-only login past its 7 days. */
  | { readonly status: 'expired' }
  /** 401 typed `unknown`: the destination does not know this login. */
  | { readonly status: 'unknown' }
  /** No typed answer: timeout, network, 5xx, a bare 401 or 403 from a proxy. */
  | { readonly status: 'unreachable'; readonly cause: string };
