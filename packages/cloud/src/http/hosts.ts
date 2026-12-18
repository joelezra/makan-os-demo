import type { Hono } from 'hono';
import type { GroupId } from '@makan/contracts';
import { STAFF_COOKIE, cookieValue } from '../auth/actor.ts';
import { CLIENT_ERRORS_PATH } from './client-errors.ts';

/**
 * A group's own hosts (organisation `add host`): one deployment serves every
 * group, and a request's Host header says whose customer pages it is for.
 *
 *   a host held by a group     that group's customer pages and nothing else:
 *                              `/api/g/<its id>/...` as a customer or a member
 *                              (no `Bearer` or `Ops` credential, no staff
 *                              session cookie, no staff sign-in), its pages,
 *                              `/api/host`, `/api/client-errors` (a page
 *                              error report); any other group's id, in the API
 *                              or a page's path, is 404;
 *                              `/api/auth/session` answers signed out
 *   a product host             everything, as before (staff, the API, the CLI)
 *   any other host             404, once `productHosts` names the product's;
 *                              while it names none, every host but a held one
 *                              is a product host (a cloud before its own
 *                              domain, local runs, tests)
 *
 * `/api/health` answers on every host, for the load balancer's check, and
 * `/api/address` too, the caller's own address (http/rate-limit.ts).
 * `GET /api/host` tells the command center which group the host it opened on
 * is, `{ groupId }`, or `{ groupId: null }` on a product host: it then opens
 * `/join` as `/join/<groupId>` (kit/routes.tsx). Mounted before every route.
 *
 * Every request asks which group holds its host, so buildCloud answers from
 * `cachedGroupOf`: a host added or removed takes effect within its 30 s on
 * every instance, the one that ran the command included.
 */
export interface HostRouting {
  /** The group holding the host, or null (the feature declaring `hostDirectory`). */
  groupOf(host: string): Promise<GroupId | null>;
  /** Lower-case hostnames of the product (PRODUCT_HOSTS); undefined while it names none. */
  readonly productHosts?: ReadonlySet<string>;
}

/** How long a host's holder, or that none holds it, is kept in-process before host-holders is read again. */
export const HOST_CACHE_MS = 30_000;
const HOST_CACHE_SIZE = 1_000;

/** `groupOf` remembered per host for `HOST_CACHE_MS` (`now` in milliseconds), at most `HOST_CACHE_SIZE` hosts, the oldest dropped first. */
export function cachedGroupOf(groupOf: HostRouting['groupOf'], now: () => number): HostRouting['groupOf'] {
  const cache = new Map<string, { readonly groupId: GroupId | null; readonly until: number }>();
  return async (host) => {
    const held = cache.get(host);
    if (held !== undefined && held.until > now()) return held.groupId;
    const groupId = await groupOf(host);
    cache.delete(host);
    if (cache.size >= HOST_CACHE_SIZE) cache.delete(cache.keys().next().value as string);
    cache.set(host, { groupId, until: now() + HOST_CACHE_MS });
    return groupId;
  };
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function mountHostRouting(app: Hono, routing: HostRouting): void {
  app.use('*', async (c, next) => {
    if (c.req.path === '/api/health' || c.req.path === '/api/address') return next();
    const host = new URL(c.req.url).hostname.toLowerCase();
    const product = routing.productHosts?.has(host) === true;
    const groupId = product ? null : await routing.groupOf(host);
    if (groupId === null) {
      if (!product && routing.productHosts !== undefined) return c.json({ error: 'unknown host' }, 404);
      if (c.req.path === '/api/host') return c.json({ groupId: null });
      return next();
    }
    if (c.req.path === '/api/host') return c.json({ groupId });
    if (c.req.path === '/api/auth/session') return c.json({ refused: 'not signed in' }, 401);
    if (!onHost(c.req.path, c.req.header('authorization'), c.req.header('cookie'), groupId)) return c.json({ error: 'not on this host' }, 404);
    return next();
  });
}

function onHost(path: string, authorization: string | undefined, cookie: string | undefined, groupId: GroupId): boolean {
  if (path.startsWith('/__emulator/') || path.startsWith('/api/auth/')) return false;
  if (authorization !== undefined && !/^Pass\s/i.test(authorization)) return false;
  if (cookieValue(cookie ?? null, STAFF_COOKIE) !== undefined) return false;
  if (path === CLIENT_ERRORS_PATH) return true;
  if (path.startsWith('/api/')) return path.startsWith(`/api/g/${groupId}/`);
  return (path.match(UUID) ?? []).every((id) => id.toLowerCase() === groupId);
}
