import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { FIRST_SERIES, FIRST_TEST_EPOCH, Instant, OutletId, Series, StationId, recordIdOf, type CommandId, type StationContext } from '@makan/contracts';
import { given } from '@makan/contracts/testing';
import { ListingSet, feature as menuCatalogue } from '../../../menu-catalogue/domain/index.ts';
import { ItemCreated, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { LegalEntitySet, OutletLegalEntitySet, OutletSet, StationBound, feature as organisation } from '../../../organisation/domain/index.ts';
import { billOfDraft, drafts, endDraftsOfAClosedDay, feature } from '../index.ts';
import { openDrafts } from '../projections.ts';
import { draftPayments, tenderAttempts } from '../tender-projections.ts';
import { hearLateAnswer, paymentFollowUps } from '../after-the-terminal.ts';
import { managerAlerts } from '../payment-alerts.values.ts';
import { NO_LEGAL_ENTITY } from '../tax-identity.ts';

/**
 * The tender decided at the kiosk (fnb-pos docs/spec/payments.md). Bill A:
 * 486 g of Signature mala at RM7.00 per 100 g (RM34.02) and an iced lemon tea
 * (RM3.50), RM37.52; the test outlet is not registered for tax, so the bill
 * rounds once to the nearest 5 sen: RM37.50.
 */
const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const draftId = '0192a1b2-0000-7000-8000-00000000d0a1';
const attemptId = '0192a1b2-0000-7000-8000-00000000a7c1';
const mala = '0192a1b2-0000-7000-8000-0000000017a1';
const medium = '0192a1b2-0000-7000-8000-0000000017b1';
const tea = '0192a1b2-0000-7000-8000-0000000017d1';
const day = { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };

const context = (trading: StationContext['trading'] = { mode: 'test', epoch: FIRST_TEST_EPOCH }): StationContext => ({ stationId: StationId.parse('u1'), kind: 'unattended', outletId: OutletId.parse(outletId), trading, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, series: FIRST_SERIES, stationCode: 'A', businessDay: day, day: 'open', endsAt: null });
const kiosk = { actor: { kind: 'device', stationId: 'u1' }, at: '2026-11-18T12:05:00+08:00', stationContext: context() };
/** The kiosk's tender runtime, the only issuer of a rail answer: its card charge and the effects that hear the terminal late (G71). */
const answering = { ...kiosk, actor: { kind: 'system', process: 'tender runtime' } };
const where = { outlet: { outletId, businessDay: day }, station: 'u1' };

const onSale = (itemId: string, name: string, price: object) => [
  { kind: ItemCreated.kind, payload: { itemId, name, code: null, category: null, pieceGrams: null } },
  { kind: ListingSet.kind, payload: { itemId, listingId: itemId, price, position: 1, orderSources: ['unattended', 'cashier'], optionGroups: [] } },
];
const menu = [...onSale(mala, 'Signature mala', { section: 'base', senPer100g: 700, fixedAmount: 0 }), ...onSale(medium, 'Medium', { section: 'spice', chillies: 2 }), ...onSale(tea, 'Iced lemon tea', { section: 'drink', unitPrice: 350 })];
const billA = [
  ...menu,
  { kind: 'draft started', payload: { draftId, subtotal: 0 }, ...where },
  { kind: 'base picked', payload: { draftId, itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0, subtotal: 0 }, ...where },
  { kind: 'spice picked', payload: { draftId, itemId: medium, name: 'Medium', subtotal: 0 }, ...where },
  { kind: 'line added', payload: { draftId, itemId: tea, name: 'Iced lemon tea', count: 1, unitPrice: 350, menuAmount: 350, subtotal: 350 }, ...where },
  { kind: 'weight locked', payload: { draftId, netGrams: 486, minimumGrams: 200, senPer100g: 700, menuAmount: 3402, subtotal: 3752 }, ...where },
];

const service = { buzzer: 12, clips: [31], dining: 'dine in' };
const terminal = { railTimeoutMs: 90_000, adapter: { brand: 'emulator', mode: 'emulator' } };
const pay = (rail: 'card' | 'qr' = 'card') => ({ kind: 'start tender attempt', body: { draftId, rail, service, terminal }, commandId: attemptId });
const brandId = '0192a1b2-0000-7000-8000-00000000b001';
const kmTest = { kind: OutletSet.kind, payload: { outletId, brandId, name: 'KM Test', reportingHour: 0, trading: 'test' } };
const decide = (events: readonly object[], command: { kind: string; body: unknown; commandId?: string }, issued: object = kiosk) =>
  given(feature, groupId, menuItemList, menuCatalogue, organisation)
    .events(('stationContext' in issued ? [kmTest, ...events] : events) as never)
    .when(command, issued as never);

const legalEntityId = '0192a1b2-0000-7000-8000-0000000e0e01';
const kmDetails = {
  registeredName: 'KM Test Sdn. Bhd.',
  ssmNumber: '202601000131',
  oldSsmNumber: '1478761-A',
  tin: 'C1000000310',
  sst: null,
  msicCode: '56101',
  businessActivity: 'Restaurant',
  address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
};
const kmSst = { number: 'W10-2611-32000031', from: '2026-11-19', until: null };
const legalEntityFrom = (from: string, details: object = kmDetails) => ({ kind: LegalEntitySet.kind, payload: { ...details, legalEntityId, from, contactNumberChanged: false } });
const underKm = [legalEntityFrom('2026-11-18'), { kind: OutletLegalEntitySet.kind, payload: { outletId, legalEntityId, from: '2026-11-18' } }];
const kmSnapshot = { legalEntityId, legalEntityName: 'KM Test Sdn. Bhd.', ssmNumber: '202601000131', oldSsmNumber: '1478761-A', tin: 'C1000000310', sstRegistration: null, brandId, outletId };

/** Bill A as the money engine prices it (RM37.52 rounds to RM37.50, no tax), frozen on the attempt. */
const billAPriced = {
  totals: { menuAmount: 3752, discounts: 0, netSales: 3752, tax: 0, totalSales: 3752, rounding: -2, collected: 3750 },
  cashback: 0,
  due: 3750,
  lines: [
    { lineId: recordIdOf(draftId as CommandId, 10), menuAmount: 3402, discountedValue: 3402, taxRateBp: 0, tax: 0 },
    { lineId: recordIdOf(draftId as CommandId, 11), menuAmount: 350, discountedValue: 350, taxRateBp: 0, tax: 0 },
  ],
};
const attempted = {
  kind: 'payment attempted',
  payload: { attemptId, draftId, rail: 'card', bill: billAPriced, service, echoTag: '0X4X', railTimeoutMs: 90_000, adapter: { brand: 'emulator', mode: 'emulator' }, attemptOnDraft: 1, failedPaymentLimit: 3 },
  ...where,
  at: '2026-11-18T12:05:00+08:00',
};
const approval = (gross: number) => ({
  terminalId: null,
  merchantId: null,
  batch: null,
  terminalInvoice: '000004',
  trace: '000006',
  approvalCode: '770926',
  payer: { kind: 'card', scheme: 'mastercard', schemeName: 'MASTER', last4: '7973' },
  requested: 3750,
  gross,
  net: 0,
  responseCode: '00',
  frameHash: 'a'.repeat(64),
});
const answer = (body: object) => ({ kind: 'record rail answer', body: { attemptId, answer: body } });
const answeredAt = { ...answering, at: '2026-11-18T12:05:40+08:00' };

const declinedEvent = (reason: string, n: number) => ({ kind: 'payment declined', payload: { attemptId: `0192a1b2-0000-7000-8000-00000000a7d${String(n)}`, draftId, reason, responseCode: reason === 'declined' ? '05' : null, approval: null, presented: null, whileParked: false, endsOrder: false, failedPayments: n }, ...where });
const attemptedAs = (n: number) => ({ ...attempted, payload: { ...attempted.payload, attemptId: `0192a1b2-0000-7000-8000-00000000a7d${String(n)}`, echoTag: `A7D${String(n)}`, attemptOnDraft: n } });

describe('bill-and-receipt tender: an answer that is not a payment', () => {
  it('a host decline, nothing presented, a frame never sent and an approval for another amount leave the draft open, with no bill', () => {
    const base = [...billA, attempted];
    expect(decide(base, answer({ outcome: 'declined', decline: { kind: 'host', code: '05' } }), answering)).toAccept([{ kind: 'payment declined', payload: { attemptId, draftId, reason: 'declined', responseCode: '05', approval: null, presented: null, whileParked: false, endsOrder: false, failedPayments: 1 } }]);
    expect(decide(base, answer({ outcome: 'declined', decline: { kind: 'nothing presented', presented: null } }), answering)).toAccept([{ kind: 'payment declined', payload: { attemptId, draftId, reason: 'nothing presented', responseCode: null, approval: null, presented: null, whileParked: false, endsOrder: false, failedPayments: 1 } }]);
    // The diner tried: the terminal refused their card, or they showed its QR and it gave up. Kept by card name, for the settlement file.
    expect(decide(base, answer({ outcome: 'declined', decline: { kind: 'nothing presented', presented: { kind: 'wallet', name: 'DUITNOW QR' } } }), answering)).toAccept([
      { kind: 'payment declined', payload: { attemptId, draftId, reason: 'nothing presented', responseCode: null, approval: null, presented: { kind: 'wallet', name: 'DUITNOW QR' }, whileParked: false, endsOrder: false, failedPayments: 1 } },
    ]);
    expect(decide(base, answer({ outcome: 'not sent', why: 'link down' }), answering)).toAccept([{ kind: 'payment not sent', payload: { attemptId, draftId, why: 'link down' } }]);
    expect(decide(base, answer({ outcome: 'approved', approval: approval(3735) }), answering)).toAccept([{ kind: 'payment declined', payload: { attemptId, draftId, reason: 'partial approval', responseCode: '00', approval: approval(3735), presented: null, whileParked: false, endsOrder: false, failedPayments: 0 } }]);
  });

  it('an answer for a different amount than the attempt asked binds to nothing; a closed attempt takes no second answer', () => {
    expect(decide([...billA, attempted], answer({ outcome: 'approved', approval: { ...approval(3000), requested: 3000 } }), answering)).toRefuse('answer for another attempt');
    const closed = { ...declinedEvent('declined', 0), payload: { ...declinedEvent('declined', 0).payload, attemptId } };
    expect(decide([...billA, attempted, closed], answer({ outcome: 'approved', approval: approval(3750) }), answering)).toRefuse('attempt closed');
    expect(decide(billA, answer({ outcome: 'approved', approval: approval(3750) }), answering)).toRefuse('unknown attempt');
  });

  it('after a decline the diner pays again on the same draft; while an attempt is open a second Pay is refused', () => {
    expect(decide([...billA, attempted], pay())).toRefuse('attempt open');
    const afterOne = [...billA, attemptedAs(1), declinedEvent('declined', 1)];
    expect(decide(afterOne, pay())).toAccept([{ kind: 'payment attempted', payload: { ...attempted.payload, attemptOnDraft: 2 } }]);
  });

  it('the third failed payment ends the order in the same append, and says so on its decline (T4)', () => {
    const twoFailed = [...billA, attemptedAs(1), declinedEvent('declined', 1), attemptedAs(2), declinedEvent('nothing presented', 2), attempted];
    expect(decide(twoFailed, answer({ outcome: 'declined', decline: { kind: 'host', code: '05' } }), answering)).toAccept([
      { kind: 'payment declined', payload: { attemptId, draftId, reason: 'declined', responseCode: '05', approval: null, presented: null, whileParked: false, endsOrder: true, failedPayments: 3 } },
      { kind: 'draft ended', payload: { draftId, reason: 'payment not completed' } },
    ]);
    expect(decide(twoFailed, answer({ outcome: 'declined', decline: { kind: 'nothing presented', presented: null } }), answering)).toAccept([
      { kind: 'payment declined', payload: { attemptId, draftId, reason: 'nothing presented', responseCode: null, approval: null, presented: null, whileParked: false, endsOrder: true, failedPayments: 3 } },
      { kind: 'draft ended', payload: { draftId, reason: 'payment not completed' } },
    ]);
    // A wrong approval is no failed payment: the draft stays open, its void owed (T10).
    expect(decide(twoFailed, answer({ outcome: 'approved', approval: approval(3735) }), answering)).toAccept([
      { kind: 'payment declined', payload: { attemptId, draftId, reason: 'partial approval', responseCode: '00', approval: approval(3735), presented: null, whileParked: false, endsOrder: false, failedPayments: 2 } },
    ]);
  });

  it('a wrong approval before does not count toward the three: a second decline leaves the order open', () => {
    const wrong = { ...declinedEvent('partial approval', 2), payload: { ...declinedEvent('partial approval', 2).payload, approval: approval(3735) } };
    const oneFailed = [...billA, attemptedAs(1), declinedEvent('declined', 1), attemptedAs(2), wrong, attempted];
    expect(decide(oneFailed, answer({ outcome: 'declined', decline: { kind: 'host', code: '05' } }), answering)).toAccept([
      { kind: 'payment declined', payload: { attemptId, draftId, reason: 'declined', responseCode: '05', approval: null, presented: null, whileParked: false, endsOrder: false, failedPayments: 2 } },
    ]);
  });

  it('a failed payment is a decline or nothing presented heard in flight, on either rail; a wrong approval does not count (T4)', () => {
    const onQr = (n: number) => ({ ...attemptedAs(n), payload: { ...attemptedAs(n).payload, rail: 'qr' } });
    const wrong = (n: number) => ({ ...declinedEvent('partial approval', n), payload: { ...declinedEvent('partial approval', n).payload, approval: approval(3735) } });
    const tender = [...billA, attemptedAs(1), declinedEvent('declined', 1), onQr(2), declinedEvent('nothing presented', 2), attemptedAs(3), wrong(3)].filter((event) => event.kind !== ItemCreated.kind && event.kind !== ListingSet.kind && !['base picked', 'spice picked', 'line added', 'weight locked'].includes(event.kind));
    const row = tender.reduce<ReturnType<typeof draftPayments.apply> | undefined>(
      (current, event) => draftPayments.apply(current, { ...event, eventTime: '2026-11-18T12:05:00+08:00' } as unknown as Parameters<typeof draftPayments.apply>[1]),
      undefined,
    );
    expect(row).toMatchObject({ failedPayments: 2, attempts: 3, latest: attemptedAs(3).payload.attemptId, holding: null });
  });
});

describe("bill-and-receipt tender: the bill's tax identity", () => {
  const snapshotOn = (events: readonly object[], issued: object = answeredAt) => {
    const { decision } = decide([...billA, ...events, attempted], answer({ outcome: 'approved', approval: approval(3750) }), issued);
    if (decision.outcome !== 'accepted') throw new Error(`refused: ${decision.refusal}`);
    return (decision.events.find((event) => event.kind === 'bill issued') as { readonly snapshot?: unknown } | undefined)?.snapshot;
  };
  const on19 = { ...answeredAt, at: '2026-11-19T12:05:40+08:00', stationContext: { ...context(), businessDay: { ...day, date: '2026-11-19' } } };
  const changedFrom19 = legalEntityFrom('2026-11-19', { ...kmDetails, registeredName: 'KM Test Holdings Sdn. Bhd.', sst: kmSst });

  it("carries the legal entity its outlet trades under on the bill's business day, with that day's version of its name, SSM number, TIN and SST number", () => {
    expect(snapshotOn(underKm)).toEqual(kmSnapshot);
    expect(snapshotOn([...underKm, changedFrom19])).toEqual(kmSnapshot);
    expect(snapshotOn([...underKm, changedFrom19], on19)).toEqual({ ...kmSnapshot, legalEntityName: 'KM Test Holdings Sdn. Bhd.', sstRegistration: 'W10-2611-32000031' });
  });

  it('holds the SST number only on a day its registration covers: not before it applies, nor after it ended', () => {
    const registered = (sst: object) => [legalEntityFrom('2026-11-18', { ...kmDetails, sst }), underKm[1] ?? {}];
    expect(snapshotOn(registered(kmSst))).toMatchObject({ sstRegistration: null });
    expect(snapshotOn(registered(kmSst), on19)).toMatchObject({ sstRegistration: 'W10-2611-32000031' });
    expect(snapshotOn(registered({ ...kmSst, from: '2026-11-01', until: '2026-11-18' }))).toMatchObject({ sstRegistration: 'W10-2611-32000031' });
    expect(snapshotOn(registered({ ...kmSst, from: '2026-11-01', until: '2026-11-18' }), on19)).toMatchObject({ sstRegistration: null });
  });

  it('a live outlet trading under no legal entity takes no payment and confirms no zero bill; a test outlet with none bills under a stand-in its receipt names', () => {
    const live = { ...kiosk, stationContext: context({ mode: 'live' }) };
    const notRegistered = { kind: 'tax registration set', payload: { registered: false, was: null }, outlet: { outletId, businessDay: day } };
    const liveTerminal = { ...pay(), body: { ...pay().body, terminal: { railTimeoutMs: 90_000, adapter: { brand: 'ghl-ecr-1.0.17', mode: 'live' } } } };
    expect(decide([...billA, notRegistered], liveTerminal, live)).toRefuse('no legal entity');
    const free = [...menu.slice(0, 4), ...onSale(tea, 'Iced lemon tea', { section: 'drink', unitPrice: 0 }), ...billA.slice(menu.length, menu.length + 2), { kind: 'weight locked', payload: { draftId, netGrams: 0, minimumGrams: 0, senPer100g: 700, menuAmount: 0, subtotal: 0 }, ...where }];
    expect(decide([...free, notRegistered], { kind: 'confirm zero bill', body: { draftId, service } }, live)).toRefuse('no legal entity');
    expect(snapshotOn([])).toEqual({ ...NO_LEGAL_ENTITY, brandId, outletId });
  });
});

describe("bill-and-receipt tender: the outlet's tax setting", () => {
  it('a live outlet takes no payment until a manager sets its tax: Kampong Mala is not registered for SST, so the bill carries no tax', () => {
    const live = { ...kiosk, stationContext: context({ mode: 'live' }) };
    const liveTerminal = { railTimeoutMs: 90_000, adapter: { brand: 'ghl-ecr-1.0.17', mode: 'live' } };
    const payLive = { ...pay(), body: { ...pay().body, terminal: liveTerminal } };
    expect(decide([...billA, ...underKm], payLive, live)).toRefuse('tax setting missing');
    const notRegistered = { kind: 'tax registration set', payload: { registered: false, was: null }, outlet: { outletId, businessDay: day } };
    expect(decide([...billA, ...underKm, notRegistered], payLive, live)).toAccept([{ kind: 'payment attempted', payload: { ...attempted.payload, adapter: liveTerminal.adapter } }]);
  });

  it("a live outlet never charges through a terminal that is not live: the emulator or the acquirer's test host is refused (T16)", () => {
    const live = { ...kiosk, stationContext: context({ mode: 'live' }) };
    const notRegistered = { kind: 'tax registration set', payload: { registered: false, was: null }, outlet: { outletId, businessDay: day } };
    for (const mode of ['emulator', 'test'] as const) {
      const through = { ...pay(), body: { ...pay().body, terminal: { railTimeoutMs: 90_000, adapter: { brand: 'ghl-ecr-1.0.17', mode } } } };
      expect(decide([...billA, ...underKm, notRegistered], through, live)).toRefuse('terminal not live');
    }
  });

  it("an owner sets an outlet's tax registration; an outlet the group does not hold is refused", () => {
    const manager = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' }, at: '2026-11-19T09:00:00+08:00' };
    const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } };
    const set = { kind: 'set tax registration', body: { outletId, registered: false } };
    expect(decide([outletSet], set, manager)).toAccept([{ kind: 'tax registration set', payload: { registered: false, was: null } }]);
    expect(decide([], set, manager)).toRefuse('unknown outlet');
  });
});

describe('bill-and-receipt tender: a bill of RM 0.00', () => {
  it('a draft whose total is RM 0.00 is issued with no payment step and no tender; one that costs money is refused', () => {
    const free = [...menu.slice(0, 4), ...onSale(tea, 'Iced lemon tea', { section: 'drink', unitPrice: 0 }), ...billA.slice(menu.length, menu.length + 2), { kind: 'weight locked', payload: { draftId, netGrams: 0, minimumGrams: 0, senPer100g: 700, menuAmount: 0, subtotal: 0 }, ...where }];
    const zero = { kind: 'confirm zero bill', body: { draftId, service } };
    expect(decide(free, zero)).toAccept([
      {
        kind: 'bill issued',
        payload: {
          billId: recordIdOf(draftId as CommandId, 1),
          draftId,
          receipt: { number: 'A-20261118-0001', stationId: 'u1', businessDate: '2026-11-18', counter: 1 },
          service,
          lines: [{ lineId: recordIdOf(draftId as CommandId, 10), itemId: mala, name: 'Signature mala', quantity: { kind: 'weighed', netGrams: 0, senPer100g: 700 }, menuAmount: 0, discountedValue: 0, taxRateBp: 0, tax: 0 }],
          discounts: [],
          totals: { menuAmount: 0, discounts: 0, netSales: 0, tax: 0, totalSales: 0, rounding: 0, collected: 0 },
          tenders: { cashback: null, rail: null },
          steps: { startedAt: '2026-01-01T00:00:00+08:00', paymentStartedAt: null, paymentConfirmedAt: null },
        },
      },
    ]);
    expect(decide(billA, zero)).toRefuse('due is not zero');
  });

  // fnb-pos station-stream-epoch.md 4.2: the kiosk code is the station's receipt letters, with the series after them from series 2 on.
  describe('the receipt number of a kiosk in a series', () => {
    const free = [...menu.slice(0, 4), ...onSale(tea, 'Iced lemon tea', { section: 'drink', unitPrice: 0 }), ...billA.slice(menu.length, menu.length + 2), { kind: 'weight locked', payload: { draftId, netGrams: 0, minimumGrams: 0, senPer100g: 700, menuAmount: 0, subtotal: 0 }, ...where }];
    const zero = { kind: 'confirm zero bill', body: { draftId, service } };
    const at = (series: number, stationCode: string | null = 'A') => ({ ...kiosk, stationContext: { ...context(), stationCode, series: Series.parse(series) } });
    const billOn = (events: readonly object[], series: number) => {
      const { decision } = decide(events, zero, at(series));
      if (decision.outcome !== 'accepted') throw new Error(`refused: ${decision.refusal}`);
      return decision.events.find((event) => event.kind === 'bill issued')?.payload as { readonly receipt: unknown };
    };

    it('prints the letters, and from the second series the series after them (A2, A12), each counter from 1', () => {
      expect(billOn(free, 1).receipt).toEqual({ number: 'A-20261118-0001', stationId: 'u1', businessDate: '2026-11-18', counter: 1 });
      expect(billOn(free, 2).receipt).toEqual({ number: 'A2-20261118-0001', stationId: 'u1', businessDate: '2026-11-18', counter: 1 });
      expect(billOn(free, 12).receipt).toEqual({ number: 'A12-20261118-0001', stationId: 'u1', businessDate: '2026-11-18', counter: 1 });
    });

    it("a reset kiosk's first bill the same day is A2-...-0001, while series 1's counter stands at its own last bill", () => {
      const other = '0192a1b2-0000-7000-8000-0000000d0ff1';
      const earlier = [{ kind: 'draft started', payload: { draftId: other, subtotal: 0 }, ...where }, { kind: 'bill issued', payload: { ...billOn(free, 1), draftId: other, billId: '0192a1b2-0000-7000-8000-0000000b0ff1' }, ...where }];
      expect(billOn([...free, ...earlier], 2).receipt).toMatchObject({ number: 'A2-20261118-0001', counter: 1 });
      expect(billOn([...free, ...earlier], 1).receipt).toMatchObject({ number: 'A-20261118-0002', counter: 2 });
    });

    it('a station with no receipt letters starts no sale: a payment and a zero bill are refused, never its id on the receipt', () => {
      expect(decide(free, zero, at(1, null))).toRefuse('no receipt letters');
      expect(decide(free, zero, at(2, null))).toRefuse('no receipt letters');
      expect(decide(billA, pay(), at(1, null))).toRefuse('no receipt letters');
    });

    // M1: a settling command never refuses, so a card charged before the letters went still ends in a bill or a void, never neither.
    it('an approval heard after the letters went is declined and its void owed: no receipt without letters, and the charge never left standing', () => {
      const late = decide([...billA, attempted], answer({ outcome: 'approved', approval: approval(3750) }), { ...at(1, null), actor: answering.actor });
      expect(late).toAccept([{ kind: 'payment declined', payload: { attemptId, draftId, reason: 'no receipt letters', responseCode: '00', approval: approval(3750), presented: null, whileParked: false, endsOrder: false, failedPayments: 0 } }]);
      const { decision } = late;
      if (decision.outcome !== 'accepted') throw new Error('expected accepted');
      expect(decision.events.map((event) => event.kind)).not.toContain('bill issued');
      const declined = { kind: 'payment declined', payload: decision.events[0]?.payload, ...where };
      const followUps = [attempted, declined].reduce<unknown>((row, event) => paymentFollowUps.apply(row as never, { ...event, stationId: 'u1', eventTime: '2026-11-18T04:05:40.000Z' } as never), undefined) as { readonly toVoid: readonly unknown[] } | undefined;
      expect(followUps?.toVoid).toEqual([{ attemptId, why: 'no receipt letters' }]);
    });
  });
});

describe('bill-and-receipt tender: a rail that does not answer', () => {
  it('parks the attempt with its buzzer until the park window ends, 10 minutes on; a parked attempt still holds the draft', () => {
    expect(decide([...billA, attempted], answer({ outcome: 'unresolved', why: 'no answer' }), answeredAt)).toAccept([
      { kind: 'tender attempt parked', payload: { attemptId, draftId, why: 'no answer', windowEndsAt: '2026-11-18T12:15:40.000+08:00' } },
    ]);
    const parked = { kind: 'tender attempt parked', payload: { attemptId, draftId, why: 'no answer', windowEndsAt: '2026-11-18T12:15:40.000+08:00' }, ...where };
    expect(decide([...billA, attempted, parked], pay())).toRefuse('attempt open');
  });
});

describe('bill-and-receipt tender: paying the draft at the kiosk', () => {
  it("an approval for exactly the amount confirms the payment and issues the bill in the same append, with the station's first receipt of the day", () => {
    const started = billA.find((event) => (event as { kind: string }).kind === 'draft started');
    const events = billA.map((event) => (event === started ? { ...event, at: '2026-11-18T12:01:00+08:00' } : event));
    expect(decide([...events, attempted], answer({ outcome: 'approved', approval: approval(3750) }), answeredAt)).toAccept([
      { kind: 'payment confirmed', payload: { attemptId, draftId, rail: 'card', amount: { requested: 3750, captured: 3750 }, approval: approval(3750), heard: 'in time' } },
      {
        kind: 'bill issued',
        payload: {
          billId: recordIdOf(draftId as CommandId, 1),
          draftId,
          receipt: { number: 'A-20261118-0001', stationId: 'u1', businessDate: '2026-11-18', counter: 1 },
          service,
          lines: [
            { lineId: recordIdOf(draftId as CommandId, 10), itemId: mala, name: 'Signature mala', quantity: { kind: 'weighed', netGrams: 486, senPer100g: 700 }, menuAmount: 3402, discountedValue: 3402, taxRateBp: 0, tax: 0 },
            { lineId: recordIdOf(draftId as CommandId, 11), itemId: tea, name: 'Iced lemon tea', quantity: { kind: 'count', count: 1, unitPrice: 350 }, menuAmount: 350, discountedValue: 350, taxRateBp: 0, tax: 0 },
          ],
          discounts: [],
          totals: { menuAmount: 3752, discounts: 0, netSales: 3752, tax: 0, totalSales: 3752, rounding: -2, collected: 3750 },
          tenders: { cashback: null, rail: { attemptId, paidBy: 'card', amount: 3750 } },
          steps: { startedAt: '2026-11-18T12:01:00+08:00', paymentStartedAt: '2026-11-18T12:05:00+08:00', paymentConfirmedAt: '2026-11-18T12:05:40+08:00' },
        },
      },
    ]);
  });

  it('prices the locked bill once and records the attempt before anything reaches the terminal: RM37.52 rounds to RM37.50', () => {
    expect(decide(billA, pay())).toAccept([
      {
        kind: 'payment attempted',
        payload: {
          attemptId,
          draftId,
          rail: 'card',
          bill: billAPriced,
          service,
          echoTag: '0X4X',
          railTimeoutMs: 90_000,
          adapter: { brand: 'emulator', mode: 'emulator' },
          attemptOnDraft: 1,
          failedPaymentLimit: 3,
        },
      },
    ]);
  });
});

describe('bill-and-receipt tender: a paid draft is closed, and an open attempt holds its draft', () => {
  const confirmed = { kind: 'payment confirmed', payload: { attemptId, draftId, rail: 'card', amount: { requested: 3750, captured: 3750 }, approval: approval(3750), heard: 'in time' }, ...where };
  const paidBill = (collected: number, rail: object | null) => ({
    kind: 'bill issued',
    payload: {
      billId: recordIdOf(draftId as CommandId, 1),
      draftId,
      receipt: { number: 'A-20261118-0001', stationId: 'u1', businessDate: '2026-11-18', counter: 1 },
      service,
      lines: [],
      discounts: [],
      totals: { menuAmount: collected, discounts: 0, netSales: collected, tax: 0, totalSales: collected, rounding: 0, collected },
      tenders: { cashback: null, rail },
      steps: { startedAt: '2026-11-18T12:01:00+08:00', paymentStartedAt: rail === null ? null : '2026-11-18T12:05:00+08:00', paymentConfirmedAt: rail === null ? null : '2026-11-18T12:05:40+08:00' },
    },
    ...where,
  });
  const paid = [...billA, attempted, confirmed, paidBill(3750, { attemptId, paidBy: 'card', amount: 3750 })];

  it('a draft whose bill is issued takes no second attempt, no change and no end', () => {
    expect(decide(paid, pay())).toRefuse('draft ended');
    expect(decide(paid, { kind: 'lift weight lock', body: { draftId } })).toRefuse('draft ended');
    expect(decide(paid, { kind: 'end draft', body: { draftId, reason: 'idle' } })).toRefuse('draft ended');
  });

  it('a second Confirm order on a RM 0.00 bill issues no second bill and takes no second receipt number', () => {
    const free = [...menu.slice(0, 4), ...onSale(tea, 'Iced lemon tea', { section: 'drink', unitPrice: 0 }), ...billA.slice(menu.length, menu.length + 2), { kind: 'weight locked', payload: { draftId, netGrams: 0, minimumGrams: 0, senPer100g: 700, menuAmount: 0, subtotal: 0 }, ...where }];
    expect(decide([...free, paidBill(0, null)], { kind: 'confirm zero bill', body: { draftId, service } })).toRefuse('draft ended');
  });

  it('while an attempt is in flight or parked the diner cannot lift the weight lock to change the order, nor end it', () => {
    const parked = { kind: 'tender attempt parked', payload: { attemptId, draftId, why: 'no answer', windowEndsAt: '2026-11-18T12:15:40.000+08:00' }, ...where };
    for (const holding of [[...billA, attempted], [...billA, attempted, parked]]) {
      expect(decide(holding, { kind: 'lift weight lock', body: { draftId } })).toRefuse('payment started');
      expect(decide(holding, { kind: 'weigh bowl', body: { draftId, reading: { netGrams: 520, stable: true, checksumOk: true, emptiedSinceLastBowl: true } } })).toRefuse('weight is locked');
      expect(decide(holding, { kind: 'end draft', body: { draftId, reason: 'started over' } })).toRefuse('payment started');
    }
    const declined = { ...declinedEvent('declined', 0), payload: { ...declinedEvent('declined', 0).payload, attemptId } };
    expect(decide([...billA, attempted, declined], { kind: 'lift weight lock', body: { draftId } })).toAccept([{ kind: 'weight lock lifted', payload: { draftId, subtotal: 350 } }]);
  });

  it('a day close ends an unpaid draft, and leaves a paid draft and a draft an attempt holds alone', () => {
    const fold = (events: readonly object[]) =>
      events.reduce<ReturnType<typeof openDrafts.apply> | undefined>((row, event) => openDrafts.apply(row, { stationId: 'u1', businessDay: day, ...event } as never), undefined);
    const closed = { ...context(), day: 'closed' as const };
    const owed = (events: readonly object[]) => endDraftsOfAClosedDay.owed(fold(events), closed, Instant.parse('2026-11-19T00:00:00+08:00')).map((command) => command.body);
    const drafted = billA.filter((event) => event.kind === 'draft started');
    expect(owed(drafted)).toEqual([{ draftId, reason: 'day closed' }]);
    expect(owed([...drafted, attempted])).toEqual([]);
    expect(owed([...drafted, attempted, { ...declinedEvent('declined', 0), payload: { ...declinedEvent('declined', 0).payload, attemptId } }])).toEqual([{ draftId, reason: 'day closed' }]);
    expect(owed([...drafted, attempted, confirmed, paidBill(3750, { attemptId, paidBy: 'card', amount: 3750 })])).toEqual([]);
  });

  it("the bill copies the figures frozen on its attempt, never pricing again: a tax setting or a go-live synced while the attempt is open changes nothing", () => {
    const notRegistered = { kind: 'tax registration set', payload: { registered: false, was: null }, outlet: { outletId, businessDay: day } };
    const live = { ...answeredAt, stationContext: context({ mode: 'live' }) };
    for (const [events, issued] of [[[...billA, attempted, notRegistered], answeredAt], [[...billA, ...underKm, attempted], live]] as const) {
      const { decision } = decide(events, answer({ outcome: 'approved', approval: approval(3750) }), issued);
      expect(decision.outcome).toBe('accepted');
      const bill = decision.outcome === 'accepted' ? decision.events.find((event) => event.kind === 'bill issued') : undefined;
      expect(bill?.payload).toMatchObject({ totals: billAPriced.totals, lines: billAPriced.lines, tenders: { rail: { amount: billAPriced.due } } });
    }
  });
});

/**
 * A voucher or cash voucher card on the draft is priced in the same money
 * engine pass as the bill: the discount, then tax, then one rounding line to
 * the nearest 5 sen (ruling 2026-10-19), never the subtotal minus the
 * discount. Bill B: 486 g of Signature mala (RM34.02) with the member's RM10
 * Cash Voucher: RM24.02, rounding -RM0.02, the terminal is asked RM24.00.
 */
describe('bill-and-receipt tender: a voucher or card on the draft', () => {
  const offer = { offerId: '0192a1b2-0000-7000-8000-0000000a0f10', revision: 1 };
  const noMinimum = { minSpendSen: null, minSpendGrams: null, foodOnly: false };
  const rm10 = { voucherId: '0192a1b2-0000-7000-8000-0000000a0c10', offer, name: 'RM10 Cash Voucher', benefit: { kind: 'amount off', sen: 1000 }, ...noMinimum };
  const card42 = { printRunId: '0192a1b2-0000-7000-8000-0000000a0e10', serial: 42, serialText: 'KM-CV-0042', offer, faceSen: 1000, ...noMinimum };
  const bowlOnly = billA.filter((event) => (event as { kind: string }).kind !== 'line added').map((event) =>
    (event as { kind: string }).kind === 'weight locked' ? { ...event, payload: { ...(event as { payload: object }).payload, subtotal: 3402 } } : event,
  );
  const withVoucher = [...bowlOnly, { kind: 'voucher applied', payload: { draftId, voucher: rm10, subtotal: 3402, discount: { reached: true, amount: 1000, unused: 0 } }, ...where }];
  const withCard = [...bowlOnly, { kind: 'card applied', payload: { draftId, card: card42, subtotal: 3402, discount: { reached: true, amount: 1000, unused: 0 } }, ...where }];
  const billBPriced = {
    totals: { menuAmount: 3402, discounts: 1000, netSales: 2402, tax: 0, totalSales: 2402, rounding: -2, collected: 2400 },
    cashback: 0,
    due: 2400,
    lines: [{ lineId: recordIdOf(draftId as CommandId, 10), menuAmount: 3402, discountedValue: 2402, taxRateBp: 0, tax: 0 }],
  };
  const attemptedB = { ...attempted, payload: { ...attempted.payload, bill: billBPriced } };

  it('486 g with the RM10 voucher asks the terminal for RM24.00: the discount, then one rounding line, in one engine pass', () => {
    expect(decide(withVoucher, pay())).toAccept([{ kind: 'payment attempted', payload: attemptedB.payload }]);
  });

  it('a cash voucher card prices the same way, by its face value', () => {
    expect(decide(withCard, pay())).toAccept([{ kind: 'payment attempted', payload: attemptedB.payload }]);
  });

  it('the bill names the discount it was priced with and its amount, never the card code', () => {
    const approvalB = { ...approval(2400), requested: 2400 };
    const answered = decide([...withVoucher, attemptedB], answer({ outcome: 'approved', approval: approvalB }), answeredAt);
    const bill = (answered as unknown as { decision: { events: readonly { kind: string; payload: { discounts: unknown; totals: unknown } }[] } }).decision.events.find((event) => event.kind === 'bill issued');
    expect(bill?.payload.discounts).toEqual([{ discountId: recordIdOf(draftId as CommandId, 2), source: { kind: 'voucher', voucherId: rm10.voucherId, offer }, amount: 1000 }]);
    expect(bill?.payload.totals).toEqual(billBPriced.totals);
    const cardBill = (decide([...withCard, attemptedB], answer({ outcome: 'approved', approval: approvalB }), answeredAt) as unknown as { decision: { events: readonly { kind: string; payload: { discounts: unknown } }[] } }).decision.events.find((event) => event.kind === 'bill issued');
    expect(cardBill?.payload.discounts).toEqual([{ discountId: recordIdOf(draftId as CommandId, 2), source: { kind: 'card', printRunId: card42.printRunId, serial: 42, serialText: 'KM-CV-0042' }, amount: 1000 }]);
  });

  it('while an attempt holds the draft no voucher or card goes on or off: the discount is frozen with the amount the terminal was asked', () => {
    const parked = { kind: 'tender attempt parked', payload: { attemptId, draftId, why: 'no answer', windowEndsAt: '2026-11-18T12:15:40.000+08:00' }, ...where };
    for (const holding of [[...withVoucher, attemptedB], [...withVoucher, attemptedB, parked]]) {
      expect(decide(holding, { kind: 'remove voucher', body: { draftId, reason: 'diner removed' } })).toRefuse('payment started');
      expect(decide(holding, { kind: 'apply voucher', body: { draftId, voucher: { ...rm10, voucherId: '0192a1b2-0000-7000-8000-0000000a0c11' } } })).toRefuse('payment started');
    }
    for (const holding of [[...withCard, attemptedB]]) {
      expect(decide(holding, { kind: 'remove card', body: { draftId, reason: 'diner removed' } })).toRefuse('payment started');
    }
    expect(decide([...bowlOnly, attempted], { kind: 'apply card', body: { draftId, card: card42 } })).toRefuse('payment started');
  });
});

/** The kiosk's bill sheet and pay screen show the bill its payment will freeze: one function, never the subtotal. */
describe('bill-and-receipt tender: the bill the kiosk shows before payment', () => {
  const fold = (events: readonly object[]) => {
    let held: ReturnType<typeof drafts.apply> | undefined;
    for (const event of events as readonly { kind: string }[]) if (event.kind !== ItemCreated.kind && event.kind !== ListingSet.kind) held = drafts.apply(held, event as never);
    if (held === undefined) throw new Error('no draft');
    return held;
  };
  const test = { set: undefined, trading: { mode: 'test' } } as const;
  const isDrink = (itemId: string) => itemId === tea;

  it("is the bill start tender attempt freezes: RM37.52 shows RM37.50 to pay, with its rounding line", () => {
    const bill = billOfDraft(draftId, fold(billA), test, isDrink);
    expect(bill?.totals).toMatchObject(billAPriced.totals);
    expect(bill?.tenders.due).toBe(3750);
  });

  it('with the RM10 voucher, 486 g shows RM24.00 to pay: rounding -RM0.02', () => {
    const offer = { offerId: '0192a1b2-0000-7000-8000-0000000a0f10', revision: 1 };
    const rm10 = { voucherId: '0192a1b2-0000-7000-8000-0000000a0c10', offer, name: 'RM10 Cash Voucher', benefit: { kind: 'amount off', sen: 1000 }, minSpendSen: null, minSpendGrams: null, foodOnly: false };
    const bowlOnly = billA.filter((event) => (event as { kind: string }).kind !== 'line added').map((event) =>
      (event as { kind: string }).kind === 'weight locked' ? { ...event, payload: { ...(event as { payload: object }).payload, subtotal: 3402 } } : event,
    );
    const bill = billOfDraft(draftId, fold([...bowlOnly, { kind: 'voucher applied', payload: { draftId, voucher: rm10, subtotal: 3402, discount: { reached: true, amount: 1000, unused: 0 } }, ...where }]), test, isDrink);
    expect(bill?.totals).toMatchObject({ menuAmount: 3402, discounts: 1000, netSales: 2402, tax: 0, totalSales: 2402, rounding: -2, collected: 2400 });
    expect(bill?.tenders.due).toBe(2400);
  });

  it('a live outlet with no tax setting has no bill to show: it takes no payment', () => {
    expect(billOfDraft(draftId, fold(billA), { set: undefined, trading: { mode: 'live' } }, isDrink)).toBeUndefined();
  });
});

/** Slice 3: the park window, its abandon, an answer heard late, and the voids of approvals the station does not keep (payments T7, T8, T10, 11.6 to 11.8, 11.16). */
const runtime = { actor: { kind: 'system', process: 'tender runtime' }, at: '2026-11-18T12:15:41+08:00', stationContext: context() };
const parked = { kind: 'tender attempt parked', payload: { attemptId, draftId, why: 'no answer', windowEndsAt: '2026-11-18T12:15:40.000+08:00' }, ...where, at: '2026-11-18T12:05:40+08:00' };
const abandoned = { kind: 'tender attempt abandoned', payload: { attemptId, draftId, parkedAt: '2026-11-18T12:05:40+08:00', resolveTries: 1, closure: 'manager' }, ...where, at: '2026-11-18T12:15:41+08:00' };
const abandon = { kind: 'abandon attempt', body: { attemptId } };
const resolve = (body: object) => ({ kind: 'resolve attempt', body: { attemptId, answer: body } });
const heardLate = { ...answering, at: '2026-11-18T12:09:00+08:00' };
const sendVoid = (why: string) => ({ kind: 'send void', body: { attemptId, why } });
const voidAnswer = (body: object) => ({ kind: 'record void answer', body: { attemptId, answer: body } });
const partial = { kind: 'payment declined', payload: { attemptId, draftId, reason: 'partial approval', responseCode: '00', approval: approval(3735), presented: null, whileParked: false, endsOrder: false, failedPayments: 0 }, ...where };
const voidSent = (why: string, amount: number) => ({ kind: 'tender attempt void sent', payload: { attemptId, draftId, why, terminalInvoice: '000004', amount, echoTag: '0X4X' }, ...where });

describe('bill-and-receipt tender: the park window ends', () => {
  it('the system abandons a parked attempt once its window has ended: the draft ends payment not completed and the manager closes it, since nothing can void it', () => {
    expect(decide([...billA, attempted, parked], abandon, runtime)).toAccept([
      { kind: 'tender attempt abandoned', payload: { attemptId, draftId, parkedAt: '2026-11-18T12:05:40+08:00', resolveTries: 1, closure: 'manager' } },
      { kind: 'draft ended', payload: { draftId, reason: 'payment not completed' } },
    ]);
  });

  it('not before the window ends, and never an attempt that is not parked', () => {
    expect(decide([...billA, attempted, parked], abandon, { ...runtime, at: '2026-11-18T12:15:39+08:00' })).toRefuse('window not ended');
    expect(decide([...billA, attempted], abandon, runtime)).toRefuse('attempt closed');
    expect(decide([...billA, attempted, parked, abandoned], abandon, runtime)).toRefuse('attempt closed');
    expect(decide(billA, abandon, runtime)).toRefuse('unknown attempt');
  });

  it('nobody abandons by hand: the kiosk device and staff are not allowed', () => {
    expect(() => decide([...billA, attempted, parked], abandon, { ...kiosk, at: runtime.at })).toThrow(/may not be issued by a device actor/);
    expect(() => decide([...billA, attempted, parked], abandon, { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' }, at: runtime.at })).toThrow(/may not be issued by a staff actor/);
  });

  it('nobody types an answer: the kiosk device, which its screens and LAN peers act as, may not record or resolve one (G71)', () => {
    const approved = { outcome: 'approved', approval: approval(3750) };
    expect(() => decide([...billA, attempted], answer(approved), answeredAt)).not.toThrow();
    expect(() => decide([...billA, attempted], answer(approved), { ...answeredAt, actor: kiosk.actor })).toThrow(/may not be issued by a device actor/);
    expect(() => decide([...billA, attempted, parked], resolve(approved), { ...heardLate, actor: kiosk.actor })).toThrow(/may not be issued by a device actor/);
  });
});

describe('bill-and-receipt tender: a parked attempt heard before its window ends', () => {
  it('an approval for the amount confirms it late and issues the bill, buzzer and all (11.7)', () => {
    const started = billA.find((event) => (event as { kind: string }).kind === 'draft started');
    const events = billA.map((event) => (event === started ? { ...event, at: '2026-11-18T12:01:00+08:00' } : event));
    expect(decide([...events, attempted, parked], resolve({ outcome: 'approved', approval: approval(3750) }), heardLate)).toAccept([
      { kind: 'payment confirmed', payload: { attemptId, draftId, rail: 'card', amount: { requested: 3750, captured: 3750 }, approval: approval(3750), heard: 'late' } },
      {
        kind: 'bill issued',
        payload: {
          billId: recordIdOf(draftId as CommandId, 1),
          draftId,
          receipt: { number: 'A-20261118-0001', stationId: 'u1', businessDate: '2026-11-18', counter: 1 },
          service,
          lines: [
            { lineId: recordIdOf(draftId as CommandId, 10), itemId: mala, name: 'Signature mala', quantity: { kind: 'weighed', netGrams: 486, senPer100g: 700 }, menuAmount: 3402, discountedValue: 3402, taxRateBp: 0, tax: 0 },
            { lineId: recordIdOf(draftId as CommandId, 11), itemId: tea, name: 'Iced lemon tea', quantity: { kind: 'count', count: 1, unitPrice: 350 }, menuAmount: 350, discountedValue: 350, taxRateBp: 0, tax: 0 },
          ],
          discounts: [],
          totals: { menuAmount: 3752, discounts: 0, netSales: 3752, tax: 0, totalSales: 3752, rounding: -2, collected: 3750 },
          tenders: { cashback: null, rail: { attemptId, paidBy: 'card', amount: 3750 } },
          steps: { startedAt: '2026-11-18T12:01:00+08:00', paymentStartedAt: '2026-11-18T12:05:00+08:00', paymentConfirmedAt: '2026-11-18T12:09:00+08:00' },
        },
      },
    ]);
    // Asked again with still nothing heard: nothing to record, the station asks again later.
    expect(decide([...billA, attempted, parked], resolve({ outcome: 'unresolved', why: 'no answer' }), heardLate)).toAccept([]);
  });

  it('a decline heard while parked ends the draft, payment not completed: the diner has gone', () => {
    expect(decide([...billA, attempted, parked], resolve({ outcome: 'declined', decline: { kind: 'host', code: '05' } }), heardLate)).toAccept([
      { kind: 'payment declined', payload: { attemptId, draftId, reason: 'declined', responseCode: '05', approval: null, presented: null, whileParked: true, endsOrder: false, failedPayments: 0 } },
      { kind: 'draft ended', payload: { draftId, reason: 'payment not completed' } },
    ]);
  });

  it('nothing presented heard while parked (a CT that came late) leaves the draft open, uncounted: no card was read, and the diner may try again (T8)', () => {
    expect(decide([...billA, attempted, parked], resolve({ outcome: 'declined', decline: { kind: 'nothing presented', presented: null } }), heardLate)).toAccept([
      { kind: 'payment declined', payload: { attemptId, draftId, reason: 'nothing presented', responseCode: null, approval: null, presented: null, whileParked: true, endsOrder: false, failedPayments: 0 } },
    ]);
  });

  it('an approval for another amount heard while parked is declined, with the approval kept for its void, and the draft ends', () => {
    expect(decide([...billA, attempted, parked], resolve({ outcome: 'approved', approval: approval(3735) }), heardLate)).toAccept([
      { kind: 'payment declined', payload: { attemptId, draftId, reason: 'partial approval', responseCode: '00', approval: approval(3735), presented: null, whileParked: true, endsOrder: false, failedPayments: 0 } },
      { kind: 'draft ended', payload: { draftId, reason: 'payment not completed' } },
    ]);
  });

  it('an approval asked for while parked but heard after the abandon landed is recorded late, and its void is owed (T8)', async () => {
    const readParked = { attemptId, state: 'parked', echoTag: '0X4X', bill: { due: 3750 } };
    const at = { context: context(), afterCrash: false, sent: () => undefined, rows: () => Promise.resolve(new Map([[attemptId, readParked]])) };
    const terminal = { resolve: () => Promise.resolve({ outcome: 'approved', approval: approval(3750) }) };
    const ran = await hearLateAnswer.run(parked as never, terminal as never, at as never);
    const [issued] = 'settled' in ran ? ran.settled : [];
    if (issued === undefined) throw new Error('the effect settled nothing');
    const late = { kind: 'late rail answer recorded', payload: { attemptId, draftId, answer: 'approved', approval: approval(3750), responseCode: '00', abandonedAt: '2026-11-18T12:15:41+08:00' } };
    const afterAbandon = { ...answering, at: '2026-11-18T12:15:42+08:00' };
    expect(decide([...billA, attempted, parked, abandoned], issued, afterAbandon)).toAccept([late]);
    expect(decide([...billA, attempted, parked, abandoned, { ...late, ...where }], sendVoid('abandoned'), runtime)).toAccept([
      { kind: 'tender attempt void sent', payload: { attemptId, draftId, why: 'abandoned', terminalInvoice: '000004', amount: 3750, echoTag: '0X4X' } },
    ]);
    const owed = ([parked, abandoned, late] as readonly object[]).reduce<ReturnType<typeof paymentFollowUps.apply> | undefined>((row, event) => paymentFollowUps.apply(row, { ...event, stationId: 'u1' } as never), undefined);
    expect(owed?.toVoid).toEqual([{ attemptId, why: 'abandoned' }]);
  });

  it('an approval heard after the station read the abandon settles through resolve attempt, recorded late with its void owed (T8)', async () => {
    const readAbandoned = { attemptId, state: 'abandoned', echoTag: '0X4X', bill: { due: 3750 } };
    const at = { context: context(), afterCrash: false, sent: () => undefined, rows: () => Promise.resolve(new Map([[attemptId, readAbandoned]])) };
    const terminal = { resolve: () => Promise.resolve({ outcome: 'approved', approval: approval(3750) }) };
    const ran = await hearLateAnswer.run(parked as never, terminal as never, at as never);
    const [issued] = 'settled' in ran ? ran.settled : [];
    if (issued === undefined) throw new Error('the effect settled nothing');
    expect(issued.kind).toBe('resolve attempt');
    expect(decide([...billA, attempted, parked, abandoned], issued, { ...answering, at: '2026-11-18T12:20:00+08:00' })).toAccept([
      { kind: 'late rail answer recorded', payload: { attemptId, draftId, answer: 'approved', approval: approval(3750), responseCode: '00', abandonedAt: '2026-11-18T12:15:41+08:00' } },
    ]);
  });
});

describe('bill-and-receipt tender: an answer heard after the abandon', () => {
  it('an approval is recorded, never a payment and never a bill, with when the attempt was abandoned (11.8, T8)', () => {
    expect(decide([...billA, attempted, parked, abandoned], answer({ outcome: 'approved', approval: approval(3750) }), { ...answering, at: '2026-11-18T12:20:00+08:00' })).toAccept([
      { kind: 'late rail answer recorded', payload: { attemptId, draftId, answer: 'approved', approval: approval(3750), responseCode: '00', abandonedAt: '2026-11-18T12:15:41+08:00' } },
    ]);
  });

  it('a decline is recorded too; nothing else closes an abandoned attempt', () => {
    expect(decide([...billA, attempted, parked, abandoned], answer({ outcome: 'declined', decline: { kind: 'host', code: '05' } }), { ...answering, at: '2026-11-18T12:20:00+08:00' })).toAccept([
      { kind: 'late rail answer recorded', payload: { attemptId, draftId, answer: 'declined', approval: null, responseCode: '05', abandonedAt: '2026-11-18T12:15:41+08:00' } },
    ]);
    expect(decide([...billA, attempted, parked, abandoned], answer({ outcome: 'unresolved', why: 'no answer' }), { ...answering, at: '2026-11-18T12:20:00+08:00' })).toRefuse('attempt closed');
  });
});

describe('bill-and-receipt tender: voiding an approval the station does not keep', () => {
  it('a partial approval is voided by its terminal invoice for the amount the terminal approved, written before it is sent (T10)', () => {
    expect(decide([...billA, attempted, partial], sendVoid('partial approval'), runtime)).toAccept([
      { kind: 'tender attempt void sent', payload: { attemptId, draftId, why: 'partial approval', terminalInvoice: '000004', amount: 3735, echoTag: '0X4X' } },
    ]);
  });

  it('a late approval after the abandon is voided the same way', () => {
    const late = { kind: 'late rail answer recorded', payload: { attemptId, draftId, answer: 'approved', approval: approval(3750), responseCode: '00', abandonedAt: '2026-11-18T12:15:41+08:00' }, ...where };
    expect(decide([...billA, attempted, parked, abandoned, late], sendVoid('abandoned'), runtime)).toAccept([
      { kind: 'tender attempt void sent', payload: { attemptId, draftId, why: 'abandoned', terminalInvoice: '000004', amount: 3750, echoTag: '0X4X' } },
    ]);
  });

  it('nothing to void without an approval; a void is sent once, never again by itself', () => {
    expect(decide([...billA, attempted, parked], sendVoid('abandoned'), runtime)).toRefuse('nothing to void');
    expect(decide([...billA, attempted, partial, voidSent('partial approval', 3735)], sendVoid('partial approval'), runtime)).toRefuse('void already sent');
    expect(decide(billA, sendVoid('partial approval'), runtime)).toRefuse('unknown attempt');
    expect(() => decide([...billA, attempted, partial], sendVoid('partial approval'), kiosk)).toThrow(/may not be issued by a device actor/);
  });

  it("staff finishing it at the terminal makes it voided; nobody finishing it leaves it owed, with the manager alerted", () => {
    const base = [...billA, attempted, partial, voidSent('partial approval', 3735)];
    const payer = { kind: 'card', scheme: 'visa', schemeName: 'VISA', last4: '4242' } as const;
    expect(decide(base, voidAnswer({ outcome: 'voided', terminalInvoice: '000004', batch: '000001', payer, gross: 3735, frameHash: 'b'.repeat(64) }), runtime)).toAccept([
      { kind: 'tender attempt voided', payload: { attemptId, draftId, why: 'partial approval', terminalInvoice: '000004', batch: '000001', payer, gross: 3735, frameHash: 'b'.repeat(64) } },
    ]);
    expect(decide(base, voidAnswer({ outcome: 'not finished' }), runtime)).toAccept([{ kind: 'tender attempt void not confirmed', payload: { attemptId, draftId, why: 'partial approval', answer: 'not finished', responseCode: null } }]);
    expect(decide(base, voidAnswer({ outcome: 'refused', code: '12' }), runtime)).toAccept([{ kind: 'tender attempt void not confirmed', payload: { attemptId, draftId, why: 'partial approval', answer: 'refused', responseCode: '12' } }]);
    expect(decide([...billA, attempted, partial], voidAnswer({ outcome: 'not finished' }), runtime)).toRefuse('no void sent');
  });

  it('a void of another sale (another gross) leaves the debt owed: no command can clear or resend it, and the row stays voided unmatched', () => {
    const payer = { kind: 'card', scheme: 'visa', schemeName: 'VISA', last4: '4242' } as const;
    const unmatched = { kind: 'tender attempt voided', payload: { attemptId, draftId, why: 'partial approval', terminalInvoice: '000004', batch: '000001', payer, gross: 1200, frameHash: 'b'.repeat(64) }, ...where };
    const base = [...billA, attempted, partial, voidSent('partial approval', 3735), unmatched];
    const matching = { outcome: 'voided', terminalInvoice: '000004', batch: '000001', payer, gross: 3735, frameHash: 'b'.repeat(64) };
    expect(decide(base, voidAnswer(matching), runtime)).toRefuse('no void sent');
    expect(decide(base, sendVoid('partial approval'), runtime)).toRefuse('void already sent');
    expect(decide(base, abandon, runtime)).toRefuse('attempt closed');
    expect(decide(base, resolve({ outcome: 'approved', approval: approval(3735) }), answering)).toRefuse('attempt closed');
    expect(decide(base, answer({ outcome: 'approved', approval: approval(3735) }), answering)).toRefuse('attempt closed');
    const row = [attempted, partial, voidSent('partial approval', 3735), unmatched].reduce<ReturnType<typeof tenderAttempts.apply> | undefined>(
      (current, event) => tenderAttempts.apply(current, event as unknown as Parameters<typeof tenderAttempts.apply>[1]),
      undefined,
    );
    expect(row?.void).toBe('voided unmatched');
  });

  it('a partial approval not yet voided takes no second payment on its draft: the diner waits for the manager, so two charges never stand', () => {
    const { payer } = approval(3735);
    const voided = (gross: number) => ({ kind: 'tender attempt voided', payload: { attemptId, draftId, why: 'partial approval', terminalInvoice: '000004', batch: '000001', payer, gross, frameHash: 'b'.repeat(64) }, ...where });
    const notDone = { kind: 'tender attempt void not confirmed', payload: { attemptId, draftId, why: 'partial approval', answer: 'not finished', responseCode: null }, ...where };
    const again = { ...pay(), commandId: '0192a1b2-0000-7000-8000-00000000a7c2' };
    const owed = [...billA, attempted, partial];
    expect(decide(owed, again)).toRefuse('void owed');
    expect(decide([...owed, voidSent('partial approval', 3735)], again)).toRefuse('void owed');
    expect(decide([...owed, voidSent('partial approval', 3735), notDone], again)).toRefuse('void owed');
    expect(decide([...owed, voidSent('partial approval', 3735), voided(1200)], again)).toRefuse('void owed');
    expect(decide([...owed, voidSent('partial approval', 3735), voided(3735)], again)).toAccept([{ kind: 'payment attempted', payload: { ...attempted.payload, attemptId: again.commandId, echoTag: '0X4Y', attemptOnDraft: 2 } }]);
  });
});

describe('bill-and-receipt tender: a terminal answer the kiosk could not record', () => {
  const refused = { effect: 'card charge', settling: { eventId: '0192a1b2-0000-7000-8000-0000000000e1', kind: 'payment attempted' }, command: 'record rail answer', refusal: 'answer for another attempt' };
  const recordRefused = { kind: 'record refused answer', body: { attemptId, refused } };
  const emitted = { kind: 'rail answer refused', payload: { attemptId, draftId, refused } };
  const answerRefused = { ...emitted, ...where };
  const fold = <P extends { apply: (row: never, event: never) => unknown }>(projection: P, events: readonly object[]) =>
    events.reduce<unknown>((row, event) => projection.apply(row as never, { ...event, stationId: 'u1', eventTime: '2026-11-18T04:05:10.000Z' } as never), undefined) as ReturnType<P['apply']> | undefined;

  it('is recorded on the attempt whatever it is doing, so the refusal always reaches the stream', () => {
    expect(decide([...billA, attempted], recordRefused, runtime)).toAccept([emitted]);
    expect(() => decide([...billA, attempted], recordRefused, kiosk)).toThrow(/may not be issued by a device actor/);
    expect(decide([...billA, attempted, partial, voidSent('partial approval', 3735)], recordRefused, runtime)).toAccept([emitted]);
    expect(decide([...billA], recordRefused, runtime)).toRefuse('unknown attempt');
  });

  it('keeps the attempt owing a bill or a void on the follow-up list until a later answer is recorded; a void sent is no answer', () => {
    const owed = fold(paymentFollowUps, [answerRefused]);
    expect(owed?.unrecorded).toEqual([{ attemptId, refused }]);
    expect(fold(tenderAttempts, [attempted, answerRefused])?.answerRefused).toEqual({ refused, at: '2026-11-18T04:05:10.000Z' });
    expect(fold(paymentFollowUps, [answerRefused, voidSent('partial approval', 3735)])?.unrecorded).toEqual([{ attemptId, refused }]);
    expect(fold(tenderAttempts, [attempted, answerRefused, voidSent('partial approval', 3735)])?.answerRefused).not.toBeNull();
    expect(fold(paymentFollowUps, [answerRefused, parked])?.unrecorded).toEqual([]);
    expect(fold(tenderAttempts, [attempted, answerRefused, parked])?.answerRefused).toBeNull();
  });
});

describe("bill-and-receipt tender: the outlet's failed payment limit (T4)", () => {
  const manager = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' }, at: '2026-11-19T09:00:00+08:00' };
  const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } };
  const limitSet = (limit: number, was: number) => ({ kind: 'failed payment limit set', payload: { limit, was }, outlet: where.outlet });
  const twoFailed = [...billA, attemptedAs(1), declinedEvent('declined', 1), attemptedAs(2), declinedEvent('nothing presented', 2)];

  it('a manager sets it per outlet, from 3 the first time; the same limit again changes nothing, and an outlet the group does not hold is refused', () => {
    const set = (limit: number) => ({ kind: 'set failed payment limit', body: { outletId, limit } });
    expect(decide([outletSet], set(2), manager)).toAccept([{ kind: 'failed payment limit set', payload: { limit: 2, was: 3 } }]);
    expect(decide([outletSet], set(3), manager)).toAccept([]);
    expect(decide([outletSet, limitSet(5, 3)], set(4), manager)).toAccept([{ kind: 'failed payment limit set', payload: { limit: 4, was: 5 } }]);
    expect(decide([], set(2), manager)).toRefuse('unknown outlet');
  });

  it('each attempt carries the limit in force when it started', () => {
    expect(decide([limitSet(5, 3), ...billA], pay())).toAccept([{ kind: 'payment attempted', payload: { ...attempted.payload, failedPaymentLimit: 5 } }]);
  });

  it('the limit on the failing attempt decides: at 2, the second failed payment ends the order; at 5, the third leaves it open', () => {
    const oneFailed = [...billA, attemptedAs(1), declinedEvent('declined', 1)];
    const atTwo = { ...attempted, payload: { ...attempted.payload, failedPaymentLimit: 2 } };
    expect(decide([...oneFailed, atTwo], answer({ outcome: 'declined', decline: { kind: 'host', code: '05' } }), answering)).toAccept([
      { kind: 'payment declined', payload: { attemptId, draftId, reason: 'declined', responseCode: '05', approval: null, presented: null, whileParked: false, endsOrder: true, failedPayments: 2 } },
      { kind: 'draft ended', payload: { draftId, reason: 'payment not completed' } },
    ]);
    const atFive = { ...attempted, payload: { ...attempted.payload, failedPaymentLimit: 5 } };
    expect(decide([...twoFailed, atFive], answer({ outcome: 'declined', decline: { kind: 'host', code: '05' } }), answering)).toAccept([{ kind: 'payment declined', payload: { attemptId, draftId, reason: 'declined', responseCode: '05', approval: null, presented: null, whileParked: false, endsOrder: false, failedPayments: 3 } }]);
  });

  it('a decline heard while parked at 2 failed payments is not the third: the draft ends by the park (T8), not as an order its failed payments ended', () => {
    const parkedAt = { ...parked, payload: { ...parked.payload } };
    expect(decide([...twoFailed, attempted, parkedAt], resolve({ outcome: 'declined', decline: { kind: 'host', code: '05' } }), heardLate)).toAccept([
      { kind: 'payment declined', payload: { attemptId, draftId, reason: 'declined', responseCode: '05', approval: null, presented: null, whileParked: true, endsOrder: false, failedPayments: 2 } },
      { kind: 'draft ended', payload: { draftId, reason: 'payment not completed' } },
    ]);
    const row = [...twoFailed, attempted, parkedAt, { ...declinedEvent('declined', 0), payload: { ...declinedEvent('declined', 0).payload, attemptId, whileParked: true } }]
      .filter((event) => event.kind !== ItemCreated.kind && event.kind !== ListingSet.kind && !['base picked', 'spice picked', 'line added', 'weight locked'].includes(event.kind))
      .reduce<ReturnType<typeof draftPayments.apply> | undefined>((current, event) => draftPayments.apply(current, { ...event, eventTime: '2026-11-18T12:05:00+08:00' } as unknown as Parameters<typeof draftPayments.apply>[1]), undefined);
    expect(row).toMatchObject({ failedPayments: 2 });
  });
});

describe('bill-and-receipt tender: one clip on each bowl', () => {
  const bowl1 = '0192a1b2-0000-7000-8000-00000000b0a1';
  const bowl2 = '0192a1b2-0000-7000-8000-00000000b0a2';
  const added = (bowlId: string, subtotal: number) => ({ kind: 'bowl added', payload: { draftId, bowlId, base: { itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0 }, spice: { itemId: medium, name: 'Medium' }, choices: [], netGrams: 486, minimumGrams: 200, menuAmount: 3402, subtotal }, ...where });
  const twoBowls = [...menu, { kind: 'draft started', payload: { draftId, subtotal: 0 }, ...where }, added(bowl1, 3402), added(bowl2, 6804), { kind: 'order reviewed', payload: { draftId, subtotal: 6804 }, ...where }];
  const noBowl = [...menu, { kind: 'draft started', payload: { draftId, subtotal: 0 }, ...where }, { kind: 'line added', payload: { draftId, itemId: tea, name: 'Iced lemon tea', count: 2, unitPrice: 350, menuAmount: 700, subtotal: 700 }, ...where }, { kind: 'order reviewed', payload: { draftId, subtotal: 700 }, ...where }];
  const payWith = (clips: number[]) => ({ kind: 'start tender attempt', body: { draftId, rail: 'card', service: { ...service, clips }, terminal }, commandId: attemptId });
  const zeroWith = (clips: number[]) => ({ kind: 'confirm zero bill', body: { draftId, service: { ...service, clips } } });

  it('payment starts only with one distinct clip on each bowl: a missing, an extra or a repeated clip is refused, since the kitchen ticket names each bowl by its clip', () => {
    expect(decide(billA, payWith([]))).toRefuse('clips do not match the bowls');
    expect(decide(billA, payWith([31, 32]))).toRefuse('clips do not match the bowls');
    expect(decide(twoBowls, payWith([31]))).toRefuse('clips do not match the bowls');
    expect(decide(twoBowls, payWith([31, 31]))).toRefuse('clips do not match the bowls');
    expect(decide(twoBowls, payWith([31, 32])).decision.outcome).toBe('accepted');
  });

  it('an order with no bowl starts payment with the buzzer and no clip; a clip on it is refused', () => {
    expect(decide(noBowl, payWith([])).decision.outcome).toBe('accepted');
    expect(decide(noBowl, payWith([31]))).toRefuse('clips do not match the bowls');
  });

  it('a bill of RM 0.00 is confirmed under the same rule', () => {
    expect(decide(billA, zeroWith([]))).toRefuse('clips do not match the bowls');
    expect(decide(twoBowls, zeroWith([31, 31]))).toRefuse('clips do not match the bowls');
    expect(decide(noBowl, zeroWith([31]))).toRefuse('clips do not match the bowls');
    expect(decide(noBowl, zeroWith([]))).toRefuse('due is not zero');
  });
});

/**
 * A manager's terminal check: what the card terminal itself shows for a
 * payment the kiosk could not finish (payments T7a, T9a, P11; Joel
 * 2026-12-03): approved, with the terminal's invoice and approval code; not
 * charged; or a void done by hand at the terminal. They never type an
 * amount: an approval is for what the attempt asked. The manager records it
 * in the command center; the kiosk that holds the attempt decides it, as the
 * tender runtime, and records who, why and the evidence. Nothing else
 * changes a payment by hand.
 */
describe("bill-and-receipt tender: a manager's terminal check resolves a stuck payment", () => {
  const manager = '0192a1b2-0000-7000-8000-0000000ca5e2';
  const checkId = '0192a1b2-0000-7000-8000-00000000c105';
  const checkedAt = '2026-11-18T12:10:00+08:00';
  const check = (finding: object) => ({ kind: 'apply terminal check', body: { checkId, attemptId, manager, checkedAt, finding } });
  const byCard = { outcome: 'approved', paidBy: 'card', terminalInvoice: '000004', approvalCode: '770926', seenOn: 'receipt' } as const;
  const notCharged = { outcome: 'not charged', seenOn: 'transaction history' } as const;
  const voidedByHand = (terminalInvoice = '000004') => ({ outcome: 'voided by hand', terminalInvoice, seenOn: 'receipt' }) as const;
  const at = { ...runtime, at: '2026-11-18T12:10:30+08:00' };
  const applied = (was: string, finding: object, amount = 3750) => ({ kind: 'terminal check applied', payload: { attemptId, draftId, checkId, manager, checkedAt, was, finding, amount, attemptedAt: '2026-11-18T12:05:00+08:00', echoTag: '0X4X' } });
  const notApplied = (why: string) => ({ kind: 'terminal check not applied', payload: { checkId, attemptId, manager, why } });
  const notDone = { kind: 'tender attempt void not confirmed', payload: { attemptId, draftId, why: 'partial approval', answer: 'not finished', responseCode: null }, ...where };
  const lateApproval = { kind: 'late rail answer recorded', payload: { attemptId, draftId, answer: 'approved', approval: approval(3750), responseCode: '00', abandonedAt: '2026-11-18T12:15:41+08:00' }, ...where };
  const foldRow = <P extends { apply: (row: never, event: never) => unknown }>(projection: P, events: readonly object[]) =>
    events.reduce<unknown>((row, event) => projection.apply(row as never, { ...event, stationId: 'u1', eventTime: '2026-11-18T04:10:30.000Z' } as never), undefined) as ReturnType<P['apply']> | undefined;

  it('a parked payment the terminal shows approved: the bill is issued for what the attempt asked, paid by card, with the manager, the evidence and the attempt time on the terminal check applied', () => {
    const started = billA.find((event) => (event as { kind: string }).kind === 'draft started');
    const events = billA.map((event) => (event === started ? { ...event, at: '2026-11-18T12:01:00+08:00' } : event));
    expect(decide([...events, attempted, parked], check(byCard), at)).toAccept([
      applied('parked', byCard),
      {
        kind: 'bill issued',
        payload: {
          billId: recordIdOf(draftId as CommandId, 1),
          draftId,
          receipt: { number: 'A-20261118-0001', stationId: 'u1', businessDate: '2026-11-18', counter: 1 },
          service,
          lines: [
            { lineId: recordIdOf(draftId as CommandId, 10), itemId: mala, name: 'Signature mala', quantity: { kind: 'weighed', netGrams: 486, senPer100g: 700 }, menuAmount: 3402, discountedValue: 3402, taxRateBp: 0, tax: 0 },
            { lineId: recordIdOf(draftId as CommandId, 11), itemId: tea, name: 'Iced lemon tea', quantity: { kind: 'count', count: 1, unitPrice: 350 }, menuAmount: 350, discountedValue: 350, taxRateBp: 0, tax: 0 },
          ],
          discounts: [],
          totals: { menuAmount: 3752, discounts: 0, netSales: 3752, tax: 0, totalSales: 3752, rounding: -2, collected: 3750 },
          tenders: { cashback: null, rail: { attemptId, paidBy: 'card', amount: 3750 } },
          steps: { startedAt: '2026-11-18T12:01:00+08:00', paymentStartedAt: '2026-11-18T12:05:00+08:00', paymentConfirmedAt: '2026-11-18T12:10:30+08:00' },
        },
      },
    ]);
    const row = foldRow(tenderAttempts, [attempted, parked, applied('parked', byCard)]);
    expect(row).toMatchObject({ state: 'confirmed', terminalInvoice: '000004', approvedGross: 3750, terminalCheck: { checkId, manager, finding: 'approved', seenOn: 'receipt' } });
    // The park ends: the kiosk no longer abandons it, and the draft is no longer held.
    expect(foldRow(paymentFollowUps, [parked, applied('parked', byCard)])?.parked).toEqual([]);
  });

  describe('a parked payment the terminal shows approved, at a station whose receipt letters went (M1: a charged card ends in a void, never neither)', () => {
    const letterless = { ...context(), stationCode: null };
    const stillParked = [...billA, attempted, parked, { ...notApplied('no receipt letters'), ...where }];

    it('the check is recorded not applied with why, never refused and never a receipt without letters', () => {
      expect(decide([...billA, attempted, parked], check(byCard), { ...at, stationContext: letterless })).toAccept([notApplied('no receipt letters')]);
    });

    it("the terminal's own approval, heard while parked, is declined and its void owed by the kiosk", () => {
      const declined = { kind: 'payment declined', payload: { attemptId, draftId, reason: 'no receipt letters', responseCode: '00', approval: approval(3750), presented: null, whileParked: true, endsOrder: false, failedPayments: 0 } };
      expect(decide(stillParked, resolve({ outcome: 'approved', approval: approval(3750) }), { ...heardLate, stationContext: letterless })).toAccept([declined, { kind: 'draft ended', payload: { draftId, reason: 'payment not completed' } }]);
      expect(foldRow(paymentFollowUps, [parked, declined])?.toVoid).toEqual([{ attemptId, why: 'no receipt letters' }]);
      expect(decide([...stillParked, { ...declined, ...where }], sendVoid('no receipt letters'), { ...runtime, stationContext: letterless })).toAccept([{ kind: 'tender attempt void sent', payload: { attemptId, draftId, why: 'no receipt letters', terminalInvoice: '000004', amount: 3750, echoTag: '0X4X' } }]);
    });

    it('never heard: abandoned at the window end, the manager is asked to check the terminal, and its approval is then owed to the diner until a void done by hand', () => {
      const runtimeLetterless = { ...runtime, stationContext: letterless };
      expect(decide(stillParked, abandon, runtimeLetterless)).toAccept([
        { kind: 'tender attempt abandoned', payload: { attemptId, draftId, parkedAt: '2026-11-18T12:05:40+08:00', resolveTries: 1, closure: 'manager' } },
        { kind: 'draft ended', payload: { draftId, reason: 'payment not completed' } },
      ]);
      const ago = () => 0;
      const asAlerts = (events: readonly object[]) => managerAlerts(new Map([[attemptId, foldRow(tenderAttempts, events) as NonNullable<ReturnType<typeof tenderAttempts.apply>>]]), { ago }).map((alert) => alert.what);
      expect(asAlerts([attempted, parked, abandoned])).toEqual(['check the terminal']);
      const after = { ...at, at: '2026-11-18T12:20:00+08:00', stationContext: letterless };
      expect(decide([...stillParked, abandoned], check(byCard), after)).toAccept([applied('check the terminal', byCard)]);
      expect(asAlerts([attempted, parked, abandoned, applied('check the terminal', byCard)])).toEqual(['charged, no order']);
      expect(decide([...stillParked, abandoned, { ...applied('check the terminal', byCard), ...where }], check(voidedByHand()), after)).toAccept([applied('charged, no order', voidedByHand())]);
    });
  });

  it('a parked payment the terminal shows not charged: declined, no bill, and the draft may pay again', () => {
    expect(decide([...billA, attempted, parked], check(notCharged), at)).toAccept([applied('parked', notCharged)]);
    expect(foldRow(tenderAttempts, [attempted, parked, applied('parked', notCharged)])).toMatchObject({ state: 'declined', terminalCheck: { finding: 'not charged', seenOn: 'transaction history' } });
    const again = { ...pay(), commandId: '0192a1b2-0000-7000-8000-00000000a7c2' };
    expect(decide([...billA, attempted, parked, { ...applied('parked', notCharged), ...where }], again)).toAccept([{ kind: 'payment attempted', payload: { ...attempted.payload, attemptId: again.commandId, echoTag: '0X4Y', attemptOnDraft: 2 } }]);
  });

  it("the manager's terminal check in the command center: an outlet's own kiosk only, and a card's approval needs its approval code (a wallet answers with none)", () => {
    const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } };
    const bound = { kind: StationBound.kind, payload: { stationId: 'u1', outletId, name: 'Kiosk 1', stationCode: 'A', role: 'unattended', claimHash: 'c'.repeat(64), series: 1, previous: null, legacyTokenHash: null } };
    const owner = { actor: { kind: 'staff', staffId: manager, role: 'owner' }, at: checkedAt };
    const ask = (finding: object, stationId = 'u1') => ({ kind: 'record terminal check', body: { outletId, stationId, attemptId, finding }, commandId: checkId });
    expect(decide([outletSet, bound], ask(byCard), owner)).toAccept([{ kind: 'terminal check recorded', payload: { checkId, stationId: 'u1', attemptId, finding: byCard } }]);
    expect(decide([outletSet, bound], ask({ ...byCard, approvalCode: null }), owner)).toRefuse('approval code required');
    expect(decide([outletSet, bound], ask({ ...byCard, paidBy: 'wallet', approvalCode: null }), owner)).toAccept([{ kind: 'terminal check recorded', payload: { checkId, stationId: 'u1', attemptId, finding: { ...byCard, paidBy: 'wallet', approvalCode: null } } }]);
    expect(decide([outletSet, bound], ask(notCharged, 'u9'), owner)).toRefuse('unknown station');
    expect(decide([], ask(notCharged), owner)).toRefuse('unknown outlet');
    expect(() => decide([outletSet, bound], ask(notCharged), kiosk)).toThrow(/may not be issued by a device actor/);
  });

  it('an abandoned payment the terminal shows not charged is resolved; one it shows approved stays owed to the diner until a void done by hand at the terminal', () => {
    const base = [...billA, attempted, parked, abandoned];
    expect(decide(base, check(notCharged), at)).toAccept([applied('check the terminal', notCharged)]);
    expect(decide(base, check(byCard), at)).toAccept([applied('check the terminal', byCard)]);
    const charged = [...base, { ...applied('check the terminal', byCard), ...where }];
    // The kiosk never sends a void on an invoice a person typed: staff void it at the terminal, which shows the sale first, and the manager records it.
    expect(foldRow(paymentFollowUps, [parked, abandoned, applied('check the terminal', byCard)])?.toVoid).toEqual([]);
    expect(decide(charged, sendVoid('abandoned'), runtime)).toRefuse('nothing to void');
    expect(decide(charged, check(voidedByHand('000099')), at)).toAccept([notApplied('another sale')]);
    expect(decide(charged, check(voidedByHand()), at)).toAccept([applied('charged, no order', voidedByHand())]);
    expect(foldRow(tenderAttempts, [attempted, parked, abandoned, applied('check the terminal', byCard), applied('charged, no order', voidedByHand())])).toMatchObject({ state: 'abandoned', void: 'voided by hand', terminalInvoice: '000004', approvedGross: 3750 });
    // Applied once: a second terminal check changes nothing.
    expect(decide([...base, { ...applied('check the terminal', notCharged), ...where }], check(byCard), at)).toAccept([notApplied('not stuck')]);
  });

  it('a void nobody finished, or one the terminal made of another sale, is ended by a void done by hand on the same invoice: the draft then pays again', () => {
    const owed = [...billA, attempted, partial, voidSent('partial approval', 3735), notDone];
    expect(decide(owed, check(voidedByHand()), at)).toAccept([applied('void not done', voidedByHand(), 3735)]);
    expect(decide(owed, check(voidedByHand('000005')), at)).toAccept([notApplied('another sale')]);
    const again = { ...pay(), commandId: '0192a1b2-0000-7000-8000-00000000a7c2' };
    expect(decide([...owed, { ...applied('void not done', voidedByHand(), 3735), ...where }], again)).toAccept([{ kind: 'payment attempted', payload: { ...attempted.payload, attemptId: again.commandId, echoTag: '0X4Y', attemptOnDraft: 2 } }]);
    const payer = { kind: 'card', scheme: 'visa', schemeName: 'VISA', last4: '4242' } as const;
    const unmatched = { kind: 'tender attempt voided', payload: { attemptId, draftId, why: 'partial approval', terminalInvoice: '000004', batch: '000001', payer, gross: 1200, frameHash: 'b'.repeat(64) }, ...where };
    expect(decide([...billA, attempted, partial, voidSent('partial approval', 3735), unmatched], check(voidedByHand()), at)).toAccept([applied('check the void', voidedByHand(), 3735)]);
    // A void still at the terminal is under way: the kiosk is waiting on its answer.
    expect(decide([...billA, attempted, partial, voidSent('partial approval', 3735)], check(voidedByHand()), at)).toAccept([notApplied('void under way')]);
  });

  it('a payment that is not stuck is never changed by hand: paid, declined, in flight, or one this kiosk never started', () => {
    const paid = { kind: 'payment confirmed', payload: { attemptId, draftId, rail: 'card', amount: { requested: 3750, captured: 3750 }, approval: approval(3750), heard: 'in time' }, ...where };
    expect(decide([...billA, attempted, paid], check(notCharged), at)).toAccept([notApplied('not stuck')]);
    expect(decide([...billA, attempted, paid], check(voidedByHand()), at)).toAccept([notApplied('not stuck')]);
    expect(decide([...billA, attempted], check(byCard), at)).toAccept([notApplied('not stuck')]);
    expect(decide([...billA, attempted, { ...declinedEvent('declined', 0), payload: { ...declinedEvent('declined', 0).payload, attemptId } }], check(byCard), at)).toAccept([notApplied('not stuck')]);
    expect(decide(billA, check(byCard), at)).toAccept([notApplied('unknown attempt')]);
    // A late approval after the abandon is voided by the kiosk on the terminal's own invoice: not a terminal check's to resolve.
    expect(decide([...billA, attempted, parked, abandoned, lateApproval], check(byCard), at)).toAccept([notApplied('not stuck')]);
  });

  it("only the kiosk's tender runtime applies a manager's terminal check: the kiosk's screens and staff at it may not", () => {
    expect(() => decide([...billA, attempted, parked], check(byCard), { ...at, actor: kiosk.actor })).toThrow(/may not be issued by a device actor/);
    expect(() => decide([...billA, attempted, parked], check(byCard), { actor: { kind: 'staff', staffId: manager, role: 'owner' }, at: at.at })).toThrow(/may not be issued by a staff actor/);
  });

  it('an approval the terminal sends after the manager said not charged is recorded late and voided on its own invoice, never a bill', () => {
    const base = [...billA, attempted, parked, { ...applied('parked', notCharged), ...where, at: '2026-11-18T12:10:30+08:00' }];
    expect(decide(base, resolve({ outcome: 'approved', approval: approval(3750) }), { ...answering, at: '2026-11-18T12:11:00+08:00' })).toAccept([
      { kind: 'late rail answer recorded', payload: { attemptId, draftId, answer: 'approved', approval: approval(3750), responseCode: '00', abandonedAt: '2026-11-18T12:10:30+08:00' } },
    ]);
    expect(foldRow(paymentFollowUps, [parked, applied('parked', notCharged), lateApproval])?.toVoid).toEqual([{ attemptId, why: 'abandoned' }]);
    expect(decide([...base, lateApproval], { ...pay(), commandId: '0192a1b2-0000-7000-8000-00000000a7c2' })).toRefuse('void owed');
  });
});

describe('bill-and-receipt tender: an attempt stays with the outlet and kiosk that started it', () => {
  const outletB = '0192a1b2-0000-7000-8000-0000000de302';
  /** As the cloud folds what it ingested: each event stamped with the outlet and kiosk its stream is bound to (the ingest route refuses any other). */
  const from = (outlet: string, station: string) => (event: object) => ({ ...event, outletId: outlet, stationId: station, eventTime: '2026-11-18T04:05:10.000Z' });
  const u1 = from(outletId, 'u1');
  const otherOutlet = from(outletB, 'u9');
  const otherKiosk = from(outletId, 'u2');
  const rowOf = (events: readonly object[]) => events.reduce<ReturnType<typeof tenderAttempts.apply> | undefined>((row, event) => tenderAttempts.apply(row, event as never), undefined);
  const confirmed = { kind: 'payment confirmed', payload: { attemptId, draftId, rail: 'card', amount: { requested: 3750, captured: 3750 }, approval: approval(3750), heard: 'in time' } };

  it("another outlet's kiosk that starts an attempt under the same id takes nothing: the row keeps its outlet, its kiosk and its own kiosk's answers", () => {
    const takeover = { ...attempted, payload: { ...attempted.payload, echoTag: 'ZZ9Z' } };
    expect(rowOf([u1(attempted), otherOutlet(takeover), otherOutlet(parked), u1(confirmed)])).toEqual(rowOf([u1(attempted), u1(confirmed)]));
    expect(rowOf([u1(attempted), otherOutlet(takeover), u1(confirmed)])).toMatchObject({ outletId, stationId: 'u1', echoTag: '0X4X', state: 'confirmed', terminalInvoice: approval(3750).terminalInvoice, payer: approval(3750).payer });
  });

  it('no event from another outlet or another kiosk of the same outlet reaches the row', () => {
    expect(rowOf([u1(attempted), otherOutlet(parked), otherOutlet(abandoned)])).toEqual(rowOf([u1(attempted)]));
    expect(rowOf([u1(attempted), otherKiosk(parked), otherKiosk(confirmed)])).toEqual(rowOf([u1(attempted)]));
  });

  it('its own kiosk still moves it on, a second start of the same attempt included', () => {
    expect(rowOf([u1(attempted), u1(parked), u1(abandoned)])).toMatchObject({ outletId, stationId: 'u1', state: 'abandoned' });
    expect(rowOf([u1(attempted), u1(parked), u1(attempted)])).toMatchObject({ state: 'in flight', parked: null });
  });
});
