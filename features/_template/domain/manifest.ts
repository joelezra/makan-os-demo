import { declareFeature, defineFeature } from '@makan/contracts';
import { AddToTemplateTally, commands } from './commands.ts';
import { decider } from './decider.ts';
import { TemplateTallyAdded, events } from './events.ts';
import { projections } from './projections.ts';

/**
 * The declaration: every command with what it emits and refuses, every event
 * kind, checked against this folder's `commands` and `events` tuples. The
 * decider is typed from `typeof declared`.
 */
export const declared = declareFeature(commands, events)({
  name: 'template',
  pillar: 'none',
  intent: 'The feature `pnpm features new` copies: a tally a group adds to.',
  commands: {
    'add to template tally': { command: AddToTemplateTally, emits: ['template tally added'], refuses: ['tally full'] },
  },
  events: {
    'template tally added': TemplateTallyAdded,
  },
});

export const manifest = defineFeature(declared, { decider, records: [], projections, processes: [], seams: [], consumes: [] });
