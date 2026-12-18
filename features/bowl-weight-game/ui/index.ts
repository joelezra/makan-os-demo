import { bindPages, canIssue } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { t } from './strings.ts';

/**
 * The game's ui surface entry, read by the command center's generated
 * features.gen.ts: the owner's settings (grams per kiap, how the game runs,
 * its rewards) and its results. The game page itself is the ordering site's
 * (site.ts).
 */
export const ui = bindPages(
  routes,
  {
    settings: () => import('./settings.tsx'),
    results: () => import('./results.tsx'),
  },
  {
    nav: {
      settings: { label: t.nav.settings, icon: 'game-controller', app: 'pos', rank: 70, shows: (staff) => canIssue(staff, 'bowl-weight-game', 'set-game-settings') },
      results: { label: t.nav.results, icon: 'trophy', app: 'pos', rank: 71, shows: (staff) => canIssue(staff, 'bowl-weight-game', 'set-game-settings') },
    },
  },
);
