import { bindPages, canList, strings } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { t } from './strings.ts';

/**
 * The ui surface entry, read by the command center's generated
 * features.gen.ts: a lazy page per route of the values entry. The sidebar
 * lists one Kitchen entry, the open orders, for the staff who may read its
 * queue (an owner); the kitchen's other pages are its tabs. Each open
 * kitchen alert is also a line of Home's needs-attention list, which links
 * to Kitchen alerts, where it is closed.
 */
export const ui = bindPages(
  routes,
  {
    orders: () => import('./orders.tsx'),
    pressure: () => import('./pressure.tsx'),
    settings: () => import('./settings.tsx'),
    departments: () => import('./departments.tsx'),
    items: () => import('./items.tsx'),
    screens: () => import('./screens.tsx'),
    alerts: () => import('./alerts.tsx'),
  },
  {
    nav: {
      orders: { label: strings.shell.kitchen, icon: 'kitchen', app: 'kitchen', rank: 60, shows: (staff) => canList(staff, 'kitchen-display', 'kitchen-queue') },
    },
    sections: {
      'needs attention': { feature: 'kitchen-display', label: t.home.label, rank: 60, shows: (staff) => canList(staff, 'kitchen-display', 'kitchen-alerts'), lines: async (props) => (await import('./kitchen-alerts.ts')).attentionLines(props) },
    },
  },
);
