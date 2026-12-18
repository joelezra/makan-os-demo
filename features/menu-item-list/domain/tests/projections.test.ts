import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { GROUP_ROW, rebuild } from '@makan/contracts';
import { fixtureStream, given, projectionContract } from '@makan/contracts/testing';
import { ItemCreated, feature, menuCategories } from '../index.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const soup = '0192a1b2-0000-7000-8000-000000000101';
const tea = '0192a1b2-0000-7000-8000-000000000102';

describe('menu-item-list projections', () => {
  const stream = fixtureStream(feature, groupId, [
    { kind: 'item created', payload: { itemId: soup, name: 'Mala soup', code: 'S1', category: 'Soups', pieceGrams: null } },
    { kind: 'item created', payload: { itemId: tea, name: 'Thai milk tea', code: 'D2', category: null, pieceGrams: null } },
    { kind: 'item updated', payload: { itemId: soup, name: 'Mala soup', code: 's1', category: 'Soups', pieceGrams: null } },
    { kind: 'item local names set', payload: { itemId: soup, nameMs: 'Sup mala', nameZh: null } },
    { kind: 'category local names set', payload: { category: 'Soups', nameMs: 'Sup', nameZh: '汤', was: null } },
    { kind: 'menu item source ids set', payload: { itemId: soup, system: 'feedme', sourceId: 'FM-1', was: null } },
    { kind: 'menu item source ids set', payload: { itemId: soup, system: 'feedme', sourceId: null, was: 'FM-1' } },
    { kind: 'menu item source ids set', payload: { itemId: tea, system: 'feedme', sourceId: 'FM-1', was: null } },
    { kind: 'item deactivated', payload: { itemId: tea } },
  ]);
  for (const projection of feature.projections) {
    it(`${projection.name}: incremental equals rebuilt`, () => {
      projectionContract(projection, stream);
    });
  }
});

describe('older item events', () => {
  it('reads a version 2 item created from the POS menu with its listing dropped', () => {
    const upcast = ItemCreated.upcast[2]?.({ itemId: soup, name: 'Mala soup', position: 1, price: { section: 'drink', unitPrice: 500 }, code: 'S1', category: null, pieceGrams: null });
    expect(upcast).toEqual({ itemId: soup, name: 'Mala soup', code: 'S1', category: null, pieceGrams: null });
  });
});

describe('category local names', () => {
  const owner = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' }, at: '2026-12-04T09:00:00+08:00' } as const;
  const decide = (events: readonly object[], body: object) => given(feature, groupId).events(events as never).when({ kind: 'set category local names', body }, owner);
  const soupMade = { kind: 'item created', payload: { itemId: soup, name: 'Mala soup', code: 'S1', category: 'Soups', pieceGrams: null } };
  const named = { kind: 'category local names set', payload: { category: 'Soups', nameMs: 'Sup', nameZh: '汤', was: null } };

  it('names a category an item holds, with the names they replace; the same names again change nothing', () => {
    expect(decide([soupMade], { category: 'Soups', nameMs: 'Sup', nameZh: '汤' })).toAccept([named]);
    expect(decide([soupMade, named], { category: 'Soups', nameMs: 'Sup', nameZh: '汤' })).toAccept([]);
    expect(decide([soupMade, named], { category: 'Soups', nameMs: 'Sup', nameZh: null })).toAccept([{ kind: 'category local names set', payload: { category: 'Soups', nameMs: 'Sup', nameZh: null, was: { nameMs: 'Sup', nameZh: '汤' } } }]);
  });

  it('refuses a name for a category no item still on the list holds, but always clears one', () => {
    expect(decide([soupMade], { category: 'soups', nameMs: 'Sup', nameZh: null })).toRefuse('unknown category');
    const gone = [soupMade, named, { kind: 'item deactivated', payload: { itemId: soup } }];
    expect(decide(gone, { category: 'Soups', nameMs: 'Sup', nameZh: null })).toRefuse('unknown category');
    expect(decide(gone, { category: 'Soups', nameMs: null, nameZh: null })).toAccept([{ kind: 'category local names set', payload: { category: 'Soups', nameMs: null, nameZh: null, was: { nameMs: 'Sup', nameZh: '汤' } } }]);
    expect(rebuild(menuCategories, fixtureStream(feature, groupId, [...gone, { kind: 'category local names set', payload: { category: 'Soups', nameMs: null, nameZh: null, was: { nameMs: 'Sup', nameZh: '汤' } } }] as never)).get(GROUP_ROW)).toEqual({ categories: [] });
  });

  it('moves an item to its new category', () => {
    const moved = { kind: 'item updated', payload: { itemId: soup, name: 'Mala soup', code: 'S1', category: 'Bowls', pieceGrams: null } };
    expect(rebuild(menuCategories, fixtureStream(feature, groupId, [soupMade, named, moved] as never)).get(GROUP_ROW)).toEqual({ categories: [{ category: 'Soups', nameMs: 'Sup', nameZh: '汤', menuItemIds: [] }, { category: 'Bowls', nameMs: null, nameZh: null, menuItemIds: [soup] }] });
  });
});
