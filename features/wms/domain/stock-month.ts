import { z } from 'zod';
import { LegalEntityId, OPERATIONS_GATE, OutletId, StockLocationId, StockMonth, defineCommand, defineEvent, defineProjection } from '@makan/contracts';
import { EMPTY, add, remove } from './ledger.ts';
import { CalendarDate, LineNumber, Position, STOCK_MOVEMENT_KIND, TradingMode } from './movement.ts';
import { StockItemId } from './setup.ts';
import { OpeningBalanceRecorded, SupplierDeliveryRecorded, movesNoStock } from './stock-in.ts';
import { StockMovementCorrected, correctionSign } from './correction.ts';
import { OutletSalesRecorded } from './sales.ts';
import { lastDayOf, monthOf } from './stock-month.values.ts';
import { TransferDifferenceResolved, TransferId, TransferReceived, TransferSent, TransferWithdrawn } from './transfer.ts';
import { WasteRecorded } from './waste.ts';
import { CountFinished } from './count.ts';

const CloseStockMonth = defineCommand({
  kind: 'close stock month',
  intent:
    "Closes a stock month at one stock location (wms.md 7.8, wms.period-lock): its closing stock, each item's quantity and value in sen at the month's last day, and the stock it sent that was still in transit then, are fixed and stated, for the month-end pack and accounts. Months close in order, and the first close at a location closes every month before it too. From then a movement dated in a closed month is refused there, and a correction lands in the open month; a closed month never reopens. WMS's own lock, apart from AutoCount's period lock. Refused, with nothing recorded: a location the group does not have; a month not yet over there; a month closed already; a month with an earlier one still open after the last close; an outlet trading under no legal entity on the month's last day.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ stockLocationId: StockLocationId, month: StockMonth }),
});

export const stockMonthCommands = [CloseStockMonth] as const;

const ClosingLine = z.object({ stockItemId: StockItemId, baseUnits: z.number().int(), valueSen: z.number().int() });

const InTransitLine = z.object({ lineNumber: LineNumber, stockItemId: StockItemId, baseUnits: z.number().int().min(1), valueSen: z.number().int().min(0) });

const InTransitAtClose = z.object({ transferId: TransferId, toStockLocationId: StockLocationId, sentDay: CalendarDate, lines: z.array(InTransitLine).min(1) });

const total = (lines: readonly { valueSen: number }[]) => lines.reduce((sum, line) => sum + line.valueSen, 0);

export const StockMonthClosed = defineEvent({
  kind: 'stock month closed',
  version: 1,
  intent:
    "A stock month closed at a stock location: on the month's last day, each item it held with its quantity in base units and its value in sen at weighted average cost, and their total; each transfer it had sent and not yet received then, with its lines still on the way and their value at the cost they left with, and their total; stamped with the location's outlet, trading mode, and the legal entity that owned its stock that day.",
  payload: z
    .object({
      stockLocationId: StockLocationId,
      outletId: OutletId.nullable(),
      trading: TradingMode,
      legalEntityId: LegalEntityId,
      month: StockMonth,
      closingStock: z.array(ClosingLine),
      valueSen: z.number().int(),
      inTransit: z.array(InTransitAtClose),
      inTransitValueSen: z.number().int().min(0),
    })
    .refine((closed) => closed.valueSen === total(closed.closingStock), { path: ['valueSen'], message: 'the total of the closing stock' })
    .refine((closed) => closed.inTransitValueSen === total(closed.inTransit.flatMap((transfer) => transfer.lines)), { path: ['inTransitValueSen'], message: 'the total of the stock in transit' }),
  traits: STOCK_MOVEMENT_KIND,
});

export const stockMonthEvents = [StockMonthClosed] as const;

/** Every refusal names the rule, and its detail the value that broke it. Nothing of a refused command lands. */
export const stockMonthCommandEntries = {
  'close stock month': { command: CloseStockMonth, emits: ['stock month closed'], refuses: ['unknown stock location', 'stock month not over', 'stock month already closed', 'earlier stock month open', 'no legal entity'] },
} as const;

export const stockMonthEventEntries = {
  'stock month closed': StockMonthClosed,
} as const;

const MonthEnd = z.object({ month: StockMonth, items: z.record(StockItemId, Position) });

const Sent = z.object({ transferId: TransferId, day: CalendarDate, withdrawnDay: CalendarDate.nullable() });

const StockMonthsRow = z.object({ stockLocationId: StockLocationId, closedThrough: StockMonth.nullable(), months: z.array(MonthEnd), sent: z.array(Sent) });

type Change = { readonly stockItemId: string; readonly baseUnits: number; readonly costSen: number };

const carried = (months: readonly z.infer<typeof MonthEnd>[], month: string, changes: readonly Change[]) => {
  const before = months.filter((end) => end.month < month);
  const from = months.find((end) => end.month === month) ?? { month: StockMonth.parse(month), items: before.at(-1)?.items ?? {} };
  const after = months.filter((end) => end.month > month);
  const moved = (end: z.infer<typeof MonthEnd>) => {
    const items: Record<string, z.infer<typeof Position>> = { ...end.items };
    for (const change of changes) {
      const held = items[change.stockItemId] ?? EMPTY;
      items[change.stockItemId] = change.baseUnits >= 0 ? add(held, change.baseUnits, change.costSen) : remove(held, -change.baseUnits, -change.costSen);
    }
    return { month: end.month, items };
  };
  return [...before, moved(from), ...after.map(moved)];
};

/**
 * Each stock location's stock at every month end (wms.md 7.3, 7.8), as
 * running totals: a month's end holds what every movement dated in it or
 * before left, so a month closes from one row however long ago its
 * movements were keyed. A movement dated in a month moves that month's end
 * and every later one. With it, the months closed there and the transfers
 * it sent that a close may still find in transit.
 */
export const stockMonths = defineProjection({
  name: 'stock-months',
  intent: "Each stock location's stock at each month end: every item's quantity in base units and value in sen on the month's last day, from every movement dated in that month or before; the last month closed there, if any; and the transfers it sent that may still be in transit at a month end, with the day each was withdrawn, if it was.",
  consumes: [OpeningBalanceRecorded, SupplierDeliveryRecorded, TransferSent, TransferWithdrawn, TransferReceived, WasteRecorded, TransferDifferenceResolved, OutletSalesRecorded, CountFinished, StockMovementCorrected, StockMonthClosed],
  row: StockMonthsRow,
  query: z.object({ stockLocationId: StockLocationId.optional() }),
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['stockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['stockLocationId'] } },
  keyOf: (event) => (movesNoStock(event) ? null : event.payload.stockLocationId),
  apply: (row, event) => {
    const held = row ?? { stockLocationId: event.payload.stockLocationId, closedThrough: null, months: [], sent: [] };
    if (event.kind === 'stock month closed') {
      const end = lastDayOf(event.payload.month);
      const stillOut = new Set(event.payload.inTransit.map((transfer) => transfer.transferId));
      return { ...held, closedThrough: event.payload.month, sent: held.sent.filter((sent) => stillOut.has(sent.transferId) || sent.day > end) };
    }
    const changes: readonly Change[] =
      event.kind === 'transfer sent' || event.kind === 'waste recorded'
        ? event.payload.lines.map((line) => ({ stockItemId: line.stockItemId, baseUnits: -line.baseUnits, costSen: -line.costSen }))
        : event.kind === 'stock movement corrected'
          ? event.payload.lines.filter((line) => line.stockChange !== 'none').map((line) => ({ stockItemId: line.stockItemId, baseUnits: correctionSign(event.payload.correctsMovementKind) * line.changeBaseUnits, costSen: correctionSign(event.payload.correctsMovementKind) * line.changeSen }))
        : event.kind === 'count finished'
          ? event.payload.lines.filter((line) => line.differenceBaseUnits !== 0).map((line) => ({ stockItemId: line.stockItemId, baseUnits: line.differenceBaseUnits, costSen: Math.sign(line.differenceBaseUnits) * line.differenceSen }))
        : event.kind === 'transfer difference resolved'
          ? [{ stockItemId: event.payload.stockItemId, baseUnits: (event.payload.stockChange === 'up' ? 1 : -1) * Math.abs(event.payload.differenceBaseUnits), costSen: (event.payload.stockChange === 'up' ? 1 : -1) * event.payload.differenceSen }]
          : event.kind === 'transfer received'
          ? event.payload.lines.map((line) => ({ stockItemId: line.stockItemId, baseUnits: Math.min(line.baseUnitsReceived, line.baseUnitsSent), costSen: line.costSen }))
          : event.kind === 'outlet sales recorded'
            ? [...event.payload.givenBack.map((line) => ({ stockItemId: line.stockItemId, baseUnits: line.baseUnits, costSen: line.costSen })), ...event.payload.lines.map((line) => ({ stockItemId: line.stockItemId, baseUnits: -line.baseUnits, costSen: -line.costSen }))]
            : event.payload.lines.map((line) => ({ stockItemId: line.stockItemId, baseUnits: line.baseUnits, costSen: line.costSen }));
    const months = carried(held.months, monthOf(event.payload.day), changes);
    if (event.kind === 'transfer sent') return { ...held, months, sent: [...held.sent, { transferId: event.payload.transferId, day: event.payload.day, withdrawnDay: null }] };
    if (event.kind === 'transfer withdrawn') return { ...held, months, sent: held.sent.map((sent) => (sent.transferId === event.payload.transferId ? { ...sent, withdrawnDay: event.payload.day } : sent)) };
    return { ...held, months };
  },
});

export const stockMonthProjections = [stockMonths] as const;
