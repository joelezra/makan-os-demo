import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { ItemCreated, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { ListingSet, PriceOrTariffChanged, feature } from '../index.ts';

/** Whether a soup (a base) offers a spice level: the manager's setting per soup, always said explicitly; a stored soup that never said offers none (explicit config, no silent default). */
const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const soup = '0192a1b2-0000-7000-8000-0000000017a1';
const manager = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' }, at: '2026-11-06T09:00:00+08:00' };
const decide = (events: readonly object[], command: { kind: string; body: unknown; commandId?: string }) => given(feature, groupId, menuItemList).events(events as never).when(command, manager);

const STATIONS = ['unattended', 'cashier'];
const tariff = { section: 'base', senPer100g: 700, fixedAmount: 0 } as const;
const onTheList = { kind: ItemCreated.kind, payload: { itemId: soup, name: 'Collagen soup', code: null, category: null, pieceGrams: null } };
const ownListing = (price: object) => ({ listingId: soup, price, position: 1, orderSources: STATIONS, optionGroups: [] });
/** A soup as it was created before the setting existed: its price says nothing about spice. */
const before = { kind: ListingSet.kind, payload: { itemId: soup, ...ownListing(tariff) } };
const set = (spice: boolean) => ({ kind: 'set listing', body: { itemId: soup, price: { ...tariff, spice }, position: 1, orderSources: STATIONS, optionGroups: [] } });
const repriced = (price: object, was: object) => ({ kind: PriceOrTariffChanged.kind, payload: { itemId: soup, price, was } });

describe('menu-catalogue decider: a soup offers a spice level, or not', () => {
  it('a soup on the menu item list goes on sale saying whether it offers a spice level', () => {
    expect(decide([onTheList], set(false))).toAccept([{ kind: ListingSet.kind, payload: { itemId: soup, ...ownListing({ ...tariff, spice: false }) } }]);
  });

  it('a soup with no spice choice is refused, new or changed: the manager always says', () => {
    const unsaid = { kind: 'set listing', body: { itemId: soup, price: tariff, position: 1, orderSources: STATIONS, optionGroups: [] } };
    expect(decide([onTheList], unsaid)).toRefuse('spice not set');
    expect(decide([onTheList, before], unsaid)).toRefuse('spice not set');
  });

  it('a stored soup that never said gets the choice recorded, either way, with what it replaced', () => {
    expect(decide([onTheList, before], set(false))).toAccept([repriced({ ...tariff, spice: false }, tariff)]);
    expect(decide([onTheList, before], set(true))).toAccept([repriced({ ...tariff, spice: true }, tariff)]);
  });

  it('switching it off is recorded with what it replaced, and switching it back on likewise', () => {
    const on = repriced({ ...tariff, spice: true }, tariff);
    const off = repriced({ ...tariff, spice: false }, { ...tariff, spice: true });
    expect(decide([onTheList, before, on], set(false))).toAccept([off]);
    expect(decide([onTheList, before, on, off], set(false))).toAccept([]);
    expect(decide([onTheList, before, on, off], set(true))).toAccept([repriced({ ...tariff, spice: true }, { ...tariff, spice: false })]);
  });
});

describe("menu-catalogue decider: every customer sees a base's price per 50 g", () => {
  it('a base whose price per 100 g does not halve to a whole sen is refused, so no customer sees a price per 100 g', () => {
    const odd = { kind: 'set listing', body: { itemId: soup, price: { ...tariff, senPer100g: 385, spice: true }, position: 1, orderSources: STATIONS, optionGroups: [] } };
    expect(decide([onTheList], odd)).toRefuse('tariff not whole per 50 g', { senPer100g: 385 });
    expect(decide([onTheList, before], odd)).toRefuse('tariff not whole per 50 g', { senPer100g: 385 });
  });

  it('RM7.00 per 100 g, RM3.50 per 50 g, goes on sale', () => {
    expect(decide([onTheList], set(true))).toAccept([{ kind: ListingSet.kind, payload: { itemId: soup, ...ownListing({ ...tariff, spice: true }) } }]);
  });
});
