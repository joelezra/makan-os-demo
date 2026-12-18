import type { StationId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const kiosk = { kind: 'device', stationId: 'u1' as StationId } as const;
const item = '0192a1b2-0000-7000-8000-0000000017e1';
const nowhere = '0192a1b2-0000-7000-8000-0000000019e1';

/**
 * Only the actor refusal is checked here: a station is not allowed to change
 * the menu, which holds by the declaration (actor kinds). A kitchen display
 * may mark an item sold out or available, so kitchen-display's mark-sold-out
 * recipe proves which station may; here those two meet an outlet the group
 * does not have. The setUpTheMenu recipe proves putting items on sale,
 * changing them and taking them off.
 */
export const menuChecks = defineChecks(feature, (check) => [
  check('a station is not allowed to picture, cost, list, give a look to, place in a cabinet, or take a listing off a menu item, or make an option group; marking sold out at an unknown outlet is refused; the menu shows', { writes: true }, async (t) => {
    const price = { section: 'add-on', unitPrice: 180 } as const;
    t.expect((await t.run('set item image', { itemId: item, image: null }, kiosk)).outcome).toBe('not allowed');
    t.expect(await t.run('mark item sold out', { outletId: nowhere, itemId: item })).toBeRefused('unknown outlet');
    t.expect(await t.run('mark item available', { outletId: nowhere, itemId: item })).toBeRefused('unknown outlet');
    t.expect((await t.run('set item cost', { itemId: item, cost: { per: 'unit', sen: 120 }, appliesFrom: '2026-12-04' }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('set listing', { itemId: item, price, position: 1, orderSources: ['unattended', 'cashier'], optionGroups: [] }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('remove listing', { itemId: item, listingId: item }, kiosk)).outcome).toBe('not allowed');
    const sweetness = { name: 'Sweetness', nameMs: null, nameZh: null, min: 1, max: 1, mostOfOne: 1, defaultOption: null, shownAs: 'chips' as const, options: [{ name: 'Normal', nameMs: null, nameZh: null, price: 0, usesItem: null }] };
    t.expect((await t.run('set option group', sweetness, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('set menu item look', { itemId: item, look: null }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('set cabinet place', { itemId: item, listingId: item, place: { cabinet: 1, trayPosition: 1 } }, kiosk)).outcome).toBe('not allowed');
    t.expect(Array.isArray(await t.show('menu-items'))).toBe(true);
    t.expect(Array.isArray(await t.show('base-tariffs'))).toBe(true);
    t.expect(Array.isArray(await t.show('sold-out-items'))).toBe(true);
    t.expect(Array.isArray(await t.show('item-costs'))).toBe(true);
    t.expect(Array.isArray(await t.show('option-groups'))).toBe(true);
    t.expect(Array.isArray(await t.show('ordering-site-menu'))).toBe(true);
  }),
]);
