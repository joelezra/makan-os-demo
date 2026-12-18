import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, RecordId, accept, buildRegistry, cliName, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProjection, personal, recordIdOf, refuse, row } from '@makan/contracts';
import { registry } from '@makan/domain';
import { flagsOf, inputFrom } from '../src/flags.ts';
import { main } from '../src/main.ts';
import { helpTree } from '../src/help.ts';

/**
 * `pos` as a person or an agent at the terminal uses it: one process per
 * command, state carried in a `--state` directory, the JSON envelope on
 * stdout, the exit codes of CLI standard s5. On a fixture feature declared
 * here, so the CLI and its tests name no real feature: a feature's own
 * journeys are its checks and recipes (`pos <f> verify`).
 */
const Color = z.enum(['red', 'blue']);
const AddNote = defineCommand({
  kind: 'add note',
  intent: 'Add a note.',
  actorKinds: ['customer', 'staff'],
  schema: z.object({ title: personal(z.string().min(1)), details: z.object({ color: Color }), pages: z.number().int().min(1).optional() }),
});
const TearNote = defineCommand({ kind: 'tear note', intent: 'Tear a note out.', actorKinds: ['staff'], schema: z.object({ noteId: RecordId, side: z.enum(['left', 'right']) }) });
const NoteAdded = defineEvent({ kind: 'note added', version: 1, intent: 'x', payload: z.object({ noteId: RecordId, color: Color }), traits: GROUP_KIND });
const NoteTorn = defineEvent({ kind: 'note torn', version: 1, intent: 'x', payload: z.object({ noteId: RecordId }), traits: GROUP_KIND });
const notes = defineProjection({
  name: 'notes',
  intent: 'One row per note.',
  consumes: [NoteAdded, NoteTorn],
  row: z.object({ noteId: RecordId, color: Color, torn: z.boolean() }),
  query: z.object({ noteId: RecordId.optional(), color: Color.optional(), limit: z.number().int().min(1).max(500).default(100) }),
  keyOf: (event) => event.payload.noteId,
  apply: (current, event) => (event.kind === 'note added' ? { noteId: event.payload.noteId, color: event.payload.color, torn: false } : { ...(current ?? { noteId: event.payload.noteId, color: 'red' as const }), torn: true }),
});
const declared = declareFeature([AddNote, TearNote] as const, [NoteAdded, NoteTorn] as const)({
  name: 'notebook',
  pillar: 'none',
  intent: 'Fixture: notes.',
  commands: {
    'add note': { command: AddNote, emits: ['note added'], refuses: [], publicLimit: { max: 30, windowMs: 600_000 } },
    'tear note': { command: TearNote, emits: ['note torn'], refuses: ['no such note'] },
  },
  events: { 'note added': NoteAdded, 'note torn': NoteTorn },
});
const { on, define } = deciderFor<typeof declared>();
const notebook = defineFeature(declared, {
  decider: define({
    'add note': on('add note', { load: () => ({}), decide: (_state, command) => accept([NoteAdded.emit({ noteId: recordIdOf(command.commandId), color: command.body.details.color }, {})]) }),
    'tear note': on('tear note', {
      load: (command) => ({ note: row(notes, command.body.noteId) }),
      decide: (state, command) => (state.note ? accept([NoteTorn.emit({ noteId: command.body.noteId }, {})]) : refuse('no such note')),
    }),
  }),
  records: [],
  projections: [notes],
  processes: [],
  seams: [],
  consumes: [],
});
const fixtures = buildRegistry([notebook]);

let state: string;
let staffState: string;
let detailsFile: string;

beforeAll(() => {
  state = mkdtempSync(join(tmpdir(), 'pos-cli-test-'));
  staffState = mkdtempSync(join(tmpdir(), 'pos-cli-staff-test-'));
  detailsFile = join(state, 'details.json');
  writeFileSync(detailsFile, JSON.stringify({ title: 'From the file', details: { color: 'blue' } }));
});
afterAll(() => {
  rmSync(state, { recursive: true, force: true });
  rmSync(staffState, { recursive: true, force: true });
});

/** `pos` on the fixture feature; `posOn(registry, ...)` on every features/<name>. */
async function posOn(features: typeof registry, ...args: string[]) {
  let out = '';
  let err = '';
  const code = await main(['node', 'pos', ...args], { out: (text) => (out += text), err: (text) => (err += text) }, features);
  return { code, out, err };
}
const pos = (...args: string[]) => posOn(fixtures, ...args);
/** `pos staff` on the product's registry, whose staff feature the accounts are commands of, in a state directory of its own. */
async function staffJson(...args: string[]) {
  const result = await posOn(registry, ...args, '--json', '--state', staffState);
  if (result.out === '') throw new Error(`pos ${args.join(' ')}: exit ${String(result.code)}, no envelope: ${result.err}`);
  return { code: result.code, envelope: JSON.parse(result.out) as { ok: boolean; result: Record<string, unknown> }, err: result.err };
}
async function posJson(...args: string[]) {
  const result = await pos(...args, '--json', '--state', state);
  if (result.out === '') throw new Error(`pos ${args.join(' ')}: exit ${String(result.code)}, no envelope: ${result.err}`);
  return { code: result.code, envelope: JSON.parse(result.out) as { ok: boolean; result: Record<string, unknown> & { events?: { kind: string; payload: Record<string, unknown> }[]; rows?: Record<string, unknown>[] } }, err: result.err };
}

describe('flags from schemas', () => {
  it('a field is a kebab-case flag with its type; a nested object comes from --from; personal fields say so', () => {
    expect(flagsOf(AddNote.schema)).toEqual([
      { name: 'title', type: 'string', required: true, personal: true },
      { name: 'details', type: 'file', required: true, personal: false },
      { name: 'pages', type: 'number', required: false, personal: false },
    ]);
    expect(flagsOf(TearNote.schema)).toEqual([
      { name: 'note-id', type: 'string', required: true, personal: false },
      { name: 'side', type: 'enum', required: true, values: ['left', 'right'], personal: false },
    ]);
  });

  it('input is --from merged under the flags, numbers read as numbers, and checked against the schema before any target', () => {
    expect(inputFrom(notes.query, { limit: '5', color: 'red' })).toEqual({ ok: true, value: { limit: 5, color: 'red' } });
    expect(inputFrom(AddNote.schema, { title: 'From a flag', pages: '3' }, detailsFile)).toEqual({ ok: true, value: { title: 'From a flag', details: { color: 'blue' }, pages: 3 } });
    expect(inputFrom(AddNote.schema, { title: 'x', pages: 'many' }, detailsFile)).toMatchObject({ ok: false, issues: [{ path: 'pages' }] });
    const missing = inputFrom(AddNote.schema, { pages: '2' });
    expect(!missing.ok && missing.issues.map((issue) => issue.path)).toEqual(['title', 'details']);
    expect(inputFrom(notes.query, { limit: 'many' })).toMatchObject({ ok: false, issues: [{ path: 'limit' }] });
    expect(inputFrom(AddNote.schema, {}, join(state, 'missing.json'))).toMatchObject({ ok: false, issues: [{ path: '--from' }] });
  });

  it('a boolean is a bare flag: left out, it is false, unless the --from file holds it; optional, it is left out', () => {
    const flagged = z.object({ shown: z.boolean(), kept: z.boolean().optional() });
    expect(inputFrom(flagged, {})).toEqual({ ok: true, value: { shown: false } });
    expect(inputFrom(flagged, { shown: true })).toEqual({ ok: true, value: { shown: true } });
    expect(flagsOf(flagged)).toMatchObject([{ name: 'shown', type: 'boolean', required: false }, { name: 'kept', required: false }]);
  });

  it('a literal that is not a string is sent as declared: --registered false is the boolean false, which z.literal(false) accepts', () => {
    const literal = z.object({ registered: z.literal(false), count: z.literal(3) });
    expect(inputFrom(literal, { registered: 'false', count: '3' })).toEqual({ ok: true, value: { registered: false, count: 3 } });
    expect(inputFrom(literal, { registered: 'true', count: '3' })).toMatchObject({ ok: false, issues: [{ path: 'registered' }] });
  });
});

describe('pos on the emulator', { timeout: 30_000 }, () => {
  it('state carries across separate invocations: a command, then the projection in another process, in JSON and for a person', async () => {
    const added = await posJson('notebook', 'add-note', '--title', 'Groceries', '--from', detailsFile);
    expect(added.code).toBe(0);
    expect(added.envelope.result.events?.map((e) => e.kind)).toEqual(['note added']);
    const noteId = String(added.envelope.result.events?.[0]?.payload['noteId']);

    const shown = await posJson('notebook', 'show', 'notes', '--note-id', noteId);
    expect(shown.envelope.result.rows).toEqual([{ noteId, color: 'blue', torn: false }]);
    expect((await pos('notebook', 'show', 'notes', '--state', state)).out).toContain('blue');
    expect((await posJson('notebook', 'tear-note', '--note-id', noteId, '--side', 'left')).envelope.result.events?.map((e) => e.kind)).toEqual(['note torn']);
  });

  it('exit 1 for a refusal, with the refusal as data', async () => {
    const refused = await posJson('notebook', 'tear-note', '--note-id', '0192a1b2-0000-7000-8000-000000000009', '--side', 'left');
    expect(refused).toMatchObject({ code: 1, envelope: { ok: false, result: { outcome: 'refused', refusal: 'no such note' } } });
  });

  it('exit 2 for input that fails its schema (nothing sent) and for an unknown command; exit 4 for an actor the command does not allow', async () => {
    const invalid = await pos('notebook', 'add-note', '--title', '', '--from', detailsFile, '--state', state, '--json');
    expect(invalid.code).toBe(2);
    expect(JSON.parse(invalid.out)).toMatchObject({ ok: false, result: { outcome: 'invalid', issues: [{ path: 'title' }] } });
    expect((await pos('notebook', 'burn-note', '--state', state)).code).toBe(2);
    expect((await pos('notebook', 'show', 'notes', '--as', 'customer', '--state', state)).code).toBe(4);
    expect((await pos('notebook', 'tear-note', '--note-id', '0192a1b2-0000-7000-8000-000000000001', '--side', 'left', '--as', 'customer', '--state', state)).code).toBe(4);
  });
});

describe('pos staff add (command center sign-in accounts, each a staff command)', () => {
  const withPassword = async <T>(password: string | undefined, work: () => Promise<T>): Promise<T> => {
    const before = process.env['POS_STAFF_PASSWORD'];
    if (password === undefined) delete process.env['POS_STAFF_PASSWORD'];
    else process.env['POS_STAFF_PASSWORD'] = password;
    try {
      return await work();
    } finally {
      if (before === undefined) delete process.env['POS_STAFF_PASSWORD'];
      else process.env['POS_STAFF_PASSWORD'] = before;
    }
  };

  it('adds an account of the group with the password from POS_STAFF_PASSWORD; a taken email is exit 1; no password is exit 2', async () => {
    const added = await withPassword('correct horse battery staple', () => staffJson('staff', 'add', '--email', 'Ops@NGJ.example', '--role', 'owner'));
    expect(added.code).toBe(0);
    expect(added.envelope).toMatchObject({ ok: true, result: { outcome: 'added', email: 'ops@ngj.example', groupId: '0192a1b2-0000-7000-8000-00000000e001' } });
    expect(JSON.stringify(added.envelope)).not.toContain('battery');
    const again = await withPassword('correct horse battery staple', () => staffJson('staff', 'add', '--email', 'ops@ngj.example', '--role', 'owner'));
    expect(again.code).toBe(1);
    expect(again.envelope.result).toEqual({ outcome: 'refused', refusal: 'email taken' });
    const short = await withPassword('short', () => staffJson('staff', 'add', '--email', 'b@ngj.example', '--role', 'owner'));
    expect(short.code).toBe(2);
    const none = await withPassword(undefined, () => posOn(registry, 'staff', 'add', '--email', 'c@ngj.example', '--role', 'owner', '--state', staffState));
    expect(none.code).toBe(2);
    expect(none.err).toContain('POS_STAFF_PASSWORD');
  });

  it("shares the staff group with the staff feature's commands: both resolve under `pos staff`", async () => {
    const added = await posOn(registry, 'staff', 'add', '--help');
    expect(added.code).toBe(0);
    expect(added.out).toContain('--email <address>');
    const [kind = ''] = Object.keys(registry.feature('staff')?.commands ?? {});
    const feature = await posOn(registry, 'staff', cliName(kind), '--help');
    expect(feature.code).toBe(0);
    expect(feature.out).toContain('--staff-id');
  });
});

describe('the hidden password prompt (pos staff add and set-password, when neither --password-stdin nor POS_STAFF_PASSWORD is given)', () => {
  /** A terminal a person types at: a TTY that records its raw mode and types each answer when a prompt is written. */
  const terminal = (answers: string[]) => {
    const input = Object.assign(new PassThrough(), {
      isTTY: true as const,
      rawModes: [] as boolean[],
      setRawMode(mode: boolean) {
        input.rawModes.push(mode);
        return input;
      },
    });
    let out = '';
    let err = '';
    const run = async (...args: string[]) => {
      delete process.env['POS_STAFF_PASSWORD'];
      const code = await main(
        ['node', 'pos', ...args, '--json', '--state', staffState],
        {
          out: (text) => (out += text),
          err: (text) => {
            err += text;
            const answer = text.endsWith(': ') ? answers.shift() : undefined;
            if (answer !== undefined) setImmediate(() => input.write(answer));
          },
        },
        registry,
        input,
      );
      return { code, out, err, rawModes: input.rawModes };
    };
    return run;
  };
  const PASSWORD = 'a password nobody sees';

  it('add asks twice and echoes nothing: no character of the password reaches the screen or the envelope, and the terminal leaves raw mode', async () => {
    const added = await terminal([`${PASSWORD}\r`, `${PASSWORD}\r`])('staff', 'add', '--email', 'prompted@ngj.example', '--role', 'owner');
    expect(added.code).toBe(0);
    expect(JSON.parse(added.out)).toMatchObject({ ok: true, result: { outcome: 'added', email: 'prompted@ngj.example' } });
    expect(added.err).toBe('Password: \nPassword again: \n');
    expect(added.out).not.toContain('nobody');
    expect(added.rawModes).toEqual([true, false, true, false]);
  });

  it('set-password refuses a mismatch with nothing sent, then sets the password when both answers agree', async () => {
    const mismatch = await terminal([`${PASSWORD}\r`, `${PASSWORD}!\r`])('staff', 'set-password', '--email', 'prompted@ngj.example');
    expect(mismatch.code).toBe(2);
    expect(mismatch.out).toBe('');
    expect(mismatch.err).toContain('the passwords did not match');
    expect(mismatch.err).not.toContain('nobody');
    const set = await terminal([`another ${PASSWORD}\r`, `another ${PASSWORD}\r`])('staff', 'set-password', '--email', 'prompted@ngj.example');
    expect(set.code).toBe(0);
    expect(JSON.parse(set.out)).toMatchObject({ ok: true, result: { outcome: 'password set', email: 'prompted@ngj.example' } });
    expect(set.out + set.err).not.toContain('nobody');
  });

  it('backspace takes back a character; Ctrl-C cancels with nothing sent and the terminal out of raw mode', async () => {
    const corrected = await terminal([`${PASSWORD}x\u007f\r`, `${PASSWORD}\r`])('staff', 'set-password', '--email', 'prompted@ngj.example');
    expect(corrected.code).toBe(0);
    const cancelled = await terminal(['abc\u0003'])('staff', 'set-password', '--email', 'prompted@ngj.example');
    expect(cancelled.code).toBe(2);
    expect(cancelled.out).toBe('');
    expect(cancelled.err).toContain('cancelled');
    expect(cancelled.rawModes).toEqual([true, false]);
  });

  it('set-password of an email that is not staff of the group is exit 1, the plain refusal', async () => {
    const unknown = await terminal([`${PASSWORD}\r`, `${PASSWORD}\r`])('staff', 'set-password', '--email', 'nobody@ngj.example');
    expect(unknown.code).toBe(1);
    expect(JSON.parse(unknown.out)).toMatchObject({ ok: false, result: { outcome: 'refused', refusal: 'no such staff account in this group' } });
  });

  it('with no TTY, no flag and no POS_STAFF_PASSWORD, it is a usage error and nothing is asked', async () => {
    const input = new PassThrough();
    let err = '';
    delete process.env['POS_STAFF_PASSWORD'];
    const code = await main(['node', 'pos', 'staff', 'set-password', '--email', 'prompted@ngj.example', '--state', state], { out: () => undefined, err: (text) => (err += text) }, fixtures, input);
    expect(code).toBe(2);
    expect(err).toContain('POS_STAFF_PASSWORD');
    expect(err).not.toContain('Password: ');
  });
});

describe('pos --help --json', () => {
  it('is the whole tree as data, from the registry (pnpm features gen keeps help.snapshot.json, F02)', async () => {
    const help = await posOn(registry, '--help', '--json');
    expect(help.code).toBe(0);
    expect(JSON.parse(help.out)).toEqual(helpTree(registry));
  });
});
