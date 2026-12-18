import { z } from 'zod';
import { OPERATIONS_GATE, STOCK_LOCATION_GATE, Actor, GROUP_KIND, GROUP_ROW, Instant, ItemCode, PurchaseOrderId, PurchaseOrderLineId, StockLocationId, TRADING_MODES, defineCommand, defineEvent, defineProjection, type EventOf } from '@makan/contracts';
import { BaseUnit, BaseUnits, BaseUnitsGiven, CalendarDate, CostSen, Keyed, LineNumber, ListPage, LocationAddress, LocationName, PackGiven, StockItemEnded, StockItemId, StockItemName, StockLocationEnded, SupplierDeliveryRecorded, SupplierEnded, SupplierId, numbered } from '../../wms/domain/index.ts';
import { MOST_LINE_SEN, MOST_MOVEMENT_LINES, NO_HIDDEN_CHARACTER } from '../../wms/domain/values.ts';
import { ANSWER_REMINDER_HOURS, MOST_ORDER_CHARS, PURCHASE_ORDER_STATES, SEND_WAYS } from './order.values.ts';

const OrderReason = z.string().trim().min(1).max(MOST_ORDER_CHARS.reason).regex(NO_HIDDEN_CHARACTER, 'no control or invisible characters').brand<'OrderReason'>();

const PurchaseOrderNumber = z.number().int().min(1);

const PurchaseOrderState = z.enum(PURCHASE_ORDER_STATES);

const SendWay = z.enum(SEND_WAYS);

const Trading = z.enum(TRADING_MODES);

const ROW_STOCK_LOCATION = { roles: ['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager'], stockLocation: { in: 'row', list: 'purchase-orders', key: 'purchaseOrderId', field: 'stockLocationId' } } as const;

const OrderLineGiven = z.object({ stockItemId: StockItemId, baseUnits: BaseUnitsGiven, pack: PackGiven.nullable().default(null), costSen: CostSen });

const ChangedLineGiven = OrderLineGiven.extend({ lineNumber: LineNumber.nullable().default(null) });

const ProposedLineGiven = z.object({ lineNumber: LineNumber, baseUnits: BaseUnitsGiven });

const eachLineOnce = (lines: readonly { lineNumber: number | null }[]) => {
  const named = lines.flatMap((line) => (line.lineNumber === null ? [] : [line.lineNumber]));
  return new Set(named).size === named.length;
};

const RaisePurchaseOrder = defineCommand({
  kind: 'raise purchase order',
  intent:
    "A manager raises a purchase order at a warehouse they hold (fnb-pos docs/spec/procurement.md 4.1; outlets order only through the warehouse, Joel 2026-12-13): the supplier, the day it is wanted by, and each line an item, the quantity in base units with the pack it was keyed in if any, and its expected cost in sen before tax; lines are numbered from 1 in the order given. It takes the next number of the group's live orders, or of its test orders at a test warehouse, and stays raised until it is sent. Refused, with nothing recorded: a stock location the group does not have, no longer uses, or that is not a warehouse; a supplier not on the list or no longer used; an item not on the list or taken off it; a quantity or pack count of zero; a pack the item does not have; a wanted-by day before today.",
  actorKinds: ['staff', 'system'],
  staff: STOCK_LOCATION_GATE,
  schema: z.object({ stockLocationId: StockLocationId, supplierId: SupplierId, wantedBy: CalendarDate, lines: z.array(OrderLineGiven).min(1).max(MOST_MOVEMENT_LINES) }),
});

const ChangePurchaseOrder = defineCommand({
  kind: 'change purchase order',
  intent:
    "A manager changes a purchase order before any of it has arrived (procurement.md 4.4): the wanted-by day and its lines, given whole. A line naming its number keeps that line, with its new quantity and cost; a line naming none is new. A line left out is dropped. A sign-off it had stays only when the change does not raise the expected total, each kept line weighed at no less than its old cost per unit times its new quantity; otherwise it is cleared. A sent order goes back to waiting on the supplier's answer, and the supplier is told. Refused, with nothing recorded: an order the group does not have, one withdrawn or closed, one with a supplier's proposed change waiting on the manager (`proposed change waiting`: the manager agrees to it or turns it down first, so a proposal is never dropped unanswered), one with a delivery recorded against it; a line number the order does not have; the item, quantity, pack and day refusals of `raise purchase order`; and, on a sent order, a change whose expected total, so weighed, is above the group's sign-off amount and more than the total it was sent at or signed off for (`sign-off needed`): a sent order is never raised past sign-off by changing it: the manager withdraws it and raises a new one (Joel 2026-12-13).",
  actorKinds: ['staff', 'system'],
  staff: ROW_STOCK_LOCATION,
  schema: z
    .object({ purchaseOrderId: PurchaseOrderId, wantedBy: CalendarDate, lines: z.array(ChangedLineGiven).min(1).max(MOST_MOVEMENT_LINES) })
    .refine((changed) => eachLineOnce(changed.lines), { path: ['lines'], message: 'each line of the order once' }),
});

const SignOffPurchaseOrder = defineCommand({
  kind: 'sign off purchase order',
  intent: "An owner or operations manager signs off a raised purchase order whose expected total is above the amount the group set (procurement.md 4.2, the spec's order approval), so it can be sent. Refused, with nothing recorded: an order the group does not have, one already signed off, one sent, withdrawn or closed, and one the group's settings do not ask sign-off of.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ purchaseOrderId: PurchaseOrderId }),
});

const SendPurchaseOrder = defineCommand({
  kind: 'send purchase order',
  intent:
    "A manager sends a raised purchase order (procurement.md 4.3): on the portal, where every contact of the supplier is told and answers there, or outside it, by phone, paper or the manager's own message, with the manager then answering for the supplier. Refused, with nothing recorded: an order the group does not have, one sent already, withdrawn or closed; one above the group's sign-off amount and not signed off; on the portal, an order of a test warehouse, which goes to no real supplier there, and a supplier with no contact on it.",
  actorKinds: ['staff', 'system'],
  staff: ROW_STOCK_LOCATION,
  schema: z.object({ purchaseOrderId: PurchaseOrderId, way: SendWay }),
});

const ConfirmPurchaseOrder = defineCommand({
  kind: 'confirm purchase order',
  intent:
    "The supplier confirms a sent purchase order as it stands, on the portal, or the manager does for a supplier it was sent to outside the portal (procurement.md 5.1). Refused, with nothing recorded: an order the group does not have, one not sent, one confirmed already, one withdrawn or closed, and one with a proposed change waiting on the manager.",
  actorKinds: ['staff', 'supplier', 'system'],
  staff: ROW_STOCK_LOCATION,
  schema: z.object({ purchaseOrderId: PurchaseOrderId }),
});

const ProposePurchaseOrderChange = defineCommand({
  kind: 'propose purchase order change',
  intent:
    "The supplier proposes another wanted-by day or other quantities for a sent purchase order (procurement.md 5.1, Q-PR-5), or the manager does for a supplier it was sent to outside the portal: the day, and each line it changes by number with the quantity it can supply in base units, zero for none. The manager agrees to it or turns it down. Refused, with nothing recorded: an order the group does not have, one not sent, one withdrawn or closed, one with a proposal waiting already; a line number the order does not have; a proposal that changes nothing; one with every line at zero, which is the supplier turning the order down and is answered outside the portal; a quantity, keyed by the manager, whose line cost, scaled to it, would pass the most a line may cost (`line cost past the limit`). A supplier's proposal is never refused for its cost, so no answer tells a supplier what a line it cannot see costs; the manager's agreeing to it is.",
  actorKinds: ['staff', 'supplier', 'system'],
  staff: ROW_STOCK_LOCATION,
  schema: z
    .object({ purchaseOrderId: PurchaseOrderId, wantedBy: CalendarDate, lines: z.array(ProposedLineGiven).max(MOST_MOVEMENT_LINES).default([]) })
    .refine((proposed) => eachLineOnce(proposed.lines), { path: ['lines'], message: 'each line of the order once' }),
});

const AgreeProposedChange = defineCommand({
  kind: 'agree proposed change',
  intent: "A manager agrees to the supplier's proposed change (procurement.md 5.1): the order takes its day and quantities, each line's expected cost scaled to its new quantity in whole sen, and is confirmed. A line proposed at zero is dropped. Refused, with nothing recorded: an order the group does not have and one with no proposal waiting; a line whose scaled cost would pass the most a line may cost (`line cost past the limit`); and a proposal whose expected total is above the group's sign-off amount and more than the total the order was sent at or signed off for (`sign-off needed`), as `change purchase order` refuses it.",
  actorKinds: ['staff', 'system'],
  staff: ROW_STOCK_LOCATION,
  schema: z.object({ purchaseOrderId: PurchaseOrderId }),
});

const TurnDownProposedChange = defineCommand({
  kind: 'turn down proposed change',
  intent: "A manager turns down the supplier's proposed change with a reason (procurement.md 5.1): the order stays as it was, sent and waiting on the supplier's answer, and the supplier is told. Refused, with nothing recorded: an order the group does not have and one with no proposal waiting.",
  actorKinds: ['staff', 'system'],
  staff: ROW_STOCK_LOCATION,
  schema: z.object({ purchaseOrderId: PurchaseOrderId, reason: OrderReason }),
});

const WithdrawPurchaseOrder = defineCommand({
  kind: 'withdraw purchase order',
  intent: "A manager withdraws a purchase order with a reason before any of it has arrived (procurement.md 4.4, the spec's cancel; CONTEXT keeps cancel for a void); it stays on record and a supplier it was sent to is told. Refused, with nothing recorded: an order the group does not have, one withdrawn or closed already, and one with a delivery recorded against it, which is closed short instead.",
  actorKinds: ['staff', 'system'],
  staff: ROW_STOCK_LOCATION,
  schema: z.object({ purchaseOrderId: PurchaseOrderId, reason: OrderReason }),
});

const ClosePurchaseOrder = defineCommand({
  kind: 'close purchase order',
  intent: "A manager closes a sent purchase order when no more of it is coming, with a reason (procurement.md 4.5): what never arrived shows as short, and no later delivery is matched to it. Refused, with nothing recorded: an order the group does not have, one not sent, and one withdrawn or closed already.",
  actorKinds: ['staff', 'system'],
  staff: ROW_STOCK_LOCATION,
  schema: z.object({ purchaseOrderId: PurchaseOrderId, reason: OrderReason }),
});

const SetPurchaseOrderSettings = defineCommand({
  kind: 'set purchase order settings',
  intent: "An owner or operations manager sets the group's order settings (procurement.md 4.2, 4.6, 6): the expected total in sen above which an order waits for sign-off (none: no sign-off), whether the supplier portal shows expected prices, and how many hours an order may go unanswered before the supplier's contacts are reminded once (none: no reminder). Each stays as set until set again.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({
    signOffAboveSen: z.number().int().min(1).max(MOST_LINE_SEN * MOST_MOVEMENT_LINES).nullable(),
    pricesShownToSupplier: z.boolean(),
    answerReminderHours: z.number().int().min(ANSWER_REMINDER_HOURS.least).max(ANSWER_REMINDER_HOURS.most).nullable(),
  }),
});

export const orderCommands = [RaisePurchaseOrder, ChangePurchaseOrder, SignOffPurchaseOrder, SendPurchaseOrder, ConfirmPurchaseOrder, ProposePurchaseOrderChange, AgreeProposedChange, TurnDownProposedChange, WithdrawPurchaseOrder, ClosePurchaseOrder, SetPurchaseOrderSettings] as const;

const OrderLine = z.object({ lineNumber: LineNumber, purchaseOrderLineId: PurchaseOrderLineId, stockItemId: StockItemId, code: ItemCode, name: StockItemName, baseUnit: BaseUnit, baseUnits: BaseUnits, keyed: Keyed.nullable(), costSen: CostSen });

const DeliverTo = z.object({ name: LocationName, address: LocationAddress });

const ProposedLine = z.object({ lineNumber: LineNumber, baseUnits: BaseUnitsGiven });

const orderLines = z
  .array(OrderLine)
  .min(1)
  .max(MOST_MOVEMENT_LINES)
  .refine(numbered, { message: 'lines are numbered from 1 in order' })
  .refine((lines) => new Set(lines.map((line) => line.purchaseOrderLineId)).size === lines.length, { message: 'each line has an id of its own' });

export const PurchaseOrderRaised = defineEvent({
  kind: 'purchase order raised',
  version: 1,
  intent: "A manager raised a purchase order at a warehouse: its number in the live or the test series (a test warehouse's orders are numbered apart), the warehouse's name and address as they stood, the supplier, the day it is wanted by, and each numbered line with its id, item with its code and name as they stood, quantity in base units, base unit, the pack keyed and its expected cost in sen before tax.",
  payload: z.object({ purchaseOrderId: PurchaseOrderId, number: PurchaseOrderNumber, trading: Trading.default('live'), stockLocationId: StockLocationId, deliverTo: DeliverTo, supplierId: SupplierId, wantedBy: CalendarDate, lines: orderLines }),
  traits: GROUP_KIND,
});

export const PurchaseOrderChanged = defineEvent({
  kind: 'purchase order changed',
  version: 1,
  intent: 'A manager changed a purchase order before any of it arrived: its wanted-by day and its lines as they now stand, a kept line keeping its id; a sign-off it had is cleared.',
  payload: z.object({ purchaseOrderId: PurchaseOrderId, wantedBy: CalendarDate, lines: orderLines }),
  traits: GROUP_KIND,
});

export const PurchaseOrderSignedOff = defineEvent({
  kind: 'purchase order signed off',
  version: 1,
  intent: 'An owner or operations manager signed off a purchase order above the group\'s sign-off amount, so it can be sent.',
  payload: z.object({ purchaseOrderId: PurchaseOrderId }),
  traits: GROUP_KIND,
});

export const PurchaseOrderSent = defineEvent({
  kind: 'purchase order sent',
  version: 1,
  intent: "A purchase order went to its supplier: the supplier, and on the portal, its contacts told, or outside it, the manager answering for the supplier; and whether the portal shows the supplier its expected prices, as the group's settings stood when it was sent.",
  payload: z.object({ purchaseOrderId: PurchaseOrderId, supplierId: SupplierId, way: SendWay, pricesShown: z.boolean() }),
  traits: GROUP_KIND,
});

export const PurchaseOrderConfirmed = defineEvent({
  kind: 'purchase order confirmed',
  version: 1,
  intent: 'The supplier, or the manager for it, confirmed a sent purchase order as it stands.',
  payload: z.object({ purchaseOrderId: PurchaseOrderId }),
  traits: GROUP_KIND,
});

export const PurchaseOrderChangeProposed = defineEvent({
  kind: 'purchase order change proposed',
  version: 1,
  intent: 'The supplier, or the manager for it, proposed another wanted-by day or other quantities for a sent purchase order: the day, and each line it changes with the quantity it can supply, zero for none.',
  payload: z.object({ purchaseOrderId: PurchaseOrderId, wantedBy: CalendarDate, lines: z.array(ProposedLine).max(MOST_MOVEMENT_LINES) }),
  traits: GROUP_KIND,
});

export const ProposedChangeAgreed = defineEvent({
  kind: 'proposed change agreed',
  version: 1,
  intent: "A manager agreed to the supplier's proposed change: the order's wanted-by day and lines as they now stand, a line proposed at zero dropped, and the order confirmed.",
  payload: z.object({ purchaseOrderId: PurchaseOrderId, wantedBy: CalendarDate, lines: orderLines }),
  traits: GROUP_KIND,
});

export const ProposedChangeTurnedDown = defineEvent({
  kind: 'proposed change turned down',
  version: 1,
  intent: "A manager turned down the supplier's proposed change, with a reason: the order stands as it was, waiting on the supplier's answer.",
  payload: z.object({ purchaseOrderId: PurchaseOrderId, reason: OrderReason }),
  traits: GROUP_KIND,
});

export const PurchaseOrderWithdrawn = defineEvent({
  kind: 'purchase order withdrawn',
  version: 1,
  intent: 'A manager withdrew a purchase order before any of it arrived, with a reason.',
  payload: z.object({ purchaseOrderId: PurchaseOrderId, reason: OrderReason }),
  traits: GROUP_KIND,
});

export const PurchaseOrderClosed = defineEvent({
  kind: 'purchase order closed',
  version: 1,
  intent: 'A manager closed a sent purchase order when no more was coming, with a reason: what never arrived is short.',
  payload: z.object({ purchaseOrderId: PurchaseOrderId, reason: OrderReason }),
  traits: GROUP_KIND,
});

const OrderSettings = z.object({ signOffAboveSen: z.number().int().min(1).nullable(), pricesShownToSupplier: z.boolean(), answerReminderHours: z.number().int().min(ANSWER_REMINDER_HOURS.least).max(ANSWER_REMINDER_HOURS.most).nullable() });

export const PurchaseOrderSettingsSet = defineEvent({
  kind: 'purchase order settings set',
  version: 1,
  intent: "An owner or operations manager set the group's order settings: the sign-off amount in sen (none: no sign-off), whether the portal shows expected prices, and the reminder after hours unanswered (none: no reminder).",
  payload: OrderSettings,
  traits: GROUP_KIND,
});

export const orderEvents = [
  PurchaseOrderRaised,
  PurchaseOrderChanged,
  PurchaseOrderSignedOff,
  PurchaseOrderSent,
  PurchaseOrderConfirmed,
  PurchaseOrderChangeProposed,
  ProposedChangeAgreed,
  ProposedChangeTurnedDown,
  PurchaseOrderWithdrawn,
  PurchaseOrderClosed,
  PurchaseOrderSettingsSet,
] as const;

const ITEM_REFUSALS = ['unknown stock item', StockItemEnded.kind, 'quantity of zero', 'unknown pack', 'day in the past'] as const;

/** Every refusal names the rule, and its detail the value that broke it (the stock location, the item, the order). Nothing of a refused command lands. */
export const orderCommandEntries = {
  'raise purchase order': {
    command: RaisePurchaseOrder,
    emits: ['purchase order raised'],
    refuses: ['unknown stock location', StockLocationEnded.kind, 'not a warehouse', 'unknown supplier', SupplierEnded.kind, ...ITEM_REFUSALS],
  },
  'change purchase order': {
    command: ChangePurchaseOrder,
    emits: ['purchase order changed'],
    refuses: ['unknown purchase order', 'purchase order withdrawn', 'purchase order closed', 'proposed change waiting', 'delivery already recorded', 'not a line of the purchase order', ...ITEM_REFUSALS, 'sign-off needed'],
  },
  'sign off purchase order': {
    command: SignOffPurchaseOrder,
    emits: ['purchase order signed off'],
    refuses: ['unknown purchase order', 'purchase order withdrawn', 'purchase order closed', 'purchase order already sent', 'purchase order already signed off', 'sign-off not needed'],
  },
  'send purchase order': {
    command: SendPurchaseOrder,
    emits: ['purchase order sent'],
    refuses: ['unknown purchase order', 'purchase order withdrawn', 'purchase order closed', 'purchase order already sent', 'sign-off needed', 'test order on the portal', 'no supplier contact'],
  },
  'confirm purchase order': {
    command: ConfirmPurchaseOrder,
    emits: ['purchase order confirmed'],
    refuses: ['unknown purchase order', 'purchase order withdrawn', 'purchase order closed', 'purchase order not sent', 'purchase order already confirmed', 'proposed change waiting'],
  },
  'propose purchase order change': {
    command: ProposePurchaseOrderChange,
    emits: ['purchase order change proposed'],
    refuses: ['unknown purchase order', 'purchase order withdrawn', 'purchase order closed', 'purchase order not sent', 'proposed change waiting', 'not a line of the purchase order', 'proposal changes nothing', 'proposal leaves no line', 'line cost past the limit'],
  },
  'agree proposed change': {
    command: AgreeProposedChange,
    emits: ['proposed change agreed'],
    refuses: ['unknown purchase order', 'no proposed change', 'line cost past the limit', 'sign-off needed'],
  },
  'turn down proposed change': {
    command: TurnDownProposedChange,
    emits: ['proposed change turned down'],
    refuses: ['unknown purchase order', 'no proposed change'],
  },
  'withdraw purchase order': {
    command: WithdrawPurchaseOrder,
    emits: ['purchase order withdrawn'],
    refuses: ['unknown purchase order', 'purchase order withdrawn', 'purchase order closed', 'delivery already recorded'],
  },
  'close purchase order': {
    command: ClosePurchaseOrder,
    emits: ['purchase order closed'],
    refuses: ['unknown purchase order', 'purchase order withdrawn', 'purchase order closed', 'purchase order not sent'],
  },
  'set purchase order settings': {
    command: SetPurchaseOrderSettings,
    emits: ['purchase order settings set'],
    refuses: [],
  },
} as const;

export const orderEventEntries = {
  'purchase order raised': PurchaseOrderRaised,
  'purchase order changed': PurchaseOrderChanged,
  'purchase order signed off': PurchaseOrderSignedOff,
  'purchase order sent': PurchaseOrderSent,
  'purchase order confirmed': PurchaseOrderConfirmed,
  'purchase order change proposed': PurchaseOrderChangeProposed,
  'proposed change agreed': ProposedChangeAgreed,
  'proposed change turned down': ProposedChangeTurnedDown,
  'purchase order withdrawn': PurchaseOrderWithdrawn,
  'purchase order closed': PurchaseOrderClosed,
  'purchase order settings set': PurchaseOrderSettingsSet,
} as const;

const neverRaised = (kind: string, id: string): never => {
  throw new Error(`procurement: '${kind}' for ${id}, which was never raised`);
};

const PurchaseOrderRow = z.object({
  purchaseOrderId: PurchaseOrderId,
  number: PurchaseOrderNumber,
  trading: Trading,
  stockLocationId: StockLocationId,
  supplierId: SupplierId,
  wantedBy: CalendarDate,
  state: PurchaseOrderState,
  signedOff: z.boolean(),
  way: SendWay.nullable(),
  proposal: z.object({ wantedBy: CalendarDate, lines: z.array(ProposedLine) }).nullable(),
  reason: OrderReason.nullable(),
  raisedBy: Actor,
  raisedAt: Instant,
  totalSen: z.number().int().min(0),
  lines: z.array(OrderLine),
});

const totalOf = (lines: readonly { costSen: number }[]) => lines.reduce((sum, line) => sum + line.costSen, 0);

/** Scales a line's expected cost to a new quantity, in whole sen, half up. */
export const scaledCost = (costSen: number, fromBaseUnits: number, toBaseUnits: number): number => {
  const numerator = BigInt(costSen) * BigInt(toBaseUnits) * 2n + BigInt(fromBaseUnits);
  return Number(numerator / (BigInt(fromBaseUnits) * 2n));
};

interface WeighedLine {
  readonly purchaseOrderLineId: string;
  readonly stockItemId: string;
  readonly baseUnits: number;
  readonly costSen: number;
}

/**
 * The expected total a change of an order is weighed at against its sign-off:
 * each line it keeps (same line, same item) at no less than its old cost per
 * unit times its new quantity, so a larger quantity at the old line cost does
 * not pass under a sign-off; a new line at the cost given.
 */
export const signOffTotalOf = (kept: readonly WeighedLine[], changed: readonly WeighedLine[]): number => {
  const before = new Map(kept.map((line) => [line.purchaseOrderLineId, line] as const));
  return changed.reduce((sum, line) => {
    const was = before.get(line.purchaseOrderLineId);
    const floor = was === undefined || was.stockItemId !== line.stockItemId || was.baseUnits === 0 ? 0 : scaledCost(was.costSen, was.baseUnits, line.baseUnits);
    return sum + Math.max(line.costSen, floor);
  }, 0);
};

/**
 * Every purchase order of the group, oldest first (procurement.md 4): its
 * number, warehouse, supplier and wanted-by day, where it stands, whether it
 * is signed off, how it was sent, the supplier's proposal waiting on the
 * manager, the reason it was withdrawn, closed or a proposal turned down,
 * who raised it and when, its expected total, and its lines. What has
 * arrived against each line is `purchase-order-arrivals`.
 */
export const purchaseOrders = defineProjection({
  name: 'purchase-orders',
  staffReads: { 'operations-manager': 'all', 'warehouse-manager': { stockLocationFields: ['stockLocationId'] } },
  intent: "Every purchase order, oldest first: its number and series (live or test), the warehouse it is for, the supplier, the day it is wanted by, its state (raised, sent, change proposed, confirmed, withdrawn or closed), whether it is signed off, how it was sent, the supplier's proposal waiting on the manager, the reason given to withdraw or close it or turn a proposal down, who raised it and when, its expected total in sen, and each numbered line with its id, item, quantity and expected cost.",
  consumes: [PurchaseOrderRaised, PurchaseOrderChanged, PurchaseOrderSignedOff, PurchaseOrderSent, PurchaseOrderConfirmed, PurchaseOrderChangeProposed, ProposedChangeAgreed, ProposedChangeTurnedDown, PurchaseOrderWithdrawn, PurchaseOrderClosed],
  row: PurchaseOrderRow,
  query: z.object({ stockLocationId: StockLocationId.optional(), supplierId: SupplierId.optional(), ...ListPage }),
  keyOf: (event) => event.payload.purchaseOrderId,
  apply: (row, event) => {
    if (event.kind === 'purchase order raised') {
      const { purchaseOrderId, number, trading, stockLocationId, supplierId, wantedBy, lines } = event.payload;
      return { purchaseOrderId, number, trading, stockLocationId, supplierId, wantedBy, state: PurchaseOrderState.enum.raised, signedOff: false, way: null, proposal: null, reason: null, raisedBy: event.actor, raisedAt: event.eventTime, totalSen: totalOf(lines), lines };
    }
    if (row === undefined) return neverRaised(event.kind, event.payload.purchaseOrderId);
    switch (event.kind) {
      case 'purchase order changed':
        return { ...row, wantedBy: event.payload.wantedBy, signedOff: row.signedOff && signOffTotalOf(row.lines, event.payload.lines) <= row.totalSen, state: row.state === 'raised' ? row.state : PurchaseOrderState.enum.sent, proposal: null, totalSen: totalOf(event.payload.lines), lines: event.payload.lines };
      case 'purchase order signed off':
        return { ...row, signedOff: true };
      case 'purchase order sent':
        return { ...row, state: PurchaseOrderState.enum.sent, way: event.payload.way };
      case 'purchase order confirmed':
        return { ...row, state: PurchaseOrderState.enum.confirmed };
      case 'purchase order change proposed':
        return { ...row, state: PurchaseOrderState.enum['change proposed'], proposal: { wantedBy: event.payload.wantedBy, lines: event.payload.lines } };
      case 'proposed change agreed':
        return { ...row, state: PurchaseOrderState.enum.confirmed, proposal: null, wantedBy: event.payload.wantedBy, totalSen: totalOf(event.payload.lines), lines: event.payload.lines };
      case 'proposed change turned down':
        return { ...row, state: PurchaseOrderState.enum.sent, proposal: null, reason: event.payload.reason };
      case 'purchase order withdrawn':
        return { ...row, state: PurchaseOrderState.enum.withdrawn, reason: event.payload.reason };
      case 'purchase order closed':
        return { ...row, state: PurchaseOrderState.enum.closed, reason: event.payload.reason };
    }
  },
});

const ArrivedLine = z.object({ purchaseOrderLineId: PurchaseOrderLineId, baseUnitsArrived: BaseUnitsGiven });

const ArrivalsRow = z.object({
  purchaseOrderId: PurchaseOrderId,
  stockLocationId: StockLocationId,
  supplierId: SupplierId,
  trading: Trading,
  open: z.boolean(),
  deliveries: z.number().int().min(0),
  lines: z.array(ArrivedLine),
  notMatched: z.number().int().min(0),
});

type ArrivalsRowOf = z.infer<typeof ArrivalsRow>;

const matches = (row: ArrivalsRowOf, delivery: EventOf<typeof SupplierDeliveryRecorded>['payload']) =>
  row.open && delivery.stockLocationId === row.stockLocationId && delivery.supplierId === row.supplierId && delivery.trading === row.trading;

/**
 * What has arrived against each purchase order (procurement.md 4.5, 5.3), from
 * the deliveries WMS records that name one: per order line, the base units
 * taken in, over every delivery; and how many deliveries counted. WMS never
 * refuses a delivery for the order it names (it sells alone and holds no
 * orders), so this is where a delivery is matched: it counts only when it came
 * to the order's own warehouse, from the order's supplier, in the order's
 * series (live or test), while the order is neither withdrawn nor closed.
 * Any other delivery naming the order, or naming one the group never raised,
 * counts in `notMatched` and moves nothing here; the order's warehouse and
 * supplier are the order's, never a delivery's.
 */
export const purchaseOrderArrivals = defineProjection({
  name: 'purchase-order-arrivals',
  staffReads: { 'operations-manager': 'all', 'warehouse-manager': { stockLocationFields: ['stockLocationId'] } },
  intent: "What has arrived against each purchase order, from the supplier deliveries recorded against it: the order's warehouse, supplier and series, whether it still takes deliveries, how many deliveries counted and per order line the base units taken in over them, and how many deliveries named it but did not match it (another warehouse, supplier or series, or an order withdrawn or closed).",
  consumes: [PurchaseOrderRaised, PurchaseOrderWithdrawn, PurchaseOrderClosed, SupplierDeliveryRecorded],
  row: ArrivalsRow,
  query: z.object({ purchaseOrderId: PurchaseOrderId.optional(), ...ListPage }),
  keyOf: (event) => event.payload.purchaseOrderId,
  apply: (row, event): ArrivalsRowOf => {
    switch (event.kind) {
      case 'purchase order raised': {
        const { purchaseOrderId, stockLocationId, supplierId, trading } = event.payload;
        return { purchaseOrderId, stockLocationId, supplierId, trading, open: true, deliveries: row?.deliveries ?? 0, lines: row?.lines ?? [], notMatched: row?.notMatched ?? 0 };
      }
      case 'purchase order withdrawn':
      case 'purchase order closed':
        return row === undefined ? neverRaised(event.kind, event.payload.purchaseOrderId) : { ...row, open: false };
      case SupplierDeliveryRecorded.kind: {
        const purchaseOrderId = event.payload.purchaseOrderId ?? neverRaised(event.kind, '');
        if (row === undefined) return { purchaseOrderId, stockLocationId: event.payload.stockLocationId, supplierId: event.payload.supplierId, trading: event.payload.trading, open: false, deliveries: 0, lines: [], notMatched: 1 };
        if (!matches(row, event.payload)) return { ...row, notMatched: row.notMatched + 1 };
        const taken = new Map(row.lines.map((line) => [line.purchaseOrderLineId, line.baseUnitsArrived] as const));
        for (const line of event.payload.lines) {
          if (line.purchaseOrderLineId !== null) taken.set(line.purchaseOrderLineId, (taken.get(line.purchaseOrderLineId) ?? 0) + line.baseUnits);
        }
        return { ...row, deliveries: row.deliveries + 1, lines: [...taken].map(([purchaseOrderLineId, baseUnitsArrived]) => ({ purchaseOrderLineId, baseUnitsArrived })) };
      }
    }
  },
});

/** The group's last purchase order number in each series, live and test, so the next order there takes the one after it. */
export const purchaseOrderNumbers = defineProjection({
  name: 'purchase-order-numbers',
  intent: "The group's last purchase order number in each series, live and test: the next order raised there takes the one after it, so a test warehouse's orders never use up a live number.",
  consumes: [PurchaseOrderRaised],
  row: z.object({ last: PurchaseOrderNumber }),
  query: z.void(),
  keyOf: (event) => event.payload.trading,
  apply: (row, event) => ({ last: Math.max(row?.last ?? 0, event.payload.number) }),
});

/** The group's order settings as an owner last set them; no row means the defaults (order.values.ts `DEFAULT_ORDER_SETTINGS`). */
export const purchaseOrderSettings = defineProjection({
  name: 'purchase-order-settings',
  staffReads: { 'operations-manager': 'all', 'warehouse-manager': 'all' },
  intent: "The group's order settings as last set: the sign-off amount in sen (none: no sign-off), whether the supplier portal shows expected prices, and the reminder after hours unanswered (none: no reminder). No row: the defaults.",
  consumes: [PurchaseOrderSettingsSet],
  row: OrderSettings,
  query: z.void(),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => event.payload,
});

const SupplierOrderLine = OrderLine.extend({ costSen: CostSen.nullable() });

const SupplierOrderRow = z.object({
  purchaseOrderId: PurchaseOrderId,
  number: PurchaseOrderNumber,
  trading: Trading,
  stockLocationId: StockLocationId,
  deliverTo: DeliverTo,
  supplierId: SupplierId.nullable(),
  wantedBy: CalendarDate,
  state: PurchaseOrderState,
  pricesShown: z.boolean(),
  sentAt: Instant.nullable(),
  proposal: z.object({ wantedBy: CalendarDate, lines: z.array(ProposedLine) }).nullable(),
  reason: OrderReason.nullable(),
  totalSen: z.number().int().min(0).nullable(),
  lines: z.array(SupplierOrderLine),
});

type SupplierOrderLineOf = z.infer<typeof SupplierOrderLine>;

const priced = (shown: boolean, lines: readonly SupplierOrderLineOf[]) => ({
  totalSen: shown ? lines.reduce((sum, line) => sum + (line.costSen ?? 0), 0) : null,
  lines: lines.map((line) => ({ ...line, costSen: shown ? line.costSen : null })),
});

const shownTo = (row: z.infer<typeof SupplierOrderRow>) => row.sentAt === null || row.pricesShown;

const supplierPurchaseOrders = defineProjection({
  name: 'supplier-purchase-orders',
  supplierField: 'supplierId',
  intent: "The purchase orders a supplier sees on the portal, oldest first: only those sent to it on the portal, and only to its own contacts. Each with its number and whether it is a test warehouse's, the warehouse it goes to with its name and address, the day it is wanted by, its state, when it was sent, the supplier's own proposal waiting on the manager, the reason given to turn a proposal down, withdraw or close it, and its numbered lines; the expected cost of each line and the total only where the group showed prices when it was sent.",
  consumes: [PurchaseOrderRaised, PurchaseOrderChanged, PurchaseOrderSent, PurchaseOrderConfirmed, PurchaseOrderChangeProposed, ProposedChangeAgreed, ProposedChangeTurnedDown, PurchaseOrderWithdrawn, PurchaseOrderClosed],
  row: SupplierOrderRow,
  query: z.object({ purchaseOrderId: PurchaseOrderId.optional(), ...ListPage }),
  keyOf: (event) => event.payload.purchaseOrderId,
  apply: (row, event) => {
    if (event.kind === 'purchase order raised') {
      const { purchaseOrderId, number, trading, stockLocationId, deliverTo, wantedBy, lines } = event.payload;
      return { purchaseOrderId, number, trading, stockLocationId, deliverTo, supplierId: null, wantedBy, state: PurchaseOrderState.enum.raised, pricesShown: false, sentAt: null, proposal: null, reason: null, ...priced(true, lines) };
    }
    if (row === undefined) return neverRaised(event.kind, event.payload.purchaseOrderId);
    switch (event.kind) {
      case 'purchase order changed':
        return { ...row, wantedBy: event.payload.wantedBy, state: row.state === 'raised' ? row.state : PurchaseOrderState.enum.sent, proposal: null, ...priced(shownTo(row), event.payload.lines) };
      case 'purchase order sent':
        return { ...row, state: PurchaseOrderState.enum.sent, sentAt: event.eventTime, pricesShown: event.payload.pricesShown, supplierId: event.payload.way === 'portal' ? event.payload.supplierId : null, ...priced(event.payload.pricesShown, row.lines) };
      case 'purchase order confirmed':
        return { ...row, state: PurchaseOrderState.enum.confirmed };
      case 'purchase order change proposed':
        return { ...row, state: PurchaseOrderState.enum['change proposed'], proposal: { wantedBy: event.payload.wantedBy, lines: event.payload.lines } };
      case 'proposed change agreed':
        return { ...row, state: PurchaseOrderState.enum.confirmed, proposal: null, wantedBy: event.payload.wantedBy, ...priced(shownTo(row), event.payload.lines) };
      case 'proposed change turned down':
        return { ...row, state: PurchaseOrderState.enum.sent, proposal: null, reason: event.payload.reason };
      case 'purchase order withdrawn':
        return { ...row, state: PurchaseOrderState.enum.withdrawn, reason: event.payload.reason };
      case 'purchase order closed':
        return { ...row, state: PurchaseOrderState.enum.closed, reason: event.payload.reason };
    }
  },
});

export const orderProjections = [purchaseOrders, purchaseOrderArrivals, purchaseOrderNumbers, purchaseOrderSettings, supplierPurchaseOrders] as const;
