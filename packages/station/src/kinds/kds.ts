import { defineStationKind } from '@makan/contracts';

/** The kitchen display: tickets in, bumped, served. It runs every kind's seams (runtime/adapters.ts EVERY_KIND) and no device of its own. */
export const kds = defineStationKind({
  kind: 'kds',
  intent: 'The kitchen display: the tickets of paid orders, bumped when cooked, served when collected.',
  seams: [],
  actorKinds: ['staff', 'device'],
});
