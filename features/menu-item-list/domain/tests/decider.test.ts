import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { feature } from '../index.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const staff = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2026-12-12T10:00:00+08:00' };
const soup = '0192a1b2-0000-7000-8000-000000000101';
const tea = '0192a1b2-0000-7000-8000-000000000102';
const facts = { code: null, category: null, pieceGrams: null };
const created = (itemId: string, name: string, more: object = {}) => ({ kind: 'item created', payload: { itemId, name, ...facts, ...more } });
const sourceSet = (itemId: string, system: string, sourceId: string | null, was: string | null) => ({ kind: 'menu item source ids set', payload: { itemId, system, sourceId, was } });

describe('menu-item-list decider', () => {
  it('adds an item with no listing of its own: the price is the menu\'s', () => {
    const d = given(feature, groupId).events([]).when({ kind: 'set menu item', body: { name: 'Mala soup', code: 'S1' } }, staff);
    expect(d).toAccept([{ kind: 'item created', payload: expect.objectContaining({ name: 'Mala soup', code: 'S1', category: null }) }]);
  });

  it('refuses a PLU code another item holds, case aside', () => {
    const d = given(feature, groupId).events([created(soup, 'Mala soup', { code: 'S1' })]).when({ kind: 'set menu item', body: { name: 'Thai milk tea', code: 's1' } }, staff);
    expect(d).toRefuse('item code taken');
  });

  it('keeps the code, category and piece weight a change leaves out, and emits nothing when nothing changed', () => {
    const d = given(feature, groupId)
      .events([created(soup, 'Mala soup', { code: 'S1', category: 'Soups' })])
      .when({ kind: 'set menu item', body: { itemId: soup, name: 'Mala soup' } }, staff);
    expect(d).toAccept([]);
  });

  it('gives an item its FeedMe and StoreHub ids', () => {
    const d = given(feature, groupId)
      .events([created(soup, 'Mala soup')])
      .when({ kind: 'set menu item source ids', body: { itemId: soup, feedme: 'FM-1', storehub: 'SH-9' } }, staff);
    expect(d).toAccept([
      { kind: 'menu item source ids set', payload: { itemId: soup, system: 'feedme', sourceId: 'FM-1', was: null } },
      { kind: 'menu item source ids set', payload: { itemId: soup, system: 'storehub', sourceId: 'SH-9', was: null } },
    ]);
  });

  it('refuses an id another item holds in that system', () => {
    const d = given(feature, groupId)
      .events([created(soup, 'Mala soup'), created(tea, 'Thai milk tea'), sourceSet(soup, 'feedme', 'FM-1', null)])
      .when({ kind: 'set menu item source ids', body: { itemId: tea, feedme: 'FM-1' } }, staff);
    expect(d).toRefuse('source id taken');
  });

  it('frees a changed id for another item: the old one is cleared first', () => {
    const changed = given(feature, groupId)
      .events([created(soup, 'Mala soup'), sourceSet(soup, 'feedme', 'FM-1', null)])
      .when({ kind: 'set menu item source ids', body: { itemId: soup, feedme: 'FM-2' } }, staff);
    expect(changed).toAccept([
      { kind: 'menu item source ids set', payload: { itemId: soup, system: 'feedme', sourceId: null, was: 'FM-1' } },
      { kind: 'menu item source ids set', payload: { itemId: soup, system: 'feedme', sourceId: 'FM-2', was: null } },
    ]);
    const taken = given(feature, groupId)
      .events([created(soup, 'Mala soup'), created(tea, 'Thai milk tea'), sourceSet(soup, 'feedme', 'FM-1', null), sourceSet(soup, 'feedme', null, 'FM-1'), sourceSet(soup, 'feedme', 'FM-2', null)])
      .when({ kind: 'set menu item source ids', body: { itemId: tea, feedme: 'FM-1' } }, staff);
    expect(taken).toAccept([{ kind: 'menu item source ids set', payload: { itemId: tea, system: 'feedme', sourceId: 'FM-1', was: null } }]);
  });

  it('leaves a system out of the command as it is', () => {
    const d = given(feature, groupId)
      .events([created(soup, 'Mala soup'), sourceSet(soup, 'storehub', 'SH-9', null)])
      .when({ kind: 'set menu item source ids', body: { itemId: soup, feedme: null } }, staff);
    expect(d).toAccept([]);
  });

  it('refuses outside ids on an item taken off the menu', () => {
    const d = given(feature, groupId)
      .events([created(soup, 'Mala soup'), { kind: 'item deactivated', payload: { itemId: soup } }])
      .when({ kind: 'set menu item source ids', body: { itemId: soup, feedme: 'FM-1' } }, staff);
    expect(d).toRefuse('item deactivated');
  });
});
