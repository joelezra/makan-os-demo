// Type claims of bindPages: a feature binds a page to every route of its
// values entry, and to no other key, or its ui/index.ts does not compile.
// Every `@ts-expect-error` must be used (TS2578). The id after it is the
// rule's row in tools/boundaries/rules.ts.
import { defineRoutes } from '@makan/contracts/client';
import { bindPages, type PageProps } from '../routes.tsx';
import type { SlotProps } from '../slots.tsx';
import { bindSitePages } from '../site/routes.ts';

const routes = defineRoutes({
  door: { path: '/door/:groupId', access: 'public', intent: 'x' },
  shelf: { path: '/shop/shelf', access: 'staff', staffHome: true, intent: 'x' },
});
const door = () => Promise.resolve({ default: (_props: PageProps<typeof routes.door>) => null });
const shelf = () => Promise.resolve({ default: (_props: PageProps<typeof routes.shelf>) => null });

export const positive = bindPages(routes, { door, shelf });

// @ts-expect-error T08 a route without its page
export const missing = bindPages(routes, { door });

export const extra = bindPages(routes, {
  door,
  shelf,
  // @ts-expect-error T08 a page for no route
  till: shelf,
});

export function wrongParams(props: PageProps<typeof routes.door>): void {
  // @ts-expect-error T08 a page's params are its route's: /door/:groupId has no :tableId
  void props.params.tableId;
}

export const withNav = bindPages(routes, { door, shelf }, { nav: { shelf: { label: 'Shelf', icon: 'people', rank: 10 } } });

export const navOnPublic = bindPages(
  routes,
  { door, shelf },
  {
    nav: {
      // @ts-expect-error T08 a menu entry is a staff route: /door/:groupId is public
      door: { label: 'Door', icon: 'home', rank: 10 },
    },
  },
);

export function staffGroup(props: PageProps<typeof routes.shelf>): string {
  return props.groupId;
}

export function publicGroup(props: PageProps<typeof routes.door>): void {
  // @ts-expect-error T08 only a staff page is handed the session's group; a public page reads its own from its path
  void props.groupId;
}

export const groupInStaffPath = defineRoutes({
  // @ts-expect-error T08 a staff route takes its group from the session, never its path
  till: { path: '/g/:groupId/till', access: 'staff', intent: 'x' },
});

export const oldStaffPrefix = defineRoutes({
  // @ts-expect-error T08 /g/ is the old staff links' prefix, which the shell redirects
  till: { path: '/g/till', access: 'staff', intent: 'x' },
});

export const groupInPublicPath = defineRoutes({ door: { path: '/door/:groupId', access: 'public', intent: 'x' } });

// The ordering site's routes (`entry: 'site'`) are bound in ui/site.ts (bindSitePages), never in ui/index.ts (bindPages).
const withSite = defineRoutes({
  order: { path: '/order/:groupId', access: 'public', entry: 'site', intent: 'x' },
  shelf: { path: '/shop/shelf', access: 'staff', staffHome: true, intent: 'x' },
});
const order = () => Promise.resolve({ default: (_props: PageProps<typeof withSite.order>) => null });

export const staffAppPages = bindPages(withSite, { shelf });
export const sitePages = bindSitePages(withSite, { order });

export const sitePageInStaffApp = bindPages(withSite, {
  shelf,
  // @ts-expect-error T08 a site route's page is bound in ui/site.ts, not ui/index.ts
  order,
});

// @ts-expect-error T08 a site route without its page
export const siteMissing = bindSitePages(withSite, {});

export const staffPageOnSite = bindSitePages(withSite, {
  order,
  // @ts-expect-error T08 the site binds only its own routes
  shelf,
});

export const staffRouteOnSite = defineRoutes({
  // @ts-expect-error T08 a page of the ordering site is public
  till: { path: '/till', access: 'staff', entry: 'site', intent: 'x' },
});

export const siteHostHome = defineRoutes({
  // @ts-expect-error T08 the host home is a page of the staff app, not of the ordering site
  order: { path: '/order/:groupId', access: 'public', entry: 'site', hostHome: true, intent: 'x' },
});

// A feature's section fills a slot the kit declares (kit/slots.tsx): it reads with that slot's props and answers that slot's lines.
const readsAsAttention = (_props: SlotProps<'needs attention'>) => Promise.resolve([]);
const answersSlipLines = (_props: { readonly groupId: string }) => Promise.resolve([{ label: 'Stock counted', value: '12' }]);
const stock = { feature: 'stock', label: 'Stock', rank: 10 } as const;
const gap = { kind: 'gap', subject: 'o1', title: '3 gaps', line: 'Counter count' } as const;

export const withSection = bindPages(routes, { door, shelf }, { sections: { 'needs attention': { ...stock, lines: () => Promise.resolve([{ ...gap, action: { label: 'Open', route: 'shelf' } }]) } } });

export const unknownSlot = bindPages(routes, { door, shelf }, {
  sections: {
    // @ts-expect-error T08 a section fills only a slot the kit declares
    'side panel': { ...stock, lines: () => Promise.resolve([]) },
  },
});

export const otherSlotsProps = bindPages(routes, { door, shelf }, {
  sections: {
    // @ts-expect-error T08 a section reads with its slot's props: a close slip has no staff
    'close slip': { ...stock, lines: readsAsAttention },
  },
});

export const otherSlotsLines = bindPages(routes, { door, shelf }, {
  sections: {
    // @ts-expect-error T08 a section answers its slot's lines: a needs-attention line has a title and an action, not a label and an amount
    'needs attention': { ...stock, lines: answersSlipLines },
  },
});

// A needs-attention line links by the name of a staff route of its own feature, with that route's params; the kit spells the path.
const withOutlet = defineRoutes({
  door: { path: '/door/:groupId', access: 'public', intent: 'x' },
  shelf: { path: '/shop/shelf', access: 'staff', staffHome: true, intent: 'x' },
  outlet: { path: '/shop/outlets/:outletId', access: 'staff', intent: 'x' },
});
const outlet = () => Promise.resolve({ default: (_props: PageProps<typeof withOutlet.outlet>) => null });
const pages = { door, shelf, outlet };

export const linksByRoute = bindPages(withOutlet, pages, { sections: { 'needs attention': { ...stock, lines: () => Promise.resolve([{ ...gap, action: { label: 'Open', route: 'outlet', params: { outletId: 'o1' } } }]) } } });

export const linksToAnotherFeature = bindPages(withOutlet, pages, {
  sections: {
    'needs attention': {
      ...stock,
      // @ts-expect-error T08 a line links to a route of its own feature: this one has no `till`
      lines: () => Promise.resolve([{ ...gap, action: { label: 'Open', route: 'till' } }]),
    },
  },
});

export const linksToPublic = bindPages(withOutlet, pages, {
  sections: {
    'needs attention': {
      ...stock,
      // @ts-expect-error T08 a line links to a staff page: /door/:groupId is public
      lines: () => Promise.resolve([{ ...gap, action: { label: 'Open', route: 'door', params: { groupId: 'g' } } }]),
    },
  },
});

export const linksWithWrongParams = bindPages(withOutlet, pages, {
  sections: {
    'needs attention': {
      ...stock,
      // @ts-expect-error T08 a line's params are its route's: /shop/outlets/:outletId has no :tableId
      lines: () => Promise.resolve([{ ...gap, action: { label: 'Open', route: 'outlet', params: { tableId: 't1' } } }]),
    },
  },
});

export const linksWithoutParams = bindPages(withOutlet, pages, {
  sections: {
    'needs attention': {
      ...stock,
      // @ts-expect-error T08 a route with params needs them: /shop/outlets/:outletId
      lines: () => Promise.resolve([{ ...gap, action: { label: 'Open', route: 'outlet' } }]),
    },
  },
});

export const linksWithAPath = bindPages(withOutlet, pages, {
  sections: {
    'needs attention': {
      ...stock,
      // @ts-expect-error T08 a line names its route, never a spelled path
      lines: () => Promise.resolve([{ ...gap, action: { label: 'Open', href: '/shop/shelf' } }]),
    },
  },
});
