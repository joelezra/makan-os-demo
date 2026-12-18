import { GROUP_ROW, accept, deciderFor, recordIdOf, refuse, row } from '@makan/contracts';
import { market } from '../../organisation/domain/index.ts';
import { CountFinished, CountId, CountScopesSet, CountStarted, CountWithdrawn, CountedQuantitiesKeyed, countScopes, counts, startingCountScopes } from './count.ts';
import { EMPTY, gain, take } from './ledger.ts';
import type { declared } from './manifest.ts';
import { NO_ROW, STOCK_COSTING, closedFault, itemOf, itemRows, keyedOf, legalEntityFault, locationFault, movementAt, outletOf, packOf, placeOf, present, todayAt, tradingOf } from './movement-decide.ts';
import { startingStockCategories, stockCategories, stockLocations } from './setup.ts';
import { nameKey } from './setup.values.ts';
import { stockOnHand } from './stock-in.ts';
import { stockMonths } from './stock-month.ts';

const { on } = deciderFor<typeof declared>();

/**
 * The count handlers (wms.md 4.5), each judging its refusals in the order the
 * manifest declares them. A count's sheet is fixed when it starts, from the
 * scope's items on the list in name order; finishing it sets each item's
 * stock on hand to what was counted, today, a loss leaving at the weighted
 * average there and a gain joining at the average there before the count.
 */
export const countDecider = {
  'set count scopes': on('set count scopes', {
    load: () => ({ held: row(countScopes, GROUP_ROW), categories: row(stockCategories, GROUP_ROW) }),
    decide(state, command) {
      const { scopes } = command.body;
      if (scopes.length === 0) return refuse('no count scopes');
      const twice = scopes.find((scope, i) => scopes.findIndex((other) => other.countScopeId === scope.countScopeId || nameKey(other.name) === nameKey(scope.name)) !== i);
      if (twice !== undefined) return refuse('count scope named twice', { countScopeId: twice.countScopeId });
      const categories = (state.categories?.categories ?? startingStockCategories).map((category) => category.category as string);
      for (const scope of scopes) {
        if (scope.covers.kind !== 'stock categories') continue;
        const unknown = scope.covers.categories.find((category) => !categories.includes(category));
        if (unknown !== undefined) return refuse('unknown stock category', { category: unknown });
      }
      const listed = new Set((state.held?.stockItems ?? []).map((item) => item.stockItemId as string));
      for (const scope of scopes) {
        if (scope.covers.kind !== 'stock items') continue;
        const unknown = scope.covers.stockItemIds.find((stockItemId) => !listed.has(stockItemId));
        if (unknown !== undefined) return refuse('unknown stock item', { stockItemId: unknown });
      }
      return accept([CountScopesSet.emit({ scopes }, {})]);
    },
  }),

  'start count': on('start count', {
    load: (command) => ({
      location: row(stockLocations, command.body.stockLocationId),
      held: row(stockOnHand, command.body.stockLocationId),
      scopes: row(countScopes, GROUP_ROW),
      market: row(market, GROUP_ROW),
    }),
    thenLoad: (state) => outletOf(state.location),
    decide(state, command) {
      const { stockLocationId, countScopeId } = command.body;
      const places = locationFault([{ stockLocationId, held: state.location }]);
      if (places !== undefined) return places;
      const scope = (state.scopes?.scopes ?? startingCountScopes).find((each) => each.countScopeId === countScopeId);
      if (scope === undefined) return refuse('unknown count scope', { countScopeId });
      const open = state.held?.openCountId ?? null;
      if (open !== null) return refuse('count already open', { stockLocationId, countId: open });
      const { covers } = scope;
      const items = (state.scopes?.stockItems ?? [])
        .filter((item) => covers.kind === 'every stock item' || (covers.kind === 'stock categories' ? covers.categories.includes(item.category) : covers.stockItemIds.includes(item.stockItemId)))
        .sort((a, b) => nameKey(a.name).localeCompare(nameKey(b.name)));
      if (items.length === 0) return refuse('no items to count', { countScopeId });
      const location = present(state.location, `stock location ${stockLocationId}`);
      const place = placeOf(location, state.outlet);
      return accept([
        CountStarted.emit(
          {
            countId: CountId.parse(recordIdOf(command.commandId)),
            stockLocationId,
            outletId: place.outlet?.outletId ?? null,
            trading: tradingOf(location, place.outlet),
            day: todayAt(place, state.market?.market, command.issuedAt),
            countScopeId,
            items: items.map(({ stockItemId, baseUnit }) => ({ stockItemId, baseUnit })),
          },
          {},
        ),
      ]);
    },
  }),

  'key counted quantities': on('key counted quantities', {
    load: (command) => ({ count: row(counts, command.body.countId), ...itemRows(command.body.lines.map((line) => line.stockItemId)) }),
    decide(state, command) {
      const { countId, lines } = command.body;
      const count = state.count;
      if (count === undefined) return refuse('unknown count', { countId });
      if (count.state === 'withdrawn') return refuse('count withdrawn', { countId });
      if (count.state === 'finished') return refuse('count already finished', { countId });
      const offSheet = lines.find((line) => !count.lines.some((each) => each.stockItemId === line.stockItemId));
      if (offSheet !== undefined) return refuse('not on the count sheet', { stockItemId: offSheet.stockItemId });
      const noPack = lines.find((line) => line.pack !== null && packOf(present(itemOf(state, line.stockItemId), line.stockItemId), line.pack.name) === undefined);
      if (noPack?.pack != null) return refuse('unknown pack', { stockItemId: noPack.stockItemId, pack: noPack.pack.name });
      return accept([
        CountedQuantitiesKeyed.emit(
          {
            countId,
            stockLocationId: count.stockLocationId,
            lines: lines.map(({ stockItemId, baseUnits, pack }) => ({ stockItemId, baseUnits, keyed: pack === null || pack.count === 0 ? null : keyedOf(present(itemOf(state, stockItemId), stockItemId), pack) })),
          },
          {},
        ),
      ]);
    },
  }),

  'finish count': on('finish count', {
    load: (command) => ({ count: row(counts, command.body.countId), market: row(market, GROUP_ROW) }),
    thenLoad: (state) => ({
      location: row(stockLocations, state.count?.stockLocationId ?? NO_ROW),
      held: row(stockOnHand, state.count?.stockLocationId ?? NO_ROW),
      months: row(stockMonths, state.count?.stockLocationId ?? NO_ROW),
    }),
    lastLoad: (state) => outletOf(state.location),
    decide(state, command) {
      const { countId } = command.body;
      const count = state.count;
      if (count === undefined) return refuse('unknown count', { countId });
      if (count.state === 'withdrawn') return refuse('count withdrawn', { countId });
      if (count.state === 'finished') return refuse('count already finished', { countId });
      const blank = count.lines.filter((line) => line.countedBaseUnits === null);
      if (blank.length > 0) return refuse('items not counted', { countId, items: blank.length });
      const place = placeOf(present(state.location, `stock location ${count.stockLocationId}`), state.outlet);
      const today = todayAt(place, state.market?.market, command.issuedAt);
      const closed = closedFault(today, state.months);
      if (closed !== undefined) return closed;
      const owner = legalEntityFault(place, today);
      if (owner !== undefined) return owner;
      const lines = count.lines.map((line, index) => {
        const position = state.held?.items[line.stockItemId] ?? EMPTY;
        const countedBaseUnits = present(line.countedBaseUnits ?? undefined, `counted ${line.stockItemId}`);
        const differenceBaseUnits = countedBaseUnits - position.baseUnits;
        const differenceSen = differenceBaseUnits < 0 ? take(position, -differenceBaseUnits).costSen : gain(position, differenceBaseUnits, state.held?.lastAverageFrom[line.stockItemId]);
        return { lineNumber: index + 1, stockItemId: line.stockItemId, baseUnit: line.baseUnit, expectedBaseUnits: position.baseUnits, countedBaseUnits, differenceBaseUnits, differenceSen, keyed: line.keyed };
      });
      return accept([CountFinished.emit({ ...movementAt(place, recordIdOf(command.commandId), today, []), countId, countScopeId: count.countScopeId, lines }, STOCK_COSTING)]);
    },
  }),

  'withdraw count': on('withdraw count', {
    load: (command) => ({ count: row(counts, command.body.countId) }),
    decide(state, command) {
      const { countId, reason } = command.body;
      const count = state.count;
      if (count === undefined) return refuse('unknown count', { countId });
      if (count.state === 'withdrawn') return refuse('count withdrawn', { countId });
      if (count.state === 'finished') return refuse('count already finished', { countId });
      return accept([CountWithdrawn.emit({ countId, stockLocationId: count.stockLocationId, reason }, {})]);
    },
  }),
};
