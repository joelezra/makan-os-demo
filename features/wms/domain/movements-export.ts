import { z } from 'zod';
import { Actor, Instant, OutletId, StockLocationId, StockMonth, defineDownload, defineProjection, type DownloadCell } from '@makan/contracts';
import { CalendarDate, LineNumber, StockMovementId } from './movement.ts';
import { BaseUnit, StockItemId, SupplierId, stockItems, stockLocations, suppliers } from './setup.ts';
import { DocumentNumber, MovementKind, OpeningBalanceRecorded, SupplierDeliveryRecorded } from './stock-in.ts';
import { OutletSalesRecorded } from './sales.ts';
import { CountFinished } from './count.ts';
import { StockMovementCorrected, correctionSign } from './correction.ts';
import { monthOf } from './stock-month.values.ts';
import { TransferDifferenceOutcome, TransferDifferenceResolved, TransferId, TransferReceived, TransferSent, TransferWithdrawn } from './transfer.ts';
import { WasteReasonKey, WasteRecorded } from './waste.ts';

const MovementLineOut = z.object({ lineNumber: LineNumber, stockItemId: StockItemId, baseUnit: BaseUnit, baseUnits: z.number().int(), costSen: z.number().int() });

const MonthMovement = z.object({
  movementId: StockMovementId,
  kind: MovementKind,
  day: CalendarDate,
  outletId: OutletId.nullable(),
  supplierId: SupplierId.nullable(),
  documentNumber: DocumentNumber.nullable(),
  transferId: TransferId.nullable(),
  fromStockLocationId: StockLocationId.nullable(),
  toStockLocationId: StockLocationId.nullable(),
  wasteReason: WasteReasonKey.nullable(),
  transferDifferenceOutcome: TransferDifferenceOutcome.nullable(),
  correctsMovementId: StockMovementId.nullable(),
  lines: z.array(MovementLineOut),
  recordedBy: Actor,
  recordedAt: Instant,
});

const kindOf = {
  'opening balance recorded': MovementKind.enum['opening balance'],
  'supplier delivery recorded': MovementKind.enum['supplier delivery'],
  'transfer sent': MovementKind.enum['transfer sent'],
  'transfer withdrawn': MovementKind.enum['transfer withdrawn'],
  'transfer received': MovementKind.enum['transfer received'],
  'waste recorded': MovementKind.enum.waste,
  'transfer difference resolved': MovementKind.enum['transfer difference'],
  'outlet sales recorded': MovementKind.enum['outlet sales'],
  'count finished': MovementKind.enum.count,
  'stock movement corrected': MovementKind.enum.correction,
} as const;

const stockMonthMovements = defineProjection({
  name: 'stock-month-movements',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['stockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['stockLocationId'] } },
  intent:
    "Every stock movement at each stock location in each stock month, by day: its kind, outlet, supplier and document, transfer with where it went from and to, waste's reason, a transfer difference's outcome, the movement a correction names, who recorded it and when, and each numbered line with its item, base unit, quantity in base units and cost in sen, signed in or out (a transfer difference that moves no stock on hand has its lines at zero).",
  consumes: [OpeningBalanceRecorded, SupplierDeliveryRecorded, TransferSent, TransferWithdrawn, TransferReceived, WasteRecorded, TransferDifferenceResolved, OutletSalesRecorded, CountFinished, StockMovementCorrected],
  row: z.object({ stockLocationId: StockLocationId, month: StockMonth, movements: z.array(MonthMovement) }),
  query: z.object({ stockLocationId: StockLocationId.optional(), month: StockMonth.optional() }),
  keyOf: (event) => `${event.payload.stockLocationId}:${monthOf(event.payload.day)}`,
  apply: (row, event) => {
    const { movementId, stockLocationId, outletId, day } = event.payload;
    const delivery = event.kind === 'supplier delivery recorded' ? event.payload : null;
    const resolved = event.kind === 'transfer difference resolved' ? event.payload : null;
    const transfer =
      event.kind === 'transfer sent' || event.kind === 'transfer withdrawn'
        ? { transferId: event.payload.transferId, fromStockLocationId: stockLocationId, toStockLocationId: event.payload.toStockLocationId }
        : event.kind === 'transfer received'
          ? { transferId: event.payload.transferId, fromStockLocationId: event.payload.fromStockLocationId, toStockLocationId: stockLocationId }
          : resolved !== null
            ? { transferId: resolved.transferId, fromStockLocationId: resolved.fromStockLocationId, toStockLocationId: resolved.toStockLocationId }
            : { transferId: null, fromStockLocationId: null, toStockLocationId: null };
    const out = event.kind === 'transfer sent' || event.kind === 'waste recorded' ? -1 : 1;
    const lines =
      event.kind === 'transfer received'
        ? event.payload.lines.map(({ lineNumber, stockItemId, baseUnit, baseUnitsReceived, baseUnitsSent, costSen }) => ({ lineNumber, stockItemId, baseUnit, baseUnits: Math.min(baseUnitsReceived, baseUnitsSent), costSen }))
        : event.kind === 'stock movement corrected'
          ? event.payload.lines.map(({ lineNumber, stockItemId, baseUnit, changeBaseUnits, changeSen, stockChange }) => {
              const sign = correctionSign(event.payload.correctsMovementKind);
              return stockChange === 'none' ? { lineNumber, stockItemId, baseUnit, baseUnits: 0, costSen: 0 } : { lineNumber, stockItemId, baseUnit, baseUnits: sign * changeBaseUnits, costSen: sign * changeSen };
            })
        : event.kind === 'count finished'
          ? event.payload.lines
              .filter((line) => line.differenceBaseUnits !== 0)
              .map(({ lineNumber, stockItemId, baseUnit, differenceBaseUnits, differenceSen }) => ({ lineNumber, stockItemId, baseUnit, baseUnits: differenceBaseUnits, costSen: Math.sign(differenceBaseUnits) * differenceSen }))
        : event.kind === 'outlet sales recorded'
          ? [
              ...event.payload.givenBack.map(({ lineNumber, stockItemId, baseUnit, baseUnits, costSen }) => ({ lineNumber, stockItemId, baseUnit, baseUnits, costSen })),
              ...event.payload.lines.map(({ lineNumber, stockItemId, baseUnit, baseUnits, costSen }) => ({ lineNumber, stockItemId, baseUnit, baseUnits: -baseUnits, costSen: -costSen })),
            ]
          : event.kind === 'transfer difference resolved'
          ? [
              {
                lineNumber: event.payload.lineNumber,
                stockItemId: event.payload.stockItemId,
                baseUnit: event.payload.baseUnit,
                baseUnits: event.payload.stockChange === 'up' ? Math.abs(event.payload.differenceBaseUnits) : event.payload.stockChange === 'down' ? -Math.abs(event.payload.differenceBaseUnits) : 0,
                costSen: event.payload.stockChange === 'up' ? event.payload.differenceSen : event.payload.stockChange === 'down' ? -event.payload.differenceSen : 0,
              },
            ]
          : event.payload.lines.map(({ lineNumber, stockItemId, baseUnit, baseUnits, costSen }) => ({ lineNumber, stockItemId, baseUnit, baseUnits: out * baseUnits, costSen: out * costSen }));
    const movement = {
      movementId,
      kind: kindOf[event.kind],
      day,
      outletId,
      supplierId: delivery?.supplierId ?? null,
      documentNumber: delivery?.documentNumber ?? null,
      ...transfer,
      wasteReason: event.kind === 'waste recorded' ? event.payload.reason : null,
      transferDifferenceOutcome: resolved?.outcome ?? null,
      correctsMovementId: event.kind === 'outlet sales recorded' ? event.payload.replaces : event.kind === 'stock movement corrected' ? event.payload.correctsMovementId : null,
      lines,
      recordedBy: event.actor,
      recordedAt: event.eventTime,
    };
    const movements = [...(row?.movements ?? []).filter((held) => held.movementId !== movementId), movement].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.recordedAt < b.recordedAt ? -1 : a.recordedAt > b.recordedAt ? 1 : 0));
    return { stockLocationId, month: StockMonth.parse(monthOf(day)), movements };
  },
});

export const movementsExportProjections = [stockMonthMovements] as const;

const HEADERS = [
  'stock location',
  'outlet',
  'day',
  'kind',
  'movement id',
  'line number',
  'item code',
  'stock item',
  'base unit',
  'quantity',
  'cost (sen)',
  'supplier code',
  'document number',
  'transfer id',
  'from stock location',
  'to stock location',
  'waste reason',
  'transfer difference outcome',
  'corrects movement id',
  'recorded by (staff id)',
  'recorded at',
] as const;

const whoOf = (actor: z.infer<typeof Actor>): string => ('staffId' in actor ? actor.staffId : actor.kind);

/**
 * Every movement of one stock month at one stock location as a file (wms.md
 * 7.7): one row per line, signed in or out, quantity in the base unit and
 * cost in sen, with the outlet and day to join it to sales and the item code
 * to join it to the item. The stock month need not be closed: an open one
 * exports what it holds so far. `recorded by` is the staff id, or the kind of
 * actor that is not a person.
 */
export const movementsExport = defineDownload({
  name: 'movements-export',
  intent: "Every stock movement of one stock month at one stock location, one row per line, as a file to join with sales by outlet, day and item.",
  projection: stockMonthMovements,
  seam: null,
  refuses: [],
  async render(row, { madeAt, read }) {
    const locationName = async (id: string | null) => (id === null ? null : ((await read(stockLocations, id))?.name ?? id));
    const itemIds = [...new Set(row.movements.flatMap((movement) => movement.lines.map((line) => line.stockItemId)))];
    const items = new Map(await Promise.all(itemIds.map(async (id) => [id, await read(stockItems, id)] as const)));
    const supplierIds = [...new Set(row.movements.flatMap((movement) => (movement.supplierId === null ? [] : [movement.supplierId])))];
    const supplierCodes = new Map(await Promise.all(supplierIds.map(async (id) => [id, (await read(suppliers, id))?.code ?? id] as const)));
    const placeIds = [...new Set([row.stockLocationId, ...row.movements.flatMap((movement) => [movement.fromStockLocationId, movement.toStockLocationId].filter((id) => id !== null))])];
    const places = new Map(await Promise.all(placeIds.map(async (id) => [id, await locationName(id)] as const)));
    const here = places.get(row.stockLocationId) ?? row.stockLocationId;
    const rows = row.movements.flatMap((movement) =>
      movement.lines.map((line): readonly DownloadCell[] => [
        here,
        movement.outletId,
        movement.day,
        movement.kind,
        movement.movementId,
        line.lineNumber,
        items.get(line.stockItemId)?.code ?? line.stockItemId,
        items.get(line.stockItemId)?.name ?? null,
        line.baseUnit,
        line.baseUnits,
        line.costSen,
        movement.supplierId === null ? null : (supplierCodes.get(movement.supplierId) ?? movement.supplierId),
        movement.documentNumber,
        movement.transferId,
        movement.fromStockLocationId === null ? null : (places.get(movement.fromStockLocationId) ?? movement.fromStockLocationId),
        movement.toStockLocationId === null ? null : (places.get(movement.toStockLocationId) ?? movement.toStockLocationId),
        movement.wasteReason,
        movement.transferDifferenceOutcome,
        movement.correctsMovementId,
        whoOf(movement.recordedBy),
        movement.recordedAt,
      ]),
    );
    return {
      fileName: `WMS-${row.stockLocationId.slice(-8).toUpperCase()}-${row.month.replace('-', '')}-movements.xlsx`,
      sheets: [
        { name: 'Movements', rows: [HEADERS, ...rows] },
        { name: 'About', rows: [['Stock location', here], ['Stock month', row.month], ['Made at', madeAt]] },
      ],
    };
  },
});
