import { z } from 'zod';
import { CalendarDate, CrewMemberId, GROUP_ROW, Instant, OutletId, RecordId, StaffId, defineProjection } from '@makan/contracts';
import { KdsTicketReceived, LineBumped } from '../../kitchen-display/domain/index.ts';
import { IncentiveSettings, PayoutMonth, ReviewId } from './commands.ts';
import { DutyScored, GoogleReviewRecorded, IncentiveMonthClosed, IncentiveMonthSignedOff, IncentiveRulesSet, RuleResult, TeamResultsScored } from './events.ts';
import { MONTH_STATES, MOST_RULE_VERSIONS, outletDayKey, walletKey } from './values.ts';

const staffOf = (actor: { readonly kind: string; readonly staffId?: string }): z.infer<typeof StaffId> | null => (actor.kind === 'staff' && actor.staffId !== undefined ? StaffId.parse(actor.staffId) : null);

const RulesVersion = IncentiveSettings.extend({ from: CalendarDate });

/** The group's incentive settings, each version with the business day it is in force from: a duty is scored on the version of its business day, so a change never alters a past duty (A8). */
export const incentiveRules = defineProjection({
  name: 'incentive-rules',
  intent: "The group's incentive rules, monthly cap, bad-review stars and payout sign-off, each version with the business day it applies from.",
  staffReads: { 'outlet-manager': 'all' },
  consumes: [IncentiveRulesSet],
  row: z.object({ versions: z.array(RulesVersion), setBy: StaffId.nullable(), setAt: Instant }),
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const kept = (row?.versions ?? []).filter((version) => version.from < event.payload.from);
    return { versions: [...kept, event.payload].slice(-MOST_RULE_VERSIONS), setBy: staffOf(event.actor), setAt: event.eventTime };
  },
});

/** The settings in force on `businessDate`: the latest version from that day or before, or none. */
export function rulesOn(row: z.infer<typeof incentiveRules.row> | undefined, businessDate: string): z.infer<typeof RulesVersion> | undefined {
  return (row?.versions ?? []).filter((version) => version.from <= businessDate).at(-1);
}

const Bump = z.object({ part: z.string(), position: z.number().int(), department: z.string(), bumpedAt: Instant });

/**
 * One row per outlet and business day: each ticket the kitchen took, its
 * deadline, and each bowl, snack or drink marked done with its department
 * and when (A9, individual kitchen efficiency). Every KDS of the outlet takes
 * every ticket and every bump, so each is kept once. Read by `score duty`
 * only.
 */
export const departmentBumps = defineProjection({
  name: 'department-bumps',
  intent: "Each outlet's business day as the kitchen's tickets, their deadlines and each item marked done with its department: what a duty's department on-time rate is scored on.",
  trading: 'all',
  consumes: [KdsTicketReceived, LineBumped],
  row: z.object({ outletId: OutletId, day: CalendarDate, tickets: z.array(z.object({ ticketId: RecordId, deadline: Instant.nullable(), bumps: z.array(Bump) })) }),
  keyOf: (event) => outletDayKey(event.outletId, event.businessDay.date),
  apply: (row, event) => {
    const base = { outletId: event.outletId, day: CalendarDate.parse(event.businessDay.date) };
    const tickets = row?.tickets ?? [];
    const held = tickets.find((ticket) => ticket.ticketId === event.payload.ticketId);
    if (event.kind === KdsTicketReceived.kind) {
      if (held !== undefined && held.deadline !== null) return { ...base, tickets };
      if (held !== undefined) return { ...base, tickets: tickets.map((ticket) => (ticket === held ? { ...ticket, deadline: event.payload.deadline } : ticket)) };
      return { ...base, tickets: [...tickets, { ticketId: event.payload.ticketId, deadline: event.payload.deadline, bumps: [] }] };
    }
    if (event.payload.notComing !== null) return { ...base, tickets };
    const bump = { part: event.payload.unit.part, position: event.payload.unit.position, department: event.payload.department, bumpedAt: event.payload.bumpedAt };
    if (held === undefined) return { ...base, tickets: [...tickets, { ticketId: event.payload.ticketId, deadline: null, bumps: [bump] }] };
    if (held.bumps.some((one) => one.part === bump.part && one.position === bump.position)) return { ...base, tickets };
    return { ...base, tickets: tickets.map((ticket) => (ticket === held ? { ...ticket, bumps: [...ticket.bumps, bump] } : ticket)) };
  },
});

/** The Google reviews a manager entered for an outlet's business day (A9). */
export const googleReviews = defineProjection({
  name: 'google-reviews',
  intent: "The Google reviews entered for each outlet's business day, with their stars and who entered them.",
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  order: 'descending',
  consumes: [GoogleReviewRecorded],
  row: z.object({ outletId: OutletId, reviewedOn: CalendarDate, reviews: z.array(z.object({ reviewId: ReviewId, stars: z.number().int().min(1).max(5), by: StaffId.nullable(), at: Instant })) }),
  query: z.object({ outletId: OutletId.optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => outletDayKey(event.payload.outletId, event.payload.reviewedOn),
  apply: (row, event) => {
    const { outletId, reviewedOn, reviewId, stars } = event.payload;
    return { outletId, reviewedOn, reviews: [...(row?.reviews ?? []), { reviewId, stars, by: staffOf(event.actor), at: event.eventTime }] };
  },
});

/** One row per outlet and business day: each duty scored there, with what it earned and the correction it was scored on, and which team measures are settled (A9 team). Read by `score duty` and `settle team results`. */
export const incentiveDays = defineProjection({
  name: 'incentive-days',
  intent: "Each outlet's business day as the crew whose duties there were scored, what each duty earned, and the team rules already settled for it.",
  consumes: [DutyScored, TeamResultsScored],
  row: z.object({
    outletId: OutletId,
    businessDate: CalendarDate,
    crew: z.array(CrewMemberId),
    duties: z.array(z.object({ attendanceId: RecordId, earnedSen: z.number().int().min(0), correctedAt: Instant.nullable() })),
    settled: z.array(z.string()),
  }),
  keyOf: (event) => outletDayKey(event.payload.outletId, event.payload.businessDate),
  apply: (row, event) => {
    const { outletId, businessDate, crewMemberId } = event.payload;
    const day = row ?? { outletId, businessDate, crew: [], duties: [], settled: [] };
    const crew = day.crew.includes(crewMemberId) ? day.crew : [...day.crew, crewMemberId];
    if (event.kind === 'duty scored') {
      const { attendanceId, earnedSen, correctedAt } = event.payload;
      return { ...day, crew, duties: [...day.duties.filter((duty) => duty.attendanceId !== attendanceId), { attendanceId, earnedSen, correctedAt }] };
    }
    const measures = event.payload.results.map((result) => result.measure).filter((measure) => !day.settled.includes(measure));
    return { ...day, settled: [...day.settled, ...measures] };
  },
});

const WalletEntry = z.object({ source: z.enum(['duty', 'team']), attendanceId: RecordId.nullable(), outletId: OutletId, businessDate: CalendarDate, results: z.array(RuleResult), earnedSen: z.number().int().min(0), at: Instant });

const incentiveWallets = defineProjection({
  name: 'incentive-wallets',
  intent: "Each crew member's incentive wallet per payout month: what each duty and team day earned, each rule's result, and the month's total so far.",
  staffReads: { 'operations-manager': 'all' },
  crewField: 'crewMemberId',
  order: 'descending',
  consumes: [DutyScored, TeamResultsScored],
  row: z.object({ crewMemberId: CrewMemberId, month: PayoutMonth, earnedSen: z.number().int().min(0), entries: z.array(WalletEntry) }),
  keyOf: (event) => walletKey(event.payload.crewMemberId, event.payload.month),
  apply: (row, event) => {
    const { crewMemberId, month, outletId, businessDate, results, earnedSen } = event.payload;
    const wallet = row ?? { crewMemberId, month, earnedSen: 0, entries: [] };
    if (event.kind === 'team results scored') return { ...wallet, earnedSen: wallet.earnedSen + earnedSen, entries: [...wallet.entries, { source: 'team' as const, attendanceId: null, outletId, businessDate, results, earnedSen, at: event.eventTime }] };
    const { attendanceId, replacesSen } = event.payload;
    const entry = { source: 'duty' as const, attendanceId, outletId, businessDate, results, earnedSen, at: event.eventTime };
    return { ...wallet, earnedSen: wallet.earnedSen + earnedSen - replacesSen, entries: [...wallet.entries.filter((held) => held.attendanceId !== attendanceId), entry] };
  },
});

const addedTo = (totals: readonly { readonly crewMemberId: CrewMemberId; readonly earnedSen: number }[], crewMemberId: CrewMemberId, sen: number) =>
  totals.some((total) => total.crewMemberId === crewMemberId) ? totals.map((total) => (total.crewMemberId === crewMemberId ? { crewMemberId, earnedSen: total.earnedSen + sen } : total)) : [...totals, { crewMemberId, earnedSen: sen }];

/** Each payout month's totals per crew member and where the month stands: open, waiting on a sign-off, or final (A11). */
export const incentiveMonths = defineProjection({
  name: 'incentive-months',
  intent: "Each payout month's incentive total per crew member, and whether it is open, waiting on a manager's sign-off, or final.",
  staffReads: { 'operations-manager': 'all' },
  order: 'descending',
  consumes: [DutyScored, TeamResultsScored, IncentiveMonthClosed, IncentiveMonthSignedOff],
  row: z.object({ month: PayoutMonth, state: z.enum(MONTH_STATES), totals: z.array(z.object({ crewMemberId: CrewMemberId, earnedSen: z.number().int().min(0) })), closedAt: Instant.nullable(), signedOffBy: StaffId.nullable() }),
  keyOf: (event) => event.payload.month,
  apply: (row, event) => {
    const month = row ?? { month: event.payload.month, state: 'open' as const, totals: [], closedAt: null, signedOffBy: null };
    switch (event.kind) {
      case 'incentive month closed':
        return { ...month, state: event.payload.awaitingSignOff ? ('awaiting sign-off' as const) : ('final' as const), closedAt: event.eventTime };
      case 'incentive month signed off':
        return { ...month, state: 'final' as const, signedOffBy: staffOf(event.actor) };
      case 'duty scored':
        return { ...month, totals: addedTo(month.totals, event.payload.crewMemberId, event.payload.earnedSen - event.payload.replacesSen) };
      case 'team results scored':
        return { ...month, totals: addedTo(month.totals, event.payload.crewMemberId, event.payload.earnedSen) };
    }
  },
});

export const projections = [incentiveRules, departmentBumps, googleReviews, incentiveDays, incentiveWallets, incentiveMonths] as const;
