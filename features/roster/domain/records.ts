import { z } from 'zod';
import { defineRecord } from '@makan/contracts';
import { AttendanceExplanation, LeaveNote } from './commands.ts';

/**
 * A crew member's note on a leave request, by the request's id (fnb-pos
 * docs/spec/staff-app.md A6): personal, so it lives outside the log, where a
 * manager can erase it; the log says only whether the request had one.
 */
export const leaveReason = defineRecord({
  name: 'leave reason',
  intent: "The note a crew member left on a leave request, in their own words. Personal (it may name an illness or a family matter); outside the log; read by a manager through `reveal leave reason`; erasable.",
  schema: z.object({ note: LeaveNote }),
  identity: [],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: false },
});

/**
 * A manager's explanation of an attendance correction, by the correction's id
 * (`correctionId`, from its command's id, so a later correction never
 * writes over an erased one): personal, so it lives outside the log, where a
 * manager can erase it; the log says only whether the correction had one.
 */
export const attendanceExplanation = defineRecord({
  name: 'attendance explanation',
  intent: "The explanation a manager gave of an attendance correction, in their own words. Personal (it may name a crew member's illness or family matter); outside the log; read by a manager through `reveal attendance explanation`; erasable, and erased when the attendance is corrected again.",
  schema: z.object({ explanation: AttendanceExplanation }),
  identity: [],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: false },
});

export const records = [leaveReason, attendanceExplanation] as const;
export type RosterRecordKind = (typeof records)[number];
