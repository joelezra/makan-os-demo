import { isBefore } from '../instant.ts';
import { partsOf, stationStream, type EventId, type Instant, type OutletId, type Sequence, type Series, type StationId, type StationStream } from '../ids.ts';
import type { AnyCommandKind } from './command.ts';
import type { AnyEventKind } from './event.ts';
import type { AnyProjection } from './projection.ts';

/** What a station login may upload, read from the cloud's `station logins` row of its hash; `outletId` null for a station with no outlet (a stock station). */
export type UploadGrant =
  | { readonly stationId: StationId; readonly outletId: OutletId | null; readonly series: Series; readonly login: 'current' }
  | { readonly stationId: StationId; readonly outletId: OutletId | null; readonly series: Series; readonly login: 'upload only'; readonly until: Instant };

export type UploadRight = { readonly ok: true } | { readonly ok: false; readonly refused: 'another station' | 'later series' | 'replaced' | 'login expired' };

/**
 * Pure series rules (fnb-pos station-stream-epoch.md 1.4 and 3.1): a current
 * login sends its own station's streams up to its own series; an upload-only
 * login sends its own series only, before `until` by the cloud's clock, and is
 * answered 403 `replaced` on any other stream.
 */
export function uploadRight(grant: UploadGrant, stream: StationStream, now: Instant): UploadRight {
  if (grant.login === 'upload only') {
    if (!isBefore(now, grant.until)) return { ok: false, refused: 'login expired' };
    return stream === stationStream(grant.stationId, grant.series) ? { ok: true } : { ok: false, refused: 'replaced' };
  }
  const { station, series } = partsOf(stream);
  if (station !== grant.stationId) return { ok: false, refused: 'another station' };
  return series > grant.series ? { ok: false, refused: 'later series' } : { ok: true };
}

/** What the cloud holds of a kiosk stream beside its events (station-stream-epoch.md 10.9): the safety stop's count, and whether it holds the stream back. */
export interface UploadStreamState {
  /** The safety stop holds the stream: its later sales wait until the owner resumes it. */
  readonly held: boolean;
  /** The safety stop's count on `shelvedOn`, the outlet's business day the cloud last kept an append aside on. */
  readonly keptAsideToday: number;
  readonly shelvedOn: string | null;
}

/**
 * How the cloud's ingest route records an append it does not book
 * (station-stream-epoch.md 10.2, 10.9): declared by the feature that owns
 * the bindings, one only.
 */
export interface StationUploadJoin {
  /** `{ stream, fromSequence, throughSequence, eventIds, why, money, soldOn }`, by the system: one append kept aside, whole, or the safety stop instead. */
  readonly keepAside: AnyCommandKind;
  /** Each kiosk stream's upload state, keyed by its stream id. */
  readonly streams: AnyProjection;
  stateOf(row: object): UploadStreamState;
  /** Every kept-aside append, keyed by `keptAsideIdOf`: a row there is an append the cloud kept aside, so its bodies are kept and its cursor moves past it. */
  readonly keptAside: AnyProjection;
  keptAsideIdOf(stream: StationStream, fromSequence: Sequence, firstEventId: EventId): string;
  /** The outlets, by id: an event of a station stream fits only the trading mode its outlet was set with. */
  readonly outlets: AnyProjection;
  tradingOf(row: object): 'live' | 'test';
}

/** The sale an ingested kind records, for what a kept-aside append is worth (station-stream-epoch.md 10.9): its amount in whole sen as stored, null when the payload does not read. Declared by the feature that owns the kind. */
export interface UploadSale {
  readonly kind: AnyEventKind;
  senOf(payload: unknown): number | null;
}
