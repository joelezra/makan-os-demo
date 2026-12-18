import { issuer, marketFormat, reader, useShown, useStaffSession, type ShownRow } from '@makan/command-center/kit';
import type { feature as crewFeature } from '../../crew/domain/index.ts';
import { CREW } from '../../crew/domain/values.ts';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature as incentivesFeature } from '../domain/index.ts';
import { INCENTIVES } from '../domain/values.ts';
import { t } from './strings.ts';

/** The projections the incentive pages read and the commands they send, typed by each feature's manifest (E13). */
export const incentives = reader<typeof incentivesFeature>(INCENTIVES.feature);
export const incentivesSends = issuer<typeof incentivesFeature>(INCENTIVES.feature);
const crew = reader<typeof crewFeature>(CREW.feature);
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

/** An incentives projection's row as a read answers it. */
export type IncentivesRow<P extends Parameters<typeof incentives.show>[1]> = ShownRow<typeof incentivesFeature, P>;

/** The market's formats, shared by the incentive pages. */
export const format = marketFormat();

/** What every incentive page reads first: who is signed in, the group's outlets and its crew's names. */
export function useOffice(groupId: string) {
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const outlets = useShown(organisation, groupId, ORGANISATION.outlets, { limit: 500 });
  const members = useShown(crew, groupId, CREW.crewMembers);
  const nameOf = (crewMemberId: string): string => members.rows.find((row) => row.crewMemberId === crewMemberId)?.identity?.name ?? t.common.unnamed;
  const outletName = (outletId: string): string => outlets.rows.find((outlet) => outlet.outletId === outletId)?.name ?? '';
  return { staff, outlets, nameOf, outletName };
}
