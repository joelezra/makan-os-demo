import { z } from 'zod';
import { CalendarDate, CrewMemberId, GROUP_KIND, Instant, OutletId, RecordId, defineEvent } from '@makan/contracts';
import { IncentiveSettings, PayoutMonth, ReviewId, RuleId, RuleName } from './commands.ts';
import { MEASURES } from './values.ts';

/**
 * One rule's result for a duty or a team day (A10): the on-time rate it
 * measured (none when no order counted), the bad reviews it found (for the
 * review rule), whether it was met and what it added to the wallet, which
 * the monthly cap may have cut.
 */
export const RuleResult = z.object({
  ruleId: RuleId,
  name: RuleName,
  measure: z.enum(MEASURES),
  ratePercent: z.number().int().min(0).max(100).nullable(),
  badReviews: z.number().int().min(0).nullable(),
  met: z.boolean(),
  earnedSen: z.number().int().min(0),
});

const ClosedMonthCrewTotal = z.object({ crewMemberId: CrewMemberId, earnedSen: z.number().int().min(0) });

/**
 * Incentive events (fnb-pos docs/spec/staff-app.md A8 to A11) name crew
 * members by id, never their phone or name. Group scope: the outlet, where
 * there is one, is in the payload.
 */
export const IncentiveRulesSet = defineEvent({
  kind: 'incentive rules set',
  version: 1,
  intent: "The group's incentive rules, monthly cap, bad-review stars and payout sign-off changed, in force from business day `from`; the actor is the owner or operations manager.",
  payload: IncentiveSettings.extend({ from: CalendarDate }),
  traits: GROUP_KIND,
});

export const GoogleReviewRecorded = defineEvent({
  kind: 'google review recorded',
  version: 1,
  intent: "A manager entered a Google review's stars for an outlet's business day; the actor is the manager.",
  payload: z.object({ reviewId: ReviewId, outletId: OutletId, reviewedOn: CalendarDate, stars: z.number().int().min(1).max(5) }),
  traits: GROUP_KIND,
});

export const DutyScored = defineEvent({
  kind: 'duty scored',
  version: 1,
  intent: "A crew member's closed attendance was scored on the individual rules in force that business day: each rule's result and what the duty added to their wallet for the month, up to the cap. A manager's correction before the month closed scores it again: the correction it follows, and what the earlier score paid, which this one replaces. The actor is the system.",
  payload: z.object({ attendanceId: RecordId, crewMemberId: CrewMemberId, outletId: OutletId, businessDate: CalendarDate, month: PayoutMonth, results: z.array(RuleResult), earnedSen: z.number().int().min(0), correctedAt: Instant.nullable(), replacesSen: z.number().int().min(0) }),
  traits: GROUP_KIND,
});

export const TeamResultsScored = defineEvent({
  kind: 'team results scored',
  version: 1,
  intent: "An outlet's team rules for a business day were scored for one crew member who worked a duty there that day (the outlet on-time rate when the day closed, the Google reviews when the next day closed): each rule's result and what it added to their wallet, up to the cap. The actor is the system.",
  payload: z.object({ crewMemberId: CrewMemberId, outletId: OutletId, businessDate: CalendarDate, month: PayoutMonth, results: z.array(RuleResult), earnedSen: z.number().int().min(0) }),
  traits: GROUP_KIND,
});

export const IncentiveMonthClosed = defineEvent({
  kind: 'incentive month closed',
  version: 1,
  intent: "A payout month closed: each crew member's total for payroll, final, or waiting on a manager's sign-off when that is on. The actor is the owner or operations manager.",
  payload: z.object({ month: PayoutMonth, totals: z.array(ClosedMonthCrewTotal), awaitingSignOff: z.boolean() }),
  traits: GROUP_KIND,
});

export const IncentiveMonthSignedOff = defineEvent({
  kind: 'incentive month signed off',
  version: 1,
  intent: "A manager signed off a closed month's totals, which are now final. The actor is the owner or operations manager.",
  payload: z.object({ month: PayoutMonth }),
  traits: GROUP_KIND,
});

export const events = [IncentiveRulesSet, GoogleReviewRecorded, DutyScored, TeamResultsScored, IncentiveMonthClosed, IncentiveMonthSignedOff] as const;
