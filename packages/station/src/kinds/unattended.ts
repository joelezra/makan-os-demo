import { defineStationKind } from '@makan/contracts';

/**
 * A self-serve station (ADR 0007, RATIONALE 2): weigh, order, pay, buzzer.
 * Its own seams; every kind's (runtime/adapters.ts EVERY_KIND) and each
 * station effect's that names this kind join them.
 */
export const unattended = defineStationKind({
  kind: 'unattended',
  intent: 'A self-serve station: weigh, order, pay, buzzer.',
  seams: ['card terminal', 'scale', 'scanner'],
  actorKinds: ['customer', 'member', 'staff', 'device'],
});
