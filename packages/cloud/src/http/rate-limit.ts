import { isIPv6 } from 'node:net';
import type { Context, Hono } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { cliName, type Instant, type RateLimit, type Registry } from '@makan/contracts';
import type { RateLimitCounters } from '../store/store.ts';
import { CLIENT_ERRORS_PATH } from './client-errors.ts';
import { envelopeOf } from './envelope.ts';

/** Sign-in, per address: a flood stop only, since a venue's staff share one address; guessing is counted per account (auth/staff-accounts.ts, ATTEMPTS_FROM_AN_ADDRESS and ATTEMPTS_FOR_AN_ACCOUNT). */
const SIGN_IN: RateLimit = { max: 100, windowMs: 15 * 60_000 };
/** Page errors a browser reports (http/client-errors.ts): a page sends a few at most, so this stops a flood, not a crowd's real errors. */
const CLIENT_ERRORS: RateLimit = { max: 60, windowMs: 10 * 60_000 };
const STAFF_ACCOUNTS: RateLimit = { max: 120, windowMs: 10 * 60_000 };
/** Station pulls (http/station-sync.ts), per address: an outlet's kiosks share one, each pulling every 30 s and at once while `more`; this stops a flood, never an outlet's kiosks catching up. */
const STATION_SYNC: RateLimit = { max: 600, windowMs: 60_000 };
const STATION_CLAIM: RateLimit = { max: 1200, windowMs: 10 * 60_000 };

const KNOWN_CALLER_SHARE = 10;

/**
 * Who in front of the cloud appends to `X-Forwarded-For`: `hops`, how many
 * proxies the request always passes (Cloud Run's front end: 1), and
 * `addresses`, the proxies' own addresses that may stand after the client's
 * on some paths only (the load balancer of a group's own host appends the
 * client, then itself).
 */
export interface ProxyTrust {
  readonly hops: number;
  readonly addresses: ReadonlySet<string>;
}

/**
 * The client's address. With `hops` 0 the socket's peer; behind trusted
 * proxies, the `X-Forwarded-For` entries from the right that are a trusted
 * proxy's own address are dropped, then the `hops`th entry from the right is
 * the client (each proxy appends the address it saw), so a client cannot pick
 * its own key by sending the header. `unknown` when neither is there (an
 * in-process request).
 */
export function clientAddress(c: Context, trust: ProxyTrust): string {
  if (trust.hops > 0) {
    const forwarded = (c.req.header('x-forwarded-for') ?? '').split(',').map((part) => part.trim()).filter((part) => part !== '');
    for (let last = forwarded.at(-1); last !== undefined && trust.addresses.has(last); last = forwarded.at(-1)) forwarded.pop();
    const entry = forwarded[forwarded.length - trust.hops];
    if (entry !== undefined) return entry;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

function ipv6GroupsOf(address: string): readonly number[] | null {
  const bare = address.replace(/%.*$/, '');
  if (!isIPv6(bare)) return null;
  const [head = '', tail] = bare.toLowerCase().split('::');
  const groupsOf = (part: string) =>
    part === ''
      ? []
      : part.split(':').flatMap((group) => {
          if (!group.includes('.')) return [Number.parseInt(group, 16)];
          const [a = 0, b = 0, c = 0, d = 0] = group.split('.').map(Number);
          return [a * 256 + b, c * 256 + d];
        });
  const front = groupsOf(head);
  const back = tail === undefined ? [] : groupsOf(tail);
  return [...front, ...Array<number>(8 - front.length - back.length).fill(0), ...back];
}

const isMapped = (groups: readonly number[]) => groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
const prefixOf = (groups: readonly number[], hextets: number) => `${groups.slice(0, hextets).map((group) => group.toString(16)).join(':')}::/${String(hextets * 16)}`;

function limitKeyOf(address: string): string {
  const groups = ipv6GroupsOf(address);
  if (groups === null) return address;
  if (isMapped(groups)) {
    const [hi = 0, lo = 0] = groups.slice(6);
    return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
  }
  return prefixOf(groups, 4);
}

function siteKeyOf(address: string): string | null {
  const groups = ipv6GroupsOf(address);
  return groups === null || isMapped(groups) ? null : prefixOf(groups, 3);
}

const DAY_MS = 24 * 60 * 60_000;

function addressCounts(route: string, address: string, limit: RateLimit): readonly (readonly [string, string, RateLimit])[] {
  const site = siteKeyOf(address);
  return [
    [route, limitKeyOf(address), limit],
    ...(limit.perDay === undefined ? [] : [[`${route}#day`, limitKeyOf(address), { max: limit.perDay, windowMs: DAY_MS }] as const]),
    ...(site === null ? [] : [[`${route}#site`, site, { max: limit.max * KNOWN_CALLER_SHARE, windowMs: limit.windowMs }] as const]),
    ...(site === null || limit.perDay === undefined ? [] : [[`${route}#site-day`, site, { max: limit.perDay * KNOWN_CALLER_SHARE, windowMs: DAY_MS }] as const]),
  ];
}

/** A limited route: its methods and path, the envelope's feature and op for a refusal, its limit, and whether a known caller is counted on itself (a customer's command, which staff may issue for a guest at the counter). */
export interface LimitedRoute {
  readonly methods: readonly ('GET' | 'POST')[];
  readonly path: string;
  readonly feature: string;
  readonly op: string;
  readonly limit: RateLimit;
  readonly byCaller?: true;
}

/**
 * `GET /api/address`: the caller's own address as the limits key it, and the
 * `X-Forwarded-For` it arrived with, so a deploy can check both against the
 * caller's public address on every host. It answers only the caller about
 * their own request, and stores nothing; no cache keeps it.
 */
export function mountAddressRoute(app: Hono, trust: ProxyTrust): void {
  app.get('/api/address', (c) => {
    c.header('cache-control', 'private, no-store');
    return c.json({ address: clientAddress(c, trust), forwardedFor: c.req.header('x-forwarded-for') ?? null });
  });
}

/**
 * The limited routes, keyed `<feature>/<command>` (`<feature>/show/<projection>`
 * for a read by key, `auth/sign-in`, `auth/staff-accounts` and `client/errors` for the shell's own routes), each with its limit: the manifest's, or the override.
 * `scale` multiplies every default's max: the e2e server, where every journey
 * of a run comes from one address, runs them at the limits' shape, not their size.
 * An override key that names no limited route is refused, so a typo cannot
 * silently leave a route at its default.
 */
export function limitedRoutes(registry: Registry, overrides: Readonly<Record<string, RateLimit>> = {}, scale = 1): ReadonlyMap<string, LimitedRoute> {
  const routes = new Map<string, LimitedRoute>();
  const scaled = (limit: RateLimit): RateLimit => ({ ...limit, max: limit.max * scale, ...(limit.perDay !== undefined && { perDay: limit.perDay * scale }) });
  for (const feature of registry.features) {
    for (const [kind, entry] of Object.entries(feature.commands)) {
      const op = cliName(kind);
      if (entry.publicLimit !== undefined) routes.set(`${feature.name}/${op}`, { methods: ['POST'], path: `/api/g/:groupId/${feature.name}/${op}`, feature: feature.name, op, limit: scaled(entry.publicLimit), byCaller: true });
    }
    for (const projection of feature.projections) {
      if (projection.publicByKey === undefined) continue;
      // A read is a GET or a POST (http/queries.ts): both count against the one window.
      routes.set(`${feature.name}/show/${projection.name}`, { methods: ['GET', 'POST'], path: `/api/g/:groupId/${feature.name}/show/${projection.name}`, feature: feature.name, op: `show ${projection.name}`, limit: scaled(projection.publicByKey.limit) });
    }
  }
  routes.set('auth/sign-in', { methods: ['POST'], path: '/api/auth/sign-in', feature: 'auth', op: 'sign-in', limit: scaled(SIGN_IN) });
  routes.set('auth/staff-accounts', { methods: ['GET'], path: '/api/g/:groupId/staff-accounts', feature: 'auth', op: 'staff-accounts', limit: scaled(STAFF_ACCOUNTS) });
  routes.set('station/sync', { methods: ['POST'], path: '/api/g/:groupId/station/sync', feature: 'station', op: 'sync', limit: scaled(STATION_SYNC) });
  routes.set('station/claim', { methods: ['POST'], path: '/api/station/claim', feature: 'station', op: 'claim', limit: scaled(STATION_CLAIM) });
  routes.set('client/errors', { methods: ['POST'], path: CLIENT_ERRORS_PATH, feature: 'client', op: 'errors', limit: scaled(CLIENT_ERRORS) });
  for (const [key, limit] of Object.entries(overrides)) {
    const route = routes.get(key);
    if (route === undefined) throw new Error(`rateLimits: '${key}' is not a limited route; limited routes: ${[...routes.keys()].join(', ')}`);
    routes.set(key, { ...route, limit });
  }
  return routes;
}

/**
 * Mount the limits before the routes they guard. A limited request answers 429 with `Retry-After` and the CLI envelope.
 *
 * Per-IP limits on the public routes: every command whose manifest entry
 * declares a `publicLimit` (a customer may issue it), every projection read
 * by key (`publicByKey`, its `limit`), staff sign-in, and page error reports. A
 * feature's per-phone limit on codes is its decider's (`too many codes`);
 * this one stops a single address from walking many phones or guessing
 * passwords. Fixed window per (route, address), counted in Postgres
 * (store `rateLimits`), so every cloud instance behind the load balancer
 * counts the same window.
 *
 * Limits are per address (an IPv6 one by its /64, limitKeyOf, and its /48
 * as well at KNOWN_CALLER_SHARE times the limits, siteKeyOf), never per
 * phone or membership, so they answer members and strangers alike. A
 * request from a known caller of the group (a staff session, or a bound
 * station) is counted on that caller instead, at KNOWN_CALLER_SHARE times an
 * address's limit: staff signing guests up at the counter share the venue's
 * address with the guests, and must not spend the guests' count.
 */
export function mountRateLimits(
  app: Hono,
  options: {
    readonly routes: ReadonlyMap<string, LimitedRoute>;
    readonly trust: ProxyTrust;
    readonly counters: RateLimitCounters;
    readonly clock: () => Instant;
    /** Called once per request turned away, with its route (`crm/start-sign-up`): counted per route and hour, never a row each (R-022). */
    readonly onLimited?: (route: string) => Promise<void>;
    /** The known caller of a customer's command route (`staff:<id>`, `station:<id>`), or null for anyone else: a known caller is counted on itself, at KNOWN_CALLER_SHARE times the limit. */
    readonly knownCallerOf?: (request: Request, groupId: string) => Promise<string | null>;
  },
): void {
  for (const [key, { methods, path, feature, op, limit, byCaller }] of options.routes) {
    app.on([...methods], path, async (c, next) => {
      const groupId = c.req.param('groupId');
      const caller = byCaller !== true || groupId === undefined || options.knownCallerOf === undefined ? null : await options.knownCallerOf(c.req.raw, groupId);
      const counts = caller === null ? addressCounts(key, clientAddress(c, options.trust), limit) : [[key, caller, { max: limit.max * KNOWN_CALLER_SHARE, windowMs: limit.windowMs }] as const];
      let verdict: Awaited<ReturnType<RateLimitCounters['hit']>> = { ok: true };
      for (const [counter, by, held] of counts) {
        verdict = await options.counters.hit(counter, by, held, options.clock());
        if (!verdict.ok) break;
      }
      if (verdict.ok) {
        await next();
        return;
      }
      await options.onLimited?.(key);
      const { envelope, status } = envelopeOf({ outcome: 'rate limited', retryAfterSeconds: verdict.retryAfterSeconds }, { target: { kind: 'cloud' }, feature, op });
      c.header('retry-after', String(verdict.retryAfterSeconds));
      return c.json(envelope, status);
    });
  }
}
