import { bindPages, canList } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { t } from './strings.ts';

/** The ui surface entry, read by the command center's generated features.gen.ts: the Staff page, in the sidebar for whoever may list the staff accounts (an owner, an operations manager). */
export const ui = bindPages(
  routes,
  {
    staff: () => import('./staff.tsx'),
  },
  {
    nav: {
      staff: { label: t.page.title, icon: 'id-badge', app: 'people', rank: 83, shows: (staff) => canList(staff, 'staff', 'staff-list') },
    },
  },
);
