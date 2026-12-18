import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { CommandId, recordIdOf } from '@makan/contracts';
import { given } from '@makan/contracts/testing';
import { OutletSet, feature as org } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { MOST_IMPORT_ROWS } from '../setup.values.ts';

/**
 * The set-up rules decision D-050 adds or proves (PR 287's second logic
 * round): a change keeps a source id it does not name, an outlet's ended
 * location can be replaced, names and ids are judged folded, every rule a
 * deletion would otherwise leave green, and the review's three claims.
 */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const staff = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2026-11-23T10:00:00+08:00' };
const ops = { actor: { kind: 'system', process: 'ops' }, at: '2026-11-23T10:00:00+08:00' };

const beef = '0192a1b2-0000-7000-8000-00000000c101';
const soup = '0192a1b2-0000-7000-8000-00000000c104';
const ahSeng = '0192a1b2-0000-7000-8000-00000000c201';
const greens = '0192a1b2-0000-7000-8000-00000000c202';
const trx = '0192a1b2-0000-7000-8000-00000000c0d1';
const pavilion = '0192a1b2-0000-7000-8000-00000000c0d2';
const trxLocation = '0192a1b2-0000-7000-8000-00000000c002';
const pavilionLocation = '0192a1b2-0000-7000-8000-00000000c003';

const beefFacts = { name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: true, sourceIds: { autocount: 'BEEF-SL' } };
const beefAdded = { kind: 'stock item added', payload: { stockItemId: beef, code: '119', ...beefFacts } };
const beefInBoth = { kind: 'stock item added', payload: { stockItemId: beef, code: '119', ...beefFacts, sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' } } };
const soupFacts = { name: 'Soup base', baseUnit: 'piece', category: 'soup-base', packSizes: [{ name: 'box', baseUnits: 12 }, { name: 'carton', baseUnits: 24 }], lotTracked: false, sourceIds: {} };
const soupAdded = { kind: 'stock item added', payload: { stockItemId: soup, code: 'SB1', ...soupFacts } };
const ahSengAdded = { kind: 'supplier added', payload: { supplierId: ahSeng, code: 'AS01', name: 'Ah Seng Meat Supply', sourceIds: { autocount: '400-A001', storentrack: 'NG/S-0001' } } };
const greensAdded = { kind: 'supplier added', payload: { supplierId: greens, code: 'FG01', name: 'Fresh Greens', sourceIds: {} } };
const outlets = [
  { kind: OutletSet.kind, payload: { outletId: trx, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 4 } },
  { kind: OutletSet.kind, payload: { outletId: pavilion, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'Pavilion', reportingHour: 4 } },
];
const trxAdded = { kind: 'stock location added', payload: { stockLocationId: trxLocation, place: { kind: 'outlet', outletId: trx }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } };
const pavilionAdded = { kind: 'stock location added', payload: { stockLocationId: pavilionLocation, place: { kind: 'outlet', outletId: pavilion }, name: 'KM Pavilion', address: 'Pavilion, Kuala Lumpur' } };

/** An event of this kind whose payload holds at least these fields (`was` by its own fields too). */
const ev = (kind: string, payload: Record<string, unknown> = {}) => ({ kind, payload: expect.objectContaining('was' in payload ? { ...payload, was: expect.objectContaining(payload.was as object) } : payload) as unknown });
const changeBeef = (body: Record<string, unknown>) => ({ kind: 'change stock item', body: { stockItemId: beef, ...beefFacts, sourceIds: undefined, ...body } });
const newRow = { baseUnit: 'gram', category: 'self-serve-counter' };
const importing = (items: readonly object[], suppliers: readonly object[] = [], sourceSystem = 'autocount') => ({ kind: 'import stock lists', body: { sourceSystem, items, suppliers } });

describe('a change keeps a source id it does not name (decision D-050)', () => {
  it('a change naming neither system keeps both', () => {
    expect(given(feature, groupId).events([beefInBoth]).when(changeBeef({ name: 'Beef slices, thin' }), staff)).toAccept([
      ev('stock item changed', { name: 'Beef slices, thin', sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' } }),
    ]);
    expect(given(feature, groupId).events([ahSengAdded]).when({ kind: 'change supplier', body: { supplierId: ahSeng, name: 'Ah Seng Sdn Bhd' } }, staff)).toAccept([
      ev('supplier changed', { name: 'Ah Seng Sdn Bhd', sourceIds: { autocount: '400-A001', storentrack: 'NG/S-0001' } }),
    ]);
  });

  it('null clears one system and keeps the other; an id sets one', () => {
    expect(given(feature, groupId).events([beefInBoth]).when(changeBeef({ sourceIds: { storentrack: null } }), staff)).toAccept([
      ev('stock item changed', { sourceIds: { autocount: 'BEEF-SL' }, was: { sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' } } }),
    ]);
    expect(given(feature, groupId).events([beefInBoth]).when(changeBeef({ sourceIds: { autocount: 'BEEF-SL-2' } }), staff)).toAccept([
      ev('stock item changed', { sourceIds: { autocount: 'BEEF-SL-2', storentrack: 'NG/FB-P0014' } }),
    ]);
    expect(given(feature, groupId).events([ahSengAdded]).when({ kind: 'change supplier', body: { supplierId: ahSeng, name: 'Ah Seng Meat Supply', sourceIds: { autocount: null } } }, staff)).toAccept([
      ev('supplier changed', { sourceIds: { storentrack: 'NG/S-0001' } }),
    ]);
  });

  it('the stale form: the owner opens beef, an import then sets its Store N Track id, the owner saves a new name: the imported id stays', () => {
    const imported = { kind: 'stock item changed', payload: { stockItemId: beef, ...beefFacts, sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' }, was: beefFacts } };
    // The form opened with no Store N Track id and the owner left that box alone, so it names only what was touched: nothing.
    expect(given(feature, groupId).events([beefAdded, imported]).when(changeBeef({ name: 'Beef slices, thin', sourceIds: {} }), staff)).toAccept([
      ev('stock item changed', { name: 'Beef slices, thin', sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' } }),
    ]);
  });

  it('a kept id is no new claim: a change keeping it is not refused, and clearing every id leaves none', () => {
    expect(given(feature, groupId).events([beefInBoth]).when(changeBeef({ sourceIds: { autocount: null, storentrack: null } }), staff)).toAccept([ev('stock item changed', { sourceIds: {} })]);
  });
});

describe("an outlet whose stock location was ended may be given a new one (decision D-050)", () => {
  it('add, end, add again', () => {
    const ended = { kind: 'stock location ended', payload: { stockLocationId: trxLocation } };
    expect(given(feature, groupId, org).events([...outlets, trxAdded, ended]).when({ kind: 'add outlet stock location', body: { outletId: trx, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } }, staff)).toAccept([
      ev('stock location added', { name: 'KM TRX', place: { kind: 'outlet', outletId: trx } }),
    ]);
    expect(given(feature, groupId, org).events([...outlets, trxAdded]).when({ kind: 'add outlet stock location', body: { outletId: trx, name: 'KM TRX 2', address: 'TRX, Kuala Lumpur' } }, staff)).toRefuse('outlet has a stock location', { stockLocationId: trxLocation });
  });
});

describe('names and source ids are judged folded: composed form, case folded (decision D-050)', () => {
  it('an e-acute typed composed and one typed decomposed are one name', () => {
    const cafe = { kind: 'stock item added', payload: { stockItemId: beef, code: '119', ...beefFacts, name: 'Café latte' } };
    expect(given(feature, groupId).events([cafe]).when({ kind: 'add stock item', body: { code: '120', name: 'Café latte', ...newRow } }, staff)).toRefuse('stock item name taken', { name: 'Café latte' });
  });

  it('a final sigma is a sigma', () => {
    const greek = { kind: 'supplier added', payload: { supplierId: ahSeng, code: 'GR01', name: 'σοφός', sourceIds: {} } };
    expect(given(feature, groupId).events([greek]).when({ kind: 'add supplier', body: { code: 'GR02', name: 'σοφόσ' } }, staff)).toRefuse('supplier name taken', { name: 'σοφόσ' });
  });

  it('a source id is judged folded too, in the decider and in an import', () => {
    const cafe = { ...beefAdded, payload: { ...beefAdded.payload, sourceIds: { storentrack: 'CAFÉ-1' } } };
    expect(given(feature, groupId).events([cafe]).when({ kind: 'add stock item', body: { code: '120', name: 'Lamb slices', ...newRow, sourceIds: { storentrack: 'café-1' } } }, staff)).toRefuse('source id taken', { 'sourceId.system': 'storentrack', 'sourceId.id': 'café-1' });
    expect(given(feature, groupId).events([cafe]).when(importing([{ code: '120', name: 'Lamb slices', ...newRow, sourceId: 'café-1' }], [], 'storentrack'), ops)).toRefuse('rows refused', {
      'items.2.code': '120',
      'items.2.reason': 'source id taken',
      'items.2.value': 'café-1',
    });
  });
});

describe('each rule holds a test that fails without it', () => {
  it('name taken, on an import row: an item and a supplier', () => {
    expect(given(feature, groupId).events([beefAdded]).when(importing([{ code: '120', name: 'BEEF  slices', ...newRow }]), ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'name taken', 'items.2.value': 'BEEF  slices' });
    expect(given(feature, groupId).events([ahSengAdded]).when(importing([], [{ code: 'AS02', name: 'ah seng meat supply' }]), ops)).toRefuse('rows refused', { 'suppliers.2.code': 'AS02', 'suppliers.2.reason': 'name taken', 'suppliers.2.value': 'ah seng meat supply' });
  });

  it('name taken, on a change: a stock item, a supplier and a stock location', () => {
    expect(given(feature, groupId).events([beefAdded, soupAdded]).when({ kind: 'change stock item', body: { stockItemId: soup, ...soupFacts, name: 'beef SLICES' } }, staff)).toRefuse('stock item name taken', { name: 'beef SLICES' });
    expect(given(feature, groupId).events([ahSengAdded, greensAdded]).when({ kind: 'change supplier', body: { supplierId: greens, name: 'AH SENG meat supply' } }, staff)).toRefuse('supplier name taken', { name: 'AH SENG meat supply' });
    expect(given(feature, groupId, org).events([...outlets, trxAdded, pavilionAdded]).when({ kind: 'change stock location', body: { stockLocationId: pavilionLocation, name: 'km trx', address: 'Pavilion, Kuala Lumpur' } }, staff)).toRefuse('stock location name taken', { name: 'km trx' });
  });

  it('an import row: an unreadable code, no base unit, no stock category', () => {
    expect(given(feature, groupId).events([]).when(importing([{ code: 'NG/1', name: 'Lamb slices', ...newRow }]), ops)).toRefuse('rows refused', { 'items.2.reason': 'unreadable code', 'items.2.value': 'NG/1' });
    expect(given(feature, groupId).events([]).when(importing([], [{ code: 'AS 01', name: 'Ah Seng' }]), ops)).toRefuse('rows refused', { 'suppliers.2.reason': 'unreadable code', 'suppliers.2.value': 'AS 01' });
    expect(given(feature, groupId).events([]).when(importing([{ code: '120', name: 'Lamb slices', category: 'self-serve-counter' }]), ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'no base unit' });
    expect(given(feature, groupId).events([]).when(importing([{ code: '120', name: 'Lamb slices', baseUnit: 'gram' }]), ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'no stock category' });
  });

  it('an import row: unreadable pack sizes, too many, one too big', () => {
    const packs = (packSizes: string) => importing([{ code: '120', name: 'Lamb slices', ...newRow, packSizes }]);
    expect(given(feature, groupId).events([]).when(packs('carton 10000'), ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'unreadable pack sizes', 'items.2.value': 'carton 10000' });
    const eleven = Array.from({ length: 11 }, (_, i) => `pack ${String(i)} = ${String(i + 1)}`).join('; ');
    expect(given(feature, groupId).events([]).when(packs(eleven), ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'too many pack sizes', 'items.2.value': eleven });
    expect(given(feature, groupId).events([]).when(packs('container = 10000001'), ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'pack size too big', 'items.2.value': 'container = 10000001' });
  });

  it('an import row: an unreadable source id, too long or with a hidden character', () => {
    const long = 'A'.repeat(31);
    expect(given(feature, groupId).events([]).when(importing([{ code: '120', name: 'Lamb slices', ...newRow, sourceId: long }]), ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'unreadable source id', 'items.2.value': long });
    expect(given(feature, groupId).events([]).when(importing([], [{ code: 'AS01', name: 'Ah Seng', sourceId: '400​A001' }]), ops)).toRefuse('rows refused', { 'suppliers.2.code': 'AS01', 'suppliers.2.reason': 'unreadable source id', 'suppliers.2.value': '400​A001' });
  });

  it('an import row: a name or a pack name with a hidden character is unreadable', () => {
    const hiddenName = 'Lamb\u200bslices';
    expect(given(feature, groupId).events([]).when(importing([{ code: '120', name: hiddenName, ...newRow }]), ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'unreadable name', 'items.2.value': hiddenName });
    expect(given(feature, groupId).events([]).when(importing([], [{ code: 'AS01', name: 'Ah\u00a0Seng\u202e' }]), ops)).toRefuse('rows refused', { 'suppliers.2.code': 'AS01', 'suppliers.2.reason': 'unreadable name', 'suppliers.2.value': 'Ah\u00a0Seng\u202e' });
    expect(given(feature, groupId).events([]).when(importing([{ code: '120', name: 'Lamb slices', ...newRow, packSizes: 'car\u200dton = 24' }]), ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'unreadable pack sizes', 'items.2.value': 'car\u200dton = 24' });
  });

  it('a stock category named twice: by its key, or by its name folded', () => {
    const set = (categories: readonly object[]) => given(feature, groupId).events([]).when({ kind: 'set stock categories', body: { categories } }, staff);
    expect(set([{ category: 'other', name: 'Other', weighed: false }, { category: 'other', name: 'Misc', weighed: false }])).toRefuse('stock category named twice', { category: 'other' });
    expect(set([{ category: 'other', name: 'Other', weighed: false }, { category: 'misc', name: 'OTHER', weighed: false }])).toRefuse('stock category named twice', { category: 'misc' });
  });
});

describe('an import row says whether an item asks for lots', () => {
  it('yes or no, true or false, case aside; blank is no on a new row and keeps a known one; anything else is unreadable', () => {
    expect(given(feature, groupId).events([]).when(importing([{ code: '120', name: 'Lamb slices', ...newRow, lotTracked: 'Yes' }, { code: '121', name: 'Pork belly', ...newRow }, { code: '122', name: 'Fish balls', ...newRow, lotTracked: false }]), ops)).toAccept([
      ev('stock item added', { code: '120', lotTracked: true }),
      ev('stock item added', { code: '121', lotTracked: false }),
      ev('stock item added', { code: '122', lotTracked: false }),
      ev('stock lists imported', { sourceSystem: 'autocount' }),
    ]);
    expect(given(feature, groupId).events([beefAdded]).when(importing([{ code: '119', name: 'Beef slices, thin' }]), ops)).toAccept([ev('stock item changed', { name: 'Beef slices, thin', lotTracked: true }), ev('stock lists imported')]);
    expect(given(feature, groupId).events([beefAdded]).when(importing([{ code: '119', lotTracked: 'NO' }]), ops)).toAccept([ev('stock item changed', { lotTracked: false, was: { lotTracked: true } }), ev('stock lists imported')]);
    expect(given(feature, groupId).events([]).when(importing([{ code: '120', name: 'Lamb slices', ...newRow, lotTracked: 'sometimes' }]), ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'unreadable lot tracking', 'items.2.value': 'sometimes' });
  });
});

describe("the review's claims (decision D-050 pick 8)", () => {
  const importId = CommandId.parse('0192a1b2-0000-7000-8000-00000000f001');

  it('a: an add whose command id is the id an import gave a record is refused, never written over it', () => {
    const minted = recordIdOf(importId, 1);
    const imported = { ...beefAdded, payload: { ...beefAdded.payload, stockItemId: minted } };
    expect(given(feature, groupId).events([imported]).when({ kind: 'add stock item', body: { code: '120', name: 'Lamb slices', ...newRow }, commandId: minted }, staff)).toRefuse('stock item id taken');
    const mintedSupplier = recordIdOf(importId, 1 + MOST_IMPORT_ROWS);
    const importedSupplier = { ...greensAdded, payload: { ...greensAdded.payload, supplierId: mintedSupplier } };
    expect(given(feature, groupId).events([importedSupplier]).when({ kind: 'add supplier', body: { code: 'KI01', name: 'Kedai Ikan' }, commandId: mintedSupplier }, staff)).toRefuse('supplier id taken');
  });

  it('b: the same packs in another order are still the old packs for a new unit', () => {
    expect(given(feature, groupId).events([soupAdded]).when({ kind: 'change stock item', body: { stockItemId: soup, ...soupFacts, baseUnit: 'millilitre', packSizes: [{ name: 'carton', baseUnits: 24 }, { name: 'box', baseUnits: 12 }] } }, staff)).toRefuse('pack sizes needed for new unit', { baseUnit: 'millilitre' });
    expect(given(feature, groupId).events([soupAdded]).when(importing([{ code: 'SB1', baseUnit: 'millilitre', packSizes: 'carton = 24; box = 12' }]), ops)).toRefuse('rows refused', { 'items.2.code': 'SB1', 'items.2.reason': 'pack sizes needed for new unit', 'items.2.value': 'millilitre' });
  });

  it("c: a row refused as code twice does not hide another row's name taken", () => {
    // Line 2 keeps beef's name; line 3 would move it off, but is the code's second row, so it moves nothing; line 4's name is still beef's.
    const body = importing([{ code: '119', lotTracked: 'yes' }, { code: '119', name: 'Beef slices, thin' }, { code: '200', name: 'Beef slices', ...newRow }]);
    expect(given(feature, groupId).events([beefAdded]).when(body, ops)).toRefuse('rows refused', {
      'items.3.code': '119',
      'items.3.reason': 'code twice',
      'items.4.code': '200',
      'items.4.reason': 'name taken',
      'items.4.value': 'Beef slices',
    });
  });
});
