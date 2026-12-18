import { GROUP_ROW, PurchaseOrderId, PurchaseOrderLineId, accept, businessDayAt, deciderFor, marketAt, recordIdOf, refuse, row, type Actor, type Instant, type RowOf } from '@makan/contracts';
import { market } from '../../organisation/domain/index.ts';
import { MOST_LINE_SEN } from '../../wms/domain/values.ts';
import { CalendarDate, SupplierEnded, itemOf, itemRows, keyedOf, lineFault, locationFault, stockLocations, suppliers } from '../../wms/domain/index.ts';
import { supplierContactCounts, type contactRecords } from './contacts.ts';
import { contactHandlers } from './contacts-decider.ts';
import { messageHandlers } from './messages-decider.ts';
import type { declared } from './manifest.ts';
import { DEFAULT_ORDER_SETTINGS, FIRST_ORDER_NUMBER } from './order.values.ts';
import {
  ProposedChangeAgreed,
  ProposedChangeTurnedDown,
  PurchaseOrderChangeProposed,
  PurchaseOrderChanged,
  PurchaseOrderClosed,
  PurchaseOrderConfirmed,
  PurchaseOrderRaised,
  PurchaseOrderSent,
  PurchaseOrderSettingsSet,
  PurchaseOrderSignedOff,
  PurchaseOrderWithdrawn,
  purchaseOrderArrivals,
  purchaseOrderNumbers,
  purchaseOrderSettings,
  purchaseOrders,
  scaledCost,
  signOffTotalOf,
} from './order.ts';

const { on, define } = deciderFor<typeof declared, (typeof contactRecords)[number]>();

type OrderRow = RowOf<typeof purchaseOrders>;
type OrderLineKept = OrderRow['lines'][number];
type Items = Parameters<typeof lineFault>[0];
type LineGiven = { readonly stockItemId: string; readonly baseUnits: number; readonly pack: { readonly name: string; readonly count: number } | null; readonly costSen: number };

const NO_SUPPLIER = '00000000-0000-0000-0000-000000000000';

const SENT_STATES: readonly OrderRow['state'][] = ['sent', 'change proposed', 'confirmed'];

const marketToday = (groupMarket: RowOf<typeof market> | undefined, at: Instant) => {
  const local = marketAt(undefined, groupMarket?.market);
  return CalendarDate.parse(businessDayAt(at, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: 0 }).date);
};

const settingsOf = (held: RowOf<typeof purchaseOrderSettings> | undefined) => held ?? DEFAULT_ORDER_SETTINGS;

const needsSignOff = (order: Pick<OrderRow, 'totalSen' | 'signedOff'>, settings: ReturnType<typeof settingsOf>) => settings.signOffAboveSen !== null && order.totalSen > settings.signOffAboveSen && !order.signedOff;

const changedPastSignOff = (order: OrderRow, totalSen: number, settings: ReturnType<typeof settingsOf>) =>
  SENT_STATES.includes(order.state) && settings.signOffAboveSen !== null && totalSen > settings.signOffAboveSen && (!order.signedOff || totalSen > order.totalSen);

const seriesOf = (location: RowOf<typeof stockLocations> | undefined) => (location?.place.kind === 'warehouse' && location.place.trading === 'test' ? 'test' : 'live');


const orderFault = (order: OrderRow | undefined, purchaseOrderId: string) => {
  if (order === undefined) return refuse('unknown purchase order', { purchaseOrderId });
  if (order.state === 'withdrawn') return refuse('purchase order withdrawn', { purchaseOrderId });
  if (order.state === 'closed') return refuse('purchase order closed', { purchaseOrderId });
  return undefined;
};

const lineOf = (state: Items, line: LineGiven, lineNumber: number, purchaseOrderLineId: string) => {
  const item = itemOf(state, line.stockItemId);
  if (item === undefined) throw new Error(`procurement: stock item ${line.stockItemId} not loaded`);
  return { lineNumber, purchaseOrderLineId: PurchaseOrderLineId.parse(purchaseOrderLineId), stockItemId: item.stockItemId, code: item.code, name: item.name, baseUnit: item.baseUnit, baseUnits: line.baseUnits, keyed: keyedOf(item, line.pack), costSen: line.costSen };
};

const orderRow = (command: { readonly body: { readonly purchaseOrderId: string } }) => ({ order: row(purchaseOrders, command.body.purchaseOrderId) });

const notTheirs = (order: OrderRow | undefined, actor: Actor) => order !== undefined && actor.kind === 'supplier' && actor.supplierId !== order.supplierId;

/** Pure: state in through `load`, a decision out. Each handler judges its refusals in the order the manifest declares them. */
export const decider = define({
  'raise purchase order': on('raise purchase order', {
    load: (command) => ({
      location: row(stockLocations, command.body.stockLocationId),
      supplier: row(suppliers, command.body.supplierId),
      market: row(market, GROUP_ROW),
      ...itemRows(command.body.lines.map((line) => line.stockItemId)),
    }),
    thenLoad: (state) => ({ numbers: row(purchaseOrderNumbers, seriesOf(state.location)) }),
    decide(state, command) {
      const { body } = command;
      const place = locationFault([{ stockLocationId: body.stockLocationId, held: state.location }]);
      if (place !== undefined) return place;
      if (state.location?.place.kind !== 'warehouse') return refuse('not a warehouse', { stockLocationId: body.stockLocationId });
      if (state.supplier === undefined) return refuse('unknown supplier', { supplierId: body.supplierId });
      if (state.supplier.endedAt !== null) return refuse(SupplierEnded.kind, { supplierId: body.supplierId });
      const lines = lineFault(state, body.lines);
      if (lines !== undefined) return lines;
      if (body.wantedBy < marketToday(state.market, command.issuedAt)) return refuse('day in the past', { day: body.wantedBy });
      return accept([
        PurchaseOrderRaised.emit(
          {
            purchaseOrderId: PurchaseOrderId.parse(recordIdOf(command.commandId)),
            number: (state.numbers?.last ?? FIRST_ORDER_NUMBER - 1) + 1,
            trading: seriesOf(state.location),
            stockLocationId: body.stockLocationId,
            deliverTo: { name: state.location.name, address: state.location.address },
            supplierId: body.supplierId,
            wantedBy: body.wantedBy,
            lines: body.lines.map((line, index) => lineOf(state, line, index + 1, recordIdOf(command.commandId, index + 1))),
          },
          {},
        ),
      ]);
    },
  }),

  'change purchase order': on('change purchase order', {
    load: (command) => ({
      ...orderRow(command),
      arrived: row(purchaseOrderArrivals, command.body.purchaseOrderId),
      settings: row(purchaseOrderSettings, GROUP_ROW),
      market: row(market, GROUP_ROW),
      ...itemRows(command.body.lines.map((line) => line.stockItemId)),
    }),
    decide(state, command) {
      const { body } = command;
      const fault = orderFault(state.order, body.purchaseOrderId);
      if (fault !== undefined) return fault;
      if (state.order?.state === 'change proposed') return refuse('proposed change waiting', { purchaseOrderId: body.purchaseOrderId });
      if ((state.arrived?.deliveries ?? 0) > 0) return refuse('delivery already recorded', { purchaseOrderId: body.purchaseOrderId });
      const kept = new Map((state.order?.lines ?? []).map((line) => [line.lineNumber, line] as const));
      const stray = body.lines.find((line) => line.lineNumber !== null && !kept.has(line.lineNumber));
      if (stray?.lineNumber != null) return refuse('not a line of the purchase order', { purchaseOrderId: body.purchaseOrderId, lineNumber: stray.lineNumber });
      const lines = lineFault(state, body.lines);
      if (lines !== undefined) return lines;
      if (body.wantedBy < marketToday(state.market, command.issuedAt)) return refuse('day in the past', { day: body.wantedBy });
      const changed = body.lines.map((line, index) => {
        const keptLine = line.lineNumber === null ? undefined : kept.get(line.lineNumber);
        return lineOf(state, line, index + 1, keptLine?.purchaseOrderLineId ?? recordIdOf(command.commandId, index + 1));
      });
      const totalSen = state.order === undefined ? 0 : signOffTotalOf(state.order.lines, changed);
      if (state.order !== undefined && changedPastSignOff(state.order, totalSen, settingsOf(state.settings))) return refuse('sign-off needed', { purchaseOrderId: body.purchaseOrderId, totalSen });
      return accept([PurchaseOrderChanged.emit({ purchaseOrderId: body.purchaseOrderId, wantedBy: body.wantedBy, lines: changed }, {})]);
    },
  }),

  'sign off purchase order': on('sign off purchase order', {
    load: (command) => ({ ...orderRow(command), settings: row(purchaseOrderSettings, GROUP_ROW) }),
    decide(state, command) {
      const { purchaseOrderId } = command.body;
      const fault = orderFault(state.order, purchaseOrderId);
      if (fault !== undefined || state.order === undefined) return fault ?? refuse('unknown purchase order', { purchaseOrderId });
      if (SENT_STATES.includes(state.order.state)) return refuse('purchase order already sent', { purchaseOrderId });
      if (state.order.signedOff) return refuse('purchase order already signed off', { purchaseOrderId });
      if (!needsSignOff(state.order, settingsOf(state.settings))) return refuse('sign-off not needed', { purchaseOrderId, totalSen: state.order.totalSen });
      return accept([PurchaseOrderSignedOff.emit({ purchaseOrderId }, {})]);
    },
  }),

  'send purchase order': on('send purchase order', {
    load: (command) => ({ ...orderRow(command), settings: row(purchaseOrderSettings, GROUP_ROW) }),
    thenLoad: (state) => ({ contacts: row(supplierContactCounts, state.order?.supplierId ?? NO_SUPPLIER) }),
    decide(state, command) {
      const { purchaseOrderId, way } = command.body;
      const fault = orderFault(state.order, purchaseOrderId);
      if (fault !== undefined || state.order === undefined) return fault ?? refuse('unknown purchase order', { purchaseOrderId });
      if (SENT_STATES.includes(state.order.state)) return refuse('purchase order already sent', { purchaseOrderId });
      if (needsSignOff(state.order, settingsOf(state.settings))) return refuse('sign-off needed', { purchaseOrderId, totalSen: state.order.totalSen });
      const { supplierId } = state.order;
      if (way === 'portal' && state.order.trading === 'test') return refuse('test order on the portal', { purchaseOrderId });
      if (way === 'portal' && (state.contacts?.contacts ?? 0) === 0) return refuse('no supplier contact', { supplierId });
      return accept([PurchaseOrderSent.emit({ purchaseOrderId, supplierId, way, pricesShown: settingsOf(state.settings).pricesShownToSupplier }, {})]);
    },
  }),

  'confirm purchase order': on('confirm purchase order', {
    load: orderRow,
    decide(state, command) {
      const { purchaseOrderId } = command.body;
      if (notTheirs(state.order, command.actor)) return refuse('unknown purchase order', { purchaseOrderId });
      const fault = orderFault(state.order, purchaseOrderId);
      if (fault !== undefined || state.order === undefined) return fault ?? refuse('unknown purchase order', { purchaseOrderId });
      if (state.order.state === 'raised') return refuse('purchase order not sent', { purchaseOrderId });
      if (state.order.state === 'confirmed') return refuse('purchase order already confirmed', { purchaseOrderId });
      if (state.order.state === 'change proposed') return refuse('proposed change waiting', { purchaseOrderId });
      return accept([PurchaseOrderConfirmed.emit({ purchaseOrderId }, {})]);
    },
  }),

  'propose purchase order change': on('propose purchase order change', {
    load: orderRow,
    decide(state, command) {
      const { purchaseOrderId, wantedBy, lines } = command.body;
      if (notTheirs(state.order, command.actor)) return refuse('unknown purchase order', { purchaseOrderId });
      const fault = orderFault(state.order, purchaseOrderId);
      if (fault !== undefined || state.order === undefined) return fault ?? refuse('unknown purchase order', { purchaseOrderId });
      if (state.order.state === 'raised') return refuse('purchase order not sent', { purchaseOrderId });
      if (state.order.state === 'change proposed') return refuse('proposed change waiting', { purchaseOrderId });
      const held = new Map(state.order.lines.map((line) => [line.lineNumber, line] as const));
      const stray = lines.find((line) => !held.has(line.lineNumber));
      if (stray !== undefined) return refuse('not a line of the purchase order', { purchaseOrderId, lineNumber: stray.lineNumber });
      const changed = lines.filter((line) => held.get(line.lineNumber)?.baseUnits !== line.baseUnits);
      if (wantedBy === state.order.wantedBy && changed.length === 0) return refuse('proposal changes nothing', { purchaseOrderId });
      const zeroed = new Set(lines.filter((line) => line.baseUnits === 0).map((line) => line.lineNumber));
      if (state.order.lines.every((line) => zeroed.has(line.lineNumber))) return refuse('proposal leaves no line', { purchaseOrderId });
      const tooDear = changed.find((line) => {
        const kept = held.get(line.lineNumber);
        if (command.actor.kind === 'supplier') return false;
        return kept !== undefined && scaledCost(kept.costSen, kept.baseUnits, line.baseUnits) > MOST_LINE_SEN;
      });
      if (tooDear !== undefined) return refuse('line cost past the limit', { purchaseOrderId, lineNumber: tooDear.lineNumber });
      return accept([PurchaseOrderChangeProposed.emit({ purchaseOrderId, wantedBy, lines: changed }, {})]);
    },
  }),

  'agree proposed change': on('agree proposed change', {
    load: (command) => ({ ...orderRow(command), settings: row(purchaseOrderSettings, GROUP_ROW) }),
    decide(state, command) {
      const { purchaseOrderId } = command.body;
      const order = state.order;
      if (order === undefined) return refuse('unknown purchase order', { purchaseOrderId });
      if (order.state !== 'change proposed' || order.proposal === null) return refuse('no proposed change', { purchaseOrderId });
      const proposed = new Map(order.proposal.lines.map((line) => [line.lineNumber, line.baseUnits] as const));
      const lines = order.lines
        .map((line): OrderLineKept | null => {
          const baseUnits = proposed.get(line.lineNumber);
          if (baseUnits === undefined || baseUnits === line.baseUnits) return line;
          if (baseUnits === 0) return null;
          return { ...line, baseUnits, keyed: null, costSen: scaledCost(line.costSen, line.baseUnits, baseUnits) };
        })
        .filter((line): line is OrderLineKept => line !== null)
        .map((line, index) => ({ ...line, lineNumber: index + 1 }));
      const tooDear = lines.find((line) => line.costSen > MOST_LINE_SEN);
      if (tooDear !== undefined) return refuse('line cost past the limit', { purchaseOrderId, lineNumber: tooDear.lineNumber });
      const totalSen = lines.reduce((sum, line) => sum + line.costSen, 0);
      if (changedPastSignOff(order, totalSen, settingsOf(state.settings))) return refuse('sign-off needed', { purchaseOrderId, totalSen });
      return accept([ProposedChangeAgreed.emit({ purchaseOrderId, wantedBy: order.proposal.wantedBy, lines }, {})]);
    },
  }),

  'turn down proposed change': on('turn down proposed change', {
    load: orderRow,
    decide(state, command) {
      const { purchaseOrderId, reason } = command.body;
      if (state.order === undefined) return refuse('unknown purchase order', { purchaseOrderId });
      if (state.order.state !== 'change proposed') return refuse('no proposed change', { purchaseOrderId });
      return accept([ProposedChangeTurnedDown.emit({ purchaseOrderId, reason }, {})]);
    },
  }),

  'withdraw purchase order': on('withdraw purchase order', {
    load: (command) => ({ ...orderRow(command), arrived: row(purchaseOrderArrivals, command.body.purchaseOrderId) }),
    decide(state, command) {
      const { purchaseOrderId, reason } = command.body;
      const fault = orderFault(state.order, purchaseOrderId);
      if (fault !== undefined) return fault;
      if ((state.arrived?.deliveries ?? 0) > 0) return refuse('delivery already recorded', { purchaseOrderId });
      return accept([PurchaseOrderWithdrawn.emit({ purchaseOrderId, reason }, {})]);
    },
  }),

  'close purchase order': on('close purchase order', {
    load: orderRow,
    decide(state, command) {
      const { purchaseOrderId, reason } = command.body;
      const fault = orderFault(state.order, purchaseOrderId);
      if (fault !== undefined || state.order === undefined) return fault ?? refuse('unknown purchase order', { purchaseOrderId });
      if (state.order.state === 'raised') return refuse('purchase order not sent', { purchaseOrderId });
      return accept([PurchaseOrderClosed.emit({ purchaseOrderId, reason }, {})]);
    },
  }),

  'set purchase order settings': on('set purchase order settings', {
    load: () => ({}),
    decide: (_state, command) => accept([PurchaseOrderSettingsSet.emit(command.body, {})]),
  }),

  ...contactHandlers,
  ...messageHandlers,
});

