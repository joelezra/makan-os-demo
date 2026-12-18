import { GROUP_ROW, accept, deciderFor, recordIdOf, refuse, row, type ProjectionRowEntry, type RowOf } from '@makan/contracts';
import { itemList, menuItemSourceIds, sourceKey } from '../../menu-item-list/domain/index.ts';
import { market, outlets } from '../../organisation/domain/index.ts';
import { EMPTY, add, use, type Position } from './ledger.ts';
import type { declared } from './manifest.ts';
import { NO_ROW, STOCK_COSTING, closedFault, legalEntityFault, locationFault, movementAt, outletOf, placeOf, present, todayAt, type Day, type Place } from './movement-decide.ts';
import { recipes } from './recipe.ts';
import { OutletSalesRecorded, soldDayKey, soldQuantities, type SoldLine, type UnlinkedLine } from './sales.ts';
import type { BaseUnit, StockItemId } from '@makan/contracts';
import { outletStockLocations, stockLocations } from './setup.ts';
import { stockOnHand } from './stock-in.ts';
import { stockMonths } from './stock-month.ts';

const { on } = deciderFor<typeof declared>();

type SoldGiven = SoldLine['sold'];
type MenuItemId = SoldLine['menuItemId'];
type SourceId = UnlinkedLine['sourceId'];
type MenuItemRow = RowOf<typeof itemList>;
type RecipeRow = RowOf<typeof recipes>;
type SoldRow = RowOf<typeof soldQuantities>;

const menuRows = (menuItemIds: readonly MenuItemId[]) =>
  Object.fromEntries(menuItemIds.flatMap((menuItemId) => [[`menu ${menuItemId}`, row(itemList, menuItemId)], [`recipe ${menuItemId}`, row(recipes, menuItemId)]])) as Record<`menu ${string}` | `recipe ${string}`, ProjectionRowEntry<typeof itemList> | ProjectionRowEntry<typeof recipes>>;

type MenuState = { readonly [K in `menu ${string}` | `recipe ${string}`]: MenuItemRow | RecipeRow | undefined };

const menuItemOf = (state: MenuState, menuItemId: string) => state[`menu ${menuItemId}`] as MenuItemRow | undefined;
const recipeOf = (state: MenuState, menuItemId: string) => state[`recipe ${menuItemId}`] as RecipeRow | undefined;

const added = (held: SoldGiven, more: SoldGiven, pieceGrams: number | null): SoldGiven => {
  if (held.kind === 'count' && more.kind === 'count') return { kind: 'count', count: held.count + more.count };
  const grams = (sold: SoldGiven) => (sold.kind === 'grams' ? sold.grams : sold.count * (pieceGrams ?? 0));
  return { kind: 'grams', grams: grams(held) + grams(more) };
};

const gathered = (lines: readonly { readonly menuItemId: MenuItemId; readonly sourceId: SourceId | null; readonly sold: SoldGiven }[], state: MenuState): SoldLine[] => {
  const byItem = new Map<MenuItemId, SoldLine>();
  for (const line of lines) {
    const held = byItem.get(line.menuItemId);
    const sourceIds = line.sourceId === null ? [] : [line.sourceId];
    if (held === undefined) byItem.set(line.menuItemId, { menuItemId: line.menuItemId, sourceIds, sold: line.sold });
    else byItem.set(line.menuItemId, { ...held, sourceIds: [...held.sourceIds, ...sourceIds.filter((id) => !held.sourceIds.includes(id))], sold: added(held.sold, line.sold, menuItemOf(state, line.menuItemId)?.pieceGrams ?? null) });
  }
  return [...byItem.values()];
};

const usedBy = (line: SoldLine, recipe: RecipeRow | undefined, pieceGrams: number | null, day: Day) => {
  const version = recipe?.versions.filter((each) => each.startsOn <= day).at(-1);
  if (version?.lines == null) return [];
  const basis = version.perGramsSold;
  const sold = line.sold;
  const quantity = basis === null ? (sold.kind === 'count' ? sold.count : 0) : sold.kind === 'grams' ? sold.grams : sold.count * (pieceGrams ?? 0);
  return version.lines.map((each) => ({ stockItemId: each.stockItemId, baseUnit: each.baseUnit, baseUnits: basis === null ? each.baseUnits * quantity : Math.floor((2 * each.baseUnits * quantity + basis) / (2 * basis)) }));
};

const amount = (sold: SoldLine['sold']) => (sold.kind === 'count' ? `count ${String(sold.count)}` : `grams ${String(sold.grams)}`);
const soldKeys = (lines: readonly SoldLine[]) => lines.map((line) => [line.menuItemId, line.sourceIds.join(' '), amount(line.sold)].join('|'));
const unlinkedKeys = (lines: readonly UnlinkedLine[]) => lines.map((line) => [line.sourceId, line.name ?? '', amount(line.sold)].join('|'));
const sameKeys = (held: readonly string[], given: readonly string[]) => held.length === given.length && held.every((key, index) => key === given[index]);
const sameAs = (held: SoldRow | undefined, sourceSystem: string | null, sold: readonly SoldLine[], unlinked: readonly UnlinkedLine[]) =>
  held !== undefined && held.sourceSystem === sourceSystem && sameKeys(soldKeys(held.sold), soldKeys(sold)) && sameKeys(unlinkedKeys(held.unlinked), unlinkedKeys(unlinked));

type Recorded = {
  readonly place: Place;
  readonly day: Day;
  readonly commandId: Parameters<typeof recordIdOf>[0];
  readonly sourceSystem: 'feedme' | 'storehub' | null;
  readonly sold: SoldLine[];
  readonly unlinked: UnlinkedLine[];
  readonly held: RowOf<typeof stockOnHand> | undefined;
  readonly before: SoldRow | undefined;
  readonly state: MenuState;
};

const recorded = ({ place, day, commandId, sourceSystem, sold, unlinked, held, before, state }: Recorded) => {
  const positions = new Map<StockItemId, Position>();
  const positionOf = (stockItemId: StockItemId) => positions.get(stockItemId) ?? held?.items[stockItemId] ?? EMPTY;
  const givenBack = (before?.lines ?? []).filter((line) => line.baseUnits > 0).map((line, index) => ({ lineNumber: index + 1, stockItemId: line.stockItemId, baseUnits: line.baseUnits, baseUnit: line.baseUnit, costSen: line.costSen }));
  for (const line of givenBack) positions.set(line.stockItemId, add(positionOf(line.stockItemId), line.baseUnits, line.costSen));
  const opened = held?.openingBalance?.day;
  const wanted = new Map<StockItemId, { baseUnit: BaseUnit; baseUnits: number }>();
  if (opened !== undefined && day >= opened) {
    for (const line of sold) {
      for (const each of usedBy(line, recipeOf(state, line.menuItemId), menuItemOf(state, line.menuItemId)?.pieceGrams ?? null, day)) {
        const so = wanted.get(each.stockItemId);
        wanted.set(each.stockItemId, { baseUnit: each.baseUnit, baseUnits: (so?.baseUnits ?? 0) + each.baseUnits });
      }
    }
  }
  const lines = [...wanted.entries()]
    .filter(([, want]) => want.baseUnits > 0)
    .map(([stockItemId, want], index) => {
      const now = positionOf(stockItemId);
      const taken = use(now, want.baseUnits, now.baseUnits > 0 ? now : held?.lastAverageFrom[stockItemId]);
      positions.set(stockItemId, taken.left);
      return { lineNumber: index + 1, stockItemId, baseUnits: taken.baseUnits, baseUnit: want.baseUnit, costSen: taken.costSen, shortBaseUnits: taken.shortBaseUnits };
    });
  return accept([
    OutletSalesRecorded.emit(
      { ...movementAt(place, recordIdOf(commandId), day, []), sourceSystem, replaces: before?.movementId ?? null, givenBack, sold, unlinked, lines },
      STOCK_COSTING,
    ),
  ]);
};

/**
 * The sales handlers (wms.md 5, contract section 7), each judging its
 * refusals in the order the manifest declares them. A day's sales are one
 * movement at an outlet's stock location; outside lines find their menu item
 * by its id in that outside POS (`menu-item-source-ids`), the kernel list
 * WMS reads, never POS (F18).
 */
export const salesDecider = {
  'import outlet sales': on('import outlet sales', {
    load: (command) => ({
      location: row(stockLocations, command.body.stockLocationId),
      held: row(stockOnHand, command.body.stockLocationId),
      months: row(stockMonths, command.body.stockLocationId),
      market: row(market, GROUP_ROW),
      ...Object.fromEntries(command.body.lines.map((line) => [`source ${sourceKey(command.body.sourceSystem, line.sourceId)}`, row(menuItemSourceIds, sourceKey(command.body.sourceSystem, line.sourceId))])),
    }),
    thenLoad: (state, command) => {
      const linked = command.body.lines.flatMap((line) => {
        const held = (state as Record<string, unknown>)[`source ${sourceKey(command.body.sourceSystem, line.sourceId)}`] as RowOf<typeof menuItemSourceIds> | undefined;
        return held?.itemId == null ? [] : [held.itemId];
      });
      return { ...outletOf(state.location), ...menuRows([...new Set(linked)]) };
    },
    lastLoad: (state, command) => {
      const location = state.location;
      if (location === undefined || location.place.kind !== 'outlet' || state.outlet === undefined) return { before: row(soldQuantities, NO_ROW) };
      const day = command.body.day ?? todayAt(placeOf(location, state.outlet), state.market?.market, command.issuedAt);
      return { before: row(soldQuantities, soldDayKey(command.body.stockLocationId, day)) };
    },
    decide(state, command) {
      const { body } = command;
      const places = locationFault([{ stockLocationId: body.stockLocationId, held: state.location }]);
      if (places !== undefined) return places;
      const location = present(state.location, `stock location ${body.stockLocationId}`);
      if (location.place.kind !== 'outlet') return refuse("not an outlet's stock location", { stockLocationId: body.stockLocationId });
      const place = placeOf(location, state.outlet);
      const today = todayAt(place, state.market?.market, command.issuedAt);
      const day = body.day ?? today;
      if (day > today) return refuse('day in the future', { day });
      const closed = closedFault(day, state.months);
      if (closed !== undefined) return closed;
      if (body.lines.length === 0) return refuse('nothing to import', {});
      const owner = legalEntityFault(place, day);
      if (owner !== undefined) return owner;
      const menu = state as unknown as MenuState;
      const linkedOf = (sourceId: string) => ((state as Record<string, unknown>)[`source ${sourceKey(body.sourceSystem, sourceId)}`] as RowOf<typeof menuItemSourceIds> | undefined)?.itemId ?? null;
      const sold = gathered(
        body.lines.flatMap((line) => {
          const menuItemId = linkedOf(line.sourceId);
          return menuItemId === null ? [] : [{ menuItemId, sourceId: line.sourceId, sold: line.sold }];
        }),
        menu,
      );
      const unlinked = body.lines.filter((line) => linkedOf(line.sourceId) === null).map((line) => ({ sourceId: line.sourceId, name: line.name, sold: line.sold }));
      if (state.before !== undefined && state.before.sourceSystem !== body.sourceSystem) return refuse('outlet sales from another source', { stockLocationId: body.stockLocationId, day, sourceSystem: state.before.sourceSystem ?? 'none' });
      if (sameAs(state.before, body.sourceSystem, sold, unlinked)) return refuse('outlet sales unchanged', { stockLocationId: body.stockLocationId, day });
      return recorded({ place, day, commandId: command.commandId, sourceSystem: body.sourceSystem, sold, unlinked, held: state.held, before: state.before, state: menu });
    },
  }),

  'record outlet sales': on('record outlet sales', {
    load: (command) => ({
      outletLocation: row(outletStockLocations, command.body.outletId),
      outlet: row(outlets, command.body.outletId),
      market: row(market, GROUP_ROW),
      ...menuRows([...new Set(command.body.lines.map((line) => line.menuItemId))]),
    }),
    thenLoad: (state, command) => {
      const stockLocationId = state.outletLocation?.stockLocationId ?? NO_ROW;
      return {
        location: row(stockLocations, stockLocationId),
        held: row(stockOnHand, stockLocationId),
        months: row(stockMonths, stockLocationId),
        before: row(soldQuantities, state.outletLocation === undefined ? NO_ROW : soldDayKey(state.outletLocation.stockLocationId, command.body.day)),
      };
    },
    decide(state, command) {
      const { body } = command;
      if (state.outlet === undefined) return refuse('unknown outlet', { outletId: body.outletId });
      if (state.outletLocation === undefined || state.location === undefined || state.location.endedAt !== null) return refuse('outlet has no stock location', { outletId: body.outletId });
      const place = placeOf(state.location, state.outlet);
      const today = todayAt(place, state.market?.market, command.issuedAt);
      if (body.day > today) return refuse('day in the future', { day: body.day });
      const closed = closedFault(body.day, state.months);
      if (closed !== undefined) return closed;
      const menu = state as unknown as MenuState;
      const unknown = body.lines.find((line) => menuItemOf(menu, line.menuItemId) === undefined);
      if (unknown !== undefined) return refuse('unknown menu item', { menuItemId: unknown.menuItemId });
      const owner = legalEntityFault(place, body.day);
      if (owner !== undefined) return owner;
      const sold = gathered(body.lines.map((line) => ({ menuItemId: line.menuItemId, sourceId: null, sold: line.sold })), menu);
      if (state.before !== undefined && state.before.sourceSystem !== null) return refuse('outlet sales from another source', { stockLocationId: state.location.stockLocationId, day: body.day, sourceSystem: state.before.sourceSystem });
      if (sameAs(state.before, null, sold, [])) return refuse('outlet sales unchanged', { stockLocationId: state.location.stockLocationId, day: body.day });
      return recorded({ place, day: body.day, commandId: command.commandId, sourceSystem: null, sold, unlinked: [], held: state.held, before: state.before, state: menu });
    },
  }),

};
