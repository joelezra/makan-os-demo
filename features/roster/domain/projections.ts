import { z } from 'zod';
import { CalendarDate, CrewMemberId, GROUP_ROW, Instant, OutletId, RecordId, StaffId, defineProjection } from '@makan/contracts';
import { AttendanceId, CorrectionReason, DutyId, LeaveId, LeaveKind, MapPoint, RoleLabelSetting } from './commands.ts';
import {
  AttendanceCorrected,
  ClockInPlaceSet,
  ClockedIn,
  ClockedOut,
  AttendanceExplanationErased,
  Duty,
  DutyAdded,
  DutyChanged,
  DutyEnded,
  DutyOffer,
  DutyOfferTaken,
  DutyOfferDeclined,
  DutyOfferLapsed,
  DutyOfferWithdrawn,
  DutyOffered,
  DutyPublished,
  DutySwapDeclined,
  DutySwapped,
  DutyUncovered,
  LeaveGranted,
  LeaveAsked,
  LeaveDeclined,
  LeaveReasonErased,
  Place,
  PlannedDuty,
  RosterSettingsSet,
} from './events.ts';

const staffOf = (actor: { readonly kind: string; readonly staffId?: StaffId }): StaffId | null => (actor.kind === 'staff' && actor.staffId !== undefined ? actor.staffId : null);

/** The group's roster settings, one row (fnb-pos docs/spec/staff-app.md A4 to A6): every crew member reads them, for the role labels and the kinds of leave; a manager, for the reasons to correct an attendance. */
export const rosterSettings = defineProjection({
  name: 'roster-settings',
  trading: 'all',
  intent: "The group's roster settings: grace minutes before a clock-in is late, role labels and the KDS department each is measured on, kinds of leave, the most days one leave request covers, and the reasons a manager picks from when correcting an attendance.",
  staffReads: { 'outlet-manager': 'all' },
  crewReadsAll: true,
  consumes: [RosterSettingsSet],
  row: z.object({ graceMinutes: z.number().int().min(0), roleLabels: z.array(RoleLabelSetting), leaveKinds: z.array(LeaveKind), mostLeaveDays: z.number().int().positive(), correctionReasons: z.array(CorrectionReason) }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ graceMinutes: event.payload.graceMinutes, roleLabels: event.payload.roleLabels, leaveKinds: event.payload.leaveKinds, mostLeaveDays: event.payload.mostLeaveDays, correctionReasons: event.payload.correctionReasons }),
});

/** Each outlet's clock-in place (A5). */
export const clockInPlaces = defineProjection({
  name: 'clock-in-places',
  trading: 'all',
  intent: "Each outlet's clock-in place: its point on the map and the radius a phone counts as at the outlet within.",
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  consumes: [ClockInPlaceSet],
  row: z.object({ outletId: OutletId, point: MapPoint, radiusMetres: z.number().int().positive() }),
  keyOf: (event) => event.payload.outletId,
  apply: (_row, event) => ({ outletId: event.payload.outletId, point: event.payload.point, radiusMetres: event.payload.radiusMetres }),
});

/** Every duty a manager planned, drafts too, as the command center's roster shows them (A4). */
export const duties = defineProjection({
  name: 'duties',
  trading: 'all',
  intent: "Every duty of the outlets' rosters, drafts included: who works it, on which day, from when to when, at which role, whether it is published or ended, and whether leave or their end took its crew member off it (uncovered).",
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  consumes: [DutyAdded, DutyChanged, DutyEnded, DutyPublished, DutySwapped, DutyUncovered],
  row: PlannedDuty.extend({ published: z.boolean(), ended: z.boolean() }),
  keyOf: (event) => event.payload.dutyId,
  apply: (row, event) => {
    if (event.kind === 'duty added') return { ...event.payload, uncovered: false, published: false, ended: false };
    if (row === undefined) throw new Error(`duties: '${event.kind}' for ${event.payload.dutyId}, which was never added`);
    switch (event.kind) {
      case 'duty changed': {
        return { ...row, ...Duty.parse(event.payload), uncovered: false };
      }
      case 'duty ended':
        return { ...row, ended: true };
      case 'duty published':
        return { ...row, published: true };
      case 'duty swapped':
        return { ...row, crewMemberId: event.payload.toCrewMemberId };
      case 'duty uncovered':
        return { ...row, uncovered: true };
    }
  },
});

/**
 * The duties each crew member sees in the staff app: published ones only, so
 * a draft never shows before its roster is published (A4); a change names
 * the manager who made it.
 */
export const crewDuties = defineProjection({
  name: 'crew-duties',
  trading: 'all',
  intent: "Each published duty as its crew member sees it in the staff app: the day, the times, the role, who last changed it, whether it was taken off the roster, and whether approved leave took them off it (uncovered).",
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  crewField: 'crewMemberId',
  consumes: [DutyPublished, DutyChanged, DutyEnded, DutySwapped, DutyUncovered],
  row: PlannedDuty.extend({ ended: z.boolean(), changedBy: StaffId.nullable() }),
  keyOf: (event) => {
    if ((event.kind === 'duty changed' || event.kind === 'duty ended' || event.kind === 'duty uncovered') && !event.payload.published) return null;
    return event.payload.dutyId;
  },
  apply: (row, event) => {
    if (event.kind === 'duty published') return { ...event.payload, ended: false, changedBy: null };
    if (row === undefined) throw new Error(`crew-duties: '${event.kind}' for ${event.payload.dutyId}, which was never published`);
    switch (event.kind) {
      case 'duty changed': {
        return { ...row, ...Duty.parse(event.payload), uncovered: false, changedBy: staffOf(event.actor) };
      }
      case 'duty ended':
        return { ...row, ended: true };
      case 'duty swapped':
        return { ...row, crewMemberId: event.payload.toCrewMemberId };
      case 'duty uncovered':
        return { ...row, uncovered: true };
    }
  },
});

/** Each outlet's draft duties by day: what `publish roster` publishes (A4). */
export const rosterDrafts = defineProjection({
  name: 'roster-drafts',
  trading: 'all',
  intent: "Each outlet's duties not yet published, by business day.",
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  consumes: [DutyAdded, DutyChanged, DutyEnded, DutyPublished, DutyUncovered],
  row: z.object({ outletId: OutletId, drafts: z.array(PlannedDuty) }),
  keyOf: (event) => {
    if ((event.kind === 'duty changed' || event.kind === 'duty ended' || event.kind === 'duty uncovered') && event.payload.published) return null;
    return event.payload.outletId;
  },
  apply: (row, event) => {
    const drafts = row?.drafts ?? [];
    const others = drafts.filter((draft) => draft.dutyId !== event.payload.dutyId);
    switch (event.kind) {
      case 'duty added':
        return { outletId: event.payload.outletId, drafts: [...others, { ...event.payload, uncovered: false }] };
      case 'duty changed':
        return { outletId: event.payload.outletId, drafts: [...others, { ...Duty.parse(event.payload), uncovered: false }] };
      case 'duty uncovered':
        return { outletId: event.payload.outletId, drafts: drafts.map((draft) => (draft.dutyId === event.payload.dutyId ? { ...draft, uncovered: true } : draft)) };
      case 'duty ended':
      case 'duty published':
        return { outletId: event.payload.outletId, drafts: others };
    }
  },
});

/** Every clock-in and its clock-out, with a manager's correction beside the times first recorded (A5). */
export const attendance = defineProjection({
  name: 'attendance',
  trading: 'all',
  intent: 'Every clock-in and clock-out: the duty, how late, whether the phone was at the outlet, and any correction a manager made with its reason and whether it holds an explanation not yet erased (the explanation itself is in the `attendance explanation` record).',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  crewField: 'crewMemberId',
  consumes: [ClockedIn, ClockedOut, AttendanceCorrected, AttendanceExplanationErased],
  row: z.object({
    attendanceId: AttendanceId,
    crewMemberId: CrewMemberId,
    outletId: OutletId,
    dutyId: DutyId.nullable(),
    clockedInAt: Instant,
    clockedOutAt: Instant.nullable(),
    lateMinutes: z.number().int().min(0),
    placeIn: Place,
    placeOut: Place.nullable(),
    correction: z.object({ clockedInAt: Instant, clockedOutAt: Instant.nullable(), correctionId: RecordId, reasonCode: CorrectionReason, explained: z.boolean(), by: StaffId.nullable(), at: Instant }).nullable(),
  }),
  keyOf: (event) => event.payload.attendanceId,
  apply: (row, event) => {
    if (event.kind === 'clocked in') {
      const { attendanceId, crewMemberId, outletId, dutyId, lateMinutes, place } = event.payload;
      return { attendanceId, crewMemberId, outletId, dutyId, clockedInAt: event.eventTime, clockedOutAt: null, lateMinutes, placeIn: place, placeOut: null, correction: null };
    }
    if (row === undefined) throw new Error(`attendance: '${event.kind}' for ${event.payload.attendanceId}, which never clocked in`);
    switch (event.kind) {
      case 'clocked out':
        return { ...row, clockedOutAt: event.eventTime, placeOut: event.payload.place };
      case 'attendance corrected': {
        const { clockedInAt, clockedOutAt, correctionId, reasonCode, explained } = event.payload;
        return { ...row, correction: { clockedInAt, clockedOutAt, correctionId, reasonCode, explained, by: staffOf(event.actor), at: event.eventTime } };
      }
      case 'attendance explanation erased':
        return row.correction?.correctionId === event.payload.correctionId ? { ...row, correction: { ...row.correction, explained: false } } : row;
    }
  },
});

/** Each crew member's open attendance, if any: one clock-in at a time (A5). */
export const crewOnDuty = defineProjection({
  name: 'crew-on-duty',
  trading: 'all',
  intent: 'Each crew member who ever clocked in: the attendance they are clocked in on now, or none.',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  crewField: 'crewMemberId',
  consumes: [ClockedIn, ClockedOut],
  row: z.object({ crewMemberId: CrewMemberId, outletId: OutletId, attendanceId: AttendanceId.nullable() }),
  keyOf: (event) => event.payload.crewMemberId,
  apply: (_row, event) => ({ crewMemberId: event.payload.crewMemberId, outletId: event.payload.outletId, attendanceId: event.kind === 'clocked in' ? event.payload.attendanceId : null }),
});

/** Every leave request and what a manager decided (A6). */
export const leaveRequests = defineProjection({
  name: 'leave-requests',
  trading: 'all',
  intent: 'Every leave request: the days, the kind, whether it holds a note not yet erased (the note itself is in the `leave reason` record), and whether a manager approved or declined it and who.',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  crewField: 'crewMemberId',
  consumes: [LeaveAsked, LeaveGranted, LeaveDeclined, LeaveReasonErased],
  row: z.object({ leaveId: LeaveId, crewMemberId: CrewMemberId, outletId: OutletId, firstDate: CalendarDate, lastDate: CalendarDate, kind: LeaveKind, noted: z.boolean(), status: z.enum(['asked', 'granted', 'declined']), decidedBy: StaffId.nullable() }),
  keyOf: (event) => event.payload.leaveId,
  apply: (row, event) => {
    if (event.kind === 'leave asked') return { ...event.payload, status: 'asked' as const, decidedBy: null };
    if (row === undefined) throw new Error(`leave-requests: '${event.kind}' for ${event.payload.leaveId}, which was never asked`);
    if (event.kind === 'leave reason erased') return { ...row, noted: false };
    return { ...row, status: event.kind === 'leave granted' ? ('granted' as const) : ('declined' as const), decidedBy: staffOf(event.actor) };
  },
});

const OFFER_STATUSES = ['offered', 'taken', 'declined', 'withdrawn', 'swapped', 'swap declined', 'lapsed'] as const;

const offerConsumes = [DutyOffered, DutyOfferTaken, DutyOfferDeclined, DutyOfferWithdrawn, DutySwapped, DutySwapDeclined, DutyOfferLapsed] as const;
const OfferRow = DutyOffer.extend({ status: z.enum(OFFER_STATUSES), decidedBy: StaffId.nullable() });
type OfferRow = z.infer<typeof OfferRow>;
const statusOf = { 'duty offered': 'offered', 'duty offer taken': 'taken', 'duty offer declined': 'declined', 'duty offer withdrawn': 'withdrawn', 'duty swapped': 'swapped', 'duty swap declined': 'swap declined', 'duty offer lapsed': 'lapsed' } as const;
const foldOffer = (event: { readonly kind: keyof typeof statusOf; readonly payload: z.infer<typeof DutyOffer>; readonly actor: { readonly kind: string; readonly staffId?: StaffId } }): OfferRow => ({ ...event.payload, status: statusOf[event.kind], decidedBy: staffOf(event.actor) });

/** Every duty offer as the crew member who made it sees it, and the outlet's managers (A7). */
export const dutyOffers = defineProjection({
  name: 'duty-offers',
  trading: 'all',
  intent: 'Every duty offer: the duty, who offered it to whom, and whether it was accepted, declined, withdrawn, swapped, its swap declined, or it lapsed.',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  crewField: 'fromCrewMemberId',
  consumes: offerConsumes,
  row: OfferRow,
  keyOf: (event) => event.payload.offerId,
  apply: (_row, event) => foldOffer(event),
});

const dutyOffersReceived = defineProjection({
  name: 'duty-offers-received',
  trading: 'all',
  intent: 'Every duty offer made to a crew member, as they see it: the duty, who offered it, and where it stands.',
  crewField: 'toCrewMemberId',
  consumes: offerConsumes,
  row: OfferRow,
  keyOf: (event) => event.payload.offerId,
  apply: (_row, event) => foldOffer(event),
});

const offeredDuties = defineProjection({
  name: 'offered-duties',
  trading: 'all',
  intent: 'Each published duty offered to a colleague, as that colleague sees it while the offer stands: the day, the times, the role, and whether it was taken off the roster.',
  crewField: 'offeredTo',
  consumes: [DutyPublished, DutyChanged, DutyEnded, DutySwapped, DutyOffered, DutyOfferDeclined, DutyOfferWithdrawn, DutySwapDeclined, DutyOfferLapsed],
  row: Duty.extend({ ended: z.boolean(), offeredTo: CrewMemberId.nullable() }),
  keyOf: (event) => {
    if ((event.kind === 'duty changed' || event.kind === 'duty ended') && !event.payload.published) return null;
    return event.payload.dutyId;
  },
  apply: (row, event) => {
    if (event.kind === 'duty published') return { ...Duty.parse(event.payload), ended: false, offeredTo: null };
    if (row === undefined) throw new Error(`offered-duties: '${event.kind}' for ${event.payload.dutyId}, which was never published`);
    switch (event.kind) {
      case 'duty changed':
        return { ...row, ...Duty.parse(event.payload) };
      case 'duty ended':
        return { ...row, ended: true, offeredTo: null };
      case 'duty offered':
        return { ...row, offeredTo: event.payload.toCrewMemberId };
      case 'duty swapped':
        return { ...row, crewMemberId: event.payload.toCrewMemberId, offeredTo: null };
      case 'duty offer declined':
      case 'duty offer withdrawn':
      case 'duty swap declined':
      case 'duty offer lapsed':
        return row.offeredTo === event.payload.toCrewMemberId ? { ...row, offeredTo: null } : row;
    }
  },
});

const OpenDuty = z.object({ dutyId: DutyId, crewMemberId: CrewMemberId, businessDate: CalendarDate, published: z.boolean(), uncovered: z.boolean() });
const OpenOffer = DutyOffer.extend({ status: z.enum(['offered', 'taken']) });

/** Each outlet's open roster, one row per outlet: the duties a later decision may still reach (A6, A7, A3). */
export const openRosters = defineProjection({
  name: 'open-rosters',
  trading: 'all',
  intent: "Each outlet's duties not yet worked or taken off the roster, with whether they are uncovered, and its duty offers not yet answered or decided: what approved leave, a change of a duty, a swap and a crew member's end reach.",
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  consumes: [DutyAdded, DutyChanged, DutyEnded, DutyPublished, DutySwapped, DutyUncovered, ClockedIn, DutyOffered, DutyOfferTaken, DutyOfferDeclined, DutyOfferWithdrawn, DutySwapDeclined, DutyOfferLapsed],
  row: z.object({ outletId: OutletId, duties: z.array(OpenDuty), offers: z.array(OpenOffer) }),
  keyOf: (event) => (event.kind === 'clocked in' && event.payload.dutyId === null ? null : event.payload.outletId),
  apply: (row, event) => {
    const held = row ?? { outletId: event.payload.outletId, duties: [], offers: [] };
    const duty = (dutyId: string | null, change: (open: z.infer<typeof OpenDuty>) => z.infer<typeof OpenDuty>) => ({ ...held, duties: held.duties.map((open) => (open.dutyId === dutyId ? change(open) : open)) });
    const without = (dutyId: string | null) => ({ ...held, duties: held.duties.filter((open) => open.dutyId !== dutyId) });
    const offerClosed = (offerId: string) => ({ ...held, offers: held.offers.filter((open) => open.offerId !== offerId) });
    switch (event.kind) {
      case 'duty added': {
        const { dutyId, crewMemberId, businessDate } = event.payload;
        return { ...held, duties: [...without(dutyId).duties, { dutyId, crewMemberId, businessDate, published: false, uncovered: false }] };
      }
      case 'duty changed':
        return duty(event.payload.dutyId, (open) => ({ ...open, crewMemberId: event.payload.crewMemberId, businessDate: event.payload.businessDate, uncovered: false }));
      case 'duty published':
        return duty(event.payload.dutyId, (open) => ({ ...open, published: true }));
      case 'duty swapped': {
        const moved = duty(event.payload.dutyId, (open) => ({ ...open, crewMemberId: event.payload.toCrewMemberId }));
        return { ...moved, offers: moved.offers.filter((open) => open.offerId !== event.payload.offerId) };
      }
      case 'duty uncovered':
        return duty(event.payload.dutyId, (open) => ({ ...open, uncovered: true }));
      case 'duty ended':
        return without(event.payload.dutyId);
      case 'clocked in':
        return without(event.payload.dutyId);
      case 'duty offered':
        return { ...held, offers: [...held.offers.filter((open) => open.offerId !== event.payload.offerId), { ...event.payload, status: 'offered' as const }] };
      case 'duty offer taken':
        return { ...held, offers: held.offers.map((open) => (open.offerId === event.payload.offerId ? { ...open, status: 'taken' as const } : open)) };
      case 'duty offer declined':
      case 'duty offer withdrawn':
      case 'duty swap declined':
      case 'duty offer lapsed':
        return offerClosed(event.payload.offerId);
    }
  },
});

export const projections = [rosterSettings, clockInPlaces, duties, crewDuties, rosterDrafts, attendance, crewOnDuty, leaveRequests, dutyOffers, dutyOffersReceived, offeredDuties, openRosters] as const;
