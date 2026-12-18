import { z } from 'zod';
import { Actor, EventId, GROUP_ROW, Instant, MediaId, OutletId, StockLocationId, defineProcess, mediaKeyOf, type GroupId, type MediaStoreAdapter, type RowOf } from '@makan/contracts';
import { mediaStore } from '../../../seams/media-store/port/index.ts';
import { StockMovementCorrected } from './correction.ts';
import { BaseUnitsGiven, CalendarDate, CostSen, StockMovementId, TradingMode } from './movement.ts';
import { BaseUnit, StockItemId, stockItems, stockLocations } from './setup.ts';
import { RecordWasteFiling, WasteRecorded, WasteSignedOff, startingWasteReasons, wasteReasons, wasteRecords, type WasteRecordRow } from './waste.ts';

const WASTE_FOLDER_LAYOUT = 1;

const FEATURE = 'wms';

/** The folder one waste record is filed in: `<group>/wms/stock/<stock location>/<day>/waste/<movement>/`, the day being the one it was thrown away. */
export const wasteFolderOf = (groupId: string, waste: { readonly stockLocationId: string; readonly day: string; readonly movementId: string }): string =>
  `${groupId}/${FEATURE}/stock/${waste.stockLocationId}/${waste.day}/waste/${waste.movementId}`;

/** A photo's file in its folder: `photo-<n>.<extension>`, numbered from 1 in the order the phone took them. */
export const photoFileOf = (mediaId: string, n: number): string => `photo-${String(n)}.${mediaId.slice(mediaId.lastIndexOf('.') + 1)}`;

/**
 * entry.json, the record beside a waste record's photos (docs/waste-folders.md):
 * what a reader of the folder needs without the event log. Written again
 * from the record as it stands each time the waste is recorded, corrected or
 * signed off, so it always says what the log says now; `eventIds` names
 * every event behind it, oldest first.
 */
export const WasteEntryFile = z.object({
  layout: z.literal(WASTE_FOLDER_LAYOUT),
  groupId: z.string(),
  movementId: StockMovementId,
  stockLocation: z.object({ stockLocationId: StockLocationId, name: z.string() }),
  outletId: OutletId.nullable(),
  trading: TradingMode,
  day: CalendarDate,
  stockItem: z.object({ stockItemId: StockItemId, code: z.string(), name: z.string() }),
  reason: z.object({ key: z.string(), name: z.string() }),
  baseUnit: BaseUnit,
  quantity: z.object({ logged: BaseUnitsGiven, now: BaseUnitsGiven }),
  costSen: z.object({ logged: CostSen, now: CostSen }),
  recordedBy: Actor,
  recordedAt: Instant,
  photos: z.array(z.object({ file: z.string(), mediaId: MediaId })),
  corrections: z.array(z.object({ correctionId: StockMovementId, baseUnits: BaseUnitsGiven, reason: z.string(), by: Actor, at: Instant })),
  signedOff: z.object({ by: Actor, at: Instant }).nullable(),
  earlierSignOffs: z.array(z.object({ by: Actor, at: Instant, reopenedBy: StockMovementId })),
  eventIds: z.array(EventId),
});
export type WasteEntryFile = z.infer<typeof WasteEntryFile>;

/** entry.json for a waste record, with the names of its stock location, item and reason as they now stand. */
export function wasteEntryFileOf(
  groupId: string,
  waste: WasteRecordRow,
  named: { readonly location: RowOf<typeof stockLocations> | undefined; readonly item: RowOf<typeof stockItems> | undefined; readonly reasons: RowOf<typeof wasteReasons> | undefined },
): WasteEntryFile {
  const reason = (named.reasons?.reasons ?? startingWasteReasons).find((kept) => kept.reason === waste.reason);
  return {
    layout: WASTE_FOLDER_LAYOUT,
    groupId,
    movementId: waste.movementId,
    stockLocation: { stockLocationId: waste.stockLocationId, name: named.location?.name ?? '' },
    outletId: waste.outletId,
    trading: waste.trading,
    day: waste.day,
    stockItem: { stockItemId: waste.stockItemId, code: named.item?.code ?? '', name: named.item?.name ?? '' },
    reason: { key: waste.reason, name: reason?.name ?? waste.reason },
    baseUnit: waste.baseUnit,
    quantity: { logged: waste.logged.baseUnits, now: waste.baseUnits },
    costSen: { logged: waste.logged.costSen, now: waste.costSen },
    recordedBy: waste.recordedBy,
    recordedAt: waste.recordedAt,
    photos: waste.photos.map((mediaId, i) => ({ file: photoFileOf(mediaId, i + 1), mediaId })),
    corrections: waste.corrections,
    signedOff: waste.signedOff,
    earlierSignOffs: waste.earlierSignOffs,
    eventIds: waste.eventIds,
  };
}

async function fileWaste(store: MediaStoreAdapter, groupId: GroupId, entry: WasteEntryFile): Promise<{ readonly status: 'filed'; readonly photos: number } | { readonly status: 'not filed'; readonly fault: 'photo missing' }> {
  const folder = wasteFolderOf(groupId, { stockLocationId: entry.stockLocation.stockLocationId, day: entry.day, movementId: entry.movementId });
  for (const photo of entry.photos) {
    const copied = await store.copy({ from: mediaKeyOf(groupId, FEATURE, photo.mediaId), to: `${folder}/${photo.file}` });
    if (copied === null) return { status: 'not filed', fault: 'photo missing' };
  }
  await store.putJson({ key: `${folder}/entry.json`, value: entry });
  return { status: 'filed', photos: entry.photos.length };
}

type MovementId = z.infer<typeof StockMovementId>;

const movementOf = (event: { readonly kind: string; readonly payload: { readonly movementId: MovementId; readonly correctsMovementId?: MovementId; readonly correctsMovementKind?: string } }): MovementId | null => {
  if (event.kind !== 'stock movement corrected') return event.payload.movementId;
  return event.payload.correctsMovementKind === 'waste' ? (event.payload.correctsMovementId ?? null) : null;
};

/**
 * file-waste: a waste record recorded, corrected or signed off -> the media
 * store -> `record waste filing`. Writes the record's folder from the waste
 * records as they stand, so a late or repeated run writes the same folder;
 * a store that throws is `store failed`, and the dispatcher's timeout `timed
 * out`, the next change to the record writing the folder again.
 */
export const fileWasteProcess = defineProcess({
  name: 'file-waste',
  intent: "Write each waste record's photos and entry.json into its folder in the media store, laid out for a later reader (docs/waste-folders.md), and record whether it was written.",
  on: [WasteRecorded, StockMovementCorrected, WasteSignedOff],
  seam: mediaStore,
  issues: [RecordWasteFiling],
  async react(event, { adapter, projections }) {
    const movementId = movementOf(event);
    if (movementId === null) return [];
    const waste = await projections.get(wasteRecords, event.groupId, movementId);
    if (waste === undefined) return [];
    const [location, item, reasons] = await Promise.all([
      projections.get(stockLocations, event.groupId, waste.stockLocationId),
      projections.get(stockItems, event.groupId, waste.stockItemId),
      projections.get(wasteReasons, event.groupId, GROUP_ROW),
    ]);
    const entry = wasteEntryFileOf(event.groupId, waste, { location, item, reasons });
    const outcome = await fileWaste(adapter, event.groupId, entry).catch(() => ({ status: 'not filed', fault: 'store failed' }) as const);
    return [{ kind: 'record waste filing', body: { movementId, outcome } }] as const;
  },
  fallback(event) {
    const movementId = movementOf(event);
    return movementId === null ? [] : ([{ kind: 'record waste filing', body: { movementId, outcome: { status: 'not filed', fault: 'timed out' } } }] as const);
  },
});

export const wasteProcesses = [fileWasteProcess] as const;
