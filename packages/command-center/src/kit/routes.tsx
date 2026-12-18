import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { SignedIn } from './api.ts';
import { GROUP_UUID, compilePath, type ParamsOf, type RouteDecl, type RouteTable } from '@makan/contracts/client';
import { boundRoutes, findPath, matchPath, type PageLoaders, type RouteMatch } from './pages.ts';
import { reloadOnFailure } from './reload.ts';
import type { GroupFaceRead } from './group-face.tsx';
import { composeSlots, type ComposedSlots, type SectionDecls } from './slots.tsx';
import type { SiteUi } from './site/routes.ts';

export type { Page, PageLoaders, PageProps, RouteMatch } from './pages.ts';

/**
 * Pages as a feature binds them to its routes. The routes are data in the
 * feature's values entry (features/<f>/domain/values.ts); its ui/index.ts
 * binds a lazy page to each (`bindPages`), typed so a route without a page,
 * or a page for no route, does not compile. The shell composes every
 * feature's binding from its generated features.gen.ts (`composeRoutes`),
 * so adding a page never edits the shell, and `/` and sign-in go to the one
 * route marked `staffHome`, never to a path the shell spells.
 *
 * The same binding carries the feature's sidebar entries (`nav`), its layer
 * over every page (`layer`) and its sections in other features' pages
 * (`sections`): a page declares a slot (kit/slots.tsx `Slot`), a feature
 * fills it, and the shell composes the two, so the page imports no feature
 * that fills it and a feature that is not there leaves no hole. The one
 * feature that owns the group's name and logo reads them for the frame
 * (`groupFace`), so no page reads them.
 *
 * A route of the customer ordering site (`entry: 'site'`) is the exception:
 * it is bound in ui/site.ts (`bindSitePages`, kit/site) and composed by the
 * second entry, site.html, so this app neither binds nor matches it.
 *
 * A staff page's path names no group: the shell reads the signed-in staff
 * member's session before it draws the page, and hands it their group.
 */
/** The pictures a menu entry can carry; the kit draws them, so a feature names one and imports no icon. */
export type NavIcon = 'home' | 'people' | 'tiers' | 'scan' | 'megaphone' | 'ticket' | 'kiosk' | 'menu' | 'sold-out' | 'kitchen' | 'alert' | 'chart' | 'settings' | 'pictures' | 'building' | 'id-card' | 'game-controller' | 'trophy' | 'users-three' | 'package' | 'truck' | 'map-pin' | 'cooking-pot' | 'coins' | 'calendar-check' | 'books' | 'tray-arrow-down' | 'stack' | 'trash' | 'seal-check' | 'clipboard' | 'tray' | 'list-bullets' | 'cart' | 'globe' | 'credit-card' | 'sliders' | 'receipt-x' | 'note-pencil' | 'id-badge' | 'invoice' | 'address-book' | 'faders' | 'envelope' | 'hand-coins' | 'star' | 'wallet' | 'calendar' | 'clock' | 'airplane' | 'timer';

/**
 * The apps the sidebar groups its entries under, in the order it draws them:
 * the counter, the kitchen, the warehouse, the crew, the guests, the money,
 * and setting the business up. Each is a heading that folds its pages away:
 * the app of the page on screen is open until the staff member folds it, and
 * what they fold or open is kept on the device, so each team keeps its own
 * app open and the others shut.
 */
export const NAV_APPS = ['pos', 'kitchen', 'warehouse', 'people', 'guests', 'finance', 'setup'] as const;

/** One of the sidebar's apps (NAV_APPS). */
export type NavApp = (typeof NAV_APPS)[number];

/**
 * A staff page in the sidebar: its words, its picture, the app it is under
 * (`app`; none for the staff home, drawn above every app), where it sits in
 * that app (`rank`: the staff home is 0, the shell's Reports, not built yet,
 * 70; settings is pinned at the foot), and whom it
 * shows to (`shows`, from the session: a cashier sees no campaigns).
 */
export interface NavDecl {
  readonly label: string;
  readonly icon: NavIcon;
  readonly app?: NavApp;
  readonly rank: number;
  readonly shows?: (staff: SignedIn) => boolean;
  /** A short figure beside it (1,204; 3 live), read when the frame first draws for a group; null to show none. */
  readonly count?: (groupId: string) => Promise<string | null>;
}

/** A menu entry may only be a staff route with no params: the frame links to its path as declared. */
type NavDecls<R extends RouteTable> = { readonly [K in keyof R as R[K]['access'] extends 'staff' ? ([keyof ParamsOf<R[K]['path']>] extends [never] ? K : never) : never]?: NavDecl };

/** What a layer is drawn with: who is signed in. */
export interface LayerProps {
  readonly staff: SignedIn;
}

/**
 * A layer over every page (the feedback toolkit): drawn above whatever the
 * route shows, for a signed-in staff member only. The shell asks `shows`
 * first and imports `load` only when it says yes, so a browser with no staff
 * session, or one the layer does not show to, never downloads its code.
 */
export interface LayerDecl {
  readonly shows: (staff: SignedIn) => Promise<boolean>;
  readonly load: () => Promise<{ readonly default: ComponentType<LayerProps> }>;
}

/** What a feature's ui surface offers the shell: its ui/index.ts exports `ui` of this shape. */
export interface FeatureUi<R extends RouteTable = RouteTable> {
  readonly routes: R;
  readonly pages: PageLoaders<R>;
  readonly nav: NavDecls<R>;
  readonly layer?: LayerDecl;
  readonly sections: SectionDecls<R>;
  readonly groupFace?: GroupFaceRead;
}

/** What a feature binds besides its pages: its sidebar entries, its layer, its sections in other pages' slots (kit/slots.tsx), and, for the one feature that owns them, the group's name and logo the frame draws (kit/group-face.tsx). */
export interface BindOptions<R extends RouteTable> {
  readonly nav?: NavDecls<R>;
  readonly layer?: LayerDecl;
  readonly sections?: SectionDecls<R>;
  readonly groupFace?: GroupFaceRead;
}

export function bindPages<const R extends RouteTable>(routes: R, pages: PageLoaders<R>, options: BindOptions<R> = {}): FeatureUi<R> {
  return { routes, pages, nav: options.nav ?? {}, sections: options.sections ?? {}, ...(options.layer !== undefined && { layer: options.layer }), ...(options.groupFace !== undefined && { groupFace: options.groupFace }) };
}

/** A staff page in the sidebar, as composed: the route's path, its NavDecl and the feature it is of, when the shell was told. */
export interface NavEntry extends NavDecl {
  readonly path: string;
  readonly feature?: string;
}

export interface ComposedRoutes {
  /** On a group's own host (kit/host.ts), only its public pages match, as `/join` or `/join/<its id>`. */
  readonly match: (path: string) => RouteMatch | undefined;
  /** The hostHome route's path on a group's own host, if a feature marks one. */
  readonly hostHome: string | undefined;
  /** An old staff link, `/g/<group>/<a staff route's path>`: its group and the path the page moved to. Undefined for any other path. */
  readonly oldLink: (path: string) => OldLink | undefined;
  /** The staffHome route's path. */
  readonly staffHome: string;
  /** The path is a page of the ordering site (the site's composition, site.gen.ts), which the cloud serves from its own entry (site.html): a move here loads it from the cloud. */
  readonly ofSite: (path: string) => boolean;
  /** Every feature's sidebar entries, by rank. */
  readonly nav: readonly NavEntry[];
  /** Every feature's layer, its component lazy. */
  readonly layers: readonly ComposedLayer[];
  /** Every feature's sections, by slot and rank, each with its feature's routes, which its lines link to. */
  readonly slots: ComposedSlots;
  /** The group's face as the feature that owns it reads it; null with no such feature. */
  readonly groupFace: GroupFaceRead;
  /** The feature a route is of, when the shell was told (`features`); undefined for any other. */
  readonly featureOf: (route: RouteDecl) => string | undefined;
  /** Fetches every staff page's file ahead, once the first staff page is on screen (it does not compete with that page's own file): a move between them then has nothing to wait for. A file that fails is fetched again by its page. */
  readonly preloadStaffPages: () => void;
}

export interface OldLink {
  readonly groupId: string;
  readonly path: string;
}

export interface ComposedLayer {
  readonly shows: LayerDecl['shows'];
  readonly Layer: LazyExoticComponent<ComponentType<LayerProps>>;
}

/**
 * Every feature's pages but the ordering site's (`parts`, features.gen.ts),
 * matched by path (kit/pages.ts `matchPath`); the site's own composition
 * (`site`, site.gen.ts, the list the site entry matches) tells it which paths
 * are the site's. `:groupId` matches a group's UUID, any other `:param` one
 * path segment. Throws at app start when two routes
 * share a path, a staff route's path names the group, a site route is the
 * `hostHome`, the routes hold not exactly one `staffHome`, or two features
 * read the group's face. `features` names each part's feature, in the order
 * of `parts` (features.gen.ts `uiFeatures`), so a page and a sidebar entry
 * of a feature the group's edition does not run can be hidden.
 */
export function composeRoutes(parts: readonly FeatureUi[], site: readonly SiteUi[], features: readonly string[] = []): ComposedRoutes {
  if (features.length > 0 && features.length !== parts.length) throw new Error(`${String(features.length)} feature names for ${String(parts.length)} parts`);
  const owners = new Map<RouteDecl, string>(
    parts.flatMap((part, at) => {
      const feature = features[at];
      return feature === undefined ? [] : Object.values(part.routes).map((route) => [route, feature] as const);
    }),
  );
  for (const part of parts)
    for (const route of Object.values(part.routes))
      if (route.access === 'staff' && (route.path.includes(':groupId') || route.path.startsWith('/g/'))) throw new Error(`${route.path}: a staff route takes its group from the session, not its path`);
  for (const part of [...parts, ...site])
    for (const route of Object.values(part.routes))
      if (route.entry !== undefined && route.hostHome === true) throw new Error(`${route.path}: the host home is a page of the staff app, not of the ${route.entry === 'site' ? 'ordering site' : 'stock station app'}`);
  const compiled = boundRoutes(parts, (route) => route.entry === undefined);
  const homes = compiled.filter(({ route }) => route.staffHome === true);
  const [home] = homes;
  if (home === undefined || homes.length > 1) throw new Error(`exactly one route is the staff home; found ${String(homes.length)}`);
  const hostHomes = compiled.filter(({ route }) => route.hostHome === true);
  if (hostHomes.length > 1 || hostHomes.some(({ hostPattern }) => hostPattern === null)) throw new Error('at most one route is the host home, a public route of :groupId');
  const faces = parts.flatMap((part) => (part.groupFace === undefined ? [] : [part.groupFace]));
  if (faces.length > 1) throw new Error(`one feature owns the group face; found ${String(faces.length)}`);

  const match = (path: string): RouteMatch | undefined => matchPath(compiled, path);
  const sitePaths = site.flatMap((part) => Object.values(part.routes).flatMap((route) => (route.entry === 'site' ? [{ route, ...compilePath(route) }] : [])));
  const oldLinkPattern = new RegExp(`^/g/(${GROUP_UUID})(/.*)$`, 'i');

  return {
    match,
    hostHome: hostHomes[0]?.route.path.replace(/\/:groupId(?=\/|$)/, '') || undefined,
    oldLink: (path) => {
      const [, groupId, rest] = oldLinkPattern.exec(path) ?? [];
      if (groupId === undefined || rest === undefined || match(rest)?.route.access !== 'staff') return undefined;
      return { groupId: groupId.toLowerCase(), path: rest.replace(/(.)\/$/, '$1') };
    },
    staffHome: home.route.path,
    ofSite: (path) => findPath(sitePaths, path) !== undefined,
    nav: parts
      .flatMap((part, at) => {
        const feature = features[at];
        return Object.entries(part.nav as Readonly<Record<string, NavDecl | undefined>>).flatMap(([id, decl]) => (decl === undefined ? [] : [{ ...decl, path: part.routes[id]?.path ?? '', ...(feature !== undefined && { feature }) }]));
      })
      .sort((a, b) => a.rank - b.rank),
    layers: parts.flatMap((part) => (part.layer === undefined ? [] : [{ shows: part.layer.shows, Layer: lazy(reloadOnFailure(part.layer.load)) }])),
    slots: composeSlots(parts),
    groupFace: faces[0] ?? (() => Promise.resolve(null)),
    featureOf: (route) => owners.get(route),
    preloadStaffPages: () => {
      for (const { route, load } of compiled) if (route.access === 'staff') void load().catch(() => undefined);
    },
  };
}
