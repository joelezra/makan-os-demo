import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { ItemCode, type RowOf } from '@makan/contracts';
import { BaseUnit, ImportHash, PackName, SourceIdValue, StockItemName, SupplierCode, SupplierName, codeKey, type stockCategories, type stockItems, type suppliers } from './setup.ts';
import { MOST_PACK_SIZES, MOST_PER_PACK, SOURCE_SYSTEMS, nameKey, type IMPORT_ROW_REFUSALS } from './setup.values.ts';

/**
 * How `import stock lists` judges a file (setup.ts ImportStockLists says the
 * rules): pure, over the rows of the file and what the group holds under
 * each code, name and source id the file names. Every row is judged against
 * the lists as they stand after the file: a name or source id is taken only
 * by a live item or supplier that still bears it and that the file does not
 * move off it, so a file may swap two names, or rename one away and give its
 * old name to a new row. A file's source ids are all in its one system
 * (`sourceSystem`): a row sets the item's id there and leaves its ids in
 * other systems as they are (decision D-041).
 */

type ItemRow = RowOf<typeof stockItems>;
type SupplierRow = RowOf<typeof suppliers>;
type Category = NonNullable<RowOf<typeof stockCategories>['categories']>[number];
type Reason = (typeof IMPORT_ROW_REFUSALS)[number];
type SourceSystem = (typeof SOURCE_SYSTEMS)[number];
type Cell = string | null;

export interface ItemCells {
  readonly code: Cell;
  readonly name: Cell;
  readonly baseUnit: Cell;
  readonly category: Cell;
  readonly packSizes: Cell;
  readonly lotTracked: Cell;
  readonly sourceId: Cell;
}
export interface SupplierCells {
  readonly code: Cell;
  readonly name: Cell;
  readonly sourceId: Cell;
}

/** What the group holds under each code, name and source id key the file names, as the decider loaded it. */
export interface Holders<Row> {
  byCode(key: string): Row | undefined;
  byName(key: string): Row | undefined;
  bySourceId(key: string): Row | undefined;
}

export interface RefusedRow {
  readonly list: 'items' | 'suppliers';
  readonly row: number;
  readonly code: string | null;
  readonly reason: Reason;
  readonly value: string | null;
}

type ItemFacts = Pick<ItemRow, 'name' | 'baseUnit' | 'category' | 'packSizes' | 'lotTracked' | 'sourceIds'>;
type SupplierFacts = Pick<SupplierRow, 'name' | 'sourceIds'>;
type SourceIds = ItemFacts['sourceIds'];
type SourceIdText = NonNullable<SourceIds[SourceSystem]>;

/** What a file that lands does, row by row: a new item or supplier, a changed one with what it was, or one left as it was. */
export interface Landing {
  readonly items: readonly ({ readonly kind: 'added'; readonly code: ItemRow['code']; readonly facts: ItemFacts } | { readonly kind: 'changed'; readonly was: ItemRow; readonly facts: ItemFacts })[];
  readonly suppliers: readonly ({ readonly kind: 'added'; readonly code: SupplierRow['code']; readonly facts: SupplierFacts } | { readonly kind: 'changed'; readonly was: SupplierRow; readonly facts: SupplierFacts })[];
  readonly unchanged: number;
}

/** A row's line in its sheet: the header is line 1, so the first row is line 2. */
const lineOf = (place: number): number => place + 2;

const isSpacer = (cells: object): boolean => Object.values(cells).every((cell) => cell === null);

/** A source id cell as an id, or undefined when the cell is blank or does not fit. */
const sourceIdOf = (cell: Cell): SourceIdText | undefined => {
  if (cell === null) return undefined;
  const parsed = SourceIdValue.safeParse(cell);
  return parsed.success ? parsed.data : undefined;
};

/** The stock category a cell names, by its key or by its name (case and spacing aside). */
const categoryNamed = (categories: readonly Category[], cell: string): Category | undefined =>
  categories.find((category) => category.category === cell.trim().toLowerCase()) ?? categories.find((category) => nameKey(category.name) === nameKey(cell));

/** A unit cell, case aside: one of the base units, or undefined. */
const unitOf = (cell: string): ItemRow['baseUnit'] | undefined => {
  const parsed = BaseUnit.safeParse(cell.trim().toLowerCase());
  return parsed.success ? parsed.data : undefined;
};

/** A lot tracking cell, case aside: yes or true, no or false, else undefined. */
const lotOf = (cell: string): boolean | undefined => {
  const said = cell.trim().toLowerCase();
  return said === 'yes' || said === 'true' ? true : said === 'no' || said === 'false' ? false : undefined;
};

type PackReading = { readonly packs: ItemRow['packSizes'] } | { readonly fault: 'unreadable pack sizes' | 'too many pack sizes' | 'pack size too big' | 'pack size of zero' | 'pack named twice' };

/** A pack sizes cell such as "carton = 10000; tray = 500", in base units per pack; an empty part (a trailing ";") is skipped. */
function readPacks(cell: string): PackReading {
  const parts = cell
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const packs: ItemRow['packSizes'][number][] = [];
  for (const part of parts) {
    const match = /^(.+?)\s*=\s*(\d+)$/.exec(part);
    const name = PackName.safeParse(match?.[1]);
    if (match?.[2] === undefined || !name.success) return { fault: 'unreadable pack sizes' };
    packs.push({ name: name.data, baseUnits: Number(match[2]) });
  }
  if (packs.length > MOST_PACK_SIZES) return { fault: 'too many pack sizes' };
  if (packs.some((pack) => pack.baseUnits > MOST_PER_PACK)) return { fault: 'pack size too big' };
  if (packs.some((pack) => pack.baseUnits === 0)) return { fault: 'pack size of zero' };
  if (new Set(packs.map((pack) => nameKey(pack.name))).size < packs.length) return { fault: 'pack named twice' };
  return { packs };
}

/** Whether two lists of pack sizes are the same packs, in the same order. */
const samePacks = (a: ItemRow['packSizes'], b: ItemRow['packSizes']): boolean => a.length === b.length && a.every((pack, i) => pack.name === b[i]?.name && pack.baseUnits === b[i].baseUnits);

/** The packs as a set: each as what it holds and its name key, sorted, so the order they were given in does not count. */
const packSet = (packs: ItemRow['packSizes']): readonly string[] => packs.map((pack) => `${String(pack.baseUnits)} ${nameKey(pack.name)}`).sort();
const samePackSet = (a: ItemRow['packSizes'], b: ItemRow['packSizes']): boolean => {
  const [left, right] = [packSet(a), packSet(b)];
  return left.length === right.length && left.every((pack, i) => pack === right[i]);
};

/** Whether a changed base unit keeps packs counted in the old one: the item had packs, and they are given again as they were, in any order and any case. */
export const oldPacksForNewUnit = (was: Pick<ItemRow, 'baseUnit' | 'packSizes'>, baseUnit: ItemRow['baseUnit'], packSizes: ItemRow['packSizes']): boolean =>
  baseUnit !== was.baseUnit && was.packSizes.length > 0 && samePackSet(was.packSizes, packSizes);

/** Whether two sets of source ids are the same: the same id, as typed, in each system, or none in both. */
const sameSourceIds = (a: SourceIds, b: SourceIds): boolean => SOURCE_SYSTEMS.every((system) => a[system] === b[system]);

export const sameItemFacts = (a: ItemFacts, b: ItemFacts): boolean => a.name === b.name && a.baseUnit === b.baseUnit && a.category === b.category && samePacks(a.packSizes, b.packSizes) && a.lotTracked === b.lotTracked && sameSourceIds(a.sourceIds, b.sourceIds);
export const sameSupplierFacts = (a: SupplierFacts, b: SupplierFacts): boolean => a.name === b.name && sameSourceIds(a.sourceIds, b.sourceIds);

/**
 * Whether a holder keeps a name or source id key once the file lands: it is
 * live, is not the row's own item or supplier, still bears the key, and no
 * row of the file moves it to another (`afterFile` gives the holder's key
 * once the file lands, or undefined when the file does not name it).
 */
const keeps = <Row extends { readonly endedAt: unknown }>(holder: Row | undefined, isOwn: (row: Row) => boolean, key: string, keyOf: (row: Row) => string | undefined, afterFile: (row: Row) => string | undefined): boolean =>
  holder !== undefined && holder.endedAt === null && !isOwn(holder) && keyOf(holder) === key && (afterFile(holder) ?? key) === key;

/** A holder's source id key in one system, case aside, or undefined when it has none there. */
const sourceKeyIn = (system: SourceSystem) => (row: { readonly sourceIds: SourceIds }): string | undefined => {
  const id = row.sourceIds[system];
  return id === undefined ? undefined : codeKey(id);
};

/** What one row comes to: refused with its reason and the cell that broke the rule, or what it does if the file lands. */
type Judged<Added, Changed> = { readonly kind: 'refused'; readonly reason: Reason; readonly value: Cell; readonly code: Cell } | Added | Changed | { readonly kind: 'unchanged' };

/** What the file says each matched item or supplier becomes: its name and source id (in the file's system) keys once the file lands, by its id. */
type AfterFile = ReadonlyMap<string, { readonly name: string; readonly sourceId: string | undefined }>;

/** The values earlier rows of one list gave: what makes a value "twice". */
interface Seen {
  readonly codes: Set<string>;
  readonly names: Set<string>;
  readonly sourceIds: Set<string>;
}
const seenNone = (): Seen => ({ codes: new Set(), names: new Set(), sourceIds: new Set() });

/** Whether an earlier row gave this key, noting it for the rows after. */
const twice = (seen: Set<string>, key: string): boolean => {
  const before = seen.has(key);
  seen.add(key);
  return before;
};

type ItemJudged = Judged<{ readonly kind: 'added'; readonly code: ItemRow['code']; readonly facts: ItemFacts }, { readonly kind: 'changed'; readonly was: ItemRow; readonly facts: ItemFacts }>;
type SupplierJudged = Judged<{ readonly kind: 'added'; readonly code: SupplierRow['code']; readonly facts: SupplierFacts }, { readonly kind: 'changed'; readonly was: SupplierRow; readonly facts: SupplierFacts }>;

const refusedRow = (reason: Reason, value: Cell = null, code: Cell = null) => ({ kind: 'refused' as const, reason, value, code });

/** One item row, its faults judged in IMPORT_ROW_REFUSALS' order: the first fault is the one given. */
function judgeItem(row: ItemCells, system: SourceSystem, held: { readonly items: Holders<ItemRow>; readonly categories: readonly Category[]; readonly moved: (stockItemId: string) => boolean }, after: AfterFile, seen: Seen): ItemJudged {
  if (row.code === null) return refusedRow('no code');
  const code = ItemCode.safeParse(row.code);
  if (!code.success) return refusedRow('unreadable code', row.code);
  const given = code.data;
  const fault = (reason: Reason, value: Cell = null) => refusedRow(reason, value, given);
  const key = codeKey(given);
  if (twice(seen.codes, key)) return fault('code twice');
  const was = held.items.byCode(key);
  if (was !== undefined && was.endedAt !== null) return fault('stock item ended');
  const isOwn = (holder: ItemRow) => holder.stockItemId === was?.stockItemId;
  if (was === undefined && row.name === null) return fault('no name');
  const nameCell = row.name === null ? undefined : StockItemName.safeParse(row.name);
  if (nameCell !== undefined && !nameCell.success) return fault('unreadable name', row.name);
  const name = nameCell?.data ?? was?.name;
  if (name === undefined) return fault('no name');
  if (nameCell !== undefined) {
    const named = nameKey(name);
    if (twice(seen.names, named)) return fault('name twice', row.name);
    if (keeps(held.items.byName(named), isOwn, named, (holder) => nameKey(holder.name), (holder) => after.get(holder.stockItemId)?.name)) return fault('name taken', row.name);
  }
  if (was === undefined && row.baseUnit === null) return fault('no base unit');
  const unit = row.baseUnit === null ? was?.baseUnit : unitOf(row.baseUnit);
  if (unit === undefined) return fault('unknown base unit', row.baseUnit);
  if (was !== undefined && unit !== was.baseUnit && held.moved(was.stockItemId)) return fault('base unit in use', row.baseUnit);
  if (was === undefined && row.category === null) return fault('no stock category');
  const category = row.category === null ? held.categories.find((listed) => listed.category === was?.category) : categoryNamed(held.categories, row.category);
  if (category === undefined && row.category !== null) return fault('unknown stock category', row.category);
  const categoryKey = category?.category ?? was?.category;
  if (categoryKey === undefined) return fault('no stock category');
  if (category?.weighed === true && unit !== 'gram') return fault('weighed category takes grams', row.baseUnit ?? unit);
  let packs = was?.packSizes ?? [];
  if (row.packSizes !== null) {
    const reading = readPacks(row.packSizes);
    if ('fault' in reading) return fault(reading.fault, row.packSizes);
    packs = reading.packs;
  }
  // A blank pack sizes cell keeps the item's packs, which count the old unit.
  if (was !== undefined && oldPacksForNewUnit(was, unit, packs)) return fault('pack sizes needed for new unit', row.baseUnit);
  const lotTracked = row.lotTracked === null ? (was?.lotTracked ?? false) : lotOf(row.lotTracked);
  if (lotTracked === undefined) return fault('unreadable lot tracking', row.lotTracked);
  let sourceIds = was?.sourceIds ?? {};
  if (row.sourceId !== null) {
    const parsed = sourceIdOf(row.sourceId);
    if (parsed === undefined) return fault('unreadable source id', row.sourceId);
    const sourceKey = codeKey(parsed);
    if (twice(seen.sourceIds, sourceKey)) return fault('source id twice', row.sourceId);
    if (keeps(held.items.bySourceId(sourceKey), isOwn, sourceKey, sourceKeyIn(system), (holder) => after.get(holder.stockItemId)?.sourceId)) return fault('source id taken', row.sourceId);
    // The file's system only: an id in another system stays as it is.
    sourceIds = { ...sourceIds, [system]: parsed };
  }
  const facts: ItemFacts = { name, baseUnit: unit, category: categoryKey, packSizes: packs, lotTracked, sourceIds };
  if (was === undefined) return { kind: 'added', code: given, facts };
  return sameItemFacts(facts, was) ? { kind: 'unchanged' } : { kind: 'changed', was, facts };
}

/** One supplier row, as an item row is judged. */
function judgeSupplier(row: SupplierCells, system: SourceSystem, held: Holders<SupplierRow>, after: AfterFile, seen: Seen): SupplierJudged {
  if (row.code === null) return refusedRow('no code');
  const code = SupplierCode.safeParse(row.code);
  if (!code.success) return refusedRow('unreadable code', row.code);
  const given = code.data;
  const fault = (reason: Reason, value: Cell = null) => refusedRow(reason, value, given);
  const key = codeKey(given);
  if (twice(seen.codes, key)) return fault('code twice');
  const was = held.byCode(key);
  if (was !== undefined && was.endedAt !== null) return fault('supplier ended');
  const isOwn = (holder: SupplierRow) => holder.supplierId === was?.supplierId;
  if (was === undefined && row.name === null) return fault('no name');
  const nameCell = row.name === null ? undefined : SupplierName.safeParse(row.name);
  if (nameCell !== undefined && !nameCell.success) return fault('unreadable name', row.name);
  const name = nameCell?.data ?? was?.name;
  if (name === undefined) return fault('no name');
  if (nameCell !== undefined) {
    const named = nameKey(name);
    if (twice(seen.names, named)) return fault('name twice', row.name);
    if (keeps(held.byName(named), isOwn, named, (holder) => nameKey(holder.name), (holder) => after.get(holder.supplierId)?.name)) return fault('name taken', row.name);
  }
  let sourceIds = was?.sourceIds ?? {};
  if (row.sourceId !== null) {
    const parsed = sourceIdOf(row.sourceId);
    if (parsed === undefined) return fault('unreadable source id', row.sourceId);
    const sourceKey = codeKey(parsed);
    if (twice(seen.sourceIds, sourceKey)) return fault('source id twice', row.sourceId);
    if (keeps(held.bySourceId(sourceKey), isOwn, sourceKey, sourceKeyIn(system), (holder) => after.get(holder.supplierId)?.sourceId)) return fault('source id taken', row.sourceId);
    // The file's system only: an id in another system stays as it is.
    sourceIds = { ...sourceIds, [system]: parsed };
  }
  const facts: SupplierFacts = { name, sourceIds };
  if (was === undefined) return { kind: 'added', code: given, facts };
  return sameSupplierFacts(facts, was) ? { kind: 'unchanged' } : { kind: 'changed', was, facts };
}

/**
 * What the file says each item or supplier it names by code becomes, by id:
 * so a name or source id (in the file's system) it moves off one is free for
 * another row. The first row of a code says it: a later row of the same code
 * is refused as `code twice`, so it moves nothing and hides no other row's
 * fault.
 */
function afterFile<Row extends { readonly name: string; readonly sourceIds: SourceIds }>(system: SourceSystem, rows: readonly { readonly code: Cell; readonly name: Cell; readonly sourceId: Cell }[], parse: (code: string) => string | undefined, byCode: (key: string) => Row | undefined, idOf: (row: Row) => string): AfterFile {
  const after = new Map<string, { name: string; sourceId: string | undefined }>();
  for (const cells of rows) {
    const code = cells.code === null ? undefined : parse(cells.code);
    const was = code === undefined ? undefined : byCode(codeKey(code));
    if (was !== undefined && !after.has(idOf(was))) after.set(idOf(was), { name: nameKey(cells.name ?? was.name), sourceId: cells.sourceId === null ? sourceKeyIn(system)(was) : codeKey(cells.sourceId.trim()) });
  }
  return after;
}

const parsed = <T>(result: { readonly success: boolean; readonly data?: T }): T | undefined => (result.success ? result.data : undefined);

/** The judgement of a whole file: every failing row, or what it does once it lands. */
export function judgeImport(
  body: { readonly sourceSystem: SourceSystem; readonly items: readonly ItemCells[]; readonly suppliers: readonly SupplierCells[] },
  held: { readonly items: Holders<ItemRow>; readonly suppliers: Holders<SupplierRow>; readonly categories: readonly Category[]; readonly moved: (stockItemId: string) => boolean },
): { readonly refused: readonly RefusedRow[] } | { readonly lands: Landing } {
  const itemsAfter = afterFile(body.sourceSystem, body.items, (code) => parsed(ItemCode.safeParse(code)), (key) => held.items.byCode(key), (row) => row.stockItemId);
  const suppliersAfter = afterFile(body.sourceSystem, body.suppliers, (code) => parsed(SupplierCode.safeParse(code)), (key) => held.suppliers.byCode(key), (row) => row.supplierId);
  const itemSeen = seenNone();
  const supplierSeen = seenNone();
  const items = body.items.map((cells, place) => ({ line: lineOf(place), judged: isSpacer(cells) ? undefined : judgeItem(cells, body.sourceSystem, held, itemsAfter, itemSeen) }));
  const supplierRows = body.suppliers.map((cells, place) => ({ line: lineOf(place), judged: isSpacer(cells) ? undefined : judgeSupplier(cells, body.sourceSystem, held.suppliers, suppliersAfter, supplierSeen) }));
  const refused: RefusedRow[] = [
    ...items.flatMap(({ line, judged }) => (judged?.kind === 'refused' ? [{ list: 'items' as const, row: line, code: judged.code, reason: judged.reason, value: judged.value }] : [])),
    ...supplierRows.flatMap(({ line, judged }) => (judged?.kind === 'refused' ? [{ list: 'suppliers' as const, row: line, code: judged.code, reason: judged.reason, value: judged.value }] : [])),
  ];
  if (refused.length > 0) return { refused };
  const landed = <J extends { readonly kind: string }>(rows: readonly { readonly judged: J | undefined }[]) => rows.flatMap(({ judged }) => (judged === undefined ? [] : [judged]));
  const itemsLanded = landed(items);
  const suppliersLanded = landed(supplierRows);
  return {
    lands: {
      items: itemsLanded.flatMap((judged) => (judged.kind === 'added' || judged.kind === 'changed' ? [judged] : [])),
      suppliers: suppliersLanded.flatMap((judged) => (judged.kind === 'added' || judged.kind === 'changed' ? [judged] : [])),
      unchanged: [...itemsLanded, ...suppliersLanded].filter((judged) => judged.kind === 'unchanged').length,
    },
  };
}

/**
 * sha256 of the file's rows as the command carries them, as hex: which file
 * an import was, kept on its record; it decides nothing. Each cell is written
 * with its length (a blank one as `-`), so no two files write the same text.
 */
export const importHashOf = (body: { readonly sourceSystem: SourceSystem; readonly items: readonly ItemCells[]; readonly suppliers: readonly SupplierCells[] }): ReturnType<typeof ImportHash.parse> => {
  const cell = (value: Cell) => (value === null ? '-' : `${String(value.length)}:${value}`);
  const rows = (list: string, cells: readonly object[]) => cells.map((row) => `${list}|${Object.entries(row).map(([field, value]) => `${field}=${cell(value as Cell)}`).join('|')}`);
  const text = [`sourceSystem=${body.sourceSystem}`, ...rows('items', body.items), ...rows('suppliers', body.suppliers)].join('\n');
  return ImportHash.parse(bytesToHex(sha256(utf8ToBytes(text))));
};
