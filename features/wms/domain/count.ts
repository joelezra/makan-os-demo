import { z } from 'zod';
import { OPERATIONS_GATE, Actor, GROUP_KIND, GROUP_ROW, Instant, OutletId, StockLocationId, defineCommand, defineEvent, defineProjection } from '@makan/contracts';
import { COUNT_STATES, MOST_COUNT_CHARS, MOST_COUNT_SCOPES, STARTING_COUNT_SCOPES } from './count.values.ts';
import { BaseUnitsGiven, CalendarDate, CostSen, Keyed, LineNumber, ListPage, MovementFields, PackGiven, STOCK_MOVEMENT_KIND, StockMovementId, TradingMode, numbered } from './movement.ts';
import { BaseUnit, StockCategoryKey, StockItemAdded, StockItemChanged, StockItemEnded, StockItemId, StockItemName } from './setup.ts';
import { NO_HIDDEN_CHARACTER } from './setup.values.ts';
import { MOST_MOVEMENT_LINES } from './stock-in.values.ts';

/** A count, from the moment it starts: the id of `start count`'s command, which `count finished`'s movement names. */
export const CountId = z.uuid().brand<'CountId'>();

const CountScopeId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).brand<'CountScopeId'>();

const CountScopeName = z.string().trim().min(1).max(MOST_COUNT_CHARS.scopeName).regex(NO_HIDDEN_CHARACTER, 'no control or invisible characters').brand<'CountScopeName'>();

const CountReason = z.string().trim().min(1).max(MOST_COUNT_CHARS.reason).regex(NO_HIDDEN_CHARACTER, 'no control or invisible characters').brand<'CountReason'>();

const Covers = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('every stock item') }),
  z.object({ kind: z.literal('stock categories'), categories: z.array(StockCategoryKey).min(1).max(MOST_COUNT_SCOPES) }),
  z.object({ kind: z.literal('stock items'), stockItemIds: z.array(StockItemId).min(1).max(MOST_MOVEMENT_LINES) }),
]);

const CountScope = z.object({ countScopeId: CountScopeId, name: CountScopeName, covers: Covers });

/** The count scopes until the owner sets them (count.values.ts). */
export const startingCountScopes = z.array(CountScope).parse(STARTING_COUNT_SCOPES);

const SheetItem = z.object({ stockItemId: StockItemId, baseUnit: BaseUnit });

const CountedLine = z.object({ stockItemId: StockItemId, baseUnits: BaseUnitsGiven, keyed: Keyed.nullable() });

const CountLine = z.object({
  lineNumber: LineNumber,
  stockItemId: StockItemId,
  baseUnit: BaseUnit,
  expectedBaseUnits: BaseUnitsGiven,
  countedBaseUnits: BaseUnitsGiven,
  differenceBaseUnits: z.number().int(),
  differenceSen: CostSen,
  keyed: Keyed.nullable(),
});

const SetCountScopes = defineCommand({
  kind: 'set count scopes',
  intent:
    "An owner or an operations manager sets the group's count scopes, every one given each time (a setting, wms.md 4.5, J02): each a key the records keep, a name the owner may change, and what it covers: every item on the list, the items in some stock categories, or a named list of items. Until the owner sets them, the one scope is every item. Refused, with nothing recorded: an empty list; a key or a name given twice (case and spacing aside); a stock category the group does not have; an item not on the list or taken off it.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ scopes: z.array(CountScope).max(MOST_COUNT_SCOPES) }),
});

const StartCount = defineCommand({
  kind: 'start count',
  intent:
    "A manager starts a count at a stock location for one of the group's count scopes (wms.md 4.5): its count sheet is every item on the list the scope covers, in shelf order (by name until shelf labels are set), fixed when it starts. The count is for today. Refused, with nothing recorded: a location the group does not have or no longer uses; a scope the group does not have; a count already open at the location; a scope that covers no item on the list.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ stockLocationId: StockLocationId, countScopeId: CountScopeId }),
});

const KeyCountedQuantities = defineCommand({
  kind: 'key counted quantities',
  intent:
    'A manager keys the counted quantity of items on an open count\'s sheet, in base units with the pack they were counted in if any, from the sheet a person counted. Zero is a count. Keying an item again replaces its figure, so the newest counts. Refused, with nothing recorded: a count the group does not have, withdrawn or finished; an item not on its sheet; a pack the item does not have.',
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ countId: CountId, lines: z.array(z.object({ stockItemId: StockItemId, baseUnits: BaseUnitsGiven, pack: PackGiven.nullable().default(null) })).min(1).max(MOST_MOVEMENT_LINES) }),
});

const FinishCount = defineCommand({
  kind: 'finish count',
  intent:
    "A manager finishes an open count once every item on its sheet has a counted figure (wms.md 4.5): the counted quantity becomes the location's stock on hand of each item counted, today, and the difference from the expected figure (the stock on hand before the count) is kept, never hidden. A loss leaves at the weighted average there; a gain joins at the average there before the count, or at RM 0.00 where the location held none. An item not on the sheet is untouched. A transfer difference whose movement at the location falls on or before a count of its item moves no stock there: the count's figure stands. Refused, with nothing recorded: a count the group does not have, withdrawn or finished; an item on the sheet with no counted figure; today in a stock month closed there; an outlet trading under no legal entity today.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ countId: CountId }),
});

const WithdrawCount = defineCommand({
  kind: 'withdraw count',
  intent: 'A manager withdraws an open count with a reason: it changes nothing, and the withdrawal is on record (wms.md 4.5). Refused, with nothing recorded: a count the group does not have, withdrawn or finished.',
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ countId: CountId, reason: CountReason }),
});

export const countCommands = [SetCountScopes, StartCount, KeyCountedQuantities, FinishCount, WithdrawCount] as const;

export const CountScopesSet = defineEvent({
  kind: 'count scopes set',
  version: 1,
  intent: "The group's count scopes, as they now stand.",
  payload: z.object({ scopes: z.array(CountScope) }),
  traits: GROUP_KIND,
});

export const CountStarted = defineEvent({
  kind: 'count started',
  version: 1,
  intent: "A count started at a stock location for a count scope, on the day it is for: its sheet's items in shelf order, each with the base unit it is counted in; stamped with the location's outlet and trading mode.",
  payload: z.object({ countId: CountId, stockLocationId: StockLocationId, outletId: OutletId.nullable(), trading: TradingMode, day: CalendarDate, countScopeId: CountScopeId, items: z.array(SheetItem).min(1).max(MOST_MOVEMENT_LINES) }),
  traits: GROUP_KIND,
});

export const CountedQuantitiesKeyed = defineEvent({
  kind: 'counted quantities keyed',
  version: 1,
  intent: "Counted quantities were keyed on an open count: each item on its sheet with the quantity counted in base units and the pack it was counted in.",
  payload: z.object({ countId: CountId, stockLocationId: StockLocationId, lines: z.array(CountedLine).min(1).max(MOST_MOVEMENT_LINES) }),
  traits: GROUP_KIND,
});

/**
 * A count finished, as a movement at its stock location: one numbered line
 * per item on its sheet, with the figure expected, the figure counted, the
 * difference (counted less expected) and its value in sen, up or down as the
 * difference says.
 */
export const CountFinished = defineEvent({
  kind: 'count finished',
  version: 1,
  intent:
    'A count finished at a stock location, as a movement there on the day it was finished: for each item on its sheet, numbered in shelf order, the stock on hand expected, the quantity counted, the difference (counted less expected) in base units and its value in sen, and the pack counted in; stamped with the location\'s outlet, trading mode and legal entity.',
  payload: MovementFields.extend({ countId: CountId, countScopeId: CountScopeId, lines: z.array(CountLine).min(1).max(MOST_MOVEMENT_LINES) })
    .refine((count) => numbered(count.lines), { path: ['lines'], message: 'lines are numbered from 1 in order' })
    .refine((count) => count.lines.every((line) => line.differenceBaseUnits === line.countedBaseUnits - line.expectedBaseUnits), { path: ['lines'], message: 'the difference is counted less expected' }),
  traits: STOCK_MOVEMENT_KIND,
});

export const CountWithdrawn = defineEvent({
  kind: 'count withdrawn',
  version: 1,
  intent: 'An open count was withdrawn with a reason: it changed nothing.',
  payload: z.object({ countId: CountId, stockLocationId: StockLocationId, reason: CountReason }),
  traits: GROUP_KIND,
});

export const countEvents = [CountScopesSet, CountStarted, CountedQuantitiesKeyed, CountFinished, CountWithdrawn] as const;

/** Every refusal names the rule, and its detail the value that broke it. Nothing of a refused command lands. */
export const countCommandEntries = {
  'set count scopes': { command: SetCountScopes, emits: ['count scopes set'], refuses: ['no count scopes', 'count scope named twice', 'unknown stock category', 'unknown stock item'] },
  'start count': { command: StartCount, emits: ['count started'], refuses: ['unknown stock location', 'stock location ended', 'unknown count scope', 'count already open', 'no items to count'] },
  'key counted quantities': { command: KeyCountedQuantities, emits: ['counted quantities keyed'], refuses: ['unknown count', 'count withdrawn', 'count already finished', 'not on the count sheet', 'unknown pack'] },
  'finish count': { command: FinishCount, emits: ['count finished'], refuses: ['unknown count', 'count withdrawn', 'count already finished', 'items not counted', 'stock month closed', 'no legal entity'] },
  'withdraw count': { command: WithdrawCount, emits: ['count withdrawn'], refuses: ['unknown count', 'count withdrawn', 'count already finished'] },
} as const;

export const countEventEntries = {
  'count scopes set': CountScopesSet,
  'count started': CountStarted,
  'counted quantities keyed': CountedQuantitiesKeyed,
  'count finished': CountFinished,
  'count withdrawn': CountWithdrawn,
} as const;

const ListedItem = z.object({ stockItemId: StockItemId, name: StockItemName, category: StockCategoryKey, baseUnit: BaseUnit });

/**
 * One row for the group: its count scopes as they were last set (`scopes`,
 * null until then: the starting scope holds, count.values.ts), and every
 * item on the list now, with its name, category and base unit (`stockItems`),
 * which a scope's sheet is drawn from. Bounded by the item list.
 */
export const countScopes = defineProjection({
  name: 'count-scopes',
  staffReads: { 'operations-manager': 'all' },
  intent: "The group's count scopes as they were last set (none yet: every item is the one scope), and every stock item on the list now with its name, stock category and base unit, from which a scope's count sheet is drawn.",
  consumes: [CountScopesSet, StockItemAdded, StockItemChanged, StockItemEnded],
  row: z.object({ scopes: z.array(CountScope).nullable(), stockItems: z.array(ListedItem) }),
  keyOf: () => GROUP_ROW,
  apply: (current, event) => {
    const row = current ?? { scopes: null, stockItems: [] };
    if (event.kind === 'count scopes set') return { ...row, scopes: event.payload.scopes };
    const others = row.stockItems.filter((item) => item.stockItemId !== event.payload.stockItemId);
    if (event.kind === 'stock item ended') return { ...row, stockItems: others };
    const { stockItemId, name, category, baseUnit } = event.payload;
    return { ...row, stockItems: [...others, { stockItemId, name, category, baseUnit }] };
  },
});

const CountRowLine = z.object({
  stockItemId: StockItemId,
  baseUnit: BaseUnit,
  countedBaseUnits: BaseUnitsGiven.nullable(),
  keyed: Keyed.nullable(),
  expectedBaseUnits: BaseUnitsGiven.nullable(),
  differenceBaseUnits: z.number().int().nullable(),
  differenceSen: CostSen.nullable(),
});

const CountRow = z.object({
  countId: CountId,
  stockLocationId: StockLocationId,
  outletId: OutletId.nullable(),
  trading: TradingMode,
  day: CalendarDate,
  countScopeId: CountScopeId,
  state: z.enum(COUNT_STATES),
  lines: z.array(CountRowLine),
  movementId: StockMovementId.nullable(),
  reason: CountReason.nullable(),
  startedBy: Actor,
  startedAt: Instant,
  closedBy: Actor.nullable(),
  closedAt: Instant.nullable(),
});

/**
 * Every count, newest first (wms.md 4.5): its state, and its sheet's lines in
 * shelf order, each with the figure counted so far (blank until keyed), and
 * once finished the figure expected and the difference. A started count's
 * lines are the count sheet.
 */
export const counts = defineProjection({
  name: 'stock-counts',
  staffReads: { 'operations-manager': 'all' },
  intent:
    "Every count at each stock location, newest first: the day it is for, its count scope, whether it is started, finished or withdrawn, who started it and when, who finished or withdrew it and when, and a withdrawal's reason; its sheet's lines in shelf order, each item with its base unit, the quantity counted so far (blank until keyed, which is the count sheet) and the pack counted in, and once finished the quantity expected and the difference in base units and sen, with the movement it made.",
  consumes: [CountStarted, CountedQuantitiesKeyed, CountFinished, CountWithdrawn],
  row: CountRow,
  query: z.object({ stockLocationId: StockLocationId.optional(), ...ListPage }),
  order: 'descending',
  keyOf: (event) => event.payload.countId,
  apply: (current, event) => {
    if (event.kind === 'count started') {
      const { countId, stockLocationId, outletId, trading, day, countScopeId, items } = event.payload;
      return {
        countId,
        stockLocationId,
        outletId,
        trading,
        day,
        countScopeId,
        state: 'started' as const,
        lines: items.map(({ stockItemId, baseUnit }) => ({ stockItemId, baseUnit, countedBaseUnits: null, keyed: null, expectedBaseUnits: null, differenceBaseUnits: null, differenceSen: null })),
        movementId: null,
        reason: null,
        startedBy: event.actor,
        startedAt: event.eventTime,
        closedBy: null,
        closedAt: null,
      };
    }
    if (current === undefined) throw new Error(`wms: ${event.kind} for count ${event.payload.countId}, never started`);
    if (event.kind === 'counted quantities keyed') {
      const keyed = new Map(event.payload.lines.map((line) => [line.stockItemId, line]));
      return { ...current, lines: current.lines.map((line) => { const given = keyed.get(line.stockItemId); return given === undefined ? line : { ...line, countedBaseUnits: given.baseUnits, keyed: given.keyed }; }) };
    }
    if (event.kind === 'count withdrawn') return { ...current, state: 'withdrawn' as const, reason: event.payload.reason, closedBy: event.actor, closedAt: event.eventTime };
    const finished = new Map(event.payload.lines.map((line) => [line.stockItemId, line]));
    return {
      ...current,
      state: 'finished' as const,
      movementId: event.payload.movementId,
      closedBy: event.actor,
      closedAt: event.eventTime,
      lines: current.lines.map((line) => {
        const done = finished.get(line.stockItemId);
        return done === undefined ? line : { ...line, countedBaseUnits: done.countedBaseUnits, keyed: done.keyed, expectedBaseUnits: done.expectedBaseUnits, differenceBaseUnits: done.differenceBaseUnits, differenceSen: done.differenceSen };
      }),
    };
  },
});

export const countProjections = [countScopes, counts] as const;
