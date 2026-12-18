import { issuer, reader } from '@makan/command-center/kit';
import type { feature as menuFeature } from '../../menu-catalogue/domain/index.ts';
import { MENU } from '../../menu-catalogue/domain/values.ts';
import type { feature as orderingSiteFeature } from '../../ordering-site/domain/index.ts';
import { ORDERING_SITE } from '../../ordering-site/domain/values.ts';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature as kitchenFeature } from '../domain/index.ts';

/** The projections the kitchen pages read, typed by each feature's manifest (E13). */
export const kitchen = reader<typeof kitchenFeature>('kitchen-display');
export const menu = reader<typeof menuFeature>(MENU.feature);
export const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);
export const orderingSite = reader<typeof orderingSiteFeature>(ORDERING_SITE.feature);

/** Says which kitchen commands a staff member may issue, as the cloud would answer (Kitchen settings shows its form only to who may save it). */
export const kitchenIssuer = issuer<typeof kitchenFeature>('kitchen-display');

/** Issues the ordering site's commands a kitchen page sets: the delivery target (Kitchen settings). */
export const orderingSiteIssuer = issuer<typeof orderingSiteFeature>(ORDERING_SITE.feature);
