import { z } from 'zod';
import { GROUP_ROW, defineProjection } from '@makan/contracts';
import { TemplateTallyAdded } from './events.ts';

/** One row per group: the decider's state and what `pos template show template-tally` prints. */
export const tally = defineProjection({
  name: 'template-tally',
  intent: "The group's tally as it stands.",
  consumes: [TemplateTallyAdded],
  row: z.object({ total: z.number().int().min(0) }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ total: event.payload.total }),
});

export const projections = [tally] as const;
