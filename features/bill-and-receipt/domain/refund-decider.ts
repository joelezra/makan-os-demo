import { GROUP_ROW, accept, businessDayAt, deciderFor, marketAt, recordIdOf, refuse, row, type Decider } from '@makan/contracts';
import { market, outlets } from '../../organisation/domain/index.ts';
import type { declared } from './manifest.ts';
import { RefundReasonsSet, RefundRecorded, type RecordRefund, type SetRefundReasons } from './refund.ts';
import { billRefunds, refundReasons } from './refund-projections.ts';
import { DEFAULT_REFUND_REASONS, replayRefund, sameReason } from './refund.values.ts';

const { on } = deciderFor<typeof declared>();

/**
 * The refund's decisions, in the cloud: the owner keeps the group's refund
 * reason list, and a manager records a refund against a bill the cloud holds
 * (its kiosk uploaded it), at that bill's outlet, with a reason on the list.
 * The amount is replayed from the bill (`replayRefund`), so the bill's refunds
 * never add up to more than it collected; refunds of one bill are decided one
 * at a time, each loading the bill as the last one left it.
 */
export const refundDecider: Pick<Decider<typeof declared, never>, typeof SetRefundReasons.kind | typeof RecordRefund.kind> = {
  'set refund reasons': on('set refund reasons', {
    load: () => ({ held: row(refundReasons, GROUP_ROW) }),
    decide(state, command) {
      const { reasons } = command.body;
      const twice = reasons.find((reason, at) => reasons.findIndex((other) => sameReason(other, reason)) !== at);
      if (twice !== undefined) return refuse('refund reason named twice', { reason: twice });
      const was = state.held?.reasons ?? DEFAULT_REFUND_REASONS;
      if (was.length === reasons.length && was.every((reason, at) => reason === reasons[at])) return accept([]);
      return accept([RefundReasonsSet.emit({ reasons }, {})]);
    },
  }),

  'record refund': on('record refund', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), bill: row(billRefunds, command.body.billId), reasons: row(refundReasons, GROUP_ROW), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      const { outlet, bill } = state;
      if (outlet === undefined) return refuse('unknown outlet');
      if (bill?.outletId !== command.body.outletId) return refuse('unknown bill');
      const reasons: readonly string[] = state.reasons?.reasons ?? DEFAULT_REFUND_REASONS;
      if (!reasons.includes(command.body.reason)) return refuse('unknown refund reason');
      if (bill.collected === 0) return refuse('nothing collected');
      const replay = replayRefund(bill, command.body.lines);
      if (replay.fault !== null) return refuse(replay.fault, { lineId: replay.lineId });
      const local = marketAt(outlet, state.market?.market);
      const where = { outletId: outlet.outletId, businessDay: businessDayAt(command.issuedAt, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: outlet.reportingHour }) };
      const { billId, receiptNumber, collected, refunded } = bill;
      return accept([RefundRecorded.emit({ refundId: recordIdOf(command.commandId), billId, receiptNumber, lines: [...replay.lines], amount: replay.amount, reason: command.body.reason, madeAt: command.body.madeAt, collected, refundedBefore: refunded }, where)]);
    },
  }),
};
