import { GROUP_ROW, StockLocationId, accept, deciderFor, recordIdOf, refuse, row, type Decider, type ProjectionRowEntry, type RowOf } from '@makan/contracts';
import { legalEntities, outlets } from '../../organisation/domain/index.ts';
import type { declared } from './manifest.ts';
import {
  StockCategoriesSet,
  StockItemAdded,
  StockItemChanged,
  StockItemEnded,
  StockListsImported,
  StockLocationAdded,
  StockLocationChanged,
  StockLocationEnded,
  StockItemId,
  SupplierId,
  SupplierAdded,
  SupplierChanged,
  SupplierEnded,
  codeKey,
  outletStockLocations,
  startingStockCategories,
  rowsRefused,
  stockCategories,
  stockItemCodes,
  stockItems,
  stockLocations,
  stockNames,
  sourceIdsBySystem,
  supplierCodes,
  suppliers,
  type SourceSystem,
  type setUpCommands,
} from './setup.ts';
import { importHashOf, judgeImport, oldPacksForNewUnit, sameItemFacts, sameSupplierFacts, type Holders } from './setup-import.ts';
import { MOST_IMPORT_ROWS, SOURCE_SYSTEMS, nameKey } from './setup.values.ts';
import { movedStockItems } from './stock-in.ts';

const { on } = deciderFor<typeof declared>();

type Lists = 'locations' | 'items' | 'suppliers';
type SourceIds = Readonly<Partial<Record<SourceSystem, string>>>;
type SourceIdsIn<S extends SourceSystem> = (typeof sourceIdsBySystem)[S];
type ItemRow = RowOf<typeof stockItems>;
type SupplierRow = RowOf<typeof suppliers>;

/** The stock-names row a name is judged against: its list, and its name key (case and spacing aside). */
const nameRow = (list: Lists, name: string) => row(stockNames, `${list}:${nameKey(name)}`);
/** The state keys of a system's source-id row and of the one that holds it. */
const sourceKey = <S extends SourceSystem>(system: S) => `source.${system}` as const;
const sourceHolderKey = <S extends SourceSystem>(system: S) => `sourceHolder.${system}` as const;
type SourceRows = { readonly [S in SourceSystem as ReturnType<typeof sourceKey<S>>]?: ProjectionRowEntry<SourceIdsIn<S>> };
/** The `<system>-source-ids` rows the given source ids are judged against, by list and id key, one per system given an id. */
const sourceRows = (list: 'items' | 'suppliers', sourceIds: SourceIds): SourceRows =>
  Object.fromEntries(SOURCE_SYSTEMS.flatMap((system) => {
    const id = sourceIds[system];
    return id === undefined ? [] : [[sourceKey(system), row(sourceIdsBySystem[system], `${list}:${codeKey(id)}`)]];
  }));
/** The id of the one that last took a name or source id, by list. */
const holderOf = (held: { readonly list: Lists } & Partial<Record<'stockLocationId' | 'stockItemId' | 'supplierId', string>> | undefined): string | undefined =>
  held === undefined ? undefined : held.list === 'locations' ? held.stockLocationId : held.list === 'items' ? held.stockItemId : held.supplierId;

/**
 * Whether a name is taken: only while its holder bears it and is not ended.
 * stock-names keeps the one that last took a name, so a name its holder was
 * renamed away from, or an ended one's name, is free again (as an ERP frees
 * an inactive record's name, never its code). A holder keeps its own name.
 */
const nameTaken = (holder: { readonly name: string; readonly endedAt: unknown } | undefined, own: string, ownId: string | undefined, holderId: string | undefined): boolean =>
  holder !== undefined && holderId !== ownId && holder.endedAt === null && nameKey(holder.name) === nameKey(own);

/** Whether a source id is taken in its system: its holder is live, not this one, and still carries it there, case aside. */
const sourceTaken = (holder: { readonly sourceIds: SourceIds; readonly endedAt: unknown } | undefined, system: SourceSystem, given: string, ownId: string | undefined, holderId: string | undefined): boolean => {
  const held = holder?.sourceIds[system];
  return holder !== undefined && holderId !== ownId && holder.endedAt === null && held !== undefined && codeKey(held) === codeKey(given);
};

type SourceState = { readonly [S in SourceSystem as ReturnType<typeof sourceKey<S>>]?: RowOf<SourceIdsIn<S>> | undefined } & { readonly [S in SourceSystem as ReturnType<typeof sourceHolderKey<S>>]: { readonly sourceIds: SourceIds; readonly endedAt: unknown } | undefined };

/**
 * The first given source id another live one holds in its system, as the
 * refusal's flat detail (`sourceId.system`, `sourceId.id`), or undefined: an
 * id is judged in its own system only, so two systems may share one.
 */
function sourceIdTaken(state: SourceState, sourceIds: SourceIds, ownId: string | undefined): { readonly 'sourceId.system': SourceSystem; readonly 'sourceId.id': string } | undefined {
  for (const system of SOURCE_SYSTEMS) {
    const id = sourceIds[system];
    if (id !== undefined && sourceTaken(state[sourceHolderKey(system)], system, id, ownId, holderOf(state[sourceKey(system)]))) return { 'sourceId.system': system, 'sourceId.id': id };
  }
  return undefined;
}

/** An item's facts as a change's `was` states them. */
const itemFactsOf = (held: ItemRow) => ({ name: held.name, baseUnit: held.baseUnit, category: held.category, packSizes: held.packSizes, lotTracked: held.lotTracked, sourceIds: held.sourceIds });

type HeldIds = ItemRow['sourceIds'];
type IdChanges = { readonly [S in SourceSystem]?: HeldIds[S] | null };
/**
 * The source ids as they stand once a change lands (decision D-050): a
 * system the change names takes its id, or none if named as null; one it
 * leaves out keeps the id it held.
 */
const changedIds = (held: HeldIds, given: IdChanges): HeldIds => {
  const ids: { -readonly [S in SourceSystem]?: HeldIds[S] } = {};
  for (const system of SOURCE_SYSTEMS) {
    const id = system in given ? given[system] : held[system];
    if (id !== undefined && id !== null) ids[system] = id;
  }
  return ids;
};
/** The ids a change names, which are judged: a kept id is no new claim. */
const givenIds = (given: IdChanges): HeldIds => changedIds({}, given);

/** The group's stock categories: as the owner last set them, else the starting list (wms.md 9). */
const categoriesOf = (held: RowOf<typeof stockCategories> | undefined) => held?.categories ?? startingStockCategories;

/** What an item's facts break, before any name or source id is judged: an unknown or weighed category, a pack of zero, a pack named twice. */
function itemFault(held: RowOf<typeof stockCategories> | undefined, facts: Pick<ItemRow, 'baseUnit' | 'category' | 'packSizes'>) {
  const category = categoriesOf(held).find((listed) => listed.category === facts.category);
  if (category === undefined) return refuse('unknown stock category', { category: facts.category });
  if (category.weighed && facts.baseUnit !== 'gram') return refuse('weighed category takes grams', { category: facts.category });
  const zero = facts.packSizes.find((pack) => pack.baseUnits === 0);
  if (zero !== undefined) return refuse('pack size of zero', { pack: zero.name });
  const twice = facts.packSizes.find((pack, i) => facts.packSizes.findIndex((other) => nameKey(other.name) === nameKey(pack.name)) !== i);
  if (twice !== undefined) return refuse('pack named twice', { pack: twice.name });
  return undefined;
}

const location = (command: { body: { stockLocationId: string } }) => ({ location: row(stockLocations, command.body.stockLocationId) });
const item = (command: { body: { stockItemId: string } }) => ({ item: row(stockItems, command.body.stockItemId) });
const supplier = (command: { body: { supplierId: string } }) => ({ supplier: row(suppliers, command.body.supplierId) });

/**
 * The rows of the ones the name and source id rows name, from the list's own
 * projection: the decider judges a name or source id by its holder's own
 * row (does it still bear it, is it ended).
 */
type Held = { readonly name?: RowOf<typeof stockNames> | undefined } & { readonly [S in SourceSystem as ReturnType<typeof sourceKey<S>>]?: RowOf<SourceIdsIn<S>> | undefined };
type HolderRows<P extends typeof stockItems | typeof suppliers> = { readonly [S in SourceSystem as ReturnType<typeof sourceHolderKey<S>>]: ProjectionRowEntry<P> };
/** The rows of the ones holding the given source ids, one per system, under NO_HOLDER where none does. */
const sourceHolders = <P extends typeof stockItems | typeof suppliers>(projection: P, state: Held): HolderRows<P> =>
  Object.fromEntries(SOURCE_SYSTEMS.map((system) => [sourceHolderKey(system), row(projection, holderOf(state[sourceKey(system)]) ?? NO_HOLDER)])) as HolderRows<P>;
const locationHolders = (state: Held) => ({ nameHolder: row(stockLocations, holderOf(state.name) ?? NO_HOLDER) });
const itemHolders = (state: Held) => ({ nameHolder: row(stockItems, holderOf(state.name) ?? NO_HOLDER), ...sourceHolders(stockItems, state) });
const supplierHolders = (state: Held) => ({ nameHolder: row(suppliers, holderOf(state.name) ?? NO_HOLDER), ...sourceHolders(suppliers, state) });

/** The key no row has: what a holder is read under when no row names one, so the state always has its holders, undefined when there are none. */
const NO_HOLDER = '';

/**
 * The set-up decisions (fnb-pos docs/spec/wms.md 2.1 to 2.3, 2.7, 2.8).
 * Pure: state in through `load`, a decision out. A change that leaves every
 * fact as it was is accepted with no event.
 */
export const setUpDecider: Pick<Decider<typeof declared, never>, (typeof setUpCommands)[number]['kind']> = {
  'add outlet stock location': on('add outlet stock location', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), held: row(outletStockLocations, command.body.outletId), name: nameRow('locations', command.body.name) }),
    thenLoad: (state) => ({ ...locationHolders(state), heldLocation: row(stockLocations, state.held?.stockLocationId ?? NO_HOLDER) }),
    decide(state, command) {
      const { outletId, name, address } = command.body;
      if (state.outlet === undefined) return refuse('unknown outlet');
      // One live stock location per outlet: one that was ended leaves the outlet free for a new one (decision D-050).
      if (state.held !== undefined && state.heldLocation?.endedAt === null) return refuse('outlet has a stock location', { stockLocationId: state.held.stockLocationId });
      if (nameTaken(state.nameHolder, name, undefined, holderOf(state.name))) return refuse('stock location name taken', { name });
      return accept([StockLocationAdded.emit({ stockLocationId: StockLocationId.parse(recordIdOf(command.commandId)), place: { kind: 'outlet', outletId }, name, address }, {})]);
    },
  }),

  'add warehouse': on('add warehouse', {
    load: (command) => ({ legalEntity: row(legalEntities, command.body.legalEntityId), name: nameRow('locations', command.body.name) }),
    thenLoad: (state) => locationHolders(state),
    decide(state, command) {
      const { legalEntityId, name, address, trading } = command.body;
      if (state.legalEntity === undefined) return refuse('unknown legal entity');
      if (nameTaken(state.nameHolder, name, undefined, holderOf(state.name))) return refuse('stock location name taken', { name });
      const place = { kind: 'warehouse' as const, legalEntityId, ...(trading === 'test' && { trading: 'test' as const }) };
      return accept([StockLocationAdded.emit({ stockLocationId: StockLocationId.parse(recordIdOf(command.commandId)), place, name, address }, {})]);
    },
  }),

  'change stock location': on('change stock location', {
    load: (command) => ({ ...location(command), name: nameRow('locations', command.body.name) }),
    thenLoad: (state) => locationHolders(state),
    decide(state, command) {
      const { stockLocationId, name, address } = command.body;
      if (state.location === undefined) return refuse('unknown stock location');
      if (state.location.endedAt !== null) return refuse('stock location ended');
      if (nameTaken(state.nameHolder, name, stockLocationId, holderOf(state.name))) return refuse('stock location name taken', { name });
      const was = { name: state.location.name, address: state.location.address };
      if (was.name === name && was.address === address) return accept([]);
      return accept([StockLocationChanged.emit({ stockLocationId, name, address, was }, {})]);
    },
  }),

  'end stock location': on('end stock location', {
    load: location,
    decide(state, command) {
      if (state.location === undefined) return refuse('unknown stock location');
      if (state.location.endedAt !== null) return refuse('stock location ended');
      return accept([StockLocationEnded.emit({ stockLocationId: command.body.stockLocationId }, {})]);
    },
  }),

  'set stock categories': on('set stock categories', {
    load: () => ({ held: row(stockCategories, GROUP_ROW) }),
    decide(state, command) {
      const { categories } = command.body;
      if (categories.length === 0) return refuse('no stock categories');
      const twice = categories.find((category, i) => categories.findIndex((other) => other.category === category.category || nameKey(other.name) === nameKey(category.name)) !== i);
      if (twice !== undefined) return refuse('stock category named twice', { category: twice.category });
      const inUse = state.held?.inUse ?? [];
      const dropped = inUse.find((use) => !categories.some((category) => category.category === use.category));
      if (dropped !== undefined) return refuse('stock category in use', { category: dropped.category });
      const otherUnits = categories.find((category) => category.weighed && (inUse.find((use) => use.category === category.category)?.otherUnitCount ?? 0) > 0);
      if (otherUnits !== undefined) return refuse('weighed category holds other units', { category: otherUnits.category });
      return accept([StockCategoriesSet.emit({ categories }, {})]);
    },
  }),

  'add stock item': on('add stock item', {
    load: (command) => ({ atId: row(stockItems, recordIdOf(command.commandId)), code: row(stockItemCodes, codeKey(command.body.code)), categories: row(stockCategories, GROUP_ROW), name: nameRow('items', command.body.name), ...sourceRows('items', command.body.sourceIds) }),
    thenLoad: (state) => itemHolders(state),
    decide(state, command) {
      const { code, name, baseUnit, category, packSizes, lotTracked, sourceIds } = command.body;
      // The new item takes the command's id: one an import gave a record already is never written over.
      if (state.atId !== undefined) return refuse('stock item id taken');
      // A code is never given again, even once its item is off the list.
      if (state.code !== undefined) return refuse('stock item code taken', { code });
      const fault = itemFault(state.categories, { baseUnit, category, packSizes });
      if (fault !== undefined) return fault;
      if (nameTaken(state.nameHolder, name, undefined, holderOf(state.name))) return refuse('stock item name taken', { name });
      const taken = sourceIdTaken(state, sourceIds, undefined);
      if (taken !== undefined) return refuse('source id taken', taken);
      return accept([StockItemAdded.emit({ stockItemId: StockItemId.parse(recordIdOf(command.commandId)), code, name, baseUnit, category, packSizes, lotTracked, sourceIds }, {})]);
    },
  }),

  'change stock item': on('change stock item', {
    load: (command) => ({ ...item(command), moved: row(movedStockItems, GROUP_ROW), categories: row(stockCategories, GROUP_ROW), name: nameRow('items', command.body.name), ...sourceRows('items', givenIds(command.body.sourceIds)) }),
    thenLoad: (state) => itemHolders(state),
    decide(state, command) {
      const { stockItemId, name, baseUnit, category, packSizes, lotTracked } = command.body;
      const was = state.item;
      if (was === undefined) return refuse('unknown stock item');
      if (was.endedAt !== null) return refuse('stock item ended');
      const fault = itemFault(state.categories, { baseUnit, category, packSizes });
      if (fault !== undefined) return fault;
      if (baseUnit !== was.baseUnit && state.moved?.items[stockItemId] === true) return refuse('base unit in use', { baseUnit: was.baseUnit });
      if (oldPacksForNewUnit(was, baseUnit, packSizes)) return refuse('pack sizes needed for new unit', { baseUnit });
      if (nameTaken(state.nameHolder, name, stockItemId, holderOf(state.name))) return refuse('stock item name taken', { name });
      const taken = sourceIdTaken(state, givenIds(command.body.sourceIds), stockItemId);
      if (taken !== undefined) return refuse('source id taken', taken);
      const facts = { name, baseUnit, category, packSizes, lotTracked, sourceIds: changedIds(was.sourceIds, command.body.sourceIds) };
      if (sameItemFacts(facts, was)) return accept([]);
      return accept([StockItemChanged.emit({ stockItemId, ...facts, was: itemFactsOf(was) }, {})]);
    },
  }),

  'end stock item': on('end stock item', {
    load: item,
    decide(state, command) {
      if (state.item === undefined) return refuse('unknown stock item');
      if (state.item.endedAt !== null) return refuse('stock item ended');
      return accept([StockItemEnded.emit({ stockItemId: command.body.stockItemId, category: state.item.category, baseUnit: state.item.baseUnit }, {})]);
    },
  }),

  'add supplier': on('add supplier', {
    load: (command) => ({ atId: row(suppliers, recordIdOf(command.commandId)), code: row(supplierCodes, codeKey(command.body.code)), name: nameRow('suppliers', command.body.name), ...sourceRows('suppliers', command.body.sourceIds) }),
    thenLoad: (state) => supplierHolders(state),
    decide(state, command) {
      const { code, name, sourceIds } = command.body;
      // The new supplier takes the command's id: one an import gave a record already is never written over.
      if (state.atId !== undefined) return refuse('supplier id taken');
      // A code is never given again, even once its supplier is no longer used.
      if (state.code !== undefined) return refuse('supplier code taken', { code });
      if (nameTaken(state.nameHolder, name, undefined, holderOf(state.name))) return refuse('supplier name taken', { name });
      const taken = sourceIdTaken(state, sourceIds, undefined);
      if (taken !== undefined) return refuse('source id taken', taken);
      return accept([SupplierAdded.emit({ supplierId: SupplierId.parse(recordIdOf(command.commandId)), code, name, sourceIds }, {})]);
    },
  }),

  'change supplier': on('change supplier', {
    load: (command) => ({ ...supplier(command), name: nameRow('suppliers', command.body.name), ...sourceRows('suppliers', givenIds(command.body.sourceIds)) }),
    thenLoad: (state) => supplierHolders(state),
    decide(state, command) {
      const { supplierId, name } = command.body;
      const was = state.supplier;
      if (was === undefined) return refuse('unknown supplier');
      if (was.endedAt !== null) return refuse('supplier ended');
      if (nameTaken(state.nameHolder, name, supplierId, holderOf(state.name))) return refuse('supplier name taken', { name });
      const taken = sourceIdTaken(state, givenIds(command.body.sourceIds), supplierId);
      if (taken !== undefined) return refuse('source id taken', taken);
      const sourceIds = changedIds(was.sourceIds, command.body.sourceIds);
      if (sameSupplierFacts({ name, sourceIds }, was)) return accept([]);
      return accept([SupplierChanged.emit({ supplierId, name, sourceIds, was: { name: was.name, sourceIds: was.sourceIds } }, {})]);
    },
  }),

  'end supplier': on('end supplier', {
    load: supplier,
    decide(state, command) {
      if (state.supplier === undefined) return refuse('unknown supplier');
      if (state.supplier.endedAt !== null) return refuse('supplier ended');
      return accept([SupplierEnded.emit({ supplierId: command.body.supplierId }, {})]);
    },
  }),

  'import stock lists': on('import stock lists', {
    load: (command) => {
      const { sourceSystem, items, suppliers: supplierRows } = command.body;
      const spec: Record<string, ProjectionRowEntry<typeof stockItemCodes | typeof supplierCodes | typeof stockNames | SourceIdsIn<SourceSystem> | typeof stockCategories | typeof movedStockItems>> = { categories: row(stockCategories, GROUP_ROW), moved: row(movedStockItems, GROUP_ROW) };
      for (const cells of items) {
        if (cells.code !== null) spec[`items.code:${codeKey(cells.code.trim())}`] = row(stockItemCodes, codeKey(cells.code.trim()));
        if (cells.name !== null) spec[`items.name:${nameKey(cells.name)}`] = nameRow('items', cells.name);
        if (cells.sourceId !== null) spec[`items.source:${codeKey(cells.sourceId.trim())}`] = row(sourceIdsBySystem[sourceSystem], `items:${codeKey(cells.sourceId.trim())}`);
      }
      for (const cells of supplierRows) {
        if (cells.code !== null) spec[`suppliers.code:${codeKey(cells.code.trim())}`] = row(supplierCodes, codeKey(cells.code.trim()));
        if (cells.name !== null) spec[`suppliers.name:${nameKey(cells.name)}`] = nameRow('suppliers', cells.name);
        if (cells.sourceId !== null) spec[`suppliers.source:${codeKey(cells.sourceId.trim())}`] = row(sourceIdsBySystem[sourceSystem], `suppliers:${codeKey(cells.sourceId.trim())}`);
      }
      return spec;
    },
    thenLoad: (state) => {
      const spec: Record<string, ProjectionRowEntry<typeof stockItems | typeof suppliers>> = {};
      for (const [key, held] of Object.entries(state)) {
        if (held === undefined || !('list' in held || 'stockItemId' in held || 'supplierId' in held)) continue;
        const id = 'list' in held ? holderOf(held) : 'stockItemId' in held ? held.stockItemId : held.supplierId;
        if (id === undefined) continue;
        if (key.startsWith('items.')) spec[`item:${id}`] = row(stockItems, id);
        else spec[`supplier:${id}`] = row(suppliers, id);
      }
      return spec;
    },
    decide(state, command) {
      const body = command.body;
      if (body.items.every((cells) => Object.values(cells).every((cell) => cell === null)) && body.suppliers.every((cells) => Object.values(cells).every((cell) => cell === null))) return refuse('nothing to import');
      const loaded = state as Readonly<Record<string, unknown>>;
      const holders = <Row>(list: 'items' | 'suppliers', idOf: (held: unknown) => string | undefined, prefix: 'item' | 'supplier'): Holders<Row> => {
        const holder = (key: string) => {
          const id = idOf(loaded[`${list}.${key}`]);
          return id === undefined ? undefined : (loaded[`${prefix}:${id}`] as Row | undefined);
        };
        return { byCode: (key) => holder(`code:${key}`), byName: (key) => holder(`name:${key}`), bySourceId: (key) => holder(`source:${key}`) };
      };
      const idOf = (field: 'stockItemId' | 'supplierId') => (held: unknown) => (held !== null && typeof held === 'object' && field in held ? String((held as Record<string, unknown>)[field]) : undefined);
      const judged = judgeImport(body, {
        items: holders<ItemRow>('items', idOf('stockItemId'), 'item'),
        suppliers: holders<SupplierRow>('suppliers', idOf('supplierId'), 'supplier'),
        categories: categoriesOf(loaded.categories as RowOf<typeof stockCategories> | undefined),
        moved: (stockItemId) => (loaded.moved as { readonly items: Readonly<Record<string, true>> } | undefined)?.items[stockItemId] === true,
      });
      if ('refused' in judged) return rowsRefused(judged.refused);
      const { items, suppliers: supplierLanding, unchanged } = judged.lands;
      // A new item or supplier takes an id of its own from the command's: its place among the file's rows.
      const newId = (ordinal: number) => recordIdOf(command.commandId, 1 + ordinal);
      const itemEvents = items.map((landed, i) =>
        landed.kind === 'added'
          ? StockItemAdded.emit({ stockItemId: StockItemId.parse(newId(i)), code: landed.code, ...landed.facts }, {})
          : StockItemChanged.emit({ stockItemId: landed.was.stockItemId, ...landed.facts, was: itemFactsOf(landed.was) }, {}),
      );
      const supplierEvents = supplierLanding.map((landed, i) =>
        landed.kind === 'added'
          ? SupplierAdded.emit({ supplierId: SupplierId.parse(newId(MOST_IMPORT_ROWS + i)), code: landed.code, ...landed.facts }, {})
          : SupplierChanged.emit({ supplierId: landed.was.supplierId, ...landed.facts, was: { name: landed.was.name, sourceIds: landed.was.sourceIds } }, {}),
      );
      const record = StockListsImported.emit(
        {
          importHash: importHashOf(body),
          sourceSystem: body.sourceSystem,
          stockItemsAdded: itemEvents.flatMap((event) => (event.kind === 'stock item added' ? [event.payload.stockItemId] : [])),
          stockItemsChanged: itemEvents.flatMap((event) => (event.kind === 'stock item changed' ? [event.payload.stockItemId] : [])),
          suppliersAdded: supplierEvents.flatMap((event) => (event.kind === 'supplier added' ? [event.payload.supplierId] : [])),
          suppliersChanged: supplierEvents.flatMap((event) => (event.kind === 'supplier changed' ? [event.payload.supplierId] : [])),
          unchanged,
        },
        {},
      );
      return accept([...itemEvents, ...supplierEvents, record]);
    },
  }),
};
