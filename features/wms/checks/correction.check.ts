import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';

/** It runs on any target and changes nothing: it names a movement the group does not have, so it is answered before any change lands. */
export const correctionChecks = defineChecks(feature, (check) => [
  check('a correction of a stock movement the group does not have is refused', { writes: true }, async (t) => {
    t.expect(await t.run('correct stock movement', { movementId: nowhere, reason: 'Keyed one zero too many', lines: [{ lineNumber: 1, baseUnits: 1 }] })).toBeRefused('unknown stock movement');
  }),
]);
