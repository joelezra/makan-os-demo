/**
 * The domain surface's entry: what the domain shell registers (the fixed
 * export `feature`, read by its generated features.gen.ts) and the only
 * file another feature or another surface may import, with values.ts
 * (dependency-cruiser R01). A later area that reads the set-up records
 * exports what it reads from here, in its own PR; the movements (#128) name
 * a stock item and a supplier by these ids.
 */
export { manifest as feature } from './manifest.ts';
export { AddOutletStockLocation, AddStockItem, AddSupplier, AddWarehouse, BaseUnit, LocationAddress, LocationName, StockItemEnded, StockItemId, StockItemName, StockLocationEnded, SupplierEnded, SupplierId, stockLocations, suppliers } from './setup.ts';
export { BaseUnits, BaseUnitsGiven, CalendarDate, CostSen, Keyed, LineNumber, ListPage, PackGiven, numbered } from './movement.ts';
export { itemOf, itemRows, keyedOf, lineFault, locationFault } from './movement-decide.ts';
export { RecordOpeningBalance, SupplierDeliveryRecorded, stockOnHand } from './stock-in.ts';
export { OutletSalesRecorded, RecordOutletSales, Sold, soldQuantities } from './sales.ts';
export { SetRecipe } from './recipe.ts';
