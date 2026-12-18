import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { FIRST_TEST_EPOCH, OutletId, Series, StationId, type StationContext } from '@makan/contracts';
import { given } from '@makan/contracts/testing';
import { ListingSet, feature as menuCatalogue } from '../../../menu-catalogue/domain/index.ts';
import { ItemCreated, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { STATED_PER_GRAMS, statedTariff } from '../values.ts';

/**
 * The draft decided at a station, every amount from the money engine
 * (lineAmount, subtotal). Sample menu: Signature mala at RM7.00 per 100 g
 * (RM3.50 per 50 g), Dry stir-fry at RM7.00 per 100 g plus RM3.00 a bowl, Medium spice, White
 * rice RM1.50, Iced lemon tea RM3.50.
 */
const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const liveOutlet = '0192a1b2-0000-7000-8000-0000000de302';
const draftId = '0192a1b2-0000-7000-8000-00000000d0a1';
const mala = '0192a1b2-0000-7000-8000-0000000017a1';
const dry = '0192a1b2-0000-7000-8000-0000000017a2';
const medium = '0192a1b2-0000-7000-8000-0000000017b1';
const rice = '0192a1b2-0000-7000-8000-0000000017c1';
const tea = '0192a1b2-0000-7000-8000-0000000017d1';
/** The bowl a `weigh bowl` adds is named by its command. */
const bowlId = '0192a1b2-0000-7000-8000-0000000b0001';
const day = { date: '2026-11-06', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };

const context = (outlet: string, trading: StationContext['trading'] = { mode: 'test', epoch: FIRST_TEST_EPOCH }): StationContext => ({ stationId: StationId.parse('u1'), kind: 'unattended', outletId: OutletId.parse(outlet), trading, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, series: Series.parse(1), stationCode: 'A', businessDay: day, day: 'open', endsAt: null });
const kiosk = { actor: { kind: 'device', stationId: 'u1' }, at: '2026-11-06T12:00:00+08:00', stationContext: context(outletId) };
const at = (outlet: string, trading?: StationContext['trading']) => ({ ...kiosk, stationContext: context(outlet, trading) });
const manager = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' }, at: '2026-11-06T09:00:00+08:00' };
const steady = (netGrams: number) => ({ netGrams, stable: true, checksumOk: true, emptiedSinceLastBowl: true });

const onSale = (itemId: string, name: string, price: object) => [
  { kind: ItemCreated.kind, payload: { itemId, name, code: null, category: null, pieceGrams: null } },
  { kind: ListingSet.kind, payload: { itemId, listingId: itemId, price, position: 1, orderSources: ['unattended', 'cashier'], optionGroups: [] } },
];
const menu = [
  ...onSale(mala, 'Signature mala', { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }),
  ...onSale(dry, 'Dry stir-fry', { section: 'base', senPer100g: 700, fixedAmount: 300, spice: true }),
  ...onSale(medium, 'Medium', { section: 'spice', chillies: 2 }),
  ...onSale(rice, 'White rice', { section: 'add-on', unitPrice: 150 }),
  ...onSale(tea, 'Iced lemon tea', { section: 'drink', unitPrice: 350 }),
];
const where = { outlet: { outletId, businessDay: day }, station: 'u1' };
const started = { kind: 'draft started', payload: { draftId, subtotal: 0 }, ...where };
const malaPicked = { kind: 'base picked', payload: { draftId, itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0, offersSpice: true, subtotal: 0 }, ...where };
const dryPicked = { kind: 'base picked', payload: { draftId, itemId: dry, name: 'Dry stir-fry', senPer100g: 700, fixedAmount: 300, offersSpice: true, subtotal: 0 }, ...where };
const spicePicked = (subtotal: number) => ({ kind: 'spice picked', payload: { draftId, itemId: medium, name: 'Medium', subtotal }, ...where });
/** An event as a decision emits it: kind and payload, without the fixture's outlet and station. */
const shown = ({ kind, payload }: { kind: string; payload: unknown }) => ({ kind, payload });
const ready = [...menu, started, malaPicked, spicePicked(0)];
const malaBase = { itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0 };
const mediumSpice = { itemId: medium, name: 'Medium' };
/** The bowl added at `netGrams`, as `weigh bowl` emits it (kind and payload). */
const added = (netGrams: number, menuAmount: number, subtotal: number, extra: { readonly base?: object; readonly spice?: object | null; readonly minimumGrams?: number } = {}) => ({
  kind: 'bowl added',
  payload: { draftId, bowlId, base: extra.base ?? malaBase, spice: extra.spice === undefined ? mediumSpice : extra.spice, choices: [], netGrams, minimumGrams: extra.minimumGrams ?? 200, menuAmount, subtotal },
});
/** `weigh bowl` on these events, named as the bowl it adds. */
const weighAt = (events: readonly object[], reading: object, issued: object = kiosk) => decide(events, { kind: 'weigh bowl', body: { draftId, reading }, commandId: bowlId }, issued);
const decide = (events: readonly object[], command: { kind: string; body: unknown; commandId?: string }, issued: object = kiosk) =>
  given(feature, groupId, menuItemList, menuCatalogue, organisation).events(events as never).when(command, issued as never);

describe('bill-and-receipt decider: a draft at the kiosk', () => {
  it('starts a draft named by its command, at nothing', () => {
    expect(decide(menu, { kind: 'start draft', body: {}, commandId: draftId })).toAccept([{ kind: 'draft started', payload: { draftId, subtotal: 0 } }]);
  });

  it("a base sets the bowl's tariff; it costs nothing until its bowl is added", () => {
    expect(decide([...menu, started], { kind: 'pick base', body: { draftId, itemId: mala } })).toAccept([shown(malaPicked)]);
    expect(decide([...menu, started], { kind: 'pick base', body: { draftId, itemId: dry } })).toAccept([shown(dryPicked)]);
    expect(decide([...menu, started], { kind: 'pick base', body: { draftId, itemId: medium } })).toRefuse('not a base on the menu');
    expect(decide([...menu, started], { kind: 'pick spice', body: { draftId, itemId: medium } })).toAccept([shown(spicePicked(0))]);
    expect(decide([...menu, started], { kind: 'pick spice', body: { draftId, itemId: rice } })).toRefuse('not a spice on the menu');
  });

  it('counts an add-on or a drink as a line priced by the money engine, changes it and takes it off', () => {
    expect(decide(ready, { kind: 'set item count', body: { draftId, itemId: rice, count: 2 } })).toAccept([
      { kind: 'line added', payload: { draftId, itemId: rice, name: 'White rice', count: 2, unitPrice: 150, menuAmount: 300, subtotal: 300 } },
    ]);
    const twoRice = { kind: 'line added', payload: { draftId, itemId: rice, name: 'White rice', count: 2, unitPrice: 150, menuAmount: 300, subtotal: 300 }, ...where };
    expect(decide([...ready, twoRice], { kind: 'set item count', body: { draftId, itemId: tea, count: 1 } })).toAccept([
      { kind: 'line added', payload: { draftId, itemId: tea, name: 'Iced lemon tea', count: 1, unitPrice: 350, menuAmount: 350, subtotal: 650 } },
    ]);
    expect(decide([...ready, twoRice], { kind: 'set item count', body: { draftId, itemId: rice, count: 3 } })).toAccept([
      { kind: 'line quantity changed', payload: { draftId, itemId: rice, name: 'White rice', count: 3, unitPrice: 150, menuAmount: 450, subtotal: 450 } },
    ]);
    expect(decide([...ready, twoRice], { kind: 'set item count', body: { draftId, itemId: rice, count: 0 } })).toAccept([{ kind: 'line removed', payload: { draftId, itemId: rice, subtotal: 0 } }]);
    expect(decide(ready, { kind: 'set item count', body: { draftId, itemId: rice, count: 0 } })).toAccept([]);
    expect(decide(ready, { kind: 'set item count', body: { draftId, itemId: mala, count: 1 } })).toRefuse('not an add-on or drink on the menu');
  });

  it('weighs the bowl by weight only and states the bill subtotal: 486 g + 2 rice + tea = RM40.52', () => {
    const lines = [
      { kind: 'line added', payload: { draftId, itemId: rice, name: 'White rice', count: 2, unitPrice: 150, menuAmount: 300, subtotal: 300 }, ...where },
      { kind: 'line added', payload: { draftId, itemId: tea, name: 'Iced lemon tea', count: 1, unitPrice: 350, menuAmount: 350, subtotal: 650 }, ...where },
    ];
    expect(weighAt([...ready, ...lines], steady(486))).toAccept([added(486, 3402, 4052)]);
  });

  it('a dry stir-fry bowl: weight plus its fixed amount', () => {
    expect(weighAt([...menu, started, dryPicked, spicePicked(0)], steady(200))).toAccept([added(200, 1400, 1700, { base: { itemId: dry, name: 'Dry stir-fry', senPer100g: 700, fixedAmount: 300 } })]);
  });

  it('refuses the weight in the order the kiosk explains it: no bowl, not steady, bad reading, under the minimum, no base, no spice', () => {
    expect(decide(ready, { kind: 'weigh bowl', body: { draftId, reading: steady(0) } })).toRefuse('no bowl on the scale');
    expect(decide(ready, { kind: 'weigh bowl', body: { draftId, reading: { netGrams: 300, stable: false, checksumOk: true, emptiedSinceLastBowl: true } } })).toRefuse('scale not steady');
    expect(decide(ready, { kind: 'weigh bowl', body: { draftId, reading: { netGrams: 300, stable: true, checksumOk: false, emptiedSinceLastBowl: true } } })).toRefuse('scale reading failed');
    expect(decide(ready, { kind: 'weigh bowl', body: { draftId, reading: steady(150) } })).toRefuse('bowl under minimum weight', { minimumGrams: 200, missingGrams: 50 });
    expect(decide([...menu, started, spicePicked(0)], { kind: 'weigh bowl', body: { draftId, reading: steady(300) } })).toRefuse('no base picked');
    expect(decide([...menu, started, malaPicked], { kind: 'weigh bowl', body: { draftId, reading: steady(300) } })).toRefuse('no spice picked');
  });

  it("reads the outlet's minimum, else 200 g; a test outlet's minimum never reaches a live outlet's station", () => {
    const testMinimum = { kind: 'minimum weight set', payload: { grams: 250, was: 200 }, outlet: { outletId, businessDay: day } };
    expect(decide([...ready, testMinimum], { kind: 'weigh bowl', body: { draftId, reading: steady(220) } })).toRefuse('bowl under minimum weight', { minimumGrams: 250, missingGrams: 30 });
    const liveDraft = [...menu, { ...started, outlet: { outletId: liveOutlet, businessDay: day } }, malaPicked, spicePicked(0), testMinimum];
    expect(weighAt(liveDraft, steady(220), at(liveOutlet, { mode: 'live' }))).toAccept([added(220, 1540, 1540)]);
  });

  it('a reviewed order holds until the diner goes back; going back keeps its bowls', () => {
    const locked = { kind: 'order reviewed', payload: { draftId, subtotal: 3402 }, ...where };
    const withBowl = [...ready, { ...added(486, 3402, 3402), ...where }];
    expect(decide([...withBowl, locked], { kind: 'pick spice', body: { draftId, itemId: medium } })).toRefuse('weight is locked');
    expect(decide([...withBowl, locked], { kind: 'set item count', body: { draftId, itemId: rice, count: 1 } })).toRefuse('weight is locked');
    expect(weighAt([...withBowl, locked], steady(486))).toRefuse('weight is locked');
    expect(decide([...withBowl, locked], { kind: 'lift weight lock', body: { draftId } })).toAccept([{ kind: 'weight lock lifted', payload: { draftId, subtotal: 3402 } }]);
    expect(decide(ready, { kind: 'lift weight lock', body: { draftId } })).toRefuse('weight not locked');
  });

  it('ends a draft with no bill; an ended or unknown draft takes nothing more', () => {
    expect(decide(ready, { kind: 'end draft', body: { draftId, reason: 'started over' } })).toAccept([{ kind: 'draft ended', payload: { draftId, reason: 'started over' } }]);
    const ended = { kind: 'draft ended', payload: { draftId, reason: 'idle' }, ...where };
    expect(decide([...ready, ended], { kind: 'pick spice', body: { draftId, itemId: medium } })).toRefuse('draft ended');
    expect(decide([...ready, ended], { kind: 'end draft', body: { draftId, reason: 'day closed' } })).toRefuse('draft ended');
    expect(decide(menu, { kind: 'pick base', body: { draftId, itemId: mala } })).toRefuse('unknown draft');
  });

  it('a manager sets an outlet minimum; an outlet the group does not hold is refused', () => {
    const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } };
    expect(decide([outletSet], { kind: 'set minimum weight', body: { outletId, grams: 250 } }, manager)).toAccept([{ kind: 'minimum weight set', payload: { grams: 250, was: 200 } }]);
    expect(decide([], { kind: 'set minimum weight', body: { outletId, grams: 250 } }, manager)).toRefuse('unknown outlet');
  });
});

describe('bill-and-receipt decider: every tariff stated per 50 g, so no outlet sets a unit', () => {
  const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } };
  const unitSet = (grams: number, was: number) => ({ kind: 'tariff unit set', payload: { grams, was }, outlet: { outletId, businessDay: day } });

  it('declares no command to set a tariff unit; a stored tariff unit set stays a kind it reads', () => {
    expect(Object.keys(feature.commands)).not.toContain('set tariff unit');
    expect(Object.keys(feature.events)).toContain('tariff unit set');
  });

  it('states a tariff per 100 g per 50 g in sen, rounded half up where it is odd', () => {
    expect(STATED_PER_GRAMS).toBe(50);
    expect([700, 385, 701, 1, 0].map(statedTariff)).toEqual([350, 193, 351, 1, 0]);
  });

  it('a stored tariff unit set never reaches the bill: 486 g of the same base locks at the same RM34.02 with or without one', () => {
    const weigh = (unit: readonly object[]) => weighAt([outletSet, ...ready, ...unit], steady(486));
    const locked = [added(486, 3402, 3402)];
    expect(weigh([])).toAccept(locked);
    expect(weigh([unitSet(50, 100)])).toAccept(locked);
    expect(weigh([unitSet(50, 100), unitSet(100, 50)])).toAccept(locked);
  });
});

describe('bill-and-receipt decider: spice only on a soup that offers one', () => {
  const collagen = '0192a1b2-0000-7000-8000-0000000017a3';
  const withCollagen = [...menu, ...onSale(collagen, 'Collagen soup', { section: 'base', senPer100g: 700, fixedAmount: 0, spice: false })];
  const collagenPicked = { kind: 'base picked', payload: { draftId, itemId: collagen, name: 'Collagen soup', senPer100g: 700, fixedAmount: 0, offersSpice: false, subtotal: 0 }, ...where };
  /** A base picked before the setting existed: the event says nothing about spice. */
  const pickedBefore = { kind: 'base picked', payload: { draftId, itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0, subtotal: 0 }, ...where };
  const weigh = (events: readonly object[]) => weighAt(events, steady(486));
  const locked = [added(486, 3402, 3402)];
  const collagenBowl = [added(486, 3402, 3402, { base: { itemId: collagen, name: 'Collagen soup', senPer100g: 700, fixedAmount: 0 }, spice: null })];

  it('a picked base says whether it offers a spice level, as the menu holds it', () => {
    expect(decide([...withCollagen, started], { kind: 'pick base', body: { draftId, itemId: collagen } })).toAccept([shown(collagenPicked)]);
    expect(decide([...withCollagen, started], { kind: 'pick base', body: { draftId, itemId: mala } })).toAccept([shown(malaPicked)]);
  });

  it('a bowl on a soup that offers no spice level is weighed with none picked, at the same amount', () => {
    expect(weigh([...withCollagen, started, collagenPicked])).toAccept(collagenBowl);
  });

  it('a bowl on a soup that offers one is held until a level is picked; so is a base picked before the setting', () => {
    expect(weigh([...withCollagen, started, malaPicked])).toRefuse('no spice picked');
    expect(weigh([...withCollagen, started, pickedBefore])).toRefuse('no spice picked');
    expect(weigh([...withCollagen, started, malaPicked, spicePicked(0)])).toAccept(locked);
  });

  it('a soup stored with no spice choice offers none: the kiosk never guesses a level for it', () => {
    const unset = '0192a1b2-0000-7000-8000-0000000017a4';
    const withUnset = [...menu, ...onSale(unset, 'House soup', { section: 'base', senPer100g: 700, fixedAmount: 0 })];
    const unsetPicked = { kind: 'base picked', payload: { draftId, itemId: unset, name: 'House soup', senPer100g: 700, fixedAmount: 0, offersSpice: false, subtotal: 0 }, ...where };
    expect(decide([...withUnset, started], { kind: 'pick base', body: { draftId, itemId: unset } })).toAccept([shown(unsetPicked)]);
    expect(decide([...withUnset, started, unsetPicked], { kind: 'pick spice', body: { draftId, itemId: medium } })).toRefuse('base offers no spice');
  });

  it('a soup that offers no spice level takes none', () => {
    expect(decide([...withCollagen, started, collagenPicked], { kind: 'pick spice', body: { draftId, itemId: medium } })).toRefuse('base offers no spice');
  });

  it('changing to a soup that offers none drops the level picked: back on a spicy soup, it is asked again', () => {
    const swapped = [...withCollagen, started, malaPicked, spicePicked(0), collagenPicked];
    expect(weigh(swapped)).toAccept(collagenBowl);
    expect(weigh([...swapped, malaPicked])).toRefuse('no spice picked');
  });
});

/**
 * Orders without a bowl (Joel 2026-11-29): an outlet that allows them takes an
 * order of only drinks and add-ons at Review; one that does not, or never set
 * it, asks for a bowl first. Allowed or not, an order with nothing on it is
 * not reviewed.
 */
describe('bill-and-receipt decider: orders without a bowl', () => {
  const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } };
  const allowed = (to: boolean, was: boolean) => ({ kind: 'orders without a bowl set', payload: { allowed: to, was }, outlet: { outletId, businessDay: day } });
  const teaAdded = { kind: 'line added', payload: { draftId, itemId: tea, name: 'Iced lemon tea', count: 2, unitPrice: 350, menuAmount: 700, subtotal: 700 }, ...where };
  const review = (events: readonly object[]) => decide([...menu, ...events], { kind: 'review order', body: { draftId } });

  it('an owner or manager allows them, stops them again, and setting what holds emits nothing', () => {
    const set = (events: readonly object[], to: boolean) => decide(events, { kind: 'set orders without a bowl', body: { outletId, allowed: to } }, manager);
    expect(set([outletSet], true)).toAccept([{ kind: 'orders without a bowl set', payload: { allowed: true, was: false } }]);
    expect(set([outletSet, allowed(true, false)], false)).toAccept([{ kind: 'orders without a bowl set', payload: { allowed: false, was: true } }]);
    expect(set([outletSet], false)).toAccept([]);
    expect(set([], true)).toRefuse('unknown outlet');
  });

  it('an outlet that never set it asks for a bowl at Review', () => {
    expect(review([started, teaAdded])).toRefuse('no bowl on the order');
  });

  it('allowed, an order of drinks alone is reviewed at its subtotal; stopped again, it is refused', () => {
    expect(review([allowed(true, false), started, teaAdded])).toAccept([{ kind: 'order reviewed', payload: { draftId, subtotal: 700 } }]);
    expect(review([allowed(true, false), allowed(false, true), started, teaAdded])).toRefuse('no bowl on the order');
  });

  it('allowed, an order with nothing on it is not reviewed', () => {
    expect(review([allowed(true, false), started])).toRefuse('nothing on the order');
  });

  it("another outlet's setting does not reach this outlet's kiosk", () => {
    const elsewhere = { ...allowed(true, false), outlet: { outletId: liveOutlet, businessDay: day } };
    expect(review([elsewhere, started, teaAdded])).toRefuse('no bowl on the order');
  });
});

describe('bill-and-receipt decider: station idle times, an outlet setting (station-order.idle-ends), 45 s and 20 s until set', () => {
  const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } };
  const set = (events: readonly object[], askAfterSeconds: number, countdownSeconds: number) => decide(events, { kind: 'set station idle times', body: { outletId, askAfterSeconds, countdownSeconds } }, manager);
  const idleTimesSet = { kind: 'station idle times set', payload: { askAfterSeconds: 30, countdownSeconds: 10, was: { askAfterSeconds: 45, countdownSeconds: 20 } }, outlet: { outletId, businessDay: day } };

  it('an owner or manager sets both times, each set says what it replaced, and setting what holds emits nothing', () => {
    expect(set([outletSet], 30, 10)).toAccept([{ kind: 'station idle times set', payload: idleTimesSet.payload }]);
    expect(set([outletSet, idleTimesSet], 60, 10)).toAccept([{ kind: 'station idle times set', payload: { askAfterSeconds: 60, countdownSeconds: 10, was: { askAfterSeconds: 30, countdownSeconds: 10 } } }]);
    expect(set([outletSet], 45, 20)).toAccept([]);
    expect(set([], 30, 10)).toRefuse('unknown outlet');
  });
});
