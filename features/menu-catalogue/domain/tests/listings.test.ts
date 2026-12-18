import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { buildRegistry, rebuild } from '@makan/contracts';
import { fixtureStream, given, projectionContract } from '@makan/contracts/testing';
import { CategoryLocalNamesSet, ItemCreated, ItemDeactivated, ItemLocalNamesSet, ItemUpdated, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { CabinetPlaceSet, ItemCostSet, ItemImageSet, ItemMarkedAvailable, ItemMarkedSoldOut, ListingRemoved, ListingSet, MenuItemLookSet, OptionGroupSet, PriceOrTariffChanged, baseTariffs, feature, itemCosts, menuItems, optionGroups, orderingSiteMenu } from '../index.ts';

const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const owner = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' }, at: '2026-12-04T09:00:00+08:00' };
const decide = (events: readonly object[], command: { kind: string; body: unknown; commandId?: string }) => given(feature, groupId, menuItemList).events(events as never).when(command, owner);
const stream = (events: readonly object[]) => fixtureStream(feature, groupId, events as never, menuItemList);

const chips = '0192a1b2-0000-7000-8000-0000000017b1';
const soup = '0192a1b2-0000-7000-8000-0000000017b2';
const lotus = '0192a1b2-0000-7000-8000-0000000017b3';
const listingId = '0192a1b2-0000-7000-8000-0000000017c1';
const sauces = '0192a1b2-0000-7000-8000-0000000017d1';
const commandId = '0192a1b2-0000-7000-8000-0000000017e9';

const STATIONS = ['unattended', 'cashier'];
const snack = { section: 'add-on', unitPrice: 600 } as const;
const tariff = { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true } as const;
const byPortion = { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350, label: null } } as const;
const noFacts = { code: null, category: null, pieceGrams: null };
const created = (itemId: string, name: string, facts: object = noFacts) => ({ kind: ItemCreated.kind, payload: { itemId, name, ...facts } });
const own = (itemId: string, price: object, more: object = {}) => ({ itemId, listingId: itemId, price, position: 1, orderSources: STATIONS, optionGroups: [], ...more });
const ownSet = (itemId: string, price: object, more: object = {}) => ({ kind: ListingSet.kind, payload: own(itemId, price, more) });
const chipsCreated = created(chips, 'Deep-Fried Potato Chips', { code: '107', category: 'Fried Items', pieceGrams: null });
const chipsOnSale = ownSet(chips, snack);
const soupCreated = created(soup, 'Kampong Mala Soup');
const soupOnSale = ownSet(soup, tariff);
const chipsAsIngredient = { listingId, price: byPortion, position: 3, orderSources: ['ordering site'], optionGroups: [] };
const listed = { kind: ListingSet.kind, payload: { itemId: chips, ...chipsAsIngredient } };
const saucesSet = {
  kind: OptionGroupSet.kind,
  payload: { optionGroupId: sauces, name: 'Sauces', nameMs: null, nameZh: null, min: 0, max: 2, mostOfOne: 1, defaultOption: null, shownAs: 'sauce cabinet', onlyWith: null, options: [{ optionId: '0192a1b2-0000-7000-8000-0000000017d2', name: 'Sesame', nameMs: null, nameZh: null, price: 0, usesItem: null }] },
};
const setListing = (body: object, id?: string) => ({ kind: 'set listing', body, ...(id !== undefined && { commandId: id }) });
const onSale = (itemId: string, price: object, more: object = {}) => setListing({ itemId, price, position: 1, orderSources: STATIONS, optionGroups: [], ...more });

describe('menu-catalogue: an item of the menu item list goes on sale with its own listing', () => {
  it('is on the menu with no price, place or listing until its own listing is set', () => {
    expect(rebuild(menuItems, stream([chipsCreated])).get(chips)).toEqual({
      itemId: chips,
      name: 'Deep-Fried Potato Chips',
      nameMs: null,
      nameZh: null,
      code: '107',
      category: 'Fried Items',
      pieceGrams: null,
      position: null,
      price: null,
      listings: [],
      image: null,
      look: null,
      active: true,
    });
  });

  it('its first listing is its own, keyed by the item, in any section; the row takes its price and place', () => {
    expect(decide([chipsCreated], onSale(chips, snack))).toAccept([chipsOnSale]);
    const ramen = setListing({ itemId: lotus, price: { section: 'ingredient', sold: { per: 'piece', price: 700 } }, position: 2, orderSources: ['ordering site'], optionGroups: [] }, commandId);
    expect(decide([created(lotus, 'Japanese Ramen')], ramen)).toAccept([{ kind: ListingSet.kind, payload: { itemId: lotus, listingId: lotus, price: { section: 'ingredient', sold: { per: 'piece', price: 700 } }, position: 2, orderSources: ['ordering site'], optionGroups: [] } }]);
    expect(rebuild(menuItems, stream([chipsCreated, chipsOnSale])).get(chips)).toMatchObject({ price: snack, position: 1, listings: [{ listingId: chips, price: snack, position: 1, orderSources: STATIONS, optionGroups: [] }] });
  });

  it('an item no list holds, or one taken off the list, is refused', () => {
    expect(decide([], onSale(chips, snack))).toRefuse('unknown item');
    expect(decide([chipsCreated, { kind: ItemDeactivated.kind, payload: { itemId: chips } }], onSale(chips, snack))).toRefuse(ItemDeactivated.kind);
    expect(decide([chipsCreated], onSale(chips, snack, { listingId: chips }))).toRefuse('unknown listing');
  });

  it('its own listing keeps its section: a station section the item is not sold in is refused', () => {
    expect(decide([chipsCreated, chipsOnSale], onSale(chips, { section: 'drink', unitPrice: 600 }))).toRefuse('section is fixed', { section: 'add-on' });
    expect(decide([chipsCreated, chipsOnSale], onSale(chips, { section: 'drink', unitPrice: 600 }, { listingId: chips }))).toRefuse('section is fixed', { section: 'add-on' });
  });

  it('a new price of a station listing is a price or tariff changed, with what it replaced; a new place as well is a listing set too; the same again changes nothing', () => {
    const later = { section: 'add-on', unitPrice: 650 };
    const repriced = { kind: PriceOrTariffChanged.kind, payload: { itemId: chips, price: later, was: snack } };
    expect(decide([chipsCreated, chipsOnSale], onSale(chips, later))).toAccept([repriced]);
    expect(decide([chipsCreated, chipsOnSale], onSale(chips, later, { position: 2 }))).toAccept([repriced, ownSet(chips, later, { position: 2 })]);
    expect(decide([chipsCreated, chipsOnSale], onSale(chips, snack, { position: 2 }))).toAccept([ownSet(chips, snack, { position: 2 })]);
    expect(decide([chipsCreated, chipsOnSale], onSale(chips, snack))).toAccept([]);
    expect(rebuild(menuItems, stream([chipsCreated, chipsOnSale, repriced])).get(chips)).toMatchObject({ price: later, position: 1, listings: [{ listingId: chips, price: later }] });
  });

  it('a change to the item on the list changes its name and codes on the menu, never its listing', () => {
    const renamed = { kind: ItemUpdated.kind, payload: { itemId: chips, name: 'Fried Potato Chips', code: '107A', category: 'Fried Items', pieceGrams: null } };
    expect(rebuild(menuItems, stream([chipsCreated, chipsOnSale, renamed])).get(chips)).toMatchObject({ name: 'Fried Potato Chips', code: '107A', price: snack, position: 1 });
  });
});

describe('menu-catalogue: listings', () => {
  it('an add-on is listed as an ingredient too, by the portion on the ordering site; setting it again changes nothing', () => {
    const body = { itemId: chips, price: byPortion, position: 3, orderSources: ['ordering site'], optionGroups: [] };
    expect(decide([chipsCreated, chipsOnSale], setListing(body, listingId))).toAccept([listed]);
    expect(decide([chipsCreated, chipsOnSale, listed], setListing(body, commandId))).toAccept([]);
    const rows = rebuild(menuItems, stream([chipsCreated, chipsOnSale, listed]));
    expect(rows.get(chips)).toMatchObject({ price: snack, listings: [{ listingId: chips, price: snack }, chipsAsIngredient] });
  });

  it('its listings name the order sources their section allows', () => {
    expect(decide([chipsCreated, chipsOnSale], setListing({ itemId: chips, price: byPortion, position: 3, orderSources: ['unattended', 'ordering site'], optionGroups: [] }))).toRefuse('stations sell one listing', { section: 'ingredient' });
    expect(decide([chipsCreated], setListing({ itemId: chips, price: snack, position: 1, orderSources: ['ordering site'], optionGroups: [] }))).toRefuse('stations sell one listing', { section: 'add-on' });
  });

  it('its own listing goes on the ordering site with an option group the owner made; a group no one made is refused', () => {
    const body = { itemId: chips, price: snack, position: 1, orderSources: [...STATIONS, 'ordering site'], optionGroups: [sauces] };
    expect(decide([chipsCreated, chipsOnSale], setListing(body))).toRefuse('unknown option group', { optionGroupId: sauces });
    expect(decide([chipsCreated, chipsOnSale, saucesSet], setListing(body))).toAccept([{ kind: ListingSet.kind, payload: { listingId: chips, ...body } }]);
    expect(decide([chipsCreated, chipsOnSale], setListing({ ...body, listingId, optionGroups: [] }))).toRefuse('unknown listing');
  });

  it('another listing comes off; its own listing stays', () => {
    expect(decide([chipsCreated, chipsOnSale, listed], { kind: 'remove listing', body: { itemId: chips, listingId } })).toAccept([{ kind: ListingRemoved.kind, payload: { itemId: chips, listingId } }]);
    expect(decide([chipsCreated, chipsOnSale, listed], { kind: 'remove listing', body: { itemId: chips, listingId: chips } })).toRefuse('section is fixed', { section: 'add-on' });
    expect(decide([chipsCreated], { kind: 'remove listing', body: { itemId: chips, listingId: chips } })).toRefuse('unknown listing');
  });

  it("an ingredient-only item's price change is its listing set, and a base keeps its tariff when listed as an ingredient", () => {
    const perPiece = { section: 'ingredient', sold: { per: 'piece', price: 700 } };
    const lotusOnSale = { kind: ListingSet.kind, payload: own(lotus, perPiece, { orderSources: ['ordering site'] }) };
    const dearer = { section: 'ingredient', sold: { per: 'piece', price: 750 } };
    expect(decide([created(lotus, 'Japanese Ramen'), lotusOnSale], setListing({ itemId: lotus, price: dearer, position: 1, orderSources: ['ordering site'], optionGroups: [] }))).toAccept([
      { kind: ListingSet.kind, payload: own(lotus, dearer, { orderSources: ['ordering site'] }) },
    ]);
    const soupListed = { kind: ListingSet.kind, payload: { itemId: soup, listingId, price: byPortion, position: 1, orderSources: ['ordering site'], optionGroups: [] } };
    expect(rebuild(baseTariffs, stream([soupCreated, soupOnSale, soupListed])).get('group')?.bases).toEqual([{ itemId: soup, senPer100g: 700 }]);
  });

  it('a base joins the tariffs when it goes on sale, takes its new tariff, and leaves when it is taken off the list', () => {
    const dearer = { kind: PriceOrTariffChanged.kind, payload: { itemId: soup, price: { ...tariff, senPer100g: 800 }, was: tariff } };
    expect(rebuild(baseTariffs, stream([soupCreated])).get('group')).toBeUndefined();
    expect(rebuild(baseTariffs, stream([soupCreated, soupOnSale, dearer])).get('group')?.bases).toEqual([{ itemId: soup, senPer100g: 800 }]);
    expect(rebuild(baseTariffs, stream([soupCreated, soupOnSale, { kind: ItemDeactivated.kind, payload: { itemId: soup } }])).get('group')?.bases).toEqual([]);
  });
});

describe('menu-catalogue: sold out', () => {
  const outletId = '0192a1b2-0000-7000-8000-0000000019e1';
  const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } };
  const markSoldOut = (events: readonly object[]) => given(feature, groupId, menuItemList, organisation).events(events as never).when({ kind: 'mark item sold out', body: { outletId, itemId: chips } }, owner);

  it('an item not on sale yet has no listing to sell out; on sale, it sells out', () => {
    expect(markSoldOut([outletSet, chipsCreated])).toRefuse('unknown listing');
    expect(markSoldOut([outletSet, chipsCreated, chipsOnSale])).toAccept([{ kind: ItemMarkedSoldOut.kind, payload: { itemId: chips } }]);
  });
});

describe('menu-catalogue: item cost', () => {
  it('a cost applies from a real calendar day: an impossible one is not taken', () => {
    const { schema } = feature.commands['set item cost'].command;
    const body = (appliesFrom: string) => ({ itemId: chips, cost: { per: 'unit', sen: 120 }, appliesFrom });
    expect(schema.safeParse(body('2026-12-04')).success).toBe(true);
    expect(schema.safeParse(body('2028-02-29')).success).toBe(true);
    for (const day of ['2026-02-31', '2026-13-01', '2026-12-00', '2026-2-3']) expect(schema.safeParse(body(day)).success).toBe(false);
  });

  it('each cost is kept with the day it applies from; a cost set again for the same day changes nothing', () => {
    const first = { kind: ItemCostSet.kind, payload: { itemId: chips, cost: { per: '100 g', sen: 210 }, was: null, appliesFrom: '2026-12-01' } };
    expect(decide([chipsCreated], { kind: 'set item cost', body: { itemId: chips, cost: { per: '100 g', sen: 210 }, appliesFrom: '2026-12-01' } })).toAccept([first]);
    expect(decide([chipsCreated, first], { kind: 'set item cost', body: { itemId: chips, cost: { per: '100 g', sen: 210 }, appliesFrom: '2026-12-01' } })).toAccept([]);
    const second = { kind: ItemCostSet.kind, payload: { itemId: chips, cost: { per: '100 g', sen: 240 }, was: { per: '100 g', sen: 210 }, appliesFrom: '2026-12-10' } };
    expect(decide([chipsCreated, first], { kind: 'set item cost', body: { itemId: chips, cost: { per: '100 g', sen: 240 }, appliesFrom: '2026-12-10' } })).toAccept([second]);
    expect(rebuild(itemCosts, stream([chipsCreated, second, first])).get(chips)?.costs).toEqual([
      { cost: { per: '100 g', sen: 210 }, appliesFrom: '2026-12-01' },
      { cost: { per: '100 g', sen: 240 }, appliesFrom: '2026-12-10' },
    ]);
    expect(decide([], { kind: 'set item cost', body: { itemId: chips, cost: { per: 'unit', sen: 100 }, appliesFrom: '2026-12-01' } })).toRefuse('unknown item');
  });
});

describe('menu-catalogue: option groups', () => {
  const sweetness = (options: readonly object[]) => ({ name: 'Sweetness', nameMs: 'Kemanisan', nameZh: '甜度', min: 1, max: 1, mostOfOne: 1, defaultOption: 0, shownAs: 'chips', options });
  const normal = { name: 'Normal', nameMs: null, nameZh: null, price: 0, usesItem: null };

  it('the owner makes a group: each option gets its id, and the default is named by it; the same group again changes nothing', () => {
    const decision = decide([], { kind: 'set option group', body: sweetness([normal, { ...normal, name: 'Less sugar' }]), commandId });
    expect(decision.decision.outcome).toBe('accepted');
    const event = decision.decision.outcome === 'accepted' ? decision.decision.events[0] : undefined;
    const payload = event?.payload as { optionGroupId: string; defaultOption: string; options: { optionId: string }[] };
    expect(payload.optionGroupId).toBe(commandId);
    expect(new Set(payload.options.map((option) => option.optionId)).size).toBe(2);
    expect(payload.defaultOption).toBe(payload.options[0]?.optionId);
    const made = { kind: OptionGroupSet.kind, payload };
    const again = sweetness(payload.options.map((option, index) => ({ ...normal, ...(index === 1 && { name: 'Less sugar' }), optionId: option.optionId })));
    expect(decide([made], { kind: 'set option group', body: { ...again, optionGroupId: commandId } })).toAccept([]);
  });

  it('an option id the group never had, a group no one made and an item not on the list are refused', () => {
    expect(decide([], { kind: 'set option group', body: sweetness([{ ...normal, optionId: listingId }]) })).toRefuse('unknown option', { optionId: listingId });
    expect(decide([], { kind: 'set option group', body: { ...sweetness([normal]), optionGroupId: sauces } })).toRefuse('unknown option group', { optionGroupId: sauces });
    expect(decide([], { kind: 'set option group', body: sweetness([{ ...normal, usesItem: chips }]) })).toRefuse('unknown item', { itemId: chips });
    expect(decide([chipsCreated], { kind: 'set option group', body: sweetness([{ ...normal, usesItem: chips }]) }).decision.outcome).toBe('accepted');
  });

  it('a group shown only with one ingredient names that item: it lands on the group, an item not on the list is refused, and a group made before it names none', () => {
    const lotusCreated = created(lotus, 'Lotus Root');
    const cooked = { ...sweetness([normal]), name: 'Lotus root cooked', min: 0, defaultOption: null, onlyWith: lotus };
    const decision = decide([lotusCreated], { kind: 'set option group', body: cooked, commandId });
    const payload = decision.decision.outcome === 'accepted' ? (decision.decision.events[0]?.payload as { onlyWith: string | null }) : undefined;
    expect(payload?.onlyWith).toBe(lotus);
    expect(decide([], { kind: 'set option group', body: cooked })).toRefuse('unknown item', { itemId: lotus });
    expect(rebuild(optionGroups, stream([saucesSet])).get(sauces)).toMatchObject({ onlyWith: null });
    const withoutIt = decide([], { kind: 'set option group', body: sweetness([normal]), commandId });
    const plain = withoutIt.decision.outcome === 'accepted' ? (withoutIt.decision.events[0]?.payload as { onlyWith: string | null }) : undefined;
    expect(plain?.onlyWith).toBeNull();
  });

  it('a group a station kept from before the ingredient rule reads as one that always applies, never as one tied to no item', () => {
    const kept = { optionGroupId: sauces, name: 'Sauces', nameMs: null, nameZh: null, min: 0, max: 1, mostOfOne: 1, defaultOption: null, shownAs: 'chips', options: [{ optionId: listingId, name: 'Sesame', nameMs: null, nameZh: null, price: 0, usesItem: null }] };
    const read = buildRegistry([menuItemList, feature]).eventAsRead(OptionGroupSet.kind, 1, kept);
    expect(read?.event.kindVersion).toBe(2);
    expect(read?.payload).toMatchObject({ optionGroupId: sauces, onlyWith: null });
  });
});

describe('menu-catalogue projections', () => {
  const outlet = { outletId: '0192a1b2-0000-7000-8000-0000000019e1', businessDay: { date: '2026-12-04', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } };
  const events = stream([
    chipsCreated,
    soupCreated,
    chipsOnSale,
    soupOnSale,
    { kind: ItemUpdated.kind, payload: { itemId: chips, name: 'Deep-Fried Potato Chips', code: '107', category: 'Fried Items', pieceGrams: null } },
    { kind: PriceOrTariffChanged.kind, payload: { itemId: soup, price: { ...tariff, senPer100g: 800 }, was: tariff } },
    listed,
    { kind: CabinetPlaceSet.kind, payload: { itemId: chips, listingId, place: { cabinet: 1, trayPosition: 4 }, was: null } },
    { kind: MenuItemLookSet.kind, payload: { itemId: chips, look: { shape: 'stick', colours: ['#e0b04a'] }, was: null } },
    { kind: CategoryLocalNamesSet.kind, payload: { category: 'Fried Items', nameMs: 'Goreng', nameZh: null, was: null } },
    { kind: ItemMarkedSoldOut.kind, payload: { itemId: chips }, outlet },
    { kind: ItemMarkedAvailable.kind, payload: { itemId: chips }, outlet },
    { kind: ListingRemoved.kind, payload: { itemId: chips, listingId } },
    { kind: ItemImageSet.kind, payload: { itemId: chips, image: null } },
    { kind: ItemLocalNamesSet.kind, payload: { itemId: chips, nameMs: null, nameZh: null } },
    { kind: ItemCostSet.kind, payload: { itemId: chips, cost: { per: 'unit', sen: 120 }, was: null, appliesFrom: '2026-12-01' } },
    saucesSet,
    { kind: ItemDeactivated.kind, payload: { itemId: soup } },
  ]);
  for (const projection of [menuItems, baseTariffs, itemCosts, optionGroups, orderingSiteMenu]) {
    it(`${projection.name}: incremental equals rebuilt`, () => {
      projectionContract(projection, events);
    });
  }
});
