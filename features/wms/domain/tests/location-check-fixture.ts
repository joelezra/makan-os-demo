const id = (tail: string) => `0192a1b2-0000-7000-8000-${tail.padStart(12, '0')}`;

/** The projection tests' two stock locations: Pavilion, in use, and TRX, ended. */
export const mappedAt = { pavilion: id('c001'), trx: id('c002') } as const;

/** Pavilion's stock location on the map: the mall's loading bay. */
export const PAVILION_POINT = { latitude: 3.149, longitude: 101.7134 } as const;

/** The stock phone records the location check projection tests look up. */
export const readAt = { near: id('d301'), away: id('d302'), none: id('d303') } as const;

const reading = (movementId: string, distanceMetres: number | null, accuracyMetres: number | null, away: boolean) => ({
  kind: 'gps reading recorded',
  payload: { movementId, stockLocationId: mappedAt.pavilion, stationId: 'stock-pavilion', distanceMetres, accuracyMetres, readAt: accuracyMetres === null ? null : '2027-01-13T10:00:00+08:00', away },
});

/**
 * Location check events for the projection tests. Pavilion gets its map
 * point, moved once; TRX's is set and cleared. The owner sets the check to
 * refuse at 200 m. Pavilion's stock phone then records three times: 40 m
 * off, 900 m off (away), and once with no reading.
 */
export const locationCheckStream = [
  { kind: 'stock location map point set', payload: { stockLocationId: mappedAt.pavilion, mapPoint: { latitude: 3.1491, longitude: 101.7131 }, was: null } },
  { kind: 'stock location map point set', payload: { stockLocationId: mappedAt.pavilion, mapPoint: PAVILION_POINT, was: { latitude: 3.1491, longitude: 101.7131 } } },
  { kind: 'stock location map point set', payload: { stockLocationId: mappedAt.trx, mapPoint: { latitude: 3.142, longitude: 101.7187 }, was: null } },
  { kind: 'stock location map point set', payload: { stockLocationId: mappedAt.trx, mapPoint: null, was: { latitude: 3.142, longitude: 101.7187 } } },
  { kind: 'stock station location check set', payload: { whenAway: 'refuse', withinMetres: 200, was: { whenAway: 'flag', withinMetres: 300 } } },
  reading(readAt.near, 40, 15, false),
  reading(readAt.away, 900, 30, true),
  reading(readAt.none, null, null, false),
];
