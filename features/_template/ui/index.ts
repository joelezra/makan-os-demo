import { bindPages } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { t } from './strings.ts';

/** The ui surface entry, read by the command center's generated features.gen.ts: a lazy page per route of the values entry, and the staff pages the sidebar lists. */
export const ui = bindPages(
  routes,
  {
    tally: () => import('./tally.tsx'),
  },
  {
    nav: {
      tally: { label: t.tally.title, icon: 'chart', app: 'setup', rank: 80 },
    },
  },
);
