import type { z } from 'zod';
import { defineStationEffect, defineStationReaction, type EventOf } from '@makan/contracts';
import { cardTerminal, type BatchCloseAnswer } from '../../../seams/card-terminal/port/index.ts';
import { TENDER_RUNTIME, refOrNull } from './card-charge.ts';
import { RecordSettlementAnswer, SETTLEMENT_TIMES, SendSettlement, SettlementSent, type SettlementAnswer } from './settlement.ts';
import { settlements } from './settlement-projections.ts';
import { ResponseCode } from './tender-commands.ts';

type Answer = z.input<typeof SettlementAnswer>;

/**
 * The settlement owed at the close (journey
 * `business-day.terminal-settled-at-close`): once the kiosk's business day is
 * closed, by a manager or at the auto-close time, and nothing is open on its
 * card terminal (a sale in flight or parked finishes first, a void owed lands
 * first), the system sends that day's settlement, once. A settlement already
 * sent for the day, or a later one, owes nothing: a reopen and a second close
 * send no second settlement. At the auto-close time the next day opens at
 * once, so a payment still open then leaves that day unsettled, for the
 * manager to settle on the terminal by hand.
 */
export const settleAtClose = defineStationReaction({
  name: 'settle the card terminal at close',
  intent: "Send the closed business day's card terminal settlement once, as the system, when nothing is open on the terminal.",
  reads: settlements,
  issues: [SendSettlement],
  actor: TENDER_RUNTIME,
  runsOn: ['unattended'],
  owed: (row, context) => {
    const day = context.businessDay?.date;
    if (day === undefined || context.day !== 'closed') return [];
    if (row !== undefined && (row.openOnTerminal.length > 0 || (row.latest !== null && row.latest.businessDay >= day))) return [];
    const view = context.trading.mode === 'test' ? `test epoch ${String(context.trading.epoch)}` : 'live';
    return [{ kind: SendSettlement.kind, body: { businessDay: day }, key: `${view} ${day}` }];
  },
});

function answerOf(answer: BatchCloseAnswer): Answer {
  switch (answer.outcome) {
    case 'closed':
      return { outcome: 'closed', terminalId: refOrNull(answer.terminalId), merchantId: refOrNull(answer.merchantId), batch: refOrNull(answer.batch) };
    case 'failed':
      return { outcome: 'refused', code: ResponseCode.parse(answer.code) };
    case 'not sent':
      return { outcome: 'not sent', why: answer.why };
    case 'unresolved':
      return { outcome: 'unresolved', why: answer.why };
  }
}

type Sent = EventOf<typeof SettlementSent>;

const settle = (event: Sent, answer: Answer) => [{ kind: RecordSettlementAnswer.kind, body: { businessDay: event.payload.businessDay, answer }, key: event.payload.businessDay }] as const;

/**
 * The settlement (G50, R6): a `settlement sent` goes to the card terminal
 * once, as GHL's command 050, and its answer is recorded. The terminal is held
 * for it: the call waits for the seam like a sale, waits up to the settlement
 * wait for the answer, and one with no answer keeps the terminal held for the
 * late answer window, so no sale or void is written to a terminal still
 * settling. At most once: a settlement refused, never sent or never answered
 * is not sent again by itself; the manager settles on the terminal by hand.
 * A refused record has nothing to record it (`record settlement answer` is
 * refused only for a day that is no longer the latest, or one answered
 * already): the event stays in doubt and the station's status says so.
 */
export const cardSettlement = defineStationEffect({
  name: 'card settlement',
  intent: "Send the business day's settlement to the card terminal once, and record what it answered.",
  on: [SettlementSent],
  seam: cardTerminal,
  kinds: ['unattended'],
  issues: [RecordSettlementAnswer],
  actor: TENDER_RUNTIME,
  delivery: 'at most once',
  timeoutMs: SETTLEMENT_TIMES.waitMs + 10_000,
  async run(event, terminal) {
    const answer = answerOf(await terminal.closeBatch());
    return answer.outcome === 'unresolved' ? { settled: settle(event, answer), hold: true } : { settled: settle(event, answer) };
  },
  lost: (event, why) => settle(event, { outcome: 'unresolved', why }),
  fallback: (event) => settle(event, { outcome: 'not sent', why: 'link down' }),
  refused: () => [],
  holdAfterNoAnswerMs: SETTLEMENT_TIMES.lateAnswerMs,
  unlockOn: [],
});
