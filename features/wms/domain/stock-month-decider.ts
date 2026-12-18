import { GROUP_ROW, accept, deciderFor, refuse, row, type ProjectionRowEntry, type RowOf } from '@makan/contracts';
import { market } from '../../organisation/domain/index.ts';
import type { declared } from './manifest.ts';
import { STOCK_COSTING, legalEntityFault, legalEntityIdOn, outletOf, placeOf, present, todayAt, tradingOf } from './movement-decide.ts';
import { CalendarDate } from './movement.ts';
import { StockItemId, stockLocations } from './setup.ts';
import { StockMonthClosed, stockMonths } from './stock-month.ts';
import { lastDayOf, monthAfter } from './stock-month.values.ts';
import { stockInTransit, transfers } from './transfer.ts';

const { on } = deciderFor<typeof declared>();

const sentRows = (transferIds: readonly string[]) =>
  Object.fromEntries(transferIds.flatMap((transferId) => [[`transfer ${transferId}`, row(transfers, transferId)], [`transit ${transferId}`, row(stockInTransit, transferId)]])) as Record<`transfer ${string}`, ProjectionRowEntry<typeof transfers>> &
    Record<`transit ${string}`, ProjectionRowEntry<typeof stockInTransit>>;

type Sent = { readonly [K in `transfer ${string}`]: RowOf<typeof transfers> | undefined } & { readonly [K in `transit ${string}`]: RowOf<typeof stockInTransit> | undefined };

/**
 * The stock month handler (wms.md 7.8), judging its refusals in the order
 * the manifest declares them. The closing stock is the location's month end
 * as stock-months holds it; a transfer it sent is in transit at the month's
 * last day when it left by then and was neither withdrawn nor received by
 * then, or was received by then short (what is still on the way).
 */
export const stockMonthDecider = {
  'close stock month': on('close stock month', {
    load: (command) => ({ location: row(stockLocations, command.body.stockLocationId), months: row(stockMonths, command.body.stockLocationId), market: row(market, GROUP_ROW) }),
    thenLoad: (state) => ({ ...outletOf(state.location), ...sentRows((state.months?.sent ?? []).map((each) => each.transferId)) }),
    decide(state, command) {
      const { body } = command;
      const location = state.location;
      if (location === undefined) return refuse('unknown stock location', { stockLocationId: body.stockLocationId });
      const place = placeOf(location, state.outlet);
      const end = CalendarDate.parse(lastDayOf(body.month));
      const today = todayAt(place, state.market?.market, command.issuedAt);
      if (end >= today) return refuse('stock month not over', { month: body.month, today });
      const closedThrough = state.months?.closedThrough ?? null;
      if (closedThrough !== null && body.month <= closedThrough) return refuse('stock month already closed', { month: body.month, closedThrough });
      if (closedThrough !== null && body.month > monthAfter(closedThrough)) return refuse('earlier stock month open', { month: body.month, open: monthAfter(closedThrough) });
      const owner = legalEntityFault(place, end);
      if (owner !== undefined) return owner;
      const monthEnd = (state.months?.months ?? []).filter((each) => each.month <= body.month).at(-1);
      const closingStock = Object.entries(monthEnd?.items ?? {})
        .filter(([, position]) => position.baseUnits !== 0 || position.valueSen !== 0)
        .map(([stockItemId, position]) => ({ stockItemId: StockItemId.parse(stockItemId), baseUnits: position.baseUnits, valueSen: position.valueSen }));
      const inTransit = (state.months?.sent ?? []).flatMap((each) => {
        if (each.day > end || (each.withdrawnDay !== null && each.withdrawnDay <= end)) return [];
        const transfer = present((state as Sent)[`transfer ${each.transferId}`], `transfer ${each.transferId}`);
        const receivedByThen = transfer.receivedDay !== null && transfer.receivedDay <= end;
        const lines = receivedByThen
          ? ((state as Sent)[`transit ${each.transferId}`]?.lines ?? []).map(({ lineNumber, stockItemId, baseUnits, valueSen }) => ({ lineNumber, stockItemId, baseUnits, valueSen }))
          : transfer.lines.map((line) => ({ lineNumber: line.lineNumber, stockItemId: line.stockItemId, baseUnits: line.baseUnitsSent, valueSen: line.costSen }));
        return lines.length === 0 ? [] : [{ transferId: transfer.transferId, toStockLocationId: transfer.toStockLocationId, sentDay: transfer.sentDay, lines }];
      });
      const sum = (lines: readonly { valueSen: number }[]) => lines.reduce((total, line) => total + line.valueSen, 0);
      return accept([
        StockMonthClosed.emit(
          {
            stockLocationId: location.stockLocationId,
            outletId: place.outlet?.outletId ?? null,
            trading: tradingOf(location, place.outlet),
            legalEntityId: legalEntityIdOn(place, end),
            month: body.month,
            closingStock,
            valueSen: sum(closingStock),
            inTransit,
            inTransitValueSen: sum(inTransit.flatMap((transfer) => transfer.lines)),
          },
          STOCK_COSTING,
        ),
      ]);
    },
  }),
};
