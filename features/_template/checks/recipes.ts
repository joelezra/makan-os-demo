import { recipe } from '@makan/cli/kit';

/** How to drive the feature by hand: `pos` lines, run by `pos <feature> verify` on a fresh emulator exactly as written. */
export const tallyByHand = recipe('add to the tally from the terminal', {
  intent: 'Add a step, then read the tally.',
  steps: [
    { line: 'template add-to-template-tally --step 2', expect: 'accepted' },
    { line: 'template show template-tally', expect: 'rows' },
  ],
});
