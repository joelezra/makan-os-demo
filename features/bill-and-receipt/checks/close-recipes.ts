import { cliName } from '@makan/contracts';
import { onClock, recipe } from '@makan/cli/kit';
import { BusinessDayCloseOrdered, CloseBusinessDay, feature as businessDay, openDay } from '../../business-day/domain/index.ts';
import { afterTheWindow, at, attempts, billA, payByCard, payments, tenderFiles } from './tender-recipes.ts';

const closeTheDay = { line: `${businessDay.name} ${cliName(CloseBusinessDay.kind)} --outlet-id {outletId} --business-day 2026-11-18 --reason "Ran out of soup base" --at ${at('12:06:00')}`, expect: 'accepted', events: [BusinessDayCloseOrdered.kind] } as const;
const dayClosed = { line: `${businessDay.name} show ${openDay.name} --station u1`, expect: 'rows', row: { businessDay: { date: '2026-11-18' }, day: 'closed', closedBy: 'manager' } } as const;

/** The close left the draft to its attempt: still open, held by the payment. */
const stillPaying = { line: 'bill-and-receipt show open-drafts --station u1', expect: 'rows', row: { stationId: 'u1', drafts: [{ draftId: '{draftId}', paying: true }] } } as const;
/** The draft has left the open drafts: billed or ended, nothing left to pay or sweep. */
const noOpenDraft = { line: 'bill-and-receipt show open-drafts --station u1', expect: 'rows', row: { stationId: 'u1', drafts: [] } } as const;

/** Bill A paid by card at 12:05 with the terminal holding its answer, then the manager closes 18 Nov at 12:06: the attempt is parked and the draft is not swept. */
const parkedAtClose = (scenario: 'late-answer-after-abandon' | 'late-decline' | 'late-no-card') => [
  ...billA,
  { line: `seam card-terminal arm ${scenario}` },
  payByCard,
  attempts({ attemptId: '{attemptId}', state: 'parked' }),
  closeTheDay,
  dayClosed,
  stillPaying,
];

const inFlightAtClose = (scenario: 'late-answer-after-abandon' | 'late-decline' | 'late-no-card') => [...parkedAtClose(scenario), { line: 'seam card-terminal feed late' }];

const approvedAfterClose = recipe('a card payment in flight when the manager closes the day is approved and issues its bill', {
  intent: "Bill A on u1, card at 12:05; the terminal has not answered when the manager closes 18 Nov at 12:06. The close stops new sales but leaves the paying draft to its attempt, so it is not ended day closed. The terminal then approves: the attempt is confirmed and the bill issued with receipt A-20261118-0001 on the closed day, and the draft leaves the open drafts.",
  journey: 'bill-and-receipt.in-flight-at-close',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...inFlightAtClose('late-answer-after-abandon'),
    attempts({ attemptId: '{attemptId}', state: 'confirmed', approvedGross: 3750 }),
    payments({ draftId: '{draftId}', holding: null, attempts: 1, bill: { receiptNumber: 'A-20261118-0001' } }),
    noOpenDraft,
  ]),
});

const declinedAfterClose = recipe('a card payment in flight when the manager closes the day is declined by the bank, and the draft ends with no bill', {
  intent: "Bill A on u1, card at 12:05; the terminal has not answered when the manager closes 18 Nov at 12:06, and the paying draft is left to its attempt. The host then declines (code 05): the attempt is declined with no bill and the draft ends, payment not completed, as any decline heard after the kiosk stopped waiting does (T8), so it leaves the open drafts and nothing is left to pay on it.",
  journey: 'bill-and-receipt.in-flight-at-close',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...inFlightAtClose('late-decline'),
    attempts({ attemptId: '{attemptId}', state: 'declined', declined: 'declined' }),
    payments({ draftId: '{draftId}', holding: null, attempts: 1, bill: null }),
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'ended', ended: 'payment not completed' } },
    noOpenDraft,
  ]),
});

const nothingPresentedAfterClose = recipe('a card payment in flight when the manager closes the day ends with nothing presented, and the close then ends the draft', {
  intent: "Bill A on u1, card at 12:05; the terminal has not answered when the manager closes 18 Nov at 12:06, and the paying draft is left to its attempt. The terminal then reports nothing presented: on an open day that leaves the draft open for another try (T8), but this day is closed, so once the attempt lets go of it the kiosk ends the draft day closed, with no bill, and it leaves the open drafts.",
  journey: 'bill-and-receipt.in-flight-at-close',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...inFlightAtClose('late-no-card'),
    attempts({ attemptId: '{attemptId}', state: 'declined', declined: 'nothing presented' }),
    payments({ draftId: '{draftId}', holding: null, attempts: 1, bill: null }),
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'ended', ended: 'day closed' } },
    noOpenDraft,
  ]),
});

const abandonedAfterClose = recipe('a card payment in flight when the manager closes the day is abandoned when the terminal stays silent, and its late approval is never a bill', {
  intent: "Bill A on u1, card at 12:05; the terminal has not answered when the manager closes 18 Nov at 12:06, and the paying draft is left to its attempt. The terminal stays silent: at 12:15, the end of the attempt's 10 minute park window, the system abandons it on the closed day as on an open one, and the draft ends payment not completed with no bill and leaves the open drafts. The terminal then approves after all: the kiosk records the late approval on the abandoned attempt, and it is never a bill.",
  journey: 'bill-and-receipt.in-flight-at-close',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...parkedAtClose('late-answer-after-abandon'),
    afterTheWindow(attempts({ attemptId: '{attemptId}', state: 'abandoned' })),
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'ended', ended: 'payment not completed' } },
    noOpenDraft,
    { line: 'seam card-terminal feed late' },
    attempts({ attemptId: '{attemptId}', state: 'abandoned', approvedGross: 3750 }),
    payments({ draftId: '{draftId}', holding: null, attempts: 1, bill: null }),
  ]),
});

export const closeRecipes = [approvedAfterClose, declinedAfterClose, nothingPresentedAfterClose, abandonedAfterClose] as const;
