import { issuer, reader, type ShownRow } from '@makan/command-center/kit';
import type { feature as crewFeature } from '../../crew/domain/index.ts';
import { CREW } from '../../crew/domain/values.ts';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature as rosterFeature } from '../domain/index.ts';

/** The projections roster's pages read and the commands they send, typed by each feature's manifest (E13). */
export const roster = reader<typeof rosterFeature>('roster');
export const rosterSends = issuer<typeof rosterFeature>('roster');
export const crew = reader<typeof crewFeature>(CREW.feature);
export const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

/** A roster projection's row as a read answers it. */
export type RosterRow<P extends Parameters<typeof roster.show>[1]> = ShownRow<typeof rosterFeature, P>;
/** A crew member as a read answers it: their row, with their name and masked phone. */
export type CrewRow = ShownRow<typeof crewFeature, typeof CREW.crewMembers>;
