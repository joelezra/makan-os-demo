import { describe, expect, it } from 'vitest';
import type { AnyProjection } from '@makan/contracts';
import { movementsExport, movementsExportProjections } from '../movements-export.ts';

const id = (tail: string) => `0192a1b2-0000-7000-8000-00000000${tail}`;
const ids = { trx: id('c001'), warehouse: id('c003'), outlet: id('a001'), ahSeng: id('c201'), beef: id('c101'), staff: id('f001'), transfer: id('b001') };
const [projection] = movementsExportProjections;

const actor = { kind: 'staff', staffId: ids.staff, role: 'outlet-manager' };
const base = { stockLocationId: ids.trx, outletId: ids.outlet };
const events = [
  { kind: 'supplier delivery recorded', eventTime: '2026-10-08T03:00:00.000Z', actor, payload: { ...base, movementId: id('d002'), day: '2026-10-08', supplierId: ids.ahSeng, documentKind: 'delivery order', documentNumber: 'DO-5101', documentDate: null, quantitiesFrom: 'counted', lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', baseUnits: 10_000, costSen: 32_000 }] } },
  { kind: 'waste recorded', eventTime: '2026-10-09T03:00:00.000Z', actor, payload: { ...base, movementId: id('d003'), day: '2026-10-09', reason: 'spoiled', lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', baseUnits: 500, costSen: 1_600 }] } },
  { kind: 'transfer received', eventTime: '2026-10-05T03:00:00.000Z', actor, payload: { ...base, movementId: id('d001'), day: '2026-10-05', transferId: ids.transfer, fromStockLocationId: ids.warehouse, outletOrderId: null, lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', baseUnitsSent: 5_000, baseUnitsReceived: 4_000, costSen: 12_800 }] } },
  { kind: 'transfer difference resolved', eventTime: '2026-10-10T03:00:00.000Z', actor, payload: { ...base, movementId: id('d004'), day: '2026-10-10', transferId: ids.transfer, fromStockLocationId: ids.warehouse, toStockLocationId: ids.trx, lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', differenceBaseUnits: -1_000, differenceSen: 3_200, outcome: 'lost in transit', stockChange: 'none' } },
];

const held: Record<string, Record<string, unknown>> = {
  'stock-locations': { [ids.trx]: { name: 'KM TRX' }, [ids.warehouse]: { name: 'KM warehouse' } },
  'stock-items': { [ids.beef]: { code: 'BF-01', name: 'Beef slices' } },
  suppliers: { [ids.ahSeng]: { code: 'AS01' } },
};
const read = <P extends AnyProjection>(p: P, key: string) => Promise.resolve(held[p.name]?.[key] as ReturnType<P['apply']> | undefined);

describe('movements-export download', () => {
  it('writes one row per line, signed in or out and in day order, with names and codes looked up and the stock month and when it was made stated', async () => {
    const row = events.reduce<unknown>((held, event) => (projection.apply as (row: unknown, event: unknown) => unknown)(held, event), undefined) as Parameters<typeof movementsExport.render>[0];
    expect(projection.keyOf(events[0] as never)).toBe(`${ids.trx}:2026-10`);
    const answer = await movementsExport.render(row, { madeAt: '2026-11-02T03:04:05.000Z', read });
    if (!('sheets' in answer)) throw new Error(`expected a file, got ${JSON.stringify(answer)}`);
    expect(answer.fileName).toBe('WMS-0000C001-202610-movements.xlsx');
    const [movements, about] = answer.sheets;
    const rows = movements?.rows.slice(1).map((cells) => [cells[2], cells[3], cells[6], cells[9], cells[10], cells[11], cells[14], cells[16], cells[17], cells[19]]);
    expect(rows).toEqual([
      ['2026-10-05', 'transfer received', 'BF-01', 4_000, 12_800, null, 'KM warehouse', null, null, ids.staff],
      ['2026-10-08', 'supplier delivery', 'BF-01', 10_000, 32_000, 'AS01', null, null, null, ids.staff],
      ['2026-10-09', 'waste', 'BF-01', -500, -1_600, null, null, 'spoiled', null, ids.staff],
      ['2026-10-10', 'transfer difference', 'BF-01', 0, 0, null, 'KM warehouse', null, 'lost in transit', ids.staff],
    ]);
    expect(about?.rows).toEqual([['Stock location', 'KM TRX'], ['Stock month', '2026-10'], ['Made at', '2026-11-02T03:04:05.000Z']]);
  });

  it("takes a day of outlet sales as stock out, after giving back the stock of the record it replaces, and names that record as the one it corrects", () => {
    const sales = { kind: 'outlet sales recorded', eventTime: '2026-10-12T03:00:00.000Z', actor, payload: { ...base, movementId: id('d006'), day: '2026-10-11', sourceSystem: 'feedme', replaces: id('d005'), givenBack: [{ lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', baseUnits: 300, costSen: 960 }], sold: [], unlinked: [], lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', baseUnits: 450, costSen: 1_440, shortBaseUnits: 0 }] } };
    const row = (projection.apply as (row: unknown, event: unknown) => { movements: readonly { kind: string; correctsMovementId: string | null; lines: readonly { baseUnits: number; costSen: number }[] }[] })(undefined, sales);
    expect(row.movements).toMatchObject([{ kind: 'outlet sales', correctsMovementId: id('d005'), lines: [{ baseUnits: 300, costSen: 960 }, { baseUnits: -450, costSen: -1_440 }] }]);
  });

  it('takes a correction as a movement of its own: its change moves stock like the movement it corrects, a line where a count stands moves nothing, and it names the movement it corrects', () => {
    const corrected = (movementId: string, correctsMovementKind: string, stockChange: string, changeBaseUnits: number, changeSen: number) => ({
      kind: 'stock movement corrected',
      eventTime: '2026-10-13T03:00:00.000Z',
      actor,
      payload: { ...base, movementId, day: '2026-10-08', correctsMovementId: id('d002'), correctsMovementKind, reason: 'keyed wrong', lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', was: { baseUnits: 10_000, costSen: 32_000 }, now: { baseUnits: 10_000 + changeBaseUnits, costSen: 32_000 + changeSen }, changeBaseUnits, changeSen, stockChange }] },
    });
    const apply = (row: unknown, event: unknown) => (projection.apply as (row: unknown, event: unknown) => { movements: readonly { movementId: string; kind: string; correctsMovementId: string | null; lines: readonly { baseUnits: number; costSen: number }[] }[] })(row, event);
    const delivery = apply(undefined, corrected(id('d007'), 'supplier delivery', 'down', -1_000, -3_200));
    expect(delivery.movements).toMatchObject([{ kind: 'correction', correctsMovementId: id('d002'), lines: [{ baseUnits: -1_000, costSen: -3_200 }] }]);
    const waste = apply(undefined, corrected(id('d008'), 'waste', 'down', 200, 640));
    expect(waste.movements).toMatchObject([{ kind: 'correction', lines: [{ baseUnits: -200, costSen: -640 }] }]);
    const counted = apply(undefined, corrected(id('d009'), 'supplier delivery', 'none', -1_000, -3_200));
    expect(counted.movements).toMatchObject([{ kind: 'correction', lines: [{ baseUnits: 0, costSen: 0 }] }]);
  });

  it('names the file by the random end of the stock location id, so two locations added in the same minute never share a name', async () => {
    const at = (stockLocationId: string) => movementsExport.render({ stockLocationId, month: '2026-10', movements: [] } as unknown as Parameters<typeof movementsExport.render>[0], { madeAt: '2026-11-02T03:04:05.000Z', read });
    const [trx, warehouse] = await Promise.all([at(ids.trx), at(ids.warehouse)]);
    if (!('fileName' in trx) || !('fileName' in warehouse)) throw new Error('expected files');
    expect(trx.fileName).not.toBe(warehouse.fileName);
  });
});
