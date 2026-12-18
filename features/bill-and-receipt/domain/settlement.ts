import { z } from 'zod';
import { defineCommand, defineEvent, type KindTraits } from '@makan/contracts';
import { CalendarDate, ResponseCode, TerminalRef } from './tender-commands.ts';
import { NOT_SENT_WHYS, PARK_WHYS } from './tender.values.ts';

const SETTLEMENT_KIND = { scope: 'outlet', stationRaised: true, salePath: false, money: false } as const satisfies KindTraits;

const whileClosed = { authority: 'station', whenClosed: 'runs' } as const;

/**
 * How long the kiosk holds its card terminal for a settlement (journey
 * `business-day.terminal-settled-at-close`): it waits up to `waitMs` for the
 * answer, the X990's settlement wait (X990_TIMEOUTS.settlement: an answer
 * came after more than 120 s on 18 Nov), and a settlement left with no answer
 * keeps the terminal held for `lateAnswerMs`, the window in which the X990
 * adapter still takes a late settlement answer (LATE_SETTLEMENT_MS). Device
 * timings, not the business's choice (J02): no command centre setting.
 */
export const SETTLEMENT_TIMES = { waitMs: 300_000, lateAnswerMs: 600_000 } as const;

/**
 * What the terminal answered a settlement, as the port's `BatchCloseAnswer`
 * gives it (its `failed` named `refused`, as a void's is): the batch it
 * closed, each reference null when the answer does not name it (the outlet's
 * X990 names no terminal id or merchant id); a refusal with its code; never
 * sent; or no answer.
 */
export const SettlementAnswer = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('closed'), terminalId: TerminalRef.nullable(), merchantId: TerminalRef.nullable(), batch: TerminalRef.nullable() }),
  z.object({ outcome: z.literal('refused'), code: ResponseCode }),
  z.object({ outcome: z.literal('not sent'), why: z.enum(NOT_SENT_WHYS) }),
  z.object({ outcome: z.literal('unresolved'), why: z.enum(PARK_WHYS) }),
]);
export type SettlementAnswer = z.infer<typeof SettlementAnswer>;

/** Where a kiosk's settlement stands, as the close slip shows it per terminal: sent and not answered yet, settled, not settled (refused or never sent), or unknown (no answer). */
export const SETTLEMENT_RESULTS = ['waiting', 'settled', 'not settled', 'unknown'] as const;

/** The close slip's word for a settlement's answer, or `waiting` before one. */
export function settlementResult(answer: SettlementAnswer | null): (typeof SETTLEMENT_RESULTS)[number] {
  if (answer === null) return 'waiting';
  switch (answer.outcome) {
    case 'closed':
      return 'settled';
    case 'refused':
    case 'not sent':
      return 'not settled';
    case 'unresolved':
      return 'unknown';
  }
}

/**
 * The card terminal's settlement at the close of the business day
 * (card-payment review G50, CP-3; fnb-pos docs/reference/ghl-terminal
 * risks.md R6): GHL documents only a settlement the POS asks for (command
 * 050, POS Integration v1017 section 3.3). Written before the request goes
 * out, at most once per kiosk and business day (Joel, 26 Nov). This is the
 * terminal closing its batch, not the acquirer's settlement file: matching
 * that file is not built.
 */
export const SendSettlement = {
  ...defineCommand({
    kind: 'send settlement',
    intent: "Before the kiosk asks its card terminal to settle (write-ahead): once its business day is closed and no payment is still open on the terminal, the day's settlement is recorded as sent, at most once per kiosk and business day.",
    actorKinds: ['system'],
    schema: z.object({ businessDay: CalendarDate }),
  }),
  ...whileClosed,
};

/** The terminal's answer to the day's settlement, recorded once. A settlement is never sent again by itself: the manager settles on the terminal by hand. */
export const RecordSettlementAnswer = {
  ...defineCommand({
    kind: 'record settlement answer',
    intent: 'Record what the card terminal answered the settlement sent for a business day: the batch it closed, or why it did not. A settlement is never sent again by itself.',
    actorKinds: ['system'],
    schema: z.object({ businessDay: CalendarDate, answer: SettlementAnswer }),
  }),
  ...whileClosed,
};

/** Raised by the kiosk about its outlet, with no money of its own: the amounts are on the tenders the batch holds. */
export const SettlementSent = defineEvent({
  kind: 'settlement sent',
  version: 1,
  intent: "The kiosk is asking its card terminal to settle the business day's batch, written before the request goes out: the request is never sent twice.",
  payload: z.object({ businessDay: CalendarDate }),
  traits: SETTLEMENT_KIND,
});

export const SettlementAnswered = defineEvent({
  kind: 'settlement answered',
  version: 1,
  intent: "The card terminal's answer to the business day's settlement: the batch it closed, or that it refused, was never asked or never answered.",
  payload: z.object({ businessDay: CalendarDate, answer: SettlementAnswer }),
  traits: SETTLEMENT_KIND,
});

export const settlementCommands = [SendSettlement, RecordSettlementAnswer] as const;
export const settlementEvents = [SettlementSent, SettlementAnswered] as const;
