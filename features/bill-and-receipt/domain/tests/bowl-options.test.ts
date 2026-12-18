import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { FIRST_TEST_EPOCH, OutletId, Series, StationId, buildRegistry, type StationContext } from '@makan/contracts';
import { given } from '@makan/contracts/testing';
import { ListingSet, OptionGroupSet, feature as menuCatalogue } from '../../../menu-catalogue/domain/index.ts';
import { ItemCreated, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { draftLineInputs } from '../bill.values.ts';

const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const draftId = '0192a1b2-0000-7000-8000-00000000d0a1';
const mala = '0192a1b2-0000-7000-8000-0000000017a1';
const collagen = '0192a1b2-0000-7000-8000-0000000017a3';
const medium = '0192a1b2-0000-7000-8000-0000000017b1';
const bowlId = '0192a1b2-0000-7000-8000-0000000b0001';
const addOns = '0192a1b2-0000-7000-8000-0000000a0d01';
const lotus = '0192a1b2-0000-7000-8000-0000000a0d02';
const stray = '0192a1b2-0000-7000-8000-0000000a0d03';
const egg = '0192a1b2-0000-7000-8000-0000000a0e01';
const cheese = '0192a1b2-0000-7000-8000-0000000a0e02';
const boiled = '0192a1b2-0000-7000-8000-0000000a0e03';
const fried = '0192a1b2-0000-7000-8000-0000000a0e04';
const day = { date: '2026-11-06', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };

const context: StationContext = { stationId: StationId.parse('u1'), kind: 'unattended', outletId: OutletId.parse(outletId), trading: { mode: 'test', epoch: FIRST_TEST_EPOCH }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, series: Series.parse(1), stationCode: 'A', businessDay: day, day: 'open', endsAt: null };
const kiosk = { actor: { kind: 'device', stationId: 'u1' }, at: '2026-11-06T12:00:00+08:00', stationContext: context };
const steady = (netGrams: number) => ({ netGrams, stable: true, checksumOk: true, emptiedSinceLastBowl: true });

const option = (optionId: string, name: string, price: number) => ({ optionId, name, nameMs: null, nameZh: null, price, usesItem: null });
const group = (optionGroupId: string, name: string, limits: { min: number; max: number; mostOfOne: number }, options: readonly object[]) => ({
  kind: OptionGroupSet.kind,
  payload: { optionGroupId, name, nameMs: null, nameZh: null, ...limits, defaultOption: null, shownAs: 'chips', onlyWith: null, options },
});
const onSale = (itemId: string, name: string, price: object, optionGroups: readonly string[] = []) => [
  { kind: ItemCreated.kind, payload: { itemId, name, code: null, category: null, pieceGrams: null } },
  { kind: ListingSet.kind, payload: { itemId, listingId: itemId, price, position: 1, orderSources: ['unattended', 'cashier'], optionGroups } },
];
const menu = [
  group(addOns, 'Add-ons', { min: 0, max: 2, mostOfOne: 1 }, [option(egg, 'Scrambled egg', 300), option(cheese, 'Cheese', 300)]),
  group(lotus, 'Lotus root', { min: 0, max: 1, mostOfOne: 1 }, [option(boiled, 'Boiled', 0), option(fried, 'Fried', 0)]),
  group(stray, 'Sauces', { min: 0, max: 3, mostOfOne: 1 }, [option('0192a1b2-0000-7000-8000-0000000a0e05', 'Sesame', 0)]),
  ...onSale(mala, 'Signature mala', { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, [addOns, lotus]),
  ...onSale(collagen, 'Collagen soup', { section: 'base', senPer100g: 700, fixedAmount: 0, spice: false }),
  ...onSale(medium, 'Medium', { section: 'spice', chillies: 2 }),
];
const where = { outlet: { outletId, businessDay: day }, station: 'u1' };
const started = { kind: 'draft started', payload: { draftId, subtotal: 0 }, ...where };
const malaPicked = { kind: 'base picked', payload: { draftId, itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0, offersSpice: true, subtotal: 0 }, ...where };
const collagenPicked = { kind: 'base picked', payload: { draftId, itemId: collagen, name: 'Collagen soup', senPer100g: 700, fixedAmount: 0, offersSpice: false, subtotal: 0 }, ...where };
const spicePicked = { kind: 'spice picked', payload: { draftId, itemId: medium, name: 'Medium', subtotal: 0 }, ...where };
const ready = [...menu, started, malaPicked, spicePicked];

const pick = (optionGroupId: string, optionId: string, count = 1) => ({ optionGroupId, optionId, count });
const eggChoice = { optionGroupId: addOns, optionId: egg, name: 'Scrambled egg', price: 300, count: 1 };
const friedChoice = { optionGroupId: lotus, optionId: fried, name: 'Fried', price: 0, count: 1 };
const picked = (choices: readonly object[]) => ({ kind: 'options picked', payload: { draftId, choices, subtotal: 0 }, ...where });

const decide = (events: readonly object[], command: { kind: string; body: unknown; commandId?: string }) =>
  given(feature, groupId, menuItemList, menuCatalogue, organisation).events(events as never).when(command, kiosk);
const pickOptions = (events: readonly object[], choices: readonly object[]) => decide(events, { kind: 'pick options', body: { draftId, choices } });
const weigh = (events: readonly object[], netGrams: number) => decide(events, { kind: 'weigh bowl', body: { draftId, reading: steady(netGrams) }, commandId: bowlId });

describe('bill-and-receipt decider: options of the soup picked at the kiosk', () => {
  it('prices each option from the menu as the diner picks it; nothing is charged until the bowl is added', () => {
    expect(pickOptions(ready, [pick(addOns, egg), pick(lotus, fried)])).toAccept([{ kind: 'options picked', payload: { draftId, choices: [eggChoice, friedChoice], subtotal: 0 } }]);
    expect(pickOptions(ready, [])).toAccept([{ kind: 'options picked', payload: { draftId, choices: [], subtotal: 0 } }]);
  });

  it('refuses options before a soup is picked, and on a draft that takes nothing more', () => {
    expect(pickOptions([...menu, started], [pick(addOns, egg)])).toRefuse('no base picked');
    expect(pickOptions(menu, [pick(addOns, egg)])).toRefuse('unknown draft');
    expect(pickOptions([...ready, { kind: 'draft ended', payload: { draftId, reason: 'idle' }, ...where }], [pick(addOns, egg)])).toRefuse('draft ended');
  });

  it('refuses a choice the soup does not offer or the group does not allow', () => {
    expect(pickOptions(ready, [pick(stray, '0192a1b2-0000-7000-8000-0000000a0e05')])).toRefuse('choice not allowed');
    expect(pickOptions(ready, [pick(addOns, fried)])).toRefuse('choice not allowed');
    expect(pickOptions(ready, [pick(addOns, egg, 2)])).toRefuse('choice not allowed');
    expect(pickOptions(ready, [pick(addOns, egg), pick(addOns, egg)])).toRefuse('choice not allowed');
    expect(pickOptions(ready, [pick(lotus, boiled), pick(lotus, fried)])).toRefuse('choice not allowed');
    expect(pickOptions([...menu, started, collagenPicked], [pick(addOns, egg)])).toRefuse('choice not allowed');
  });

  it('the bowl takes the options picked: each paid one adds to the subtotal, a free one adds nothing (RM34.02 + RM3.00)', () => {
    const events = [...ready, picked([eggChoice, friedChoice])];
    expect(weigh(events, 486)).toAccept([
      {
        kind: 'bowl added',
        payload: { draftId, bowlId, base: { itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0 }, spice: { itemId: medium, name: 'Medium' }, choices: [eggChoice, friedChoice], netGrams: 486, minimumGrams: 200, menuAmount: 3402, subtotal: 3702 },
      },
    ]);
  });

  it('a new soup clears the options picked for the last one', () => {
    const events = [...ready, picked([eggChoice]), collagenPicked];
    expect(weigh(events, 380)).toAccept([
      {
        kind: 'bowl added',
        payload: { draftId, bowlId, base: { itemId: collagen, name: 'Collagen soup', senPer100g: 700, fixedAmount: 0 }, spice: null, choices: [], netGrams: 380, minimumGrams: 200, menuAmount: 2660, subtotal: 2660 },
      },
    ]);
  });
});

describe('bill-and-receipt decider: a group that needs a pick is never optional', () => {
  const broth = '0192a1b2-0000-7000-8000-0000000a0d04';
  const rich = '0192a1b2-0000-7000-8000-0000000a0e06';
  const clear = '0192a1b2-0000-7000-8000-0000000a0e07';
  const cooked = '0192a1b2-0000-7000-8000-0000000a0d05';
  const tonkotsu = '0192a1b2-0000-7000-8000-0000000017a4';
  const lotusRoot = '0192a1b2-0000-7000-8000-0000000017c1';
  const withMinimum = [
    group(broth, 'Broth', { min: 1, max: 1, mostOfOne: 1 }, [option(rich, 'Rich', 0), option(clear, 'Clear', 0)]),
    { ...group(cooked, 'Lotus root cooked', { min: 1, max: 1, mostOfOne: 1 }, [option(boiled, 'Boiled', 0)]), payload: { ...group(cooked, 'Lotus root cooked', { min: 1, max: 1, mostOfOne: 1 }, [option(boiled, 'Boiled', 0)]).payload, onlyWith: lotusRoot } },
    ...onSale(tonkotsu, 'Tonkotsu', { section: 'base', senPer100g: 700, fixedAmount: 0, spice: false }, [broth, cooked, addOns]),
  ];
  const tonkotsuPicked = { kind: 'base picked', payload: { draftId, itemId: tonkotsu, name: 'Tonkotsu', senPer100g: 700, fixedAmount: 0, offersSpice: false, needs: [{ optionGroupId: broth, least: 1 }], subtotal: 0 }, ...where };
  const richChoice = { optionGroupId: broth, optionId: rich, name: 'Rich', price: 0, count: 1 };

  it('picking the soup records each group it must have a pick from; a group that applies only with an ingredient is not one, since the kiosk cannot see inside the bowl', () => {
    expect(decide([...menu, ...withMinimum, started], { kind: 'pick base', body: { draftId, itemId: tonkotsu } })).toAccept([
      { kind: 'base picked', payload: { draftId, itemId: tonkotsu, name: 'Tonkotsu', senPer100g: 700, fixedAmount: 0, offersSpice: false, needs: [{ optionGroupId: broth, least: 1 }], subtotal: 0 } },
    ]);
  });

  it('refuses to add a bowl with fewer picks than its soup needs, and adds it once they are picked', () => {
    const events = [...menu, ...withMinimum, started, tonkotsuPicked];
    expect(weigh(events, 400)).toRefuse('choice not allowed');
    expect(weigh([...events, picked([eggChoice])], 400)).toRefuse('choice not allowed');
    expect(weigh([...events, picked([richChoice])], 400)).toAccept([
      {
        kind: 'bowl added',
        payload: { draftId, bowlId, base: { itemId: tonkotsu, name: 'Tonkotsu', senPer100g: 700, fixedAmount: 0 }, spice: null, choices: [richChoice], netGrams: 400, minimumGrams: 200, menuAmount: 2800, subtotal: 2800 },
      },
    ]);
  });

  it('a soup picked before this was recorded needs nothing, so a bowl a station kept is never stuck', () => {
    expect(weigh([...menu, started, collagenPicked], 380)).toAccept([
      {
        kind: 'bowl added',
        payload: { draftId, bowlId, base: { itemId: collagen, name: 'Collagen soup', senPer100g: 700, fixedAmount: 0 }, spice: null, choices: [], netGrams: 380, minimumGrams: 200, menuAmount: 2660, subtotal: 2660 },
      },
    ]);
  });
});

describe('bill-and-receipt: a paid option is its own money line under its bowl', () => {
  it('lists each paid option as a count line under the bowl, after its soup’s fixed amount, and no free one', () => {
    const lines = draftLineInputs({
      bowls: [{ senPer100g: 700, fixedAmount: 300, netGrams: 486, choices: [{ price: 300, count: 1 }, { price: 0, count: 1 }, { price: 250, count: 2 }] }],
      lines: [{ itemId: 'tea', count: 1, unitPrice: 350 }],
    });
    expect(lines.map((line) => [line.lineId, line.parentLineId, line.quantity])).toEqual([
      ['bowl-1', null, { kind: 'weighed', netGrams: 486, senPer100g: 700, minimumCharge: null }],
      ['base-1', 'bowl-1', { kind: 'count', count: 1, unitPrice: 300 }],
      ['option-1-1', 'bowl-1', { kind: 'count', count: 1, unitPrice: 300 }],
      ['option-1-3', 'bowl-1', { kind: 'count', count: 2, unitPrice: 250 }],
      ['tea', null, { kind: 'count', count: 1, unitPrice: 350 }],
    ]);
  });

  it('a bowl a station kept from before options existed reads as having none, so issuing its bill never breaks', () => {
    const kept = { draftId, bowlId, base: { itemId: collagen, name: 'Collagen soup', senPer100g: 700, fixedAmount: 0 }, spice: null, netGrams: 380, minimumGrams: 200, menuAmount: 2660, subtotal: 2660 };
    const read = buildRegistry([menuItemList, menuCatalogue, organisation, feature]).eventAsRead('bowl added', 1, kept);
    expect(read?.event.kindVersion).toBe(2);
    expect(read?.payload).toMatchObject({ bowlId, choices: [] });
  });
});
