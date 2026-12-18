import { bindPages, canIssue } from '@makan/command-center/kit';
import { MENU_ITEM_LIST, routes } from '../domain/values.ts';
import { t } from './strings.ts';

/** The ui surface entry, read by the command center's generated features.gen.ts: the menu item list, in the sidebar for the staff who may change it. */
export const ui = bindPages(
  routes,
  {
    items: () => import('./items.tsx'),
  },
  {
    nav: {
      items: { label: t.items.title, icon: 'list-bullets', app: 'pos', rank: 48, shows: (staff) => canIssue(staff, MENU_ITEM_LIST.feature, 'set-menu-item-source-ids') },
    },
  },
);
