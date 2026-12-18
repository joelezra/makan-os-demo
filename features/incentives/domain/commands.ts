import { z } from 'zod';
import { CalendarDate, OPERATIONS_GATE, OUTLET_ID_GATE, OutletId, RecordId, defineCommand } from '@makan/contracts';
import { AMOUNT_SEN, BAD_REVIEW_STARS, MEASURES, MONTHLY_CAP_SEN, MONTH_PATTERN, MOST_RULES, TARGET_PERCENT } from './values.ts';

/** An incentive rule's id, kept across changes so a duty's result names the rule it met. */
export const RuleId = RecordId;

/** A rule's name as crew read it on their summary ("Kitchen on time"), in the owner's words (A8). */
export const RuleName = z.string().trim().min(1).max(40).brand<'RuleName'>();

/** A payout month, YYYY-MM (A11). */
export const PayoutMonth = z.string().regex(MONTH_PATTERN).brand<'PayoutMonth'>();

const SenAmount = (bounds: { readonly min: number; readonly max: number }) => z.number().int().min(bounds.min).max(bounds.max);

/** One incentive rule (A8): what it measures, the on-time percentage it asks for (none for the review rule), what it earns when met and the outlets it applies at (none named: every outlet). */
export const IncentiveRule = z.object({
  ruleId: RuleId,
  name: RuleName,
  measure: z.enum(MEASURES),
  targetPercent: z.number().int().min(TARGET_PERCENT.min).max(TARGET_PERCENT.max).nullable(),
  amountSen: SenAmount(AMOUNT_SEN),
  outletIds: z.array(OutletId).max(50),
});

/** The group's incentive settings (A8, A11, J02): the rules, the monthly cap per crew member, the stars below which a review is bad, and whether a month's totals wait for a manager's sign-off (off by default). */
export const IncentiveSettings = z.object({
  rules: z.array(IncentiveRule).max(MOST_RULES),
  monthlyCapSen: SenAmount(MONTHLY_CAP_SEN),
  badReviewStars: z.number().int().min(BAD_REVIEW_STARS.min).max(BAD_REVIEW_STARS.max),
  payoutSignOff: z.boolean(),
});

/** A Google review entered by hand: its id here, never Google's (A9). */
export const ReviewId = RecordId;

export const SetIncentiveRules = defineCommand({
  kind: 'set incentive rules',
  intent: "An owner or an operations manager sets the group's incentive rules, the monthly cap per crew member, the bad-review stars and whether payouts wait for a sign-off (A8, A11, J02). The change applies from the next business day; a past duty's result never changes.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: IncentiveSettings,
});

export const RecordGoogleReview = defineCommand({
  kind: 'record google review',
  intent: "A manager of the outlet enters a Google review's stars for a business day there, so the team's review rule is met only on a day with no bad review (A9).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ reviewId: ReviewId, outletId: OutletId, reviewedOn: CalendarDate, stars: z.number().int().min(1).max(5) }),
});

export const ScoreDuty = defineCommand({
  kind: 'score duty',
  intent: "Scores a closed attendance on the individual rules in force on its business day, and adds what it earned to the crew member's wallet up to the monthly cap (A9, A10). Issued when a crew member clocks out, and again when a manager corrects the attendance before its month closes.",
  actorKinds: ['system'],
  schema: z.object({ attendanceId: RecordId, outletId: OutletId, dutyId: RecordId.nullable(), businessDate: CalendarDate }),
});

export const SettleTeamResults = defineCommand({
  kind: 'settle team results',
  intent: "When an outlet's business day closes, scores the team rules: that day's outlet on-time rate and the day before's Google reviews, each for everyone who worked a duty there that day, into their wallets up to the monthly cap (A9, A10).",
  actorKinds: ['system'],
  schema: z.object({ outletId: OutletId, businessDate: CalendarDate }),
});

export const CloseIncentiveMonth = defineCommand({
  kind: 'close incentive month',
  intent: "An owner or an operations manager closes a payout month once it is over: each crew member's total is listed for payroll, final at once, or waiting on a sign-off when that is on (A11).",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ month: PayoutMonth }),
});

export const SignOffIncentiveMonth = defineCommand({
  kind: 'sign off incentive month',
  intent: "An owner or an operations manager signs off a closed month's totals, which makes them final (A11; only when sign-off is on).",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ month: PayoutMonth }),
});

export const commands = [SetIncentiveRules, RecordGoogleReview, ScoreDuty, SettleTeamResults, CloseIncentiveMonth, SignOffIncentiveMonth] as const;
