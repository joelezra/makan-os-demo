// Type claims of the personal-data marker. Every `@ts-expect-error` must be
// used, or tsc fails with TS2578, so a claim that stops holding breaks
// `pnpm typecheck`. The id after it names the rule.
import { z } from 'zod';
import { GROUP_KIND, Phone, defineCommand, defineEvent, personal } from '../index.ts';
import { reveal } from '../reveal.ts';

declare const phone: Phone;

const NoteAdded = defineEvent({
  kind: 'note added',
  version: 1,
  intent: 'x',
  // @ts-expect-error T02 - a plain z.string() in an event payload: free text could carry a personal value
  payload: z.object({ note: z.string() }),
  traits: GROUP_KIND,
});

export const TemplateNote = defineEvent({
  kind: 'template note',
  version: 1,
  intent: 'x',
  // @ts-expect-error T02 - a template literal with a string hole is free text
  payload: z.object({ note: z.templateLiteral(['n:', z.string()]) }),
  traits: GROUP_KIND,
});

export const BytesNote = defineEvent({
  kind: 'bytes note',
  version: 1,
  intent: 'x',
  // @ts-expect-error T02 - bytes could carry any text
  payload: z.object({ note: z.instanceof(Uint8Array) }),
  traits: GROUP_KIND,
});

export const FreeKeys = defineEvent({
  kind: 'free keys',
  version: 1,
  intent: 'x',
  // @ts-expect-error T02 - a record keyed by free text: the keys carry the text
  payload: z.object({ counts: z.record(z.string(), z.number()) }),
  traits: GROUP_KIND,
});

export const PatternKeys = defineEvent({
  kind: 'pattern keys',
  version: 1,
  intent: 'x',
  // @ts-expect-error T02 - a record keyed by a template with a string hole
  payload: z.object({ counts: z.record(z.templateLiteral(['k:', z.string()]), z.number()) }),
  traits: GROUP_KIND,
});

export const NoteCommand = defineCommand({
  kind: 'add note',
  intent: 'x',
  actorKinds: ['staff'],
  // @ts-expect-error T02 - a plain string in a command body is neither personal(), a brand nor an enum
  schema: z.object({ note: z.string() }),
});

export const ControlCommand = defineCommand({
  kind: 'add contact',
  intent: 'x',
  actorKinds: ['staff'],
  schema: z.object({ who: personal(z.string()), id: z.string().brand<'Id'>(), channel: z.enum(['sms']), extra: z.object({}) }),
});

export const Controls = defineEvent({
  kind: 'controls',
  version: 1,
  intent: 'x',
  payload: z.object({ id: z.string().brand<'Id'>(), channel: z.enum(['sms', 'whatsapp']), tag: z.literal('vip'), count: z.number(), at: z.templateLiteral(['v', z.literal(1)]).optional(), byChannel: z.record(z.enum(['sms', 'whatsapp']), z.number()), byId: z.record(z.string().brand<'Id'>(), z.number()) }),
  traits: GROUP_KIND,
});

// @ts-expect-error T01 - a decider copies a personal value into a plain string field of an event (was known-gap.ts)
export const leaked = NoteAdded.emit({ note: phone }, {});

// @ts-expect-error T01 - a personal phone is not a string
export const asString: string = personal(Phone).parse('+60123456789');

export const revealed: string = reveal(phone);

/** An adapter's log line (AdapterRuntime.warn, the cloud's stderr) takes a string: a phone is Personal, so it is no log line until reveal(), which only an exit may call (R12). */
declare const runtime: import('../index.ts').AdapterRuntime;
// @ts-expect-error T01 - a personal phone is not a log line
runtime.warn(phone);
runtime.warn('one-time code: a line with no personal value');
