import type { z } from 'zod';
import { GROUP_ROW, minutesBetween, refuse, row, type Actor, type Instant, type RowOf } from '@makan/contracts';
import { GpsReadingRecorded, stockStationLocationCheck, type GpsReading } from './location-check.ts';
import { MOST_READING_AGE_SECONDS, STARTING_LOCATION_CHECK, isAway, metresBetween } from './location-check.values.ts';
import { StockMovementId } from './movement.ts';
import type { LocationRow } from './movement-decide.ts';

type Reading = z.infer<typeof GpsReading>;

/** The group's stock station location check, loaded beside a stock station's record. */
export const locationCheckRowOf = () => ({ locationCheck: row(stockStationLocationCheck, GROUP_ROW) });

const secondsOld = (reading: Reading, issuedAt: Instant): number => Math.floor(minutesBetween(reading.readAt, issuedAt) * 60);

const measured = (check: RowOf<typeof stockStationLocationCheck> | undefined, location: LocationRow, reading: Reading | null, issuedAt: Instant) => {
  const { whenAway: mode, withinMetres } = check ?? STARTING_LOCATION_CHECK;
  const distanceMetres = location.mapPoint === null || reading === null ? null : metresBetween(reading, location.mapPoint);
  const stale = reading !== null && secondsOld(reading, issuedAt) > MOST_READING_AGE_SECONDS;
  const away = distanceMetres !== null && reading !== null && (stale || isAway(distanceMetres, reading.accuracyMetres, withinMetres));
  return { mode, withinMetres, distanceMetres, away };
};

/** Under `refuse`, a stock station's record away from its stock location's map point, or with no reading there, is refused; a reading more than `MOST_READING_AGE_SECONDS` older than the record counts as away; a location with no map point is never checked. */
export function gpsFault(actor: Actor, check: RowOf<typeof stockStationLocationCheck> | undefined, location: LocationRow, reading: Reading | null, issuedAt: Instant) {
  if (actor.kind !== 'device' || location.mapPoint === null) return undefined;
  const { mode, withinMetres, distanceMetres, away } = measured(check, location, reading, issuedAt);
  if (mode !== 'refuse') return undefined;
  if (reading === null) return refuse('no gps reading');
  if (away && distanceMetres !== null) return refuse('away from stock location', { distanceMetres, accuracyMetres: reading.accuracyMetres, withinMetres, readingAgeSeconds: secondsOld(reading, issuedAt), mostReadingAgeSeconds: MOST_READING_AGE_SECONDS });
  return undefined;
}

/** What a stock station's record keeps of its GPS reading, beside the record's own event: the distance, never the point. Nothing for staff or the system. */
export function gpsReadingRecorded(actor: Actor, check: RowOf<typeof stockStationLocationCheck> | undefined, location: LocationRow, reading: Reading | null, movementId: string, issuedAt: Instant) {
  if (actor.kind !== 'device') return [];
  const { distanceMetres, away } = measured(check, location, reading, issuedAt);
  return [
    GpsReadingRecorded.emit(
      {
        movementId: StockMovementId.parse(movementId),
        stockLocationId: location.stockLocationId,
        stationId: actor.stationId,
        distanceMetres,
        accuracyMetres: reading?.accuracyMetres ?? null,
        readAt: reading?.readAt ?? null,
        away,
      },
      {},
    ),
  ];
}
