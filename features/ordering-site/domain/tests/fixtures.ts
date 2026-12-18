import { LegalEntitySet, OutletLegalEntitySet, OutletSet } from '../../../organisation/domain/index.ts';

/** What the payment tests share: a group, the TRX outlet trading under a legal entity, and a personal pickup order of one bowl and a tea, locked and its payment started. */
export const groupId = '0192a1b2-0000-7000-8000-000000000001';
export const outletId = '0192a1b2-0000-7000-8000-00000000a001';
const brandId = '0192a1b2-0000-7000-8000-00000000b001';
const legalEntityId = '0192a1b2-0000-7000-8000-00000000e001';
export const draftId = '01a20000-0000-7000-8000-00000000f001';
export const host = '01a20000-0000-7000-8000-00000000f002';
export const paymentId = '01a20000-0000-7000-8000-00000000f003';
export const bowlId = '01a20000-0000-7000-8000-00000000b001';
export const teaLine = '01a20000-0000-7000-8000-00000000d001';
export const base = '01a20000-0000-7000-8000-00000000c001';
export const spice = '01a20000-0000-7000-8000-00000000c002';
export const rice = '01a20000-0000-7000-8000-00000000c003';
export const tea = '01a20000-0000-7000-8000-00000000c004';
export const railRef = 'emu-order-1';

export const lockedAt = '2026-12-08T12:10:00+08:00';
const day = { date: '2026-12-08', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 };
export const atTrx = { outletId, businessDay: day };

export const system = (at: string) => ({ actor: { kind: 'system', process: 'online-payment' }, at });

const legalEntity = { registeredName: 'KM Demo Sdn. Bhd.', ssmNumber: '202601000123', oldSsmNumber: null, tin: 'C1000000000', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' } };

/** TRX, live, trading under KM Demo from 2026-12-08. */
export const trx = [
  { kind: OutletSet.kind, payload: { outletId, brandId, name: 'TRX', reportingHour: 4 } },
  { kind: LegalEntitySet.kind, payload: { legalEntityId, ...legalEntity, from: '2026-12-08', contactNumberChanged: false } },
  { kind: OutletLegalEntitySet.kind, payload: { outletId, legalEntityId, from: '2026-12-08' } },
];

export const settings = (pickupSlots: object | null = { from: '11:00', until: '14:30', slotMinutes: 15, leadMinutes: 20, ordersPerSlot: null }) => ({
  kind: 'ordering site settings set',
  outlet: atTrx,
  at: '2026-12-08T09:00:00+08:00',
  payload: { settings: { open: true, pickup: true, delivery: false, groupOrders: false, payWindowMinutes: 10, lateShareMinutes: 5, cutOffMinutes: null, pickupSlots } },
});

const bowlLine = {
  lineId: bowlId,
  parentLineId: null,
  itemId: base,
  listingId: base,
  name: 'Signature mala',
  section: 'base',
  taxClass: null,
  quantity: { kind: 'portions', grams: 300, fixedAmount: 0, fill: [{ itemId: rice, listingId: rice, portions: 6, grams: 300, amount: 900 }] },
  menuAmount: 900,
  discountShares: [],
  discountedValue: 900,
  serviceChargeShare: 0,
  taxRateBp: 0,
  tax: 0,
  dinerId: host,
  freeChoices: [],
};
const teaSaleLine = { ...bowlLine, lineId: teaLine, itemId: tea, listingId: tea, name: 'Iced lemon tea', section: 'drink', quantity: { kind: 'count', count: 1, unitPrice: 350 }, menuAmount: 350, discountedValue: 350 };
export const lines = [bowlLine, teaSaleLine];
export const totals = { menuAmount: 1250, discounts: 0, netSales: 1250, serviceCharge: 0, tax: 0, totalSales: 1250, fee: 0, rounding: 0, collected: 1250 };
export const offers = { rule: 'best single', applied: [], qualified: [], withheld: [] };
const dinerLines = {
  bowls: [{ bowlId, base, spice, fill: [{ ingredient: rice, portions: 6 }], choices: [] }],
  drinks: [{ lineId: teaLine, listing: tea, choices: [], count: 1 }],
  snacks: [],
};

export const draftStarted = (when: object = { kind: 'asap' }) => ({
  kind: 'online draft started',
  outlet: atTrx,
  at: '2026-12-08T12:00:00+08:00',
  payload: { draftId, hostDinerId: host, hostKey: { keyId: 1, codeKey: 'a'.repeat(64) }, memberId: null, fulfilment: 'pickup', when, entry: { kind: 'direct', campaignId: null } },
});

/** The draft started, its lines set, locked and its one share's payment started, as `start share payment` appends it. */
export const paying = (when: object = { kind: 'asap' }) => [
  draftStarted(when),
  { kind: 'diner lines set', outlet: atTrx, at: '2026-12-08T12:05:00+08:00', payload: { draftId, dinerId: host, revision: 1, lines: dinerLines } },
  { kind: 'online draft locked', outlet: atTrx, at: lockedAt, commandId: '01a20000-0000-7000-8000-00000000aa01', payload: { draftId, host, lines, discounts: [], serviceCharge: { rateBp: 0, taxBase: 'outside' }, totals, offers, shares: [{ dinerId: host, amount: 1250, parts: { lines: 1250, fee: 0, rounding: 0 } }], payBy: null } },
  { kind: 'share payment started', outlet: atTrx, at: lockedAt, commandId: '01a20000-0000-7000-8000-00000000aa01', payload: { draftId, paymentId, payer: host, shares: [host], amount: 1250, family: 'card' } },
];

export const checkoutOpened = { kind: 'checkout opened', outlet: atTrx, at: lockedAt, payload: { paymentId, draftId, payer: host, railRef, checkout: { kind: 'hosted', url: `/__emulator/online-payment/checkout/${railRef}` } } };

export const heldAnswer = { answer: 'held', railRef, rail: 'emulator', family: 'card', scheme: 'visa', releaseIs: 'hold dropped', matchingKey: 'pay_emulated_1' };
export const held = { kind: 'share payment held', outlet: atTrx, at: lockedAt, payload: { paymentId, draftId, payer: host, railRef, rail: 'emulator', family: 'card', scheme: 'visa', releaseIs: 'hold dropped', matchingKey: 'pay_emulated_1' } };
