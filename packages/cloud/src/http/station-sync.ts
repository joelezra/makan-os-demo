import { createHash } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import { GroupId, type Actor, type ActorRole, type Instant, type OutletId, type Registry, type Sequence, type StationId, type StoredEvent } from '@makan/contracts';
import type { Authenticate } from '../auth/actor.ts';
import { STATION_HEADER } from '../auth/actor.ts';
import { MAX_ISSUES } from '../runtime/group-runtime.ts';
import type { Store } from '../store/store.ts';

/** The most down events one answer carries; a station with more waiting asks again at once (`more`). */
export const MOST_PER_PULL = 500;
/** How many events of the group stream one read takes while it looks for down events. */
const PAGE = 1_000;
/** How many pages one answer reads before it answers `more`, so one pull never reads a whole long stream. */
const PAGES_PER_PULL = 20;

/** What a station asks (fnb-pos docs/spec/station-sync.md 1.3): the events after its cursor, of the kinds it reads, each up to the version it reads, for its outlet. */
export interface PullAsked {
  readonly after: Sequence | 0;
  /** Each down kind the app folds, with the highest version it reads. */
  readonly reads: Readonly<Record<string, number>>;
  /** The station's outlet, read from the cloud's own station row, never from the request; null for a station with no outlet (a stock station), which gets only what goes to every station. */
  readonly outletId: OutletId | null;
}

export interface PullAnswer {
  readonly events: readonly StoredEvent[];
  /** The station's copy holds every down event for its outlet with sequence `through` or less once it holds these. */
  readonly through: Sequence | 0;
  /** True when the cloud stopped early: ask again at once. */
  readonly more: boolean;
  /** The first down event the app cannot read (a newer version than it reads): `through` stops just before it. */
  readonly blocked: { readonly kind: string; readonly version: number; readonly at: Sequence } | null;
}

export interface PullDeps {
  readonly registry: Registry;
  /**
   * The group's stream in sequence order after a sequence, at most `limit`.
   * Appends to a group stream hold its head row's lock until they commit
   * (pg-store), so what a read sees is always a prefix of the stream: reading
   * on from the last event seen never skips one that commits later.
   */
  readStream(after: Sequence | 0, limit: number): Promise<readonly StoredEvent[]>;
  /** The most down events one answer carries (MOST_PER_PULL). */
  readonly most?: number;
}

/**
 * The down events of the station's outlet after `after`, in sequence order:
 * only the kinds it reads, stopping before one at a newer version than it
 * reads, at most `most` of them, and `through` as far as the cloud read.
 */
export async function answerPull(deps: PullDeps, asked: PullAsked): Promise<PullAnswer> {
  const most = deps.most ?? MOST_PER_PULL;
  const events: StoredEvent[] = [];
  let through: Sequence | 0 = asked.after;
  for (let page = 0; page < PAGES_PER_PULL; page += 1) {
    const read = await deps.readStream(through, PAGE);
    for (const event of read) {
      const version = asked.reads[event.kind];
      if (version !== undefined && deps.registry.goesDown(event, asked.outletId)) {
        if (event.kindVersion > version) return { events, through, more: false, blocked: { kind: event.kind, version: event.kindVersion, at: event.sequence } };
        events.push(event);
      }
      through = event.sequence;
      if (events.length >= most) return { events, through, more: true, blocked: null };
    }
    if (read.length < PAGE) return { events, through, more: false, blocked: null };
  }
  return { events, through, more: true, blocked: null };
}

/**
 * The down set the cloud answers from: it changes when a feature sends down
 * another kind or changes a kind's filter, and the station then builds a new
 * copy from the start (station-sync.md 1.3). A purge of down events will move
 * it too, when purge reaches live groups.
 */
export function downSetVersion(registry: Registry): string {
  const lines = registry
    .downKinds()
    .map((sent) => `${sent.event.kind} ${sent.event.traits.scope} ${sent.outletOf === undefined ? 'all' : 'one outlet'}`)
    .sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);
}

/** The station a login belongs to in a group, and the outlet the cloud's own station row binds it to (null for a station with no outlet, a stock station); null for none. */
export type StationAt = (groupId: GroupId, login: string) => Promise<{ readonly stationId: StationId; readonly outletId: OutletId | null } | null>;

const PullWire = z.object({
  after: z.number().int().min(0),
  /** The copy key the station holds (station-sync.md 1.3); the answer names the cloud's, and a station holding another builds a new copy. */
  copy: z.string().max(200),
  reads: z.record(z.string().max(100), z.number().int().positive()),
});

/** The one body a refused pull carries: the station acts only on this, never on a bare 401 or 403 from a proxy (station-sync.md 1.4). */
const UNKNOWN = { station: 'unknown' } as const;

/**
 * POST /api/g/:groupId/station/sync   header `Station: <login>`
 * body { after, copy, reads }  ->  { copy, through, events, more, blocked, binding, storeRestoreNumber }
 *
 * A station alone: a request that also carries a staff or member credential
 * is refused. The outlet comes from the cloud's own station row. 401 with
 * `{ station: 'unknown' }` for no login, an unknown one, or one of another
 * group; 400 for a body that is not a pull.
 */
export interface StationSyncDeps {
  readonly registry: Registry;
  readonly store: Pick<Store, 'readStream' | 'stationSync' | 'storeRestoreNumber'>;
  readonly stationAt: StationAt;
  /** Every station bound in a group, with its outlet, by station id. */
  readonly stationsIn: (groupId: GroupId) => Promise<readonly { readonly stationId: StationId; readonly outletId: OutletId | null }[]>;
  readonly authenticate: Authenticate;
  readonly clock: () => Instant;
}

const ROLES_EVERY_INSTALLED_STATION_PARSES: ReadonlySet<ActorRole> = new Set<ActorRole>(['owner', 'outlet-manager', 'manager', 'cashier']);

/** A pulled event as every installed station parses it (R-036): a staff actor keeps its role only when every station build knows it; the cloud's log keeps the true role. */
export function asEveryStationReads(event: StoredEvent): Omit<StoredEvent, 'actor'> & { readonly actor: Actor | Omit<Extract<Actor, { kind: 'staff' }>, 'role'> } {
  const actor = event.actor;
  if (actor.kind !== 'staff' || ROLES_EVERY_INSTALLED_STATION_PARSES.has(actor.role)) return event;
  return { ...event, actor: { kind: 'staff', staffId: actor.staffId } };
}

/** What the command center shows for a station (station-sync.md 5): it never pulled, it holds its outlet's latest, it is behind, or its app cannot read what the cloud holds. */
export type StationSyncState = 'never synced' | 'latest' | 'outdated' | 'update app';

export function mountStationSyncRoute(app: Hono, deps: StationSyncDeps): void {
  const copy = downSetVersion(deps.registry);
  app.post('/api/g/:groupId/station/sync', async (c) => {
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    const login = c.req.header(STATION_HEADER)?.trim();
    const alone = c.req.header('authorization') === undefined && c.req.header('cookie') === undefined;
    const station = groupId.success && login !== undefined && login !== '' && alone ? await deps.stationAt(groupId.data, login) : null;
    if (!groupId.success || station === null) return c.json(UNKNOWN, 401);
    const parsed = PullWire.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ issues: parsed.error.issues.slice(0, MAX_ISSUES).map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })) }, 400);
    const answer = await answerPull(
      { registry: deps.registry, readStream: (after, limit) => deps.store.readStream(groupId.data, after, limit) },
      { after: parsed.data.after as Sequence | 0, reads: parsed.data.reads, outletId: station.outletId },
    );
    await deps.store.stationSync.seen(groupId.data, { stationId: station.stationId, pulledAt: deps.clock(), through: answer.through, blocked: answer.blocked });
    return c.json({ copy, ...answer, events: answer.events.map(asEveryStationReads), binding: { stationId: station.stationId, outletId: station.outletId }, storeRestoreNumber: await deps.store.storeRestoreNumber() });
  });

  /**
   * GET /api/g/:groupId/station/sync-status   staff of the group only
   * -> { stations: [{ stationId, outletId, state, lastPulledAt }] }, by station id.
   * Latest: no down event for the station's outlet past what its last pull read.
   */
  const reads = deps.registry.downReads();
  app.get('/api/g/:groupId/station/sync-status', async (c) => {
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    if (!groupId.success) return c.json({ refused: 'unknown group' }, 404);
    const caller = await deps.authenticate(c.req.raw, groupId.data);
    if ('refused' in caller || caller.actor.kind === 'customer') return c.json({ refused: 'sign in' }, 401);
    if (caller.actor.kind !== 'staff') return c.json({ refused: 'staff only' }, 403);
    const pulls = new Map((await deps.store.stationSync.all(groupId.data)).map((pull) => [pull.stationId, pull]));
    const stations = await Promise.all(
      [...(await deps.stationsIn(groupId.data))]
        .sort((a, b) => (a.stationId < b.stationId ? -1 : a.stationId > b.stationId ? 1 : 0))
        .map(async ({ stationId, outletId }) => {
          const pull = pulls.get(stationId);
          if (pull === undefined) return { stationId, outletId, state: 'never synced' as StationSyncState, lastPulledAt: null };
          if (pull.blocked !== null) return { stationId, outletId, state: 'update app' as StationSyncState, lastPulledAt: pull.pulledAt };
          const behind = await answerPull({ registry: deps.registry, readStream: (after, limit) => deps.store.readStream(groupId.data, after, limit), most: 1 }, { after: pull.through, reads, outletId });
          return { stationId, outletId, state: (behind.more || behind.events.length > 0 ? 'outdated' : 'latest') as StationSyncState, lastPulledAt: pull.pulledAt };
        }),
    );
    return c.json({ stations });
  });
}
