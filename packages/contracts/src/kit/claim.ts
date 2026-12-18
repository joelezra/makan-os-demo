import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { PAIRING_CODE_PREFIX, STATION_CODE_PATTERN, STATION_KINDS, fromBase64url, toBase64url } from '../client.ts';
import { GroupId, OutletId, Sequence, Series, StationId, StockLocationId, type Instant } from '../ids.ts';
import { MARKET_CODES } from '../market.ts';
import type { TestEpoch } from './station.ts';
import type { AnyCommandKind } from './command.ts';
import type { AnyEventKind } from './event.ts';
import type { AnyProjection } from './projection.ts';

/**
 * The hash a station login is kept under, sha256("station login:<login>") as
 * lower-case hex: what a device sends when it takes its series, and what the
 * cloud looks a presented login up by, so the take and every later sign-in
 * agree. The one definition: organisation's `station logins` keys by it.
 */
export function stationLoginHash(login: string): string {
  return bytesToHex(sha256(utf8ToBytes(`station login:${login}`)));
}

export { PAIRING_CODE_PREFIX, readPairingCode } from '../client.ts';

/** The bytes a pairing secret is made of (fnb-pos docs/spec/station-sync.md 2): 32 from the device's secure random source. */
export const PAIRING_SECRET_BYTES = 32;

/**
 * The pairing secret a device made, as it keeps it and sends it in its claim:
 * its 32 random bytes as base64url, 43 characters. Throws on any other count.
 */
export function pairingSecretOf(random: Uint8Array): string {
  if (random.length !== PAIRING_SECRET_BYTES) throw new Error(`a pairing secret is ${String(PAIRING_SECRET_BYTES)} random bytes, not ${String(random.length)}`);
  return toBase64url(random);
}

function pairingHash(secret: string): Uint8Array | null {
  const bytes = fromBase64url(secret);
  return bytes?.length === PAIRING_SECRET_BYTES && toBase64url(bytes) === secret ? sha256(bytes) : null;
}

/**
 * A pairing QR's text (station-sync.md 2): `MKP1:` and base64url(sha256(secret)),
 * 48 characters with no group, station or address. The device shows it; a
 * photo of it binds and claims nothing, since a claim needs the secret.
 */
export function pairingCodeText(secret: string): string {
  const hash = pairingHash(secret);
  if (hash === null) throw new Error('not a pairing secret: 43 base64url characters of 32 random bytes');
  return `${PAIRING_CODE_PREFIX}${toBase64url(hash)}`;
}

/** The claim hash of the secret a claim sends: what the cloud finds the bind by, the same hex readPairingCode reads off its QR. Null for a text that is no pairing secret. */
export function claimHashOf(secret: string): string | null {
  const hash = pairingHash(secret);
  return hash === null ? null : bytesToHex(hash);
}

const HexHash = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * What a device sends to claim its binding, `POST /api/station/claim`
 * (station-sync.md 2.4): its pairing secret, the hash of the login it made
 * (stationLoginHash), and how far it holds the stream of its previous series
 * and which series it holds (`take series`), each absent when it holds none.
 * It names no group and no station: the cloud finds the bind by the secret.
 */
export const ClaimRequest = z.object({
  secret: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  loginHash: HexHash,
  holdsPrevious: z.union([Sequence, z.literal(0)]).optional(),
  holdsSeries: Series.optional(),
});
export type ClaimRequest = z.infer<typeof ClaimRequest>;

const TestEpochOf = z.custom<TestEpoch>((value) => typeof value === 'number' && Number.isInteger(value) && value > 0, 'a test epoch is a whole number above 0');

const StationOfBinding = {
  groupId: GroupId,
  stationId: StationId,
  stationName: z.string().min(1),
  stationCode: z.string().regex(STATION_CODE_PATTERN).nullable(),
  series: Series,
  market: z.enum(MARKET_CODES),
};

/**
 * The binding a claim answers once a manager's scan bound the device's hash:
 * the station as the command center set it (its name, kind and receipt
 * letters, null for a station that prints none), the series its claim took,
 * and where it is. A kiosk or KDS is at an outlet: its name, trading, market
 * and reporting hour. A stock station (`kind` stock) is at one stock
 * location: its id and name, and no reporting hour. Read through this, never
 * cast.
 */
export const ClaimedBinding = z.union([
  z.object({
    ...StationOfBinding,
    kind: z.enum(STATION_KINDS).exclude(['stock']),
    outletId: OutletId,
    outletName: z.string().min(1),
    trading: z.discriminatedUnion('mode', [z.object({ mode: z.literal('live') }), z.object({ mode: z.literal('test'), epoch: TestEpochOf })]),
    reportingHour: z.number().int().min(0).max(23),
  }),
  z.object({ ...StationOfBinding, kind: z.literal('stock'), stockLocationId: StockLocationId, stockLocationName: z.string().min(1) }),
]);
export type ClaimedBinding = z.infer<typeof ClaimedBinding>;

/**
 * The claim route's answer (station-sync.md 2.4): `waiting` while no scan
 * holds the hash (the same as for a hash nobody made, so a guess learns
 * nothing); `bound` with the binding once a scan in the last 15 minutes did,
 * the secret then spent; `pairing QR not valid` for a hash taken already or bound
 * too long ago (the device shows a new QR); `too many tries` past the
 * address's limit, with when to ask again.
 */
export const ClaimAnswer = z.discriminatedUnion('claim', [
  z.object({ claim: z.literal('waiting') }),
  z.object({ claim: z.literal('bound'), binding: ClaimedBinding }),
  z.object({ claim: z.literal('pairing QR not valid') }),
  z.object({ claim: z.literal('too many tries'), retryAfterSeconds: z.number().int().positive() }),
]);
export type ClaimAnswer = z.infer<typeof ClaimAnswer>;

/** How long after a manager's scan a device may claim it (station-sync.md 2.4). */
export const CLAIM_WINDOW_MS = 15 * 60_000;

/**
 * Where the claim route finds a device's binding (station-sync.md 2.4):
 * declared by the one feature that binds stations.
 */
export interface StationPairingJoin {
  /** The `acrossGroups` projection of scanned pairing QRs, keyed by the hash a QR shows. */
  readonly holders: AnyProjection;
  /** A holder row's group, station, the series its scan started, when it was scanned, and whether a device took it or its series passed. */
  holderOf(row: object): { readonly groupId: GroupId; readonly stationId: StationId; readonly series: Series; readonly boundAt: Instant; readonly taken: boolean };
  /** `{ stationId, series, loginHash, holdsPrevious?, holdsSeries?, uploadedSeries? }`, by the system: the device takes the series. */
  readonly take: AnyCommandKind;
  /** The event `take` emits when the device took its series; any other outcome leaves it to show a new pairing QR. */
  readonly taken: AnyEventKind;
  /** The binding the device is answered, read from its group's rows with `read`; undefined when a row it needs is missing. `stockLocationName` is the name of a stock location, read from the feature that keeps them. */
  bindingOf(
    groupId: GroupId,
    stationId: StationId,
    read: (projection: AnyProjection, key: string) => Promise<object | undefined>,
    stockLocationName: (stockLocationId: string) => Promise<string | undefined>,
  ): Promise<ClaimedBinding | undefined>;
}

/** Where a stock location's name is read: declared by the one feature that keeps stock locations. */
export interface StockLocationNamesJoin {
  readonly projection: AnyProjection;
  nameOf(row: object): string;
}
