import { reader, type ProjectionName, type ShownRow } from '@makan/command-center/kit';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature as crmFeature } from '../domain/index.ts';
import type { feature as menuFeature } from '../../menu-catalogue/domain/index.ts';
import { MENU } from '../../menu-catalogue/domain/values.ts';

/** The projections crm's pages read, typed by each feature's manifest (E13). */
export const crm = reader<typeof crmFeature>('crm');
export const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);
/** The menu's items, which an automatic offer's free item names. */
export const menu = reader<typeof menuFeature>(MENU.feature);

/** A crm projection's row as a read answers it. */
export type CrmRow<P extends ProjectionName<typeof crmFeature>> = ShownRow<typeof crmFeature, P>;
/** An organisation projection's row as a read answers it. */
export type OrganisationRow<P extends ProjectionName<typeof organisationFeature>> = ShownRow<typeof organisationFeature, P>;
