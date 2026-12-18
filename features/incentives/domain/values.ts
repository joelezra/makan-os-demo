import { defineRoutes } from '@makan/contracts/client';

/**
 * What a rule measures (fnb-pos docs/spec/staff-app.md A9): the on-time rate
 * of the KDS department a duty is at, for the duty's hours (individual); the
 * outlet's on-time rate for the business day (team); a business day with no
 * bad Google review (team).
 */
export const MEASURES = ['department on time', 'outlet on time', 'no bad review'] as const;
export type Measure = (typeof MEASURES)[number];

/** Whether a measure is scored per duty (individual) or per outlet and business day for everyone on duty (team), A9. */
export const SCOPE_OF: Readonly<Record<Measure, 'individual' | 'team'>> = { 'department on time': 'individual', 'outlet on time': 'team', 'no bad review': 'team' };

/** The on-time percentage a rule asks for: J02 range, default 90 (A8). */
export const TARGET_PERCENT = { min: 1, max: 100, default: 90 } as const;

/** What one met rule earns, in sen: J02 range, default RM5 (A8). */
export const AMOUNT_SEN = { min: 0, max: 100_00, default: 5_00 } as const;

/** The most a crew member's wallet earns in a month, in sen: J02 range, default RM300 (A8, Joel 2026-12-12). */
export const MONTHLY_CAP_SEN = { min: 0, max: 5_000_00, default: 300_00 } as const;

/** A Google review below this many stars is a bad review: J02 range, default 3 (A9). */
export const BAD_REVIEW_STARS = { min: 2, max: 5, default: 3 } as const;

/** The most rules a group sets (A8). */
export const MOST_RULES = 12;

/** The rule versions kept: a duty is scored on the rules in force on its business day (A8). */
export const MOST_RULE_VERSIONS = 24;

/** How a payout month is written: the calendar month of the business day (A11). */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Where a month's incentive totals stand (A11): earning, closed and final, or closed and waiting on a manager's sign-off. */
export const MONTH_STATES = ['open', 'awaiting sign-off', 'final'] as const;
export type MonthState = (typeof MONTH_STATES)[number];

/** The month a business day pays into: its calendar month (A11). */
export const monthOf = (businessDate: string): string => businessDate.slice(0, 7);

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

const daysIn = (year: number, month: number): number => (month === 2 ? (isLeap(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31);

/** The calendar date the day before `date` (YYYY-MM-DD). */
export function dayBefore(date: string): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  if (day > 1) return `${pad(year, 4)}-${pad(month, 2)}-${pad(day - 1, 2)}`;
  const [y, m] = month === 1 ? [year - 1, 12] : [year, month - 1];
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(daysIn(y, m), 2)}`;
}

/** The calendar date the day after `date` (YYYY-MM-DD). */
export function dayAfter(date: string): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  if (day < daysIn(year, month)) return `${pad(year, 4)}-${pad(month, 2)}-${pad(day + 1, 2)}`;
  const [y, m] = month === 12 ? [year + 1, 1] : [year, month + 1];
  return `${pad(y, 4)}-${pad(m, 2)}-01`;
}

/** The last calendar date of `month` (YYYY-MM). */
export function lastDateOf(month: string): string {
  const [year = 0, number = 1] = month.split('-').map(Number);
  return `${month}-${pad(daysIn(year, number), 2)}`;
}

/** The key of a row per outlet and business day. */
export const outletDayKey = (outletId: string, businessDate: string): string => `${outletId} ${businessDate}`;

/** The key of a crew member's wallet for a month. */
export const walletKey = (crewMemberId: string, month: string): string => `${crewMemberId} ${month}`;

/** Whether a roster department and a KDS department key name the same department: case and spaces aside (A9, assumed until crew sign in at the KDS). */
export const sameDepartment = (rosterDepartment: string, kdsKey: string): boolean => rosterDepartment.trim().toLowerCase().replace(/\s+/g, '-') === kdsKey.toLowerCase();

/** The incentives feature's names the staff app and the command center read. */
export const INCENTIVES = { feature: 'incentives', wallets: 'incentive-wallets', months: 'incentive-months', rules: 'incentive-rules', reviews: 'google-reviews' } as const;

export const routes = defineRoutes({
  incentiveRules: { path: '/incentives/rules', access: 'staff', intent: "An owner or operations manager sets the incentive rules: each rule's measure, target, what it earns and its outlets, the monthly cap, the bad-review stars and whether payouts wait for a sign-off." },
  googleReviews: { path: '/incentives/reviews', access: 'staff', intent: "A manager enters each Google review's stars for an outlet and day, so the team's review rule is met only on a day with no bad review." },
  incentiveMonths: { path: '/incentives/months', access: 'staff', intent: "Each month's incentive totals per crew member: close a month for payroll, and sign it off when sign-off is on." },
});
