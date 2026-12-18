import { issuer, reader, type ShownRow } from '@makan/command-center/kit';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature as crewFeature } from '../domain/index.ts';

/** The projections crew's pages read and the commands they send, typed by the manifests (E13). */
export const crew = reader<typeof crewFeature>('crew');
export const crewSends = issuer<typeof crewFeature>('crew');
export const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

/** A crew member as a manager's read answers it: their row, with their name and masked phone. */
export type CrewMemberRow = ShownRow<typeof crewFeature, 'crew-members'>;
