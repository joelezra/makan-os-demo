/**
 * The domain surface's entry: what the domain shell registers (the fixed
 * export `feature`) and the only file another feature or surface may import,
 * with values.ts (dependency-cruiser R01).
 */
export { manifest as feature } from './manifest.ts';
export { ItemName, ItemPrice, ListingPrice, MarkItemAvailable, MarkItemSoldOut, OptionGroupId, OptionId, OptionName, SenAmount, SetCabinetPlace, SetMenuItemLook } from './commands.ts';
export { baseTariffs, itemCosts, menuItems, optionGroups, orderingSiteMenu, soldOutItems } from './projections.ts';
export { CabinetPlaceSet, ItemCostSet, ItemImageSet, ItemMarkedAvailable, ItemMarkedSoldOut, ListingRemoved, ListingSet, MenuItemLookSet, OptionGroupSet, PriceOrTariffChanged } from './events.ts';
