import { bindPages } from '@makan/command-center/kit';
import { DEFAULT_TOOLKIT_MODE, routes, toolkitShows } from '../domain/values.ts';
import { t } from './strings.ts';
import { feedback } from './reads.ts';

/**
 * The ui surface entry: the inbox page, its place in the sidebar (owners),
 * and the toolkit layer over every page. The layer's gate reads the switch
 * row and decides with `toolkitShows`; only a yes imports toolkit.tsx, so
 * nobody else downloads the toolkit's code.
 */
export const ui = bindPages(
  routes,
  {
    inbox: () => import('./inbox.tsx'),
  },
  {
    nav: {
      inbox: { label: t.inbox.title, icon: 'tray', app: 'setup', rank: 90, shows: (staff) => staff.role === 'owner' },
    },
    layer: {
      shows: async (staff) => {
        const answer = await feedback.show(staff.groupId, 'feedback-switch');
        const row = answer.outcome === 'rows' ? answer.rows[0] : undefined;
        return toolkitShows({ environment: staff.environment, mode: row?.mode ?? DEFAULT_TOOLKIT_MODE, testers: row?.testers ?? [], staffId: staff.staffId });
      },
      load: () => import('./toolkit.tsx'),
    },
  },
);
