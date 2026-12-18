import { bindPages, canIssue, canList } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { t } from './cc-strings.ts';

/** The ui surface entry, read by the command center's generated features.gen.ts: the command center's ordering-site pages (the site's own pages are bound in site.ts), and the sidebar entries for the staff who may use them. */
export const ui = bindPages(
  routes,
  {
    orderingSiteSettings: () => import('./settings.tsx'),
    onlineOrders: () => import('./orders.tsx'),
  },
  {
    nav: {
      onlineOrders: { label: t.orders.title, icon: 'cart', app: 'pos', rank: 58, shows: (staff) => canList(staff, 'ordering-site', 'online-orders') },
      orderingSiteSettings: { label: t.settings.title, icon: 'globe', app: 'pos', rank: 59, shows: (staff) => canIssue(staff, 'ordering-site', 'set-ordering-site-settings') || canIssue(staff, 'ordering-site', 'set-ordering-site-money-settings') },
    },
  },
);
