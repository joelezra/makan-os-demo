import { GROUP_ROW, accept, deciderFor, recordIdOf, refuse, row } from '@makan/contracts';
import { market } from '../../organisation/domain/index.ts';
import { EMPTY, take, type Position } from './ledger.ts';
import type { declared } from './manifest.ts';
import { NO_ROW, STOCK_COSTING, dayFault, stationFault, stationRowOf, itemOf, itemRows, keyedOf, legalEntityFault, lineFault, locationFault, movementAt, outletOf, placeOf, packOf, present, todayAt } from './movement-decide.ts';
import { gpsFault, gpsReadingRecorded, locationCheckRowOf } from './location-check-decide.ts';
import { stockLocations } from './setup.ts';
import { TradingMode } from './movement.ts';
import { stockOnHand } from './stock-in.ts';
import { stockMonths } from './stock-month.ts';
import { OutletOrderId, OutletOrderPlaced, OutletOrderWithdrawn, TransferId, TransferReceived, TransferSent, TransferWithdrawn, outletOrders, transfers } from './transfer.ts';

const { on } = deciderFor<typeof declared>();

/**
 * The outlet order and transfer handlers (wms.md 3.5, 3.6, 4.1 to 4.3), each
 * judging its refusals in the order the manifest declares them. A movement is
 * stamped from its place as it stands: its outlet's trading mode and the
 * legal entity it trades under on the movement's day, or a warehouse's own. A transfer's
 * stock leaves the sender at its weighted average now, line by line. Only an
 * outlet's stock location places an outlet order.
 */
export const transferDecider = {
  'place outlet order': on('place outlet order', {
    load: (command) => ({
      location: row(stockLocations, command.body.stockLocationId),
      from: row(stockLocations, command.body.fromStockLocationId),
      ...itemRows(command.body.lines.map((line) => line.stockItemId)),
    }),
    thenLoad: (state) => outletOf(state.location),
    decide(state, command) {
      const { body } = command;
      const places = locationFault([
        { stockLocationId: body.stockLocationId, held: state.location },
        { stockLocationId: body.fromStockLocationId, held: state.from },
      ]);
      if (places !== undefined) return places;
      const location = present(state.location, `stock location ${body.stockLocationId}`);
      if (location.place.kind !== 'outlet') return refuse("not an outlet's stock location", { stockLocationId: body.stockLocationId });
      if (body.fromStockLocationId === body.stockLocationId) return refuse('same stock location', { stockLocationId: body.stockLocationId });
      const lines = lineFault(state, body.lines);
      if (lines !== undefined) return lines;
      const outlet = present(state.outlet, `outlet ${location.place.outletId}`);
      return accept([
        OutletOrderPlaced.emit(
          {
            outletOrderId: OutletOrderId.parse(recordIdOf(command.commandId)),
            stockLocationId: body.stockLocationId,
            outletId: outlet.outletId,
            trading: outlet.trading ?? TradingMode.enum.live,
            fromStockLocationId: body.fromStockLocationId,
            lines: body.lines.map((line, index) => {
              const item = present(itemOf(state, line.stockItemId), line.stockItemId);
              return { lineNumber: index + 1, stockItemId: line.stockItemId, baseUnits: line.baseUnits, baseUnit: item.baseUnit, keyed: keyedOf(item, line.pack) };
            }),
          },
          {},
        ),
      ]);
    },
  }),

  'withdraw outlet order': on('withdraw outlet order', {
    load: (command) => ({ order: row(outletOrders, command.body.outletOrderId) }),
    decide(state, command) {
      const { outletOrderId, reason } = command.body;
      if (state.order === undefined) return refuse('unknown outlet order', { outletOrderId });
      if (state.order.state === 'sent' || state.order.state === 'received') return refuse('outlet order already sent', { outletOrderId });
      if (state.order.state === 'withdrawn') return refuse('outlet order withdrawn', { outletOrderId });
      return accept([OutletOrderWithdrawn.emit({ outletOrderId, reason }, {})]);
    },
  }),

  'send transfer': on('send transfer', {
    load: (command) => ({
      ...locationCheckRowOf(),
      station: stationRowOf(command.actor),
      location: row(stockLocations, command.body.stockLocationId),
      to: row(stockLocations, command.body.toStockLocationId),
      order: row(outletOrders, command.body.outletOrderId ?? NO_ROW),
      held: row(stockOnHand, command.body.stockLocationId),
      months: row(stockMonths, command.body.stockLocationId),
      market: row(market, GROUP_ROW),
      ...itemRows(command.body.lines.map((line) => line.stockItemId)),
    }),
    thenLoad: (state) => outletOf(state.location),
    decide(state, command) {
      const { body } = command;
      const away = stationFault(command.actor, state.station, body.stockLocationId);
      if (away !== undefined) return away;
      const places = locationFault([
        { stockLocationId: body.stockLocationId, held: state.location },
        { stockLocationId: body.toStockLocationId, held: state.to },
      ]);
      if (places !== undefined) return places;
      const gps = gpsFault(command.actor, state.locationCheck, present(state.location, `stock location ${body.stockLocationId}`), body.gpsReading, command.issuedAt);
      if (gps !== undefined) return gps;
      if (body.toStockLocationId === body.stockLocationId) return refuse('same stock location', { stockLocationId: body.stockLocationId });
      const order = body.outletOrderId === null ? undefined : state.order;
      if (body.outletOrderId !== null) {
        const outletOrderId = body.outletOrderId;
        if (order === undefined) return refuse('unknown outlet order', { outletOrderId });
        if (order.state === 'sent' || order.state === 'received') return refuse('outlet order already sent', { outletOrderId });
        if (order.state === 'withdrawn') return refuse('outlet order withdrawn', { outletOrderId });
        if (order.fromStockLocationId !== body.stockLocationId || order.stockLocationId !== body.toStockLocationId) return refuse('outlet order between other stock locations', { outletOrderId });
      }
      const location = present(state.location, `stock location ${body.stockLocationId}`);
      const place = placeOf(location, state.outlet);
      const today = todayAt(place, state.market?.market, command.issuedAt);
      const day = body.day ?? today;
      const days = dayFault(day, today, state.held, state.months);
      if (days !== undefined) return days;
      const owner = legalEntityFault(place, day);
      if (owner !== undefined) return owner;
      const lines = lineFault(state, body.lines);
      if (lines !== undefined) return lines;
      const strayLine = body.lines.find((line) => line.outletOrderLineNumber !== null && order?.lines.find((ordered) => ordered.lineNumber === line.outletOrderLineNumber)?.stockItemId !== line.stockItemId);
      if (strayLine?.outletOrderLineNumber != null) return refuse('stock item not on that order line', { stockItemId: strayLine.stockItemId, outletOrderLineNumber: strayLine.outletOrderLineNumber });
      const positions = new Map<string, Position>();
      const sent = [];
      for (const [index, line] of body.lines.entries()) {
        const position = positions.get(line.stockItemId) ?? state.held?.items[line.stockItemId] ?? EMPTY;
        if (line.baseUnits > position.baseUnits) return refuse('more than on hand', { stockItemId: line.stockItemId, baseUnits: line.baseUnits, onHand: position.baseUnits });
        const { left, costSen } = take(position, line.baseUnits);
        positions.set(line.stockItemId, left);
        const item = present(itemOf(state, line.stockItemId), line.stockItemId);
        sent.push({ lineNumber: index + 1, stockItemId: line.stockItemId, baseUnits: line.baseUnits, baseUnit: item.baseUnit, costSen, keyed: keyedOf(item, line.pack), outletOrderLineNumber: line.outletOrderLineNumber });
      }
      return accept([
        TransferSent.emit(
          {
            ...movementAt(place, recordIdOf(command.commandId), day, body.proof),
            transferId: TransferId.parse(recordIdOf(command.commandId, 1)),
            toStockLocationId: body.toStockLocationId,
            outletOrderId: body.outletOrderId,
            lines: sent,
          },
          STOCK_COSTING,
        ),
        ...gpsReadingRecorded(command.actor, state.locationCheck, location, body.gpsReading, recordIdOf(command.commandId), command.issuedAt),
      ]);
    },
  }),

  'withdraw transfer': on('withdraw transfer', {
    load: (command) => ({ transfer: row(transfers, command.body.transferId), market: row(market, GROUP_ROW) }),
    thenLoad: (state) => ({ location: row(stockLocations, state.transfer?.fromStockLocationId ?? NO_ROW) }),
    lastLoad: (state) => outletOf(state.location),
    decide(state, command) {
      const { transferId, reason } = command.body;
      if (state.transfer === undefined) return refuse('unknown transfer', { transferId });
      if (state.transfer.state === 'received') return refuse('transfer already received', { transferId });
      if (state.transfer.state === 'withdrawn') return refuse('transfer withdrawn', { transferId });
      const { fromStockLocationId, toStockLocationId, outletOrderId } = state.transfer;
      const location = present(state.location, `stock location ${fromStockLocationId}`);
      const place = placeOf(location, state.outlet);
      const day = todayAt(place, state.market?.market, command.issuedAt);
      const owner = legalEntityFault(place, day);
      if (owner !== undefined) return owner;
      return accept([
        TransferWithdrawn.emit(
          {
            ...movementAt(place, recordIdOf(command.commandId), day, []),
            transferId,
            toStockLocationId,
            outletOrderId,
            reason,
            lines: state.transfer.lines.map(({ lineNumber, stockItemId, baseUnit, baseUnitsSent, costSen, outletOrderLineNumber }) => ({ lineNumber, stockItemId, baseUnits: baseUnitsSent, baseUnit, costSen, keyed: null, outletOrderLineNumber })),
          },
          STOCK_COSTING,
        ),
      ]);
    },
  }),

  'receive transfer': on('receive transfer', {
    load: (command) => ({
      ...locationCheckRowOf(),
      station: stationRowOf(command.actor),
      location: row(stockLocations, command.body.stockLocationId),
      transfer: row(transfers, command.body.transferId),
      held: row(stockOnHand, command.body.stockLocationId),
      months: row(stockMonths, command.body.stockLocationId),
      market: row(market, GROUP_ROW),
    }),
    thenLoad: (state) => ({ ...outletOf(state.location), ...itemRows(state.transfer?.lines.map((line) => line.stockItemId) ?? []) }),
    decide(state, command) {
      const { body } = command;
      const away = stationFault(command.actor, state.station, body.stockLocationId);
      if (away !== undefined) return away;
      const places = locationFault([{ stockLocationId: body.stockLocationId, held: state.location }]);
      if (places !== undefined) return places;
      const gps = gpsFault(command.actor, state.locationCheck, present(state.location, `stock location ${body.stockLocationId}`), body.gpsReading, command.issuedAt);
      if (gps !== undefined) return gps;
      const { transferId } = body;
      const transfer = state.transfer;
      if (transfer === undefined) return refuse('unknown transfer', { transferId });
      if (transfer.state === 'received') return refuse('transfer already received', { transferId });
      if (transfer.state === 'withdrawn') return refuse('transfer withdrawn', { transferId });
      if (transfer.toStockLocationId !== body.stockLocationId) return refuse('not the receiving stock location', { stockLocationId: body.stockLocationId });
      const location = present(state.location, `stock location ${body.stockLocationId}`);
      const place = placeOf(location, state.outlet);
      const today = todayAt(place, state.market?.market, command.issuedAt);
      const day = body.day ?? today;
      const days = dayFault(day, today, state.held, state.months);
      if (days !== undefined) return days;
      const owner = legalEntityFault(place, day);
      if (owner !== undefined) return owner;
      const stray = body.lines.find((given) => !transfer.lines.some((line) => line.lineNumber === given.lineNumber));
      if (stray !== undefined) return refuse('not a line of the transfer', { lineNumber: stray.lineNumber });
      const pairs = transfer.lines.map((line) => ({ line, given: body.lines.find((given) => given.lineNumber === line.lineNumber) ?? { lineNumber: line.lineNumber, baseUnits: 0, pack: null } }));
      const zero = pairs.find(({ given }) => (given.baseUnits === 0 ? (given.pack?.count ?? 0) > 0 : given.pack?.count === 0));
      if (zero !== undefined) return refuse('quantity of zero', { stockItemId: zero.line.stockItemId, lineNumber: zero.line.lineNumber });
      const noPack = pairs.find(({ line, given }) => given.baseUnits > 0 && given.pack !== null && packOf(present(itemOf(state, line.stockItemId), line.stockItemId), given.pack.name) === undefined);
      if (noPack?.given.pack != null) return refuse('unknown pack', { stockItemId: noPack.line.stockItemId, pack: noPack.given.pack.name });
      return accept([
        TransferReceived.emit(
          {
            ...movementAt(place, recordIdOf(command.commandId), day, body.proof),
            transferId,
            fromStockLocationId: transfer.fromStockLocationId,
            outletOrderId: transfer.outletOrderId,
            lines: pairs.map(({ line, given }) => ({
              lineNumber: line.lineNumber,
              stockItemId: line.stockItemId,
              baseUnit: line.baseUnit,
              baseUnitsSent: line.baseUnitsSent,
              costSenSent: line.costSen,
              baseUnitsReceived: given.baseUnits,
              costSen: given.baseUnits >= line.baseUnitsSent ? line.costSen : take({ baseUnits: line.baseUnitsSent, valueSen: line.costSen }, given.baseUnits).costSen,
              keyed: given.baseUnits === 0 ? null : keyedOf(present(itemOf(state, line.stockItemId), line.stockItemId), given.pack),
              discrepancyBaseUnits: given.baseUnits === line.baseUnitsSent ? null : given.baseUnits - line.baseUnitsSent,
            })),
          },
          STOCK_COSTING,
        ),
        ...gpsReadingRecorded(command.actor, state.locationCheck, location, body.gpsReading, recordIdOf(command.commandId), command.issuedAt),
      ]);
    },
  }),
};
