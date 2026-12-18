import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hono, MiddlewareHandler } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { onAnyHost, type RouteDecl, type RouteEntry } from '@makan/contracts/client';

/**
 * The command center's built files (`packages/command-center/dist`), served
 * by the cloud itself, so the public page, the staff screens and the API
 * share one origin: the session cookie stays SameSite=Strict and no CORS is
 * needed. Mounted after every API route.
 *
 *   /assets/*            hashed by Vite: cached for a year, immutable; a miss is 404, and so is any *.map
 *   any other file       served as it is, revalidated
 *   an ordering site     site.html, revalidated: the customer ordering site's
 *   page's path          own entry, never the staff app's bundle. Its paths
 *                        are the `entry: 'site'` routes the build lists in
 *                        site-routes.json, matched as the pages match them
 *                        (`onAnyHost`): as declared, or without
 *                        `/:groupId` as on a group's own host
 *   a stock station      stock-station.html, revalidated, the same way: the
 *   app's path           `entry: 'stock-station'` routes, from
 *                        stock-station-routes.json
 *   any other GET        index.html, revalidated, so the app's own routes
 *                        (/sign-in and every feature's page) load
 *   /api/*, /__emulator/*  never answered here: a miss stays the API's 404
 *
 * The build writes a brotli and a gzip copy beside each text file
 * (vite.config.ts); a browser that accepts one gets it, compressed once at
 * build time rather than on every request.
 */
export function mountStatics(app: Hono, root: string): void {
  const cache = (value: string): MiddlewareHandler => async (c, next) => {
    await next();
    if (c.res.status === 200) c.res.headers.set('cache-control', value);
  };
  const notApi: MiddlewareHandler = async (c, next) => {
    if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/__emulator/')) return c.notFound();
    await next();
  };

  app.get('/assets/*', async (c, next) => (c.req.path.endsWith('.map') ? c.notFound() : next()));
  app.get('/assets/*', cache('public, max-age=31536000, immutable'), serveStatic({ root, precompressed: true }), (c) => c.notFound());
  const toEntry = (entry: RouteEntry): MiddlewareHandler => {
    const ofEntry = onAnyHost(entryRoutes(root, entry));
    const html = serveStatic({ root, path: `${entry}.html`, precompressed: true });
    return async (c, next) => (ofEntry(c.req.path) ? html(c, next) : next());
  };

  app.get('*', notApi, cache('no-cache'), serveStatic({ root, precompressed: true }), toEntry('site'), toEntry('stock-station'), serveStatic({ root, path: 'index.html', precompressed: true }));
}

function entryRoutes(root: string, entry: RouteEntry): readonly Pick<RouteDecl, 'path' | 'access'>[] {
  const file = join(root, `${entry}-routes.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Pick<RouteDecl, 'path' | 'access'>[]) : [];
}
