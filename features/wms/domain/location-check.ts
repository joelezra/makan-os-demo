import { z } from 'zod';
import { Actor, GROUP_KIND, GROUP_ROW, Instant, StationId, StockLocationId, defineCommand, defineEvent, defineProjection } from '@makan/contracts';
import { ListPage, StockMovementId } from './movement.ts';
import { LOCATION_CHECKS } from './location-check.values.ts';
import { MapPoint } from './map-point.ts';

const LocationCheck = z.enum(LOCATION_CHECKS);

/** Where a stock station's phone read itself to be when it recorded: its point, how far off the reading may be, and when it was read. Only the distance it works out is kept, never the point. */
export const GpsReading = MapPoint.extend({ accuracyMetres: z.number().int().min(0).max(100_000), readAt: Instant });

const WithinMetres = z.number().int();

const SetStockStationLocationCheck = defineCommand({
  kind: 'set stock station location check',
  intent:
    "The owner sets what a stock station's records do when the phone reads itself away from its stock location (J02), as `whenAway`: `flag` keeps the record and marks it away, so a delivery is never blocked by a poor indoor reading; `refuse` records nothing away from it, or with no reading. Away is the distance from the stock location's map point, less the reading's own accuracy, beyond `withinMetres`; a reading whose accuracy is wider than `withinMetres` cannot show the phone within it, so it counts as away too (flagged, or refused under `refuse`). A stock location with no map point is never checked. Until it is set, the group flags at 300 m (location-check.values.ts STARTING_LOCATION_CHECK). A distance under 50 m or over 5,000 m is refused (`distance out of range`), with nothing recorded.",
  actorKinds: ['staff', 'system'],
  schema: z.object({ whenAway: LocationCheck, withinMetres: WithinMetres }),
});

export const locationCheckCommands = [SetStockStationLocationCheck] as const;

export const StockStationLocationCheckSet = defineEvent({
  kind: 'stock station location check set',
  version: 1,
  intent: "The group's stock station location check as it now stands, and what it was.",
  payload: z.object({ whenAway: LocationCheck, withinMetres: WithinMetres, was: z.object({ whenAway: LocationCheck, withinMetres: WithinMetres }) }),
  traits: GROUP_KIND,
});

const GpsReadingFields = {
  movementId: StockMovementId,
  stockLocationId: StockLocationId,
  stationId: StationId,
  distanceMetres: z.number().int().min(0).nullable(),
  accuracyMetres: z.number().int().min(0).max(100_000).nullable(),
  readAt: Instant.nullable(),
  away: z.boolean(),
};

export const GpsReadingRecorded = defineEvent({
  kind: 'gps reading recorded',
  version: 1,
  intent:
    "How far a stock station's phone read itself from its stock location when it made a record (a supplier delivery, a transfer sent or received), beside the record's own event: the distance from the location's map point (null when the location has none or the phone had no reading), the reading's accuracy and when it was read (null with no reading), and whether that is away under the location check as it stood. The reading's latitude and longitude are not kept, so no event places a member of staff.",
  payload: z.object(GpsReadingFields),
  traits: GROUP_KIND,
});

export const locationCheckEvents = [StockStationLocationCheckSet, GpsReadingRecorded] as const;

export const locationCheckCommandEntries = {
  'set stock station location check': { command: SetStockStationLocationCheck, emits: ['stock station location check set'], refuses: ['distance out of range'] },
} as const;

export const locationCheckEventEntries = {
  'stock station location check set': StockStationLocationCheckSet,
  'gps reading recorded': GpsReadingRecorded,
} as const;

/** The group's stock station location check as last set, by whom and when; no row means flag at 300 m. */
export const stockStationLocationCheck = defineProjection({
  name: 'stock-station-location-check',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': 'all', 'warehouse-manager': 'all' },
  intent: "The group's stock station location check as it was last set (flag or refuse, and the distance allowed), by whom and when; none set means flag at 300 m.",
  consumes: [StockStationLocationCheckSet],
  row: z.object({ whenAway: LocationCheck, withinMetres: WithinMetres, setBy: Actor, setAt: Instant }),
  stockStationReads: 'all',
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ whenAway: event.payload.whenAway, withinMetres: event.payload.withinMetres, setBy: event.actor, setAt: event.eventTime }),
});

/** Each stock station record's GPS reading, one row per record, so a manager sees the ones made away from the stock location. */
export const gpsReadings = defineProjection({
  name: 'gps-readings',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['stockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['stockLocationId'] } },
  intent: "How far each stock station record was made from its stock location: the record's movement, its stock location and station, the distance from the location's map point, the reading's accuracy and when it was read, whether it was away, and when it was recorded.",
  consumes: [GpsReadingRecorded],
  row: z.object({ ...GpsReadingFields, recordedAt: Instant }),
  query: z.object({ stockLocationId: StockLocationId.optional(), ...ListPage }),
  keyOf: (event) => event.payload.movementId,
  apply: (_row, event) => ({ ...event.payload, recordedAt: event.eventTime }),
});

export const locationCheckProjections = [stockStationLocationCheck, gpsReadings] as const;

