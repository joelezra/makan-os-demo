import { z } from 'zod';
import { CalendarDate, CrewMemberId, Instant, OPERATIONS_GATE, OUTLET_ID_GATE, OutletId, RecordId, TimeOfDay, defineCommand, personal } from '@makan/contracts';
import { CORRECTION_REASON_COUNT, GRACE_MINUTES, LEAVE_KIND_COUNT, MOST_LEAVE_DAYS, RADIUS_METRES, ROLE_LABEL_COUNT } from './values.ts';

/** A duty's id: one crew member's planned block of work at one outlet on one business day (fnb-pos docs/spec/staff-app.md A4). */
export const DutyId = RecordId;

/** A clock-in and its clock-out, as one attendance (A5). */
export const AttendanceId = RecordId;

/** A leave request (A6). */
export const LeaveId = RecordId;

/** An offer of one duty to one colleague (A7). */
export const DutyOfferId = RecordId;

/** A role a duty is at (kitchen, counter, runner), one of the group's set in the command center; a duty at a KDS department is measured on it (A9). */
export const RoleLabel = z.string().trim().min(1).max(32).brand<'RoleLabel'>();

/** A kind of leave (annual, medical, unpaid, others), one of the group's set in the command center (A6). */
export const LeaveKind = z.string().trim().min(1).max(32).brand<'LeaveKind'>();

/** Why a manager corrected an attendance (forgot to clock out, phone problem), one of the group's set in the command center (A5). */
export const CorrectionReason = z.string().trim().min(1).max(32).brand<'CorrectionReason'>();

/** A point on the map. */
export const MapPoint = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) });

/** A crew member's note on a leave request, in their own words (A6): personal, so it is kept in the `leave reason` record, never in the log. */
export const LeaveNote = personal(z.string().trim().min(1).max(200).brand<'LeaveNote'>());

/** A manager's explanation of an attendance correction, in their own words (A5): personal, as it may name a crew member's health or family, so it is kept in the `attendance explanation` record, never in the log. */
export const AttendanceExplanation = personal(z.string().trim().min(1).max(200).brand<'AttendanceExplanation'>());

/** Where the crew member's phone read itself to be at clock-in or clock-out: its point, how far off it may be, and when it was read. Only whether it was at the outlet is kept, never the point (A5). */
export const PhoneReading = MapPoint.extend({ accuracyMetres: z.number().int().min(0).max(100_000), readAt: Instant });

/** A role label and the KDS department whose on-time rate measures a duty at it, if any (A9). */
export const RoleLabelSetting = z.object({ label: RoleLabel, department: z.string().trim().min(1).max(64).brand<'DepartmentName'>().nullable() });

export const SetRosterSettings = defineCommand({
  kind: 'set roster settings',
  intent: "An owner or an operations manager sets the group's roster settings: the grace minutes before a clock-in is late, the role labels a duty may carry and the KDS department each is measured on, the kinds of leave crew may ask for, the most days one leave request covers, and the reasons a manager picks from when correcting an attendance (A4 to A6, J02).",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({
    graceMinutes: z.number().int().min(GRACE_MINUTES.min).max(GRACE_MINUTES.max),
    roleLabels: z.array(RoleLabelSetting).max(ROLE_LABEL_COUNT),
    leaveKinds: z.array(LeaveKind).min(1).max(LEAVE_KIND_COUNT),
    mostLeaveDays: z.number().int().min(MOST_LEAVE_DAYS.min).max(MOST_LEAVE_DAYS.max),
    correctionReasons: z.array(CorrectionReason).min(CORRECTION_REASON_COUNT.min).max(CORRECTION_REASON_COUNT.max),
  }),
});

export const SetClockInPlace = defineCommand({
  kind: 'set clock-in place',
  intent: "A manager of the outlet sets where its crew clock in: the outlet's point on the map and how far from it a phone reading counts as at the outlet (A5, J02).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, point: MapPoint, radiusMetres: z.number().int().min(RADIUS_METRES.min).max(RADIUS_METRES.max) }),
});

const DutyBody = z.object({ dutyId: DutyId, outletId: OutletId, crewMemberId: CrewMemberId, businessDate: CalendarDate, startsAt: TimeOfDay, endsAt: TimeOfDay, roleLabel: RoleLabel.nullable() });

export const AddDuty = defineCommand({
  kind: 'add duty',
  intent: "A manager of the outlet plans a duty for one of its crew: the business day, its start and end, and its role label. It stays a draft until the roster is published (A4).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: DutyBody,
});

export const ChangeDuty = defineCommand({
  kind: 'change duty',
  intent: "A manager of the outlet changes a duty's crew member, day, times or role label; a change to a published duty shows to the crew member with who made it, and every open offer of the duty lapses (A4, A7).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: DutyBody,
});

export const EndDuty = defineCommand({
  kind: 'end duty',
  intent: 'A manager of the outlet takes a duty off the roster; it stays on past records, and every open offer of it lapses (A4, A7).',
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ dutyId: DutyId, outletId: OutletId }),
});

export const PublishRoster = defineCommand({
  kind: 'publish roster',
  intent: "A manager of the outlet publishes the outlet's draft duties from one business day to another: each crew member then sees their own in the staff app (A4).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, firstDate: CalendarDate, lastDate: CalendarDate }),
});

export const ClockIn = defineCommand({
  kind: 'clock in',
  intent: "A crew member clocks in at an outlet they work at, on their own duty or with none (unplanned): late past the grace minutes, away when their phone read itself outside the outlet's radius, never refused for either (A5).",
  actorKinds: ['crew'],
  schema: z.object({ attendanceId: AttendanceId, outletId: OutletId, dutyId: DutyId.nullable(), reading: PhoneReading.nullable() }),
});

export const ClockOut = defineCommand({
  kind: 'clock out',
  intent: 'A crew member clocks out of their open attendance (A5, A10).',
  actorKinds: ['crew'],
  schema: z.object({ attendanceId: AttendanceId, outletId: OutletId, reading: PhoneReading.nullable() }),
});

export const CorrectAttendance = defineCommand({
  kind: 'correct attendance',
  intent: "A manager of the outlet corrects an attendance's clock-in or clock-out with one of the group's correction reasons and an optional explanation, under their own name; the original stays beside it, and the explanation is kept in the `attendance explanation` record, outside the log; an earlier correction's explanation is erased (A5).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ attendanceId: AttendanceId, outletId: OutletId, clockedInAt: Instant, clockedOutAt: Instant.nullable(), reasonCode: CorrectionReason, explanation: AttendanceExplanation.nullable() }),
});

export const AskForLeave = defineCommand({
  kind: 'ask for leave',
  intent: "A crew member asks for leave at an outlet they work at, from one business day to another, with a kind and an optional note; the note is kept in the `leave reason` record, outside the log (A6).",
  actorKinds: ['crew'],
  schema: z.object({ leaveId: LeaveId, outletId: OutletId, firstDate: CalendarDate, lastDate: CalendarDate, kind: LeaveKind, note: LeaveNote.nullable() }),
});

export const GrantLeave = defineCommand({
  kind: 'grant leave',
  intent: "A manager of the outlet approves a leave request: the crew member comes off their duties on those days, which show as uncovered, and every open offer of those duties lapses (A6).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ leaveId: LeaveId, outletId: OutletId }),
});

export const DeclineLeave = defineCommand({
  kind: 'decline leave',
  intent: 'A manager of the outlet declines a leave request; the duties stay as they are (A6).',
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ leaveId: LeaveId, outletId: OutletId }),
});

export const OfferDuty = defineCommand({
  kind: 'offer duty',
  intent: 'A crew member offers one of their published duties to a named colleague at the same outlet; nothing moves until the colleague accepts and a manager approves (A7).',
  actorKinds: ['crew'],
  schema: z.object({ offerId: DutyOfferId, dutyId: DutyId, toCrewMemberId: CrewMemberId }),
});

export const TakeDutyOffer = defineCommand({
  kind: 'take duty offer',
  intent: "The colleague a duty was offered to accepts it while the duty is still the offering crew member's as offered; it waits on a manager of the outlet (A7).",
  actorKinds: ['crew'],
  schema: z.object({ offerId: DutyOfferId }),
});

export const DeclineDutyOffer = defineCommand({
  kind: 'decline duty offer',
  intent: 'The colleague a duty was offered to declines it; the duty stays where it was (A7).',
  actorKinds: ['crew'],
  schema: z.object({ offerId: DutyOfferId }),
});

export const WithdrawDutyOffer = defineCommand({
  kind: 'withdraw duty offer',
  intent: 'The crew member who offered a duty takes the offer back before a manager decides it (A7).',
  actorKinds: ['crew'],
  schema: z.object({ offerId: DutyOfferId }),
});

export const ApproveDutySwap = defineCommand({
  kind: 'approve duty swap',
  intent: "A manager of the outlet approves an accepted duty offer while its duty is still the offering crew member's as offered: the duty moves to the colleague, and every other open offer of it lapses (A7).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ offerId: DutyOfferId, outletId: OutletId }),
});

export const DeclineDutySwap = defineCommand({
  kind: 'decline duty swap',
  intent: 'A manager of the outlet declines an accepted duty offer; the duty stays with the crew member who offered it (A7).',
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ offerId: DutyOfferId, outletId: OutletId }),
});

export const RevealLeaveReason = defineCommand({
  kind: 'reveal leave reason',
  intent: "A manager of the outlet reads the note a crew member left on a leave request, recording who read it; the note is in the `leave reason` record, never in the log (A6).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ leaveId: LeaveId, outletId: OutletId }),
});

export const EraseLeaveReason = defineCommand({
  kind: 'erase leave reason',
  intent: "A manager of the outlet erases the note on a leave request, as its crew member asks or once it has served (PDPA); the request and its answer stay (A6).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ leaveId: LeaveId, outletId: OutletId }),
});

export const RevealAttendanceExplanation = defineCommand({
  kind: 'reveal attendance explanation',
  intent: "A manager of the outlet reads the explanation of an attendance's correction, recording who read it; the explanation is in the `attendance explanation` record, never in the log (A5).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ attendanceId: AttendanceId, outletId: OutletId }),
});

export const EraseAttendanceExplanation = defineCommand({
  kind: 'erase attendance explanation',
  intent: "A manager of the outlet erases the explanation of an attendance's correction, as its crew member asks or once it has served (PDPA); the correction and its reason stay (A5).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ attendanceId: AttendanceId, outletId: OutletId }),
});

export const UncoverEndedCrewMember = defineCommand({
  kind: 'uncover ended crew member',
  intent: "Once a crew member is ended, the system takes them off their outlet's roster: their duties from that business day on, not yet worked, show as uncovered, and every open duty offer from or to them lapses (A3, A4, A7).",
  actorKinds: ['system'],
  schema: z.object({ crewMemberId: CrewMemberId, outletId: OutletId }),
});

export const commands = [SetRosterSettings, SetClockInPlace, AddDuty, ChangeDuty, EndDuty, PublishRoster, ClockIn, ClockOut, CorrectAttendance, AskForLeave, GrantLeave, DeclineLeave, OfferDuty, TakeDutyOffer, DeclineDutyOffer, WithdrawDutyOffer, ApproveDutySwap, DeclineDutySwap, RevealLeaveReason, EraseLeaveReason, RevealAttendanceExplanation, EraseAttendanceExplanation, UncoverEndedCrewMember] as const;
