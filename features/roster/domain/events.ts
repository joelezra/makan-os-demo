import { z } from 'zod';
import { CalendarDate, CrewMemberId, GROUP_KIND, Instant, OutletId, RecordId, TimeOfDay, defineEvent } from '@makan/contracts';
import { AttendanceId, CorrectionReason, DutyId, DutyOfferId, LeaveId, LeaveKind, MapPoint, RoleLabel, RoleLabelSetting } from './commands.ts';
import { PLACES } from './values.ts';

/**
 * Roster events (fnb-pos docs/spec/staff-app.md A4 to A7) name crew members by
 * id, never their phone or name, and never a phone's point: only whether it
 * was at the outlet. Group scope, like crew: the outlet is in the payload.
 */
export const RosterSettingsSet = defineEvent({
  kind: 'roster settings set',
  version: 1,
  intent: "The group's roster settings changed: grace minutes, role labels with the KDS department each is measured on, kinds of leave, the most days one leave request covers, and the reasons a manager picks from when correcting an attendance; the actor is the owner or operations manager.",
  payload: z.object({ graceMinutes: z.number().int().min(0), roleLabels: z.array(RoleLabelSetting), leaveKinds: z.array(LeaveKind), mostLeaveDays: z.number().int().positive(), correctionReasons: z.array(CorrectionReason) }),
  traits: GROUP_KIND,
});

export const ClockInPlaceSet = defineEvent({
  kind: 'clock-in place set',
  version: 1,
  intent: "An outlet's clock-in place changed: its point on the map and the radius a phone counts as at the outlet within; the actor is the manager.",
  payload: z.object({ outletId: OutletId, point: MapPoint, radiusMetres: z.number().int().positive() }),
  traits: GROUP_KIND,
});

/** A duty as planned: who works it, where, on which business day, from when to when, at which role. */
export const Duty = z.object({ dutyId: DutyId, outletId: OutletId, crewMemberId: CrewMemberId, businessDate: CalendarDate, startsAt: TimeOfDay, endsAt: TimeOfDay, roleLabel: RoleLabel.nullable() });

/** A duty as planned, and whether approved leave or its crew member's end took them off it, so it waits for someone to cover it. */
export const PlannedDuty = Duty.extend({ uncovered: z.boolean() });

export const DutyAdded = defineEvent({
  kind: 'duty added',
  version: 1,
  intent: 'A manager planned a draft duty for a crew member of the outlet; the actor is the manager.',
  payload: Duty,
  traits: GROUP_KIND,
});

export const DutyChanged = defineEvent({
  kind: 'duty changed',
  version: 1,
  intent: "A manager changed a duty; `published` says whether its crew member already saw it. The actor is the manager.",
  payload: Duty.extend({ published: z.boolean() }),
  traits: GROUP_KIND,
});

export const DutyEnded = defineEvent({
  kind: 'duty ended',
  version: 1,
  intent: "A manager took a duty off the roster; `published` says whether its crew member had seen it. The actor is the manager.",
  payload: z.object({ dutyId: DutyId, outletId: OutletId, crewMemberId: CrewMemberId, published: z.boolean() }),
  traits: GROUP_KIND,
});

export const DutyUncovered = defineEvent({
  kind: 'duty uncovered',
  version: 1,
  intent: "A duty's crew member came off it: their approved leave (`leaveId`) covers its day, or they were ended (`leaveId` null). It stays on the roster, uncovered, until a manager changes who works it; `published` says whether they had seen it. The actor is the manager who approved the leave, or the system.",
  payload: z.object({ dutyId: DutyId, outletId: OutletId, crewMemberId: CrewMemberId, published: z.boolean(), leaveId: LeaveId.nullable() }),
  traits: GROUP_KIND,
});

export const DutyPublished = defineEvent({
  kind: 'duty published',
  version: 1,
  intent: "A draft duty was published with the outlet's roster: its crew member sees it in the staff app, as uncovered when approved leave or their end already took them off it. One per duty of the days published; the actor is the manager.",
  payload: PlannedDuty,
  traits: GROUP_KIND,
});

/** Where a clock-in or clock-out stood against the outlet's point. */
export const Place = z.enum(PLACES);

export const ClockedIn = defineEvent({
  kind: 'clocked in',
  version: 1,
  intent: "A crew member clocked in at an outlet, on a duty of theirs or none; the minutes past the duty's start and grace (0 when on time or with no duty) and whether their phone was at the outlet. The actor is the crew member.",
  payload: z.object({ attendanceId: AttendanceId, crewMemberId: CrewMemberId, outletId: OutletId, dutyId: DutyId.nullable(), lateMinutes: z.number().int().min(0), place: Place }),
  traits: GROUP_KIND,
});

export const ClockedOut = defineEvent({
  kind: 'clocked out',
  version: 1,
  intent: 'A crew member clocked out of their open attendance, and whether their phone was at the outlet. The actor is the crew member.',
  payload: z.object({ attendanceId: AttendanceId, crewMemberId: CrewMemberId, outletId: OutletId, place: Place }),
  traits: GROUP_KIND,
});

export const AttendanceCorrected = defineEvent({
  kind: 'attendance corrected',
  version: 1,
  intent: "A manager corrected an attendance's clock-in and clock-out, with one of the group's correction reasons, and whether they gave an explanation, which the `attendance explanation` record keeps under `correctionId`, never the log; the times first recorded stay on the clock events. The actor is the manager.",
  payload: z.object({ attendanceId: AttendanceId, crewMemberId: CrewMemberId, outletId: OutletId, clockedInAt: Instant, clockedOutAt: Instant.nullable(), correctionId: RecordId, reasonCode: CorrectionReason, explained: z.boolean() }),
  traits: GROUP_KIND,
});

export const LeaveAsked = defineEvent({
  kind: 'leave asked',
  version: 1,
  intent: "A crew member asked for leave at their outlet from one business day to another, of a kind, and whether they left a note, which the `leave reason` record keeps, never the log. The actor is the crew member.",
  payload: z.object({ leaveId: LeaveId, crewMemberId: CrewMemberId, outletId: OutletId, firstDate: CalendarDate, lastDate: CalendarDate, kind: LeaveKind, noted: z.boolean() }),
  traits: GROUP_KIND,
});

const LeaveDecision = z.object({ leaveId: LeaveId, crewMemberId: CrewMemberId, outletId: OutletId });

export const LeaveGranted = defineEvent({
  kind: 'leave granted',
  version: 1,
  intent: "A manager approved a leave request: the crew member's duties on those days show as uncovered. The actor is the manager.",
  payload: LeaveDecision,
  traits: GROUP_KIND,
});

export const LeaveDeclined = defineEvent({
  kind: 'leave declined',
  version: 1,
  intent: 'A manager declined a leave request. The actor is the manager.',
  payload: LeaveDecision,
  traits: GROUP_KIND,
});

export const LeaveReasonRevealed = defineEvent({
  kind: 'leave reason revealed',
  version: 1,
  intent: "A manager read the note on a leave request: the trail of who read whose and when (the envelope). The note is never in the log. The actor is the manager.",
  payload: LeaveDecision,
  traits: GROUP_KIND,
});

export const LeaveReasonErased = defineEvent({
  kind: 'leave reason erased',
  version: 1,
  intent: 'A manager erased the note on a leave request from the `leave reason` record; the request and its answer stay. The actor is the manager.',
  payload: LeaveDecision,
  traits: GROUP_KIND,
});

const CorrectionOf = z.object({ attendanceId: AttendanceId, correctionId: RecordId, crewMemberId: CrewMemberId, outletId: OutletId });

export const AttendanceExplanationRevealed = defineEvent({
  kind: 'attendance explanation revealed',
  version: 1,
  intent: "A manager read the explanation of an attendance's correction: the trail of who read whose and when (the envelope). The explanation is never in the log. The actor is the manager.",
  payload: CorrectionOf,
  traits: GROUP_KIND,
});

export const AttendanceExplanationErased = defineEvent({
  kind: 'attendance explanation erased',
  version: 1,
  intent: "The explanation of an attendance's correction was erased from the `attendance explanation` record: a manager erased it, or corrected the attendance again. The correction and its reason stay. The actor is the manager.",
  payload: CorrectionOf,
  traits: GROUP_KIND,
});

/** An offer of a duty from one crew member to a colleague at the same outlet. */
export const DutyOffer = z.object({ offerId: DutyOfferId, dutyId: DutyId, outletId: OutletId, fromCrewMemberId: CrewMemberId, toCrewMemberId: CrewMemberId });

export const DutyOffered = defineEvent({
  kind: 'duty offered',
  version: 1,
  intent: 'A crew member offered one of their published duties to a named colleague at the same outlet. The actor is the crew member who offered it.',
  payload: DutyOffer,
  traits: GROUP_KIND,
});

export const DutyOfferTaken = defineEvent({
  kind: 'duty offer taken',
  version: 1,
  intent: 'The colleague accepted a duty offered to them; it waits on a manager. The actor is the colleague.',
  payload: DutyOffer,
  traits: GROUP_KIND,
});

export const DutyOfferDeclined = defineEvent({
  kind: 'duty offer declined',
  version: 1,
  intent: 'The colleague declined a duty offered to them. The actor is the colleague.',
  payload: DutyOffer,
  traits: GROUP_KIND,
});

export const DutyOfferWithdrawn = defineEvent({
  kind: 'duty offer withdrawn',
  version: 1,
  intent: 'The crew member who offered a duty took the offer back. The actor is that crew member.',
  payload: DutyOffer,
  traits: GROUP_KIND,
});

export const DutySwapped = defineEvent({
  kind: 'duty swapped',
  version: 1,
  intent: 'A manager approved an accepted duty offer: the duty is now the colleague\'s. The actor is the manager.',
  payload: DutyOffer,
  traits: GROUP_KIND,
});

export const DutySwapDeclined = defineEvent({
  kind: 'duty swap declined',
  version: 1,
  intent: 'A manager declined an accepted duty offer: the duty stays with the crew member who offered it. The actor is the manager.',
  payload: DutyOffer,
  traits: GROUP_KIND,
});

export const DutyOfferLapsed = defineEvent({
  kind: 'duty offer lapsed',
  version: 1,
  intent: "An offer not yet answered or decided lapsed, and changes nothing: its duty changed, was taken off the roster, was uncovered or moved to another colleague, or a crew member it names was ended. The actor is the manager whose decision lapsed it, or the system.",
  payload: DutyOffer,
  traits: GROUP_KIND,
});

export const events = [RosterSettingsSet, ClockInPlaceSet, DutyAdded, DutyChanged, DutyEnded, DutyPublished, ClockedIn, ClockedOut, AttendanceCorrected, LeaveAsked, LeaveGranted, LeaveDeclined, DutyOffered, DutyOfferTaken, DutyOfferDeclined, DutyOfferWithdrawn, DutySwapped, DutySwapDeclined, DutyUncovered, DutyOfferLapsed, LeaveReasonRevealed, LeaveReasonErased, AttendanceExplanationRevealed, AttendanceExplanationErased] as const;
