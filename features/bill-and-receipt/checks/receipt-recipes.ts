import { onClock, recipe } from '@makan/cli/kit';
import { cashbackProgrammeFiles, publishCashbackProgrammeStep } from '../../crm/checks/index.ts';
import { sampleMenuSteps } from '../../menu-catalogue/checks/index.ts';
import { demoShopSteps } from '../../organisation/checks/index.ts';
import { at, billA, payByCard, tenderFiles } from './tender-recipes.ts';

const UNKNOWN_BILL = '0192a1b2-0000-7000-8000-00000000b0ff';

/**
 * The receipt (station effects): a staff reprint appends `receipt reprint
 * asked`, and the kiosk's receipt effect prints the copy on the printer
 * (domain/receipt-effect.ts) and records it printed. The printer emulator
 * keeps what it printed under the asking event's id (`seam printer inbox`),
 * and the recipe reads that paper: a receipt marked COPY, then the first
 * print's receipt number and bill A's figures. The card terminal is offline
 * before the reprint: a reprint never reaches it. Who asked is the actor on
 * the event's envelope, which no recipe read shows (`pos outcomes` holds only
 * cloud-decided commands), so it is asserted by
 * station/tests/receipt-station.test.ts. The kiosk has no staff PIN menu yet:
 * the reprint is issued as the staff actor at the kiosk's executor, the same
 * command a PIN-menu entry will issue once that menu exists.
 */
const reprint = recipe("a staff member reprints a paid bill's receipt as a COPY with no manager; a bill the kiosk never issued is refused", {
  intent: "At KM Test, kiosk u1: bill A is paid by card and issued as receipt A-20261118-0001. The card terminal then goes offline. A staff member asks for a copy at the kiosk (as staff at its executor; the PIN-menu entry is not built yet): the copy prints with the same receipt number and figures, the bowl's 486 g at RM3.50/50g under its line, marked COPY, and the reprint is recorded with who asked. A bill u1 never issued is refused.",
  journey: 'bill-and-receipt.reprint',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm approve' },
    payByCard,
    { line: 'bill-and-receipt show issued-receipts --station u1', expect: 'rows', row: { receiptNumber: 'A-20261118-0001', printed: true, copies: 0 }, capture: { billId: 'rows.0.billId' } },
    { line: 'seam card-terminal arm terminal-offline' },
    { line: 'bill-and-receipt reprint-receipt --bill-id {billId} --station u1 --as staff', expect: 'accepted', events: ['receipt reprint asked'], capture: { askedId: 'events.0.eventId' } },
    {
      line: 'seam printer inbox --key {askedId}',
      printed: {
        kind: 'receipt',
        lines: [
          { kind: 'text', text: 'COPY', size: 'large' },
          { kind: 'pair', left: 'Receipt no.', right: 'A-20261118-0001' },
          { kind: 'pair', left: 'Signature mala', right: 'RM34.02' },
          { kind: 'text', text: '486 g at RM3.50/50g' },
          { kind: 'pair', left: 'Subtotal', right: 'RM37.52' },
          { kind: 'pair', left: 'Tax', right: 'RM0.00' },
          { kind: 'pair', left: 'Rounding', right: '-RM0.02' },
          { kind: 'pair', left: 'Total', right: 'RM37.50' },
        ],
      },
    },
    { line: 'bill-and-receipt show issued-receipts --station u1', expect: 'rows', row: { billId: '{billId}', copies: 1 } },
    { line: `bill-and-receipt reprint-receipt --bill-id ${UNKNOWN_BILL} --station u1 --as staff`, expect: { refused: 'unknown bill' } },
  ]),
});

const buzzerOnTop = recipe('a receipt carries the buzzer big on top, the receipt number labelled Receipt no., and the card by its type and last 4 only', {
  intent: 'At KM Test, kiosk u1: bill A, buzzer 12, is paid by card and issued as receipt A-20261118-0001. A staff member reprints it: the paper reads Buzzer 12 in huge type, then Receipt no. A-20261118-0001, then VISA **** 4242 for the amount paid.',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'seam card-terminal arm approve' },
    payByCard,
    { line: 'bill-and-receipt show issued-receipts --station u1', expect: 'rows', row: { receiptNumber: 'A-20261118-0001' }, capture: { billId: 'rows.0.billId' } },
    { line: 'bill-and-receipt reprint-receipt --bill-id {billId} --station u1 --as staff', expect: 'accepted', events: ['receipt reprint asked'], capture: { askedId: 'events.0.eventId' } },
    {
      line: 'seam printer inbox --key {askedId}',
      printed: {
        kind: 'receipt',
        lines: [
          { kind: 'text', text: 'Buzzer 12', size: 'huge' },
          { kind: 'pair', left: 'Receipt no.', right: 'A-20261118-0001' },
          { kind: 'pair', left: 'VISA **** 4242', right: 'RM37.50' },
        ],
      },
    },
  ]),
});

const receiptNo = { kind: 'pair', left: 'Receipt no.', right: 'A-20261118-0001' } as const;
const perFiftyGrams = { kind: 'text', text: '486 g at RM3.50/50g' } as const;
const total = { kind: 'pair', left: 'Total', right: 'RM37.50' } as const;
const issued = (row: Readonly<Record<string, unknown>>) => ({ line: 'bill-and-receipt show issued-receipts --station u1', expect: 'rows', row, capture: { issuedId: 'rows.0.billIssuedEventId' } }) as const;

const firstReceiptWithQr = recipe('a paid bill prints its first receipt by itself, with the QR to collect its cashback when the cloud answers in time', {
  intent: "At KM Test the owner has published the membership programme (Mala Mini earns 0.5%). Kiosk u1: bill A is paid by card, RM37.50, and issued as A-20261118-0001. Nobody asks: the receipt prints at once, not a COPY, with the bowl's 486 g at RM3.50/50g, and under the payment what the bill earns and the QR to collect it. The QR's code is the cloud's, single-use and kept nowhere, so its line is matched by kind; station/tests/cashback.test.ts checks the link.",
  files: { ...tenderFiles, ...cashbackProgrammeFiles },
  steps: onClock(at('12:05:00'), [
    ...billA,
    publishCashbackProgrammeStep,
    { line: 'seam card-terminal arm approve' },
    payByCard,
    issued({ receiptNumber: 'A-20261118-0001', printed: true, copies: 0 }),
    {
      line: 'seam printer inbox --key {issuedId}',
      printed: { kind: 'receipt', lines: [receiptNo, perFiftyGrams, total, { kind: 'text', text: 'Earn RM0.19 cashback on this order' }, { kind: 'qr' }] },
    },
  ]),
});

const firstReceiptOffline = recipe('with the cloud out of reach a paid bill still prints its first receipt at once, without the cashback QR', {
  intent: 'At KM Test the internet is down when kiosk u1 issues bill A, paid by card: the receipt prints at once, with the same figures and the price per 50 g, and no cashback QR, since no code can come (station/tests/cashback.test.ts proves the paper holds none).',
  files: { ...tenderFiles, ...cashbackProgrammeFiles },
  steps: onClock(at('12:05:00'), [
    ...billA,
    publishCashbackProgrammeStep,
    { line: 'seam cloud-link arm offline' },
    { line: 'seam card-terminal arm approve' },
    payByCard,
    issued({ receiptNumber: 'A-20261118-0001', printed: true, copies: 0 }),
    { line: 'seam printer inbox --key {issuedId}', printed: { kind: 'receipt', lines: [receiptNo, perFiftyGrams, total] } },
  ]),
});

const receiptOnlyWhenAsked = recipe("an outlet set to print receipts only when staff ask prints nothing for a paid bill until staff ask, then a COPY", {
  intent: 'A manager sets KM Test to print receipts only when staff ask; kiosk u1 syncs it. Bill A is paid by card and issued as A-20261118-0001: nothing prints. A staff member then asks for it, and it prints marked COPY with the same receipt number.',
  files: tenderFiles,
  steps: onClock(at('12:05:00'), [
    ...billA,
    { line: 'bill-and-receipt set-receipt-printing --outlet-id {outletId} --printing "when staff ask"', expect: 'accepted', events: ['receipt printing set'] },
    { line: 'bill-and-receipt show receipt-printing --station u1', expect: 'rows', row: { printing: 'when staff ask' } },
    { line: 'seam card-terminal arm approve' },
    payByCard,
    issued({ receiptNumber: 'A-20261118-0001', printed: false, copies: 0 }),
    { line: 'seam printer inbox --key {issuedId}', printed: 'nothing' },
    { line: 'bill-and-receipt show issued-receipts --station u1', expect: 'rows', row: { receiptNumber: 'A-20261118-0001' }, capture: { billId: 'rows.0.billId' } },
    { line: 'bill-and-receipt reprint-receipt --bill-id {billId} --station u1 --as staff', expect: 'accepted', events: ['receipt reprint asked'], capture: { askedId: 'events.0.eventId' } },
    { line: 'seam printer inbox --key {askedId}', printed: { kind: 'receipt', lines: [{ kind: 'text', text: 'COPY', size: 'large' }, receiptNo] } },
  ]),
});

const orderOn = (station: 'u1' | 'u2', draft: string) =>
  [
    { line: `bill-and-receipt start-draft --station ${station}`, expect: 'accepted', events: ['draft started'], capture: { [draft]: 'events.0.payload.draftId' } },
    { line: `bill-and-receipt pick-base --draft-id {${draft}} --item-id {baseId} --station ${station}`, expect: 'accepted' },
    { line: `bill-and-receipt pick-spice --draft-id {${draft}} --item-id {spiceId} --station ${station}`, expect: 'accepted' },
    { line: 'seam scale feed 486' },
    { line: `bill-and-receipt weigh-bowl --draft-id {${draft}} --station ${station}`, expect: 'accepted', events: ['bowl added'] },
    { line: 'seam scale feed 0' },
    { line: `bill-and-receipt review-order --draft-id {${draft}} --station ${station}`, expect: 'accepted', events: ['order reviewed'] },
  ] as const;

const payOn = (station: 'u1' | 'u2', draft: string, service: string, time: string) => ({ line: `bill-and-receipt start-tender-attempt --draft-id {${draft}} --rail card --from ${service} --station ${station} --at ${at(time)}`, expect: 'accepted', events: ['payment attempted'] }) as const;

const counterOn = (station: 'u1' | 'u2') => ({ line: `bill-and-receipt show receipt-counters --station ${station}`, expect: 'rows' }) as const;
const receiptsOn = (station: 'u1' | 'u2') => ({ line: `bill-and-receipt show issued-receipts --station ${station}`, expect: 'rows' }) as const;

const receiptNumberAtPayment = recipe('a receipt number is taken only when the payment confirms, so an unpaid draft leaves no gap, and two kiosks in one outage each count their own', {
  intent:
    "At KM Test, the demo shop's test outlet. Kiosk u1 starts an order, the card is declined and the diner walks away: it ends unpaid and u1 holds no receipt counter for the day. The internet then goes down. u1's next diner pays by card and gets receipt A-20261118-0001, so the unpaid order took no number; kiosk u2, in the same outage, pays its own diner as B-20261118-0001. u1's next paid bill is A-20261118-0002, and the first bill still reads A-20261118-0001.",
  journey: 'bill-and-receipt.receipt-number-at-payment',
  files: {
    ...tenderFiles,
    'service-u2.json': JSON.stringify({ service: { buzzer: 13, clips: [32], dining: 'dine in' } }),
    'service-next.json': JSON.stringify({ service: { buzzer: 14, clips: [33], dining: 'dine in' } }),
  },
  steps: onClock(at('09:00:00'), [
    ...demoShopSteps(at('09:00:00')),
    ...sampleMenuSteps,
    ...orderOn('u1', 'unpaid'),
    { line: 'seam card-terminal arm decline' },
    payOn('u1', 'unpaid', 'service.json', '12:00:00'),
    { line: 'bill-and-receipt end-draft --draft-id {unpaid} --reason idle --station u1', expect: 'accepted', events: ['draft ended'] },
    { ...counterOn('u1'), noRow: { stationId: 'u1' } },
    { line: 'seam cloud-link arm offline' },
    { line: 'seam card-terminal arm approve' },
    ...orderOn('u1', 'billA'),
    payOn('u1', 'billA', 'service.json', '12:05:00'),
    ...orderOn('u2', 'billB'),
    payOn('u2', 'billB', 'service-u2.json', '12:06:00'),
    { ...receiptsOn('u1'), row: { receiptNumber: 'A-20261118-0001' }, capture: { firstBill: 'rows.0.billId' } },
    { ...receiptsOn('u2'), row: { receiptNumber: 'B-20261118-0001' } },
    ...orderOn('u1', 'nextBill'),
    payOn('u1', 'nextBill', 'service-next.json', '12:10:00'),
    { ...receiptsOn('u1'), row: { receiptNumber: 'A-20261118-0002' } },
    { ...receiptsOn('u1'), row: { billId: '{firstBill}', receiptNumber: 'A-20261118-0001' } },
    { ...counterOn('u1'), row: { stationId: 'u1', businessDate: '2026-11-18', last: 2 } },
    { ...counterOn('u2'), row: { stationId: 'u2', businessDate: '2026-11-18', last: 1 } },
  ]),
});

export const receiptRecipes = [reprint, buzzerOnTop, receiptNumberAtPayment, firstReceiptWithQr, firstReceiptOffline, receiptOnlyWhenAsked] as const;
