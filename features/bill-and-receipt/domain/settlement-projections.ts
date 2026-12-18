import { z } from 'zod';
import { Instant, RecordId, StationId, defineProjection } from '@makan/contracts';
import { SETTLEMENT_RESULTS, SettlementAnswer, SettlementAnswered, SettlementSent, settlementResult } from './settlement.ts';
import { CalendarDate } from './tender-commands.ts';
import { LateRailAnswerRecorded, PaymentAttempted, PaymentConfirmed, PaymentDeclined, PaymentNotSent, TenderAttemptAbandoned, TenderAttemptParked, TenderAttemptVoidNotConfirmed, TenderAttemptVoidSent, TenderAttemptVoided, TerminalCheckApplied } from './tender-events.ts';

const TERMINAL_WORK = ['in flight', 'parked', 'void owed'] as const;

type Open = { readonly attemptId: RecordId; readonly why: (typeof TERMINAL_WORK)[number] };

const without = (open: readonly Open[], attemptId: RecordId) => open.filter((work) => work.attemptId !== attemptId);
const holding = (open: readonly Open[], attemptId: RecordId, why: Open['why']) => [...without(open, attemptId), { attemptId, why }];

/**
 * Each kiosk's latest settlement and what is still open on its card terminal.
 * The latest: the business day it was sent for, when, the terminal's answer
 * once heard and the close slip's word for it (`result`). Business days only
 * move forward, so `send settlement` is refused for a day at or before the
 * latest one: at most once per kiosk and business day, a reopen included.
 * Open on the terminal: each payment in flight, parked, or owing a void until
 * it is voided (a manager's terminal check that it was voided by hand
 * counts); a void must land in the batch of its sale, so while any is open the
 * kiosk does not settle.
 */
export const settlements = defineProjection({
  name: 'settlements',
  staffReads: { 'operations-manager': 'all' },
  stationField: 'stationId',
  trading: 'all',
  intent: "Each kiosk's latest card terminal settlement (the business day, when it was sent, what the terminal answered and the close slip's word for it) and the payments still open on its terminal.",
  consumes: [SettlementSent, SettlementAnswered, PaymentAttempted, TenderAttemptParked, PaymentConfirmed, PaymentDeclined, PaymentNotSent, TenderAttemptAbandoned, LateRailAnswerRecorded, TenderAttemptVoidSent, TenderAttemptVoided, TenderAttemptVoidNotConfirmed, TerminalCheckApplied],
  row: z.object({
    stationId: StationId,
    latest: z.object({ businessDay: CalendarDate, sentAt: Instant, answer: SettlementAnswer.nullable(), answeredAt: Instant.nullable(), result: z.enum(SETTLEMENT_RESULTS) }).nullable(),
    openOnTerminal: z.array(z.object({ attemptId: RecordId, why: z.enum(TERMINAL_WORK) })).max(50),
  }),
  keyOf: (event) => event.stationId,
  apply: (current, event) => {
    const row = current ?? { stationId: event.stationId, latest: null, openOnTerminal: [] };
    const open = row.openOnTerminal;
    switch (event.kind) {
      case 'settlement sent':
        return { ...row, latest: { businessDay: event.payload.businessDay, sentAt: event.eventTime, answer: null, answeredAt: null, result: settlementResult(null) } };
      case 'settlement answered': {
        const latest = row.latest ?? { businessDay: event.payload.businessDay, sentAt: event.eventTime };
        return { ...row, latest: { ...latest, answer: event.payload.answer, answeredAt: event.eventTime, result: settlementResult(event.payload.answer) } };
      }
      case 'payment attempted':
        return { ...row, openOnTerminal: holding(open, event.payload.attemptId, 'in flight') };
      case 'tender attempt parked':
        return { ...row, openOnTerminal: holding(open, event.payload.attemptId, 'parked') };
      case 'payment declined':
        return { ...row, openOnTerminal: event.payload.approval === null ? without(open, event.payload.attemptId) : holding(open, event.payload.attemptId, 'void owed') };
      case 'late rail answer recorded':
        return event.payload.approval === null ? row : { ...row, openOnTerminal: holding(open, event.payload.attemptId, 'void owed') };
      case 'payment confirmed':
      case 'payment not sent':
      case 'tender attempt abandoned':
      case 'tender attempt voided':
        return { ...row, openOnTerminal: without(open, event.payload.attemptId) };
      case 'tender attempt void sent':
      case 'tender attempt void not confirmed':
        return row;
      case 'terminal check applied': {
        const owesVoid = open.some((work) => work.attemptId === event.payload.attemptId && work.why === 'void owed');
        return owesVoid && event.payload.finding.outcome !== 'voided by hand' ? row : { ...row, openOnTerminal: without(open, event.payload.attemptId) };
      }
    }
  },
});
