import { defineChecks, payloadOf } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

/**
 * The template's checks: TypeScript against the target interface, typed by
 * the manifest (a command kind, projection or refusal it does not declare
 * fails tsc). Together they exercise every command, projection and process,
 * which `pos <feature> verify` observes. They run on any target, so they
 * read the state in force instead of assuming it.
 */
export const tallyChecks = defineChecks(feature, (check) => [
  check('a step adds to the tally, and the tally shows the new total', { writes: true }, async (t) => {
    const [before] = await t.show('template-tally');
    const total = Number(before?.['total'] ?? 0);
    const added = await t.run('add to template tally', { step: 1 });
    t.expect(payloadOf(added, 'template tally added')['total']).toBe(total + 1);
    const [after] = await t.show('template-tally');
    t.expect(after).toMatchObject({ total: total + 1 });
  }),
]);
