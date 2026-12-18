import { bindPages, canIssue, canList } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { FEATURE } from './stock.ts';
import { t } from './strings.ts';

/**
 * The ui surface entry, read by the command center's generated
 * features.gen.ts: the set-up's pages (wms.md 2.1 to 2.3, 2.7), the recipes page (5.1), the stock
 * value page, the stock months page (7.8) and the stock accounts page (7.3), the sales in page, and the pages of stock on hand (7.1),
 * waste (4.4) and counts (4.5), each listed in the menu for the staff who may add to its list or read it,
 * and the warehouses the Staff page offers a warehouse manager. Each takes
 * the settings icon: the kit has no stock icon, and an icon the phone's tab
 * bar holds (`people`, frame.tsx TABS) would put the page in the tab bar.
 */
export const ui = bindPages(
  routes,
  {
    stockItems: () => import('./stock-items.tsx'),
    suppliers: () => import('./suppliers.tsx'),
    stockLocations: () => import('./stock-locations.tsx'),
    recipes: () => import('./recipes.tsx'),
    stockValue: () => import('./stock-value.tsx'),
    stockMonths: () => import('./stock-months.tsx'),
    ledgerAccounts: () => import('./ledger-accounts.tsx'),
    salesIn: () => import('./sales-in.tsx'),
    waste: () => import('./waste.tsx'),
    wasteSignOff: () => import('./waste-sign-off.tsx'),
    stockOnHand: () => import('./stock-on-hand.tsx'),
    stockCounts: () => import('./stock-counts.tsx'),
  },
  {
    nav: {
      stockItems: { label: t.items.title, icon: 'package', app: 'warehouse', rank: 65, shows: (staff) => canIssue(staff, FEATURE, 'add-stock-item') },
      suppliers: { label: t.suppliers.title, icon: 'truck', app: 'warehouse', rank: 66, shows: (staff) => canIssue(staff, FEATURE, 'add-supplier') },
      stockLocations: { label: t.locations.title, icon: 'map-pin', app: 'warehouse', rank: 67, shows: (staff) => canIssue(staff, FEATURE, 'add-outlet-stock-location') },
      recipes: { label: t.recipes.title, icon: 'cooking-pot', app: 'warehouse', rank: 68, shows: (staff) => canIssue(staff, FEATURE, 'set-recipe') },
      stockValue: { label: t.value.title, icon: 'coins', app: 'finance', rank: 69, shows: (staff) => canList(staff, FEATURE, 'stock-on-hand') },
      stockMonths: { label: t.months.title, icon: 'calendar-check', app: 'finance', rank: 70, shows: (staff) => canList(staff, FEATURE, 'stock-months') },
      ledgerAccounts: { label: t.accounts.title, icon: 'books', app: 'finance', rank: 71, shows: (staff) => canIssue(staff, FEATURE, 'set-ledger-accounts') },
      salesIn: { label: t.salesIn.title, icon: 'tray-arrow-down', app: 'warehouse', rank: 72, shows: (staff) => canIssue(staff, FEATURE, 'import-outlet-sales') },
      stockOnHand: { label: t.onHand.title, icon: 'stack', app: 'warehouse', rank: 73, shows: (staff) => canList(staff, FEATURE, 'stock-on-hand') },
      waste: { label: t.waste.title, icon: 'trash', app: 'warehouse', rank: 74, shows: (staff) => canIssue(staff, FEATURE, 'record-waste') },
      wasteSignOff: { label: t.wasteSignOff.title, icon: 'seal-check', app: 'warehouse', rank: 74.5, shows: (staff) => canIssue(staff, FEATURE, 'sign-off-waste') },
      stockCounts: { label: t.counts.title, icon: 'clipboard', app: 'warehouse', rank: 75, shows: (staff) => canIssue(staff, FEATURE, 'start-count') },
    },
    sections: {
      'staff places': { feature: FEATURE, label: t.staffWarehouses, rank: 20, shows: (staff) => canList(staff, FEATURE, 'stock-locations'), lines: async ({ groupId }) => (await import('./staff-warehouses.ts')).warehousePlaces(groupId) },
    },
  },
);
