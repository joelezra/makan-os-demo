import type { RouteTable } from '@makan/contracts/client';
import { boundRoutes, matchPath, type RouteMatch, type SitePageLoaders } from '../pages.ts';

/**
 * The customer ordering site's pages as a feature binds them: its
 * `entry: 'site'` routes (features/<f>/domain/values.ts), each to a lazy page,
 * in its ui/site.ts (`bindSitePages`), typed so a site route without a page,
 * or a page for any other route, does not compile. The site entry
 * (src/site/main.tsx) composes every feature's binding from the generated
 * src/site.gen.ts, so a site page never edits the shell.
 */
export interface SiteUi<R extends RouteTable = RouteTable> {
  readonly routes: R;
  readonly pages: SitePageLoaders<R>;
}

export function bindSitePages<const R extends RouteTable>(routes: R, pages: SitePageLoaders<R>): SiteUi<R> {
  return { routes, pages };
}

export interface ComposedSiteRoutes {
  /** The site page a path opens; on a group's own host its paths drop `/:groupId` (kit/pages.ts `matchPath`). */
  readonly match: (path: string) => RouteMatch | undefined;
}

/** Every feature's site pages, matched by path. Throws at start when a site route is not public, or two share a path. */
export function composeSiteRoutes(parts: readonly SiteUi[]): ComposedSiteRoutes {
  for (const part of parts)
    for (const route of Object.values(part.routes))
      if (route.entry === 'site' && route.access !== 'public') throw new Error(`${route.path}: a page of the ordering site is public`);
  const bound = boundRoutes(parts, (route) => route.entry === 'site');
  return { match: (path) => matchPath(bound, path) };
}
