import { CalendarDate, GROUP_ROW, accept, calendarDateAt, deciderFor, isBefore, marketAt, refuse, row, type Instant } from '@makan/contracts';
import { kitchenOrdersBusinessDay } from '../../kitchen-display/domain/index.ts';
import { market, outlets } from '../../organisation/domain/index.ts';
import { attendance, duties, rosterSettings } from '../../roster/domain/index.ts';
import type { z } from 'zod';
import { PayoutMonth, type IncentiveRule } from './commands.ts';
import { DutyScored, GoogleReviewRecorded, IncentiveMonthClosed, IncentiveMonthSignedOff, IncentiveRulesSet, TeamResultsScored, type RuleResult } from './events.ts';
import type { declared } from './manifest.ts';
import { googleReviews, incentiveDays, incentiveMonths, incentiveRules, departmentBumps, rulesOn } from './projections.ts';
import { SCOPE_OF, dayAfter, dayBefore, lastDateOf, monthOf, outletDayKey, sameDepartment, type Measure } from './values.ts';

const { on, define } = deciderFor<typeof declared>();

type Rule = z.infer<typeof IncentiveRule>;
type Result = z.infer<typeof RuleResult>;
type MonthRow = z.infer<typeof incentiveMonths.row>;

const appliesAt = (rule: Rule, outletId: string, scope: 'individual' | 'team'): boolean => SCOPE_OF[rule.measure] === scope && (rule.outletIds.length === 0 || rule.outletIds.some((id) => id === outletId));

const percentOf = (part: number, whole: number): number | null => (whole === 0 ? null : Math.floor((part * 100) / whole));

const onTimeBy = (deadline: Instant, done: Instant): boolean => !isBefore(deadline, done);

const earnedSoFar = (month: MonthRow | undefined, crewMemberId: string): number => month?.totals.find((total) => total.crewMemberId === crewMemberId)?.earnedSen ?? 0;

function paidUpToCap(measured: readonly { readonly rule: Rule; readonly ratePercent: number | null; readonly badReviews: number | null; readonly met: boolean }[], capSen: number, soFarSen: number): { results: Result[]; earnedSen: number } {
  let room = Math.max(0, capSen - soFarSen);
  const results = measured.map(({ rule, ratePercent, badReviews, met }) => {
    const earnedSen = met ? Math.min(rule.amountSen, room) : 0;
    room -= earnedSen;
    return { ruleId: rule.ruleId, name: rule.name, measure: rule.measure, ratePercent, badReviews, met, earnedSen };
  });
  return { results, earnedSen: results.reduce((sum, result) => sum + result.earnedSen, 0) };
}

const rateMet = (rule: Rule, ratePercent: number | null): boolean => ratePercent !== null && ratePercent >= (rule.targetPercent ?? 100);

const isMeasure = (measure: Measure) => (rule: Rule) => rule.measure === measure;

/**
 * Pure: state in through `load`, a decision out (fnb-pos
 * docs/spec/staff-app.md A8 to A11). A duty and a team day are scored on the
 * rules in force on their business day, and what they earn never takes a
 * crew member's month past the cap.
 */
export const decider = define({
  'set incentive rules': on('set incentive rules', {
    load: () => ({ market: row(market, GROUP_ROW) }),
    decide(state, command) {
      const { rules } = command.body;
      if (new Set(rules.map((rule) => rule.ruleId)).size !== rules.length || new Set(rules.map((rule) => rule.name.toLowerCase())).size !== rules.length) return refuse('rule named twice');
      if (rules.some((rule) => (rule.measure === 'no bad review') !== (rule.targetPercent === null))) return refuse('target does not fit the measure');
      const today = calendarDateAt(command.issuedAt, marketAt(undefined, state.market?.market).utcOffsetMinutes);
      return accept([IncentiveRulesSet.emit({ ...command.body, from: CalendarDate.parse(dayAfter(today)) }, {})]);
    },
  }),

  'record google review': on('record google review', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), day: row(googleReviews, outletDayKey(command.body.outletId, command.body.reviewedOn)), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      if (state.day?.reviews.some((review) => review.reviewId === command.body.reviewId) === true) return refuse('review already recorded');
      const today = calendarDateAt(command.issuedAt, marketAt(state.outlet, state.market?.market).utcOffsetMinutes);
      if (command.body.reviewedOn > today) return refuse('day not yet traded');
      return accept([GoogleReviewRecorded.emit(command.body, {})]);
    },
  }),

  'score duty': on('score duty', {
    load: (command) => ({
      held: row(attendance, command.body.attendanceId),
      duty: row(duties, command.body.dutyId ?? ''),
      settings: row(rosterSettings, GROUP_ROW),
      rules: row(incentiveRules, GROUP_ROW),
      kitchen: row(departmentBumps, outletDayKey(command.body.outletId, command.body.businessDate)),
      day: row(incentiveDays, outletDayKey(command.body.outletId, command.body.businessDate)),
      month: row(incentiveMonths, monthOf(command.body.businessDate)),
      outlet: row(outlets, command.body.outletId),
      market: row(market, GROUP_ROW),
    }),
    decide(state, command) {
      const { attendanceId, outletId, dutyId, businessDate } = command.body;
      const held = state.held;
      if (held === undefined || held.outletId !== outletId || held.dutyId !== dutyId) return refuse('unknown attendance');
      const from = held.correction?.clockedInAt ?? held.clockedInAt;
      const to = held.correction === null ? held.clockedOutAt : held.correction.clockedOutAt;
      if (to === null) return refuse('attendance still open');
      const prior = state.day?.duties.find((duty) => duty.attendanceId === attendanceId);
      const correctedAt = held.correction?.at ?? null;
      if (prior !== undefined && (correctedAt === null || prior.correctedAt === correctedAt)) return refuse('duty already scored');
      const date = dutyId === null ? calendarDateAt(held.clockedInAt, marketAt(state.outlet, state.market?.market).utcOffsetMinutes) : state.duty?.businessDate;
      if (date !== businessDate) return refuse('wrong business day');
      const month = monthOf(businessDate);
      if (state.month !== undefined && state.month.state !== 'open') return refuse('incentive month closed');
      const version = rulesOn(state.rules, businessDate);
      const label = state.duty?.roleLabel ?? null;
      const department = label === null ? null : (state.settings?.roleLabels.find((one) => one.label === label)?.department ?? null);
      const measured = (version?.rules ?? [])
        .filter((rule) => appliesAt(rule, outletId, 'individual'))
        .filter(isMeasure('department on time'))
        .map((rule) => {
          const units = department === null ? [] : (state.kitchen?.tickets ?? []).flatMap((ticket) => (ticket.deadline === null ? [] : ticket.bumps.filter((bump) => sameDepartment(department, bump.department) && !isBefore(bump.bumpedAt, from) && !isBefore(to, bump.bumpedAt)).map((bump) => ({ deadline: ticket.deadline as Instant, bumpedAt: bump.bumpedAt }))));
          const ratePercent = percentOf(units.filter((unit) => onTimeBy(unit.deadline, unit.bumpedAt)).length, units.length);
          return { rule, ratePercent, badReviews: null, met: rateMet(rule, ratePercent) };
        });
      const replacesSen = prior?.earnedSen ?? 0;
      const { results, earnedSen } = paidUpToCap(measured, version?.monthlyCapSen ?? 0, earnedSoFar(state.month, held.crewMemberId) - replacesSen);
      return accept([DutyScored.emit({ attendanceId, crewMemberId: held.crewMemberId, outletId, businessDate, month: PayoutMonth.parse(month), results, earnedSen, correctedAt, replacesSen }, {})]);
    },
  }),

  'settle team results': on('settle team results', {
    load: (command) => {
      const { outletId, businessDate } = command.body;
      const before = dayBefore(businessDate);
      return {
        rules: row(incentiveRules, GROUP_ROW),
        day: row(incentiveDays, outletDayKey(outletId, businessDate)),
        dayBefore: row(incentiveDays, outletDayKey(outletId, before)),
        orders: row(kitchenOrdersBusinessDay, outletDayKey(outletId, businessDate)),
        reviews: row(googleReviews, outletDayKey(outletId, before)),
        month: row(incentiveMonths, monthOf(businessDate)),
        monthBefore: row(incentiveMonths, monthOf(before)),
      };
    },
    decide(state, command) {
      const { outletId, businessDate } = command.body;
      const before = dayBefore(businessDate);
      const scored = (date: string, day: typeof state.day, month: typeof state.month, measure: Measure, measureOf: (rule: Rule) => { ratePercent: number | null; badReviews: number | null; met: boolean }) => {
        if (day === undefined || day.settled.includes(measure) || (month !== undefined && month.state !== 'open')) return [];
        const version = rulesOn(state.rules, date);
        const rules = (version?.rules ?? []).filter((rule) => appliesAt(rule, outletId, 'team')).filter(isMeasure(measure));
        if (rules.length === 0) return [];
        const measured = rules.map((rule) => ({ rule, ...measureOf(rule) }));
        return day.crew.map((crewMemberId) => {
          const { results, earnedSen } = paidUpToCap(measured, version?.monthlyCapSen ?? 0, earnedSoFar(month, crewMemberId));
          return TeamResultsScored.emit({ crewMemberId, outletId, businessDate: day.businessDate, month: PayoutMonth.parse(monthOf(date)), results, earnedSen }, {});
        });
      };
      const orders = state.orders?.orders ?? [];
      const onTime = orders.filter((order) => order.readyAt !== null && onTimeBy(order.deadline, order.readyAt)).length;
      const outletRate = percentOf(onTime, orders.length);
      const stars = rulesOn(state.rules, before)?.badReviewStars ?? 0;
      const bad = (state.reviews?.reviews ?? []).filter((review) => review.stars < stars).length;
      return accept([
        ...scored(businessDate, state.day, state.month, 'outlet on time', (rule) => ({ ratePercent: outletRate, badReviews: null, met: rateMet(rule, outletRate) })),
        ...scored(before, state.dayBefore, state.monthBefore, 'no bad review', () => ({ ratePercent: null, badReviews: bad, met: bad === 0 })),
      ]);
    },
  }),

  'close incentive month': on('close incentive month', {
    load: (command) => ({ month: row(incentiveMonths, command.body.month), rules: row(incentiveRules, GROUP_ROW), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      const { month } = command.body;
      if (state.month !== undefined && state.month.state !== 'open') return refuse('incentive month already closed');
      const today = calendarDateAt(command.issuedAt, marketAt(undefined, state.market?.market).utcOffsetMinutes);
      const last = lastDateOf(month);
      if (today <= last) return refuse('month not over');
      const awaitingSignOff = rulesOn(state.rules, last)?.payoutSignOff ?? false;
      return accept([IncentiveMonthClosed.emit({ month, totals: state.month?.totals ?? [], awaitingSignOff }, {})]);
    },
  }),

  'sign off incentive month': on('sign off incentive month', {
    load: (command) => ({ month: row(incentiveMonths, command.body.month) }),
    decide(state, command) {
      if (state.month === undefined || state.month.state === 'open') return refuse('incentive month not closed');
      if (state.month.state === 'final') return refuse('incentive month already final');
      return accept([IncentiveMonthSignedOff.emit({ month: command.body.month }, {})]);
    },
  }),
});
