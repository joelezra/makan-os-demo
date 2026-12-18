import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';

/** They run on any target and change nothing: a sign-off names waste the group does not have, and the filing drills are only armed on the media store. */
export const wastePhoneChecks = defineChecks(feature, (check) => [
  check('a sign-off of waste the group does not have is refused; filing a waste folder runs with the media store up and down', { writes: true }, async (t) => {
    t.expect(await t.run('sign off waste', { stockLocationId: nowhere, movementId: nowhere, revision: 1, baseUnits: null, reason: null })).toBeRefused('unknown waste');
    await t.drill('file-waste', 'store-down');
    await t.drill('file-waste', 'stored');
  }),
]);
