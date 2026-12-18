import { z } from 'zod';
import { ClaimAnswer, GroupId, OutletId, Sequence, StationId, StoredEventWire, cliName, defineAdapters, realAdapter, type ClaimRequest, type StoredEvent } from '@makan/contracts';
import type { Delivery } from '@makan/contracts';
import { cloudLink, type ClaimResult, type CloudCommandResult, type CloudLinkAdapter, type CloudShowResult, type PhotoRef, type PullResult } from '../port/index.ts';

/** How long a pull waits for the cloud before it counts as failed (station-sync.md 1.6). */
export const PULL_TIMEOUT_MS = 10_000;
/** How long a command (a member lookup) waits before the kiosk goes on without it (station-sync.md 4). */
export const COMMAND_TIMEOUT_MS = 4_000;
const CLAIM_TIMEOUT_MS = 10_000;

export interface HttpsCloudLinkOptions {
  /** The one cloud host this app build talks to, https only; never taken from a scan or the network (station-sync.md 1.1). */
  readonly origin: string;
  readonly groupId: GroupId;
  /** The station login the kiosk made at its claim; sent in the Station header, never logged. */
  readonly login: string;
  /** The runtime's fetch; tests hand their own. */
  readonly fetch?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
  readonly commandTimeoutMs?: number;
  /** Where a fetched photo is kept for when the kiosk is offline: the device's own storage by default (keepOnDisk); tests hand their own. */
  readonly keep?: PhotoKeeper;
}

/** Keeps the photo at `url` under `name`, and answers where to draw it from; null when it could not be fetched now. A photo kept already is not fetched again. */
export type PhotoKeeper = (url: string, name: string) => Promise<{ readonly uri: string } | null>;

/** A media id as the cloud mints it (a uuid and a picture extension): the only names a kept photo takes, so none reaches outside the photo folder. */
const PHOTO_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

/**
 * The device's photo folder (expo-file-system): a photo is downloaded under a
 * temporary name and moved into place only once whole, so a cut download is
 * never taken for a kept photo.
 */
export const keepOnDisk: PhotoKeeper = async (url, name) => {
  const { Directory, File, Paths } = await import('expo-file-system');
  const folder = new Directory(Paths.document, 'photos');
  if (!folder.exists) folder.create({ intermediates: true });
  const kept = new File(folder, name);
  if (kept.exists) return { uri: kept.uri };
  const part = new File(folder, `${name}.part`);
  const fetched = await File.downloadFileAsync(url, part, { idempotent: true });
  await fetched.move(kept);
  return { uri: kept.uri };
};

/** The sync route's answer: what sync reads of it, branded, so a body that is not a pull is `failed` and never held. */
const Pulled = z.object({
  copy: z.string().min(1),
  events: z.array(StoredEventWire),
  through: z.union([Sequence, z.literal(0)]),
  more: z.boolean(),
  blocked: z.object({ kind: z.string().min(1), version: z.number().int().positive(), at: Sequence }).nullable(),
  binding: z.object({ stationId: StationId, outletId: OutletId.nullable() }),
  storeRestoreNumber: z.number().int().min(0).optional(),
});
const Refused = z.object({ station: z.enum(['unknown', 'replaced']) });
/** The command route's answer (the CLI envelope): only its result is read. */
const Shown = z.object({ result: z.object({ outcome: z.literal('rows'), rows: z.array(z.unknown()) }) });
/** The ingest route's typed answers (cloud src/http/ingest.ts): anything else is `unreachable`, so the kiosk keeps its sales and sends them again. */
const Held = z.object({ cursor: z.union([Sequence, z.literal(0)]), storeRestoreNumber: z.number().int().min(0).optional() });
const Clash = z.object({ refused: z.literal('sequence held by another event'), at: Sequence, cursor: z.union([Sequence, z.literal(0)]) });
const NotTaken = z.object({ refused: z.string().min(1) });
const NotSent = z.object({ issues: z.array(z.object({ path: z.string(), message: z.string() })).min(1) });
const SignedOut = z.object({ station: z.enum(['unknown', 'login expired']) });
const NotYours = z.object({ station: z.enum(['replaced', 'not its stream']) });

/** What the ingest route's answer means for the outbox (kit/delivery.ts): only the cloud's own typed body counts. */
function deliveryOf(status: number, body: unknown): Delivery {
  if (status === 200) {
    const held = Held.safeParse(body);
    return held.success ? { status: 'held', cursor: held.data.cursor, ...(held.data.storeRestoreNumber !== undefined && { storeRestoreNumber: held.data.storeRestoreNumber }) } : { status: 'unreachable', cause: 'the answer is not a cursor' };
  }
  if (status === 422) {
    const clash = Clash.safeParse(body);
    if (clash.success) return { status: 'conflict', at: clash.data.at, cursor: clash.data.cursor };
    const notTaken = NotTaken.safeParse(body);
    if (notTaken.success) return { status: 'refused', cause: notTaken.data.refused };
  }
  if (status === 400) {
    const notSent = NotSent.safeParse(body);
    if (notSent.success) return { status: 'refused', cause: notSent.data.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ') };
  }
  if (status === 401) {
    const signedOut = SignedOut.safeParse(body);
    if (signedOut.success) return signedOut.data.station === 'unknown' ? { status: 'unknown' } : { status: 'expired' };
  }
  if (status === 403) {
    const notYours = NotYours.safeParse(body);
    if (notYours.success) return notYours.data.station === 'replaced' ? { status: 'replaced' } : { status: 'not its stream' };
  }
  return { status: 'unreachable', cause: `the cloud answered ${String(status)} without its own body` };
}

const Answered = z.object({ result: z.discriminatedUnion('outcome', [z.object({ outcome: z.literal('accepted'), events: z.array(z.unknown()), minted: z.array(z.string()).optional() }), z.object({ outcome: z.literal('refused'), refusal: z.string() })]) });

/** Where a device claims, and how: what a device with no binding yet needs of its cloud. */
export interface HttpsClaimOptions {
  /** The one cloud host this app build talks to, https only (http on localhost). */
  readonly origin: string;
  /** The runtime's fetch; tests hand their own. */
  readonly fetch?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
}

function cloudOrigin(given: string): URL {
  const origin = new URL(given);
  if (origin.protocol !== 'https:' && origin.hostname !== 'localhost') throw new Error('the cloud link talks to its cloud over https only');
  return origin;
}

/**
 * A device's claim over HTTPS (station-sync.md 2.4): POST /api/station/claim
 * with no login, naming no group or station, so a device with no binding
 * claims before it has a link of its own. Only the route's typed answer
 * counts: a 200 that reads as one, or a 429 with its Retry-After (the
 * cloud's rate limit). Anything else, or no answer in time, is `failed`.
 */
export function httpsClaim(options: HttpsClaimOptions): (request: ClaimRequest) => Promise<ClaimResult> {
  const url = new URL('/api/station/claim', cloudOrigin(options.origin)).toString();
  const send = options.fetch ?? globalThis.fetch;
  const limit = options.timeoutMs ?? CLAIM_TIMEOUT_MS;
  return async (request) => {
    const timeout = new AbortController();
    const timer = setTimeout(() => {
      timeout.abort();
    }, limit);
    try {
      const response = await send(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request), signal: timeout.signal });
      if (response.status === 429) {
        const after = Number(response.headers.get('retry-after'));
        return Number.isInteger(after) && after > 0 ? { claim: 'too many tries', retryAfterSeconds: after } : { claim: 'failed', cause: '429 without a Retry-After' };
      }
      const answered = ClaimAnswer.safeParse(await response.json().catch(() => undefined));
      return response.status === 200 && answered.success ? answered.data : { claim: 'failed', cause: `the cloud answered ${String(response.status)}, not the claim's answer` };
    } catch (error) {
      return { claim: 'failed', cause: timeout.signal.aborted ? `no answer in ${String(limit)} ms` : error instanceof Error ? error.message : 'the request failed' };
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * The kiosk's HTTPS link to its cloud: POST /api/g/:groupId/station/sync with
 * the station login alone. Only the cloud's own typed body makes `unknown`
 * (401) or `replaced` (403); any other answer that is not a pull, a bare 401
 * or 403 from a proxy included, is `failed`, so the kiosk keeps selling.
 * An upload goes to POST /api/g/:groupId/station/ingest the same way, and
 * only the ingest route's typed answers are anything but `unreachable`. A
 * claim goes to the claim route without the login (httpsClaim).
 */
export function httpsCloudLink(options: HttpsCloudLinkOptions): CloudLinkAdapter {
  const origin = cloudOrigin(options.origin);
  const url = new URL(`/api/g/${options.groupId}/station/sync`, origin).toString();
  const ingestUrl = new URL(`/api/g/${options.groupId}/station/ingest`, origin).toString();
  const send = options.fetch ?? globalThis.fetch;
  const keep = options.keep ?? keepOnDisk;
  const claim = httpsClaim({ origin: options.origin, fetch: send, ...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }) });
  return {
    claim,
    async command(request): Promise<CloudCommandResult> {
      const timeout = new AbortController();
      const limit = options.commandTimeoutMs ?? COMMAND_TIMEOUT_MS;
      const timer = setTimeout(() => {
        timeout.abort();
      }, limit);
      try {
        const route = new URL(`/api/g/${options.groupId}/${encodeURIComponent(request.feature)}/${encodeURIComponent(cliName(request.kind))}`, origin).toString();
        const response = await send(route, { method: 'POST', headers: { 'content-type': 'application/json', station: options.login, 'command-id': request.commandId }, body: JSON.stringify(request.body), signal: timeout.signal });
        const answered = Answered.safeParse(await response.json().catch(() => undefined));
        if (!answered.success) return { outcome: 'failed', cause: `the cloud answered ${String(response.status)}, not the command's answer` };
        const { result } = answered.data;
        return result.outcome === 'accepted' ? { outcome: 'accepted', events: result.events as readonly StoredEvent[], ...(result.minted !== undefined && { minted: result.minted }) } : { outcome: 'refused', refusal: result.refusal };
      } catch (error) {
        return { outcome: 'failed', cause: timeout.signal.aborted ? `no answer in ${String(limit)} ms` : error instanceof Error ? error.message : 'the request failed' };
      } finally {
        clearTimeout(timer);
      }
    },
    async show(request): Promise<CloudShowResult> {
      const timeout = new AbortController();
      const limit = options.commandTimeoutMs ?? COMMAND_TIMEOUT_MS;
      const timer = setTimeout(() => {
        timeout.abort();
      }, limit);
      try {
        // A POST, so a query naming a member's scan stays out of the URL that access logs keep.
        const route = new URL(`/api/g/${options.groupId}/${encodeURIComponent(request.feature)}/show/${encodeURIComponent(request.projection)}`, origin).toString();
        const response = await send(route, { method: 'POST', headers: { 'content-type': 'application/json', station: options.login }, body: JSON.stringify(request.query), signal: timeout.signal });
        const shown = Shown.safeParse(await response.json().catch(() => undefined));
        if (!shown.success) return { outcome: 'failed', cause: `the cloud answered ${String(response.status)}, not rows` };
        return { outcome: 'rows', rows: shown.data.result.rows };
      } catch (error) {
        return { outcome: 'failed', cause: timeout.signal.aborted ? `no answer in ${String(limit)} ms` : error instanceof Error ? error.message : 'the request failed' };
      } finally {
        clearTimeout(timer);
      }
    },
    async photo(ref: PhotoRef) {
      if (!PHOTO_NAME.test(ref.mediaId)) return null;
      const url = new URL(`/api/g/${options.groupId}/${encodeURIComponent(ref.feature)}/media/${encodeURIComponent(ref.slot)}/${ref.mediaId}`, origin).toString();
      try {
        return await keep(url, ref.mediaId);
      } catch {
        return null;
      }
    },
    async upload(batch): Promise<Delivery> {
      const timeout = new AbortController();
      const limit = options.timeoutMs ?? PULL_TIMEOUT_MS;
      const timer = setTimeout(() => {
        timeout.abort();
      }, limit);
      try {
        // The wire takes no recorded time: the cloud records its own when the events land.
        const events = batch.events.map((event) => Object.fromEntries(Object.entries(event).filter(([field]) => field !== 'recordedTime')));
        const body = { streamId: batch.stream, after: batch.after, senderClock: batch.senderClock, unsent: batch.unsent, oldestUnsentAt: batch.oldestUnsentAt, events };
        const response = await send(ingestUrl, { method: 'POST', headers: { 'content-type': 'application/json', station: options.login }, body: JSON.stringify(body), signal: timeout.signal });
        return deliveryOf(response.status, await response.json().catch(() => undefined));
      } catch (error) {
        return { status: 'unreachable', cause: timeout.signal.aborted ? `no answer in ${String(limit)} ms` : error instanceof Error ? error.message : 'the request failed' };
      } finally {
        clearTimeout(timer);
      }
    },
    async pull(asked): Promise<PullResult> {
      const timeout = new AbortController();
      const timer = setTimeout(() => {
        timeout.abort();
      }, options.timeoutMs ?? PULL_TIMEOUT_MS);
      try {
        const response = await send(url, { method: 'POST', headers: { 'content-type': 'application/json', station: options.login }, body: JSON.stringify(asked), signal: timeout.signal });
        const body: unknown = await response.json().catch(() => undefined);
        if (response.status === 401 || response.status === 403) {
          const refused = Refused.safeParse(body);
          return refused.success ? { outcome: refused.data.station } : { outcome: 'failed', cause: `${String(response.status)} without the cloud's own body` };
        }
        if (!response.ok) return { outcome: 'failed', cause: `the cloud answered ${String(response.status)}` };
        const pulled = Pulled.safeParse(body);
        if (!pulled.success) return { outcome: 'failed', cause: 'the answer is not a pull' };
        const { storeRestoreNumber, ...answer } = pulled.data;
        return { outcome: 'answered', answer: { ...answer, events: answer.events as unknown as readonly StoredEvent[], ...(storeRestoreNumber !== undefined && { storeRestoreNumber }) } };
      } catch (error) {
        return { outcome: 'failed', cause: timeout.signal.aborted ? `no answer in ${String(options.timeoutMs ?? PULL_TIMEOUT_MS)} ms` : error instanceof Error ? error.message : 'the request failed' };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export const device = defineAdapters(cloudLink, {
  https: realAdapter({
    env: z.object({ STATION_CLOUD_ORIGIN: z.url(), STATION_GROUP: GroupId, STATION_LOGIN: z.string().min(32) }),
    build: (env) => httpsCloudLink({ origin: env.STATION_CLOUD_ORIGIN, groupId: env.STATION_GROUP, login: env.STATION_LOGIN }),
  }),
});
