import { recipe, type RecipeStep } from '@makan/cli/kit';
import { feature as org } from '../../organisation/domain/index.ts';

/**
 * The recipes that prove the set-up journeys of WMS (fnb-pos docs/spec/mvp.md,
 * Journeys; docs/spec/wms.md 2.2, 2.3, 2.7): wms.stock-items, wms.suppliers
 * and wms.import-items. Each holds the journey's promise and its refusals in
 * plain words: a zero or an unknown value is refused, a duplicate is refused,
 * and an import is all or nothing, matched by code, so the same file twice
 * changes nothing. "On a WMS page" is proven by each journey's browser test
 * (features/wms/e2e, tagged with the journey). "Stays on past records / past
 * deliveries" is held here as an ended item or supplier staying listed; the
 * movement tasks (#128 receiving, #130 transfers, #131 waste and counts) add
 * the records that name them. wms.stock-locations moved to board task #368
 * with the warehouse (decision D-034); outlet stock locations are driven here
 * by a recipe that proves no journey.
 */
/** Kampong Mala with its TRX outlet, the outlet's id captured as outletId; the lines are the organisation's, its name read from its entry (F04). */
const trxSteps: readonly RecipeStep[] = [
  { line: `${org.name} set-brand --name KampongMala`, expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: `${org.name} set-outlet --brand-id {brandId} --name TRX --reporting-hour 4`, expect: 'accepted', capture: { outletId: 'events.0.payload.outletId' } },
];

/**
 * Outlet stock locations prove no journey: wms.stock-locations needs the
 * warehouse half too, which moved with its recipe to board task #368, after
 * the organisation's legal entities (#76; decision D-034). This recipe keeps
 * every outlet location command driven and its refusals said in plain words.
 */
const outletStockLocations = recipe("the owner sets up each outlet's stock location; a second one for the outlet, a name taken, and an unknown outlet are refused in plain words; an ended location stays listed and its outlet may be given a new one", {
  intent:
    "The owner adds TRX's stock location, which points at the outlet and takes its trading mode from it (its company too, once outlets name their legal entity, board task #76); the list shows it. A second stock location for TRX is refused (one per outlet), a name already taken is refused whatever its case and spacing, and an outlet the group does not have is refused. The owner renames it, then ends it: it stays on the list, and changing or ending it again is refused. Its old name is free again once the location is renamed, and an ended location's name may be given to another, as an ERP frees an inactive record's name and never its code. TRX, its location ended, is given a new one (decision D-050); the ended one stays listed.",
  steps: [
    ...trxSteps,
    { line: `${org.name} set-outlet --brand-id {brandId} --name Pavilion --reporting-hour 4`, expect: 'accepted', capture: { pavilionId: 'events.0.payload.outletId' } },
    { line: 'wms add-outlet-stock-location --outlet-id {outletId} --name "KM TRX" --address "TRX, Kuala Lumpur"', expect: 'accepted', events: ['stock location added'], capture: { trxLocationId: 'events.0.payload.stockLocationId' } },
    { line: 'wms show stock-locations', expect: 'rows', row: { stockLocationId: '{trxLocationId}', name: 'KM TRX', address: 'TRX, Kuala Lumpur', place: { kind: 'outlet', outletId: '{outletId}' }, endedAt: null } },
    { line: 'wms show outlet-stock-locations --outlet-id {outletId}', expect: 'rows', row: { outletId: '{outletId}', stockLocationId: '{trxLocationId}' } },
    { line: 'wms add-outlet-stock-location --outlet-id {outletId} --name "KM TRX back room" --address "TRX, Kuala Lumpur"', expect: { refused: 'outlet has a stock location' } },
    { line: 'wms add-outlet-stock-location --outlet-id {pavilionId} --name "km  trx" --address "Pavilion, Kuala Lumpur"', expect: { refused: 'stock location name taken', detail: { name: 'km  trx' } } },
    { line: 'wms add-outlet-stock-location --outlet-id 0192a1b2-0000-7000-8000-00000000dead --name "Nowhere" --address "Nowhere"', expect: { refused: 'unknown outlet' } },
    { line: 'wms change-stock-location --stock-location-id {trxLocationId} --name "KM TRX store" --address "Lot 3, TRX, Kuala Lumpur"', expect: 'accepted', events: ['stock location changed'] },
    { line: 'wms show stock-locations --stock-location-id {trxLocationId}', expect: 'rows', row: { name: 'KM TRX store', address: 'Lot 3, TRX, Kuala Lumpur' } },
    { line: 'wms add-outlet-stock-location --outlet-id {pavilionId} --name "KM TRX" --address "Pavilion, Kuala Lumpur"', expect: 'accepted', events: ['stock location added'], capture: { pavilionLocationId: 'events.0.payload.stockLocationId' } },
    { line: 'wms end-stock-location --stock-location-id {trxLocationId}', expect: 'accepted', events: ['stock location ended'] },
    { line: 'wms show stock-locations --stock-location-id {trxLocationId}', expect: 'rows', row: { stockLocationId: '{trxLocationId}', name: 'KM TRX store' } },
    { line: 'wms show stock-locations --stock-location-id {trxLocationId}', expect: 'rows', noRow: { endedAt: null } },
    { line: 'wms end-stock-location --stock-location-id {trxLocationId}', expect: { refused: 'stock location ended' } },
    { line: 'wms change-stock-location --stock-location-id {trxLocationId} --name "KM TRX old" --address "TRX, Kuala Lumpur"', expect: { refused: 'stock location ended' } },
    { line: 'wms change-stock-location --stock-location-id {pavilionLocationId} --name "KM TRX store" --address "Pavilion, Kuala Lumpur"', expect: 'accepted', events: ['stock location changed'] },
    { line: 'wms add-outlet-stock-location --outlet-id {outletId} --name "KM TRX new store" --address "Lot 5, TRX, Kuala Lumpur"', expect: 'accepted', events: ['stock location added'], capture: { trxAgainId: 'events.0.payload.stockLocationId' } },
    { line: 'wms show outlet-stock-locations --outlet-id {outletId}', expect: 'rows', row: { outletId: '{outletId}', stockLocationId: '{trxAgainId}' } },
    { line: 'wms show stock-locations --stock-location-id {trxLocationId}', expect: 'rows', row: { stockLocationId: '{trxLocationId}', name: 'KM TRX store' } },
  ],
});

const kmLegalEntity = {
  registeredName: 'KM Demo Sdn. Bhd.',
  ssmNumber: '202601000123',
  oldSsmNumber: '1478758-K',
  tin: 'C1000000000',
  sst: null,
  msicCode: '56101',
  businessActivity: 'Restaurant',
  address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
  contactNumber: '+60123450100',
};

const stockLocationsSetUp = recipe("the owner sets up the group's stock locations, a warehouse naming the legal entity that owns its stock and each outlet's, each with its name and address; a name taken and an unknown legal entity are refused in plain words; a warehouse no longer used stays listed", {
  intent:
    "Kampong Mala's warehouse in Shah Alam joins with its name, its address and the legal entity that owns its stock; TRX's stock location joins beside it, pointing at its outlet, and the list shows both. The warehouse is no outlet's, so no outlet's stock location is it. A test warehouse, for rehearsing, is marked test for good. A warehouse given a name another stock location bears, the TRX outlet's whatever its case and spacing, is refused, and so is one naming a legal entity the group does not have. The owner renames the warehouse, then stops using it: it stays on the list for its past records.",
  files: { 'km-legal-entity.json': JSON.stringify(kmLegalEntity) },
  steps: [
    ...trxSteps,
    { line: `${org.name} set-legal-entity --from km-legal-entity.json`, expect: 'accepted', capture: { legalEntityId: 'events.0.payload.legalEntityId' } },
    { line: `wms add-warehouse --legal-entity-id {legalEntityId} --name "KM warehouse" --address "Lot 12, Jalan Utas 15/7, Shah Alam"`, expect: 'accepted', events: ['stock location added'], capture: { warehouseId: 'events.0.payload.stockLocationId' } },
    { line: 'wms add-outlet-stock-location --outlet-id {outletId} --name "KM TRX" --address "TRX, Kuala Lumpur"', expect: 'accepted', events: ['stock location added'], capture: { trxLocationId: 'events.0.payload.stockLocationId' } },
    { line: 'wms show stock-locations', expect: 'rows', row: { stockLocationId: '{warehouseId}', name: 'KM warehouse', address: 'Lot 12, Jalan Utas 15/7, Shah Alam', place: { kind: 'warehouse', legalEntityId: '{legalEntityId}' }, endedAt: null } },
    { line: 'wms show stock-locations', expect: 'rows', row: { stockLocationId: '{trxLocationId}', name: 'KM TRX', place: { kind: 'outlet', outletId: '{outletId}' }, endedAt: null } },
    { line: 'wms show outlet-stock-locations', expect: 'rows', noRow: { stockLocationId: '{warehouseId}' } },
    { line: `wms add-warehouse --legal-entity-id {legalEntityId} --name "KM test warehouse" --address "Lot 14, Jalan Utas 15/7, Shah Alam" --trading test`, expect: 'accepted', events: ['stock location added'], capture: { testWarehouseId: 'events.0.payload.stockLocationId' } },
    { line: 'wms show stock-locations --stock-location-id {testWarehouseId}', expect: 'rows', row: { place: { kind: 'warehouse', legalEntityId: '{legalEntityId}', trading: 'test' } } },
    { line: `wms add-warehouse --legal-entity-id {legalEntityId} --name "km  trx" --address "Lot 16, Jalan Utas 15/7, Shah Alam"`, expect: { refused: 'stock location name taken', detail: { name: 'km  trx' } } },
    { line: 'wms add-warehouse --legal-entity-id 0192a1b2-0000-7000-8000-00000000dead --name "KM cold room" --address "Lot 18, Jalan Utas 15/7, Shah Alam"', expect: { refused: 'unknown legal entity' } },
    { line: 'wms change-stock-location --stock-location-id {warehouseId} --name "KM central warehouse" --address "Lot 12, Jalan Utas 15/7, Shah Alam"', expect: 'accepted', events: ['stock location changed'] },
    { line: 'wms end-stock-location --stock-location-id {warehouseId}', expect: 'accepted', events: ['stock location ended'] },
    { line: 'wms show stock-locations --stock-location-id {warehouseId}', expect: 'rows', row: { stockLocationId: '{warehouseId}', name: 'KM central warehouse', place: { kind: 'warehouse', legalEntityId: '{legalEntityId}' } } },
    { line: 'wms show stock-locations --stock-location-id {warehouseId}', expect: 'rows', noRow: { endedAt: null } },
  ],
});

/** Stock items as `add stock item --from` reads them. Sample data the client replaces. */
const itemFiles = {
  'beef.json': JSON.stringify({ code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: true, sourceIds: { autocount: 'BEEF-SL' } }),
  'beef-trays.json': JSON.stringify({ name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }, { name: 'tray', baseUnits: 500 }], lotTracked: true, sourceIds: { autocount: 'BEEF-SL' } }),
  'soya.json': JSON.stringify({ code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 24 }] }),
  'soya-renamed.json': JSON.stringify({ name: 'Canned soya drink, 250 ml', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 24 }], lotTracked: false, sourceIds: {} }),
  'zero-pack.json': JSON.stringify({ code: '120', name: 'Fish balls', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 0 }] }),
  'pack-twice.json': JSON.stringify({ code: '120', name: 'Fish balls', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 5_000 }, { name: 'carton', baseUnits: 6_000 }] }),
  'unknown-category.json': JSON.stringify({ code: '120', name: 'Fish balls', baseUnit: 'gram', category: 'frozen', packSizes: [] }),
  'counter-pieces.json': JSON.stringify({ code: '120', name: 'Fish balls', baseUnit: 'piece', category: 'self-serve-counter', packSizes: [] }),
  'beef-again.json': JSON.stringify({ code: '121', name: 'BEEF  slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [] }),
  'code-taken.json': JSON.stringify({ code: '122', name: 'Lamb slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [], sourceIds: { autocount: 'BEEF-SL' } }),
  'item-code-taken.json': JSON.stringify({ code: '119', name: 'Lamb slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [] }),
  'item-code-case.json': JSON.stringify({ code: 's1', name: 'Soya milk', baseUnit: 'millilitre', category: 'drinks-and-add-ons', packSizes: [] }),
  'soya-ml-old-packs.json': JSON.stringify({ name: 'Canned soya drink', baseUnit: 'millilitre', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 24 }], lotTracked: false, sourceIds: {} }),
  'categories-drop-counter.json': JSON.stringify({ categories: [{ category: 'drinks-and-add-ons', name: 'Drinks and add-ons', weighed: false }, { category: 'other', name: 'Other', weighed: false }] }),
  'categories-drop-drinks.json': JSON.stringify({ categories: [{ category: 'self-serve-counter', name: 'Self-serve counter', weighed: true }, { category: 'other', name: 'Other', weighed: false }] }),
  'categories-frozen.json': JSON.stringify({
    categories: [
      { category: 'self-serve-counter', name: 'Self-serve counter', weighed: true },
      { category: 'soup-base', name: 'Soup base', weighed: false },
      { category: 'drinks-and-add-ons', name: 'Drinks and add-ons', weighed: false },
      { category: 'frozen', name: 'Frozen', weighed: false },
      { category: 'other', name: 'Other', weighed: false },
    ],
  }),
};

const stockItemsSetUp = recipe('the owner adds stock items with their item code, base unit, stock category and pack sizes; a pack of zero, an unknown stock category, an item code, name or source id taken, or a new unit with the old packs are refused in plain words; an item taken off the list stays listed', {
  journey: 'wms.stock-items',
  intent:
    'Beef slices (item code 119, as on the menu) are held in grams in the self-serve counter category, a carton being 10,000 g; canned soya drink (S1) in pieces, a carton being 24. A pack size of zero, a pack named twice, a stock category not on the list, a self-serve counter item not held in grams, an item code another item holds (whatever its case: s1 is S1), a name already taken (whatever its case and spacing) and a source id another item holds in the same system (its stock item code in AutoCount) are each refused. The owner adds a tray to the beef; moving the soya drink to millilitres while keeping its 24-piece carton is refused, since a pack counts base units; the owner takes the soya drink off the list (it stays listed, and changing it is refused), cannot drop the self-serve counter category the beef names, nor the drinks category, which the soya drink off the list still names so its records keep it, and adds a frozen category, after which the item that named it is accepted.',
  files: itemFiles,
  steps: [
    { line: 'wms add-stock-item --from beef.json', expect: 'accepted', events: ['stock item added'], capture: { beefId: 'events.0.payload.stockItemId' } },
    { line: 'wms add-stock-item --from soya.json', expect: 'accepted', events: ['stock item added'], capture: { soyaId: 'events.0.payload.stockItemId' } },
    { line: 'wms show stock-items', expect: 'rows', row: { stockItemId: '{beefId}', code: '119', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: true, sourceIds: { autocount: 'BEEF-SL' }, endedAt: null } },
    { line: 'wms show stock-items', expect: 'rows', row: { stockItemId: '{soyaId}', code: 'S1', baseUnit: 'piece', lotTracked: false, sourceIds: {} } },
    { line: 'wms add-stock-item --from zero-pack.json', expect: { refused: 'pack size of zero', detail: { pack: 'carton' } } },
    { line: 'wms add-stock-item --from pack-twice.json', expect: { refused: 'pack named twice', detail: { pack: 'carton' } } },
    { line: 'wms add-stock-item --from unknown-category.json', expect: { refused: 'unknown stock category', detail: { category: 'frozen' } } },
    { line: 'wms add-stock-item --from counter-pieces.json', expect: { refused: 'weighed category takes grams' } },
    { line: 'wms add-stock-item --from item-code-taken.json', expect: { refused: 'stock item code taken', detail: { code: '119' } } },
    { line: 'wms add-stock-item --from item-code-case.json', expect: { refused: 'stock item code taken', detail: { code: 's1' } } },
    { line: 'wms add-stock-item --from beef-again.json', expect: { refused: 'stock item name taken' } },
    { line: 'wms add-stock-item --from code-taken.json', expect: { refused: 'source id taken', detail: { 'sourceId.system': 'autocount', 'sourceId.id': 'BEEF-SL' } } },
    { line: 'wms change-stock-item --from beef-trays.json --stock-item-id {beefId}', expect: 'accepted', events: ['stock item changed'] },
    { line: 'wms show stock-items --stock-item-id {beefId}', expect: 'rows', row: { baseUnit: 'gram', packSizes: [{ name: 'carton', baseUnits: 10_000 }, { name: 'tray', baseUnits: 500 }] } },
    { line: 'wms change-stock-item --from soya-ml-old-packs.json --stock-item-id {soyaId}', expect: { refused: 'pack sizes needed for new unit' } },
    { line: 'wms end-stock-item --stock-item-id {soyaId}', expect: 'accepted', events: ['stock item ended'] },
    { line: 'wms show stock-items --stock-item-id {soyaId}', expect: 'rows', row: { stockItemId: '{soyaId}', name: 'Canned soya drink' } },
    { line: 'wms end-stock-item --stock-item-id {soyaId}', expect: { refused: 'stock item ended' } },
    { line: 'wms change-stock-item --from soya-renamed.json --stock-item-id {soyaId}', expect: { refused: 'stock item ended' } },
    { line: 'wms set-stock-categories --from categories-drop-counter.json', expect: { refused: 'stock category in use', detail: { category: 'self-serve-counter' } } },
    { line: 'wms set-stock-categories --from categories-drop-drinks.json', expect: { refused: 'stock category in use', detail: { category: 'drinks-and-add-ons' } } },
    { line: 'wms set-stock-categories --from categories-frozen.json', expect: 'accepted', events: ['stock categories set'] },
    { line: 'wms add-stock-item --from unknown-category.json', expect: 'accepted', events: ['stock item added'] },
  ],
});

const suppliersSetUp = recipe('the owner adds suppliers with their supplier code, with or without a source id; a supplier code, name or source id taken is refused in plain words; a supplier no longer used stays listed', {
  journey: 'wms.suppliers',
  intent:
    "Ah Seng Meat Supply joins with its supplier code AS01 and its source id, its creditor account 400-A001 in AutoCount; Fresh Greens (FG01) with no source id. A supplier code already taken (whatever its case: as01 is AS01), a name already taken (whatever its case) and a source id another supplier holds in the same system are refused. The owner gives Fresh Greens its source id, then renames it without naming the source id, which is kept (decision D-050), then stops using Ah Seng: it stays on the list for past deliveries, and changing or ending it again is refused.",
  files: {
    'source-400-A001.json': JSON.stringify({ sourceIds: { autocount: '400-A001' } }),
    'source-400-F001.json': JSON.stringify({ sourceIds: { autocount: '400-F001' } }),
  },
  steps: [
    { line: 'wms add-supplier --code AS01 --name "Ah Seng Meat Supply" --from source-400-A001.json', expect: 'accepted', events: ['supplier added'], capture: { ahSengId: 'events.0.payload.supplierId' } },
    { line: 'wms add-supplier --code FG01 --name "Fresh Greens"', expect: 'accepted', events: ['supplier added'], capture: { greensId: 'events.0.payload.supplierId' } },
    { line: 'wms show suppliers', expect: 'rows', row: { supplierId: '{ahSengId}', code: 'AS01', name: 'Ah Seng Meat Supply', sourceIds: { autocount: '400-A001' }, endedAt: null } },
    { line: 'wms show suppliers', expect: 'rows', row: { supplierId: '{greensId}', code: 'FG01', sourceIds: {} } },
    { line: 'wms show supplier-codes --code-key as01', expect: 'rows', row: { codeKey: 'as01', code: 'AS01', supplierId: '{ahSengId}' } },
    { line: 'wms add-supplier --code as01 --name "Kedai Ikan"', expect: { refused: 'supplier code taken', detail: { code: 'as01' } } },
    { line: 'wms add-supplier --code AS02 --name "ah seng meat supply"', expect: { refused: 'supplier name taken' } },
    { line: 'wms add-supplier --code KI01 --name "Kedai Ikan" --from source-400-A001.json', expect: { refused: 'source id taken', detail: { 'sourceId.system': 'autocount', 'sourceId.id': '400-A001' } } },
    { line: 'wms change-supplier --supplier-id {greensId} --name "Fresh Greens" --from source-400-F001.json', expect: 'accepted', events: ['supplier changed'] },
    { line: 'wms change-supplier --supplier-id {greensId} --name "Fresh Greens Sdn Bhd"', expect: 'accepted', events: ['supplier changed'] },
    { line: 'wms show suppliers --supplier-id {greensId}', expect: 'rows', row: { code: 'FG01', name: 'Fresh Greens Sdn Bhd', sourceIds: { autocount: '400-F001' } } },
    { line: 'wms end-supplier --supplier-id {ahSengId}', expect: 'accepted', events: ['supplier ended'] },
    { line: 'wms show suppliers --supplier-id {ahSengId}', expect: 'rows', row: { supplierId: '{ahSengId}', name: 'Ah Seng Meat Supply' } },
    { line: 'wms end-supplier --supplier-id {ahSengId}', expect: { refused: 'supplier ended' } },
    { line: 'wms change-supplier --supplier-id {ahSengId} --name "Ah Seng" --from source-400-A001.json', expect: { refused: 'supplier ended' } },
  ],
});

/**
 * Import files as `import stock lists --from` reads them: each cell as keyed,
 * a blank cell left out. Each list is a sheet with its header on line 1, so
 * its first row is line 2. The bad file holds a good row (pork belly) among
 * bad ones, so pork belly landing alone would show the import was not all or
 * nothing.
 */
const longSupplierName = 'Kedai Runcit Ah Chong Sdn Bhd, '.repeat(4) + 'Klang';

const importFiles = {
  'lists-bad.json': JSON.stringify({
    sourceSystem: 'autocount',
    items: [
      { code: '130', name: 'Pork belly', baseUnit: 'gram', category: 'self-serve-counter', packSizes: 'carton = 10000' },
      {},
      { code: '131', name: 'Chicken wings', baseUnit: 'kilo', category: 'self-serve-counter' },
      { code: '132', name: 'Fish balls', baseUnit: 'gram', category: 'self-serve-counter', packSizes: 'carton = 0' },
      { code: '130', name: 'Pork belly, skin on', baseUnit: 'gram', category: 'self-serve-counter' },
      { code: '133', name: 'Tofu skin', baseUnit: 'gram', category: 'frozen' },
      { name: 'Lotus root', baseUnit: 'gram', category: 'self-serve-counter' },
      { code: '134', baseUnit: 'gram', category: 'self-serve-counter' },
      { code: '135', name: 'pork  BELLY', baseUnit: 'gram', category: 'self-serve-counter' },
    ],
    suppliers: [
      { code: 'AS01', name: 'Ah Seng Meat Supply', sourceId: '400-A001' },
      { code: 'AS01', name: 'Kedai Ikan' },
      { name: 'Fresh Greens' },
      { code: 'KI01', name: 'Kedai Ikan Segar', sourceId: '400-A001' },
      { code: 'KR01', name: longSupplierName },
    ],
  }),
  'lists.json': JSON.stringify({
    sourceSystem: 'autocount',
    items: [
      { code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: 'carton = 10000; tray = 500', lotTracked: 'yes', sourceId: 'BEEF-SL' },
      {},
      { code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'Drinks and add-ons', packSizes: 'carton = 24' },
    ],
    suppliers: [{ code: 'AS01', name: 'Ah Seng Meat Supply', sourceId: '400-A001' }],
  }),
  'lists-fixed-names.json': JSON.stringify({
    sourceSystem: 'autocount',
    items: [{ code: 119, name: 'Beef slices, thin', baseUnit: '', packSizes: '' }],
    suppliers: [{ code: 'as01', name: 'Ah Seng Meat Supply Sdn Bhd' }],
  }),
  'lists-storentrack.json': JSON.stringify({
    sourceSystem: 'storentrack',
    items: [{ code: '119', sourceId: 'NG/FB-P0014' }],
    suppliers: [],
  }),
  'lists-new-unit.json': JSON.stringify({
    sourceSystem: 'autocount',
    items: [{ code: 'S1', baseUnit: 'millilitre' }],
    suppliers: [],
  }),
  'lists-ended.json': JSON.stringify({
    sourceSystem: 'autocount',
    items: [{ code: 'S1', name: 'Canned soya drink' }],
    suppliers: [],
  }),
  'lists-ended-supplier.json': JSON.stringify({
    sourceSystem: 'autocount',
    items: [],
    suppliers: [{ code: 'FG01', name: 'Fresh Greens' }, { code: 'as01', name: 'Ah Seng Meat Supply' }],
  }),
};

const importStockLists = recipe('our ops import stock items and suppliers from one file, matched by item code and supplier code: every failing row is listed with its reason and nothing lands; a blank cell leaves a field as it is; the same file again changes nothing', {
  journey: 'wms.import-items',
  intent:
    "Only our ops import: the owner is not allowed. The first file has a spacer line under its first row (skipped, never refused, yet counted in the lines below it), an unknown unit, a pack of zero, an item code twice, a stock category not on the list, a row with no item code, a new item with no name, an item name twice (whatever its case and spacing), a supplier code twice, a supplier with no code, a source id twice (a creditor account in AutoCount) and a supplier name longer than its field: it is refused whole, each failing row given with its list, its line in the sheet (the header is line 1), its code, its reason and the cell that broke the rule, and its one good row (pork belly) does not land, so the owner adds pork belly by hand. The fixed file lands: its items and suppliers are listed, a stock category named by its name or its key alike. The same file again lands and changes nothing: each row matches its code, and its spacer line is not counted as left as it was. A file that renames item 119 (its code written as the number 119, read as text) and supplier as01 (AS01, case aside) by their codes, every other cell blank, changes only their names: the list keeps one beef item with its unit, packs and source id as they were, never a second one. A Store N Track file giving beef its id there (with a slash, NG/FB-P0014) adds that id beside its AutoCount one, which stays (decision D-041). A row moving the soya drink to millilitres with its pack sizes blank is refused, since its 24-piece carton would not hold millilitres. Once the soya drink is off the list, a row naming it is refused; once Ah Seng is no longer used, a file naming it (as01, case aside) is refused at its line and its other supplier, Fresh Greens, does not land.",
  files: { ...importFiles, 'pork.json': JSON.stringify({ code: '130', name: 'Pork belly', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [] }) },
  steps: [
    { line: 'wms import-stock-lists --from lists.json', expect: 'not allowed' },
    {
      line: 'wms import-stock-lists --from lists-bad.json --as system:ops',
      expect: {
        refused: 'rows refused',
        detail: {
          'items.3.code': undefined,
          'items.3.reason': undefined,
          'items.4.code': '131',
          'items.4.reason': 'unknown base unit',
          'items.4.value': 'kilo',
          'items.5.reason': 'pack size of zero',
          'items.5.value': 'carton = 0',
          'items.6.code': '130',
          'items.6.reason': 'code twice',
          'items.7.reason': 'unknown stock category',
          'items.7.value': 'frozen',
          'items.8.reason': 'no code',
          'items.9.code': '134',
          'items.9.reason': 'no name',
          'items.10.code': '135',
          'items.10.reason': 'name twice',
          'suppliers.3.code': 'AS01',
          'suppliers.3.reason': 'code twice',
          'suppliers.4.reason': 'no code',
          'suppliers.5.code': 'KI01',
          'suppliers.5.reason': 'source id twice',
          'suppliers.5.value': '400-A001',
          'suppliers.6.code': 'KR01',
          'suppliers.6.reason': 'unreadable name',
          'suppliers.6.value': longSupplierName,
        },
      },
    },
    { line: 'wms add-stock-item --from pork.json', expect: 'accepted', events: ['stock item added'] },
    { line: 'wms import-stock-lists --from lists.json --as system:ops', expect: 'accepted', events: ['stock item added', 'stock item added', 'supplier added', 'stock lists imported'], capture: { beefId: 'events.0.payload.stockItemId', soyaId: 'events.1.payload.stockItemId', ahSengId: 'events.2.payload.supplierId' } },
    { line: 'wms show stock-items', expect: 'rows', row: { code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 24 }], lotTracked: false } },
    { line: 'wms show stock-items --stock-item-id {beefId}', expect: 'rows', row: { code: '119', lotTracked: true } },
    { line: 'wms show suppliers', expect: 'rows', row: { supplierId: '{ahSengId}', code: 'AS01', name: 'Ah Seng Meat Supply', sourceIds: { autocount: '400-A001' } } },
    { line: 'wms import-stock-lists --from lists.json --as system:ops', expect: 'accepted', events: ['stock lists imported'] },
    { line: 'wms show stock-list-imports', expect: 'rows', row: { sourceSystem: 'autocount', stockItemsAdded: 0, stockItemsChanged: 0, suppliersAdded: 0, suppliersChanged: 0, unchanged: 3 } },
    { line: 'wms import-stock-lists --from lists-fixed-names.json --as system:ops', expect: 'accepted', events: ['stock item changed', 'supplier changed', 'stock lists imported'] },
    { line: 'wms show stock-item-codes --code-key 119', expect: 'rows', row: { codeKey: '119', code: '119' } },
    { line: 'wms show stock-items --stock-item-id {beefId}', expect: 'rows', row: { code: '119', name: 'Beef slices, thin', baseUnit: 'gram', packSizes: [{ name: 'carton', baseUnits: 10_000 }, { name: 'tray', baseUnits: 500 }], sourceIds: { autocount: 'BEEF-SL' } } },
    { line: 'wms show suppliers --supplier-id {ahSengId}', expect: 'rows', row: { code: 'AS01', name: 'Ah Seng Meat Supply Sdn Bhd', sourceIds: { autocount: '400-A001' } } },
    { line: 'wms import-stock-lists --from lists-storentrack.json --as system:ops', expect: 'accepted', events: ['stock item changed', 'stock lists imported'] },
    { line: 'wms show stock-list-imports', expect: 'rows', row: { sourceSystem: 'storentrack', stockItemsChanged: 1, unchanged: 0 } },
    { line: 'wms show stock-items --stock-item-id {beefId}', expect: 'rows', row: { code: '119', name: 'Beef slices, thin', sourceIds: { autocount: 'BEEF-SL', storentrack: 'NG/FB-P0014' } } },
    { line: 'wms import-stock-lists --from lists-new-unit.json --as system:ops', expect: { refused: 'rows refused', detail: { 'items.2.code': 'S1', 'items.2.reason': 'pack sizes needed for new unit' } } },
    { line: 'wms end-stock-item --stock-item-id {soyaId}', expect: 'accepted', events: ['stock item ended'] },
    { line: 'wms import-stock-lists --from lists-ended.json --as system:ops', expect: { refused: 'rows refused', detail: { 'items.2.code': 'S1', 'items.2.reason': 'stock item ended' } } },
    { line: 'wms end-supplier --supplier-id {ahSengId}', expect: 'accepted', events: ['supplier ended'] },
    { line: 'wms import-stock-lists --from lists-ended-supplier.json --as system:ops', expect: { refused: 'rows refused', detail: { 'suppliers.2.code': undefined, 'suppliers.3.code': 'as01', 'suppliers.3.reason': 'supplier ended' } } },
    { line: 'wms show suppliers', expect: 'rows', noRow: { code: 'FG01' } },
  ],
});

export const setUpRecipes = [outletStockLocations, stockLocationsSetUp, stockItemsSetUp, suppliersSetUp, importStockLists] as const;
