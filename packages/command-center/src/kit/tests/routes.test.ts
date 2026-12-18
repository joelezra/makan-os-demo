import { afterEach, describe, expect, it } from 'vitest';
import { defineRoutes, type RouteTable } from '@makan/contracts/client';
import { loadHost } from '../host.ts';
import { runsFeature } from '../api.ts';
import { bindPages, composeRoutes } from '../routes.tsx';
import { bindSitePages, composeSiteRoutes } from '../site/routes.ts';

/** The shell matches paths to the features' bound pages and sends staff to the one staff home; it never spells a feature's path. */
const page = () => Promise.resolve({ default: () => null });
const shop = bindPages(defineRoutes({ door: { path: '/door/:groupId', access: 'public', intent: 'x' }, shelf: { path: '/shop/shelf', access: 'staff', staffHome: true, intent: 'x' } }), { door: page, shelf: page });
const group = '0192a1b2-0000-7000-8000-0000000000e2';

describe('composeRoutes', () => {
  it('matches a declared path, reads its params, and names the staff home', () => {
    const routes = composeRoutes([shop], []);
    expect(routes.match(`/door/${group}`)?.params).toEqual({ groupId: group });
    expect(routes.match('/shop/shelf/')?.route.path).toBe('/shop/shelf');
    expect(routes.match('/door/not-a-group')).toBeUndefined();
    expect(routes.match('/sign-in')).toBeUndefined();
    expect(routes.staffHome).toBe('/shop/shelf');
  });

  it('reads an old staff link (/g/<group>/<staff path>) as its group and the path it moved to, and nothing else as one', () => {
    const routes = composeRoutes([shop], []);
    expect(routes.oldLink(`/g/${group}/shop/shelf`)).toEqual({ groupId: group, path: '/shop/shelf' });
    expect(routes.oldLink(`/g/${group.toUpperCase()}/shop/shelf/`)).toEqual({ groupId: group, path: '/shop/shelf' });
    expect(routes.oldLink(`/g/${group}/door/${group}`)).toBeUndefined();
    expect(routes.oldLink(`/g/${group}/nowhere`)).toBeUndefined();
    expect(routes.oldLink('/g/not-a-group/shop/shelf')).toBeUndefined();
    expect(routes.oldLink('/shop/shelf')).toBeUndefined();
  });

  it('refuses a staff route whose path names the group or starts with /g/: the group comes from the session', () => {
    const named: RouteTable = { till: { path: '/g/:groupId/till', access: 'staff', intent: 'x' } };
    expect(() => composeRoutes([shop, bindPages(named, { till: page })], [])).toThrow('/g/:groupId/till: a staff route takes its group from the session, not its path');
    const prefixed: RouteTable = { till: { path: '/g/till', access: 'staff', intent: 'x' } };
    expect(() => composeRoutes([shop, bindPages(prefixed, { till: page })], [])).toThrow('/g/till: a staff route takes its group from the session, not its path');
  });

  it('refuses two routes on one path and anything but exactly one staff home', () => {
    const twin = bindPages(defineRoutes({ again: { path: '/door/:groupId', access: 'public', intent: 'x' } }), { again: page });
    expect(() => composeRoutes([shop, twin], [])).toThrow('two routes share the path /door/:groupId');
    const home = bindPages(defineRoutes({ till: { path: '/till', access: 'staff', staffHome: true, intent: 'x' } }), { till: page });
    expect(() => composeRoutes([shop, home], [])).toThrow('exactly one route is the staff home; found 2');
    expect(() => composeRoutes([twin], [])).toThrow('exactly one route is the staff home; found 0');
  });

  it('lists the features\' menu entries by rank, with their route\'s path', () => {
    const till = bindPages(defineRoutes({ till: { path: '/till', access: 'staff', intent: 'x' } }), { till: page }, { nav: { till: { label: 'Till', icon: 'scan', rank: 20 } } });
    const shelved = bindPages(shop.routes, shop.pages, { nav: { shelf: { label: 'Shelf', icon: 'people', rank: 10 } } });
    expect(composeRoutes([till, shelved], []).nav.map(({ label, path }) => ({ label, path }))).toEqual([
      { label: 'Shelf', path: '/shop/shelf' },
      { label: 'Till', path: '/till' },
    ]);
  });

  it("names the feature of each route and menu entry it was told, so a page of a feature the group's edition does not run is hidden", () => {
    const till = bindPages(defineRoutes({ till: { path: '/till', access: 'staff', intent: 'x' } }), { till: page }, { nav: { till: { label: 'Till', icon: 'scan', rank: 20 } } });
    const routes = composeRoutes([shop, till], [], ['alpha', 'beta']);
    const found = routes.match('/till');
    expect(found === undefined ? undefined : routes.featureOf(found.route)).toBe('beta');
    expect(routes.nav.map(({ label, feature }) => ({ label, feature }))).toEqual([{ label: 'Till', feature: 'beta' }]);
    expect(runsFeature({ staffId: 's', email: 'owner@example.com', groupId: group, role: 'owner', environment: 'local', features: ['alpha'], commands: [], lists: [] }, 'beta')).toBe(false);
    expect(runsFeature({ staffId: 's', email: 'owner@example.com', groupId: group, role: 'owner', environment: 'local', features: ['alpha'], commands: [], lists: [] }, 'alpha')).toBe(true);
    expect(composeRoutes([shop, till], []).featureOf(till.routes.till)).toBeUndefined();
    expect(() => composeRoutes([shop, till], [], ['alpha'])).toThrow('1 feature names for 2 parts');
  });
});

describe('composeRoutes slots', () => {
  /** A section with nothing to say, named by its rank, so the test tells them apart. */
  const section = (rank: number) => ({ feature: String(rank), label: String(rank), rank, lines: () => Promise.resolve([]) });

  it("gathers every feature's section for a slot, by rank, each with its feature's routes", () => {
    const later = bindPages(defineRoutes({ till: { path: '/till', access: 'staff', intent: 'x' } }), { till: page }, { sections: { 'needs attention': section(2) } });
    const sooner = bindPages(shop.routes, shop.pages, { sections: { 'needs attention': section(1) } });
    const { slots } = composeRoutes([later, sooner], []);
    expect(slots['needs attention'].map(({ rank, routes }) => [rank, Object.keys(routes)])).toEqual([
      [1, Object.keys(shop.routes)],
      [2, ['till']],
    ]);
    expect(slots['close slip']).toEqual([]);
  });

  it('a feature that fills no slot leaves every slot empty', () => {
    expect(composeRoutes([shop], []).slots).toEqual({ 'needs attention': [], 'close slip': [], 'staff places': [], 'staff app': [] });
  });
});

describe('composeRoutes on a group\'s own host', () => {
  const other = '0192a1b2-0000-7000-8000-0000000000e3';
  const homed = bindPages(defineRoutes({ door: { path: '/door/:groupId', access: 'public', hostHome: true, intent: 'x' }, shelf: { path: '/shop/shelf', access: 'staff', staffHome: true, intent: 'x' } }), { door: page, shelf: page });
  afterEach(async () => {
    await loadHost(() => Promise.resolve(null));
  });

  it('matches a public page with no group id, or its own, and neither another group\'s nor a staff page', async () => {
    await loadHost(() => Promise.resolve(group));
    const routes = composeRoutes([homed], []);
    expect(routes.match('/door')?.params).toEqual({ groupId: group });
    expect(routes.match(`/door/${group}`)?.params).toEqual({ groupId: group });
    expect(routes.match(`/door/${other}`)).toBeUndefined();
    expect(routes.match('/shop/shelf')).toBeUndefined();
    expect(routes.oldLink(`/g/${group}/shop/shelf`)).toBeUndefined();
    expect(routes.hostHome).toBe('/door');
  });

  it('on the product host, matches as before', async () => {
    await loadHost(() => Promise.resolve(null));
    const routes = composeRoutes([homed], []);
    expect(routes.match('/door')).toBeUndefined();
    expect(routes.match(`/door/${other}`)?.params).toEqual({ groupId: other });
  });

  it('refuses a host home that is a staff route', () => {
    const staffHomed = bindPages(defineRoutes({ shelf: { path: '/shop/shelf', access: 'staff', staffHome: true, hostHome: true, intent: 'x' } }), { shelf: page });
    expect(() => composeRoutes([staffHomed], [])).toThrow('at most one route is the host home');
  });
});

describe('the ordering site entry', () => {
  const menu = defineRoutes({
    order: { path: '/order/:groupId', access: 'public', entry: 'site', intent: 'x' },
    bowl: { path: '/order/:groupId/bowl/:bowl', access: 'public', entry: 'site', intent: 'x' },
    door: { path: '/door/:groupId', access: 'public', intent: 'x' },
    shelf: { path: '/shop/shelf', access: 'staff', staffHome: true, intent: 'x' },
  });
  const staffPart = bindPages(menu, { door: page, shelf: page });
  const sitePart = bindSitePages(menu, { order: page, bowl: page });
  afterEach(async () => {
    await loadHost(() => Promise.resolve(null));
  });

  it("the staff app binds and matches every route but the site's, and knows a site path is the site's", () => {
    const routes = composeRoutes([staffPart], [sitePart]);
    expect(routes.match(`/order/${group}`)).toBeUndefined();
    expect(routes.match(`/door/${group}`)?.route.path).toBe('/door/:groupId');
    expect(routes.ofSite(`/order/${group}`)).toBe(true);
    expect(routes.ofSite(`/order/${group}/bowl/2`)).toBe(true);
    expect(routes.ofSite(`/door/${group}`)).toBe(false);
    expect(routes.ofSite('/order/not-a-group')).toBe(false);
  });

  it("the staff app knows the site's paths from the site's composition, a feature with site pages only included", () => {
    expect(composeRoutes([shop], [sitePart]).ofSite(`/order/${group}/bowl/2`)).toBe(true);
    expect(composeRoutes([staffPart], []).ofSite(`/order/${group}`)).toBe(false);
  });

  it('the site binds and matches only its routes, with their params', () => {
    const routes = composeSiteRoutes([sitePart]);
    expect(routes.match(`/order/${group}/bowl/2`)?.params).toEqual({ groupId: group, bowl: '2' });
    expect(routes.match(`/order/${group}`)?.route.path).toBe('/order/:groupId');
    expect(routes.match(`/door/${group}`)).toBeUndefined();
    expect(routes.match('/shop/shelf')).toBeUndefined();
    expect(composeSiteRoutes([]).match(`/order/${group}`)).toBeUndefined();
  });

  it("on a group's own host, the site's paths drop the group id", async () => {
    await loadHost(() => Promise.resolve(group));
    expect(composeSiteRoutes([sitePart]).match('/order/bowl/3')?.params).toEqual({ groupId: group, bowl: '3' });
    expect(composeRoutes([staffPart], [sitePart]).ofSite('/order')).toBe(true);
  });

  it('refuses a site route that is not public, and two site routes on one path', () => {
    const staffSite: RouteTable = { till: { path: '/till', access: 'staff', entry: 'site', intent: 'x' } };
    expect(() => composeSiteRoutes([bindSitePages(staffSite, { till: page })])).toThrow('/till: a page of the ordering site is public');
    expect(() => composeSiteRoutes([sitePart, sitePart])).toThrow('two routes share the path /order/:groupId');
  });

  it('refuses a site route marked as the host home, from either composition', () => {
    const siteHome: RouteTable = { order: { path: '/order/:groupId', access: 'public', entry: 'site', hostHome: true, intent: 'x' } };
    expect(() => composeRoutes([shop], [bindSitePages(siteHome, { order: page })])).toThrow('/order/:groupId: the host home is a page of the staff app, not of the ordering site');
    expect(() => composeRoutes([shop, bindPages(siteHome, { order: page })], [])).toThrow('/order/:groupId: the host home is a page of the staff app, not of the ordering site');
  });
});

