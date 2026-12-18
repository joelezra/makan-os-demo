import { bindSitePages } from '@makan/command-center/kit/site';
import { routes } from '../domain/values.ts';

/** The ordering site's own pages, the `entry: 'site'` routes of domain/values.ts, each loaded only when opened. */
export const site = bindSitePages(routes, { order: () => import('./order.tsx') });
