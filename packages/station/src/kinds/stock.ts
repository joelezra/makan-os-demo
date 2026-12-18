import { defineStationKind } from '@makan/contracts';

/** A stock station: a phone bound to one stock location, a warehouse's or an outlet's, that records stock there only. It runs every kind's seams (runtime/adapters.ts EVERY_KIND); its screens and phone build come with the stock journeys. */
export const stock = defineStationKind({
  kind: 'stock',
  intent: 'A phone bound to one stock location that records stock there: counts and deliveries received.',
  seams: [],
  actorKinds: ['staff', 'device'],
});
