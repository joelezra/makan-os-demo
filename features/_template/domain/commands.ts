import { z } from 'zod';
import { defineCommand } from '@makan/contracts';

/** How much one `add to template tally` adds. A number: no free text rides a command body (T02). */
export const TallyStep = z.number().int().min(1).max(100);

export const AddToTemplateTally = defineCommand({
  kind: 'add to template tally',
  intent: "Add a step to the group's template tally.",
  actorKinds: ['staff'],
  schema: z.object({ step: TallyStep }),
});

export const commands = [AddToTemplateTally] as const;
