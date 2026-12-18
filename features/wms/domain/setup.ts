import { z } from 'zod';
import { OPERATIONS_GATE, BaseUnit, GROUP_KIND, GROUP_ROW, Instant, ItemCode, LegalEntityId, OutletId, StockItemId, StockLocationId, SupplierId, TRADING_MODES, defineCommand, defineEvent, defineProjection, refuse, type Detail, type Refused } from '@makan/contracts';
import { MapPoint, StockLocationMapPointSet } from './map-point.ts';
import { BASE_UNITS, FOLD_GROWTH, IMPORT_LISTS, IMPORT_ROW_REFUSALS, MOST_CELL_CHARS, MOST_IMPORT_FILE_BYTES, MOST_IMPORT_ROWS, MOST_PACK_SIZES, MOST_CHARS, MOST_PER_PACK, MOST_STOCK_CATEGORIES, NO_HIDDEN_CHARACTER, SOURCE_SYSTEMS, STARTING_STOCK_CATEGORIES, foldKey, nameKey } from './setup.values.ts';

/**
 * WMS's set-up (fnb-pos docs/spec/wms.md 2.1 to 2.3, 2.7, 2.8): the group's
 * stock locations, stock items and suppliers, and our ops' import of the
 * lists. Every declaration of the area is here; the manifest, the decider,
 * values.ts and the checks entry only gather it, so a later area (receiving,
 * transfers, counts) is a file of its own and its PR touches none of these.
 */

// ---------------------------------------------------------------------------
// Ids and values

export { BaseUnit, StockItemId, SupplierId };

/**
 * The owner's own code for a supplier, like `AS01`: what an import matches a
 * supplier by. The group's for good, as an item code is: never given to
 * another supplier, never changed. Not its source id (its creditor
 * account in AutoCount), which is another system's and optional.
 */
export const SupplierCode = z
  .string()
  .trim()
  .min(1)
  .max(MOST_CHARS.code)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'letters, digits, dots, dashes and underscores')
  .brand<'SupplierCode'>();

/**
 * A code as a duplicate or a match is judged: case aside, as an ERP does
 * (`as01` is `AS01`), by the set-up's one fold (setup.values.ts foldKey). For
 * item codes, supplier codes and source ids alike; the event keeps the code
 * as typed. Its bound is the longest code's (a source id's) times what
 * folding may lengthen a text by.
 */
export const codeKey = (code: string): string => foldKey(code);
const CodeKey = z.string().min(1).max(MOST_CHARS.sourceId * FOLD_GROWTH);

const HIDDEN_CHARACTER_WORDS = 'no control or invisible characters';

/** A stock location's name, like "Kampong Mala warehouse" or "KM TRX". */
export const LocationName = z.string().trim().min(1).max(MOST_CHARS.locationName).regex(NO_HIDDEN_CHARACTER, HIDDEN_CHARACTER_WORDS).brand<'LocationName'>();

/** Where a stock location is: the address the owner keys when setting it up (wms.md 2.1). A business address, not a person's. */
export const LocationAddress = z.string().trim().min(1).max(MOST_CHARS.address).brand<'LocationAddress'>();

/** A stock item's name, like "Beef slices". */
export const StockItemName = z.string().trim().min(1).max(MOST_CHARS.itemName).regex(NO_HIDDEN_CHARACTER, HIDDEN_CHARACTER_WORDS).brand<'StockItemName'>();

/** A supplier's name, like "Ah Seng Meat Supply". Contact details are left out: a contact person's name or phone is personal data, so it would need a record of its own. */
export const SupplierName = z.string().trim().min(1).max(MOST_CHARS.supplierName).regex(NO_HIDDEN_CHARACTER, HIDDEN_CHARACTER_WORDS).brand<'SupplierName'>();

/** A pack's name, like "carton" or "tray". */
export const PackName = z.string().trim().min(1).max(MOST_CHARS.packName).regex(NO_HIDDEN_CHARACTER, HIDDEN_CHARACTER_WORDS).brand<'PackName'>();

/**
 * A stock category's key, like `self-serve-counter`: what an item names, so
 * renaming a category moves no item. Not the category's name, which the owner
 * may change. A stock category is the owner's grouping of stock items, as a
 * category is of menu items; the two lists are apart.
 */
export const StockCategoryKey = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).brand<'StockCategoryKey'>();

/** A stock category's name as the owner sees it, like "Self-serve counter". */
const StockCategoryName = z.string().trim().min(1).max(MOST_CHARS.categoryName).regex(NO_HIDDEN_CHARACTER, HIDDEN_CHARACTER_WORDS).brand<'StockCategoryName'>();

/** Another system a source id comes from (setup.values.ts SOURCE_SYSTEMS). */
export const SourceSystem = z.enum(SOURCE_SYSTEMS);
export type SourceSystem = z.infer<typeof SourceSystem>;

/**
 * A stock item's or a supplier's source id (fnb-pos CONTEXT.md "Source id"):
 * the id another system holds for it, so the month-end pack can name it
 * there and the takeover's people can look it up. In AutoCount an item's is
 * its stock item code ("BEEF-SL"), a supplier's its creditor account
 * ("400-A001"); in Store N Track a product id, some with a slash
 * ("NG/FB-P0014"), which a source id takes and a code does not. No hidden
 * character, as a name holds none. The 30-character bound is
 * UNVERIFIED against AutoCount's own limit (fnb-pos docs/spec/autocount.md
 * Q-AC questions).
 */
export const SourceIdValue = z
  .string()
  .trim()
  .min(1)
  .max(MOST_CHARS.sourceId)
  .regex(NO_HIDDEN_CHARACTER, HIDDEN_CHARACTER_WORDS)
  .brand<'SourceIdValue'>();

/**
 * A stock item's or a supplier's source ids, keyed by their system: one id
 * in each system at most, by construction (decision D-041), and none is `{}`.
 */
const SourceIds = z.partialRecord(SourceSystem, SourceIdValue);

/**
 * The source ids a change gives (decision D-050): a system named with an id
 * sets it, one named as null clears it, and one left out keeps its id, so a
 * form opened before an import set an id cannot wipe it on save.
 */
const SourceIdChanges = z.partialRecord(SourceSystem, SourceIdValue.nullable());

/**
 * A pack size: how many base units one pack holds ("carton = 10000 grams"),
 * one at least. A command's pack takes zero (`PackSizeGiven`) so the decider
 * can refuse it in plain words (`pack size of zero`), not a schema error; a
 * kept pack never holds zero (decision D-050).
 */
const PackSize = z.object({ name: PackName, baseUnits: z.number().int().min(1).max(MOST_PER_PACK) });
const PackSizeGiven = PackSize.extend({ baseUnits: z.number().int().min(0).max(MOST_PER_PACK) });
const PackSizes = z.array(PackSizeGiven).max(MOST_PACK_SIZES);

/**
 * Whether an item's lot and expiry are asked for when it is received (fnb-pos
 * decision D-006: meat, seafood and frozen only, so per item; decision
 * D-050). No by default; receiving (board task #128) reads it.
 */
const LotTracked = z.boolean();

/** One stock category of the list: its key, its name, and whether it is weighed, as the self-serve counter is: a weighed category holds only items in grams. */
const StockCategory = z.object({ category: StockCategoryKey, name: StockCategoryName, weighed: z.boolean() });

/** The starting list (setup.values.ts STARTING_STOCK_CATEGORIES) as the list's own values: what holds until the owner sets the list. */
export const startingStockCategories = z.array(StockCategory).parse(STARTING_STOCK_CATEGORIES);

/**
 * What a stock location is (wms.md 2.1). An outlet's stock location points at
 * the outlet and takes its trading mode from it, which never changes (a test
 * outlet never turns live), so it can never disagree with its outlet. An
 * outlet will name its legal entity (board task #76); an outlet's stock
 * location then takes its outlet's, and WMS keeps no copy. A warehouse, a
 * place of its own kind naming its legal entity, joins this union in board
 * task #368, after the organisation declares its legal entities (#76;
 * decision D-034).
 */
const LocationPlace = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('outlet'), outletId: OutletId }),
  z.object({ kind: z.literal('warehouse'), legalEntityId: LegalEntityId, trading: z.literal('test').optional() }),
]);

/**
 * One cell of an import file, as keyed. Kept as text, not parsed into the
 * types above, so a bad cell (an unknown unit, a zero pack, a blank code, a
 * name longer than its field) is refused by the decider with its row and
 * reason, and never as a schema error that lands nothing and says little.
 * Its bound (MOST_CELL_CHARS) is the request's, far past every field's. A
 * number or yes-no cell is read as its text (119 is "119", true is "true"), so a converter that writes
 * the costing file's "No." as a number is no schema error. A blank cell is
 * one left out, null, empty or only spaces, read as null: on a row whose code
 * is known it leaves that field as it is, so an import never clears a field
 * (`change stock item` and `change supplier` do).
 */
const ImportCell = z.union([z.string(), z.number(), z.boolean()]).transform(String).pipe(z.string().max(MOST_CELL_CHARS)).brand<'ImportCell'>();
const BlankableCell = ImportCell.nullable().default(null).transform((cell) => (cell === null || cell.trim() === '' ? null : cell));

/**
 * A stock item row of an import file. `code` is the item code the row is
 * matched by, case aside; `baseUnit` is `gram`, `millilitre` or `piece`,
 * case aside; `packSizes` is one cell such as "carton = 10000; tray = 500"
 * (base units per pack); `category` names a key or a name of the group's
 * stock categories, a name judged as names are (case and spacing aside);
 * `lotTracked` is yes or no (true or false), case aside, no on a new row
 * left blank;
 * `sourceId` is a bare id, never `{ system, id }`: the system is the
 * file's, named once on the command (`sourceSystem`), and the row's id is
 * its id there (its stock item code in AutoCount, its product id in Store
 * N Track); it sets that system's id only, leaving the item's id in any
 * other system as it is (decision D-041). A row holds
 * only these columns: a column the list does not have (a header such as
 * `Code` for `code`) is a schema error naming it, a fault of the file's
 * shape and never a cell's, so a misnamed header never reads as a spacer row.
 */
const ImportItemRow = z.strictObject({ code: BlankableCell, name: BlankableCell, baseUnit: BlankableCell, category: BlankableCell, packSizes: BlankableCell, lotTracked: BlankableCell, sourceId: BlankableCell });
/** A supplier row of an import file, matched by its supplier code; `sourceId` is its id in the file's source system (its creditor account in AutoCount). Like an item row, it holds only its own columns. */
const ImportSupplierRow = z.strictObject({ code: BlankableCell, name: BlankableCell, sourceId: BlankableCell });

/**
 * One failing row of a refused import, as `rows refused` carries it: which
 * list, and the row's line in the file's sheet for that list (the header is
 * line 1, so the first row is line 2, as the owner's spreadsheet numbers
 * it): the file keeps every line of the sheet, so a row's line is its place
 * in the list + 2, and a spacer row whose every cell is blank is skipped,
 * never refused; the code the row gave, null when blank or unreadable (an unreadable
 * code rides in `value`); why (a reason of setup.values.ts
 * IMPORT_ROW_REFUSALS, worded for the owner in checks/words.ts); and the
 * cell that broke the rule, if one did. A refusal's detail is flat, so each
 * row rides as `<list>.<line>.code`, `<list>.<line>.reason` and
 * `<list>.<line>.value` (`items.3.reason`: `unknown base unit`,
 * `items.3.value`: `kilo`): no prose, nothing keyed by free text.
 */
const RefusedImportRow = z.object({ list: z.enum(IMPORT_LISTS), row: z.number().int().min(2), code: BlankableCell, reason: z.enum(IMPORT_ROW_REFUSALS), value: BlankableCell });
type RefusedImportRow = z.input<typeof RefusedImportRow>;

/** The import's refusal, every failing row in its detail as RefusedImportRow describes: the one way the decider says `rows refused`. */
export function rowsRefused(rows: readonly RefusedImportRow[]): Refused<'rows refused'> {
  const detail: Record<string, string> = {};
  for (const refused of rows) {
    const { list, row, code, reason, value } = RefusedImportRow.parse(refused);
    if (`${list}.${String(row)}.reason` in detail) throw new Error(`rows refused: ${list} row ${String(row)} is given twice; a row has one reason`);
    if (code !== null) detail[`${list}.${String(row)}.code`] = code;
    detail[`${list}.${String(row)}.reason`] = reason;
    if (value !== null) detail[`${list}.${String(row)}.value`] = value;
  }
  return refuse('rows refused', detail satisfies Detail);
}

/** sha256 of an import file's rows, as hex: which file an import was, kept on its record. It decides nothing: the codes do. */
export const ImportHash = z.string().regex(/^[0-9a-f]{64}$/).brand<'ImportHash'>();

// ---------------------------------------------------------------------------
// Commands

export const AddOutletStockLocation = defineCommand({
  kind: 'add outlet stock location',
  intent: "An owner or an operations manager adds an outlet's stock location, with its name and address: one per outlet. Whether it is a test location is its outlet's trading mode; its legal entity will be its outlet's once outlets name their legal entity (board task #76) (wms.md 2.1, 2.8).",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ outletId: OutletId, name: LocationName, address: LocationAddress }),
});

export const AddWarehouse = defineCommand({
  kind: 'add warehouse',
  intent: "The owner adds a warehouse, a stock location that is no outlet's, with its name and address and the legal entity that owns its stock (the journey's company): the group may have more than one. Whether it is a test location is its own, given once (`trading: 'test'`; live if not given) and never changed, as an outlet's trading mode never changes. Its legal entity must be one the group has recorded (`unknown legal entity`); a name another stock location in use bears, outlet's or warehouse's, is refused (`stock location name taken`) (wms.md 2.1, 2.8; board task #368).",
  actorKinds: ['staff', 'system'],
  schema: z.object({ legalEntityId: LegalEntityId, name: LocationName, address: LocationAddress, trading: z.enum(TRADING_MODES).optional() }),
});

const ChangeStockLocation = defineCommand({
  kind: 'change stock location',
  intent: "An owner or an operations manager changes a stock location's name or address. Its outlet or, for a warehouse, its legal entity, and whether it is a test location, never change.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ stockLocationId: StockLocationId, name: LocationName, address: LocationAddress }),
});

const EndStockLocation = defineCommand({
  kind: 'end stock location',
  intent: 'An owner or an operations manager stops using a stock location: it is not offered for new movements, and stays on every past record. One-way at the pilot.',
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ stockLocationId: StockLocationId }),
});

const SetStockCategories = defineCommand({
  kind: 'set stock categories',
  intent: "An owner or an operations manager sets the group's list of stock categories, every one given each time (a setting, wms.md 9): a category that any item names, on the list or taken off it, must stay on it so past records keep their category (`stock category in use`; it can be renamed), and a weighed category holds only items in grams. Until the owner sets it, the list is wms.md 9's: self-serve counter (weighed), soup base, drinks and add-ons, and other.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ categories: z.array(StockCategory).max(MOST_STOCK_CATEGORIES) }),
});

export const AddStockItem = defineCommand({
  kind: 'add stock item',
  intent: "An owner or an operations manager adds a stock item: its item code (the costing file's \"No.\", the code its menu item carries when they are the same thing), its name, the base unit it is held in, its stock category, any pack sizes with their base units, whether its lot and expiry are asked for when it is received (no if not given), and its source ids if it has any: its id in each other system, one in each at most, its stock item code in AutoCount and its id in Store N Track (wms.md 2.2; decision D-041). The code is the group's for good: never given to another item, never changed. Codes are judged case aside, as an ERP judges them: an item code another item holds, or a source id another item holds in the same system, in any case, is refused (one id may be an item's in one system and another item's in another). Item codes are case aside group-wide: the menu's item codes follow in their own task.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ code: ItemCode, name: StockItemName, baseUnit: BaseUnit, category: StockCategoryKey, packSizes: PackSizes.default([]), lotTracked: LotTracked.default(false), sourceIds: SourceIds.default({}) }),
});

const ChangeStockItem = defineCommand({
  kind: 'change stock item',
  intent: "An owner or an operations manager fixes a stock item's name, base unit, stock category, pack sizes, lot tracking or source ids, each given every time but the source ids: a system given an id sets it, one given as null clears it, and one left out keeps its id (decision D-050). A rename fixes a name; something else is a new item. Its item code never changes. Its base unit may change only until the item's first movement, since every quantity of it is stored in that unit; after that it is refused (`base unit in use`). A pack counts base units, so a changed base unit must come with its pack sizes given anew: keeping the old packs is refused (`pack sizes needed for new unit`), and an item with no packs changes freely.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ stockItemId: StockItemId, name: StockItemName, baseUnit: BaseUnit, category: StockCategoryKey, packSizes: PackSizes, lotTracked: LotTracked, sourceIds: SourceIdChanges.default({}) }),
});

const EndStockItem = defineCommand({
  kind: 'end stock item',
  intent: 'An owner or an operations manager takes a stock item off the list: it is not offered for new movements, and stays on every past record. One-way at the pilot.',
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ stockItemId: StockItemId }),
});

export const AddSupplier = defineCommand({
  kind: 'add supplier',
  intent: "An owner or an operations manager adds a supplier the group buys from: its supplier code, its name, and its source ids if it has any: its id in each other system, one in each at most, such as its creditor account in AutoCount (wms.md 2.3; decision D-041). The supplier code is the group's for good: never given to another supplier, never changed. Codes are judged case aside: a supplier code another supplier holds, or a source id another supplier holds in the same system, in any case, is refused.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ code: SupplierCode, name: SupplierName, sourceIds: SourceIds.default({}) }),
});

const ChangeSupplier = defineCommand({
  kind: 'change supplier',
  intent: "An owner or an operations manager changes a supplier's name or source ids: its name given every time; a system given an id sets it, one given as null clears it, and one left out keeps its id (decision D-050). Its supplier code never changes.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ supplierId: SupplierId, name: SupplierName, sourceIds: SourceIdChanges.default({}) }),
});

const EndSupplier = defineCommand({
  kind: 'end supplier',
  intent: 'An owner or an operations manager stops using a supplier: it is not offered on a new delivery, and stays on past deliveries. One-way at the pilot.',
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ supplierId: SupplierId }),
});

const ImportStockLists = defineCommand({
  kind: 'import stock lists',
  intent:
    "Our ops load a group's stock items and suppliers from one file (wms.md 2.7), a sheet per list with its header on line 1. Each item row is matched by its item code and each supplier row by its supplier code, never by name, and case aside: a new code adds one, a known code changes it or leaves it as it is, and a row without its code is refused. Every source id cell of the file is an id in the one system the command names (`sourceSystem`). A code, name, source id or pack name that does not fit its field is refused as unreadable. On a row whose code is known a blank cell leaves that field as it is, so an import never clears a field (`change stock item` and `change supplier` do); on a new row a blank name, base unit or stock category is refused. A row that changes an item's base unit must give its pack sizes anew, as `change stock item` must. A row naming an ended item or supplier is refused. A value an earlier row of the file holds is refused as given twice (`code twice`, `name twice`, `source id twice`), one an existing item or supplier holds as taken. All or nothing: every row that fails is listed with its list, its line in the sheet (the first row is line 2; the file keeps every line of the sheet, so a row's line is its place in the list + 2), its code, its reason and the cell that broke the rule, and nothing of the file lands, so the same file again changes nothing. A row whose every cell is blank (a spacer line) is skipped: never refused, never counted as left as it was; a file of only spacer rows is `nothing to import`. A column a list does not have turns the file away whole, naming it. A row with more than one fault is listed with the first of them (setup.values.ts IMPORT_ROW_REFUSALS gives the order), the next showing once it is fixed. Our ops see what a file would do first as a plan of this same command (board task #202, PR 426, not merged): its entry sets plannable once that lands, and the body carries no flag for it. A file is at most 2 MiB as sent, past the cloud's 64 KB for other commands: a typical AutoCount list of 5,000 items and 5,000 suppliers is about 1.4 MB (board evidence/372/measure.md), so the row bound binds first and the byte bound is the backstop; a larger file is turned away in words that say to split it. Only our ops issue it.",
  actorKinds: ['system'],
  ops: true,
  maxBodyBytes: MOST_IMPORT_FILE_BYTES,
  schema: z.object({ sourceSystem: SourceSystem, items: z.array(ImportItemRow).max(MOST_IMPORT_ROWS), suppliers: z.array(ImportSupplierRow).max(MOST_IMPORT_ROWS) }),
});

export const setUpCommands = [AddOutletStockLocation, AddWarehouse, ChangeStockLocation, EndStockLocation, SetStockCategories, AddStockItem, ChangeStockItem, EndStockItem, AddSupplier, ChangeSupplier, EndSupplier, ImportStockLists] as const;

// ---------------------------------------------------------------------------
// Events

/** What a stock location is called and where, as it stands: what `stock location changed` states, and what its `was` held before. */
const StockLocationFacts = z.object({ name: LocationName, address: LocationAddress });

/** What a stock item is, as it stands: what `stock item changed` states, and what its `was` held before. */
const StockItemFacts = z.object({ name: StockItemName, baseUnit: BaseUnit, category: StockCategoryKey, packSizes: z.array(PackSize), lotTracked: LotTracked, sourceIds: SourceIds });

/** What a supplier is, as it stands: what `supplier changed` states, and what its `was` held before. */
const SupplierFacts = z.object({ name: SupplierName, sourceIds: SourceIds });

/**
 * Every set-up event is group scope: the lists are the group's, shared by
 * every location. Each states the result, not a diff, so a reader never
 * replays to learn it. Whether a location is a test location is read from
 * its place: its outlet's trading mode, or a warehouse's own mark
 * (`trading: 'test'` on its place, board task #368). Reports keep a test
 * location's movements out by it (wms.md 2.8), not by the runtime's
 * test-outlet stamp, which group-scope movements do not carry.
 */
export const StockLocationAdded = defineEvent({
  kind: 'stock location added',
  version: 1,
  intent: "A stock location joined the group, with its name and address: an outlet's, or a warehouse naming the legal entity that owns its stock and, for a test warehouse, its test mark.",
  payload: z.object({ stockLocationId: StockLocationId, place: LocationPlace, name: LocationName, address: LocationAddress }),
  traits: GROUP_KIND,
});

export const StockLocationChanged = defineEvent({
  kind: 'stock location changed',
  version: 1,
  intent: "A stock location's name and address, as they now stand, and as they were before (`was`).",
  payload: StockLocationFacts.extend({ stockLocationId: StockLocationId, was: StockLocationFacts }),
  traits: GROUP_KIND,
});

export const StockLocationEnded = defineEvent({
  kind: 'stock location ended',
  version: 1,
  intent: 'A stock location is no longer used: no new movement names it, and every past record still does.',
  payload: z.object({ stockLocationId: StockLocationId }),
  traits: GROUP_KIND,
});

export const StockCategoriesSet = defineEvent({
  kind: 'stock categories set',
  version: 1,
  intent: "The group's list of stock categories, as it now stands.",
  payload: z.object({ categories: z.array(StockCategory) }),
  traits: GROUP_KIND,
});

export const StockItemAdded = defineEvent({
  kind: 'stock item added',
  version: 1,
  intent: 'A stock item joined the list: its item code, name, base unit, stock category, pack sizes, whether its lot and expiry are asked for when it is received, and source ids, one in each other system at most.',
  payload: z.object({ stockItemId: StockItemId, code: ItemCode, name: StockItemName, baseUnit: BaseUnit, category: StockCategoryKey, packSizes: z.array(PackSize), lotTracked: LotTracked, sourceIds: SourceIds }),
  traits: GROUP_KIND,
});

export const StockItemChanged = defineEvent({
  kind: 'stock item changed',
  version: 1,
  intent: "A stock item's name, base unit, stock category, pack sizes, lot tracking and source ids, as they now stand, and as they were before (`was`), so a plan of an import shows each change old to new; its item code is the one it was added with.",
  payload: StockItemFacts.extend({ stockItemId: StockItemId, was: StockItemFacts }),
  traits: GROUP_KIND,
});

export const StockItemEnded = defineEvent({
  kind: 'stock item ended',
  version: 1,
  intent: 'A stock item was taken off the list, from the stock category it was in and with the base unit it was held in: no new movement names it, and every past record still does.',
  payload: z.object({ stockItemId: StockItemId, category: StockCategoryKey, baseUnit: BaseUnit }),
  traits: GROUP_KIND,
});

export const SupplierAdded = defineEvent({
  kind: 'supplier added',
  version: 1,
  intent: 'A supplier joined the list: its supplier code, its name, and its source ids, one in each other system at most.',
  payload: z.object({ supplierId: SupplierId, code: SupplierCode, name: SupplierName, sourceIds: SourceIds }),
  traits: GROUP_KIND,
});

export const SupplierChanged = defineEvent({
  kind: 'supplier changed',
  version: 1,
  intent: "A supplier's name and source ids, as they now stand, and as they were before (`was`); its supplier code is the one it was added with.",
  payload: SupplierFacts.extend({ supplierId: SupplierId, was: SupplierFacts }),
  traits: GROUP_KIND,
});

export const SupplierEnded = defineEvent({
  kind: 'supplier ended',
  version: 1,
  intent: 'A supplier is no longer used: no new delivery names it, and past deliveries still do.',
  payload: z.object({ supplierId: SupplierId }),
  traits: GROUP_KIND,
});

/**
 * An import file landed whole: the `stock item added`, `stock item changed`,
 * `supplier added` and `supplier changed` events of its rows come with it, in
 * the same commit, and this one is the import's record: which file (its
 * hash), which system its source ids are in, what each row did, and how many
 * rows matched and stayed as they were.
 */
export const StockListsImported = defineEvent({
  kind: 'stock lists imported',
  version: 1,
  intent: 'An import file of stock items and suppliers landed whole: its hash, the system its source ids are in, the items and suppliers it added and changed, and how many rows it left as they were.',
  payload: z.object({
    importHash: ImportHash,
    sourceSystem: SourceSystem,
    stockItemsAdded: z.array(StockItemId),
    stockItemsChanged: z.array(StockItemId),
    suppliersAdded: z.array(SupplierId),
    suppliersChanged: z.array(SupplierId),
    unchanged: z.number().int().min(0),
  }),
  traits: GROUP_KIND,
});

export const setUpEvents = [StockLocationAdded, StockLocationChanged, StockLocationEnded, StockCategoriesSet, StockItemAdded, StockItemChanged, StockItemEnded, SupplierAdded, SupplierChanged, SupplierEnded, StockListsImported] as const;

// ---------------------------------------------------------------------------
// The manifest's entries

/**
 * Every refusal is said in plain words on the page and in the terminal: the
 * refusal names the rule, its detail the value that broke it. A zero or an
 * unknown value is refused (`pack size of zero`, `unknown stock category`,
 * `unknown outlet`, `unknown legal entity`), a duplicate is refused (`... name taken`,
 * `stock item code taken`, `supplier code taken`, `source id taken`,
 * `outlet has a stock location`; `source id taken` names the system and
 * the id, as `sourceId.system` and `sourceId.id` since a refusal's detail
 * is flat, @makan/contracts kit/decider.ts Detail), a base unit changed after the item's
 * first movement is refused (`base unit in use`; #128's logic reads the
 * movements), a base unit changed with the old packs is refused (`pack
 * sizes needed for new unit`), and an import is refused whole (`rows refused`, its detail
 * every failing row as RefusedImportRow). A new item or supplier takes its
 * command's id, so an add whose command id is one an import gave a record is
 * refused (`stock item id taken`, `supplier id taken`), never written over it:
 * no page or our tooling meets it, as each mints a fresh command id.
 */
export const setUpCommandEntries = {
  'add outlet stock location': { command: AddOutletStockLocation, emits: ['stock location added'], refuses: ['unknown outlet', 'outlet has a stock location', 'stock location name taken'] },
  'add warehouse': { command: AddWarehouse, emits: ['stock location added'], refuses: ['unknown legal entity', 'stock location name taken'] },
  'change stock location': { command: ChangeStockLocation, emits: ['stock location changed'], refuses: ['unknown stock location', 'stock location ended', 'stock location name taken'] },
  'end stock location': { command: EndStockLocation, emits: ['stock location ended'], refuses: ['unknown stock location', 'stock location ended'] },
  'set stock categories': { command: SetStockCategories, emits: ['stock categories set'], refuses: ['no stock categories', 'stock category named twice', 'stock category in use', 'weighed category holds other units'] },
  'add stock item': { command: AddStockItem, emits: ['stock item added'], refuses: ['stock item id taken', 'unknown stock category', 'pack size of zero', 'pack named twice', 'stock item code taken', 'stock item name taken', 'source id taken', 'weighed category takes grams'] },
  'change stock item': { command: ChangeStockItem, emits: ['stock item changed'], refuses: ['unknown stock item', 'stock item ended', 'unknown stock category', 'pack size of zero', 'pack named twice', 'stock item name taken', 'source id taken', 'weighed category takes grams', 'base unit in use', 'pack sizes needed for new unit'] },
  'end stock item': { command: EndStockItem, emits: ['stock item ended'], refuses: ['unknown stock item', 'stock item ended'] },
  'add supplier': { command: AddSupplier, emits: ['supplier added'], refuses: ['supplier id taken', 'supplier code taken', 'supplier name taken', 'source id taken'] },
  'change supplier': { command: ChangeSupplier, emits: ['supplier changed'], refuses: ['unknown supplier', 'supplier ended', 'supplier name taken', 'source id taken'] },
  'end supplier': { command: EndSupplier, emits: ['supplier ended'], refuses: ['unknown supplier', 'supplier ended'] },
  'import stock lists': { command: ImportStockLists, emits: ['stock item added', 'stock item changed', 'supplier added', 'supplier changed', 'stock lists imported'], refuses: ['nothing to import', 'rows refused'] },
} as const;

export const setUpEventEntries = {
  'stock location added': StockLocationAdded,
  'stock location changed': StockLocationChanged,
  'stock location ended': StockLocationEnded,
  'stock categories set': StockCategoriesSet,
  'stock item added': StockItemAdded,
  'stock item changed': StockItemChanged,
  'stock item ended': StockItemEnded,
  'supplier added': SupplierAdded,
  'supplier changed': SupplierChanged,
  'supplier ended': SupplierEnded,
  'stock lists imported': StockListsImported,
} as const;

// ---------------------------------------------------------------------------
// Projections

/**
 * The set-up lists, one row per location, item and supplier, keyed by its
 * id. An ended one keeps its row with `endedAt`: every past record still
 * names it (one-way at the pilot). The rebuild check runs on each fold.
 */
const onlyAfterAdded = (kind: string, id: string): never => {
  throw new Error(`'${kind}' for ${id}, which was never added`);
};

const StockLocationRow = z.object({ stockLocationId: StockLocationId, place: LocationPlace, name: LocationName, address: LocationAddress, mapPoint: MapPoint.nullable(), addedAt: Instant, endedAt: Instant.nullable() });

const ListPage = { limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() };

export const stockLocations = defineProjection({
  name: 'stock-locations',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['stockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['stockLocationId'] } },
  intent: "The group's stock locations: name, address, the outlet each is at or, for a warehouse, the legal entity that owns its stock and whether it is a test location, where it is on the map for its stock station's location check, and when one stopped being used.",
  consumes: [StockLocationAdded, StockLocationChanged, StockLocationEnded, StockLocationMapPointSet],
  row: StockLocationRow,
  query: z.object({ stockLocationId: StockLocationId.optional(), ...ListPage }),
  stockStationReads: 'all',
  keyOf: (event) => event.payload.stockLocationId,
  apply: (row, event) => {
    if (event.kind === 'stock location added') return { ...event.payload, mapPoint: null, addedAt: event.eventTime, endedAt: null };
    if (row === undefined) return onlyAfterAdded(event.kind, event.payload.stockLocationId);
    switch (event.kind) {
      case 'stock location changed':
        return { ...row, name: event.payload.name, address: event.payload.address };
      case 'stock location ended':
        return { ...row, endedAt: event.eventTime };
      case 'stock location map point set':
        return { ...row, mapPoint: event.payload.mapPoint };
    }
  },
});

const StockItemRow = z.object({ stockItemId: StockItemId, code: ItemCode, name: StockItemName, baseUnit: BaseUnit, category: StockCategoryKey, packSizes: z.array(PackSize), lotTracked: LotTracked, sourceIds: SourceIds, addedAt: Instant, endedAt: Instant.nullable() });

export const stockItems = defineProjection({
  name: 'stock-items',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': 'all', 'warehouse-manager': 'all' },
  intent: 'What the group stocks: each item with its item code, base unit, stock category, pack sizes, whether its lot and expiry are asked for, source ids, and when one was taken off the list.',
  consumes: [StockItemAdded, StockItemChanged, StockItemEnded],
  row: StockItemRow,
  query: z.object({ stockItemId: StockItemId.optional(), ...ListPage }),
  stockStationReads: 'all',
  keyOf: (event) => event.payload.stockItemId,
  apply: (row, event) => {
    if (event.kind === 'stock item added') return { ...event.payload, addedAt: event.eventTime, endedAt: null };
    if (row === undefined) return onlyAfterAdded(event.kind, event.payload.stockItemId);
    switch (event.kind) {
      case 'stock item changed':
        return { ...row, name: event.payload.name, baseUnit: event.payload.baseUnit, category: event.payload.category, packSizes: event.payload.packSizes, lotTracked: event.payload.lotTracked, sourceIds: event.payload.sourceIds };
      case 'stock item ended':
        return { ...row, endedAt: event.eventTime };
    }
  },
});

/**
 * One row per item code ever given, keyed by its code key (case aside), with
 * the code as typed and the stock item that holds it: a code is never given
 * to another item, even after its item is taken off the list, so an import
 * matched by code finds the same item every time (menu-catalogue's
 * item-codes, the same rule for menu items).
 */
export const stockItemCodes = defineProjection({
  name: 'stock-item-codes',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': 'all', 'warehouse-manager': 'all' },
  intent: 'Each item code given to a stock item in the group, case aside, with the item that holds it for good.',
  consumes: [StockItemAdded],
  row: z.object({ codeKey: CodeKey, code: ItemCode, stockItemId: StockItemId }),
  query: z.object({ codeKey: CodeKey.optional() }),
  keyOf: (event) => codeKey(event.payload.code),
  // The decider refuses a code another item holds, so the first holder is the only one.
  apply: (current, event) => current ?? { codeKey: codeKey(event.payload.code), code: event.payload.code, stockItemId: event.payload.stockItemId },
});

const SupplierRow = z.object({ supplierId: SupplierId, code: SupplierCode, name: SupplierName, sourceIds: SourceIds, addedAt: Instant, endedAt: Instant.nullable() });

export const suppliers = defineProjection({
  name: 'suppliers',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': 'all', 'warehouse-manager': 'all' },
  intent: 'Who the group buys from: each supplier with its supplier code, its source ids, and when one stopped being used.',
  consumes: [SupplierAdded, SupplierChanged, SupplierEnded],
  row: SupplierRow,
  query: z.object({ supplierId: SupplierId.optional(), ...ListPage }),
  stockStationReads: 'all',
  keyOf: (event) => event.payload.supplierId,
  apply: (row, event) => {
    if (event.kind === 'supplier added') return { ...event.payload, addedAt: event.eventTime, endedAt: null };
    if (row === undefined) return onlyAfterAdded(event.kind, event.payload.supplierId);
    switch (event.kind) {
      case 'supplier changed':
        return { ...row, name: event.payload.name, sourceIds: event.payload.sourceIds };
      case 'supplier ended':
        return { ...row, endedAt: event.eventTime };
    }
  },
});

/**
 * One row per supplier code ever given, keyed by its code key (case aside),
 * with the code as typed and the supplier that holds it: a code is never
 * given to another supplier, even after its supplier stops being used, so an
 * import matched by code finds the same supplier every time (as
 * stock-item-codes for items).
 */
export const supplierCodes = defineProjection({
  name: 'supplier-codes',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': 'all', 'warehouse-manager': 'all' },
  intent: 'Each supplier code given in the group, case aside, with the supplier that holds it for good.',
  consumes: [SupplierAdded],
  row: z.object({ codeKey: CodeKey, code: SupplierCode, supplierId: SupplierId }),
  query: z.object({ codeKey: CodeKey.optional() }),
  keyOf: (event) => codeKey(event.payload.code),
  // The decider refuses a code another supplier holds, so the first holder is the only one.
  apply: (current, event) => current ?? { codeKey: codeKey(event.payload.code), code: event.payload.code, supplierId: event.payload.supplierId },
});

/** How many items on the list a category holds, how many of them are held in another unit than grams (a category holding any cannot turn weighed), and how many items taken off the list name it. */
const StockCategoryUse = z.object({ category: StockCategoryKey, itemCount: z.number().int().min(0), otherUnitCount: z.number().int().min(0), endedCount: z.number().int().min(0) });
type StockCategoryUse = z.infer<typeof StockCategoryUse>;

/** The use list with an item in `category`, held in `baseUnit`, counted in (`by` 1) or out (-1) of the items on the list, and into those taken off it (`ended` 1); a category no item names leaves it. */
const counted = (use: readonly StockCategoryUse[], category: StockCategoryUse['category'], baseUnit: (typeof BASE_UNITS)[number], by: 1 | -1, ended: 0 | 1): StockCategoryUse[] => {
  const held = use.find((entry) => entry.category === category);
  const itemCount = (held?.itemCount ?? 0) + by;
  const otherUnitCount = (held?.otherUnitCount ?? 0) + (baseUnit === 'gram' ? 0 : by);
  const endedCount = (held?.endedCount ?? 0) + ended;
  const others = use.filter((entry) => entry.category !== category);
  return itemCount + endedCount > 0 ? [...others, { category, itemCount, otherUnitCount, endedCount }] : others;
};

/**
 * One row for the group: its stock categories as they were last set
 * (`categories`, null until then: the starting list of wms.md 9 holds,
 * setup.values.ts STARTING_STOCK_CATEGORIES), and how many items on the list
 * each category holds, how many of those are not in grams and how many
 * items taken off the list name it (`inUse`), so dropping a category any
 * item names, or weighing one that holds other units, is refused.
 * Bounded by the list's length (MOST_STOCK_CATEGORIES), not by the items.
 */
export const stockCategories = defineProjection({
  name: 'stock-categories',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': 'all', 'warehouse-manager': 'all' },
  intent: "The group's stock categories as they were last set (none yet: the starting list holds), and how many items on the list each holds, how many of those in another unit than grams, and how many items taken off the list name it.",
  consumes: [StockCategoriesSet, StockItemAdded, StockItemChanged, StockItemEnded],
  row: z.object({ categories: z.array(StockCategory).nullable(), inUse: z.array(StockCategoryUse) }),
  keyOf: () => GROUP_ROW,
  apply: (current, event) => {
    const row = current ?? { categories: null, inUse: [] };
    switch (event.kind) {
      case 'stock categories set':
        return { ...row, categories: event.payload.categories };
      case 'stock item added':
        return { ...row, inUse: counted(row.inUse, event.payload.category, event.payload.baseUnit, 1, 0) };
      case 'stock item changed':
        return { ...row, inUse: counted(counted(row.inUse, event.payload.was.category, event.payload.was.baseUnit, -1, 0), event.payload.category, event.payload.baseUnit, 1, 0) };
      case 'stock item ended':
        return { ...row, inUse: counted(row.inUse, event.payload.category, event.payload.baseUnit, -1, 1) };
    }
  },
});

const NameKey = z.string().min(1).max(Math.max(MOST_CHARS.locationName, MOST_CHARS.itemName, MOST_CHARS.supplierName) * FOLD_GROWTH);

/**
 * One row per name a location, item or supplier was given, keyed by its list
 * and its name key (`items:beef slices`), with the one that last took it. A
 * rename routes to the new name only, so a name's row may name one renamed
 * since: the decider (#127) loads the holder's own row and judges the name
 * taken only while the holder still bears it. A location, an item and a
 * supplier may share a name; two of one list may not.
 */
export const stockNames = defineProjection({
  name: 'stock-names',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': 'all', 'warehouse-manager': 'all' },
  intent: 'Each name given to a stock location, stock item or supplier, by list, with the one that last took it: what a duplicate name is judged against.',
  consumes: [StockLocationAdded, StockLocationChanged, StockItemAdded, StockItemChanged, SupplierAdded, SupplierChanged],
  row: z.discriminatedUnion('list', [
    z.object({ list: z.literal('locations'), nameKey: NameKey, stockLocationId: StockLocationId }),
    z.object({ list: z.literal('items'), nameKey: NameKey, stockItemId: StockItemId }),
    z.object({ list: z.literal('suppliers'), nameKey: NameKey, supplierId: SupplierId }),
  ]),
  query: z.object({ nameKey: NameKey.optional() }),
  keyOf: (event) => {
    switch (event.kind) {
      case 'stock location added':
      case 'stock location changed':
        return `locations:${nameKey(event.payload.name)}`;
      case 'stock item added':
      case 'stock item changed':
        return `items:${nameKey(event.payload.name)}`;
      case 'supplier added':
      case 'supplier changed':
        return `suppliers:${nameKey(event.payload.name)}`;
    }
  },
  apply: (_row, event) => {
    switch (event.kind) {
      case 'stock location added':
      case 'stock location changed':
        return { list: 'locations' as const, nameKey: nameKey(event.payload.name), stockLocationId: event.payload.stockLocationId };
      case 'stock item added':
      case 'stock item changed':
        return { list: 'items' as const, nameKey: nameKey(event.payload.name), stockItemId: event.payload.stockItemId };
      case 'supplier added':
      case 'supplier changed':
        return { list: 'suppliers' as const, nameKey: nameKey(event.payload.name), supplierId: event.payload.supplierId };
    }
  },
});

/**
 * One projection per source system (decision D-041), since an event routes to
 * one row of a projection and an item may carry an id in each system: one
 * row per id given in the system to an item or a supplier, keyed by its list
 * and its id key, case aside as an ERP judges a code (`items:beef-sl`), with
 * the id as typed and the one that last took it; as stock-names, the decider
 * judges it taken only while the holder still carries it. Two items may not
 * share one system's id; an item and a supplier may, since a system's item
 * and creditor accounts are apart, and so may two systems. An event giving no
 * id in the system routes nowhere.
 */
function sourceIdsIn<const S extends SourceSystem>(system: S) {
  const idIn = (event: { readonly payload: { readonly sourceIds: z.infer<typeof SourceIds> } }) => event.payload.sourceIds[system];
  return defineProjection({
    name: `${system}-source-ids`,
    staffReads: { 'operations-manager': 'all' },
    intent: `Each ${system} source id given to a stock item or a supplier, case aside, with the one that last took it: what a duplicate source id in ${system} is judged against.`,
    consumes: [StockItemAdded, StockItemChanged, SupplierAdded, SupplierChanged],
    row: z.discriminatedUnion('list', [
      z.object({ list: z.literal('items'), sourceIdKey: CodeKey, sourceId: SourceIdValue, stockItemId: StockItemId }),
      z.object({ list: z.literal('suppliers'), sourceIdKey: CodeKey, sourceId: SourceIdValue, supplierId: SupplierId }),
    ]),
    query: z.object({ sourceIdKey: CodeKey.optional() }),
    keyOf: (event) => {
      const id = idIn(event);
      if (id === undefined) return null;
      const list = event.kind === 'stock item added' || event.kind === 'stock item changed' ? 'items' : 'suppliers';
      return `${list}:${codeKey(id)}`;
    },
    apply: (_row, event) => {
      const id = idIn(event);
      if (id === undefined) throw new Error(`one with no ${system} source id routes nowhere`);
      switch (event.kind) {
        case 'stock item added':
        case 'stock item changed':
          return { list: 'items' as const, sourceIdKey: codeKey(id), sourceId: id, stockItemId: event.payload.stockItemId };
        case 'supplier added':
        case 'supplier changed':
          return { list: 'suppliers' as const, sourceIdKey: codeKey(id), sourceId: id, supplierId: event.payload.supplierId };
      }
    },
  });
}

/**
 * Each system's source-id projection, the one list of them: the manifest
 * (setUpProjections) and the checks take them from here, and a system
 * SOURCE_SYSTEMS gains without one here fails tsc.
 */
export const sourceIdsBySystem = { autocount: sourceIdsIn('autocount'), storentrack: sourceIdsIn('storentrack') } as const satisfies Record<SourceSystem, unknown>;

/**
 * One row per outlet with a stock location, keyed by the outlet, with the one
 * it was last given: an outlet has one live stock location at most, and one
 * whose location was ended may be given a new one (decision D-050), so the
 * decider reads the location's own row to know whether it still holds. A
 * warehouse is no outlet's, so its `stock location added` routes nowhere here.
 */
export const outletStockLocations = defineProjection({
  name: 'outlet-stock-locations',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['stockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['stockLocationId'] } },
  intent: "Each outlet's stock location, the one it was last given: an outlet has one in use at most.",
  consumes: [StockLocationAdded],
  row: z.object({ outletId: OutletId, stockLocationId: StockLocationId }),
  query: z.object({ outletId: OutletId.optional() }),
  keyOf: (event) => (event.payload.place.kind === 'outlet' ? event.payload.place.outletId : null),
  apply: (_current, event) => {
    const { place, stockLocationId } = event.payload;
    if (place.kind !== 'outlet') throw new Error(`stock location ${stockLocationId} is a warehouse, which routes nowhere here`);
    return { outletId: place.outletId, stockLocationId };
  },
});

/** One row per import that landed, keyed by the event, newest first (event ids are UUIDv7): the same file twice is two imports, the second changing nothing (wms.md 2.7). */
export const stockListImports = defineProjection({
  name: 'stock-list-imports',
  staffReads: { 'operations-manager': 'all' },
  order: 'descending',
  intent: 'Each import of stock items and suppliers that landed: which file (its hash), when, which system its source ids are in, and how many items and suppliers it added and changed, and how many rows it left as they were.',
  consumes: [StockListsImported],
  row: z.object({
    importHash: ImportHash,
    importedAt: Instant,
    sourceSystem: SourceSystem,
    stockItemsAdded: z.number().int().min(0),
    stockItemsChanged: z.number().int().min(0),
    suppliersAdded: z.number().int().min(0),
    suppliersChanged: z.number().int().min(0),
    unchanged: z.number().int().min(0),
  }),
  query: z.object({ importHash: ImportHash.optional(), ...ListPage }),
  keyOf: (event) => event.eventId,
  apply: (_row, event) => {
    const { importHash, sourceSystem, stockItemsAdded, stockItemsChanged, suppliersAdded, suppliersChanged, unchanged } = event.payload;
    return { importHash, importedAt: event.eventTime, sourceSystem, stockItemsAdded: stockItemsAdded.length, stockItemsChanged: stockItemsChanged.length, suppliersAdded: suppliersAdded.length, suppliersChanged: suppliersChanged.length, unchanged };
  },
});

export const setUpProjections = [stockLocations, stockItems, stockItemCodes, suppliers, supplierCodes, stockCategories, stockNames, ...Object.values(sourceIdsBySystem), outletStockLocations, stockListImports] as const;
