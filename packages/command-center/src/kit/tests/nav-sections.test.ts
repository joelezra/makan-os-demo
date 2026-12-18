import { describe, expect, it } from 'vitest';
import { uiFeatures, uiParts } from '../../features.gen.ts';
import { grouped, sectionOf } from '../nav-sections.ts';
import { composeRoutes } from '../routes.tsx';

describe('the menu by section', () => {
  it("files every feature's page under its app, Home above them, in each section's order", () => {
    const nav = composeRoutes(uiParts, [], uiFeatures).nav;
    const { top, sections } = grouped(nav, (entry) => ({ path: entry.path, icon: entry.icon, ...(entry.feature !== undefined && { feature: entry.feature }) }));
    expect(top.map((entry) => entry.label)).toEqual(['Home']);
    expect(Object.fromEntries(sections.map(({ section, items }) => [section.label, items.map((entry) => entry.label)]))).toEqual({
      'Front of house (POS)': ['Kiosk', 'Menu', 'Menu items', 'Sold out', 'Online orders', 'Ordering site', 'Payment alerts', 'Payment settings', 'Order settings', 'Refunds', 'Refund reasons'],
      'Kitchen (KDS)': ['Kitchen'],
      Warehouse: ['Stock on hand', 'Stock items', 'Suppliers', 'Purchase orders', 'Supplier contacts', 'Messages to suppliers', 'Counts', 'Waste', 'Waste sign-off', 'Stock locations', 'Recipes', 'Purchasing settings'],
      People: ['Staff', 'Crew', 'Roster', 'Attendance', 'Leave and swaps', 'Roster settings', 'Incentive rules', 'Incentive months'],
      Guests: ['Members', 'Membership', 'Campaigns', 'Vouchers', 'Given vouchers', 'Google reviews', 'Sign-up settings', 'Bowl weight game', 'Game results'],
      Finance: ['Stock value', 'Stock months', 'Stock accounts', 'Sales in'],
      Setup: ['Stations', 'Pictures', 'Legal entities', 'Feedback'],
    });
    // No page is lost: every entry is in exactly one place.
    expect(top.length + sections.reduce((sum, { items }) => sum + items.length, 0)).toBe(nav.length);
  });

  it("files a page it does not list by its feature, after the listed ones, and one of an unknown feature under Setup", () => {
    expect(sectionOf({ path: '/stock/transfers', feature: 'wms', icon: 'truck' })).toBe('warehouse');
    expect(sectionOf({ path: '/somewhere', feature: 'not-a-feature', icon: 'tray' })).toBe('setup');
    expect(sectionOf({ icon: 'chart' })).toBe('finance');
    expect(sectionOf({ path: '/home', icon: 'home' })).toBe('top');
    const { sections } = grouped(
      [
        { path: '/stock/transfers', feature: 'wms', icon: 'truck' },
        { path: '/stock/counts', feature: 'wms', icon: 'clipboard' },
        { path: '/stock/on-hand', feature: 'wms', icon: 'stack' },
      ],
      (entry) => entry,
    );
    expect(sections.map(({ section, items }) => [section.id, items.map((entry) => entry.path)])).toEqual([['warehouse', ['/stock/on-hand', '/stock/counts', '/stock/transfers']]]);
  });
});
