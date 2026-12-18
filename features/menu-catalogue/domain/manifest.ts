import { declareFeature, defineFeature, down } from '@makan/contracts';
import { mediaStore } from '../../../seams/media-store/port/index.ts';
import { CategoryLocalNamesSet, ItemCreated, ItemDeactivated, ItemLocalNamesSet, ItemUpdated } from '../../menu-item-list/domain/index.ts';
import { MarkItemAvailable, MarkItemSoldOut, RemoveListing, SetCabinetPlace, SetItemCost, SetItemImage, SetListing, SetMenuItemLook, SetOptionGroup, commands } from './commands.ts';
import { decider } from './decider.ts';
import { CabinetPlaceSet, ItemCostSet, ItemImageSet, ItemMarkedAvailable, ItemMarkedSoldOut, ListingRemoved, ListingSet, MenuItemLookSet, OptionGroupSet, PriceOrTariffChanged, events } from './events.ts';
import { projections } from './projections.ts';
import { MEDIA_SLOTS } from './values.ts';

export const declared = declareFeature(commands, events)({
  name: 'menu-catalogue',
  pillar: 'POS',
  intent: "The group's menu, the selling side of the menu item list: each item with its cost, listed in the menu sections (bases weighed at a tariff per 100 g, ingredients by the portion or the piece, spice levels, add-ons and drinks) with their prices, order sources and option groups, its picture and look, an ingredient's tray place in the ordering site's cabinets, where it is sold out, and the public menu the ordering site shows, with no cost.",
  commands: {
    'set item cost': { command: SetItemCost, emits: ['item cost set'], refuses: ['unknown item'] },
    'set listing': { command: SetListing, emits: ['price or tariff changed', 'listing set'], refuses: ['unknown item', ItemDeactivated.kind, 'spice not set', 'tariff not whole per 50 g', 'unknown listing', 'section is fixed', 'stations sell one listing', 'unknown option group'] },
    'remove listing': { command: RemoveListing, emits: ['listing removed'], refuses: ['unknown item', ItemDeactivated.kind, 'unknown listing', 'section is fixed'] },
    'set option group': { command: SetOptionGroup, emits: ['option group set'], refuses: ['unknown option group', 'unknown option', 'unknown item'] },
    'set item image': { command: SetItemImage, emits: ['item image set'], refuses: ['unknown item', ItemDeactivated.kind] },
    'set menu item look': { command: SetMenuItemLook, emits: ['menu item look set'], refuses: ['unknown item', ItemDeactivated.kind] },
    'set cabinet place': { command: SetCabinetPlace, emits: ['cabinet place set'], refuses: ['unknown item', ItemDeactivated.kind, 'unknown listing', 'not an ingredient listing'] },
    'mark item sold out': { command: MarkItemSoldOut, emits: ['item marked sold out'], refuses: ['unknown outlet', 'not a kds of the outlet', 'unknown item', ItemDeactivated.kind, 'unknown listing', 'spice never sells out'] },
    'mark item available': { command: MarkItemAvailable, emits: ['item marked available'], refuses: ['unknown outlet', 'not a kds of the outlet', 'unknown item'] },
  },
  events: {
    'price or tariff changed': PriceOrTariffChanged,
    'item image set': ItemImageSet,
    'item marked sold out': ItemMarkedSoldOut,
    'item marked available': ItemMarkedAvailable,
    'item cost set': ItemCostSet,
    'listing set': ListingSet,
    'listing removed': ListingRemoved,
    'option group set': OptionGroupSet,
    'menu item look set': MenuItemLookSet,
    'cabinet place set': CabinetPlaceSet,
  },
});

/** A cost (`item cost set`) stays in the cloud. An option group goes down: the kiosk asks a soup's groups and its bill prices the options picked. A look and a cabinet place go down because `menu-items`, which stations read, holds them. The item itself goes down from the menu item list, which sends its own events. */
export const manifest = defineFeature(declared, {
  decider,
  records: [],
  projections,
  processes: [],
  seams: [mediaStore],
  consumes: [ItemCreated, ItemUpdated, ItemLocalNamesSet, ItemDeactivated, CategoryLocalNamesSet],
  media: { seam: mediaStore, slots: MEDIA_SLOTS },
  toStations: [
    down(PriceOrTariffChanged),
    down(ItemImageSet, { photo: (payload) => (payload.image === null ? null : { slot: 'item-image', mediaId: payload.image }) }),
    down(ListingSet),
    down(ListingRemoved),
    down(OptionGroupSet),
    down(MenuItemLookSet),
    down(CabinetPlaceSet),
    down(ItemMarkedSoldOut),
    down(ItemMarkedAvailable),
  ],
});
