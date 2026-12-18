import { declareFeature, defineFeature } from '@makan/contracts';
import {
  TakeDutyOffer,
  AddDuty,
  ApproveDutySwap,
  GrantLeave,
  AskForLeave,
  ChangeDuty,
  ClockIn,
  ClockOut,
  CorrectAttendance,
  DeclineDutyOffer,
  DeclineDutySwap,
  DeclineLeave,
  EndDuty,
  OfferDuty,
  PublishRoster,
  SetClockInPlace,
  SetRosterSettings,
  WithdrawDutyOffer,
  RevealLeaveReason,
  EraseLeaveReason,
  RevealAttendanceExplanation,
  EraseAttendanceExplanation,
  UncoverEndedCrewMember,
  commands,
} from './commands.ts';
import { crewMembers } from '../../crew/domain/index.ts';
import { decider } from './decider.ts';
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
  events,
} from './events.ts';
import { uncoverEndedCrewMember } from './process.ts';
import { projections } from './projections.ts';
import { attendanceExplanation, leaveReason, records } from './records.ts';

/**
 * The declaration (fnb-pos docs/spec/staff-app.md A4 to A7). Managers plan
 * and publish duties, correct attendance and decide leave and swaps through
 * the outlet gate; crew clock in and out, ask for leave and offer duties as
 * the `crew` actor, checked here against the crew list (`crew member ended`,
 * `another outlet`). A clock-in is never refused for being late or away. A
 * leave reason lives in the `leave reason` record, which a manager reads through
 * `reveal leave reason`, and a correction's note in the `attendance explanation`
 * record, read through `reveal attendance explanation`; an ended crew member's open roster is cleared by the
 * `uncover-ended-crew-member` process.
 */
export const declared = declareFeature(commands, events)({
  name: 'roster',
  pillar: 'none',
  intent: "Crew duties at each outlet: a manager plans and publishes the roster, crew clock in and out on their phones (late and away recorded, never refused), ask for leave and offer duties to colleagues, and a manager corrects attendance and decides leave and swaps.",
  commands: {
    'set roster settings': { command: SetRosterSettings, emits: ['roster settings set'], refuses: ['role label named twice', 'leave kind named twice', 'correction reason named twice'] },
    'set clock-in place': { command: SetClockInPlace, emits: ['clock-in place set'], refuses: ['unknown outlet'] },
    'add duty': { command: AddDuty, emits: ['duty added'], refuses: ['unknown outlet', 'duty already added', 'unknown crew member', 'unknown role label'] },
    'change duty': { command: ChangeDuty, emits: ['duty changed', 'duty offer lapsed'], refuses: ['unknown duty', 'duty ended', 'unknown crew member', 'unknown role label'] },
    'end duty': { command: EndDuty, emits: ['duty ended', 'duty offer lapsed'], refuses: ['unknown duty', 'duty ended'] },
    'publish roster': { command: PublishRoster, emits: ['duty published'], refuses: ['days out of order', 'too many days', 'no draft duties'] },
    'clock in': { command: ClockIn, emits: ['clocked in'], refuses: ['crew member not admitted', 'another outlet', 'unknown outlet', 'attendance already recorded', 'crew member already clocked in', 'unknown duty'] },
    'clock out': { command: ClockOut, emits: ['clocked out'], refuses: ['unknown attendance', 'attendance already clocked out'] },
    'correct attendance': { command: CorrectAttendance, emits: ['attendance explanation erased', 'attendance corrected'], refuses: ['unknown attendance', 'clock-out before clock-in', 'unknown correction reason'] },
    'ask for leave': { command: AskForLeave, emits: ['leave asked'], refuses: ['crew member not admitted', 'another outlet', 'leave already asked', 'days out of order', 'too many days', 'unknown leave kind'] },
    'grant leave': { command: GrantLeave, emits: ['leave granted', 'duty uncovered', 'duty offer lapsed'], refuses: ['unknown leave', 'leave already decided'] },
    'decline leave': { command: DeclineLeave, emits: ['leave declined'], refuses: ['unknown leave', 'leave already decided'] },
    'offer duty': { command: OfferDuty, emits: ['duty offered'], refuses: ['unknown duty', 'duty offer already made', 'same crew member', 'unknown crew member'] },
    'take duty offer': { command: TakeDutyOffer, emits: ['duty offer taken'], refuses: ['unknown duty offer', 'duty offer already answered', 'offered duty changed'] },
    'decline duty offer': { command: DeclineDutyOffer, emits: ['duty offer declined'], refuses: ['unknown duty offer', 'duty offer already answered'] },
    'withdraw duty offer': { command: WithdrawDutyOffer, emits: ['duty offer withdrawn'], refuses: ['unknown duty offer', 'duty offer already answered'] },
    'approve duty swap': { command: ApproveDutySwap, emits: ['duty swapped', 'duty offer lapsed'], refuses: ['unknown duty offer', 'duty offer not taken', 'offered duty changed'] },
    'decline duty swap': { command: DeclineDutySwap, emits: ['duty swap declined'], refuses: ['unknown duty offer', 'duty offer not taken'] },
    'reveal leave reason': { command: RevealLeaveReason, emits: ['leave reason revealed'], refuses: ['unknown leave', 'no leave reason'] },
    'erase leave reason': { command: EraseLeaveReason, emits: ['leave reason erased'], refuses: ['unknown leave', 'no leave reason'] },
    'reveal attendance explanation': { command: RevealAttendanceExplanation, emits: ['attendance explanation revealed'], refuses: ['unknown attendance', 'no attendance explanation'] },
    'erase attendance explanation': { command: EraseAttendanceExplanation, emits: ['attendance explanation erased'], refuses: ['unknown attendance', 'no attendance explanation'] },
    'uncover ended crew member': { command: UncoverEndedCrewMember, emits: ['duty uncovered', 'duty offer lapsed'], refuses: ['unknown crew member', 'crew member not ended'] },
  },
  events: {
    'roster settings set': RosterSettingsSet,
    'clock-in place set': ClockInPlaceSet,
    'duty added': DutyAdded,
    'duty changed': DutyChanged,
    'duty ended': DutyEnded,
    'duty published': DutyPublished,
    'clocked in': ClockedIn,
    'clocked out': ClockedOut,
    'attendance corrected': AttendanceCorrected,
    'leave asked': LeaveAsked,
    'leave granted': LeaveGranted,
    'leave declined': LeaveDeclined,
    'duty offered': DutyOffered,
    'duty offer taken': DutyOfferTaken,
    'duty offer declined': DutyOfferDeclined,
    'duty offer withdrawn': DutyOfferWithdrawn,
    'duty swapped': DutySwapped,
    'duty swap declined': DutySwapDeclined,
    'duty uncovered': DutyUncovered,
    'duty offer lapsed': DutyOfferLapsed,
    'leave reason revealed': LeaveReasonRevealed,
    'leave reason erased': LeaveReasonErased,
    'attendance explanation revealed': AttendanceExplanationRevealed,
    'attendance explanation erased': AttendanceExplanationErased,
  },
});

export const manifest = defineFeature(declared, {
  decider,
  records,
  projections,
  processes: [uncoverEndedCrewMember],
  seams: [],
  consumes: [...crewMembers.consumes],
  identity: {
    record: leaveReason,
    rowField: 'leaveId',
    reveals: [
      { command: RevealLeaveReason, event: LeaveReasonRevealed, ids: 'leaveId', fields: { note: ['note'] } },
      { command: RevealAttendanceExplanation, event: AttendanceExplanationRevealed, ids: 'correctionId', fields: { explanation: ['explanation'] }, record: attendanceExplanation, rowField: 'correctionId' },
    ],
  },
});
