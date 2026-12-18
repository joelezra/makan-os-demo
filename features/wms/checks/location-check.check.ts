import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';

/** They run on any target and change nothing: one asks for a distance outside the allowed range, the other names a stock location the group does not have, so each is answered before any change lands. */
export const locationCheckChecks = defineChecks(feature, (check) => [
  check('a location check distance outside its range, or a map point for a stock location the group does not have, is refused', { writes: true }, async (t) => {
    t.expect(await t.run('set stock station location check', { whenAway: 'flag', withinMetres: 10 })).toBeRefused('distance out of range');
    t.expect(await t.run('set stock location map point', { stockLocationId: nowhere, mapPoint: { latitude: 3.149, longitude: 101.7134 } })).toBeRefused('unknown stock location');
  }),
]);
