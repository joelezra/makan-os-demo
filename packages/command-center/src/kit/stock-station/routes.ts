import type { RouteTable } from '@makan/contracts/client';
import { boundRoutes, matchPath, type RouteMatch, type StockStationPageLoaders } from '../pages.ts';

/**
 * The stock station app's pages as a feature binds them: its
 * `entry: 'stock-station'` routes, each to a lazy page, in its
 * ui/stock-station.ts (`bindStockStationPages`), typed so such a route
 * without a page, or a page for any other route, does not compile. The
 * entry (src/stock-station/main.tsx) composes every feature's binding from
 * the generated src/stock-station.gen.ts, so a page never edits the shell.
 */
export interface StockStationUi<R extends RouteTable = RouteTable> {
  readonly routes: R;
  readonly pages: StockStationPageLoaders<R>;
}

export function bindStockStationPages<const R extends RouteTable>(routes: R, pages: StockStationPageLoaders<R>): StockStationUi<R> {
  return { routes, pages };
}

export interface ComposedStockStationRoutes {
  readonly match: (path: string) => RouteMatch | undefined;
}

/** Every feature's stock station pages, matched by path. Throws at start when one is not public (the phone signs in as its station, never as staff), or two share a path. */
export function composeStockStationRoutes(parts: readonly StockStationUi[]): ComposedStockStationRoutes {
  for (const part of parts)
    for (const route of Object.values(part.routes))
      if (route.entry === 'stock-station' && route.access !== 'public') throw new Error(`${route.path}: a page of the stock station app is public`);
  const bound = boundRoutes(parts, (route) => route.entry === 'stock-station');
  return { match: (path) => matchPath(bound, path) };
}
