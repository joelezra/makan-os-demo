import { bindPages, canIssue, canList } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { t } from './strings.ts';

const mayReadAlerts = (staff: Parameters<typeof canList>[0]) => canList(staff, 'bill-and-receipt', 'tender-attempts');

/**
 * The ui surface entry, read by the command center's generated
 * features.gen.ts: the manager's card payment alerts, the outlets' payment
 * and order settings, the refunds page and the refund reason list. Each payment alert is also a line of Home's
 * needs-attention list, which links to Payment alerts, where it is closed.
 */
export const ui = bindPages(
  routes,
  {
    paymentAlerts: () => import('./payment-alerts.tsx'),
    paymentSettings: () => import('./payment-settings.tsx'),
    orderSettings: () => import('./order-settings.tsx'),
    refunds: () => import('./refunds.tsx'),
    refundReasons: () => import('./refund-reasons.tsx'),
  },
  {
    nav: {
      paymentAlerts: { label: t.alerts.title, icon: 'alert', app: 'finance', rank: 55, shows: mayReadAlerts },
      paymentSettings: { label: t.settings.title, icon: 'credit-card', app: 'finance', rank: 56, shows: (staff) => canIssue(staff, 'bill-and-receipt', 'set-failed-payment-limit') },
      orderSettings: { label: t.orders.title, icon: 'sliders', app: 'pos', rank: 57, shows: (staff) => canIssue(staff, 'bill-and-receipt', 'set-orders-without-a-bowl') },
      refunds: { label: t.refunds.title, icon: 'receipt-x', app: 'finance', rank: 58, shows: (staff) => canIssue(staff, 'bill-and-receipt', 'record-refund') },
      refundReasons: { label: t.refundReasons.title, icon: 'note-pencil', app: 'finance', rank: 59, shows: (staff) => canIssue(staff, 'bill-and-receipt', 'set-refund-reasons') },
    },
    sections: {
      'needs attention': { feature: 'bill-and-receipt', label: t.home.label, rank: 55, shows: mayReadAlerts, lines: async (props) => (await import('./alerts.ts')).attentionLines(props) },
    },
  },
);
