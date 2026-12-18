import { describe, expect, it } from 'vitest';
import { onAnyHost, type RouteDecl } from '@makan/contracts/client';
import { routeTables } from './routes.gen.ts';

/**
 * The cloud serves site.html for every path a site route matches, as declared
 * or without `/:groupId` (cloud/src/http/statics.ts), on every host. So no
 * other page's path may be one of them, the shell's own (`/`, sign-in, an old
 * `/g/<group>/...` staff link) included, or that page would load the ordering
 * site instead of its own entry.
 */
const routes = routeTables.flatMap((table) => Object.values(table as Readonly<Record<string, RouteDecl>>));
const group = '0192a1b2-0000-7000-8000-0000000000e2';
const sample = (path: string) => path.replace(/:groupId/g, group).replace(/:[A-Za-z]\w*/g, 'x');

describe("the ordering site's paths", () => {
  it("are no other page's path, as declared or on a group's own host", () => {
    const site = routes.filter((route) => route.entry === 'site').map((route) => ({ route, ofSite: onAnyHost([route]) }));
    const shell = ['/', '/sign-in', `/g/${group}/x`];
    const others = [...shell, ...routes.filter((route) => route.entry !== 'site').flatMap((route) => [sample(route.path), sample(route.path.replace(/\/:groupId(?=\/|$)/, '') || '/')])];
    const taken = others.flatMap((path) => site.filter(({ ofSite }) => ofSite(path)).map(({ route }) => `${route.path} takes ${path}`));
    expect(taken).toEqual([]);
  });

  it('are public', () => {
    expect(routes.filter((route) => route.entry === 'site' && route.access !== 'public').map((route) => route.path)).toEqual([]);
  });
});
