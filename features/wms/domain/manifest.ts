import { declareFeature, defineFeature } from '@makan/contracts';
import { accountsCommandEntries, accountsCommands, accountsEventEntries, accountsEvents, accountsProjections } from './accounts.ts';
import { ledger } from '../../../seams/ledger/port/index.ts';
import { mediaStore } from '../../../seams/media-store/port/index.ts';
import { wasteProcesses } from './waste-filing.ts';
import { WMS_MEDIA_SLOTS } from './waste.values.ts';
import { decider } from './decider.ts';
import { monthEndPack, monthEndPackProjections } from './month-end-pack.ts';
import { movementsExport, movementsExportProjections } from './movements-export.ts';
import { locationCheckCommandEntries, locationCheckCommands, locationCheckEventEntries, locationCheckEvents, locationCheckProjections } from './location-check.ts';
import { mapPointCommandEntries, mapPointCommands, mapPointEventEntries, mapPointEvents } from './map-point.ts';
import { salesCommandEntries, salesCommands, salesEventEntries, salesEvents, salesProjections } from './sales.ts';
import { recipeCommandEntries, recipeCommands, recipeEventEntries, recipeEvents, recipeProjections } from './recipe.ts';
import { stockMonthCommandEntries, stockMonthCommands, stockMonthEventEntries, stockMonthEvents, stockMonthProjections } from './stock-month.ts';
import { stockLocationsJoin } from './scope.ts';
import { setUpCommandEntries, setUpCommands, setUpEventEntries, setUpEvents, setUpProjections, stockLocations } from './setup.ts';
import { stockInCommandEntries, stockInCommands, stockInEventEntries, stockInEvents, stockInProjections } from './stock-in.ts';
import { transferCommandEntries, transferCommands, transferEventEntries, transferEvents, transferProjections } from './transfer.ts';
import { wasteCommandEntries, wasteCommands, wasteEventEntries, wasteEvents, wasteProjections, wasteRecords } from './waste.ts';
import { countCommandEntries, countCommands, countEventEntries, countEvents, countProjections } from './count.ts';
import { correctionCommandEntries, correctionCommands, correctionEventEntries, correctionEvents } from './correction.ts';
import { correctionProjections } from './movement-figures.ts';

/**
 * The declaration of WMS (fnb-pos docs/spec/wms.md). It only gathers each
 * area's declarations, so two areas' PRs never edit the same file: the
 * set-up (setup.ts: 2.1 to 2.3, 2.7, 2.8; journeys wms.stock-locations,
 * wms.stock-items, wms.suppliers, wms.import-items) and stock in
 * (stock-in.ts: 3.1, 3.2, 7.1; wms.opening-balance, wms.receive-delivery,
 * wms.stock-on-hand). The other movements and location scope come in later
 * shape PRs, each an area file of its own on these records.
 */
export const declared = declareFeature(
  [...setUpCommands, ...stockInCommands, ...transferCommands, ...recipeCommands, ...stockMonthCommands, ...wasteCommands, ...accountsCommands, ...salesCommands, ...countCommands, ...correctionCommands, ...mapPointCommands, ...locationCheckCommands],
  [...setUpEvents, ...stockInEvents, ...transferEvents, ...recipeEvents, ...stockMonthEvents, ...wasteEvents, ...accountsEvents, ...salesEvents, ...countEvents, ...correctionEvents, ...mapPointEvents, ...locationCheckEvents],
)({
  name: 'wms',
  pillar: 'WMS',
  intent: "Stock: the group's stock locations (warehouses and outlets), the stock items it keeps and the suppliers it buys from, set up by the owner or imported by our ops; each location's opening balance and supplier deliveries, outlet orders and the transfers between locations, a manager resolving where a transfer's received and sent differ, waste with its reason from the group's list, logged on the stock phone with photos of it on the scale, signed off by a manager of the stock location and filed in a folder per record, counts of a location's stock from a sheet of the group's count scopes, corrections of a movement keyed wrong that leave the original readable, the stock on hand, stock in transit and value they make; and each menu item's recipe, what one sale of it uses of stock items; and each location's stock months, closed in order with their closing stock and stock in transit; the group's costing method, each legal entity's account codes for the month-end pack, and what each movement did to an item's cost; each outlet's sales per day, imported from an outside POS or recorded from our own, and the stock its recipes used, with the outside items not yet linked to a menu item; where each stock location is on the map, and how far each stock station record was made from it under the group's location check; test locations kept out of every report.",
  commands: { ...setUpCommandEntries, ...stockInCommandEntries, ...transferCommandEntries, ...recipeCommandEntries, ...stockMonthCommandEntries, ...wasteCommandEntries, ...accountsCommandEntries, ...salesCommandEntries, ...countCommandEntries, ...correctionCommandEntries, ...mapPointCommandEntries, ...locationCheckCommandEntries },
  events: { ...setUpEventEntries, ...stockInEventEntries, ...transferEventEntries, ...recipeEventEntries, ...stockMonthEventEntries, ...wasteEventEntries, ...accountsEventEntries, ...salesEventEntries, ...countEventEntries, ...correctionEventEntries, ...mapPointEventEntries, ...locationCheckEventEntries },
});

export const manifest = defineFeature(declared, { decider, records: [], projections: [...setUpProjections, ...stockInProjections, ...transferProjections, ...recipeProjections, ...stockMonthProjections, ...wasteProjections, ...accountsProjections, ...monthEndPackProjections, ...movementsExportProjections, ...salesProjections, ...countProjections, ...correctionProjections, ...locationCheckProjections], processes: [...wasteProcesses], seams: [ledger, mediaStore], media: { seam: mediaStore, slots: WMS_MEDIA_SLOTS, readThrough: { projection: wasteRecords, queryOf: (mediaId) => ({ photos: [mediaId] }) } }, downloads: [monthEndPack, movementsExport], consumes: [], stockLocations: stockLocationsJoin, stockLocationNames: { projection: stockLocations, nameOf: (row) => (row as { readonly name: string }).name } });
