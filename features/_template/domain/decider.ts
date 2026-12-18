import { GROUP_ROW, accept, deciderFor, refuse, row } from '@makan/contracts';
import { TemplateTallyAdded } from './events.ts';
import type { declared } from './manifest.ts';
import { tally } from './projections.ts';

/** The most a tally holds; one more step is refused. */
export const TALLY_LIMIT = 1_000;

const { on, define } = deciderFor<typeof declared>();

/** Pure: state in through `load`, a decision out. The compiler holds each handler to the emits and refusals the manifest declares. */
export const decider = define({
  'add to template tally': on('add to template tally', {
    load: () => ({ tally: row(tally, GROUP_ROW) }),
    decide(state, command) {
      const total = (state.tally?.total ?? 0) + command.body.step;
      if (total > TALLY_LIMIT) return refuse('tally full', { limit: TALLY_LIMIT });
      return accept([TemplateTallyAdded.emit({ step: command.body.step, total }, {})]);
    },
  }),
});
