/** What a stock station's location check does with a record made away from its stock location: keep it and flag it, or refuse it. */
export const LOCATION_CHECKS = ['flag', 'refuse'] as const;

/** The check a group starts with until an owner sets one: flag, never block a delivery, at 300 m. */
export const STARTING_LOCATION_CHECK = { whenAway: 'flag', withinMetres: 300 } as const satisfies { readonly whenAway: (typeof LOCATION_CHECKS)[number]; readonly withinMetres: number };

/** How old a stock station's GPS reading may be, in seconds, when its record is issued: an older one may have been taken somewhere else, so it counts as away (Joel, 2026-12-13). */
export const MOST_READING_AGE_SECONDS = 120;

/** The distances an owner may set, in metres: close enough for a shop lot, wide enough for a mall's back corridor. */
export const WITHIN_METRES = { least: 50, most: 5000 } as const;

const EARTH_RADIUS_METRES = 6_371_008.8;

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** The great-circle distance between two points on the earth, in whole metres (haversine). */
export function metresBetween(a: { readonly latitude: number; readonly longitude: number }, b: { readonly latitude: number; readonly longitude: number }): number {
  const dLatitude = radians(b.latitude - a.latitude);
  const dLongitude = radians(b.longitude - a.longitude);
  const h = Math.sin(dLatitude / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLongitude / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_METRES * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** Whether a reading counts as away from a point: its distance less the reading's own accuracy is beyond the distance allowed, so a fair reading a little off is not held against the phone; or the reading is too rough to show the phone within the distance allowed (its accuracy is wider than that distance), so a poor fix cannot pass for a near one. */
export const isAway = (distanceMetres: number, accuracyMetres: number, withinMetres: number): boolean => accuracyMetres > withinMetres || distanceMetres - accuracyMetres > withinMetres;
