import { deciderFor } from '@makan/contracts';
import type { declared } from './manifest.ts';

/** Offline sync owns no command yet: its recipes drive other features' commands and the cloud-link seam. */
export const decider = deciderFor<typeof declared>().define({});
