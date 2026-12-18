import { bindSitePages } from '@makan/command-center/kit/site';
import { routes } from '../domain/values.ts';

/** The game's page on the ordering site: one lazy page, so the site's other pages never download it. */
export const site = bindSitePages(routes, { play: () => import('./play.tsx') });
