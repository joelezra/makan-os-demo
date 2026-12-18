import { defineRoutes } from '@makan/contracts/client';

/** Minutes past a duty's start before a clock-in is late: J02 range, default 5 (fnb-pos docs/spec/staff-app.md A5). */
export const GRACE_MINUTES = { min: 0, max: 60, default: 5 } as const;

/** How far from an outlet's point a phone reading still counts as at the outlet, in metres: J02 range, default 150 (A5). */
export const RADIUS_METRES = { min: 25, max: 2_000, default: 150 } as const;

/** The most role labels a group sets (A4). */
export const ROLE_LABEL_COUNT = 20;

/** The most kinds of leave a group sets (A6). */
export const LEAVE_KIND_COUNT = 10;

/** The kinds of leave a crew member picks from until the group sets its own (A6, J02). */
export const DEFAULT_LEAVE_KINDS = ['annual', 'medical', 'emergency', 'unpaid'] as const;

/** The most reasons a manager may pick from when correcting an attendance, as a group sets them (A5). */
export const CORRECTION_REASON_COUNT = { min: 1, max: 10 } as const;

/** The reasons a manager picks from when correcting an attendance until the group sets its own (A5, J02). */
export const DEFAULT_CORRECTION_REASONS = ['forgot to clock in', 'forgot to clock out', 'phone problem', 'wrong outlet', 'other'] as const;

/** The most days one publish of a roster covers (A4). */
export const MOST_PUBLISHED_DAYS = 31;

/** The most days one leave request covers, as the group sets it: J02 range, default 31 (A6). */
export const MOST_LEAVE_DAYS = { min: 1, max: 365, default: 31 } as const;

/** How old a phone's reading may be, in seconds, at the clock-in or clock-out it comes with: an older one may have been read somewhere else, so it counts as away, as a stock station's reading does (Joel, 2026-12-13). */
export const MOST_READING_AGE_SECONDS = 120;

/** Where a clock-in or clock-out stood against the outlet's point (A5): at the outlet, away from it, with no reading the phone could give, or at an outlet whose point was never set. Never a reason to refuse. */
export const PLACES = ['here', 'away', 'no reading', 'no place set'] as const;
export type Place = (typeof PLACES)[number];

export const routes = defineRoutes({
  staffApp: { path: '/s/:groupId', access: 'public', intent: "The staff app on a crew member's phone: sign in with phone number and PIN, the shifts ahead, clock in and out, and ask for leave." },
  rosterPlan: { path: '/roster', access: 'staff', intent: "A manager's week of duties at an outlet: add a duty for one of its crew, take one off, and publish the week so each crew member sees their own in the staff app." },
  rosterAttendance: { path: '/roster/attendance', access: 'staff', intent: "Every clock-in and clock-out at a manager's outlets: how late, whether the phone was at the outlet, and a correction with its reason and an explanation read on a tap." },
  rosterRequests: { path: '/roster/requests', access: 'staff', intent: 'Leave requests and accepted duty offers waiting on a manager: grant or decline the leave, approve or decline the swap.' },
  rosterSettings: { path: '/roster/settings', access: 'staff', intent: "The group's roster settings (grace minutes, role labels and their KDS department, kinds of leave, reasons for correcting an attendance) and each outlet's clock-in place." },
});

/** How long a phone may take to give its location at a clock-in before it clocks in without one (A5). */
export const READING_WAIT_MS = 10_000;
