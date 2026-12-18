import { reader, type ProjectionName, type ShownRow } from '@makan/command-center/kit';
import type { feature as gameFeature } from '../domain/index.ts';
import type { feature as crmFeature } from '../../crm/domain/index.ts';
import type { feature as menuFeature } from '../../menu-catalogue/domain/index.ts';
import { MENU } from '../../menu-catalogue/domain/values.ts';
import { CRM } from '../../crm/domain/values.ts';

/** The readers the game's staff pages use: the game's own rows, the menu's ingredients and crm's game campaigns and rewards. */
export const game = reader<typeof gameFeature>('bowl-weight-game');
export const crm = reader<typeof crmFeature>(CRM.feature);
export const menu = reader<typeof menuFeature>(MENU.feature);

export type GameRow<P extends ProjectionName<typeof gameFeature>> = ShownRow<typeof gameFeature, P>;
export type CrmRow<P extends ProjectionName<typeof crmFeature>> = ShownRow<typeof crmFeature, P>;
export type MenuRow<P extends ProjectionName<typeof menuFeature>> = ShownRow<typeof menuFeature, P>;
