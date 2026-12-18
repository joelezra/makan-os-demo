import { z } from 'zod';
import { OPERATIONS_GATE, STOCK_LOCATION_GATE, Actor, GROUP_KIND, Instant, OutletId, StockLocationId, defineCommand, defineEvent, defineProjection } from '@makan/contracts';
import { BaseUnits, BaseUnitsGiven, CalendarDate, CostSen, Keyed, LineNumber, ListPage, MovementFields, MovementLine, PackGiven, ProofGiven, STOCK_MOVEMENT_KIND, TradingMode, numbered, proofOfItsLines } from './movement.ts';
import { BaseUnit, StockItemId } from './setup.ts';
import { NO_HIDDEN_CHARACTER } from './setup.values.ts';
import { MOST_MOVEMENT_LINES } from './stock-in.values.ts';
import { GpsReading } from './location-check.ts';
import { EXTRA_OUTCOMES, MOST_TRANSFER_CHARS, OUTLET_ORDER_STATES, SHORTFALL_OUTCOMES, STOCK_CHANGES, TRANSFER_STATES } from './transfer.values.ts';

/** An outlet order (wms.md 4.1): an outlet's stock location asking a warehouse for stock items, answered by a transfer. Its id is the placing command's (recordIdOf). */
export const OutletOrderId = z.uuid().brand<'OutletOrderId'>();

/**
 * A transfer (wms.md 3.6, 4.2): stock sent from one stock location to
 * another, in either direction, with an outlet order behind it or none. Its
 * sending, its withdrawal and its receipt are each a stock movement at one of
 * its two locations, each with a movement id of its own, derived from its
 * command's, so a retried command makes the same ids.
 */
export const TransferId = z.uuid().brand<'TransferId'>();

const WithdrawReason = z.string().trim().min(1).max(MOST_TRANSFER_CHARS.reason).regex(NO_HIDDEN_CHARACTER, 'no control or invisible characters').brand<'WithdrawReason'>();

const OutletOrderState = z.enum(OUTLET_ORDER_STATES);

const TransferState = z.enum(TRANSFER_STATES);

/** How a transfer difference was resolved (transfer.values.ts): a shortfall's outcomes, then an extra's. */
export const TransferDifferenceOutcome = z.enum([...SHORTFALL_OUTCOMES, ...EXTRA_OUTCOMES]);

const StockChange = z.enum(STOCK_CHANGES);

const ResolveReason = z.string().trim().min(1).max(MOST_TRANSFER_CHARS.reason).regex(NO_HIDDEN_CHARACTER, 'no control or invisible characters').brand<'ResolveReason'>();

const orderLinesNeedTheirOrder = (sent: { outletOrderId: string | null; lines: readonly { outletOrderLineNumber: number | null }[] }) => sent.outletOrderId !== null || sent.lines.every((line) => line.outletOrderLineNumber === null);

const eachLineOnce = (lines: readonly { lineNumber: number }[]) => new Set(lines.map((line) => line.lineNumber)).size === lines.length;

const OutletOrderLineGiven = z.object({ stockItemId: StockItemId, baseUnits: BaseUnitsGiven, pack: PackGiven.nullable().default(null) });

const SentLineGiven = OutletOrderLineGiven.extend({ outletOrderLineNumber: LineNumber.nullable().default(null) });

const ReceivedLineGiven = z.object({ lineNumber: LineNumber, baseUnits: BaseUnitsGiven, pack: PackGiven.nullable().default(null) });

const PlaceOutletOrder = defineCommand({
  kind: 'place outlet order',
  intent:
    "An outlet's stock location orders stock items from a warehouse (wms.md 4.1, 3.5): each line an item and the quantity wanted, in base units, with the pack it was keyed in if any; lines are numbered from 1 in the order given. The warehouse sees it as placed, oldest first, beside its own stock on hand. An order no transfer has answered yet may be withdrawn. Refused, with nothing recorded: a location the group does not have or no longer uses, at either end; an ordering location that is not an outlet's; ordering from itself; an item not on the list or taken off it; a quantity or pack count of zero; a pack the item does not have. Order approval (Q-WMS-14) is a setting, off, and not shaped here.",
  actorKinds: ['staff', 'system'],
  staff: STOCK_LOCATION_GATE,
  schema: z.object({ stockLocationId: StockLocationId, fromStockLocationId: StockLocationId, lines: z.array(OutletOrderLineGiven).min(1).max(MOST_MOVEMENT_LINES) }),
});

const WithdrawOutletOrder = defineCommand({
  kind: 'withdraw outlet order',
  intent: 'An outlet order no transfer has answered yet is withdrawn, with a reason (wms.md 4.1); it stays on record. An order the group does not have, one a transfer answers, and one withdrawn already are refused.',
  actorKinds: ['staff', 'system'],
  staff: { roles: ['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager'], stockLocation: { in: 'row', list: 'outlet-orders', key: 'outletOrderId', field: 'stockLocationId' } },
  schema: z.object({ outletOrderId: OutletOrderId, reason: WithdrawReason }),
});

const SendTransfer = defineCommand({
  kind: 'send transfer',
  intent:
    "The sending stock location sends a transfer to another (wms.md 3.6), in either direction: the usual case is the warehouse picking an outlet order, and a transfer may answer no order. Each line is an item and the quantity sent, in base units, with the pack it was keyed in and the line of the outlet order it answers, if any; lines are numbered from 1 in the order given, and two lines may answer one order line. The quantity sent may fall short of the quantity ordered: the shortfall shows on the order. The stock leaves the sender at its weighted average cost there on that day (whole sen) and is in transit, on neither location's stock on hand. The day is when it left, today if not given. Proof may come with it, as on a delivery. Refused, with nothing recorded: a location the group does not have or no longer uses, at either end; sending to itself; an order the group does not have, one a transfer answers already, or one withdrawn; a day in the future or before the sender's opening balance; an item not on the list or taken off it; a quantity or pack count of zero; a pack the item does not have; more of an item than the sender has on hand. A stock station's phone sends its GPS reading with it (`gpsReading`, null when it has none): the record keeps only how far that is from the stock location's map point, and under the group's location check (`set stock station location check`) a record away from it, or with no reading, is flagged or, if the owner chose to, refused; a reading taken more than 2 minutes before the command counts as away (`away from stock location`, `no gps reading`). Staff and the system send none.",
  actorKinds: ['staff', 'system', 'device'],
  staff: STOCK_LOCATION_GATE,
  schema: z
    .object({
      stockLocationId: StockLocationId,
      toStockLocationId: StockLocationId,
      outletOrderId: OutletOrderId.nullable().default(null),
      day: CalendarDate.optional(),
      lines: z.array(SentLineGiven).min(1).max(MOST_MOVEMENT_LINES),
      proof: ProofGiven.default([]),
      gpsReading: GpsReading.nullable().default(null),
    })
    .refine(orderLinesNeedTheirOrder, { path: ['outletOrderId'], message: 'a line answering an outlet order line comes with its order' })
    .refine(proofOfItsLines, { path: ['proof'], message: 'proof of a line names a line of the movement' }),
});

const WithdrawTransfer = defineCommand({
  kind: 'withdraw transfer',
  intent: 'A transfer sent in error is withdrawn before it is received, with a reason (wms.md 3.6): its stock leaves transit and is back on the sender\'s stock on hand at the cost it left with; the transfer stays on record, and an outlet order it answered is placed again. A transfer the group does not have, one received, and one withdrawn already are refused.',
  actorKinds: ['staff', 'system'],
  staff: { roles: ['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager'], stockLocation: { in: 'row', list: 'transfers', key: 'transferId', field: 'fromStockLocationId' } },
  schema: z.object({ transferId: TransferId, reason: WithdrawReason }),
});

const ReceiveTransfer = defineCommand({
  kind: 'receive transfer',
  intent:
    "The receiving stock location receives a transfer (wms.md 4.2, 4.3), by keying the quantity received on each of its lines, by line number, with the pack it was keyed in; zero is a line that never came. The quantity received, at most the quantity sent, leaves transit and joins the receiver's stock on hand at the cost it left with (a part of a line at that part of its cost, in whole sen). Where received differs from sent, both are kept and the difference is a discrepancy on that line: a shortfall stays in transit and an extra sits on no stock on hand, each open until resolved (wms.transfer-discrepancy, not shaped here). The day is when it arrived, today if not given. Proof may come with it, as on a delivery. Refused, with nothing recorded: a location the group does not have or no longer uses; a transfer the group does not have, one received already, or one withdrawn; a location the transfer is not going to; a day in the future or before the receiver's opening balance; a pack count of zero on a line that names base units; a pack the item does not have. A stock station's phone sends its GPS reading with it (`gpsReading`, null when it has none): the record keeps only how far that is from the stock location's map point, and under the group's location check (`set stock station location check`) a record away from it, or with no reading, is flagged or, if the owner chose to, refused; a reading taken more than 2 minutes before the command counts as away (`away from stock location`, `no gps reading`). Staff and the system send none.",
  actorKinds: ['staff', 'system', 'device'],
  staff: STOCK_LOCATION_GATE,
  schema: z
    .object({ stockLocationId: StockLocationId, transferId: TransferId, day: CalendarDate.optional(), lines: z.array(ReceivedLineGiven).min(1).max(MOST_MOVEMENT_LINES), proof: ProofGiven.default([]), gpsReading: GpsReading.nullable().default(null) })
    .refine((received) => eachLineOnce(received.lines), { path: ['lines'], message: 'each line of the transfer once' })
    .refine(proofOfItsLines, { path: ['proof'], message: 'proof of a line names a line of the movement' }),
});

const ResolveTransferDifference = defineCommand({
  kind: 'resolve transfer difference',
  intent:
    "A manager names how the difference on one line of a received transfer is resolved, where what was received differs from what was sent (wms.md 4.3), with a reason and one outcome. An outcome that changes the sender's stock (never left, the sender sent more) takes effect only once it is agreed (`agree transfer difference`); any other takes effect at once. A shortfall: lost in transit, written off with its cost on the group's lost in transit line and charged to neither location; never left, back on the sender's stock on hand at the cost it left with, from the day it was sent; or did arrive, on the receiver's, from the day it was received. An extra: the sender sent more, so the extra leaves the sender's stock on hand at its weighted average now, from the day it was sent, and joins the receiver's at that cost, from the day it was received; or a receiving mistake, and nothing moves. Either way the difference leaves stock in transit and is no longer open; who resolved it, when and why stay on record. Whether a second person must agree is the business's choice, not shaped here: the same person may name and agree. Refused, with nothing recorded: a transfer the group does not have; a line it does not have; a line with no difference, or on a transfer not received; a difference resolved already, or named and awaiting agreement; an outcome for the other way of difference; a day it would change in a stock month closed at that location; an outlet trading under no legal entity that day; the sender holding less than the extra now.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ transferId: TransferId, lineNumber: LineNumber, outcome: TransferDifferenceOutcome, reason: ResolveReason }),
});

const AgreeTransferDifference = defineCommand({
  kind: 'agree transfer difference',
  intent:
    "A manager agrees to the outcome named for the difference on one line of a received transfer, one that changes the sender's stock (never left, the sender sent more; wms.md 4.3, open point C): it then takes effect as named, with the reason given when it was named. Refused, with nothing recorded: a transfer the group does not have; a line it does not have; a line with no outcome awaiting agreement; a day it would change in a stock month closed at that location; an outlet trading under no legal entity that day; the sender holding less than the extra now.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ transferId: TransferId, lineNumber: LineNumber }),
});

export const transferCommands = [PlaceOutletOrder, WithdrawOutletOrder, SendTransfer, WithdrawTransfer, ReceiveTransfer, ResolveTransferDifference, AgreeTransferDifference] as const;

const OutletOrderLine = z.object({ lineNumber: LineNumber, stockItemId: StockItemId, baseUnits: BaseUnits, baseUnit: BaseUnit, keyed: Keyed.nullable() });

const TransferLine = MovementLine.extend({ outletOrderLineNumber: LineNumber.nullable() });

/**
 * A line of a transfer as received: its number on the transfer, the item and
 * its base unit, what was sent and the cost it left with, what was received
 * (zero when none came), the cost of what joined the receiver (what was
 * received, at most what was sent, at that part of the cost), the pack keyed
 * on receipt, and the discrepancy: received less sent, none when they agree.
 */
export const ReceivedLine = z
  .object({
    lineNumber: LineNumber,
    stockItemId: StockItemId,
    baseUnit: BaseUnit,
    baseUnitsSent: BaseUnits,
    costSenSent: CostSen,
    baseUnitsReceived: BaseUnitsGiven,
    costSen: CostSen,
    keyed: Keyed.nullable(),
    discrepancyBaseUnits: z.number().int().nullable(),
  })
  .refine((line) => line.discrepancyBaseUnits === (line.baseUnitsReceived === line.baseUnitsSent ? null : line.baseUnitsReceived - line.baseUnitsSent), { path: ['discrepancyBaseUnits'], message: 'the discrepancy is received less sent, none when they agree' })
  .refine((line) => line.costSen <= line.costSenSent, { path: ['costSen'], message: 'what joined costs at most what was sent' })
  .refine((line) => line.baseUnitsReceived < line.baseUnitsSent || line.costSen === line.costSenSent, { path: ['costSen'], message: 'all that was sent joined at the cost it left with' })
  .refine((line) => line.baseUnitsReceived > 0 || (line.costSen === 0 && line.keyed === null), { path: ['costSen'], message: 'a line that never came joins nothing and has no pack' });

export const OutletOrderPlaced = defineEvent({
  kind: 'outlet order placed',
  version: 1,
  intent: "An outlet's stock location ordered stock items from a warehouse: each numbered line with its item, quantity in base units and the base unit it is in, and the pack keyed; stamped with the ordering location's outlet and trading mode.",
  payload: z
    .object({ outletOrderId: OutletOrderId, stockLocationId: StockLocationId, outletId: OutletId, trading: TradingMode, fromStockLocationId: StockLocationId, lines: z.array(OutletOrderLine).min(1).max(MOST_MOVEMENT_LINES) })
    .refine((order) => numbered(order.lines), { path: ['lines'], message: 'lines are numbered from 1 in order' }),
  traits: GROUP_KIND,
});

export const OutletOrderWithdrawn = defineEvent({
  kind: 'outlet order withdrawn',
  version: 1,
  intent: 'An outlet order no transfer had answered was withdrawn, with the reason given.',
  payload: z.object({ outletOrderId: OutletOrderId, reason: WithdrawReason }),
  traits: GROUP_KIND,
});

export const TransferSent = defineEvent({
  kind: 'transfer sent',
  version: 1,
  intent:
    'A transfer left its sending stock location for another, as a movement at the sender: the receiving location, the outlet order it answers (none for a transfer with no order), and each numbered line with its quantity sent in base units and the cost in sen it left with, at the weighted average there that day, and the order line it answers; on the day it left, stamped with the sender\'s outlet, trading mode and legal entity.',
  payload: MovementFields.extend({ transferId: TransferId, toStockLocationId: StockLocationId, outletOrderId: OutletOrderId.nullable(), lines: z.array(TransferLine).min(1).max(MOST_MOVEMENT_LINES) })
    .refine((sent) => numbered(sent.lines), { path: ['lines'], message: 'lines are numbered from 1 in order' })
    .refine((sent) => sent.toStockLocationId !== sent.stockLocationId, { path: ['toStockLocationId'], message: 'a transfer goes to another location' })
    .refine(orderLinesNeedTheirOrder, { path: ['outletOrderId'], message: 'a line answering an outlet order line comes with its order' })
    .refine(proofOfItsLines, { path: ['proof'], message: 'proof of a line names a line of the movement' }),
  traits: STOCK_MOVEMENT_KIND,
});

export const TransferWithdrawn = defineEvent({
  kind: 'transfer withdrawn',
  version: 1,
  intent:
    "A transfer sent in error was withdrawn before it was received, as a movement at the sender: its lines as sent come back on the sender's stock on hand at the cost they left with; the reason given, the receiving location and the outlet order it answered, which is placed again; on the day it was withdrawn, stamped with the sender's outlet, trading mode and legal entity.",
  payload: MovementFields.extend({ transferId: TransferId, toStockLocationId: StockLocationId, outletOrderId: OutletOrderId.nullable(), reason: WithdrawReason, lines: z.array(TransferLine).min(1).max(MOST_MOVEMENT_LINES) })
    .refine((back) => numbered(back.lines), { path: ['lines'], message: 'lines are numbered from 1 in order' })
    .refine((back) => back.toStockLocationId !== back.stockLocationId, { path: ['toStockLocationId'], message: 'a transfer goes to another location' }),
  traits: STOCK_MOVEMENT_KIND,
});

export const TransferReceived = defineEvent({
  kind: 'transfer received',
  version: 1,
  intent:
    "A transfer arrived at its receiving stock location, as a movement there: the sending location, the outlet order it answers, and each line of the transfer with what was sent and received, the cost of what joined the receiver's stock on hand (at most what was sent, at the cost it left with), and the discrepancy where they differ; on the day it arrived, stamped with the receiver's outlet, trading mode and legal entity.",
  payload: MovementFields.extend({ transferId: TransferId, fromStockLocationId: StockLocationId, outletOrderId: OutletOrderId.nullable(), lines: z.array(ReceivedLine).min(1).max(MOST_MOVEMENT_LINES) })
    .refine((received) => numbered(received.lines), { path: ['lines'], message: 'every line of the transfer, numbered from 1 in order' })
    .refine((received) => received.fromStockLocationId !== received.stockLocationId, { path: ['fromStockLocationId'], message: 'a transfer comes from another location' })
    .refine(proofOfItsLines, { path: ['proof'], message: 'proof of a line names a line of the movement' }),
  traits: STOCK_MOVEMENT_KIND,
});

const shortfallOutcome = (outcome: string) => (SHORTFALL_OUTCOMES as readonly string[]).includes(outcome);

/**
 * A transfer difference resolved, as a movement at the one location whose
 * figures it changes, on the day it changes them (wms.md 4.3, open point C):
 * the sender on the day it was sent (never left; the sender's half of the
 * sender sent more), the receiver on the day it was received (did arrive;
 * the receiver's half; and lost in transit and a receiving mistake, which
 * move no stock on hand). The sender sent more is two, one at each.
 */
export const TransferDifferenceResolved = defineEvent({
  kind: 'transfer difference resolved',
  version: 1,
  intent:
    "A manager resolved the difference on one line of a received transfer, with a reason and an outcome, as a movement at one of its two locations: the line, its stock item and base unit, the difference (received less sent) and its value in sen (a shortfall at the cost it left with, the sender sent more at the sender's weighted average), and whether stock on hand there goes up, down or not at all; on the day it changes there, stamped with that location's outlet, trading mode and legal entity. The sender sent more lands as two, one at each location.",
  payload: MovementFields.extend({
    transferId: TransferId,
    fromStockLocationId: StockLocationId,
    toStockLocationId: StockLocationId,
    lineNumber: LineNumber,
    stockItemId: StockItemId,
    baseUnit: BaseUnit,
    outcome: TransferDifferenceOutcome,
    reason: ResolveReason,
    differenceBaseUnits: z.number().int().refine((units) => units !== 0, { message: 'a difference is never zero' }),
    differenceSen: CostSen,
    stockChange: StockChange,
  })
    .refine((resolved) => resolved.stockLocationId === resolved.fromStockLocationId || resolved.stockLocationId === resolved.toStockLocationId, { path: ['stockLocationId'], message: 'a movement at one of the transfer\'s locations' })
    .refine((resolved) => shortfallOutcome(resolved.outcome) === resolved.differenceBaseUnits < 0, { path: ['outcome'], message: "a shortfall's outcome for a shortfall, an extra's for an extra" }),
  traits: STOCK_MOVEMENT_KIND,
});

export const TransferDifferenceNamed = defineEvent({
  kind: 'transfer difference named',
  version: 1,
  intent: "A manager named an outcome that changes the sender's stock (never left, the sender sent more) for the difference on one line of a received transfer, with a reason: it awaits agreement and moves nothing yet.",
  payload: z
    .object({ transferId: TransferId, lineNumber: LineNumber, outcome: TransferDifferenceOutcome, reason: ResolveReason })
    .refine((named) => named.outcome === 'never left' || named.outcome === 'sender sent more', { path: ['outcome'], message: "an outcome that changes the sender's stock" }),
  traits: GROUP_KIND,
});

export const transferEvents = [OutletOrderPlaced, OutletOrderWithdrawn, TransferSent, TransferWithdrawn, TransferReceived, TransferDifferenceNamed, TransferDifferenceResolved] as const;

/** Every refusal names the rule, and its detail the value that broke it (the stock item, the outlet order, the transfer). Nothing of a refused command lands. */
export const transferCommandEntries = {
  'place outlet order': {
    command: PlaceOutletOrder,
    emits: ['outlet order placed'],
    refuses: ['unknown stock location', 'stock location ended', "not an outlet's stock location", 'same stock location', 'unknown stock item', 'stock item ended', 'quantity of zero', 'unknown pack'],
  },
  'withdraw outlet order': {
    command: WithdrawOutletOrder,
    emits: ['outlet order withdrawn'],
    refuses: ['unknown outlet order', 'outlet order already sent', 'outlet order withdrawn'],
  },
  'send transfer': {
    command: SendTransfer,
    emits: ['transfer sent', 'gps reading recorded'],
    refuses: [
      'another stock location',
      'unknown stock location',
      'stock location ended',
      'no gps reading',
      'away from stock location',
      'same stock location',
      'unknown outlet order',
      'outlet order already sent',
      'outlet order withdrawn',
      'outlet order between other stock locations',
      'day in the future',
      'day before opening balance', 'stock month closed',
      'no legal entity',
      'unknown stock item',
      'stock item ended',
      'quantity of zero',
      'unknown pack',
      'stock item not on that order line',
      'more than on hand',
    ],
  },
  'withdraw transfer': {
    command: WithdrawTransfer,
    emits: ['transfer withdrawn'],
    refuses: ['unknown transfer', 'transfer already received', 'transfer withdrawn', 'no legal entity'],
  },
  'receive transfer': {
    command: ReceiveTransfer,
    emits: ['transfer received', 'gps reading recorded'],
    refuses: ['another stock location', 'unknown stock location', 'stock location ended', 'no gps reading', 'away from stock location', 'unknown transfer', 'transfer already received', 'transfer withdrawn', 'not the receiving stock location', 'day in the future', 'day before opening balance', 'stock month closed', 'no legal entity', 'not a line of the transfer', 'quantity of zero', 'unknown pack'],
  },
  'resolve transfer difference': {
    command: ResolveTransferDifference,
    emits: ['transfer difference resolved', 'transfer difference named'],
    refuses: ['unknown transfer', 'not a line of the transfer', 'no transfer difference on the line', 'transfer difference already resolved', 'transfer difference awaits agreement', 'outcome does not fit the transfer difference', 'stock month closed', 'no legal entity', 'more than on hand'],
  },
  'agree transfer difference': {
    command: AgreeTransferDifference,
    emits: ['transfer difference resolved'],
    refuses: ['unknown transfer', 'not a line of the transfer', 'no transfer difference awaiting agreement', 'stock month closed', 'no legal entity', 'more than on hand'],
  },
} as const;

export const transferEventEntries = {
  'outlet order placed': OutletOrderPlaced,
  'outlet order withdrawn': OutletOrderWithdrawn,
  'transfer sent': TransferSent,
  'transfer withdrawn': TransferWithdrawn,
  'transfer received': TransferReceived,
  'transfer difference named': TransferDifferenceNamed,
  'transfer difference resolved': TransferDifferenceResolved,
} as const;

const neverSent = (kind: string, id: string): never => {
  throw new Error(`wms: '${kind}' for ${id}, which was never placed or sent`);
};

const sentAgainst = (lines: readonly { outletOrderLineNumber: number | null; baseUnits: number }[], lineNumber: number) => lines.reduce((sum, line) => (line.outletOrderLineNumber === lineNumber ? sum + line.baseUnits : sum), 0);

const OutletOrderLineRow = z.object({
  lineNumber: LineNumber,
  stockItemId: StockItemId,
  baseUnit: BaseUnit,
  baseUnitsOrdered: BaseUnits,
  baseUnitsSent: z.number().int().min(0).nullable(),
  shortfall: z.number().int().min(0).nullable(),
});

const OutletOrderRow = z.object({
  outletOrderId: OutletOrderId,
  stockLocationId: StockLocationId,
  outletId: OutletId,
  trading: TradingMode,
  fromStockLocationId: StockLocationId,
  state: OutletOrderState,
  transferId: TransferId.nullable(),
  reason: WithdrawReason.nullable(),
  placedBy: Actor,
  placedAt: Instant,
  lines: z.array(OutletOrderLineRow),
});

/**
 * Every outlet order, oldest first, as the outlet and the warehouse see it
 * (wms.md 3.5, 4.1): its state from placed to received, or withdrawn, and
 * per line what was ordered beside what was sent and the shortfall, none
 * until a transfer answers it. A transfer withdrawn puts its order back to
 * placed, ready to be picked again.
 */
export const outletOrders = defineProjection({
  name: 'outlet-orders',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['stockLocationId', 'fromStockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['stockLocationId', 'fromStockLocationId'] } },
  intent: "Every outlet order, oldest first: the ordering location, the warehouse it orders from, its state (placed, sent, received or withdrawn), the transfer answering it, the reason it was withdrawn, who placed it and when, and each numbered line with the quantity ordered beside the quantity sent and the shortfall.",
  consumes: [OutletOrderPlaced, OutletOrderWithdrawn, TransferSent, TransferWithdrawn, TransferReceived],
  row: OutletOrderRow,
  query: z.object({ stockLocationId: StockLocationId.optional(), fromStockLocationId: StockLocationId.optional(), ...ListPage }),
  stockStationReads: { oneOf: ['fromStockLocationId', 'stockLocationId'] },
  keyOf: (event) => event.payload.outletOrderId,
  apply: (row, event) => {
    if (event.kind === 'outlet order placed') {
      const { outletOrderId, stockLocationId, outletId, trading, fromStockLocationId, lines } = event.payload;
      return {
        outletOrderId,
        stockLocationId,
        outletId,
        trading,
        fromStockLocationId,
        state: OutletOrderState.enum.placed,
        transferId: null,
        reason: null,
        placedBy: event.actor,
        placedAt: event.eventTime,
        lines: lines.map(({ lineNumber, stockItemId, baseUnit, baseUnits }) => ({ lineNumber, stockItemId, baseUnit, baseUnitsOrdered: baseUnits, baseUnitsSent: null, shortfall: null })),
      };
    }
    if (row === undefined) return neverSent(event.kind, event.payload.outletOrderId ?? '');
    switch (event.kind) {
      case 'outlet order withdrawn':
        return { ...row, state: OutletOrderState.enum.withdrawn, reason: event.payload.reason };
      case 'transfer sent': {
        const sent = event.payload.lines;
        return {
          ...row,
          state: OutletOrderState.enum.sent,
          transferId: event.payload.transferId,
          lines: row.lines.map((line) => {
            const baseUnitsSent = sentAgainst(sent, line.lineNumber);
            return { ...line, baseUnitsSent, shortfall: Math.max(0, line.baseUnitsOrdered - baseUnitsSent) };
          }),
        };
      }
      case 'transfer withdrawn':
        return { ...row, state: OutletOrderState.enum.placed, transferId: null, lines: row.lines.map((line) => ({ ...line, baseUnitsSent: null, shortfall: null })) };
      case 'transfer received':
        return { ...row, state: OutletOrderState.enum.received };
    }
  },
});

const TransferLineRow = z.object({
  lineNumber: LineNumber,
  stockItemId: StockItemId,
  baseUnit: BaseUnit,
  baseUnitsSent: BaseUnits,
  costSen: CostSen,
  outletOrderLineNumber: LineNumber.nullable(),
  baseUnitsReceived: BaseUnitsGiven.nullable(),
  discrepancyBaseUnits: z.number().int().nullable(),
  awaitingAgreement: z.object({ outcome: TransferDifferenceOutcome, reason: ResolveReason, namedBy: Actor, namedAt: Instant }).nullable(),
  resolution: z.object({ outcome: TransferDifferenceOutcome, reason: ResolveReason, namedBy: Actor, resolvedBy: Actor, resolvedAt: Instant }).nullable(),
});

const TransferRow = z.object({
  transferId: TransferId,
  fromStockLocationId: StockLocationId,
  toStockLocationId: StockLocationId,
  trading: TradingMode,
  outletOrderId: OutletOrderId.nullable(),
  state: TransferState,
  sentDay: CalendarDate,
  sentBy: Actor,
  sentAt: Instant,
  receivedDay: CalendarDate.nullable(),
  reason: WithdrawReason.nullable(),
  lines: z.array(TransferLineRow),
});

/** Every transfer, newest first (wms.md 3.6, 4.2, 4.3): where it went from and to, its state, the outlet order it answers, and per line what was sent, at what cost, what was received, the discrepancy and how it was resolved; who sent it and when, and the reason it was withdrawn. */
export const transfers = defineProjection({
  name: 'transfers',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['fromStockLocationId', 'toStockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['fromStockLocationId', 'toStockLocationId'] } },
  intent: 'Every transfer, newest first: the sending and receiving locations, its state (in transit, received or withdrawn), the outlet order it answers, the day it left and the day it arrived, who sent it and when, the reason it was withdrawn, and each numbered line with the quantity sent, the cost it left with, the quantity received, the discrepancy, an outcome named and awaiting agreement, and how its transfer difference was resolved, why, who named and who resolved it, and when.',
  consumes: [TransferSent, TransferWithdrawn, TransferReceived, TransferDifferenceNamed, TransferDifferenceResolved],
  row: TransferRow,
  query: z.object({ fromStockLocationId: StockLocationId.optional(), toStockLocationId: StockLocationId.optional(), ...ListPage }),
  stockStationReads: { oneOf: ['fromStockLocationId', 'toStockLocationId'] },
  order: 'descending',
  keyOf: (event) => event.payload.transferId,
  apply: (row, event) => {
    if (event.kind === 'transfer sent') {
      const { transferId, stockLocationId, toStockLocationId, trading, outletOrderId, day, lines } = event.payload;
      return {
        transferId,
        fromStockLocationId: stockLocationId,
        toStockLocationId,
        trading,
        outletOrderId,
        state: TransferState.enum['in transit'],
        sentDay: day,
        sentBy: event.actor,
        sentAt: event.eventTime,
        receivedDay: null,
        reason: null,
        lines: lines.map(({ lineNumber, stockItemId, baseUnit, baseUnits, costSen, outletOrderLineNumber }) => ({ lineNumber, stockItemId, baseUnit, baseUnitsSent: baseUnits, costSen, outletOrderLineNumber, baseUnitsReceived: null, discrepancyBaseUnits: null, awaitingAgreement: null, resolution: null })),
      };
    }
    if (row === undefined) return neverSent(event.kind, event.payload.transferId);
    if (event.kind === 'transfer withdrawn') return { ...row, state: TransferState.enum.withdrawn, reason: event.payload.reason };
    if (event.kind === 'transfer difference named') {
      const { lineNumber, outcome, reason } = event.payload;
      return { ...row, lines: row.lines.map((line) => (line.lineNumber === lineNumber ? { ...line, awaitingAgreement: { outcome, reason, namedBy: event.actor, namedAt: event.eventTime } } : line)) };
    }
    if (event.kind === 'transfer difference resolved') {
      const { lineNumber, outcome, reason } = event.payload;
      return {
        ...row,
        lines: row.lines.map((line) =>
          line.lineNumber === lineNumber && line.resolution === null
            ? { ...line, awaitingAgreement: null, resolution: { outcome, reason, namedBy: line.awaitingAgreement?.namedBy ?? event.actor, resolvedBy: event.actor, resolvedAt: event.eventTime } }
            : line,
        ),
      };
    }
    const received = new Map(event.payload.lines.map((line) => [line.lineNumber, line]));
    return {
      ...row,
      state: TransferState.enum.received,
      receivedDay: event.payload.day,
      lines: row.lines.map((line) => ({ ...line, baseUnitsReceived: received.get(line.lineNumber)?.baseUnitsReceived ?? null, discrepancyBaseUnits: received.get(line.lineNumber)?.discrepancyBaseUnits ?? null })),
    };
  },
});

const InTransitLine = z.object({ lineNumber: LineNumber, stockItemId: StockItemId, baseUnit: BaseUnit, baseUnits: BaseUnits, valueSen: CostSen });

const InTransitRow = z.object({
  transferId: TransferId,
  fromStockLocationId: StockLocationId,
  toStockLocationId: StockLocationId,
  trading: TradingMode,
  inTransit: z.boolean(),
  sentDay: CalendarDate,
  sentAt: Instant,
  lines: z.array(InTransitLine),
});

/**
 * Stock in transit (wms.md 2.5, 7.1): one row per transfer, oldest first,
 * holding what is still on the way, its value at the cost it left with, and
 * the day it left, so a reader shows its age. A transfer received in full or
 * withdrawn holds nothing and is no longer in transit; a line received short
 * keeps its shortfall in transit, an open discrepancy, until its transfer
 * difference is resolved, whatever the outcome. An extra received sits here
 * no more than on any stock on hand.
 */
export const stockInTransit = defineProjection({
  name: 'stock-in-transit',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['fromStockLocationId', 'toStockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['fromStockLocationId', 'toStockLocationId'] } },
  intent: "Each transfer sent and not fully received, oldest first: the sending and receiving locations, the day it left and when it was keyed, so its age shows, and each line still on the way with its quantity and its value at the cost it left with; a transfer received in full or withdrawn is marked no longer in transit and holds no line.",
  consumes: [TransferSent, TransferWithdrawn, TransferReceived, TransferDifferenceResolved],
  row: InTransitRow,
  query: z.object({ fromStockLocationId: StockLocationId.optional(), toStockLocationId: StockLocationId.optional(), inTransit: z.boolean().optional(), ...ListPage }),
  stockStationReads: { oneOf: ['fromStockLocationId', 'toStockLocationId'] },
  keyOf: (event) => event.payload.transferId,
  apply: (row, event) => {
    if (event.kind === 'transfer sent') {
      const { transferId, stockLocationId, toStockLocationId, trading, day, lines } = event.payload;
      return {
        transferId,
        fromStockLocationId: stockLocationId,
        toStockLocationId,
        trading,
        inTransit: true,
        sentDay: day,
        sentAt: event.eventTime,
        lines: lines.map(({ lineNumber, stockItemId, baseUnit, baseUnits, costSen }) => ({ lineNumber, stockItemId, baseUnit, baseUnits, valueSen: costSen })),
      };
    }
    if (row === undefined) return neverSent(event.kind, event.payload.transferId);
    if (event.kind === 'transfer withdrawn') return { ...row, inTransit: false, lines: [] };
    if (event.kind === 'transfer difference resolved') {
      const left = row.lines.filter((line) => line.lineNumber !== event.payload.lineNumber);
      return { ...row, inTransit: left.length > 0, lines: left };
    }
    const short = event.payload.lines
      .filter((line) => line.baseUnitsReceived < line.baseUnitsSent)
      .map(({ lineNumber, stockItemId, baseUnit, baseUnitsSent, baseUnitsReceived, costSenSent, costSen }) => ({ lineNumber, stockItemId, baseUnit, baseUnits: baseUnitsSent - baseUnitsReceived, valueSen: costSenSent - costSen }));
    return { ...row, inTransit: short.length > 0, lines: short };
  },
});

const OpenDifferenceLine = z.object({
  lineNumber: LineNumber,
  stockItemId: StockItemId,
  baseUnit: BaseUnit,
  differenceBaseUnits: z.number().int(),
  valueSen: CostSen.nullable(),
  awaitingAgreement: z.object({ outcome: TransferDifferenceOutcome, reason: ResolveReason }).nullable(),
});

const OpenDifferencesRow = z.object({
  transferId: TransferId,
  fromStockLocationId: StockLocationId,
  toStockLocationId: StockLocationId,
  trading: TradingMode,
  receivedDay: CalendarDate,
  open: z.boolean(),
  lines: z.array(OpenDifferenceLine),
});

/**
 * The transfer differences still open (wms.md 4.3, 7.5): one row per
 * transfer received with a difference, oldest first, each line still open
 * with the difference (received less sent) and, for a shortfall, its value
 * at the cost it left with; an extra sits on no stock on hand and has none.
 * A transfer whose every difference is resolved is marked no longer open.
 */
export const openTransferDifferences = defineProjection({
  name: 'open-transfer-differences',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each transfer received with a difference between what was sent and what was received, oldest first: the sending and receiving locations, the day it arrived, and each line whose difference is still open, with the difference in base units (received less sent), a shortfall's value at the cost it left with, and an outcome named and awaiting agreement; a transfer whose every difference is resolved is marked no longer open and holds no line.",
  consumes: [TransferReceived, TransferDifferenceNamed, TransferDifferenceResolved],
  row: OpenDifferencesRow,
  query: z.object({ fromStockLocationId: StockLocationId.optional(), toStockLocationId: StockLocationId.optional(), open: z.boolean().optional(), ...ListPage }),
  keyOf: (event) => (event.kind === 'transfer received' && event.payload.lines.every((line) => line.discrepancyBaseUnits === null) ? null : event.payload.transferId),
  apply: (row, event) => {
    if (event.kind === 'transfer received') {
      const { transferId, fromStockLocationId, stockLocationId, trading, day, lines } = event.payload;
      const differences = lines.flatMap(({ lineNumber, stockItemId, baseUnit, discrepancyBaseUnits, costSenSent, costSen }) =>
        discrepancyBaseUnits === null ? [] : [{ lineNumber, stockItemId, baseUnit, differenceBaseUnits: discrepancyBaseUnits, valueSen: discrepancyBaseUnits < 0 ? costSenSent - costSen : null, awaitingAgreement: null }],
      );
      return { transferId, fromStockLocationId, toStockLocationId: stockLocationId, trading, receivedDay: day, open: true, lines: differences };
    }
    if (row === undefined) return neverSent(event.kind, event.payload.transferId);
    if (event.kind === 'transfer difference named') {
      const { lineNumber, outcome, reason } = event.payload;
      return { ...row, lines: row.lines.map((line) => (line.lineNumber === lineNumber ? { ...line, awaitingAgreement: { outcome, reason } } : line)) };
    }
    const left = row.lines.filter((line) => line.lineNumber !== event.payload.lineNumber);
    return { ...row, open: left.length > 0, lines: left };
  },
});

export const transferProjections = [outletOrders, transfers, stockInTransit, openTransferDifferences] as const;
