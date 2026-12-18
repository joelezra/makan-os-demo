import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { rebuild, GROUP_ROW } from '@makan/contracts';
import { fixtureStream, given } from '@makan/contracts/testing';
import { CategoryLocalNamesSet, ItemCreated, ItemDeactivated, ItemLocalNamesSet, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { CabinetPlaceSet, ItemMarkedAvailable, ItemMarkedSoldOut, ListingSet, MenuItemLookSet, OptionGroupSet, PriceOrTariffChanged, feature, menuItems, orderingSiteMenu } from '../index.ts';

const groupId = '0192a1b2-0000-7000-8000-00000000e002';
const owner = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' }, at: '2026-12-04T09:00:00+08:00' };
const decide = (events: readonly object[], command: { kind: string; body: unknown }) => given(feature, groupId, menuItemList).events(events as never).when(command, owner);
const stream = (events: readonly object[]) => fixtureStream(feature, groupId, events as never, menuItemList);

const root = '0192a1b2-0000-7000-8000-0000000018b1';
const tea = '0192a1b2-0000-7000-8000-0000000018b2';
const rice = '0192a1b2-0000-7000-8000-0000000018b3';
const sweetness = '0192a1b2-0000-7000-8000-0000000018d1';
const outlet = { outletId: '0192a1b2-0000-7000-8000-0000000019e1', businessDay: { date: '2026-12-04', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } };

const SITE = ['ordering site'];
const STATIONS = ['unattended', 'cashier'];
const byPortion = { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350, label: null } } as const;
const ring = { shape: 'ring', colours: ['#e9dcc3', '#b8946a'] } as const;
const third = { cabinet: 1, trayPosition: 3 } as const;

const created = (itemId: string, name: string, category: string | null = null) => ({ kind: ItemCreated.kind, payload: { itemId, name, code: null, category, pieceGrams: null } });
const onSale = (itemId: string, price: object, orderSources: readonly string[], optionGroups: readonly string[] = []) => ({ kind: ListingSet.kind, payload: { itemId, listingId: itemId, price, position: 1, orderSources, optionGroups } });
const rootOnSite = [created(root, 'Lotus Root', 'Vegetables & Mushrooms'), onSale(root, byPortion, SITE)];
const placed = { kind: CabinetPlaceSet.kind, payload: { itemId: root, listingId: root, place: third, was: null } };

describe('menu-catalogue: a menu item look', () => {
  it('is set whole, with the look it replaced; the same look again changes nothing; null clears it', () => {
    const set = { kind: MenuItemLookSet.kind, payload: { itemId: root, look: ring, was: null } };
    expect(decide(rootOnSite, { kind: 'set menu item look', body: { itemId: root, look: ring } })).toAccept([set]);
    expect(decide([...rootOnSite, set], { kind: 'set menu item look', body: { itemId: root, look: ring } })).toAccept([]);
    expect(decide([...rootOnSite, set], { kind: 'set menu item look', body: { itemId: root, look: null } })).toAccept([{ kind: MenuItemLookSet.kind, payload: { itemId: root, look: null, was: ring } }]);
  });

  it('needs an item still on the list, and colours as #rrggbb', () => {
    expect(decide([], { kind: 'set menu item look', body: { itemId: root, look: ring } })).toRefuse('unknown item');
    expect(decide([...rootOnSite, { kind: ItemDeactivated.kind, payload: { itemId: root } }], { kind: 'set menu item look', body: { itemId: root, look: ring } })).toRefuse(ItemDeactivated.kind);
    const { schema } = feature.commands['set menu item look'].command;
    expect(schema.safeParse({ itemId: root, look: { shape: 'ring', colours: ['#E9DCC3'] } }).success).toBe(false);
    expect(schema.safeParse({ itemId: root, look: { shape: 'ring', colours: [] } }).success).toBe(false);
  });
});

describe('menu-catalogue: a cabinet place', () => {
  it("an ingredient listing's tray is placed, moved with where it was, and taken out; the same place again changes nothing", () => {
    expect(decide(rootOnSite, { kind: 'set cabinet place', body: { itemId: root, listingId: root, place: third } })).toAccept([placed]);
    expect(decide([...rootOnSite, placed], { kind: 'set cabinet place', body: { itemId: root, listingId: root, place: third } })).toAccept([]);
    const fifth = { cabinet: 1, trayPosition: 5 };
    expect(decide([...rootOnSite, placed], { kind: 'set cabinet place', body: { itemId: root, listingId: root, place: fifth } })).toAccept([{ kind: CabinetPlaceSet.kind, payload: { itemId: root, listingId: root, place: fifth, was: third } }]);
    expect(decide([...rootOnSite, placed], { kind: 'set cabinet place', body: { itemId: root, listingId: root, place: null } })).toAccept([{ kind: CabinetPlaceSet.kind, payload: { itemId: root, listingId: root, place: null, was: third } }]);
  });

  it('only an ingredient listing the item has takes a place', () => {
    const teaOnSale = [created(tea, 'Thai Milk Tea'), onSale(tea, { section: 'drink', unitPrice: 700 }, STATIONS)];
    expect(decide(teaOnSale, { kind: 'set cabinet place', body: { itemId: tea, listingId: tea, place: third } })).toRefuse('not an ingredient listing', { section: 'drink' });
    expect(decide(rootOnSite, { kind: 'set cabinet place', body: { itemId: root, listingId: tea, place: third } })).toRefuse('unknown listing');
    expect(decide([], { kind: 'set cabinet place', body: { itemId: root, listingId: root, place: third } })).toRefuse('unknown item');
  });

  it('a listing set again keeps its tray where it is, and setting it as it stands changes nothing', () => {
    const repriced = onSale(root, { ...byPortion, sold: { ...byPortion.sold, price: 400 } }, SITE);
    expect(rebuild(menuItems, stream([...rootOnSite, placed, repriced])).get(root)?.listings[0]).toMatchObject({ cabinetPlace: third, price: { sold: { price: 400 } } });
    expect(decide([...rootOnSite, placed], { kind: 'set listing', body: { itemId: root, listingId: root, price: byPortion, position: 1, orderSources: SITE, optionGroups: [] } })).toAccept([]);
  });
});

describe('the ordering site menu', () => {
  const sweetnessSet = {
    kind: OptionGroupSet.kind,
    payload: { optionGroupId: sweetness, name: 'Sweetness', nameMs: null, nameZh: null, min: 1, max: 1, mostOfOne: 1, defaultOption: null, shownAs: 'chips', onlyWith: null, options: [{ optionId: '0192a1b2-0000-7000-8000-0000000018d2', name: 'Normal', nameMs: null, nameZh: null, price: 0, usesItem: null }] },
  };
  const site = (events: readonly object[]) => rebuild(orderingSiteMenu, stream(events)).get(GROUP_ROW);

  it("holds each item still offered with its listings on the ordering site, its look and tray, each category's names, the option groups and each outlet's sold-out items; never a code or a cost", () => {
    const row = site([
      sweetnessSet,
      ...rootOnSite,
      { kind: ItemLocalNamesSet.kind, payload: { itemId: root, nameMs: 'Akar Teratai', nameZh: '莲藕' } },
      { kind: MenuItemLookSet.kind, payload: { itemId: root, look: ring, was: null } },
      placed,
      { kind: CategoryLocalNamesSet.kind, payload: { category: 'Vegetables & Mushrooms', nameMs: 'Sayur & Cendawan', nameZh: '蔬菜菌菇', was: null } },
      created(tea, 'Thai Milk Tea'),
      onSale(tea, { section: 'drink', unitPrice: 700 }, [...STATIONS, 'ordering site'], [sweetness]),
      { kind: PriceOrTariffChanged.kind, payload: { itemId: tea, price: { section: 'drink', unitPrice: 750 }, was: { section: 'drink', unitPrice: 700 } } },
      created(rice, 'White rice'),
      onSale(rice, { section: 'add-on', unitPrice: 150 }, STATIONS),
      { kind: ItemMarkedSoldOut.kind, payload: { itemId: root }, outlet },
    ]);
    expect(row?.menuItems).toEqual([
      { itemId: root, name: 'Lotus Root', nameMs: 'Akar Teratai', nameZh: '莲藕', category: 'Vegetables & Mushrooms', pieceGrams: null, image: null, look: ring, listings: [{ listingId: root, price: byPortion, position: 1, optionGroups: [], cabinetPlace: third }] },
      { itemId: tea, name: 'Thai Milk Tea', nameMs: null, nameZh: null, category: null, pieceGrams: null, image: null, look: null, listings: [{ listingId: tea, price: { section: 'drink', unitPrice: 750 }, position: 1, optionGroups: [sweetness], cabinetPlace: null }] },
      { itemId: rice, name: 'White rice', nameMs: null, nameZh: null, category: null, pieceGrams: null, image: null, look: null, listings: [] },
    ]);
    expect(row?.categories).toEqual([{ category: 'Vegetables & Mushrooms', nameMs: 'Sayur & Cendawan', nameZh: '蔬菜菌菇' }]);
    expect(row?.optionGroups.map((group) => group.optionGroupId)).toEqual([sweetness]);
    expect(row?.soldOut).toEqual([{ outletId: outlet.outletId, items: [root] }]);
  });

  it('drops an item taken off the list, a listing taken off the site, a category whose names are cleared and an outlet with nothing sold out', () => {
    const row = site([
      ...rootOnSite,
      created(tea, 'Thai Milk Tea'),
      onSale(tea, { section: 'drink', unitPrice: 700 }, [...STATIONS, 'ordering site']),
      onSale(tea, { section: 'drink', unitPrice: 700 }, STATIONS),
      { kind: CategoryLocalNamesSet.kind, payload: { category: 'Vegetables & Mushrooms', nameMs: 'Sayur', nameZh: null, was: null } },
      { kind: CategoryLocalNamesSet.kind, payload: { category: 'Vegetables & Mushrooms', nameMs: null, nameZh: null, was: { nameMs: 'Sayur', nameZh: null } } },
      { kind: ItemMarkedSoldOut.kind, payload: { itemId: root }, outlet },
      { kind: ItemMarkedAvailable.kind, payload: { itemId: root }, outlet },
      { kind: ItemDeactivated.kind, payload: { itemId: root } },
    ]);
    expect(row).toEqual({ menuItems: [{ itemId: tea, name: 'Thai Milk Tea', nameMs: null, nameZh: null, category: null, pieceGrams: null, image: null, look: null, listings: [] }], categories: [], optionGroups: [], soldOut: [] });
  });
});
