import { z } from 'zod';
import { GROUP_KIND, GROUP_ROW, accept, declareFeature, defineCommand, defineEvent, defineFeature, defineProjection, deciderFor, refuse } from '@makan/contracts';

const Channel = z.enum(['sms', 'email']);
const DinerId = z.uuid().brand<'ProbeDinerId'>();

const MuteReminders = defineCommand({
  kind: 'mute reminders',
  intent: 'The owner mutes a channel a diner said yes to.',
  actorKinds: ['staff'],
  schema: z.object({ memberId: DinerId, channel: Channel }),
});

const RemindersMuted = defineEvent({
  kind: 'probe reminders muted',
  version: 1,
  intent: 'A channel was muted.',
  payload: z.object({ memberId: DinerId, channel: Channel }),
  traits: GROUP_KIND,
});

const diners = defineProjection({
  name: 'diners',
  intent: 'The diners.',
  consumes: [RemindersMuted],
  row: z.object({ memberId: DinerId, name: z.enum(['A', 'B', 'A again']) }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ memberId: event.payload.memberId, name: 'A' as const }),
});

const stamps = defineProjection({
  name: 'stamps',
  intent: "A diner's stamps.",
  consumes: [RemindersMuted],
  row: z.object({ stampId: DinerId }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ stampId: event.payload.memberId }),
});

const declared = declareFeature(
  [MuteReminders] as const,
  [RemindersMuted] as const,
)({
  name: 'probe',
  pillar: 'none',
  intent: "The kit tests' feature.",
  commands: {
    'mute reminders': { command: MuteReminders, emits: ['probe reminders muted'], refuses: ['already muted', 'diner gone'] },
  },
  events: { 'probe reminders muted': RemindersMuted },
});

const { on, define } = deciderFor<typeof declared>();

const decider = define({
  'mute reminders': on('mute reminders', {
    load: () => ({}),
    decide: (_state, command) => (command.body.channel === 'sms' ? refuse('already muted', {}) : accept([RemindersMuted.emit(command.body, {})])),
  }),
});

export const probe = defineFeature(declared, { decider, records: [], projections: [diners, stamps], processes: [], seams: [], consumes: [] });
