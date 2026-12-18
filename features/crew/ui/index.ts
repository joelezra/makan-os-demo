import { bindPages, canList } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { t } from './strings.ts';

/**
 * crew's ui surface entry: the public sign-up page a link opens on a new
 * crew member's phone, and the managers' crew page in the sidebar.
 */
export const ui = bindPages(
  routes,
  {
    crewJoin: () => import('./crew-join.tsx'),
    crewMembers: () => import('./members.tsx'),
  },
  {
    nav: {
      crewMembers: { label: t.members.title, icon: 'users-three', app: 'people', rank: 12, shows: (staff) => canList(staff, 'crew', 'crew-members') },
    },
  },
);
