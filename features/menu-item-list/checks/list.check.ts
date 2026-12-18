import type { StationId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const kiosk = { kind: 'device', stationId: 'u1' as StationId } as const;
const item = '0192a1b2-0000-7000-8000-0000000017e1';

/**
 * Only the actor refusal is checked here: a station is not allowed to change
 * the menu item list. The recipes prove each command and refusal.
 */
export const listChecks = defineChecks(feature, (check) => [
  check('a station is not allowed to change the menu item list; the lists show', { writes: true }, async (t) => {
    t.expect((await t.run('set menu item', { name: 'Kiosk soup' }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('set item local names', { itemId: item, nameMs: null, nameZh: null }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('set menu item source ids', { itemId: item, feedme: 'FM-1' }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('deactivate menu item', { itemId: item }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('set category local names', { category: 'Soups', nameMs: null, nameZh: null }, kiosk)).outcome).toBe('not allowed');
    t.expect(Array.isArray(await t.show('menu-item-list'))).toBe(true);
    t.expect(Array.isArray(await t.show('item-codes'))).toBe(true);
    t.expect(Array.isArray(await t.show('menu-item-source-ids'))).toBe(true);
    t.expect(Array.isArray(await t.show('menu-categories'))).toBe(true);
  }),
]);
