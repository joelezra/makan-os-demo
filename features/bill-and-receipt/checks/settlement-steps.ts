import { at, billA, tenderFiles } from './tender-recipes.ts';

const settlementsAt = (time: string) => `bill-and-receipt show settlements --station u1 --at ${at(time)}`;

/** What every settlement line reads: buzzer 12, clip 31, dine in, as bill A pays. */
export const settlementFiles = tenderFiles;

/**
 * Kiosk u1 on 18 Nov: bill A, paid by card at 21:55 with the card terminal on
 * its `timeout` script, so the terminal never answers and the attempt parks
 * until 22:05, its 10 minute window. The lines stay here, the feature that
 * owns them (F04); the journey's recipe is business-day's.
 */
export const parkedBeforeTheClose = [
  ...billA,
  { line: 'seam card-terminal arm timeout' },
  { line: `bill-and-receipt start-tender-attempt --draft-id {draftId} --rail card --from service.json --station u1 --at ${at('21:55:00')}`, expect: 'accepted', events: ['payment attempted'], capture: { attemptId: 'events.0.payload.attemptId' } },
] as const;

/** At `time` u1 has sent no settlement: the parked payment is still open on its terminal. */
export const noSettlementWhileParked = (time: string) => ({ line: settlementsAt(time), expect: 'rows', row: { stationId: 'u1', latest: null, openOnTerminal: [{ attemptId: '{attemptId}', why: 'parked' }] } }) as const;

/** At `time` the parked payment has been abandoned and its draft ended, with no bill. */
export const abandonedAt = (time: string) =>
  [
    { line: `bill-and-receipt show tender-attempts --station u1 --at ${at(time)}`, expect: 'rows', row: { attemptId: '{attemptId}', state: 'abandoned' } },
    { line: `bill-and-receipt show drafts --station u1 --at ${at(time)}`, expect: 'rows', row: { status: 'ended', ended: 'payment not completed' } },
  ] as const;

/** At `time` u1 has settled 18 Nov once: its terminal closed its batch, nothing is open on it, and the close slip reads settled. The demo shop's kiosks share one card terminal emulator, so the batch number depends on which kiosk settled first. */
export const settledOnce = (time: string) => ({ line: settlementsAt(time), expect: 'rows', row: { stationId: 'u1', latest: { businessDay: '2026-11-18', answer: { outcome: 'closed' }, result: 'settled' }, openOnTerminal: [] } }) as const;

/** A second settlement of 18 Nov on u1 at `time`, as the tender runtime: refused, already sent. */
export const settleAgain = (time: string) => ({ line: `bill-and-receipt send-settlement --business-day 2026-11-18 --station u1 --as system:tender-runtime --at ${at(time)}`, expect: { refused: 'settlement already sent' } }) as const;
