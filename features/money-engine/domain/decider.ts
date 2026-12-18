import { deciderFor } from '@makan/contracts';
import type { declared } from './manifest.ts';

/** Money takes no commands: the decider decides nothing. Callers price through the values entry. */
export const decider = deciderFor<typeof declared>().define({});
