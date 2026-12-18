import { describe, expect, it } from 'vitest';
import { rebuild } from '@makan/contracts';
import { fixtureStream } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { take } from '../ledger.ts';
import { stockMovements, stockOnHand } from '../stock-in.ts';
import { outletOrders, stockInTransit, transfers } from '../transfer.ts';
import { ids, stockInStream } from './stock-in-fixture.ts';
import { at, transferStream } from './transfer-fixture.ts';

const valueOf = (items: Readonly<Record<string, { valueSen: number }>> | undefined) => Object.values(items ?? {}).reduce((sum, position) => sum + position.valueSen, 0);

describe('wms transfer projections', () => {
  const stream = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [...stockInStream, ...transferStream]);

  it('stock-on-hand: a transfer leaves the sender at the cost it left with, a withdrawn one comes back at that cost, and a receipt joins the receiver with what came, at most what was sent', () => {
    const rows = rebuild(stockOnHand, stream);
    expect(rows.get(ids.trx)).toMatchObject({
      movements: 7,
      items: { [ids.beef]: { baseUnits: 60_000, valueSen: 183_000 }, [ids.drink]: { baseUnits: 456, valueSen: 50_160 }, [ids.chilli]: { baseUnits: 2_000, valueSen: 1_800 } },
    });
    expect(rows.get(at.pavilion)).toEqual({
      stockLocationId: at.pavilion,
      outletId: at.pavilionOutlet,
      trading: 'live',
      openingBalance: null,
      movements: 2,
      openCountId: null,
      countedOn: {},
      items: { [ids.beef]: { baseUnits: 19_500, valueSen: 59_475 }, [ids.drink]: { baseUnits: 24, valueSen: 2_640 } },
      lastAverageFrom: { [ids.beef]: { baseUnits: 19_500, valueSen: 59_475 }, [ids.drink]: { baseUnits: 24, valueSen: 2_640 } },
    });
  });

  it('moving stock between locations never changes the group total by a sen: what left is on hand somewhere or in transit', () => {
    const before = valueOf(rebuild(stockOnHand, fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [...stockInStream])).get(ids.trx)?.items);
    const onHand = [...rebuild(stockOnHand, stream).values()].reduce((sum, row) => sum + valueOf(row.items), 0);
    const inTransit = [...rebuild(stockInTransit, stream).values()].flatMap((row) => row.lines).reduce((sum, line) => sum + line.valueSen, 0);
    expect(before).toBe(298_600);
    expect(onHand + inTransit).toBe(before);
  });

  it('stock-in-transit: a transfer holds what is still on the way and the day it left; a short line stays in transit, a full or extra receipt and a withdrawal leave nothing', () => {
    const rows = rebuild(stockInTransit, stream);
    expect(rows.get(at.short)).toMatchObject({ fromStockLocationId: ids.trx, toStockLocationId: at.pavilion, inTransit: true, sentDay: '2027-01-13', lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', baseUnits: 500, valueSen: 1_525 }] });
    expect(rows.get(at.sentBack)).toMatchObject({ inTransit: false, lines: [] });
    expect(rows.get(at.extra)).toMatchObject({ inTransit: false, lines: [] });
  });

  it('transfers: each keeps what was sent beside what was received, and names the difference', () => {
    const rows = rebuild(transfers, stream);
    expect(rows.get(at.short)).toMatchObject({
      state: 'received',
      outletOrderId: at.firstOrder,
      sentDay: '2027-01-13',
      receivedDay: '2027-01-14',
      lines: [
        { lineNumber: 1, baseUnitsSent: 10_000, costSen: 30_500, outletOrderLineNumber: 1, baseUnitsReceived: 9_500, discrepancyBaseUnits: -500 },
        { lineNumber: 2, baseUnitsSent: 24, costSen: 2_640, outletOrderLineNumber: 2, baseUnitsReceived: 24, discrepancyBaseUnits: null },
      ],
    });
    expect(rows.get(at.sentBack)).toMatchObject({ state: 'withdrawn', reason: 'Sent in error', receivedDay: null, lines: [{ baseUnitsReceived: null }] });
    expect(rows.get(at.extra)).toMatchObject({ state: 'received', outletOrderId: null, lines: [{ baseUnitsSent: 10_000, baseUnitsReceived: 10_500, discrepancyBaseUnits: 500 }] });
  });

  it('outlet-orders: placed, sent with the shortfall per line, received; withdrawn with its reason; a withdrawn transfer puts its order back to placed', () => {
    const rows = rebuild(outletOrders, stream);
    expect(rows.get(at.firstOrder)).toMatchObject({
      stockLocationId: at.pavilion,
      fromStockLocationId: ids.trx,
      state: 'received',
      transferId: at.short,
      lines: [
        { lineNumber: 1, baseUnitsOrdered: 10_000, baseUnitsSent: 10_000, shortfall: 0 },
        { lineNumber: 2, baseUnitsOrdered: 48, baseUnitsSent: 24, shortfall: 24 },
      ],
    });
    expect(rows.get(at.secondOrder)).toMatchObject({ state: 'placed', transferId: null, lines: [{ baseUnitsSent: null, shortfall: null }] });
    expect(rows.get(at.thirdOrder)).toMatchObject({ state: 'withdrawn', reason: 'Ordered twice', lines: [{ baseUnitsOrdered: 1_000, baseUnitsSent: null }] });
  });

  it('stock-movements: each side of a transfer is a movement at its location, naming the transfer and where it went from and to; a receipt shows what joined', () => {
    const rows = rebuild(stockMovements, stream);
    expect(rows.get(at.movements.sent)).toMatchObject({ kind: 'transfer sent', stockLocationId: ids.trx, supplierId: null, transfer: { transferId: at.short, fromStockLocationId: ids.trx, toStockLocationId: at.pavilion } });
    expect(rows.get(at.movements.withdrawn)).toMatchObject({ kind: 'transfer withdrawn', stockLocationId: ids.trx, lines: [{ stockItemId: ids.chilli, baseUnits: 2_000, costSen: 1_800 }] });
    expect(rows.get(at.movements.extraReceived)).toMatchObject({ kind: 'transfer received', stockLocationId: at.pavilion, transfer: { transferId: at.extra, fromStockLocationId: ids.trx, toStockLocationId: at.pavilion }, lines: [{ baseUnits: 10_000, costSen: 30_500 }] });
    expect(rows.get(ids.opening)).toMatchObject({ kind: 'opening balance', transfer: null });
  });
});

describe('wms ledger: stock out at the weighted average', () => {
  it('takes whole sen, rounded half up, and all of the value with the last unit', () => {
    expect(take({ baseUnits: 80_000, valueSen: 244_000 }, 10_000)).toEqual({ left: { baseUnits: 70_000, valueSen: 213_500 }, costSen: 30_500 });
    expect(take({ baseUnits: 3, valueSen: 100 }, 1)).toEqual({ left: { baseUnits: 2, valueSen: 67 }, costSen: 33 });
    expect(take({ baseUnits: 3, valueSen: 100 }, 2)).toEqual({ left: { baseUnits: 1, valueSen: 33 }, costSen: 67 });
    expect(take({ baseUnits: 3, valueSen: 100 }, 3)).toEqual({ left: { baseUnits: 0, valueSen: 0 }, costSen: 100 });
    expect(take({ baseUnits: 2, valueSen: 1 }, 1).costSen).toBe(1);
  });

  it('stays exact past the doubles: ten tonnes in grams worth half a billion ringgit', () => {
    expect(take({ baseUnits: 9_999_999, valueSen: 49_999_999_999 }, 3_333_333).costSen).toBe(16_666_666_666);
  });

  it('never takes more than is held', () => {
    expect(() => take({ baseUnits: 1_000, valueSen: 3_000 }, 1_001)).toThrow();
  });

  it('taken one unit at a time, the costs add up to the value held', () => {
    let position = { baseUnits: 7, valueSen: 1_000 };
    let taken = 0;
    while (position.baseUnits > 0) {
      const out = take(position, 1);
      taken += out.costSen;
      position = out.left;
    }
    expect(taken).toBe(1_000);
    expect(position).toEqual({ baseUnits: 0, valueSen: 0 });
  });
});
