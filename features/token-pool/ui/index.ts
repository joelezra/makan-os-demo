import { bindPages, canList, strings } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';

/**
 * token-pool's ui surface entry, read by the command center's generated
 * features.gen.ts: a lazy page per route of its values entry. Buzzers and
 * clips is the menu's Kiosk entry, for the staff who may read the pool (an
 * owner or an outlet manager); a cashier never manages it.
 */
export const ui = bindPages(
  routes,
  {
    pool: () => import('./pool.tsx'),
  },
  {
    nav: {
      pool: { label: strings.shell.kiosk, icon: 'kiosk', app: 'pos', rank: 45, shows: (staff) => canList(staff, 'token-pool', 'token-pool') },
    },
  },
);
