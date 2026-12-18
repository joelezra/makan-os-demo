// Type claims of the check kit (@makan/cli/kit): a check is typed by its
// feature's manifest, so a command kind, a projection or process name, a
// command input or a refusal the manifest does not declare fails tsc. Every
// `@ts-expect-error` must be used (TS2578), so a claim that stops holding
// breaks the build. The id after it is the rule's row in tools/boundaries/rules.ts.
import { z } from 'zod';
import { GROUP_KIND, GROUP_ROW, accept, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProjection, refuse } from '@makan/contracts';
import { defineChecks, recipe } from '../src/kit.ts';

const Label = z.enum(['a', 'b']);
const Note = defineCommand({ kind: 'add note', intent: 'x', actorKinds: ['staff'], schema: z.object({ label: Label, count: z.number() }) });
const Noted = defineEvent({ kind: 'note added', version: 1, intent: 'x', payload: z.object({ label: Label }), traits: GROUP_KIND });
const notes = defineProjection({ name: 'notes', intent: 'x', consumes: [Noted], row: z.object({ last: Label }), keyOf: () => GROUP_ROW, apply: (_row, event) => ({ last: event.payload.label }) });
const declared = declareFeature([Note] as const, [Noted] as const)({
  name: 'notebook',
  pillar: 'none',
  intent: 'x',
  commands: { 'add note': { command: Note, emits: ['note added'], refuses: ['notebook full'] } },
  events: { 'note added': Noted },
});
const { on, define } = deciderFor<typeof declared>();
const notebook = defineFeature(declared, {
  decider: define({ 'add note': on('add note', { load: () => ({}), decide: (_state, command) => (command.body.count > 9 ? refuse('notebook full') : accept([Noted.emit({ label: command.body.label }, {})])) }) }),
  records: [],
  projections: [notes] as const,
  processes: [],
  seams: [],
  consumes: [],
});

export const claims = defineChecks(notebook, (check) => [
  check('positive control: a declared command, input, projection and refusal', { writes: true }, async (t) => {
    const answer = await t.run('add note', { label: 'a', count: 1 });
    t.expect(answer).toBeRefused('notebook full');
    await t.show('notes');
  }),
  check('claims', { writes: true }, async (t) => {
    // @ts-expect-error T07 a command kind the manifest does not declare
    await t.run('delete note', {});
    // @ts-expect-error T07 the command's input is its schema's input: a label is 'a' or 'b'
    await t.run('add note', { label: 'c', count: 1 });
    const answer = await t.run('add note', { label: 'a', count: 1 });
    // @ts-expect-error T07 a refusal the answering command does not declare
    t.expect(answer).toBeRefused('notebook ful');
    // @ts-expect-error T07 a projection the manifest does not declare
    await t.show('note');
    // @ts-expect-error T07 a process the manifest does not declare
    await t.drill('send-note', 'delivered');
  }),
]);

// A recipe step's `printed` is typed by the printer port, read through the
// composed emulator's type (kit.ts PrintDocument), so a line kind the port
// gains is one a recipe may assert, and a field, size, line kind or document
// kind the port does not print fails tsc, not the run.
export const printedClaims = [
  recipe('positive control: a printed receipt and nothing printed', {
    intent: 'x',
    steps: [
      { line: 'notebook add-note --label a', capture: { askedId: 'events.0.eventId' } },
      { line: 'seam printer inbox --key {askedId}', printed: { kind: 'receipt', trading: 'test', lines: [{ kind: 'text', text: 'COPY', size: 'large' }, { kind: 'pair', left: 'Receipt' }, { kind: 'qr', data: 'x' }, { kind: 'rule' }] } },
      { line: 'seam printer inbox --key {askedId}', printed: 'nothing' },
    ],
  }),
  recipe('claims', {
    intent: 'x',
    steps: [
      // @ts-expect-error T11 a line field the printer port does not have
      { line: 'seam printer inbox --key {askedId}', printed: { lines: [{ kind: 'text', txt: 'COPY' }] } },
      // @ts-expect-error T11 a size the printer does not print
      { line: 'seam printer inbox --key {askedId}', printed: { lines: [{ kind: 'text', text: 'COPY', size: 'big' }] } },
      // @ts-expect-error T11 a line kind the printer does not print
      { line: 'seam printer inbox --key {askedId}', printed: { lines: [{ kind: 'barcode' }] } },
      // @ts-expect-error T11 a document kind the printer does not print
      { line: 'seam printer inbox --key {askedId}', printed: { kind: 'invoice' } },
    ],
  }),
];
