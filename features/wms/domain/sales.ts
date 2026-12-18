import { z } from 'zod';
import { GROUP_ROW, Instant, MenuItemId, OPERATIONS_GATE, OutletId, StockLocationId, defineCommand, defineEvent, defineProjection } from '@makan/contracts';
import { MenuItemSource, SourceId } from '../../menu-item-list/domain/index.ts';
import { BaseUnits, CalendarDate, CostSen, LineNumber, ListPage, MovementFields, STOCK_MOVEMENT_KIND, StockMovementId, TradingMode, numbered } from './movement.ts';
import { BaseUnit, StockItemId } from './setup.ts';
import { NO_HIDDEN_CHARACTER, foldKey } from './setup.values.ts';
import { MOST_OUTSIDE_NAME_CHARS, MOST_SALES_LINES, MOST_SOLD } from './sales.values.ts';

const OutsideItemName = z.string().trim().min(1).max(MOST_OUTSIDE_NAME_CHARS).regex(NO_HIDDEN_CHARACTER, 'no control or invisible characters').brand<'OutsideItemName'>();

/**
 * How much of a menu item a day sold, net of voids and refunds (wms.md 5):
 * net grams for an item sold by weight, a count for one sold by the piece.
 * Zero passes the schema so a day whose refunds took a line back to nothing
 * still says so.
 */
export const Sold = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('count'), count: z.number().int().min(0).max(MOST_SOLD) }),
  z.object({ kind: z.literal('grams'), grams: z.number().int().min(0).max(MOST_SOLD) }),
]);

const ImportedLineGiven = z.object({ sourceId: SourceId, name: OutsideItemName.nullable().default(null), sold: Sold });

const RecordedLineGiven = z.object({ menuItemId: MenuItemId, sold: Sold });

const ImportOutletSales = defineCommand({
  kind: 'import outlet sales',
  intent:
    "Brings in one day's sales (today's when no day is given) at an outlet's stock location from an outside POS, FeedMe or StoreHub (contract section 7, decision D5), as its sales-by-item export gives them: each line an item's id in that system, its name there, and how much of it sold that day net of voids and refunds, in grams or a count. Each line finds its menu item by that id (`menu-item-source-ids`); lines of the same menu item add up; an id no menu item holds is kept as unlinked for the owner to give it a menu item, and the day imported again. The menu items' recipes in force that day turn what sold into the stock it used, taken from the location's stock on hand at its weighted average cost (wms.md 5, 5.1). Sales are never refused for stock: past what is on hand the item goes below zero, costed at the last known average, and the line says how much was short. A day before the location's opening balance records what sold and takes no stock. The same day imported again from the same system replaces what was recorded for it, giving its stock back first; the same figures again change nothing. Refused, with nothing recorded: a location the group does not have, no longer uses, or that is not an outlet's; a day in the future, or in a closed stock month there; no lines; an outlet trading under no legal entity that day; a day whose sales came from another source.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ stockLocationId: StockLocationId, day: CalendarDate.optional(), sourceSystem: MenuItemSource, lines: z.array(ImportedLineGiven).max(MOST_SALES_LINES) }),
});

export const RecordOutletSales = defineCommand({
  kind: 'record outlet sales',
  intent:
    "Records one business day's sales at an outlet from the suite's own POS (contract section 7): each line a menu item and how much of it sold on the bills issued that day, in grams or a count, as the bridge folds them from the bills. Refunds are not taken off: a refund moves no stock, since what it takes back was already made. Recorded at the outlet's stock location and turned into stock used as `import outlet sales` does; the same day recorded again replaces it, and the same figures again change nothing. Refused, with nothing recorded: an outlet the group does not have or with no stock location; a day in the future, or in a closed stock month there; a menu item not on the list; an outlet trading under no legal entity that day; a day whose sales came from an outside POS.",
  actorKinds: ['system'],
  schema: z.object({ outletId: OutletId, day: CalendarDate, lines: z.array(RecordedLineGiven).max(MOST_SALES_LINES) }),
});

export const salesCommands = [ImportOutletSales, RecordOutletSales] as const;

const SoldLine = z.object({ menuItemId: MenuItemId, sourceIds: z.array(SourceId).max(MOST_SALES_LINES), sold: Sold });

const UnlinkedLine = z.object({ sourceId: SourceId, name: OutsideItemName.nullable(), sold: Sold });

export type SoldLine = z.infer<typeof SoldLine>;
export type UnlinkedLine = z.infer<typeof UnlinkedLine>;

const UsedLine = z.object({ lineNumber: LineNumber, stockItemId: StockItemId, baseUnits: z.number().int().min(0), baseUnit: BaseUnit, costSen: CostSen, shortBaseUnits: z.number().int().min(0) });

const GivenBackLine = z.object({ lineNumber: LineNumber, stockItemId: StockItemId, baseUnits: BaseUnits, baseUnit: BaseUnit, costSen: CostSen });

export const OutletSalesRecorded = defineEvent({
  kind: 'outlet sales recorded',
  version: 1,
  intent:
    "One day's sales at an outlet's stock location were recorded, as a stock movement there: the outside POS they came from (FeedMe or StoreHub; none for the suite's own POS); the record it replaces for that day, if any, and the stock that one used, given back; each menu item sold and how much, in grams or a count, with the outside ids its lines came under; each outside id no menu item held, with its name and how much; and the stock the recipes in force that day said those sales used, each line taken at the weighted average cost there, with what was short: sales are never refused for stock, so what was not on hand is taken all the same, costed at the last known average, and leaves the item below zero; stamped with the outlet, trading mode and legal entity that day.",
  payload: MovementFields.extend({
    sourceSystem: MenuItemSource.nullable(),
    replaces: StockMovementId.nullable(),
    givenBack: z.array(GivenBackLine).max(MOST_SALES_LINES),
    sold: z.array(SoldLine).max(MOST_SALES_LINES),
    unlinked: z.array(UnlinkedLine).max(MOST_SALES_LINES),
    lines: z.array(UsedLine).max(MOST_SALES_LINES),
  })
    .refine((recorded) => numbered(recorded.lines), { path: ['lines'], message: 'lines are numbered from 1 in order' })
    .refine((recorded) => numbered(recorded.givenBack), { path: ['givenBack'], message: 'given back lines are numbered from 1 in order' })
    .refine((recorded) => recorded.replaces !== null || recorded.givenBack.length === 0, { path: ['givenBack'], message: 'only a record that replaces another gives stock back' })
    .refine((recorded) => recorded.outletId !== null, { path: ['outletId'], message: "sales are recorded at an outlet's stock location" }),
  traits: STOCK_MOVEMENT_KIND,
});

export const salesEvents = [OutletSalesRecorded] as const;

/** Every refusal names the rule, and its detail the value that broke it (the stock location, the day, the menu item). Nothing of a refused command lands. */
export const salesCommandEntries = {
  'import outlet sales': {
    command: ImportOutletSales,
    emits: ['outlet sales recorded'],
    refuses: ['unknown stock location', 'stock location ended', "not an outlet's stock location", 'day in the future', 'stock month closed', 'nothing to import', 'no legal entity', 'outlet sales from another source', 'outlet sales unchanged'],
  },
  'record outlet sales': {
    command: RecordOutletSales,
    emits: ['outlet sales recorded'],
    refuses: ['unknown outlet', 'outlet has no stock location', 'day in the future', 'stock month closed', 'unknown menu item', 'no legal entity', 'outlet sales from another source', 'outlet sales unchanged'],
  },
} as const;

export const salesEventEntries = {
  'outlet sales recorded': OutletSalesRecorded,
} as const;

/** The key of a `sold-quantities` row: a stock location and a day. */
export const soldDayKey = (stockLocationId: string, day: string): string => `${stockLocationId}:${day}`;

const SoldQuantitiesRow = z.object({
  stockLocationId: StockLocationId,
  outletId: OutletId,
  trading: TradingMode,
  day: CalendarDate,
  movementId: StockMovementId,
  sourceSystem: MenuItemSource.nullable(),
  sold: z.array(SoldLine),
  unlinked: z.array(UnlinkedLine),
  lines: z.array(UsedLine),
  recordedAt: Instant,
});

/**
 * What each outlet's stock location sold each day (wms.md 5, journey
 * wms.sold-quantities), as last recorded: one row per location and day, so
 * a day recorded again shows only its newest figures and when they were
 * recorded, and the record a new one replaces is read from here.
 */
export const soldQuantities = defineProjection({
  name: 'sold-quantities',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each outlet stock location's sales by day, as last recorded: where they came from, each menu item sold and how much in grams or a count, the outside ids no menu item held, the stock the recipes said they used, and when the day was last recorded.",
  consumes: [OutletSalesRecorded],
  row: SoldQuantitiesRow,
  query: z.object({ stockLocationId: StockLocationId.optional(), ...ListPage }),
  order: 'descending',
  keyOf: (event) => soldDayKey(event.payload.stockLocationId, event.payload.day),
  apply: (_row, event) => {
    const { stockLocationId, outletId, trading, day, movementId, sourceSystem, sold, unlinked, lines } = event.payload;
    if (outletId === null) throw new Error(`'outlet sales recorded' ${movementId} names no outlet`);
    return { stockLocationId, outletId, trading, day, movementId, sourceSystem, sold, unlinked, lines, recordedAt: event.eventTime };
  },
});

const UnlinkedSourceId = z.object({ sourceSystem: MenuItemSource, sourceId: SourceId, name: OutsideItemName.nullable(), lastDay: CalendarDate, days: z.number().int().min(1) });

const unlinkedKey = (sourceSystem: string, sourceId: string): string => `${sourceSystem}:${foldKey(sourceId)}`;

/**
 * Each outside id a recorded day sold while no menu item held it, by system
 * and id, in one row for the group (a group has hundreds of outside items,
 * not thousands): what the owner gives a menu item on the menu items page
 * before the days are imported again. An entry stays once the id is given;
 * the page reads `menu-item-source-ids` beside it.
 */
export const unlinkedSourceIds = defineProjection({
  name: 'unlinked-source-ids',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Each FeedMe or StoreHub item id that sold on a recorded day while no menu item held it: its name there, the last day it sold unlinked and on how many recorded days.',
  consumes: [OutletSalesRecorded],
  row: z.object({ ids: z.record(z.string(), UnlinkedSourceId) }),
  keyOf: (event) => (event.payload.unlinked.length === 0 || event.payload.sourceSystem === null ? null : GROUP_ROW),
  apply: (row, event) => {
    const { sourceSystem, day, unlinked } = event.payload;
    if (sourceSystem === null) throw new Error("the suite's own sales name no outside id");
    const ids = { ...row?.ids };
    for (const line of unlinked) {
      const key = unlinkedKey(sourceSystem, line.sourceId);
      const held = ids[key];
      ids[key] = { sourceSystem, sourceId: line.sourceId, name: line.name ?? held?.name ?? null, lastDay: held === undefined || day > held.lastDay ? day : held.lastDay, days: (held?.days ?? 0) + 1 };
    }
    return { ids };
  },
});

export const salesProjections = [soldQuantities, unlinkedSourceIds] as const;
