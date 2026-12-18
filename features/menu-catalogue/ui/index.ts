import { bindPages, canIssue, canList } from '@makan/command-center/kit';
import { MENU, routes } from '../domain/values.ts';
import { t } from './strings.ts';

/** The ui surface entry, read by the command center's generated features.gen.ts: the group's menu and the outlet's sold-out list, in the sidebar for the staff who may read them. */
export const ui = bindPages(
  routes,
  {
    menu: () => import('./menu.tsx'),
    soldOut: () => import('./sold-out.tsx'),
    item: () => import('./item.tsx'),
  },
  {
    nav: {
      menu: { label: t.menu.title, icon: 'menu', app: 'pos', rank: 49, shows: (staff) => canIssue(staff, MENU.feature, 'set-listing') },
      soldOut: { label: t.soldOut.title, icon: 'sold-out', app: 'pos', rank: 50, shows: (staff) => canList(staff, MENU.feature, MENU.soldOutItems) },
    },
  },
);
