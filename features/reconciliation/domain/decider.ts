import { deciderFor } from '@makan/contracts';
import type { declared } from './manifest.ts';

/** No commands yet: the decider decides nothing. The cloud run will call `reconcileDay` (index.ts). */
export const decider = deciderFor<typeof declared>().define({});
