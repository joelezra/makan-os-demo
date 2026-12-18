import { describe, expect, it } from 'vitest';
import { declared } from '../manifest.ts';
import { StockItemAdded, StockItemChanged, StockListsImported, StockLocationAdded, sourceIdsBySystem, stockItemCodes, supplierCodes } from '../setup.ts';
import { typedText } from '../setup.values.ts';

/**
 * Shape only (R-020): what the declarations alone take and turn away, before
 * any decider logic. A body the schema refuses never reaches the decider.
 */
const command = (kind: keyof typeof declared.commands) => declared.commands[kind].command.schema;
const beef = { code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter' };

describe('wms set-up schemas (shape)', () => {
  it('an import names its source system: a file without one, or with a system not on the list, is refused', () => {
    const importLists = command('import stock lists');
    expect(importLists.safeParse({ sourceSystem: 'autocount', items: [], suppliers: [] }).success).toBe(true);
    const without = importLists.safeParse({ items: [], suppliers: [] });
    expect(without.success).toBe(false);
    expect(without.error?.issues.map((issue) => issue.path)).toEqual([['sourceSystem']]);
    const unknown = importLists.safeParse({ sourceSystem: 'sap', items: [], suppliers: [] });
    expect(unknown.success).toBe(false);
    expect(unknown.error?.issues.map((issue) => issue.path)).toEqual([['sourceSystem']]);
  });

  it('a source id names a system on the list', () => {
    expect(command('add stock item').safeParse({ ...beef, sourceIds: { autocount: 'BEEF-SL' } }).success).toBe(true);
    expect(command('add stock item').safeParse({ ...beef, sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' } }).success).toBe(true);
    expect(command('add stock item').safeParse({ ...beef, sourceIds: { sap: 'BEEF-SL' } }).success).toBe(false);
    expect(command('add supplier').safeParse({ code: 'AS01', name: 'Ah Seng Meat Supply', sourceIds: { sap: '400-A001' } }).success).toBe(false);
  });

  it("a source id's id holds 30 characters at most", () => {
    const withId = (id: string) => command('add stock item').safeParse({ ...beef, sourceIds: { autocount: id } }).success;
    expect(withId('A'.repeat(30))).toBe(true);
    expect(withId('A'.repeat(31))).toBe(false);
    const supplierWithId = (id: string) => command('add supplier').safeParse({ code: 'AS01', name: 'Ah Seng Meat Supply', sourceIds: { storentrack: id } }).success;
    expect(supplierWithId('4'.repeat(30))).toBe(true);
    expect(supplierWithId('4'.repeat(31))).toBe(false);
  });

  it('a slash is taken in a source id and refused in a code (decision D-041)', () => {
    expect(command('add stock item').safeParse({ ...beef, sourceIds: { storentrack: 'NG/FB-P0014' } }).success).toBe(true);
    expect(command('add stock item').safeParse({ ...beef, code: 'NG/FB-P0014' }).success).toBe(false);
    expect(command('add supplier').safeParse({ code: 'NG/S01', name: 'Ah Seng Meat Supply' }).success).toBe(false);
  });

  it('a code key (item code, supplier code, source id, case folded) holds 90 characters at most: a 30-character id folded up to three times longer', () => {
    for (const [lookup, field] of [[stockItemCodes, 'codeKey'], [supplierCodes, 'codeKey'], [sourceIdsBySystem.autocount, 'sourceIdKey'], [sourceIdsBySystem.storentrack, 'sourceIdKey']] as const) {
      expect(lookup.query.safeParse({ [field]: 'a'.repeat(90) }).success, lookup.name).toBe(true);
      expect(lookup.query.safeParse({ [field]: 'a'.repeat(91) }).success, lookup.name).toBe(false);
    }
  });

  it('an item asks for its lot and expiry or not (decision D-050): no unless the add says so; a change gives it every time', () => {
    expect(command('add stock item').parse(beef)).toMatchObject({ lotTracked: false });
    expect(command('add stock item').parse({ ...beef, lotTracked: true })).toMatchObject({ lotTracked: true });
    const change = { stockItemId: '0192a1b2-0000-7000-8000-00000000c101', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [] };
    expect(command('change stock item').safeParse(change).success).toBe(false);
    expect(command('change stock item').safeParse({ ...change, lotTracked: true }).success).toBe(true);
    const added = { stockItemId: '0192a1b2-0000-7000-8000-00000000c101', ...beef, packSizes: [], sourceIds: {} };
    expect(StockItemAdded.payload.safeParse(added).success).toBe(false);
    expect(StockItemAdded.payload.safeParse({ ...added, lotTracked: true }).success).toBe(true);
  });

  it('a change names a source id to set, null to clear, or leaves a system out to keep it (decision D-050)', () => {
    const change = { stockItemId: '0192a1b2-0000-7000-8000-00000000c101', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [], lotTracked: false };
    expect(command('change stock item').parse(change)).toMatchObject({ sourceIds: {} });
    expect(command('change stock item').parse({ ...change, sourceIds: { autocount: null, storentrack: 'NG/FB-P0014' } })).toMatchObject({ sourceIds: { autocount: null, storentrack: 'NG/FB-P0014' } });
    expect(command('change supplier').parse({ supplierId: '0192a1b2-0000-7000-8000-00000000c201', name: 'Ah Seng', sourceIds: { autocount: null } })).toMatchObject({ sourceIds: { autocount: null } });
    // A kept event states the ids as they stand: never a null.
    const facts = { name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [], lotTracked: false };
    expect(StockItemChanged.payload.safeParse({ stockItemId: change.stockItemId, ...facts, sourceIds: { autocount: null }, was: { ...facts, sourceIds: {} } }).success).toBe(false);
  });

  it('a kept pack holds one base unit at least; a command may give zero, for the decider to refuse in plain words (decision D-050)', () => {
    const added = (baseUnits: number) => ({ stockItemId: '0192a1b2-0000-7000-8000-00000000c101', ...beef, packSizes: [{ name: 'carton', baseUnits }], lotTracked: false, sourceIds: {} });
    expect(StockItemAdded.payload.safeParse(added(1)).success).toBe(true);
    expect(StockItemAdded.payload.safeParse(added(0)).success).toBe(false);
    expect(command('add stock item').safeParse({ ...beef, packSizes: [{ name: 'carton', baseUnits: 0 }] }).success).toBe(true);
  });

  it('a source id holds no control or invisible character (decision D-050)', () => {
    const withId = (id: string) => command('add stock item').safeParse({ ...beef, sourceIds: { autocount: id } }).success;
    expect(withId('BEEF-SL')).toBe(true);
    expect(withId('BEEF\tSL')).toBe(false);
    expect(withId('BEEF\u0000SL')).toBe(false);
    expect(withId('BEEF\u200bSL')).toBe(false);
  });

  it('a name holds no control or invisible character, as a source id does not: a name that looks like another is another', () => {
    const hidden = ['\t', '\u0000', '\u200b', '\u00ad', '\u202e', '\ufeff'];
    const outletId = '0192a1b2-0000-7000-8000-00000000c0d1';
    const names: Record<string, (name: string) => unknown> = {
      'add stock item': (name) => command('add stock item').safeParse({ ...beef, name }).success,
      'add supplier': (name) => command('add supplier').safeParse({ code: 'AS01', name }).success,
      'add outlet stock location': (name) => command('add outlet stock location').safeParse({ outletId, name, address: 'TRX, Kuala Lumpur' }).success,
      'a pack': (name) => command('add stock item').safeParse({ ...beef, packSizes: [{ name, baseUnits: 24 }] }).success,
      'set stock categories': (name) => command('set stock categories').safeParse({ categories: [{ category: 'other', name, weighed: false }] }).success,
    };
    for (const [where, takes] of Object.entries(names)) {
      expect(takes('Beef slices 牛肉片'), where).toBe(true);
      for (const character of hidden) expect(takes(`Beef${character}slices`), `${where} ${JSON.stringify(character)}`).toBe(false);
    }
  });

  it('a page sends a pasted name as it reads: a control character a space, an invisible one dropped, the ends trimmed', () => {
    expect(typedText('\u200bBeef\u00adslices\u202e ')).toBe('Beefslices');
    expect(typedText(' Beef\tslices\n')).toBe('Beef slices');
    expect(typedText('牛肉片 Beef slices')).toBe('牛肉片 Beef slices');
    expect(command('add stock item').safeParse({ ...beef, name: typedText('\ufeffBeef\u200b slices') }).success).toBe(true);
  });

  it('an import names its system on its record (decision D-050), and an item row may say whether lots are asked for', () => {
    const record = { importHash: 'a'.repeat(64), stockItemsAdded: [], stockItemsChanged: [], suppliersAdded: [], suppliersChanged: [], unchanged: 0 };
    expect(StockListsImported.payload.safeParse(record).success).toBe(false);
    expect(StockListsImported.payload.safeParse({ ...record, sourceSystem: 'storentrack' }).success).toBe(true);
    expect(command('import stock lists').parse({ sourceSystem: 'autocount', items: [{ code: '119', lotTracked: true }], suppliers: [] })).toMatchObject({ items: [{ code: '119', lotTracked: 'true' }] });
  });

  it('a warehouse names the legal entity that owns its stock, and is live unless added as test (board task #368)', () => {
    const legalEntityId = '0192a1b2-0000-7000-8000-00000000e001';
    const warehouse = { legalEntityId, name: 'KM warehouse', address: 'Lot 12, Jalan Utas 15/7, Shah Alam' };
    expect(command('add warehouse').safeParse(warehouse).success).toBe(true);
    expect(command('add warehouse').safeParse({ ...warehouse, trading: 'test' }).success).toBe(true);
    expect(command('add warehouse').safeParse({ ...warehouse, trading: 'rehearsal' }).success).toBe(false);
    const without = command('add warehouse').safeParse({ name: warehouse.name, address: warehouse.address });
    expect(without.error?.issues.map((issue) => issue.path)).toEqual([['legalEntityId']]);
    const added = (place: unknown) => StockLocationAdded.payload.safeParse({ stockLocationId: '0192a1b2-0000-7000-8000-00000000c00a', place, name: warehouse.name, address: warehouse.address }).success;
    expect(added({ kind: 'warehouse', legalEntityId })).toBe(true);
    expect(added({ kind: 'warehouse', legalEntityId, trading: 'test' })).toBe(true);
    expect(added({ kind: 'warehouse', legalEntityId, trading: 'live' })).toBe(false);
    expect(added({ kind: 'warehouse', outletId: legalEntityId })).toBe(false);
    expect(added({ kind: 'outlet', outletId: '0192a1b2-0000-7000-8000-00000000c0d1' })).toBe(true);
  });
});
