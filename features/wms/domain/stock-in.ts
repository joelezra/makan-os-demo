import { z } from 'zod';
import { OPERATIONS_GATE, STOCK_LOCATION_GATE, Actor, GROUP_ROW, Instant, OutletId, PurchaseOrderId, PurchaseOrderLineId, StockLocationId, SupplierNoticeId, defineCommand, defineEvent, defineProjection } from '@makan/contracts';
import { EMPTY, add, remove } from './ledger.ts';
import { GpsReading } from './location-check.ts';
import { BaseUnits, BaseUnitsGiven, CalendarDate, CostSen, LineNumber, ListPage, MovementFields, MovementLine, PackGiven, PerPack, Position, ProofGiven, STOCK_MOVEMENT_KIND, StockMovementId, TradingMode, numbered, proofOfItsLines } from './movement.ts';
import { BaseUnit, PackName, StockItemId, SupplierId } from './setup.ts';
import { DOCUMENT_KINDS, MOST_LINE_SEN, MOST_MOVEMENT_LINES, MOST_STOCK_IN_CHARS, QUANTITIES_FROM, REJECT_REASONS, documentNumberFold } from './stock-in.values.ts';
import { OutletSalesRecorded } from './sales.ts';
import { TransferDifferenceOutcome, TransferDifferenceResolved, TransferSent, TransferId, TransferReceived, TransferWithdrawn } from './transfer.ts';
import { WasteReasonKey, WasteRecorded } from './waste.ts';
import { CountFinished, CountId, CountStarted, CountWithdrawn } from './count.ts';
import { CorrectionReason, StockMovementCorrected, correctionSign } from './correction.ts';

const TaxSen = z.number().int().min(0).max(MOST_LINE_SEN);

const HundredthsSen = z.number().int().min(0).max(MOST_LINE_SEN * 100);

const UnitPriceGiven = z.object({ hundredthsSen: HundredthsSen, per: z.union([z.object({ pack: PackName }), z.object({ baseUnits: PerPack })]) });

const UnitPrice = z.object({ hundredthsSen: HundredthsSen, perBaseUnits: PerPack, pack: PackName.nullable() });

export const DocumentNumber = z
  .string()
  .trim()
  .min(1)
  .max(MOST_STOCK_IN_CHARS.documentNumber)
  .regex(/[\p{L}\p{N}]/u)
  .brand<'DocumentNumber'>();

const SupplierItemCode = z.string().trim().min(1).max(MOST_STOCK_IN_CHARS.supplierItemCode).brand<'SupplierItemCode'>();

const LotCode = z.string().trim().min(1).max(MOST_STOCK_IN_CHARS.lot).brand<'LotCode'>();

const TaxType = z.string().regex(/^[0-9A-Z]{1,2}$/).brand<'TaxType'>();
const ClassificationCode = z.string().regex(/^\d{3}$/).brand<'ClassificationCode'>();

const QuantitiesFrom = z.enum(QUANTITIES_FROM);
const DocumentKind = z.enum(DOCUMENT_KINDS);
const RejectReason = z.enum(REJECT_REASONS);

const Rejected = z.object({ baseUnits: BaseUnits, reason: RejectReason });

const OpeningBalanceLineGiven = z.object({
  stockItemId: StockItemId,
  baseUnits: BaseUnitsGiven,
  costSen: CostSen,
  pack: PackGiven.nullable().default(null),
  lot: LotCode.nullable().default(null),
  expiry: CalendarDate.nullable().default(null),
});

const SupplierDeliveryLineGiven = OpeningBalanceLineGiven.extend({
  supplierItemCode: SupplierItemCode.nullable().default(null),
  documentBaseUnits: BaseUnits.nullable().default(null),
  rejected: Rejected.nullable().default(null),
  unitPrice: UnitPriceGiven.nullable().default(null),
  taxSen: TaxSen.nullable().default(null),
  taxType: TaxType.nullable().default(null),
  classification: ClassificationCode.nullable().default(null),
  purchaseOrderLineId: PurchaseOrderLineId.nullable().default(null),
});

export const RecordOpeningBalance = defineCommand({
  kind: 'record opening balance',
  intent:
    "A stock location that starts with stock already on its shelves records it once (wms.md 3.1): each item with its quantity in base units and its cost in sen, the line's total, the pack it was keyed in, and its lot and expiry (asked for, and needed, only for an item that keeps them). The day is the day the stock was taken (the outlet's business day, the market's date at a warehouse), today if not given; a day in the future is refused. Its stock on hand and stock value start from that figure, and an item it leaves out starts at zero. A location that has its opening balance refuses a second (`opening balance already recorded`, judged first); one with none that has had any other movement refuses one (`stock already moved`): a wrong one will be put right by a correction (board task #133, not built), the original kept. Proof may come with it: at most 10 photos and one voice message, each medium once (reserved for phone receiving, #409). A line whose base units or pack count is zero (`quantity of zero`), an item not on the list or taken off it, a pack the item does not have, and a lot and expiry missing or given where the item keeps none are refused, and nothing is recorded.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z
    .object({ stockLocationId: StockLocationId, day: CalendarDate.optional(), lines: z.array(OpeningBalanceLineGiven).min(1).max(MOST_MOVEMENT_LINES), proof: ProofGiven.default([]) })
    .refine(proofOfItsLines, { path: ['proof'], message: 'proof of a line names a line of the movement' }),
});

const RecordSupplierDelivery = defineCommand({
  kind: 'record supplier delivery',
  intent:
    "A supplier's delivery is recorded at the stock location that received it, the warehouse or an outlet (wms.md 3.2), whole in one body, so a reading of the supplier's document can be proposed as one: the supplier; its document's kind, number, date and total as printed (tax included); where the quantities came from (counted at the door, or the document when keyed after the fact: set by the way in, never defaulted); the day it arrived (today if not given; a day in the future, or one before the location's opening balance, is refused); and each line with its item, quantity taken in, in base units, cost in sen (the line's total before tax), the pack it was keyed in, and what the document says of it: the supplier's own code for the item, the quantity it states, the lot and expiry (asked for, and needed, only for an item that keeps them), the quantity turned away at the door with its reason, the unit price as printed, the tax, its type and classification. Lines are numbered from 1 in the order given; the same item may come on two lines (two lots). Stock on hand there goes up by exactly each line's quantity taken in. Proof may come with it: at most 10 photos and one voice message, each medium once (reserved for phone receiving, #409). A line taken in at zero costs zero: what the supplier charged for goods turned away or short belongs to its invoice and credit note (board task #267). For each line: `quantity of zero` when nothing came, nothing was turned away and the document states no quantity, or when base units came but the pack count is zero; `cost or pack on nothing taken in` when nothing came (part turned away, or all of it short) and the line still has a cost or a pack of any count; `unit price does not match cost` when the printed price misses the line's cost before tax by more than half a sen, on a line keyed in the pack the price names, the price times that pack's count (so a weighed carton agrees), on any other line the price times the base units taken in over the base units it is per (a price per a pack the item does not have is `unknown pack`, a line keyed with no pack is never refused as `unknown pack` when the item has the pack the price names; whether a price printed with tax, or before a line discount, is refused or kept for information only is Joel's to decide, and changes only the decider). A delivery with no document kind and number is refused (`supplier document needed`), as is one whose quantities came from the document but names none: the event keeps room for a delivery with no paper (a cash or market purchase), so lifting that rule needs no new event. Those, an item not on the list or taken off it, a pack the item does not have, a supplier not on the list or no longer used, and a document of the same supplier, kind and number recorded already (case, spaces and punctuation aside; leading zeros kept) are refused, and nothing is recorded. A stock station's phone sends its GPS reading with it (`gpsReading`, null when it has none): the record keeps only how far that is from the stock location's map point, and under the group's location check (`set stock station location check`) a record away from it, or with no reading, is flagged or, if the owner chose to, refused; a reading taken more than 2 minutes before the command counts as away (`away from stock location`, `no gps reading`). Staff and the system send none. It may name the purchase order it answers and, per line, the order line (the buying side reads them); WMS keeps them as given and never refuses a delivery for them, since WMS sells alone and holds no orders.",
  actorKinds: ['staff', 'system', 'device'],
  staff: STOCK_LOCATION_GATE,
  schema: z
    .object({
      stockLocationId: StockLocationId,
      supplierId: SupplierId,
      documentKind: DocumentKind.nullable(),
      documentNumber: DocumentNumber.nullable(),
      documentDate: CalendarDate.nullable().default(null),
      documentTotalSen: z.number().int().min(0).max(MOST_LINE_SEN * MOST_MOVEMENT_LINES).nullable().default(null),
      quantitiesFrom: QuantitiesFrom,
      purchaseOrderId: PurchaseOrderId.nullable().default(null),
      day: CalendarDate.optional(),
      lines: z.array(SupplierDeliveryLineGiven).min(1).max(MOST_MOVEMENT_LINES),
      proof: ProofGiven.default([]),
      gpsReading: GpsReading.nullable().default(null),
    })
    .refine(proofOfItsLines, { path: ['proof'], message: 'proof of a line names a line of the movement' })
    .refine((given) => given.purchaseOrderId !== null || given.lines.every((line) => line.purchaseOrderLineId === null), { path: ['purchaseOrderId'], message: 'a purchase order line comes with its purchase order' }),
});

export const stockInCommands = [RecordOpeningBalance, RecordSupplierDelivery] as const;

const OpeningBalanceLine = MovementLine.extend({ lot: LotCode.nullable(), expiry: CalendarDate.nullable() });

const SupplierDeliveryLine = MovementLine.extend({
  baseUnits: BaseUnitsGiven,
  supplierItemCode: SupplierItemCode.nullable(),
  documentBaseUnits: BaseUnits.nullable(),
  lot: LotCode.nullable(),
  expiry: CalendarDate.nullable(),
  rejected: Rejected.nullable(),
  unitPrice: UnitPrice.nullable(),
  taxSen: TaxSen.nullable(),
  taxType: TaxType.nullable(),
  classification: ClassificationCode.nullable(),
  purchaseOrderLineId: PurchaseOrderLineId.nullable(),
})
  .refine((line) => line.baseUnits > 0 || line.rejected !== null || line.documentBaseUnits !== null, { path: ['baseUnits'], message: 'a line of nothing taken in is one turned away or short' })
  .refine((line) => line.baseUnits > 0 || line.costSen === 0, { path: ['costSen'], message: 'a line of nothing taken in costs nothing' })
  .refine((line) => line.baseUnits > 0 || line.keyed === null, { path: ['keyed'], message: 'a line of nothing taken in has no pack' });

/** A stock location's starting stock, recorded once. */
export const OpeningBalanceRecorded = defineEvent({
  kind: 'opening balance recorded',
  version: 1,
  intent: "A stock location's starting stock: each numbered line with its item, quantity in base units, cost in sen, and the lot and expiry of stock that keeps them, on the day it was taken, stamped with the location's outlet, trading mode and legal entity.",
  payload: MovementFields.extend({ lines: z.array(OpeningBalanceLine).min(1).max(MOST_MOVEMENT_LINES) })
    .refine((moved) => numbered(moved.lines), { path: ['lines'], message: 'lines are numbered from 1 in order' })
    .refine(proofOfItsLines, { path: ['proof'], message: 'proof of a line names a line of the movement' }),
  traits: STOCK_MOVEMENT_KIND,
});

export const SupplierDeliveryRecorded = defineEvent({
  kind: 'supplier delivery recorded',
  version: 1,
  intent:
    "A supplier's delivery received at a stock location: the supplier, its document's kind, number, date and total as printed (each none when there was no paper), where the quantities came from, the purchase order it answers, as given and the supplier's notice of it (none until the supplier portal), and each numbered line with its quantity taken in, in base units, and cost in sen before tax, as a movement, with what the document says of it; on the day it arrived, stamped with the location's outlet, trading mode and legal entity.",
  payload: MovementFields.extend({
    supplierId: SupplierId,
    documentKind: DocumentKind.nullable(),
    documentNumber: DocumentNumber.nullable(),
    documentDate: CalendarDate.nullable(),
    documentTotalSen: z.number().int().min(0).max(MOST_LINE_SEN * MOST_MOVEMENT_LINES).nullable(),
    quantitiesFrom: QuantitiesFrom,
    purchaseOrderId: PurchaseOrderId.nullable(),
    supplierNoticeId: SupplierNoticeId.nullable(),
    lines: z.array(SupplierDeliveryLine).min(1).max(MOST_MOVEMENT_LINES),
  })
    .refine((moved) => numbered(moved.lines), { path: ['lines'], message: 'lines are numbered from 1 in order' })
    .refine(proofOfItsLines, { path: ['proof'], message: 'proof of a line names a line of the movement' })
    .refine((moved) => moved.documentNumber === null || moved.documentKind !== null, { path: ['documentKind'], message: 'a document number names its kind' })
    .refine((moved) => moved.quantitiesFrom !== 'document' || moved.documentKind !== null, { path: ['documentKind'], message: 'quantities from a document name it' })
    .refine((moved) => moved.purchaseOrderId !== null || moved.lines.every((line) => line.purchaseOrderLineId === null), { path: ['purchaseOrderId'], message: 'a purchase order line comes with its purchase order' }),
  traits: STOCK_MOVEMENT_KIND,
});

export const stockInEvents = [OpeningBalanceRecorded, SupplierDeliveryRecorded] as const;

/**
 * Every refusal names the rule, and its detail the value that broke it (the
 * stock item, the pack, the document number). Nothing of a refused movement
 * lands. On `record opening balance`, `opening balance already recorded` is
 * judged before `stock already moved`: a location with both gets the first.
 */
export const stockInCommandEntries = {
  'record opening balance': {
    command: RecordOpeningBalance,
    emits: ['opening balance recorded'],
    refuses: ['unknown stock location', 'stock location ended', 'opening balance already recorded', 'stock already moved', 'day in the future', 'stock month closed', 'no legal entity', 'unknown stock item', 'stock item ended', 'quantity of zero', 'unknown pack', 'lot and expiry needed', 'lot and expiry not kept'],
  },
  'record supplier delivery': {
    command: RecordSupplierDelivery,
    emits: ['supplier delivery recorded', 'gps reading recorded'],
    refuses: [
      'another stock location',
      'unknown stock location',
      'stock location ended',
      'no gps reading',
      'away from stock location',
      'unknown supplier',
      'supplier ended',
      'supplier document needed',
      'document number already recorded',
      'day in the future',
      'day before opening balance', 'stock month closed',
      'no legal entity',
      'unknown stock item',
      'stock item ended',
      'quantity of zero',
      'cost or pack on nothing taken in',
      'unknown pack',
      'unit price does not match cost',
      'lot and expiry needed',
      'lot and expiry not kept',
    ],
  },
} as const;

export const stockInEventEntries = {
  'opening balance recorded': OpeningBalanceRecorded,
  'supplier delivery recorded': SupplierDeliveryRecorded,
} as const;

type StockIn = z.infer<typeof OpeningBalanceRecorded.payload> | z.infer<typeof SupplierDeliveryRecorded.payload>;

/** A transfer difference or a correction that moves no stock on hand, the count since standing, is none of a location's movements. */
export const movesNoStock = (event: { readonly kind: string; readonly payload: object }) =>
  (event.kind === 'transfer difference resolved' && 'stockChange' in event.payload && event.payload.stockChange === 'none') ||
  (event.kind === 'stock movement corrected' && 'lines' in event.payload && Array.isArray(event.payload.lines) && event.payload.lines.every((line: { stockChange: string }) => line.stockChange === 'none'));

const StockOnHandRow = z.object({
  stockLocationId: StockLocationId,
  outletId: OutletId.nullable(),
  trading: TradingMode,
  openingBalance: z.object({ movementId: StockMovementId, day: CalendarDate }).nullable(),
  movements: z.number().int().min(0),
  items: z.record(StockItemId, Position),
  openCountId: CountId.nullable(),
  countedOn: z.record(StockItemId, CalendarDate),
  lastAverageFrom: z.record(StockItemId, Position),
});

/**
 * Stock on hand and its value now (wms.md 7.1, 7.3), one row per stock
 * location holding a running total per item, so a location with three years
 * of movements reads as fast as a new one (wms.md 2.6). An item the location
 * never held has no entry: zero of it, worth RM 0.00. Value is cost before
 * tax. The row also says whether the location has an opening balance and how
 * many movements it has, which `record opening balance` and `record supplier
 * delivery` judge against, the count open there, if any, and the day each
 * item was last counted there, which a count and a transfer difference
 * judge against.
 */
export const stockOnHand = defineProjection({
  name: 'stock-on-hand',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['stockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['stockLocationId'] } },
  intent: "Each stock location's stock on hand now: for every item it holds, the quantity in base units and its value in sen before tax, from the opening balance plus and less every movement since, a count setting it to what was counted; its opening balance, if any, and how many movements it has; the count open there, if any; the day each item was last counted there; and, per item, the quantity and value it last held above zero, the last known average a sale past stock on hand, or stock a count finds where none was held, is costed at.",
  consumes: [OpeningBalanceRecorded, SupplierDeliveryRecorded, TransferSent, TransferWithdrawn, TransferReceived, WasteRecorded, TransferDifferenceResolved, OutletSalesRecorded, CountStarted, CountFinished, CountWithdrawn, StockMovementCorrected],
  row: StockOnHandRow,
  query: z.object({ stockLocationId: StockLocationId.optional(), ...ListPage }),
  stockStationReads: { oneOf: ['stockLocationId'] },
  keyOf: (event) => (movesNoStock(event) ? null : event.payload.stockLocationId),
  apply: (row, event) => {
    if (event.kind === 'count started' || event.kind === 'count withdrawn') {
      const openCountId = event.kind === 'count started' ? event.payload.countId : null;
      if (row !== undefined) return { ...row, openCountId };
      if (event.kind === 'count withdrawn') throw new Error(`wms: count ${event.payload.countId} withdrawn at a stock location it never started at`);
      const { stockLocationId, outletId, trading } = event.payload;
      return { stockLocationId, outletId, trading, openingBalance: null, movements: 0, items: {}, openCountId, countedOn: {}, lastAverageFrom: {} };
    }
    const { movementId, stockLocationId, outletId, trading, day } = event.payload;
    const items: Record<string, z.infer<typeof Position>> = { ...row?.items };
    const countedOn: Record<string, z.infer<typeof CalendarDate>> = { ...row?.countedOn };
    const held = (stockItemId: string) => items[stockItemId] ?? EMPTY;
    if (event.kind === 'transfer sent' || event.kind === 'waste recorded') {
      for (const line of event.payload.lines) items[line.stockItemId] = remove(held(line.stockItemId), line.baseUnits, line.costSen);
    } else if (event.kind === 'transfer difference resolved') {
      const { stockItemId, differenceBaseUnits, differenceSen, stockChange } = event.payload;
      items[stockItemId] = (stockChange === 'up' ? add : remove)(held(stockItemId), Math.abs(differenceBaseUnits), differenceSen);
    } else if (event.kind === 'outlet sales recorded') {
      for (const line of event.payload.givenBack) items[line.stockItemId] = add(held(line.stockItemId), line.baseUnits, line.costSen);
      for (const line of event.payload.lines) if (line.baseUnits > 0) items[line.stockItemId] = remove(held(line.stockItemId), line.baseUnits, line.costSen);
    } else if (event.kind === 'count finished') {
      for (const line of event.payload.lines) {
        items[line.stockItemId] = (line.differenceBaseUnits >= 0 ? add : remove)(held(line.stockItemId), Math.abs(line.differenceBaseUnits), line.differenceSen);
        countedOn[line.stockItemId] = day;
      }
    } else if (event.kind === 'stock movement corrected') {
      const sign = correctionSign(event.payload.correctsMovementKind);
      for (const line of event.payload.lines) if (line.stockChange !== 'none') items[line.stockItemId] = add(held(line.stockItemId), sign * line.changeBaseUnits, sign * line.changeSen);
    } else if (event.kind === 'transfer received') {
      for (const line of event.payload.lines) {
        const joined = Math.min(line.baseUnitsReceived, line.baseUnitsSent);
        if (joined > 0) items[line.stockItemId] = add(held(line.stockItemId), joined, line.costSen);
      }
    } else {
      for (const line of event.payload.lines) if (line.baseUnits > 0) items[line.stockItemId] = add(held(line.stockItemId), line.baseUnits, line.costSen);
    }
    const openingBalance = event.kind === 'opening balance recorded' ? { movementId, day } : (row?.openingBalance ?? null);
    const openCountId = event.kind === 'count finished' ? null : (row?.openCountId ?? null);
    const lastAverageFrom: Record<string, z.infer<typeof Position>> = { ...row?.lastAverageFrom };
    for (const [stockItemId, position] of Object.entries(items)) if (position.baseUnits > 0) lastAverageFrom[stockItemId] = position;
    return { stockLocationId, outletId, trading, openingBalance, movements: (row?.movements ?? 0) + 1, items, openCountId, countedOn, lastAverageFrom };
  },
});

export const MovementKind = z.enum(['opening balance', 'supplier delivery', 'transfer sent', 'transfer withdrawn', 'transfer received', 'waste', 'transfer difference', 'outlet sales', 'count', 'correction']);

const movementKindOf = {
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

const StockMovementRow = z.object({
  movementId: StockMovementId,
  kind: MovementKind,
  stockLocationId: StockLocationId,
  outletId: OutletId.nullable(),
  trading: TradingMode,
  day: CalendarDate,
  supplierId: SupplierId.nullable(),
  documentKind: DocumentKind.nullable(),
  documentNumber: DocumentNumber.nullable(),
  quantitiesFrom: QuantitiesFrom.nullable(),
  transfer: z.object({ transferId: TransferId, fromStockLocationId: StockLocationId, toStockLocationId: StockLocationId }).nullable(),
  wasteReason: WasteReasonKey.nullable(),
  transferDifferenceOutcome: TransferDifferenceOutcome.nullable(),
  correctsMovementId: StockMovementId.nullable(),
  correctionReason: CorrectionReason.nullable(),
  lines: z.array(z.object({ lineNumber: LineNumber, stockItemId: StockItemId, baseUnits: BaseUnitsGiven, baseUnit: BaseUnit, costSen: CostSen })),
  recordedBy: Actor,
  recordedAt: Instant,
});

/** Every movement behind stock on hand (wms.md 7.1), newest first: what tapping a figure shows, with who keyed each and when (decision D-065 pick 9). */
export const stockMovements = defineProjection({
  name: 'stock-movements',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['stockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['stockLocationId'] } },
  intent: "Every stock movement at each location, newest first: its kind, the day it happened, who keyed it and when, the supplier and document of a supplier delivery, where its quantities came from, the transfer of a transfer sent, withdrawn or received, or of a transfer difference resolved, with where it went from and to, waste's reason, a transfer difference's outcome, and each numbered line with its item, quantity and cost (on a transfer received, what joined the stock on hand; on a transfer difference resolved, the difference that moved, up or down as its outcome says; on outlet sales, what the recipes took from stock on hand; on a count, each item counted more or less than expected, by how much). A transfer difference resolved that moves no stock on hand is none of a location's movements.",
  consumes: [OpeningBalanceRecorded, SupplierDeliveryRecorded, TransferSent, TransferWithdrawn, TransferReceived, WasteRecorded, TransferDifferenceResolved, OutletSalesRecorded, CountFinished, StockMovementCorrected],
  row: StockMovementRow,
  query: z.object({ stockLocationId: StockLocationId.optional(), ...ListPage }),
  order: 'descending',
  keyOf: (event) => (movesNoStock(event) ? null : event.payload.movementId),
  apply: (_row, event) => {
    const { movementId, stockLocationId, outletId, trading, day } = event.payload;
    const delivery = event.kind === 'supplier delivery recorded' ? event.payload : null;
    const received = event.kind === 'transfer received' ? event.payload : null;
    const sent = event.kind === 'transfer sent' || event.kind === 'transfer withdrawn' ? event.payload : null;
    const resolved = event.kind === 'transfer difference resolved' ? event.payload : null;
    const transfer =
      sent !== null
        ? { transferId: sent.transferId, fromStockLocationId: stockLocationId, toStockLocationId: sent.toStockLocationId }
        : received !== null
          ? { transferId: received.transferId, fromStockLocationId: received.fromStockLocationId, toStockLocationId: stockLocationId }
          : resolved !== null
            ? { transferId: resolved.transferId, fromStockLocationId: resolved.fromStockLocationId, toStockLocationId: resolved.toStockLocationId }
            : null;
    const lines =
      event.kind === 'transfer received'
        ? event.payload.lines.map(({ lineNumber, stockItemId, baseUnitsReceived, baseUnitsSent, baseUnit, costSen }) => ({ lineNumber, stockItemId, baseUnits: Math.min(baseUnitsReceived, baseUnitsSent), baseUnit, costSen }))
        : event.kind === 'count finished'
          ? event.payload.lines.filter((line) => line.differenceBaseUnits !== 0).map(({ lineNumber, stockItemId, differenceBaseUnits, baseUnit, differenceSen }) => ({ lineNumber, stockItemId, baseUnits: Math.abs(differenceBaseUnits), baseUnit, costSen: differenceSen }))
        : event.kind === 'stock movement corrected'
          ? event.payload.lines.filter((line) => line.stockChange !== 'none').map(({ lineNumber, stockItemId, changeBaseUnits, baseUnit, changeSen }) => ({ lineNumber, stockItemId, baseUnits: Math.abs(changeBaseUnits), baseUnit, costSen: Math.abs(changeSen) }))
        : event.kind === 'transfer difference resolved'
          ? [{ lineNumber: event.payload.lineNumber, stockItemId: event.payload.stockItemId, baseUnits: Math.abs(event.payload.differenceBaseUnits), baseUnit: event.payload.baseUnit, costSen: event.payload.differenceSen }]
          : event.payload.lines.map(({ lineNumber, stockItemId, baseUnits, baseUnit, costSen }) => ({ lineNumber, stockItemId, baseUnits, baseUnit, costSen }));
    return {
      movementId,
      kind: movementKindOf[event.kind],
      stockLocationId,
      outletId,
      trading,
      day,
      supplierId: delivery?.supplierId ?? null,
      documentKind: delivery?.documentKind ?? null,
      documentNumber: delivery?.documentNumber ?? null,
      quantitiesFrom: delivery?.quantitiesFrom ?? null,
      transfer,
      wasteReason: event.kind === 'waste recorded' ? event.payload.reason : null,
      transferDifferenceOutcome: resolved?.outcome ?? null,
      correctsMovementId: event.kind === 'stock movement corrected' ? event.payload.correctsMovementId : null,
      correctionReason: event.kind === 'stock movement corrected' ? event.payload.reason : null,
      lines,
      recordedBy: event.actor,
      recordedAt: event.eventTime,
    };
  },
});

/**
 * A supplier document as a duplicate is judged (decision D-065 pick 8): its
 * supplier's, of its kind (invoice 0012 and delivery order 0012 are two),
 * within one trading mode (a test location's never holds a live one's, wms.md
 * 2.8), its number folded by documentNumberFold.
 */
export const supplierDocumentKey = (trading: string, supplierId: string, documentKind: string, documentNumber: string): string => `${trading}:${supplierId}:${documentKind}:${documentNumberFold(documentNumber)}`;

type SupplierDeliveryPayload = z.infer<typeof SupplierDeliveryRecorded.payload>;

const documentOf = (payload: SupplierDeliveryPayload) => (payload.documentKind === null || payload.documentNumber === null ? null : { documentKind: payload.documentKind, documentNumber: payload.documentNumber });

/** Which supplier delivery holds each supplier document: what `record supplier delivery` judges a second one against (the AP standard: one supplier, one document). A delivery with no document number holds none. */
export const supplierDocuments = defineProjection({
  name: 'supplier-documents',
  staffReads: { 'operations-manager': 'all' },
  intent: "Which supplier delivery holds each supplier's document, by kind and number (case, spaces and punctuation aside), apart for live and test locations: a second delivery of the same supplier under it, in the same trading mode, is refused.",
  consumes: [SupplierDeliveryRecorded],
  row: z.object({ trading: TradingMode, supplierId: SupplierId, documentKind: DocumentKind, documentNumber: DocumentNumber, movementId: StockMovementId }),
  query: z.object({ supplierId: SupplierId.optional() }),
  keyOf: ({ payload }) => {
    const document = documentOf(payload);
    return document === null ? null : supplierDocumentKey(payload.trading, payload.supplierId, document.documentKind, document.documentNumber);
  },
  apply: (_row, { payload }) => {
    const document = documentOf(payload);
    if (document === null) throw new Error('wms: keyOf routes no delivery without a document number here');
    return { trading: payload.trading, supplierId: payload.supplierId, ...document, movementId: payload.movementId };
  },
});

/** Every stock item any movement line names, at any location, a line of nothing taken in included (its quantities are in the item's base unit). */
export const movedStockItems = defineProjection({
  name: 'moved-stock-items',
  staffReads: { 'operations-manager': 'all' },
  intent: "Which stock items have moved, at any stock location: what `change stock item` reads to refuse `base unit in use` once an item has moved.",
  consumes: [OpeningBalanceRecorded, SupplierDeliveryRecorded],
  row: z.object({ items: z.record(StockItemId, z.literal(true)) }),
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const moved: StockIn = event.payload;
    const items: Record<string, true> = { ...row?.items };
    for (const line of moved.lines) items[line.stockItemId] = true;
    return { items };
  },
});

export const stockInProjections = [stockOnHand, stockMovements, supplierDocuments, movedStockItems] as const;
