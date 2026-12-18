import type { Context, Hono } from 'hono';
import { routePath } from 'hono/route';
import { STAFF_COOKIE, cookieValue } from '../auth/actor.ts';

/**
 * The CSRF guard for the staff session cookie. SameSite=Strict keeps other
 * sites' pages from sending it, but every kampongmalamy.com subdomain is the
 * same site, so a page on member.kampongmalamy.com, or any other subdomain,
 * would get the owner's cookie sent with its POST to admin.kampongmalamy.com.
 *
 * So a request that carries the cookie and is not a GET, HEAD or OPTIONS
 * must be from this origin and carry a content type a page on another
 * origin cannot send without a CORS preflight, which the cloud never
 * answers; else it is answered 403 before any route reads it:
 *
 *   from this origin   `Sec-Fetch-Site: same-origin` when the browser sends
 *                      it; else an Origin whose host is the request's host;
 *                      a request with neither is no browser's (a script that
 *                      holds the cookie), which no page can make
 *   its content type   none of text/plain, application/x-www-form-urlencoded
 *                      and multipart/form-data, and not missing: the command
 *                      center sends JSON, and a medium's own type for an upload
 *
 * Sign-in and sign-out meet the origin rule alone, cookie or not. Sign-in
 * reads no cookie, but a sibling's page that signs this browser in to the
 * attacker's account would have staff type members' details into it. A
 * command center tab loaded before this guard signs out with no content
 * type, and a refusal there would show the sign-in page while the cookie
 * lives on, which on an outlet's shared laptop is the next person's session.
 *
 * Any other request without the cookie is not checked: the public pages, a
 * member's pass, a station and `pos --cloud`'s Bearer token act as no session
 * a forged request could borrow. Mounted before every route; each refusal is
 * handed to `report` with its route pattern and reason, never a value the
 * request carries.
 */
export function mountCrossSiteGuard(app: Hono, report: (refusal: CrossSiteRefusal) => void): void {
  app.use('*', async (c: Context, next) => {
    const reason = refusalOf(c.req.raw, c.req.path);
    if (reason === null) return next();
    report({ method: c.req.method, route: routePath(c, -1), reason });
    return c.json({ refused: 'cross-site request' }, 403);
  });
}

export interface CrossSiteRefusal {
  readonly method: string;
  /** The pattern of the route it was for (`/api/g/:groupId/:feature/:command`), not its path. */
  readonly route: string;
  readonly reason: 'not this origin' | 'no preflight content type';
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const SESSION_ROUTES = new Set(['/api/auth/sign-in', '/api/auth/sign-out']);

/** The CORS-safelisted content types (Fetch standard): a page on any origin sends these without asking first. */
const SIMPLE_TYPES = new Set(['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']);

function refusalOf(request: Request, path: string): CrossSiteRefusal['reason'] | null {
  if (SAFE_METHODS.has(request.method)) return null;
  const sessionRoute = SESSION_ROUTES.has(path);
  if (!sessionRoute && cookieValue(request.headers.get('cookie'), STAFF_COOKIE) === undefined) return null;
  if (!fromThisOrigin(request)) return 'not this origin';
  if (!sessionRoute && !needsPreflight(request.headers.get('content-type'))) return 'no preflight content type';
  return null;
}

function fromThisOrigin(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin';
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  return URL.canParse(origin) && new URL(origin).host === new URL(request.url).host;
}

function needsPreflight(contentType: string | null): boolean {
  const type = contentType?.split(';')[0]?.trim().toLowerCase();
  return type !== undefined && type !== '' && !SIMPLE_TYPES.has(type);
}
