import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { compilePath, type CompiledPath, type ParamsOf, type RouteDecl, type RouteEntry, type RouteTable } from '@makan/contracts/client';
import { hostGroup } from './host.ts';
import { reloadOnFailure } from './reload.ts';

/**
 * Matching a path to a bound page, shared by the two entries: the staff app
 * (routes.tsx, `composeRoutes`) and the customer ordering site
 * (site/routes.ts, `composeSiteRoutes`). Light on purpose: the site entry
 * loads it on a phone, so it imports nothing of the staff kit.
 */
export type PageProps<D extends RouteDecl> = {
  readonly params: ParamsOf<D['path']>;
  readonly query: URLSearchParams;
} & (D['access'] extends 'staff'
  ? {
      /** The signed-in staff member's group, from their session: never from the URL. */
      readonly groupId: string;
    }
  : unknown);

export type Page<D extends RouteDecl> = ComponentType<PageProps<D>>;

type PageLoader<D extends RouteDecl> = () => Promise<{ readonly default: Page<D> }>;

type IsEntry<D, E extends RouteEntry> = D extends { readonly entry: E } ? true : false;

/** The staff app's pages of a route table: every route but another entry's (ui/index.ts, `bindPages`). */
export type PageLoaders<R extends RouteTable> = { readonly [K in keyof R as IsEntry<R[K], RouteEntry> extends true ? never : K]: PageLoader<R[K]> };

/** The ordering site's pages of a route table: exactly its `entry: 'site'` routes (ui/site.ts, `bindSitePages`). */
export type SitePageLoaders<R extends RouteTable> = { readonly [K in keyof R as IsEntry<R[K], 'site'> extends true ? K : never]: PageLoader<R[K]> };

/** The stock station app's pages of a route table: exactly its `entry: 'stock-station'` routes (ui/stock-station.ts, `bindStockStationPages`). */
export type StockStationPageLoaders<R extends RouteTable> = { readonly [K in keyof R as IsEntry<R[K], 'stock-station'> extends true ? K : never]: PageLoader<R[K]> };

type AnyPage = ComponentType<{ readonly params: Readonly<Record<string, string>>; readonly query: URLSearchParams; readonly groupId?: string }>;

export interface RouteMatch {
  readonly route: RouteDecl;
  readonly params: Readonly<Record<string, string>>;
  readonly Page: LazyExoticComponent<AnyPage>;
}

/** A route with its path compiled (`compilePath`). */
export interface CompiledRoute extends CompiledPath {
  readonly route: RouteDecl;
}

export interface BoundRoute extends CompiledRoute {
  readonly load: () => Promise<{ readonly default: AnyPage }>;
  readonly Page: LazyExoticComponent<AnyPage>;
}

/** A page's loader asked once: its page and a preload share the one fetch. A failed fetch is forgotten, so the page asks again (reloadOnFailure). */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let asked: Promise<T> | undefined;
  return () => {
    asked ??= load().catch((error: unknown) => {
      asked = undefined;
      throw error;
    });
    return asked;
  };
}

/** A route and its page's loader, ready to match: its path compiled (`compilePath`) and its page lazy. Throws when no page is bound. */
function bindRoute(route: RouteDecl, loader: (() => Promise<{ readonly default: AnyPage }>) | undefined): BoundRoute {
  if (loader === undefined) throw new Error(`${route.path}: no page bound`);
  const load = once(loader);
  return { route, ...compilePath(route), load, Page: lazy(reloadOnFailure(load)) };
}

/** Each route of the tables `keep` says yes to, with its page from `pages` (the same keys). */
export function boundRoutes(parts: readonly { readonly routes: RouteTable; readonly pages: object }[], keep: (route: RouteDecl) => boolean): readonly BoundRoute[] {
  const bound = parts.flatMap((part) =>
    Object.entries(part.routes)
      .filter(([, route]) => keep(route))
      .map(([id, route]) => bindRoute(route, (part.pages as Readonly<Record<string, (() => Promise<{ readonly default: AnyPage }>) | undefined>>)[id])),
  );
  const paths = bound.map(({ route }) => route.path);
  const twice = paths.find((path, i) => paths.indexOf(path) !== i);
  if (twice !== undefined) throw new Error(`two routes share the path ${twice}`);
  return bound;
}

/**
 * The route a path opens, if any, of routes compiled by `compilePath`, with
 * its params. `:groupId` matches a group's UUID, any other `:param` one path
 * segment. On a group's own host (kit/host.ts) only its public pages match,
 * as `/join` or `/join/<its id>`.
 */
export function findPath<C extends CompiledRoute>(compiled: readonly C[], path: string): { readonly found: C; readonly params: Readonly<Record<string, string>> } | undefined {
  const group = hostGroup();
  for (const one of compiled) {
    const { pattern, names, hostPattern } = one;
    if (group !== null && hostPattern === null) continue;
    const found = pattern.exec(path);
    if (found) {
      const params: Record<string, string> = Object.fromEntries(names.map((name, i) => [name, decodeURIComponent(found[i + 1] ?? '')]));
      if (params['groupId'] !== (group ?? params['groupId']?.toLowerCase())) continue;
      return { found: one, params };
    }
    const bare = group === null || hostPattern === null ? null : hostPattern.exec(path);
    if (bare) {
      const rest = names.filter((name) => name !== 'groupId');
      return { found: one, params: { groupId: group ?? '', ...Object.fromEntries(rest.map((name, i) => [name, decodeURIComponent(bare[i + 1] ?? '')])) } };
    }
  }
  return undefined;
}

/** The bound page a path opens, if any (`findPath`). */
export function matchPath(bound: readonly BoundRoute[], path: string): RouteMatch | undefined {
  const hit = findPath(bound, path);
  return hit === undefined ? undefined : { route: hit.found.route, Page: hit.found.Page, params: hit.params };
}
