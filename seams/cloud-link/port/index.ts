import { defineSeam, type ClaimAnswer, type ClaimRequest, type Delivery, type OutletId, type SeamTraits, type Sequence, type StationId, type StoreRestoreNumber, type StoredEvent, type StreamBatch } from '@makan/contracts';

/**
 * A station's link to its cloud (fnb-pos docs/spec/station-sync.md): the
 * station asks, the cloud never calls it. Its device adapter talks HTTPS to
 * the one cloud host its app build names, with the station login it holds;
 * its emulator answers from what a test or the laptop browser gives it.
 */
export interface CloudLinkAdapter {
  /** Ask for the down events after `after` (station-sync.md 1.3). Never throws: a failure is an answer the station retries on its next turn. */
  pull(asked: PullRequest): Promise<PullResult>;
  /**
   * A public photo a down event points at (station-sync.md 3), kept where the
   * kiosk can show it offline: what to draw it from, or null when it could not
   * be fetched now (the station asks again on its next turn). Never throws.
   */
  photo(ref: PhotoRef): Promise<{ readonly uri: string } | null>;
  /**
   * Run one cloud command as this kiosk, online only (station-sync.md 4: a
   * member lookup): the kiosk's station login is its actor. A repeat with the
   * same command id gets the first answer. Never throws: no answer in time, or
   * any answer that is not the command's, is `failed`, and the kiosk goes on
   * without it (a guest order).
   */
  command(request: CloudCommand): Promise<CloudCommandResult>;
  /**
   * Send one run of the station's own stream to the cloud, with the station
   * login (station-stream-epoch.md 3, 10.2): the cloud answers how far it
   * holds that stream. Never throws: no typed answer is `unreachable`.
   */
  upload(batch: StreamBatch): Promise<Delivery>;
  /**
   * Read one cloud projection as this kiosk, online only (a scanned member's
   * vouchers, kiosk-vouchers.md section 4): the cloud answers only the rows a
   * station may read, those naming it in the projection's station field.
   * Never throws: no answer in time, or any answer that is not rows, is
   * `failed`, and the kiosk goes on without them.
   */
  show(request: CloudShow): Promise<CloudShowResult>;
  /**
   * Claim the binding a manager's scan of this device's pairing QR made
   * (station-sync.md 2.4): the only call a device makes before it holds a
   * binding, to its build's one cloud host, with no login and naming no group
   * or station. The device asks again on `waiting`, shows a new QR on `code
   * not valid`, and waits on `too many tries`. Never throws: no typed answer
   * is `failed`, and the device asks again on its next turn with the same
   * secret, since nothing was spent.
   */
  claim(request: ClaimRequest): Promise<ClaimResult>;
}

/** What a claim came to: the claim route's answer, or `failed` when none came (no network, no answer in time, an answer that is not the route's). */
export type ClaimResult = ClaimAnswer | { readonly claim: 'failed'; readonly cause: string };

export interface CloudShow {
  /** The feature that owns the projection, and its name, as the registry names them. */
  readonly feature: string;
  readonly projection: string;
  /** The projection's query fields. */
  readonly query: Readonly<Record<string, string | number | boolean>>;
}

export type CloudShowResult = { readonly outcome: 'rows'; readonly rows: readonly unknown[] } | { readonly outcome: 'failed'; readonly cause: string };

export interface CloudCommand {
  /** The feature that owns the command, and its kind, as the registry names them. */
  readonly feature: string;
  readonly kind: string;
  readonly body: unknown;
  readonly commandId: string;
}

export type CloudCommandResult =
  /** `minted`: the bearer codes the cloud made for this command, on its first answer only (kit/bearer-code.ts): a kiosk bill's cashback code. */
  | { readonly outcome: 'accepted'; readonly events: readonly StoredEvent[]; readonly minted?: readonly string[] }
  | { readonly outcome: 'refused'; readonly refusal: string }
  | { readonly outcome: 'failed'; readonly cause: string };

/** A photo in one of a feature's public media slots: `registry.photoOf` of a down event. */
export interface PhotoRef {
  readonly feature: string;
  readonly slot: string;
  readonly mediaId: string;
}

export interface PullRequest {
  readonly after: Sequence | 0;
  /** The copy key the station is building or holds. */
  readonly copy: string;
  /** Each down kind the app folds, with the highest version it reads. */
  readonly reads: Readonly<Record<string, number>>;
}

/** The cloud's answer to a pull, as the HTTP route sends it. */
export interface PullAnswer {
  /** The cloud's down-set version: a station whose copy was built under another builds a new one. */
  readonly copy: string;
  readonly events: readonly StoredEvent[];
  readonly through: Sequence | 0;
  readonly more: boolean;
  readonly blocked: { readonly kind: string; readonly version: number; readonly at: Sequence } | null;
  /** The station and outlet the cloud binds the login to; `outletId` null for a station with no outlet (a stock station). */
  readonly binding: { readonly stationId: StationId; readonly outletId: OutletId | null };
  /** The cloud's store restore number (StoreRestoreNumber, @makan/contracts): a higher one than the station last saw means the cloud was restored, so its outbox checks every stream again. Absent only from a cloud older than restore numbers. */
  readonly storeRestoreNumber?: StoreRestoreNumber;
}

/**
 * What a pull came to. Only `unknown` and `replaced` stop new orders, and the
 * device adapter answers them only on the cloud's own typed body: a bare 401
 * or 403 from a proxy is `failed`, so selling goes on (station-sync.md 1.4).
 */
export type PullResult =
  | { readonly outcome: 'answered'; readonly answer: PullAnswer }
  | { readonly outcome: 'unknown' }
  | { readonly outcome: 'replaced' }
  | { readonly outcome: 'failed'; readonly cause: string };

export const CLOUD_LINK_SCENARIOS = ['answers', 'offline', 'unknown', 'replaced'] as const;
export const cloudLink = defineSeam<CloudLinkAdapter>()('cloud link', CLOUD_LINK_SCENARIOS);
export const cloudLinkTraits = { pays: false, runsOn: 'device' } as const satisfies SeamTraits;
