import { GROUP_ROW, RecordId, accept, addSeconds, businessDayAt, deciderFor, erase, isBefore, marketAt, minutesBetween, record, recordIdOf, refuse, row, startOfDateAt, write, type Actor, type Instant, type RowOf } from '@makan/contracts';
import { crewMembers } from '../../crew/domain/index.ts';
import { market, outlets } from '../../organisation/domain/index.ts';
import type { z } from 'zod';
import type { LeaveId, MapPoint, PhoneReading } from './commands.ts';
import {
  AttendanceCorrected,
  ClockInPlaceSet,
  ClockedIn,
  ClockedOut,
  AttendanceExplanationErased,
  AttendanceExplanationRevealed,
  DutyAdded,
  DutyChanged,
  DutyEnded,
  DutyOfferTaken,
  DutyOfferDeclined,
  DutyOfferLapsed,
  DutyOfferWithdrawn,
  DutyOffer,
  DutyOffered,
  DutyPublished,
  DutySwapDeclined,
  DutySwapped,
  DutyUncovered,
  LeaveGranted,
  LeaveAsked,
  LeaveDeclined,
  LeaveReasonErased,
  LeaveReasonRevealed,
  RosterSettingsSet,
} from './events.ts';
import type { declared } from './manifest.ts';
import { attendance, clockInPlaces, crewDuties, crewOnDuty, duties, dutyOffers, leaveRequests, openRosters, rosterDrafts, rosterSettings } from './projections.ts';
import { attendanceExplanation, leaveReason, type RosterRecordKind } from './records.ts';
import { DEFAULT_CORRECTION_REASONS, DEFAULT_LEAVE_KINDS, GRACE_MINUTES, MOST_LEAVE_DAYS, MOST_PUBLISHED_DAYS, MOST_READING_AGE_SECONDS, type Place } from './values.ts';

const { on, define } = deciderFor<typeof declared, RosterRecordKind>();

const EARTH_METRES = 6_371_000;

function metresBetween(a: z.infer<typeof MapPoint>, b: z.infer<typeof MapPoint>): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_METRES * Math.asin(Math.min(1, Math.sqrt(h)));
}

function placeOf(reading: z.infer<typeof PhoneReading> | null, place: { readonly point: z.infer<typeof MapPoint>; readonly radiusMetres: number } | undefined, issuedAt: Instant): Place {
  if (place === undefined) return 'no place set';
  if (reading === null) return 'no reading';
  const stale = minutesBetween(reading.readAt, issuedAt) * 60 > MOST_READING_AGE_SECONDS;
  const rough = reading.accuracyMetres > place.radiusMetres;
  return stale || rough || metresBetween(reading, place.point) - reading.accuracyMetres > place.radiusMetres ? 'away' : 'here';
}

function daysSpanned(from: string, to: string): number {
  return Math.round(minutesBetween(startOfDateAt(from, 0), startOfDateAt(to, 0)) / (24 * 60)) + 1;
}

const crewOf = (actor: Actor): string => (actor.kind === 'crew' ? actor.crewMemberId : '');

function crewProblem(crew: { readonly status: string; readonly outletId: string } | undefined, outletId: string): 'crew member not admitted' | 'another outlet' | null {
  if (crew === undefined || crew.status !== 'admitted') return 'crew member not admitted';
  if (crew.outletId !== outletId) return 'another outlet';
  return null;
}

const worksAt = (crew: { readonly status: string; readonly outletId: string } | undefined, outletId: string): boolean => crew !== undefined && crew.status === 'admitted' && crew.outletId === outletId;

const dutyLoad = (command: { body: { dutyId: string; outletId: string; crewMemberId: string } }) => ({
  outlet: row(outlets, command.body.outletId),
  crew: row(crewMembers, command.body.crewMemberId),
  duty: row(duties, command.body.dutyId),
  settings: row(rosterSettings, GROUP_ROW),
});

const offerLoad = (command: { body: { offerId: string } }) => ({ offer: row(dutyOffers, command.body.offerId) });

const offeredDutyLoad = (state: { readonly offer: RowOf<typeof dutyOffers> | undefined }) => ({ duty: row(duties, state.offer?.dutyId ?? ''), open: row(openRosters, state.offer?.outletId ?? '') });

type Offer = z.infer<typeof DutyOffer>;
type OpenRoster = RowOf<typeof openRosters> | undefined;

const stillOffered = (duty: RowOf<typeof duties> | undefined, offer: Offer): boolean => duty !== undefined && !duty.ended && !duty.uncovered && duty.crewMemberId === offer.fromCrewMemberId && duty.outletId === offer.outletId;

const lapsed = (open: OpenRoster, which: (offer: Offer) => boolean) => (open?.offers ?? []).filter(which).map((offer) => DutyOfferLapsed.emit(DutyOffer.parse(offer), {}));

function uncover(open: OpenRoster, crewMemberId: string, which: (businessDate: string) => boolean, leaveId: z.infer<typeof LeaveId> | null) {
  const reached = (open?.duties ?? []).filter((duty) => duty.crewMemberId === crewMemberId && !duty.uncovered && which(duty.businessDate));
  const dutyIds = new Set(reached.map((duty) => duty.dutyId));
  const outletId = open?.outletId;
  if (outletId === undefined) return [];
  return [
    ...reached.map((duty) => DutyUncovered.emit({ dutyId: duty.dutyId, outletId, crewMemberId: duty.crewMemberId, published: duty.published, leaveId }, {})),
    ...lapsed(open, (offer) => dutyIds.has(offer.dutyId)),
  ];
}

/**
 * Pure: state in through `load`, a decision out (fnb-pos
 * docs/spec/staff-app.md A4 to A7). A clock-in is never refused for being
 * late or away (A5): both are recorded on it.
 */
export const decider = define({
  'set roster settings': on('set roster settings', {
    load: () => ({}),
    decide(_state, command) {
      const { graceMinutes, roleLabels, leaveKinds, mostLeaveDays, correctionReasons } = command.body;
      if (new Set(roleLabels.map((setting) => setting.label)).size !== roleLabels.length) return refuse('role label named twice');
      if (new Set(leaveKinds).size !== leaveKinds.length) return refuse('leave kind named twice');
      if (new Set(correctionReasons).size !== correctionReasons.length) return refuse('correction reason named twice');
      return accept([RosterSettingsSet.emit({ graceMinutes, roleLabels, leaveKinds, mostLeaveDays, correctionReasons }, {})]);
    },
  }),

  'set clock-in place': on('set clock-in place', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const { outletId, point, radiusMetres } = command.body;
      return accept([ClockInPlaceSet.emit({ outletId, point, radiusMetres }, {})]);
    },
  }),

  'add duty': on('add duty', {
    load: dutyLoad,
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      if (state.duty !== undefined) return refuse('duty already added');
      if (!worksAt(state.crew, command.body.outletId)) return refuse('unknown crew member');
      const { roleLabel } = command.body;
      if (roleLabel !== null && !(state.settings?.roleLabels ?? []).some((setting) => setting.label === roleLabel)) return refuse('unknown role label');
      return accept([DutyAdded.emit(command.body, {})]);
    },
  }),

  'change duty': on('change duty', {
    load: (command) => ({ ...dutyLoad(command), open: row(openRosters, command.body.outletId) }),
    decide(state, command) {
      if (state.duty === undefined || state.duty.outletId !== command.body.outletId) return refuse('unknown duty');
      if (state.duty.ended) return refuse('duty ended');
      if (!worksAt(state.crew, command.body.outletId)) return refuse('unknown crew member');
      const { dutyId, roleLabel } = command.body;
      if (roleLabel !== null && !(state.settings?.roleLabels ?? []).some((setting) => setting.label === roleLabel)) return refuse('unknown role label');
      return accept([DutyChanged.emit({ ...command.body, published: state.duty.published }, {}), ...lapsed(state.open, (offer) => offer.dutyId === dutyId)]);
    },
  }),

  'end duty': on('end duty', {
    load: (command) => ({ duty: row(duties, command.body.dutyId), open: row(openRosters, command.body.outletId) }),
    decide(state, command) {
      if (state.duty === undefined || state.duty.outletId !== command.body.outletId) return refuse('unknown duty');
      if (state.duty.ended) return refuse('duty ended');
      const { dutyId, outletId, crewMemberId, published } = state.duty;
      return accept([DutyEnded.emit({ dutyId, outletId, crewMemberId, published }, {}), ...lapsed(state.open, (offer) => offer.dutyId === dutyId)]);
    },
  }),

  'publish roster': on('publish roster', {
    load: (command) => ({ drafts: row(rosterDrafts, command.body.outletId) }),
    decide(state, command) {
      const { firstDate, lastDate } = command.body;
      if (lastDate < firstDate) return refuse('days out of order');
      if (daysSpanned(firstDate, lastDate) > MOST_PUBLISHED_DAYS) return refuse('too many days', { most: MOST_PUBLISHED_DAYS });
      const due = (state.drafts?.drafts ?? []).filter((draft) => draft.businessDate >= firstDate && draft.businessDate <= lastDate);
      if (due.length === 0) return refuse('no draft duties');
      return accept(due.map((draft) => DutyPublished.emit(draft, {})));
    },
  }),

  'clock in': on('clock in', {
    load: (command) => ({
      crew: row(crewMembers, crewOf(command.actor)),
      onDuty: row(crewOnDuty, crewOf(command.actor)),
      held: row(attendance, command.body.attendanceId),
      duty: row(crewDuties, command.body.dutyId ?? ''),
      outlet: row(outlets, command.body.outletId),
      market: row(market, GROUP_ROW),
      place: row(clockInPlaces, command.body.outletId),
      settings: row(rosterSettings, GROUP_ROW),
    }),
    decide(state, command) {
      const crewMemberId = crewOf(command.actor);
      const problem = crewProblem(state.crew, command.body.outletId);
      if (problem !== null || state.crew === undefined) return refuse(problem ?? 'crew member not admitted');
      if (state.outlet === undefined) return refuse('unknown outlet');
      if (state.held !== undefined) return refuse('attendance already recorded');
      if (state.onDuty !== undefined && state.onDuty.attendanceId !== null) return refuse('crew member already clocked in');
      const { attendanceId, outletId, dutyId, reading } = command.body;
      let lateMinutes = 0;
      if (dutyId !== null) {
        const duty = state.duty;
        if (duty === undefined || duty.ended || duty.uncovered || duty.crewMemberId !== crewMemberId || duty.outletId !== outletId) return refuse('unknown duty');
        const offset = marketAt(state.outlet, state.market?.market).utcOffsetMinutes;
        const [hours = 0, minutes = 0] = duty.startsAt.split(':').map(Number);
        const startsAt: Instant = addSeconds(startOfDateAt(duty.businessDate, offset), (hours * 60 + minutes) * 60);
        const grace = state.settings?.graceMinutes ?? GRACE_MINUTES.default;
        const past = isBefore(startsAt, command.issuedAt) ? minutesBetween(startsAt, command.issuedAt) : 0;
        lateMinutes = Math.max(0, Math.floor(past) - grace);
      }
      return accept([ClockedIn.emit({ attendanceId, crewMemberId: state.crew.crewMemberId, outletId, dutyId, lateMinutes, place: placeOf(reading, state.place, command.issuedAt) }, {})]);
    },
  }),

  'clock out': on('clock out', {
    load: (command) => ({ held: row(attendance, command.body.attendanceId), place: row(clockInPlaces, command.body.outletId) }),
    decide(state, command) {
      const held = state.held;
      if (held === undefined || held.crewMemberId !== crewOf(command.actor) || held.outletId !== command.body.outletId) return refuse('unknown attendance');
      if (held.clockedOutAt !== null) return refuse('attendance already clocked out');
      return accept([ClockedOut.emit({ attendanceId: held.attendanceId, crewMemberId: held.crewMemberId, outletId: held.outletId, place: placeOf(command.body.reading, state.place, command.issuedAt) }, {})]);
    },
  }),

  'correct attendance': on('correct attendance', {
    load: (command) => ({ held: row(attendance, command.body.attendanceId), settings: row(rosterSettings, GROUP_ROW) }),
    decide(state, command) {
      const held = state.held;
      if (held === undefined || held.outletId !== command.body.outletId) return refuse('unknown attendance');
      const { clockedInAt, clockedOutAt, reasonCode, explanation } = command.body;
      if (clockedOutAt !== null && !isBefore(clockedInAt, clockedOutAt)) return refuse('clock-out before clock-in');
      const reasons: readonly string[] = state.settings?.correctionReasons ?? DEFAULT_CORRECTION_REASONS;
      if (!reasons.includes(reasonCode)) return refuse('unknown correction reason');
      const { attendanceId, crewMemberId, outletId } = held;
      const correctionId = recordIdOf(command.commandId);
      const earlier = held.correction?.explained === true ? held.correction.correctionId : null;
      const corrected = AttendanceCorrected.emit({ attendanceId, crewMemberId, outletId, clockedInAt, clockedOutAt, correctionId, reasonCode, explained: explanation !== null }, {});
      const events = earlier === null ? [corrected] : [AttendanceExplanationErased.emit({ attendanceId, correctionId: earlier, crewMemberId, outletId }, {}), corrected];
      const records = [...(earlier === null ? [] : [erase(attendanceExplanation, earlier)]), ...(explanation === null ? [] : [write(attendanceExplanation, correctionId, { explanation })])];
      return accept(events, records);
    },
  }),

  'ask for leave': on('ask for leave', {
    load: (command) => ({ crew: row(crewMembers, crewOf(command.actor)), held: row(leaveRequests, command.body.leaveId), settings: row(rosterSettings, GROUP_ROW) }),
    decide(state, command) {
      const problem = crewProblem(state.crew, command.body.outletId);
      if (problem !== null || state.crew === undefined) return refuse(problem ?? 'crew member not admitted');
      if (state.held !== undefined) return refuse('leave already asked');
      const { leaveId, outletId, firstDate, lastDate, kind, note } = command.body;
      if (lastDate < firstDate) return refuse('days out of order');
      const most = state.settings?.mostLeaveDays ?? MOST_LEAVE_DAYS.default;
      if (daysSpanned(firstDate, lastDate) > most) return refuse('too many days', { most });
      const kinds: readonly string[] = state.settings?.leaveKinds ?? DEFAULT_LEAVE_KINDS;
      if (!kinds.includes(kind)) return refuse('unknown leave kind');
      const asked = LeaveAsked.emit({ leaveId, crewMemberId: state.crew.crewMemberId, outletId, firstDate, lastDate, kind, noted: note !== null }, {});
      return note === null ? accept([asked]) : accept([asked], [write(leaveReason, RecordId.parse(leaveId), { note })]);
    },
  }),

  'grant leave': on('grant leave', {
    load: (command) => ({ held: row(leaveRequests, command.body.leaveId), open: row(openRosters, command.body.outletId) }),
    decide(state, command) {
      const held = state.held;
      if (held === undefined || held.outletId !== command.body.outletId) return refuse('unknown leave');
      if (held.status !== 'asked') return refuse('leave already decided');
      const { leaveId, crewMemberId, outletId, firstDate, lastDate } = held;
      return accept([LeaveGranted.emit({ leaveId, crewMemberId, outletId }, {}), ...uncover(state.open, crewMemberId, (day) => day >= firstDate && day <= lastDate, leaveId)]);
    },
  }),

  'decline leave': on('decline leave', {
    load: (command) => ({ held: row(leaveRequests, command.body.leaveId) }),
    decide(state, command) {
      const held = state.held;
      if (held === undefined || held.outletId !== command.body.outletId) return refuse('unknown leave');
      if (held.status !== 'asked') return refuse('leave already decided');
      return accept([LeaveDeclined.emit({ leaveId: held.leaveId, crewMemberId: held.crewMemberId, outletId: held.outletId }, {})]);
    },
  }),

  'offer duty': on('offer duty', {
    load: (command) => ({ duty: row(crewDuties, command.body.dutyId), colleague: row(crewMembers, command.body.toCrewMemberId), held: row(dutyOffers, command.body.offerId) }),
    decide(state, command) {
      const duty = state.duty;
      const from = crewOf(command.actor);
      if (duty === undefined || duty.ended || duty.uncovered || duty.crewMemberId !== from) return refuse('unknown duty');
      if (state.held !== undefined) return refuse('duty offer already made');
      if (command.body.toCrewMemberId === from) return refuse('same crew member');
      if (!worksAt(state.colleague, duty.outletId)) return refuse('unknown crew member');
      return accept([DutyOffered.emit({ offerId: command.body.offerId, dutyId: duty.dutyId, outletId: duty.outletId, fromCrewMemberId: duty.crewMemberId, toCrewMemberId: command.body.toCrewMemberId }, {})]);
    },
  }),

  'take duty offer': on('take duty offer', {
    load: offerLoad,
    thenLoad: offeredDutyLoad,
    decide(state, command) {
      const offer = state.offer;
      if (offer === undefined || offer.toCrewMemberId !== crewOf(command.actor)) return refuse('unknown duty offer');
      if (offer.status !== 'offered') return refuse('duty offer already answered');
      if (!stillOffered(state.duty, offer)) return refuse('offered duty changed');
      return accept([DutyOfferTaken.emit(DutyOffer.parse(offer), {})]);
    },
  }),

  'decline duty offer': on('decline duty offer', {
    load: offerLoad,
    decide(state, command) {
      const offer = state.offer;
      if (offer === undefined || offer.toCrewMemberId !== crewOf(command.actor)) return refuse('unknown duty offer');
      if (offer.status !== 'offered') return refuse('duty offer already answered');
      return accept([DutyOfferDeclined.emit(DutyOffer.parse(offer), {})]);
    },
  }),

  'withdraw duty offer': on('withdraw duty offer', {
    load: offerLoad,
    decide(state, command) {
      const offer = state.offer;
      if (offer === undefined || offer.fromCrewMemberId !== crewOf(command.actor)) return refuse('unknown duty offer');
      if (offer.status !== 'offered' && offer.status !== 'taken') return refuse('duty offer already answered');
      return accept([DutyOfferWithdrawn.emit(DutyOffer.parse(offer), {})]);
    },
  }),

  'approve duty swap': on('approve duty swap', {
    load: offerLoad,
    thenLoad: offeredDutyLoad,
    decide(state, command) {
      const offer = state.offer;
      if (offer === undefined || offer.outletId !== command.body.outletId) return refuse('unknown duty offer');
      if (offer.status !== 'taken') return refuse('duty offer not taken');
      if (!stillOffered(state.duty, offer)) return refuse('offered duty changed');
      return accept([DutySwapped.emit(DutyOffer.parse(offer), {}), ...lapsed(state.open, (other) => other.dutyId === offer.dutyId && other.offerId !== offer.offerId)]);
    },
  }),

  'decline duty swap': on('decline duty swap', {
    load: offerLoad,
    decide(state, command) {
      const offer = state.offer;
      if (offer === undefined || offer.outletId !== command.body.outletId) return refuse('unknown duty offer');
      if (offer.status !== 'taken') return refuse('duty offer not taken');
      return accept([DutySwapDeclined.emit(DutyOffer.parse(offer), {})]);
    },
  }),

  'reveal leave reason': on('reveal leave reason', {
    load: (command) => ({ held: row(leaveRequests, command.body.leaveId), note: record(leaveReason, RecordId.parse(command.body.leaveId)) }),
    decide(state, command) {
      const held = state.held;
      if (held === undefined || held.outletId !== command.body.outletId) return refuse('unknown leave');
      if (!held.noted || state.note === undefined) return refuse('no leave reason');
      return accept([LeaveReasonRevealed.emit({ leaveId: held.leaveId, crewMemberId: held.crewMemberId, outletId: held.outletId }, {})]);
    },
  }),

  'erase leave reason': on('erase leave reason', {
    load: (command) => ({ held: row(leaveRequests, command.body.leaveId) }),
    decide(state, command) {
      const held = state.held;
      if (held === undefined || held.outletId !== command.body.outletId) return refuse('unknown leave');
      if (!held.noted) return refuse('no leave reason');
      return accept([LeaveReasonErased.emit({ leaveId: held.leaveId, crewMemberId: held.crewMemberId, outletId: held.outletId }, {})], [erase(leaveReason, RecordId.parse(held.leaveId))]);
    },
  }),

  'reveal attendance explanation': on('reveal attendance explanation', {
    load: (command) => ({ held: row(attendance, command.body.attendanceId) }),
    decide(state, command) {
      const held = state.held;
      if (held === undefined || held.outletId !== command.body.outletId) return refuse('unknown attendance');
      if (held.correction === null || !held.correction.explained) return refuse('no attendance explanation');
      return accept([AttendanceExplanationRevealed.emit({ attendanceId: held.attendanceId, correctionId: held.correction.correctionId, crewMemberId: held.crewMemberId, outletId: held.outletId }, {})]);
    },
  }),

  'erase attendance explanation': on('erase attendance explanation', {
    load: (command) => ({ held: row(attendance, command.body.attendanceId) }),
    decide(state, command) {
      const held = state.held;
      if (held === undefined || held.outletId !== command.body.outletId) return refuse('unknown attendance');
      if (held.correction === null || !held.correction.explained) return refuse('no attendance explanation');
      const { correctionId } = held.correction;
      return accept([AttendanceExplanationErased.emit({ attendanceId: held.attendanceId, correctionId, crewMemberId: held.crewMemberId, outletId: held.outletId }, {})], [erase(attendanceExplanation, correctionId)]);
    },
  }),

  'uncover ended crew member': on('uncover ended crew member', {
    load: (command) => ({
      crew: row(crewMembers, command.body.crewMemberId),
      open: row(openRosters, command.body.outletId),
      outlet: row(outlets, command.body.outletId),
      market: row(market, GROUP_ROW),
    }),
    decide(state, command) {
      const { crewMemberId, outletId } = command.body;
      if (state.crew === undefined || state.crew.outletId !== outletId) return refuse('unknown crew member');
      if (state.crew.status !== 'ended') return refuse('crew member not ended');
      const facts = marketAt(state.outlet, state.market?.market);
      const today = businessDayAt(command.issuedAt, { utcOffsetMinutes: facts.utcOffsetMinutes, timezone: facts.timezone, reportingHour: state.outlet?.reportingHour ?? 0 }).date;
      const theirs = (offer: Offer) => offer.fromCrewMemberId === crewMemberId || offer.toCrewMemberId === crewMemberId;
      const uncovered = uncover(state.open, crewMemberId, (day) => day >= today, null);
      const lapsedAlready = new Set(uncovered.flatMap((event) => (event.kind === DutyOfferLapsed.kind ? [event.payload.offerId] : [])));
      return accept([...uncovered, ...lapsed(state.open, (offer) => theirs(offer) && !lapsedAlready.has(offer.offerId))]);
    },
  }),
});
