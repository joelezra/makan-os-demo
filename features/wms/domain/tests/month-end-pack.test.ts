import { describe, expect, it } from 'vitest';
import type { AnyProjection } from '@makan/contracts';
import { postingFault, type LedgerAdapter } from '../../../../seams/ledger/port/index.ts';
import { monthEndPack, monthEndPackProjections } from '../month-end-pack.ts';

const id = (tail: string) => `0192a1b2-0000-7000-8000-00000000${tail}`;
const ids = { warehouse: id('c003'), entity: id('e001'), ahSeng: id('c201'), fresh: id('c202'), beef: id('c101') };

const closedRow = {
  stockLocationId: ids.warehouse,
  month: '2026-10',
  openingValueSen: 180_000,
  deliveries: [
    { movementId: id('d002'), supplierId: ids.ahSeng, documentNumber: 'DO-4471', day: '2026-10-20', costSen: 64_000 },
    { movementId: id('d003'), supplierId: ids.fresh, documentNumber: null, day: '2026-10-05', costSen: 12_000 },
    { movementId: id('d004'), supplierId: ids.ahSeng, documentNumber: 'DO-4480', day: '2026-10-08', costSen: 32_000 },
  ],
  transfers: [{ movementId: id('d005'), kind: 'transfer sent', costSen: -20_000 }],
  waste: [{ movementId: id('d006'), reason: 'spoiled', costSen: 3_000 }],
  outletSales: [{ movementId: id('d009'), day: '2026-10-21', costSen: 20_000 }],
  counts: [{ movementId: id('d010'), day: '2026-10-31', differenceSen: -2_000 }],
  corrections: [],
  transferDifferences: [
    { movementId: id('d007'), outcome: 'lost in transit', stockChange: 'none', differenceSen: 5_000 },
    { movementId: id('d008'), outcome: 'did arrive', stockChange: 'up', differenceSen: 1_000 },
  ],
  closed: { closedAt: '2026-11-01T02:00:00.000Z', legalEntityId: ids.entity, trading: 'live', closingValueSen: 266_000, inTransitValueSen: 5_000, belowZero: [{ stockItemId: ids.beef, baseUnits: -500 }] },
} as unknown as Parameters<typeof monthEndPack.render>[0];

const rows: Record<string, Record<string, unknown>> = {
  'ledger-accounts': { [ids.entity]: { legalEntityId: ids.entity, accounts: { stock: '330-000', purchases: '610-000', waste: '615-000', lostInTransit: '616-000' } } },
  suppliers: {
    [ids.ahSeng]: { supplierId: ids.ahSeng, code: 'AS01', name: 'Ah Seng Meat Supply', sourceIds: { autocount: '400-A001' } },
    [ids.fresh]: { supplierId: ids.fresh, code: 'FG01', name: 'Fresh Greens', sourceIds: { autocount: '400-F001' } },
  },
  'stock-locations': { [ids.warehouse]: { stockLocationId: ids.warehouse, name: 'KM warehouse' } },
  'stock-items': { [ids.beef]: { stockItemId: ids.beef, code: 'BF-01', name: 'Beef slices' } },
};

const fileMade: LedgerAdapter = {
  deliver: (batch) => {
    const faults = batch.postings.map(postingFault).filter((fault) => fault !== null);
    return faults.length > 0 ? Promise.reject(new Error(faults.join('; '))) : Promise.resolve({ status: 'file made', documentNumbers: batch.postings.map((posting) => posting.documentNumber) });
  },
};

const deps = (held: typeof rows = rows, adapter: LedgerAdapter = fileMade) => ({
  adapter,
  madeAt: '2026-11-02T03:04:05.000Z',
  read: <P extends AnyProjection>(projection: P, key: string) => Promise.resolve(held[projection.name]?.[key] as ReturnType<P['apply']> | undefined),
});

describe('month-end-pack download', () => {
  it('lays out a summary, a purchase invoice per supplier and the stock journal with waste and stock lost in transit on their own accounts and the stock outlet sales used and count differences left in purchases, every amount from the row', async () => {
    const answer = await monthEndPack.render(closedRow, deps());
    if (!('sheets' in answer)) throw new Error(`expected a file, got ${JSON.stringify(answer)}`);
    expect(answer.fileName).toBe('WMS-0000C003-202610-month-end-pack.xlsx');
    const [summary, ...sheets] = answer.sheets;
    expect(summary?.rows).toEqual(
      expect.arrayContaining([
        ['Month-end pack', 'KM warehouse'],
        ['Stock month', '2026-10'],
        ['Made at', '2026-11-02T03:04:05.000Z'],
        ['Waste', { sen: 3_000 }],
        ['Stock used by sales', { sen: 20_000 }],
        ['Stock count differences', { sen: -2_000 }],
        ['Stock lost in transit', { sen: 5_000 }],
        ['Stock movement posted', { sen: 64_000 }],
        ['Closing stock', { sen: 266_000 }],
        ['Stock in transit at close (not posted)', { sen: 5_000 }],
        ['Items below zero at close', 1],
        ['BF-01', 'Beef slices', -500],
      ]),
    );
    expect(sheets.map((sheet) => sheet.name)).toEqual(['AP Invoice Master', 'AP Invoice Detail', 'Journal Entry Master', 'Journal Entry Detail']);
    expect(sheets[0]?.rows.slice(1)).toEqual([
      ['WMS-0000C003-202610-P01', '2026-10-31', '400-A001', 'Purchases from Ah Seng Meat Supply, 2026-10, KM warehouse', 'MYR'],
      ['WMS-0000C003-202610-P02', '2026-10-31', '400-F001', 'Purchases from Fresh Greens, 2026-10, KM warehouse', 'MYR'],
    ]);
    expect(sheets[1]?.rows.slice(1)).toEqual([
      ['WMS-0000C003-202610-P01', '610-000', 'DO-4480, 2026-10-08', '', { sen: 32_000 }],
      ['WMS-0000C003-202610-P01', '610-000', 'DO-4471, 2026-10-20', '', { sen: 64_000 }],
      ['WMS-0000C003-202610-P02', '610-000', 'No document, 2026-10-05', '', { sen: 12_000 }],
    ]);
    expect(sheets[3]?.rows.slice(1)).toEqual([
      ['WMS-0000C003-202610-J', '330-000', 'Stock', '', { sen: 64_000 }, { sen: 0 }],
      ['WMS-0000C003-202610-J', '615-000', 'Waste', '', { sen: 3_000 }, { sen: 0 }],
      ['WMS-0000C003-202610-J', '616-000', 'Stock lost in transit', '', { sen: 5_000 }, { sen: 0 }],
      ['WMS-0000C003-202610-J', '610-000', 'Purchases', '', { sen: 0 }, { sen: 72_000 }],
    ]);
  });

  it('posts a correction of an earlier stock month in this one: the stock by its change, waste corrected on the waste account, the rest in purchases', async () => {
    const corrected = {
      ...closedRow,
      corrections: [
        { movementId: id('d011'), day: '2026-10-12', correctsMovementId: id('d001'), correctsMovementKind: 'waste', changeSen: 500 },
        { movementId: id('d012'), day: '2026-10-14', correctsMovementId: id('d000'), correctsMovementKind: 'supplier delivery', changeSen: -1_000 },
      ],
    } as unknown as Parameters<typeof monthEndPack.render>[0];
    const answer = await monthEndPack.render(corrected, deps());
    if (!('sheets' in answer)) throw new Error(`expected a file, got ${JSON.stringify(answer)}`);
    expect(answer.sheets[0]?.rows).toEqual(expect.arrayContaining([['Corrections of earlier stock months', { sen: -500 }], ['Stock movement posted', { sen: 63_500 }]]));
    expect(answer.sheets[4]?.rows.slice(1)).toEqual([
      ['WMS-0000C003-202610-J', '330-000', 'Stock', '', { sen: 63_500 }, { sen: 0 }],
      ['WMS-0000C003-202610-J', '615-000', 'Waste', '', { sen: 2_500 }, { sen: 0 }],
      ['WMS-0000C003-202610-J', '616-000', 'Stock lost in transit', '', { sen: 5_000 }, { sen: 0 }],
      ['WMS-0000C003-202610-J', '610-000', 'Purchases', '', { sen: 0 }, { sen: 71_000 }],
    ]);
  });

  it('takes a correction of a movement in the same stock month into that movement: a delivery to its corrected cost, waste to its corrected cost', () => {
    const [packs] = monthEndPackProjections;
    const open = { ...closedRow, closed: null } as unknown as Parameters<typeof packs.apply>[0];
    const correction = (correctsMovementId: string, correctsMovementKind: string, changeSen: number) =>
      ({ kind: 'stock movement corrected', eventTime: '2026-10-30T02:00:00.000Z', payload: { movementId: id('d099'), stockLocationId: ids.warehouse, day: '2026-10-20', correctsMovementId, correctsMovementKind, lines: [{ stockChange: 'up', changeSen }, { stockChange: 'none', changeSen: 99_999 }] } }) as unknown as Parameters<typeof packs.apply>[1];
    const delivered = packs.apply(open, correction(id('d002'), 'supplier delivery', -4_000));
    expect(delivered.deliveries.find((delivery) => delivery.movementId === id('d002'))?.costSen).toBe(60_000);
    expect(delivered.corrections).toEqual([]);
    const wasted = packs.apply(open, correction(id('d006'), 'waste', 1_000));
    expect(wasted.waste.find((waste) => waste.movementId === id('d006'))?.costSen).toBe(4_000);
  });

  it('refuses an open stock month', async () => {
    expect(await monthEndPack.render({ ...closedRow, closed: null }, deps())).toEqual({ refused: 'stock month open', detail: { stockLocationId: ids.warehouse, month: '2026-10' } });
  });

  it('refuses a legal entity with no account codes', async () => {
    expect(await monthEndPack.render(closedRow, deps({ ...rows, 'ledger-accounts': {} }))).toEqual({ refused: 'no ledger accounts', detail: { legalEntityId: ids.entity } });
  });

  it('refuses, naming each, while a supplier that delivered has no AutoCount source id', async () => {
    const held = { ...rows, suppliers: { ...rows.suppliers, [ids.fresh]: { supplierId: ids.fresh, code: 'FG01', name: 'Fresh Greens', sourceIds: {} } } };
    expect(await monthEndPack.render(closedRow, deps(held))).toEqual({ refused: 'supplier has no AutoCount source id', detail: { suppliers: 1, missing: `${ids.fresh} (FG01, Fresh Greens)` } });
  });

  it('answers unavailable when the ledger makes nothing', async () => {
    const off: LedgerAdapter = { deliver: () => Promise.resolve({ status: 'not delivered', reason: 'not configured' }) };
    expect(await monthEndPack.render(closedRow, deps(rows, off))).toEqual({ unavailable: 'not configured' });
  });
});
