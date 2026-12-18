import { describe, it } from 'vitest';
import { FIRST_TEST_EPOCH, OutletId, Series, StationId, type AnyEventKind, type StationContext } from '@makan/contracts';
import { fixtureStream, given, projectionContract, type CommandFixture, type FixtureEvent, type IssuedFixture } from '@makan/contracts/testing';
import { ListingSet, feature as menuCatalogue } from '../../../menu-catalogue/domain/index.ts';
import { ItemCreated, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { LegalEntitySet, OutletLegalEntitySet, OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { BowlAdded, DraftStarted, events } from '../events.ts';
import { BillIssued, PaymentAttempted } from '../tender-events.ts';

/**
 * Every bill-and-receipt projection rebuilds to what it maintained
 * incrementally (ADR 0005 A.5), over one stream that touches every kind each
 * consumes. The stream is what the decider emits for a day at kiosk u1, so its
 * payloads are the ones a station stores: a draft built, changed and paid
 * after a decline and a frame never sent; a parked attempt abandoned, its late
 * approval voided; a bill issued, and a staff copy of its receipt printed; a
 * partial approval whose void staff never finished; and one draft from before
 * several bowls (`weight locked`).
 */
const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const mala = '0192a1b2-0000-7000-8000-0000000017a1';
const medium = '0192a1b2-0000-7000-8000-0000000017b1';
const tea = '0192a1b2-0000-7000-8000-0000000017d1';
const day = { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
const outlet = { outletId, businessDay: day };
const context: StationContext = { stationId: StationId.parse('u1'), kind: 'unattended', outletId: OutletId.parse(outletId), trading: { mode: 'test', epoch: FIRST_TEST_EPOCH }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, series: Series.parse(1), stationCode: 'A', businessDay: day, day: 'open', endsAt: null };
const at = (time: string) => `2026-11-18T${time}+08:00`;
const kiosk = (time: string): IssuedFixture => ({ actor: { kind: 'device', stationId: 'u1' }, at: at(time), stationContext: context });
const system = (time: string): IssuedFixture => ({ actor: { kind: 'system', process: 'tender runtime' }, at: at(time), stationContext: context });
const staff = (time: string): IssuedFixture => ({ actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e3', role: 'owner' }, at: at(time), stationContext: context });

const onSale = (itemId: string, name: string, price: object): FixtureEvent[] => [
  { kind: ItemCreated.kind, payload: { itemId, name, code: null, category: null, pieceGrams: null } },
  { kind: ListingSet.kind, payload: { itemId, listingId: itemId, price, position: 1, orderSources: ['unattended', 'cashier'], optionGroups: [] } },
];
const offer = { offerId: '0192a1b2-0000-7000-8000-0000000a0f10', revision: 1 };
const noMinimum = { minSpendSen: null, minSpendGrams: null, foodOnly: false };
const rm10 = { voucherId: '0192a1b2-0000-7000-8000-0000000a0c10', offer, name: 'RM10 Cash Voucher', benefit: { kind: 'amount off', sen: 1000 }, ...noMinimum };
const card42 = { printRunId: '0192a1b2-0000-7000-8000-0000000a0e10', serial: 42, serialText: 'KM-CV-0042', offer, faceSen: 5000, ...noMinimum };
const service = { buzzer: 12, clips: [31], dining: 'dine in' };
const terminal = { railTimeoutMs: 90_000, adapter: { brand: 'emulator', mode: 'emulator' } };
const steady = (netGrams: number) => ({ netGrams, stable: true, checksumOk: true, emptiedSinceLastBowl: true });
const approval = (requested: number, gross: number) => ({
  terminalId: null,
  merchantId: null,
  batch: null,
  terminalInvoice: '000004',
  trace: '000006',
  approvalCode: '770926',
  payer: { kind: 'card', scheme: 'mastercard', schemeName: 'MASTER', last4: '7973' },
  requested,
  gross,
  net: 0,
  responseCode: '00',
  frameHash: 'a'.repeat(64),
});

/** Every kind the stream holds: the feature's and the menu items it sells. */
const KINDS: readonly AnyEventKind[] = [...events, ItemCreated, ListingSet];

/** Where a stored event of `kind` belongs: an outlet-scoped kind its outlet, a station-raised one kiosk u1 too. */
function placed(kind: string): Pick<FixtureEvent, 'outlet' | 'station'> {
  const traits = KINDS.find((declared) => declared.kind === kind)?.traits;
  if (traits === undefined) throw new Error(`no feature defines '${kind}'`);
  return { ...(traits.scope === 'outlet' && { outlet }), ...(traits.stationRaised && { station: 'u1' }) };
}

const legalEntityId = '0192a1b2-0000-7000-8000-0000000e0e01';
const kmDetails = {
  registeredName: 'KM Test Sdn. Bhd.',
  ssmNumber: '202601000131',
  oldSsmNumber: null,
  tin: 'C1000000310',
  sst: null,
  msicCode: '56101',
  businessActivity: 'Restaurant',
  address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
};

const stream: FixtureEvent[] = [
  { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } },
  { kind: LegalEntitySet.kind, payload: { ...kmDetails, legalEntityId, from: '2026-11-18', contactNumberChanged: false } },
  { kind: OutletLegalEntitySet.kind, payload: { outletId, legalEntityId, from: '2026-11-18' } },
  ...onSale(mala, 'Signature mala', { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }),
  ...onSale(medium, 'Medium', { section: 'spice', chillies: 2 }),
  ...onSale(tea, 'Iced lemon tea', { section: 'drink', unitPrice: 350 }),
  { kind: 'minimum weight set', payload: { grams: 250, was: 200 }, outlet },
  { kind: 'tariff unit set', payload: { grams: 100, was: 100 }, outlet },
  { kind: 'tax registration set', payload: { registered: false, was: null }, outlet },
  { kind: 'failed payment limit set', payload: { limit: 4, was: 3 }, outlet },
  { kind: 'orders without a bowl set', payload: { allowed: true, was: false }, outlet },
  { kind: 'station idle times set', payload: { askAfterSeconds: 30, countdownSeconds: 10, was: { askAfterSeconds: 45, countdownSeconds: 20 } }, outlet },
];
let commands = 0;

/** Decide `command` on the stream so far and append what it emits, as one commit; returns the emitted events. */
function step(command: Omit<CommandFixture, 'commandId'>, issued: IssuedFixture): readonly { readonly kind: string; readonly payload: unknown; readonly snapshot?: unknown }[] {
  commands += 1;
  const commandId = `0192a1b2-0000-7000-8000-0000000c${String(commands).padStart(4, '0')}`;
  const { decision } = given(feature, groupId, menuItemList, menuCatalogue, organisation).events(stream).when({ ...command, commandId }, issued);
  if (decision.outcome !== 'accepted') throw new Error(`'${command.kind}' refused: ${decision.refusal}`);
  for (const event of decision.events as readonly { readonly kind: string; readonly payload: unknown; readonly snapshot?: unknown }[]) stream.push({ kind: event.kind, payload: event.payload, at: issued.at, commandId, ...placed(event.kind), ...(event.snapshot !== undefined && { snapshot: event.snapshot }) });
  return decision.events;
}

/** A draft of one Signature mala bowl at `grams` and one iced lemon tea, reviewed: its id. */
function reviewedDraft(time: string, grams: number): string {
  const [started] = step({ kind: 'start draft', body: {} }, kiosk(time));
  const { draftId } = DraftStarted.payload.parse(started?.payload);
  step({ kind: 'pick base', body: { draftId, itemId: mala } }, kiosk(time));
  step({ kind: 'pick spice', body: { draftId, itemId: medium } }, kiosk(time));
  step({ kind: 'set item count', body: { draftId, itemId: tea, count: 1 } }, kiosk(time));
  step({ kind: 'weigh bowl', body: { draftId, reading: steady(grams) } }, kiosk(time));
  step({ kind: 'review order', body: { draftId } }, kiosk(time));
  return draftId;
}

/** Pay `draftId` by card: the attempt's id. */
function pay(draftId: string, time: string): string {
  const [attempted] = step({ kind: 'start tender attempt', body: { draftId, rail: 'card', service, terminal } }, kiosk(time));
  return PaymentAttempted.payload.parse(attempted?.payload).attemptId;
}
const answer = (attemptId: string, body: object, time: string) => step({ kind: 'record rail answer', body: { attemptId, answer: body } }, system(time));

// Draft A: built and changed every way a diner can, then paid on the third attempt.
const draftA = reviewedDraft('12:00:00', 486);
step({ kind: 'lift weight lock', body: { draftId: draftA } }, kiosk('12:00:10'));
step({ kind: 'set item count', body: { draftId: draftA, itemId: tea, count: 2 } }, kiosk('12:00:11'));
step({ kind: 'set item count', body: { draftId: draftA, itemId: tea, count: 0 } }, kiosk('12:00:12'));
step({ kind: 'pick base', body: { draftId: draftA, itemId: mala } }, kiosk('12:00:13'));
step({ kind: 'pick spice', body: { draftId: draftA, itemId: medium } }, kiosk('12:00:13'));
step({ kind: 'pick options', body: { draftId: draftA, choices: [] } }, kiosk('12:00:13'));
const [secondBowl] = step({ kind: 'weigh bowl', body: { draftId: draftA, reading: steady(380) } }, kiosk('12:00:14'));
const { bowlId } = BowlAdded.payload.parse(secondBowl?.payload);
step({ kind: 'remove bowl', body: { draftId: draftA, bowlId } }, kiosk('12:00:15'));
step({ kind: 'apply voucher', body: { draftId: draftA, voucher: rm10 } }, kiosk('12:00:16'));
step({ kind: 'remove voucher', body: { draftId: draftA, reason: 'diner removed' } }, kiosk('12:00:17'));
step({ kind: 'apply card', body: { draftId: draftA, card: card42 } }, kiosk('12:00:18'));
step({ kind: 'remove card', body: { draftId: draftA, reason: 'diner removed' } }, kiosk('12:00:19'));
step({ kind: 'review order', body: { draftId: draftA } }, kiosk('12:00:20'));
answer(pay(draftA, '12:01:00'), { outcome: 'declined', decline: { kind: 'host', code: '05' } }, '12:01:30');
answer(pay(draftA, '12:02:00'), { outcome: 'not sent', why: 'link down' }, '12:02:05');
answer(pay(draftA, '12:03:00'), { outcome: 'approved', approval: approval(3400, 3400) }, '12:03:40');

// Draft B: the terminal never answers; the system abandons it at the window's end, and its late approval is voided.
const draftB = reviewedDraft('12:10:00', 486);
const parkedAttempt = pay(draftB, '12:10:30');
answer(parkedAttempt, { outcome: 'unresolved', why: 'no answer' }, '12:12:00');
step({ kind: 'abandon attempt', body: { attemptId: parkedAttempt } }, system('12:22:01'));
answer(parkedAttempt, { outcome: 'approved', approval: approval(3750, 3750) }, '12:25:00');
step({ kind: 'send void', body: { attemptId: parkedAttempt, why: 'abandoned' } }, system('12:25:01'));
step({ kind: 'record void answer', body: { attemptId: parkedAttempt, answer: { outcome: 'voided', terminalInvoice: '000004', batch: '000001', payer: approval(3750, 3750).payer, gross: 3750, frameHash: 'b'.repeat(64) } } }, system('12:25:40'));

// Draft C: approved for another amount; staff never finish its void at the terminal.
const draftC = reviewedDraft('12:30:00', 486);
const partialAttempt = pay(draftC, '12:30:30');
answer(partialAttempt, { outcome: 'approved', approval: approval(3750, 3735) }, '12:31:00');
step({ kind: 'send void', body: { attemptId: partialAttempt, why: 'partial approval' } }, system('12:31:01'));
step({ kind: 'record void answer', body: { attemptId: partialAttempt, answer: { outcome: 'not finished' } } }, system('12:34:11'));

// Draft E: an approval for another amount the kiosk refused to record; the refusal is recorded and the attempt stays owed.
const draftE = reviewedDraft('12:35:00', 486);
const refusedAttempt = pay(draftE, '12:35:30');
step({ kind: 'record refused answer', body: { attemptId: refusedAttempt, refused: { effect: 'card charge', settling: { eventId: '0192a1b2-0000-7000-8000-0000000000e1', kind: 'payment attempted' }, command: 'record rail answer', refusal: 'answer for another attempt' } } }, system('12:36:00'));

// Draft F: the terminal never answers; a manager's terminal check reads the sale approved off its receipt, and the kiosk applies it. Draft C's void is done by hand at the terminal; a terminal check of an attempt the kiosk never started is not applied.
const draftF = reviewedDraft('12:45:00', 486);
const stuckAttempt = pay(draftF, '12:45:30');
answer(stuckAttempt, { outcome: 'unresolved', why: 'no answer' }, '12:47:00');
const manager = '0192a1b2-0000-7000-8000-0000000ca5e2';
const approvedByCard = { outcome: 'approved', paidBy: 'card', terminalInvoice: '000009', approvalCode: '770926', seenOn: 'receipt' };
const checkIdOf = (n: number) => `0192a1b2-0000-7000-8000-00000000c10${String(n)}`;
stream.push({ kind: 'terminal check recorded', payload: { checkId: checkIdOf(1), stationId: 'u1', attemptId: stuckAttempt, finding: approvedByCard }, at: at('12:48:00'), ...placed('terminal check recorded') });
step({ kind: 'apply terminal check', body: { checkId: checkIdOf(1), attemptId: stuckAttempt, manager, checkedAt: at('12:48:00'), finding: approvedByCard } }, system('12:48:10'));
step({ kind: 'apply terminal check', body: { checkId: checkIdOf(2), attemptId: partialAttempt, manager, checkedAt: at('12:49:00'), finding: { outcome: 'voided by hand', terminalInvoice: '000004', seenOn: 'batch report' } } }, system('12:49:10'));
step({ kind: 'apply terminal check', body: { checkId: checkIdOf(3), attemptId: '0192a1b2-0000-7000-8000-00000000dead', manager, checkedAt: at('12:49:30'), finding: { outcome: 'not charged', seenOn: 'transaction history' } } }, system('12:49:40'));

// Draft D: one bowl weighed before several bowls, locked by `weigh bowl` as it was then; the diner started over.
const [startedD] = step({ kind: 'start draft', body: {} }, kiosk('12:40:00'));
const draftD = DraftStarted.payload.parse(startedD?.payload).draftId;
step({ kind: 'pick base', body: { draftId: draftD, itemId: mala } }, kiosk('12:40:01'));
step({ kind: 'pick spice', body: { draftId: draftD, itemId: medium } }, kiosk('12:40:02'));
stream.push({ kind: 'weight locked', payload: { draftId: draftD, netGrams: 486, minimumGrams: 250, senPer100g: 700, menuAmount: 3402, subtotal: 3402 }, at: at('12:40:03'), ...placed('weight locked') });
step({ kind: 'lift weight lock', body: { draftId: draftD } }, kiosk('12:40:04'));
step({ kind: 'end draft', body: { draftId: draftD, reason: 'started over' } }, kiosk('12:40:05'));

// Draft A's receipt: staff ask for a copy, it prints with the paper low; a second copy finds no paper.
const billA = BillIssued.payload.parse(stream.find((event) => event.kind === 'bill issued' && (event.payload as { draftId: string }).draftId === draftA)?.payload);
const receiptA = { billId: billA.billId, receiptNumber: billA.receipt.number };
step({ kind: 'reprint receipt', body: { billId: billA.billId } }, staff('12:50:00'));
step({ kind: 'record receipt printed', body: { ...receiptA, copy: true, paperLow: true } }, kiosk('12:50:02'));
step({ kind: 'reprint receipt', body: { billId: billA.billId } }, staff('12:51:00'));
step({ kind: 'record receipt not printed', body: { ...receiptA, copy: true, why: 'paper out' } }, kiosk('12:53:00'));
step({ kind: 'set receipt printing', body: { outletId, printing: 'when staff ask' } }, staff('14:58:00'));
step({ kind: 'set refund reasons', body: { reasons: ['Cold food', 'Wrong bowl'] } }, staff('14:59:00'));
const [lineA] = billA.lines;
step({ kind: 'record refund', body: { outletId, billId: billA.billId, lines: [{ lineId: lineA?.lineId, quantity: lineA?.quantity.kind === 'weighed' ? lineA.quantity.netGrams : lineA?.quantity.count }], reason: 'Cold food', madeAt: { at: 'terminal', terminalInvoice: '000123' } } }, staff('15:00:00'));
stream.push({ kind: 'settlement sent', payload: { businessDay: '2026-11-18' }, at: at('22:06:00'), ...placed('settlement sent') });
stream.push({ kind: 'settlement answered', payload: { businessDay: '2026-11-18', answer: { outcome: 'closed', terminalId: null, merchantId: null, batch: '000001' } }, at: at('22:06:05'), ...placed('settlement answered') });

describe('bill-and-receipt projections', () => {
  const stored = fixtureStream(feature, groupId, stream, menuItemList, menuCatalogue, organisation);
  for (const projection of feature.projections) {
    it(`${projection.name}: incremental equals rebuilt`, () => {
      projectionContract(projection, stored, { station: StationId.parse('u1'), kind: 'unattended' });
    });
  }
});
