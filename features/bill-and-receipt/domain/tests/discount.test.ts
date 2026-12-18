import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { FIRST_TEST_EPOCH, OutletId, Series, StationId, type StationContext } from '@makan/contracts';
import { given } from '@makan/contracts/testing';
import { ListingSet, feature as menuCatalogue } from '../../../menu-catalogue/domain/index.ts';
import { ItemCreated, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { afterDiscount, draftDiscount, minimumProgress, type DiscountTerms, type DraftToDiscount } from '../values.ts';

/**
 * One voucher or one cash voucher card on a draft, priced by the money engine
 * (kiosk-vouchers.md, cash-voucher-cards.md). Sample menu as decider.test.ts:
 * Signature mala at RM7.00 per 100 g, Medium spice, White rice RM1.50 (an
 * add-on, food), Iced lemon tea RM3.50 (a drink).
 */
const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const draftId = '0192a1b2-0000-7000-8000-00000000d0a1';
const mala = '0192a1b2-0000-7000-8000-0000000017a1';
const medium = '0192a1b2-0000-7000-8000-0000000017b1';
const rice = '0192a1b2-0000-7000-8000-0000000017c1';
const tea = '0192a1b2-0000-7000-8000-0000000017d1';
const day = { date: '2026-11-06', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
const context: StationContext = { stationId: StationId.parse('u1'), kind: 'unattended', outletId: OutletId.parse(outletId), trading: { mode: 'test', epoch: FIRST_TEST_EPOCH }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, series: Series.parse(1), stationCode: 'A', businessDay: day, day: 'open', endsAt: null };
const kiosk = { actor: { kind: 'device', stationId: 'u1' }, at: '2026-11-06T12:00:00+08:00', stationContext: context };
const steady = (netGrams: number) => ({ netGrams, stable: true, checksumOk: true, emptiedSinceLastBowl: true });

const onSale = (itemId: string, name: string, price: object) => [
  { kind: ItemCreated.kind, payload: { itemId, name, code: null, category: null, pieceGrams: null } },
  { kind: ListingSet.kind, payload: { itemId, listingId: itemId, price, position: 1, orderSources: ['unattended', 'cashier'], optionGroups: [] } },
];
const menu = [
  ...onSale(mala, 'Signature mala', { section: 'base', senPer100g: 700, fixedAmount: 0 }),
  ...onSale(medium, 'Medium', { section: 'spice', chillies: 2 }),
  ...onSale(rice, 'White rice', { section: 'add-on', unitPrice: 150 }),
  ...onSale(tea, 'Iced lemon tea', { section: 'drink', unitPrice: 350 }),
];
const where = { outlet: { outletId, businessDay: day }, station: 'u1' };
const event = (kind: string, payload: object) => ({ kind, payload: { draftId, ...payload }, ...where });
const started = event('draft started', { subtotal: 0 });
const malaPicked = event('base picked', { itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0, subtotal: 0 });
const spicePicked = event('spice picked', { itemId: medium, name: 'Medium', subtotal: 0 });
const ready = [...menu, started, malaPicked, spicePicked];
const locked = (netGrams: number, menuAmount: number) => event('weight locked', { netGrams, minimumGrams: 200, senPer100g: 700, menuAmount, subtotal: menuAmount });
const locked486 = [...ready, locked(486, 3402)];
const ended = event('draft ended', { reason: 'idle' });

const offer = { offerId: '0192a1b2-0000-7000-8000-0000000a0f10', revision: 1 };
const noMinimum = { minSpendSen: null, minSpendGrams: null, foodOnly: false };
const rm10 = { voucherId: '0192a1b2-0000-7000-8000-0000000a0c10', offer, name: 'RM10 Cash Voucher', benefit: { kind: 'amount off', sen: 1000 }, ...noMinimum };
const rm5 = { voucherId: '0192a1b2-0000-7000-8000-0000000a0c11', offer, name: 'RM5 off', benefit: { kind: 'amount off', sen: 500 }, ...noMinimum };
const card42 = { printRunId: '0192a1b2-0000-7000-8000-0000000a0e10', serial: 42, serialText: 'KM-CV-0042', offer, faceSen: 5000, ...noMinimum };
const card43 = { ...card42, serial: 43, serialText: 'KM-CV-0043' };
const money = (reached: boolean, amount: number, unused: number) => ({ reached, amount, unused });
const voucherApplied = (voucher: object, subtotal: number, discount: object) => event('voucher applied', { voucher, subtotal, discount });
const cardApplied = (card: object, subtotal: number, discount: object) => event('card applied', { card, subtotal, discount });
const shown = ({ kind, payload }: { kind: string; payload: unknown }) => ({ kind, payload });

const decide = (events: readonly object[], command: { kind: string; body: unknown }) => given(feature, groupId, menuItemList, menuCatalogue, organisation).events(events as never).when(command, kiosk);
const applyVoucher = (voucher: object) => ({ kind: 'apply voucher', body: { draftId, voucher } });
const applyCard = (card: object) => ({ kind: 'apply card', body: { draftId, card } });
const removeVoucher = { kind: 'remove voucher', body: { draftId, reason: 'diner removed' } };
const removeCard = { kind: 'remove card', body: { draftId, reason: 'diner removed' } };
const bowl1 = '0192a1b2-0000-7000-8000-0000000b0001';
const bowl2 = '0192a1b2-0000-7000-8000-0000000b0002';
const weighBowl = (netGrams: number, commandId = bowl1) => ({ kind: 'weigh bowl', body: { draftId, reading: steady(netGrams) }, commandId });
const malaBase = { itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0 };
const mediumSpice = { itemId: medium, name: 'Medium' };
/** The bowl added event: the Signature mala bowl with Medium (picked before the spice setting, so it offers one), and what the order and its discount stand at. */
const bowlAdded = (bowlId: string, netGrams: number, minimumGrams: number, menuAmount: number, subtotal: number, discount?: object) => ({
  kind: 'bowl added',
  payload: { draftId, bowlId, base: malaBase, spice: mediumSpice, choices: [], netGrams, minimumGrams, menuAmount, subtotal, ...(discount === undefined ? {} : { discount }) },
});

describe('bill-and-receipt decider: one voucher or one card on a draft', () => {
  it('puts a voucher on a weighed bowl with what it takes off: RM10 on RM34.02, nothing unused', () => {
    expect(decide(locked486, applyVoucher(rm10))).toAccept([shown(voucherApplied(rm10, 3402, money(true, 1000, 0)))]);
  });

  it('holds one voucher at most: another replaces it, the same one again is a resend', () => {
    const onRm10 = [...locked486, voucherApplied(rm10, 3402, money(true, 1000, 0))];
    expect(decide(onRm10, applyVoucher(rm5))).toAccept([shown(voucherApplied(rm5, 3402, money(true, 500, 0)))]);
    expect(decide(onRm10, applyVoucher(rm10))).toAccept([]);
    const replaced = [...onRm10, voucherApplied(rm5, 3402, money(true, 500, 0))];
    expect(decide(replaced, removeVoucher)).toAccept([{ kind: 'voucher removed', payload: { draftId, voucherId: rm5.voucherId, reason: 'diner removed', subtotal: 3402 } }]);
  });

  it('holds one card at most: the same card again is a resend, a different one is a second card', () => {
    expect(decide(locked486, applyCard(card42))).toAccept([shown(cardApplied(card42, 3402, money(true, 3402, 1598)))]);
    const onCard = [...locked486, cardApplied(card42, 3402, money(true, 3402, 1598))];
    expect(decide(onCard, applyCard(card42))).toAccept([]);
    expect(decide(onCard, applyCard(card43))).toRefuse('second card');
  });

  it('never a voucher and a card together', () => {
    expect(decide([...locked486, voucherApplied(rm10, 3402, money(true, 1000, 0))], applyCard(card42))).toRefuse('not with a voucher');
    expect(decide([...locked486, cardApplied(card42, 3402, money(true, 3402, 1598))], applyVoucher(rm10))).toRefuse('not with a voucher card');
  });

  it('a remove with nothing of its kind on is accepted with no event; a remove takes it off', () => {
    expect(decide(locked486, removeVoucher)).toAccept([]);
    expect(decide(locked486, removeCard)).toAccept([]);
    const onCard = [...locked486, cardApplied(card42, 3402, money(true, 3402, 1598))];
    expect(decide(onCard, removeVoucher)).toAccept([]);
    expect(decide(onCard, { kind: 'remove card', body: { draftId, reason: 'no link at checkout' } })).toAccept([
      { kind: 'card removed', payload: { draftId, printRunId: card42.printRunId, serial: 42, reason: 'no link at checkout', subtotal: 3402 } },
    ]);
    const removed = [...onCard, event('card removed', { printRunId: card42.printRunId, serial: 42, reason: 'no link at checkout', subtotal: 3402 })];
    expect(decide(removed, removeCard)).toAccept([]);
    expect(decide(removed, applyVoucher(rm10))).toAccept([shown(voucherApplied(rm10, 3402, money(true, 1000, 0)))]);
  });

  it('refuses an unknown or ended draft, and takes a voucher or card while the weight is locked', () => {
    for (const command of [applyVoucher(rm10), applyCard(card42), removeVoucher, removeCard]) {
      expect(decide(menu, command)).toRefuse('unknown draft');
      expect(decide([...ready, ended], command)).toRefuse('draft ended');
    }
  });

  // The engine caps an amount at its lines (the RM 0.00 floor): the unused part
  // is the face less what the lines took.
  it('RM10 on a RM7.00 bowl takes RM7.00 and leaves RM3.00 unused (the RM 0.00 floor)', () => {
    const minimum100 = { kind: 'minimum weight set', payload: { grams: 100, was: 200 }, outlet: { outletId, businessDay: day } };
    const onOpen = [...ready, minimum100, voucherApplied(rm10, 0, money(true, 0, 1000))];
    expect(decide(onOpen, weighBowl(100))).toAccept([bowlAdded(bowl1, 100, 100, 700, 700, money(true, 700, 300))]);
    expect(decide([...ready, locked(100, 700)], applyVoucher(rm10))).toAccept([shown(voucherApplied(rm10, 700, money(true, 700, 300)))]);
  });

  it('a minimum spend unreached takes nothing off; a drink added reaches it', () => {
    const min5 = { ...rm5, benefit: { kind: 'amount off', sen: 200 }, minSpendSen: 500 };
    const twoRice = event('line added', { itemId: rice, name: 'White rice', count: 2, unitPrice: 150, menuAmount: 300, subtotal: 300 });
    expect(decide([...ready, twoRice], applyVoucher(min5))).toAccept([shown(voucherApplied(min5, 300, money(false, 0, 0)))]);
    const on = [...ready, twoRice, voucherApplied(min5, 300, money(false, 0, 0))];
    expect(decide(on, { kind: 'set item count', body: { draftId, itemId: tea, count: 1 } })).toAccept([
      { kind: 'line added', payload: { draftId, itemId: tea, name: 'Iced lemon tea', count: 1, unitPrice: 350, menuAmount: 350, subtotal: 650, discount: money(true, 200, 0) } },
    ]);
  });

  it('food only: a drink neither reaches the minimum spend nor is discounted', () => {
    const food = { ...rm5, benefit: { kind: 'amount off', sen: 200 }, minSpendSen: 500, foodOnly: true };
    const twoRice = event('line added', { itemId: rice, name: 'White rice', count: 2, unitPrice: 150, menuAmount: 300, subtotal: 300 });
    const on = [...ready, twoRice, voucherApplied(food, 300, money(false, 0, 0))];
    expect(decide(on, { kind: 'set item count', body: { draftId, itemId: tea, count: 1 } })).toAccept([
      { kind: 'line added', payload: { draftId, itemId: tea, name: 'Iced lemon tea', count: 1, unitPrice: 350, menuAmount: 350, subtotal: 650, discount: money(false, 0, 0) } },
    ]);
    const withTea = [...on, event('line added', { itemId: tea, name: 'Iced lemon tea', count: 1, unitPrice: 350, menuAmount: 350, subtotal: 650, discount: money(false, 0, 0) })];
    expect(decide(withTea, weighBowl(486))).toAccept([bowlAdded(bowl1, 486, 200, 3402, 4052, money(true, 200, 0))]);
  });

  it('every bill-changing event states the discount re-priced; none without a voucher or card', () => {
    const twoRice = event('line added', { itemId: rice, name: 'White rice', count: 2, unitPrice: 150, menuAmount: 300, subtotal: 300 });
    const on = [...menu, started, twoRice, voucherApplied(rm10, 300, money(true, 300, 700))];
    expect(decide(on, { kind: 'pick base', body: { draftId, itemId: mala } })).toAccept([
      { kind: 'base picked', payload: { draftId, itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0, offersSpice: false, subtotal: 300, discount: money(true, 300, 700) } },
    ]);
    expect(decide(on, { kind: 'pick spice', body: { draftId, itemId: medium } })).toAccept([{ kind: 'spice picked', payload: { draftId, itemId: medium, name: 'Medium', subtotal: 300, discount: money(true, 300, 700) } }]);
    expect(decide(on, { kind: 'set item count', body: { draftId, itemId: rice, count: 3 } })).toAccept([
      { kind: 'line quantity changed', payload: { draftId, itemId: rice, name: 'White rice', count: 3, unitPrice: 150, menuAmount: 450, subtotal: 450, discount: money(true, 450, 550) } },
    ]);
    expect(decide(on, { kind: 'set item count', body: { draftId, itemId: rice, count: 0 } })).toAccept([{ kind: 'line removed', payload: { draftId, itemId: rice, subtotal: 0, discount: money(true, 0, 1000) } }]);
    const weighed = [...locked486, voucherApplied(rm10, 3402, money(true, 1000, 0))];
    expect(decide(weighed, { kind: 'lift weight lock', body: { draftId } })).toAccept([{ kind: 'weight lock lifted', payload: { draftId, subtotal: 0, discount: money(true, 0, 1000) } }]);
    const lifted = [...weighed, event('weight lock lifted', { subtotal: 0, discount: money(true, 0, 1000) })];
    expect(decide(lifted, weighBowl(486))).toAccept([bowlAdded(bowl1, 486, 200, 3402, 3402, money(true, 1000, 0))]);
    const decided = decide(ready, { kind: 'set item count', body: { draftId, itemId: rice, count: 1 } });
    expect(decided).toAccept([{ kind: 'line added', payload: { draftId, itemId: rice, name: 'White rice', count: 1, unitPrice: 150, menuAmount: 150, subtotal: 150 } }]);
    const payload = decided.decision.outcome === 'accepted' ? decided.decision.events[0]?.payload : undefined;
    expect(payload).toHaveProperty('subtotal', 150);
    expect(payload).not.toHaveProperty('discount');
  });
});

/** A voucher on an order of several bowls: every bowl event restates the discount over all of them. */
describe('bill-and-receipt decider: a voucher on several bowls', () => {
  const min600 = { ...rm10, minSpendGrams: 600 };
  const firstAdded = { ...bowlAdded(bowl1, 486, 200, 3402, 3402, money(false, 0, 0)), ...where };
  const spiced = event('spice picked', { itemId: medium, name: 'Medium', subtotal: 3402 });
  const pickedAgain = event('base picked', { itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0, subtotal: 3402 });

  it('RM10 at a 600 g minimum: 486 g is short, a second 380 g bowl reaches it and RM10.00 comes off the RM60.62 order', () => {
    const one = [...ready, voucherApplied(min600, 0, money(false, 0, 0)), firstAdded, pickedAgain, spiced];
    expect(decide(one, weighBowl(380, bowl2))).toAccept([bowlAdded(bowl2, 380, 200, 2660, 6062, money(true, 1000, 0))]);
  });

  it('a bowl removed so the order is under the minimum: the voucher stays and takes nothing off', () => {
    const two = [...ready, voucherApplied(min600, 0, money(false, 0, 0)), firstAdded, pickedAgain, spiced, { ...bowlAdded(bowl2, 380, 200, 2660, 6062, money(true, 1000, 0)), ...where }];
    expect(decide(two, { kind: 'remove bowl', body: { draftId, bowlId: bowl2 } })).toAccept([{ kind: 'bowl removed', payload: { draftId, bowlId: bowl2, subtotal: 3402, discount: money(false, 0, 0) } }]);
  });

  it('opening the bill states the discount over every bowl', () => {
    const two = [...ready, voucherApplied(rm10, 0, money(true, 0, 1000)), { ...bowlAdded(bowl1, 486, 200, 3402, 3402, money(true, 1000, 0)), ...where }, pickedAgain, spiced, { ...bowlAdded(bowl2, 380, 200, 2660, 6062, money(true, 1000, 0)), ...where }];
    expect(decide(two, { kind: 'review order', body: { draftId } })).toAccept([{ kind: 'order reviewed', payload: { draftId, subtotal: 6062, discount: money(true, 1000, 0) } }]);
  });
});

/** The pure pricing the decider and the order page share: each benefit mapped to the money engine's discount, over every bowl of the order. */
describe('draftDiscount', () => {
  const mala486 = { senPer100g: 700, fixedAmount: 0, netGrams: 486 };
  const lines = [
    { itemId: rice, name: 'White rice', count: 2, unitPrice: 150, drink: false },
    { itemId: tea, name: 'Iced lemon tea', count: 1, unitPrice: 350, drink: true },
  ];
  const draft: DraftToDiscount = { bowls: [mala486], lines };
  const terms = (benefit: DiscountTerms['benefit'], more: Partial<DiscountTerms> = {}): DiscountTerms => ({ benefit, minSpendSen: null, minSpendGrams: null, foodOnly: false, ...more });

  it('percent off: rate on the eligible lines, food only leaves the drink out, a cap holds', () => {
    expect(draftDiscount(draft, terms({ kind: 'percent off', percent: 10, capSen: null }))).toEqual(money(true, 405, 0));
    expect(draftDiscount(draft, terms({ kind: 'percent off', percent: 10, capSen: null }, { foodOnly: true }))).toEqual(money(true, 370, 0));
    expect(draftDiscount(draft, terms({ kind: 'percent off', percent: 10, capSen: 300 }))).toEqual(money(true, 300, 0));
  });

  it('free grams come off the bowls at their tariff; with no bowl they take nothing', () => {
    expect(draftDiscount(draft, terms({ kind: 'free grams', grams: 100 }))).toEqual(money(true, 700, 0));
    expect(draftDiscount({ bowls: [], lines }, terms({ kind: 'free grams', grams: 100 }))).toEqual(money(true, 0, 0));
  });

  it('a free item is one unit of the line with that name; none on the draft takes nothing', () => {
    expect(draftDiscount(draft, terms({ kind: 'free item', item: 'White rice' }))).toEqual(money(true, 150, 0));
    expect(draftDiscount(draft, terms({ kind: 'free item', item: 'Teh tarik' }))).toEqual(money(true, 0, 0));
  });

  it('a minimum in grams counts the bowls added', () => {
    expect(draftDiscount(draft, terms({ kind: 'amount off', sen: 500 }, { minSpendGrams: 500 }))).toEqual(money(false, 0, 0));
    expect(draftDiscount({ bowls: [{ ...mala486, netGrams: 500 }], lines }, terms({ kind: 'amount off', sen: 500 }, { minSpendGrams: 500 }))).toEqual(money(true, 500, 0));
    expect(draftDiscount({ bowls: [], lines }, terms({ kind: 'amount off', sen: 500 }, { minSpendGrams: 500 }))).toEqual(money(false, 0, 0));
  });
});

/**
 * Several bowls on one order (Joel via KDS, 19 Nov 2026): every bowl is priced
 * at its soup's tariff, a minimum in grams counts all of them together, and
 * free grams are one order-level amount, never one bowl's.
 */
describe('draftDiscount on several bowls', () => {
  const bowl = (netGrams: number) => ({ senPer100g: 700, fixedAmount: 0, netGrams });
  const terms = (benefit: DiscountTerms['benefit'], more: Partial<DiscountTerms> = {}): DiscountTerms => ({ benefit, minSpendSen: null, minSpendGrams: null, foodOnly: false, ...more });

  it('RM10 off two bowls, RM34.02 + RM26.60: RM10.00 off the RM60.62 order', () => {
    expect(draftDiscount({ bowls: [bowl(486), bowl(380)], lines: [] }, terms({ kind: 'amount off', sen: 1000 }))).toEqual(money(true, 1000, 0));
  });

  it('10% off two bowls with a RM5.00 cap: RM6.06 is capped at RM5.00', () => {
    expect(draftDiscount({ bowls: [bowl(486), bowl(380)], lines: [] }, terms({ kind: 'percent off', percent: 10, capSen: 500 }))).toEqual(money(true, 500, 0));
  });

  it('100 g free with a 60 g first bowl: 60 g come off it and 40 g off the next, RM7.00 in all, nothing lost', () => {
    expect(draftDiscount({ bowls: [bowl(60), bowl(380)], lines: [] }, terms({ kind: 'free grams', grams: 100 }))).toEqual(money(true, 700, 0));
  });

  it('free grams are at most all the bowls together: 500 g free on 60 g + 80 g takes the RM9.80 the bowls cost', () => {
    expect(draftDiscount({ bowls: [bowl(60), bowl(80)], lines: [] }, terms({ kind: 'free grams', grams: 500 }))).toEqual(money(true, 980, 0));
  });

  it('a minimum of 600 g counts every bowl: 486 g alone is short, 486 g + 380 g reaches it', () => {
    const min600 = terms({ kind: 'amount off', sen: 1000 }, { minSpendGrams: 600 });
    expect(draftDiscount({ bowls: [bowl(486)], lines: [] }, min600)).toEqual(money(false, 0, 0));
    expect(minimumProgress({ bowls: [bowl(486), bowl(380)], lines: [] }, min600)).toEqual({ minimum: { grams: 600 }, counted: 866, shortBy: 0, reached: true, foodOnly: false });
    expect(draftDiscount({ bowls: [bowl(486), bowl(380)], lines: [] }, min600)).toEqual(money(true, 1000, 0));
  });

  it('a bowl removed so the minimum is no longer met: the voucher takes nothing off until it is met again', () => {
    const min600 = terms({ kind: 'amount off', sen: 1000 }, { minSpendGrams: 600 });
    expect(draftDiscount({ bowls: [bowl(380)], lines: [] }, min600)).toEqual(money(false, 0, 0));
    expect(draftDiscount({ bowls: [bowl(380), bowl(420)], lines: [] }, min600)).toEqual(money(true, 1000, 0));
  });
});

/**
 * The kiosk's progress chip: what counts toward a voucher's minimum and what is
 * still missing. draftDiscount reads `reached` from it, so the chip and the
 * discount never disagree. On the order page it counts the bowls added.
 */
describe('minimumProgress', () => {
  const bowl = (netGrams: number) => ({ senPer100g: 700, fixedAmount: 0, netGrams });
  const drink = { itemId: tea, name: 'Iced lemon tea', count: 1, unitPrice: 690, drink: true };
  const rm10min30food: DiscountTerms = { benefit: { kind: 'amount off', sen: 1000 }, minSpendSen: 3000, minSpendGrams: null, foodOnly: true };

  it('RM10 off at RM30 of food: a RM16.10 bowl and a RM6.90 drink count RM16.10, RM13.90 short', () => {
    const draft: DraftToDiscount = { bowls: [bowl(230)], lines: [drink] };
    expect(minimumProgress(draft, rm10min30food)).toEqual({ minimum: { sen: 3000 }, counted: 1610, shortBy: 1390, reached: false, foodOnly: true });
    expect(draftDiscount(draft, rm10min30food)).toEqual(money(false, 0, 0));
  });

  it('a second RM16.10 bowl reaches it: RM32.20 counted, nothing short', () => {
    const draft: DraftToDiscount = { bowls: [bowl(230), bowl(230)], lines: [drink] };
    expect(minimumProgress(draft, rm10min30food)).toEqual({ minimum: { sen: 3000 }, counted: 3220, shortBy: 0, reached: true, foodOnly: true });
    expect(draftDiscount(draft, rm10min30food)).toEqual(money(true, 1000, 0));
  });

  it('a minimum of 200 g counts the bowls added: 150 g is 50 g short', () => {
    const terms: DiscountTerms = { benefit: { kind: 'free grams', grams: 100 }, minSpendSen: null, minSpendGrams: 200, foodOnly: false };
    expect(minimumProgress({ bowls: [bowl(150)], lines: [] }, terms)).toEqual({ minimum: { grams: 200 }, counted: 150, shortBy: 50, reached: false, foodOnly: false });
    expect(minimumProgress({ bowls: [], lines: [] }, terms)).toEqual({ minimum: { grams: 200 }, counted: 0, shortBy: 200, reached: false, foodOnly: false });
  });

  it('no minimum is always reached; with both, the one still short shows', () => {
    const none: DiscountTerms = { benefit: { kind: 'amount off', sen: 500 }, minSpendSen: null, minSpendGrams: null, foodOnly: false };
    expect(minimumProgress({ bowls: [], lines: [] }, none)).toEqual({ minimum: null, counted: 0, shortBy: 0, reached: true, foodOnly: false });
    const both: DiscountTerms = { ...none, minSpendSen: 1000, minSpendGrams: 300 };
    expect(minimumProgress({ bowls: [bowl(230)], lines: [] }, both)).toEqual({ minimum: { grams: 300 }, counted: 230, shortBy: 70, reached: false, foodOnly: false });
  });
});

/** What the diner pays before tax once the voucher or card comes off: never below RM 0.00 (cash-voucher-cards R2), so the kiosk's bill and pay page show it without their own math. */
describe('afterDiscount', () => {
  it('takes what the discount takes off the subtotal', () => {
    expect(afterDiscount(3402, { amount: 1000 })).toBe(2402);
  });

  it('with no discount is the subtotal', () => {
    expect(afterDiscount(3402, null)).toBe(3402);
  });

  it('never goes below RM 0.00', () => {
    expect(afterDiscount(800, { amount: 1000 })).toBe(0);
  });
});
