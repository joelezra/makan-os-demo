import { deciderFor } from '@makan/contracts';
import { accountsDecider } from './accounts-decider.ts';
import { locationCheckDecider } from './location-check-decider.ts';
import type { declared } from './manifest.ts';
import { recipeDecider } from './recipe-decider.ts';
import { salesDecider } from './sales-decider.ts';
import { stockMonthDecider } from './stock-month-decider.ts';
import { setUpDecider } from './setup-decider.ts';
import { stockInDecider } from './stock-in-decider.ts';
import { transferDecider } from './transfer-decider.ts';
import { transferDifferenceDecider } from './transfer-difference-decider.ts';
import { wasteDecider } from './waste-decider.ts';
import { countDecider } from './count-decider.ts';
import { correctionDecider } from './correction-decider.ts';

const { define } = deciderFor<typeof declared>();

/** WMS's decider: it only gathers each area's handlers (setup-decider.ts), so two areas' PRs never edit the same file. */
export const decider = define({
  ...setUpDecider,
  ...stockInDecider,
  ...transferDecider,
  ...recipeDecider,
  ...stockMonthDecider,
  ...wasteDecider,
  ...transferDifferenceDecider,
  ...countDecider,
  ...correctionDecider,
  ...accountsDecider,
  ...salesDecider,
  ...locationCheckDecider,
});
