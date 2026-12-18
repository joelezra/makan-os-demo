import { bindPages, canIssue, canList } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { t } from './strings.ts';

/** incentives' ui surface entry: the rules, the Google reviews and the months, in the managers' sidebar; the crew member's wallet on the staff app. */
export const ui = bindPages(
  routes,
  {
    incentiveRules: () => import('./rules.tsx'),
    googleReviews: () => import('./reviews.tsx'),
    incentiveMonths: () => import('./months.tsx'),
  },
  {
    nav: {
      incentiveRules: { label: t.rules.title, icon: 'hand-coins', app: 'people', rank: 17, shows: (staff) => canIssue(staff, 'incentives', 'set-incentive-rules') },
      googleReviews: { label: t.reviews.title, icon: 'star', app: 'guests', rank: 18, shows: (staff) => canList(staff, 'incentives', 'google-reviews') },
      incentiveMonths: { label: t.months.title, icon: 'wallet', app: 'people', rank: 19, shows: (staff) => canList(staff, 'incentives', 'incentive-months') },
    },
    sections: {
      'staff app': { feature: 'incentives', label: t.wallet.label, rank: 10, lines: async (props) => (await import('./wallet.ts')).staffAppLines(props) },
    },
  },
);
