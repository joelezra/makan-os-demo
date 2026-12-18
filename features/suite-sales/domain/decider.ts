import { deciderFor } from '@makan/contracts';
import type { declared } from './manifest.ts';

/** The bridge owns no command: it issues WMS's `record outlet sales`, decided there. */
export const decider = deciderFor<typeof declared>().define({});
