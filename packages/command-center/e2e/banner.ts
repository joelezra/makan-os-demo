import { href, type RouteEntry, type RouteTable } from '@makan/contracts/client';
import { routeTables } from './routes.gen.ts';

/**
 * The public pages a server offers a group, read from every feature's
 * routes (the generated routes.gen.ts, from features/<f>/domain/values.ts),
 * never spelled here: a banner that prints a path the app does not serve is
 * the mistake dev-banner.dev.spec.ts replays. A route with a param other than
 * the group is not printable without data, so it is left out. `entry` says
 * which app serves it: the staff app, the lean customer site (site.html), or the stock station app (stock-station.html).
 */
export function publicPages(origin: string, groupId: string): readonly { readonly id: string; readonly url: string; readonly intent: string; readonly entry: 'app' | RouteEntry }[] {
  const tables: readonly RouteTable[] = routeTables;
  return tables.flatMap((table) =>
    Object.entries(table).flatMap(([id, route]) => {
      const params = [...route.path.matchAll(/:([A-Za-z]\w*)/g)].map((match) => match[1]);
      if (route.access !== 'public' || params.some((param) => param !== 'groupId')) return [];
      return [{ id, url: `${origin}${href(route, { groupId })}`, intent: route.intent, entry: route.entry ?? 'app' }];
    }),
  );
}
