import { bindPages, canIssue, canList } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { t } from './strings.ts';

/** procurement's ui surface entry, read by the command center's generated features.gen.ts: the supplier portal's two public pages; the purchase orders and the supplier contacts, in the menu for staff who may read them, the purchasing settings, for staff who may change them, and the messages to suppliers, for staff who may read them; each page loaded on its own. */
export const ui = bindPages(
  routes,
  {
    supplierSignIn: () => import('./sign-in.tsx'),
    supplierOrders: () => import('./orders.tsx'),
    purchaseOrders: () => import('./purchase-orders.tsx'),
    supplierContacts: () => import('./contacts.tsx'),
    orderSettings: () => import('./order-settings.tsx'),
    supplierNotices: () => import('./messages.tsx'),
  },
  {
    nav: {
      purchaseOrders: { label: t.staff.title, icon: 'invoice', app: 'warehouse', rank: 64, shows: (staff) => canList(staff, 'procurement', 'purchase-orders') },
      supplierContacts: { label: t.contacts.title, icon: 'address-book', app: 'warehouse', rank: 65, shows: (staff) => canList(staff, 'procurement', 'supplier-contacts') },
      orderSettings: { label: t.settings.title, icon: 'faders', app: 'warehouse', rank: 76, shows: (staff) => canIssue(staff, 'procurement', 'set-purchase-order-settings') },
      supplierNotices: { label: t.messages.title, icon: 'envelope', app: 'warehouse', rank: 77, shows: (staff) => canList(staff, 'procurement', 'supplier-notices') },
    },
  },
);
