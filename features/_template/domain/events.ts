import { z } from 'zod';
import { GROUP_KIND, defineEvent } from '@makan/contracts';
import { TallyStep } from './commands.ts';

/** The tally grew. It states the total it now stands at (results, not diffs), so a reader never replays to learn it. */
export const TemplateTallyAdded = defineEvent({
  kind: 'template tally added',
  version: 1,
  intent: 'The tally grew by a step; the total it now stands at.',
  payload: z.object({ step: TallyStep, total: z.number().int().min(1) }),
  traits: GROUP_KIND,
});

export const events = [TemplateTallyAdded] as const;
