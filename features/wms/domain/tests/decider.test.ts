import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { OutletSet, feature as org } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { declared } from '../manifest.ts';
import { rowsRefused } from '../setup.ts';

/** The set-up decisions of fnb-pos docs/spec/wms.md 2.1 to 2.3, 2.7 and 2.8. */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const staff = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2026-11-23T10:00:00+08:00' };
const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const ops = { actor: { kind: 'system', process: 'ops' }, at: '2026-11-23T10:00:00+08:00' };

describe('wms decider', () => {
  it('refuses an outlet the group does not have', () => {
    expect(given(feature, groupId).events([]).when({ kind: 'add outlet stock location', body: { outletId: nowhere, name: 'KM TRX', address: 'Lot 1, TRX, Kuala Lumpur' } }, staff)).toRefuse('unknown outlet');
  });

  it('refuses a location, item or supplier the group never added', () => {
    const when = (kind: string, body: object) => given(feature, groupId).events([]).when({ kind, body }, staff);
    expect(when('change stock location', { stockLocationId: nowhere, name: 'Warehouse', address: 'Shah Alam' })).toRefuse('unknown stock location');
    expect(when('end stock location', { stockLocationId: nowhere })).toRefuse('unknown stock location');
    expect(when('change stock item', { stockItemId: nowhere, name: 'Beef slices', baseUnit: 'gram', category: 'other', packSizes: [], lotTracked: false })).toRefuse('unknown stock item');
    expect(when('end stock item', { stockItemId: nowhere })).toRefuse('unknown stock item');
    expect(when('change supplier', { supplierId: nowhere, name: 'Ah Seng' })).toRefuse('unknown supplier');
    expect(when('end supplier', { supplierId: nowhere })).toRefuse('unknown supplier');
  });

  it('refuses an empty stock category list and an empty import', () => {
    expect(given(feature, groupId).events([]).when({ kind: 'set stock categories', body: { categories: [] } }, staff)).toRefuse('no stock categories');
    expect(given(feature, groupId).events([]).when({ kind: 'import stock lists', body: { sourceSystem: 'autocount', items: [], suppliers: [] } }, ops)).toRefuse('nothing to import');
  });

  it('reads an import cell written as a number as its text, and a cell left out as blank', () => {
    const body = declared.commands['import stock lists'].command.schema.parse({ sourceSystem: 'autocount', items: [{ code: 119, name: 'Beef slices', packSizes: '' }], suppliers: [{ code: 400 }] });
    expect(body).toEqual({
      sourceSystem: 'autocount',
      items: [{ code: '119', name: 'Beef slices', baseUnit: null, category: null, packSizes: null, lotTracked: null, sourceId: null }],
      suppliers: [{ code: '400', name: null, sourceId: null }],
    });
  });

  it('says a refused import as typed rows: list, line in the sheet (from 2, under the header), code, reason and the cell that broke the rule', () => {
    expect(
      rowsRefused([
        { list: 'items', row: 2, code: '131', reason: 'unknown base unit', value: 'kilo' },
        { list: 'suppliers', row: 3, code: null, reason: 'no code', value: null },
        { list: 'items', row: 6, code: '', reason: 'no code', value: null },
        { list: 'items', row: 7, code: '134', reason: 'no name', value: '  ' },
      ]),
    ).toEqual({
      outcome: 'refused',
      refusal: 'rows refused',
      detail: { 'items.2.code': '131', 'items.2.reason': 'unknown base unit', 'items.2.value': 'kilo', 'suppliers.3.reason': 'no code', 'items.6.reason': 'no code', 'items.7.code': '134', 'items.7.reason': 'no name' },
    });
    expect(() => rowsRefused([{ list: 'items', row: 2, code: '1', reason: 'too odd' as never, value: null }])).toThrow();
    expect(() => rowsRefused([{ list: 'items', row: 1, code: '1', reason: 'no name', value: null }])).toThrow();
    expect(() =>
      rowsRefused([
        { list: 'items', row: 2, code: '131', reason: 'unknown base unit', value: 'kilo' },
        { list: 'items', row: 2, code: '131', reason: 'no name', value: null },
      ]),
    ).toThrow();
  });

  const beef = '0192a1b2-0000-7000-8000-00000000c101';
  const ahSeng = '0192a1b2-0000-7000-8000-00000000c201';
  const trxLocation = '0192a1b2-0000-7000-8000-00000000c002';
  const trx = '0192a1b2-0000-7000-8000-00000000c0d1';
  const pavilion = '0192a1b2-0000-7000-8000-00000000c0d2';
  const beefAdded = { kind: 'stock item added', payload: { stockItemId: beef, code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: false, sourceIds: { autocount: 'BEEF-SL' } } };
  const beefFacts = { name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: false, sourceIds: { autocount: 'BEEF-SL' } };
  const beefRenamed = { kind: 'stock item changed', payload: { stockItemId: beef, ...beefFacts, name: 'Beef slices, thin', was: beefFacts } };
  const beefEnded = { kind: 'stock item ended', payload: { stockItemId: beef, category: 'self-serve-counter', baseUnit: 'gram' } };
  const ahSengAdded = { kind: 'supplier added', payload: { supplierId: ahSeng, code: 'AS01', name: 'Ah Seng Meat Supply', sourceIds: { autocount: '400-A001' } } };
  const ahSengEnded = { kind: 'supplier ended', payload: { supplierId: ahSeng } };
  const outlets = [
    { kind: OutletSet.kind, payload: { outletId: trx, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 4 } },
    { kind: OutletSet.kind, payload: { outletId: pavilion, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'Pavilion', reportingHour: 4 } },
  ];
  const trxAdded = { kind: 'stock location added', payload: { stockLocationId: trxLocation, place: { kind: 'outlet', outletId: trx }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } };
  /** An event of this kind whose payload holds at least these fields (`was` by its own fields too). */
  const ev = (kind: string, payload: Record<string, unknown> = {}) => ({ kind, payload: expect.objectContaining('was' in payload ? { ...payload, was: expect.objectContaining(payload.was as object) } : payload) as unknown });
  const lamb = { code: '120', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [] };

  describe('a name is taken only while its holder bears it and is not ended', () => {
    it('stock items: a live item bearing the name takes it, case and spacing aside', () => {
      expect(given(feature, groupId).events([beefAdded]).when({ kind: 'add stock item', body: { ...lamb, name: 'beef  SLICES' } }, staff)).toRefuse('stock item name taken', { name: 'beef  SLICES' });
    });
    it('stock items: a name its holder was renamed away from is free', () => {
      expect(given(feature, groupId).events([beefAdded, beefRenamed]).when({ kind: 'add stock item', body: lamb }, staff)).toAccept([ev('stock item added', { code: '120', name: 'Beef slices' })]);
    });
    it("stock items: an ended item's name may be given again", () => {
      expect(given(feature, groupId).events([beefAdded, beefEnded]).when({ kind: 'add stock item', body: lamb }, staff)).toAccept([ev('stock item added', { code: '120', name: 'Beef slices' })]);
    });
    it("suppliers: a live supplier's name is taken; an ended supplier's is free", () => {
      const body = { code: 'AS02', name: 'AH SENG meat supply' };
      expect(given(feature, groupId).events([ahSengAdded]).when({ kind: 'add supplier', body }, staff)).toRefuse('supplier name taken', { name: 'AH SENG meat supply' });
      expect(given(feature, groupId).events([ahSengAdded, ahSengEnded]).when({ kind: 'add supplier', body }, staff)).toAccept([ev('supplier added', { code: 'AS02', name: 'AH SENG meat supply', sourceIds: {} })]);
    });
    it("stock locations: a live location's name is taken; an ended location's is free", () => {
      const body = { outletId: pavilion, name: 'km trx', address: 'Pavilion, Kuala Lumpur' };
      expect(given(feature, groupId, org).events([...outlets, trxAdded]).when({ kind: 'add outlet stock location', body }, staff)).toRefuse('stock location name taken', { name: 'km trx' });
      expect(given(feature, groupId, org).events([...outlets, trxAdded, { kind: 'stock location ended', payload: { stockLocationId: trxLocation } }]).when({ kind: 'add outlet stock location', body }, staff)).toAccept([ev('stock location added', { name: 'km trx', place: { kind: 'outlet', outletId: pavilion } })]);
    });
    it('a holder renaming itself keeps its own name, in another case', () => {
      expect(given(feature, groupId).events([beefAdded]).when({ kind: 'change stock item', body: { stockItemId: beef, ...beefFacts, name: 'BEEF SLICES' } }, staff)).toAccept([ev('stock item changed', { name: 'BEEF SLICES', was: { name: 'Beef slices' } })]);
    });
  });

  describe('a code is never given again', () => {
    it("an ended item's code, in any case, is still taken", () => {
      expect(given(feature, groupId).events([beefAdded, beefEnded]).when({ kind: 'add stock item', body: { ...lamb, code: '119', name: 'Lamb slices' } }, staff)).toRefuse('stock item code taken', { code: '119' });
      expect(given(feature, groupId).events([{ ...beefAdded, payload: { ...beefAdded.payload, code: 'S1' } }, beefEnded]).when({ kind: 'add stock item', body: { ...lamb, code: 's1', name: 'Soya milk' } }, staff)).toRefuse('stock item code taken', { code: 's1' });
    });
    it("an ended supplier's code, in any case, is still taken", () => {
      expect(given(feature, groupId).events([ahSengAdded, ahSengEnded]).when({ kind: 'add supplier', body: { code: 'as01', name: 'Kedai Ikan' } }, staff)).toRefuse('supplier code taken', { code: 'as01' });
    });
  });

  describe('a source id is one per system (decision D-041)', () => {
    const lambIds = { ...lamb, name: 'Lamb slices' };
    const beefInBoth = { ...beefAdded, payload: { ...beefAdded.payload, sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' } } };
    it('an item takes an id in each system, and an import of one system sets its id and keeps the other', () => {
      expect(given(feature, groupId).events([]).when({ kind: 'add stock item', body: { ...lambIds, sourceIds: { autocount: 'LAMB-SL', storentrack: 'NG/FB-P0015' } } }, staff)).toAccept([
        ev('stock item added', { code: '120', sourceIds: { autocount: 'LAMB-SL', storentrack: 'NG/FB-P0015' } }),
      ]);
      const body = { sourceSystem: 'storentrack', items: [{ code: '119', sourceId: 'NG/FB-P0014' }], suppliers: [] };
      expect(given(feature, groupId).events([beefAdded]).when({ kind: 'import stock lists', body }, ops)).toAccept([
        ev('stock item changed', { sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' }, was: { sourceIds: { autocount: 'BEEF-SL' } } }),
        ev('stock lists imported', { unchanged: 0 }),
      ]);
    });
    it("another live item's id in the same system, in any case, is refused; the same id in another system is free", () => {
      expect(given(feature, groupId).events([beefInBoth]).when({ kind: 'add stock item', body: { ...lambIds, sourceIds: { storentrack: 'ng/fb-p0014' } } }, staff)).toRefuse('source id taken', { 'sourceId.system': 'storentrack', 'sourceId.id': 'ng/fb-p0014' });
      expect(given(feature, groupId).events([beefInBoth]).when({ kind: 'add stock item', body: { ...lambIds, sourceIds: { autocount: 'NG/FB-P0014' } } }, staff)).toAccept([ev('stock item added', { sourceIds: { autocount: 'NG/FB-P0014' } })]);
      const body = { sourceSystem: 'storentrack', items: [{ code: '120', name: 'Lamb slices', baseUnit: 'gram', category: 'self-serve-counter', sourceId: 'NG/FB-P0014' }], suppliers: [] };
      expect(given(feature, groupId).events([beefInBoth]).when({ kind: 'import stock lists', body }, ops)).toRefuse('rows refused', { 'items.2.code': '120', 'items.2.reason': 'source id taken', 'items.2.value': 'NG/FB-P0014' });
    });
    it('a second id in a system replaces the first, which is free again; a system left out of a change keeps its id (decision D-050)', () => {
      const swapped = { stockItemId: beef, ...beefFacts, sourceIds: { autocount: 'BEEF-SL-2' } };
      expect(given(feature, groupId).events([beefInBoth]).when({ kind: 'change stock item', body: swapped }, staff)).toAccept([
        ev('stock item changed', { sourceIds: { autocount: 'BEEF-SL-2', storentrack: 'NG/FB-P0014' }, was: { sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' } } }),
      ]);
      const beefSwapped = { kind: 'stock item changed', payload: { ...swapped, sourceIds: { autocount: 'BEEF-SL-2', storentrack: 'NG/FB-P0014' }, was: { ...beefFacts, sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' } } } };
      expect(given(feature, groupId).events([beefInBoth, beefSwapped]).when({ kind: 'add stock item', body: { ...lambIds, sourceIds: { autocount: 'BEEF-SL' } } }, staff)).toAccept([ev('stock item added', { sourceIds: { autocount: 'BEEF-SL' } })]);
      expect(given(feature, groupId).events([beefInBoth, beefSwapped]).when({ kind: 'add stock item', body: { ...lambIds, sourceIds: { storentrack: 'NG/FB-P0014' } } }, staff)).toRefuse('source id taken', { 'sourceId.system': 'storentrack', 'sourceId.id': 'NG/FB-P0014' });
    });
    it("suppliers: another live supplier's id in the same system is refused, a slash and all", () => {
      const ahSengInBoth = { ...ahSengAdded, payload: { ...ahSengAdded.payload, sourceIds: { autocount: '400-A001', storentrack: 'NG/S-0001' } } };
      expect(given(feature, groupId).events([ahSengInBoth]).when({ kind: 'add supplier', body: { code: 'KI01', name: 'Kedai Ikan', sourceIds: { storentrack: 'NG/S-0001' } } }, staff)).toRefuse('source id taken', { 'sourceId.system': 'storentrack', 'sourceId.id': 'NG/S-0001' });
    });
  });

  it("a change states what it was (`was`), so a plan shows it old to new; the same facts again emit nothing", () => {
    const thin = { stockItemId: beef, ...beefFacts, name: 'Beef slices, thin', packSizes: [{ name: 'carton', baseUnits: 10_000 }, { name: 'tray', baseUnits: 500 }] };
    expect(given(feature, groupId).events([beefAdded]).when({ kind: 'change stock item', body: thin }, staff)).toAccept([ev('stock item changed', { name: 'Beef slices, thin', was: beefFacts })]);
    expect(given(feature, groupId).events([beefAdded]).when({ kind: 'change stock item', body: { stockItemId: beef, ...beefFacts } }, staff)).toAccept([]);
  });

  it('a category an item taken off the list names stays on the list, so its records keep it; one no item ever named can be dropped', () => {
    const beefEnded = { kind: 'stock item ended', payload: { stockItemId: beef, category: 'self-serve-counter', baseUnit: 'gram' } };
    const dropCounter = { categories: [{ category: 'other', name: 'Other', weighed: false }] };
    expect(given(feature, groupId).events([beefAdded, beefEnded]).when({ kind: 'set stock categories', body: dropCounter }, staff)).toRefuse('stock category in use', { category: 'self-serve-counter' });
    expect(given(feature, groupId).events([]).when({ kind: 'set stock categories', body: dropCounter }, staff)).toAccept([ev('stock categories set')]);
  });

  it('a weighed category cannot be set over items held in other units, and an item in other units cannot join one', () => {
    const cola = { kind: 'stock item added', payload: { stockItemId: '0192a1b2-0000-7000-8000-00000000c103', code: 'C1', name: 'Cola', baseUnit: 'piece', category: 'other', packSizes: [], lotTracked: false, sourceIds: {} } };
    const weighOther = { categories: [{ category: 'self-serve-counter', name: 'Self-serve counter', weighed: true }, { category: 'other', name: 'Other', weighed: true }] };
    expect(given(feature, groupId).events([cola]).when({ kind: 'set stock categories', body: weighOther }, staff)).toRefuse('weighed category holds other units', { category: 'other' });
    expect(given(feature, groupId).events([beefAdded]).when({ kind: 'set stock categories', body: weighOther }, staff)).toAccept([ev('stock categories set')]);
    expect(given(feature, groupId).events([]).when({ kind: 'add stock item', body: { ...lamb, baseUnit: 'piece' } }, staff)).toRefuse('weighed category takes grams', { category: 'self-serve-counter' });
  });

  it("an import row naming an ended supplier is refused with its line; nothing of the file lands", () => {
    const body = { sourceSystem: 'autocount', items: [{ code: '130', name: 'Pork belly', baseUnit: 'gram', category: 'Self-serve counter' }], suppliers: [{ code: 'FG01', name: 'Fresh Greens' }, { code: 'as01', name: 'Ah Seng' }] };
    expect(given(feature, groupId).events([ahSengAdded, ahSengEnded]).when({ kind: 'import stock lists', body }, ops)).toRefuse('rows refused', { 'suppliers.3.code': 'as01', 'suppliers.3.reason': 'supplier ended' });
  });

  it('an import judges names against the lists after the file: two items may swap names', () => {
    const soya = { kind: 'stock item added', payload: { stockItemId: '0192a1b2-0000-7000-8000-00000000c102', code: 'S1', name: 'Soya drink', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [], lotTracked: false, sourceIds: {} } };
    const body = { sourceSystem: 'autocount', items: [{ code: '119', name: 'Soya drink' }, { code: 'S1', name: 'Beef slices' }], suppliers: [] };
    expect(given(feature, groupId).events([beefAdded, soya]).when({ kind: 'import stock lists', body }, ops)).toAccept([
      ev('stock item changed', { name: 'Soya drink', was: { name: 'Beef slices' } }),
      ev('stock item changed', { name: 'Beef slices', was: { name: 'Soya drink' } }),
      ev('stock lists imported', { unchanged: 0 }),
    ]);
  });
});
