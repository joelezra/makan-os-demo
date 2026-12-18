import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { addDaysToDate, minutesBetween, wallClockAt, type Instant, type MarketFacts } from '@makan/contracts';
import type { PersonaliseFeature } from '../../../seams/personalise/port/index.ts';
import type { SegmentRule } from './commands.ts';
import type { MemberActivityRow, MemberRow } from './projections.ts';
import { WEEKDAYS } from './values.ts';

export interface SegmentFacts {
  readonly member: MemberRow;
  readonly activity: MemberActivityRow | undefined;
  readonly at: Instant;
  /** The group's market: "today" and "N days ago" are read in its clock. */
  readonly local: MarketFacts;
}

const visitsSince = (activity: MemberActivityRow | undefined, fromDate: string, toDate?: string) =>
  (activity?.visitDays ?? []).filter((day) => day > fromDate && (toDate === undefined || day <= toDate)).length;

export function inSegment(rule: SegmentRule, facts: SegmentFacts): boolean {
  const { member, activity, at, local } = facts;
  const today = wallClockAt(at, local.utcOffsetMinutes).date;
  const daysAgo = (days: number) => addDaysToDate(today, -days);
  switch (rule.kind) {
    case 'everyone':
      return true;
    case 'joined within':
      return minutesBetween(member.joinedAt, at) <= rule.days * 1440;
    case 'sleeping': {
      const last = activity?.visitDays.at(-1);
      return last === undefined ? minutesBetween(member.joinedAt, at) > rule.days * 1440 : last <= daysAgo(rule.days);
    }
    case 'visited once only':
      return activity?.visitDays.length === 1;
    case 'regular':
      return visitsSince(activity, daysAgo(rule.withinDays)) >= rule.visits;
    case 'lapsing regular':
      return visitsSince(activity, daysAgo(rule.withinDays * 2), daysAgo(rule.withinDays)) >= rule.visits && visitsSince(activity, daysAgo(rule.withinDays)) < rule.visits;
    case 'redeems vouchers':
      return (activity?.redeemed ?? 0) >= rule.atLeast;
    case 'never redeems':
      return (activity?.issued ?? 0) >= rule.afterIssued && (activity?.redeemed ?? 0) === 0;
    case 'visits outlet':
      return (activity?.visitsByOutlet[rule.outletId] ?? 0) > 0;
    case 'usually visits': {
      const total = activity?.visitDays.length ?? 0;
      if (activity === undefined || total === 0) return false;
      const onDays = rule.window.weekdays.reduce((sum, day) => sum + (activity.visitsByWeekday[WEEKDAYS.indexOf(day)] ?? 0), 0);
      const hours = rule.window.hours;
      const inHours = hours === null ? total : activity.visitsByHour.reduce((sum, n, hour) => (hour >= Number(hours.from.slice(0, 2)) && hour < Number(hours.until.slice(0, 2)) ? sum + n : sum), 0);
      return onDays * 2 > total && inHours * 2 > total;
    }
    case 'consented':
      return member.erasedAt === null && member.consent?.channels[rule.channel] === true;
    case 'all of':
      return rule.rules.every((each) => inSegment(each, facts));
    case 'any of':
      return rule.rules.some((each) => inSegment(each, facts));
    case 'not':
      return !inSegment(rule.rule, facts);
  }
}

export function inHoldout(campaignId: string, memberId: string, percent: number): boolean {
  const [a = 0, b = 0] = sha256(utf8ToBytes(`holdout:${campaignId}:${memberId}`));
  return (a * 256 + b) % 100 < percent;
}

export function featuresOf(activity: MemberActivityRow | undefined, at: Instant, local: MarketFacts): Partial<Record<PersonaliseFeature, number>> {
  if (activity === undefined) return {};
  const today = wallClockAt(at, local.utcOffsetMinutes).date;
  const last = activity.lastVisitAt;
  const busiest = activity.visitsByHour.reduce((best, n, hour, all) => (n > (all[best] ?? 0) ? hour : best), 0);
  return {
    'visits in 90 days': visitsSince(activity, addDaysToDate(today, -90)),
    'vouchers issued': activity.issued,
    'vouchers redeemed': activity.redeemed,
    ...(last !== null && { 'days since last visit': Math.floor(minutesBetween(last, at) / 1440) }),
    ...(activity.visitDays.length > 0 && { 'usual hour': busiest }),
  };
}
