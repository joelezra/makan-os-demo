import { ids } from './stock-in-fixture.ts';

const id = (tail: string) => `0192a1b2-0000-7000-8000-${tail.padStart(12, '0')}`;
export const at = { pavilion: id('c003'), pavilionOutlet: id('c0d2'), firstOrder: id('e101'), secondOrder: id('e102'), thirdOrder: id('e103'), short: id('f101'), sentBack: id('f102'), extra: id('f103'), movements: { sent: id('d101'), withdrawn: id('d103'), extraReceived: id('d106') } } as const;

const movement = (movementId: string, stockLocationId: string, outletId: string, day: string) => ({ movementId: id(movementId), stockLocationId, outletId, trading: 'live', legalEntityId: ids.entity, day, proof: [], suggestionId: null, receivedAt: null }) as const;
const atTrx = (movementId: string, day: string) => movement(movementId, ids.trx, ids.trxOutlet, day);
const atPavilion = (movementId: string, day: string) => movement(movementId, at.pavilion, at.pavilionOutlet, day);
const ordered = (outletOrderId: string, lines: readonly object[]) => ({ kind: 'outlet order placed', payload: { outletOrderId, stockLocationId: at.pavilion, outletId: at.pavilionOutlet, trading: 'live', fromStockLocationId: ids.trx, lines } });
const received = (lineNumber: number, stockItemId: string, sent: readonly [number, number], baseUnitsReceived: number, costSen: number) => ({
  lineNumber,
  stockItemId,
  baseUnit: stockItemId === ids.drink ? 'piece' : 'gram',
  baseUnitsSent: sent[0],
  costSenSent: sent[1],
  baseUnitsReceived,
  costSen,
  keyed: null,
  discrepancyBaseUnits: baseUnitsReceived === sent[0] ? null : baseUnitsReceived - sent[0],
});

/**
 * Transfer events for the projection tests, after the stock-in stream, where
 * TRX, standing in for the warehouse, holds beef 80 kg worth RM 2,440, 480
 * cans worth RM 528 and chilli 2 kg worth RM 18. Pavilion orders beef and
 * drink; TRX sends 10 kg of beef (RM 305.00) and one carton (RM 26.40), of
 * which 9.5 kg and the carton arrive. A second order's chilli is sent, then
 * withdrawn as sent in error. A third transfer of 10 kg of beef is received
 * as 10.5 kg.
 */
export const transferStream = [
  ordered(at.firstOrder, [
    { lineNumber: 1, stockItemId: ids.beef, baseUnits: 10_000, baseUnit: 'gram', keyed: null },
    { lineNumber: 2, stockItemId: ids.drink, baseUnits: 48, baseUnit: 'piece', keyed: { pack: 'carton', perPack: 24, count: 2 } },
  ]),
  ordered(at.secondOrder, [{ lineNumber: 1, stockItemId: ids.chilli, baseUnits: 2_000, baseUnit: 'gram', keyed: null }]),
  ordered(at.thirdOrder, [{ lineNumber: 1, stockItemId: ids.beef, baseUnits: 1_000, baseUnit: 'gram', keyed: null }]),
  { kind: 'outlet order withdrawn', payload: { outletOrderId: at.thirdOrder, reason: 'Ordered twice' } },
  {
    kind: 'transfer sent',
    payload: {
      ...atTrx('d101', '2027-01-13'),
      transferId: at.short,
      toStockLocationId: at.pavilion,
      outletOrderId: at.firstOrder,
      lines: [
        { lineNumber: 1, stockItemId: ids.beef, baseUnits: 10_000, baseUnit: 'gram', costSen: 30_500, keyed: null, outletOrderLineNumber: 1 },
        { lineNumber: 2, stockItemId: ids.drink, baseUnits: 24, baseUnit: 'piece', costSen: 2_640, keyed: { pack: 'carton', perPack: 24, count: 1 }, outletOrderLineNumber: 2 },
      ],
    },
  },
  { kind: 'transfer sent', payload: { ...atTrx('d102', '2027-01-13'), transferId: at.sentBack, toStockLocationId: at.pavilion, outletOrderId: at.secondOrder, lines: [{ lineNumber: 1, stockItemId: ids.chilli, baseUnits: 2_000, baseUnit: 'gram', costSen: 1_800, keyed: null, outletOrderLineNumber: 1 }] } },
  { kind: 'transfer withdrawn', payload: { ...atTrx('d103', '2027-01-13'), transferId: at.sentBack, toStockLocationId: at.pavilion, outletOrderId: at.secondOrder, reason: 'Sent in error', lines: [{ lineNumber: 1, stockItemId: ids.chilli, baseUnits: 2_000, baseUnit: 'gram', costSen: 1_800, keyed: null, outletOrderLineNumber: 1 }] } },
  { kind: 'transfer received', payload: { ...atPavilion('d104', '2027-01-14'), transferId: at.short, fromStockLocationId: ids.trx, outletOrderId: at.firstOrder, lines: [received(1, ids.beef, [10_000, 30_500], 9_500, 28_975), received(2, ids.drink, [24, 2_640], 24, 2_640)] } },
  { kind: 'transfer sent', payload: { ...atTrx('d105', '2027-01-14'), transferId: at.extra, toStockLocationId: at.pavilion, outletOrderId: null, lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnits: 10_000, baseUnit: 'gram', costSen: 30_500, keyed: null, outletOrderLineNumber: null }] } },
  { kind: 'transfer received', payload: { ...atPavilion('d106', '2027-01-15'), transferId: at.extra, fromStockLocationId: ids.trx, outletOrderId: null, lines: [received(1, ids.beef, [10_000, 30_500], 10_500, 30_500)] } },
];
