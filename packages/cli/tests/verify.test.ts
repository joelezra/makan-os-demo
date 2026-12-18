import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { GROUP_KIND, GROUP_ROW, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProcess, defineProjection, defineSeam } from '@makan/contracts';
import type { WireOutcome } from '@makan/cloud';
import { defineChecks, onClock, recipe, type FeatureChecks, type RecipeStep } from '../src/kit.ts';
import type { Target } from '../src/target.ts';
import { verify, type RunPos } from '../src/verify.ts';

/**
 * The runner, on a fixture feature and a fake target: coverage is what the
 * passing checks exercised, not what they claim, and a recipe is
 * `pos` lines run as written (F10).
 */
const Label = z.enum(['a', 'b']);
const Add = defineCommand({ kind: 'add note', intent: 'x', actorKinds: ['staff'], schema: z.object({ label: Label }) });
const Clear = defineCommand({ kind: 'clear notes', intent: 'x', actorKinds: ['system'], schema: z.object({}) });
const Archive = defineCommand({ kind: 'archive note', intent: 'x', actorKinds: ['staff'], schema: z.object({}) });
const Added = defineEvent({ kind: 'note added', version: 1, intent: 'x', payload: z.object({ label: Label }), traits: GROUP_KIND });
const notes = defineProjection({ name: 'notes', intent: 'x', consumes: [Added], row: z.object({ last: Label }), keyOf: () => GROUP_ROW, apply: (_row, event) => ({ last: event.payload.label }) });
const mailbox = defineSeam<object>()('mailbox', ['delivered']);
const mail = defineProcess({ name: 'mail-note', intent: 'x', on: [Added], seam: mailbox, issues: [Clear], react: () => Promise.resolve([]), fallback: () => [] });
const declared = declareFeature([Add, Clear, Archive] as const, [Added] as const)({
  name: 'notebook',
  pillar: 'none',
  intent: 'x',
  commands: {
    'add note': { command: Add, emits: ['note added'], refuses: [] },
    'clear notes': { command: Clear, emits: [], refuses: [] },
    'archive note': { command: Archive, emits: [], refuses: [] },
  },
  events: { 'note added': Added },
});
const { on, define } = deciderFor<typeof declared>();
const notebook = defineFeature(declared, {
  decider: define({
    'add note': on('add note', { load: () => ({}), decide: (_s, c) => accept([Added.emit({ label: c.body.label }, {})]) }),
    'clear notes': on('clear notes', { load: () => ({}), decide: () => accept([]) }),
    'archive note': on('archive note', { load: () => ({}), decide: () => accept([]) }),
  }),
  records: [],
  projections: [notes],
  processes: [mail],
  seams: [mailbox],
  consumes: [],
});
const registry = buildRegistry([notebook]);

const target: Target = {
  info: { kind: 'emulator', readOnly: false },
  run: (_feature, command) => Promise.resolve((command === 'add-note' ? { outcome: 'accepted', events: [{ kind: 'note added', payload: { label: 'a' } }] } : { outcome: 'accepted', events: [] }) as unknown as WireOutcome),
  show: () => Promise.resolve({ outcome: 'rows', rows: [{ last: 'a' }] }),
  outcomes: () => Promise.resolve({ outcome: 'rows', rows: [] }),
  rejections: () => Promise.resolve({ outcome: 'rows', rows: [] }),
  drill: () => Promise.resolve(),
  addStaffAccount: () => Promise.reject(new Error('not in this test')),
  setStaffPassword: () => Promise.reject(new Error('not in this test')),
  probe: () => Promise.resolve('fake'),
  close: () => Promise.resolve(),
};

const checks = defineChecks(notebook, (check) => [
  check('adds a note and reads it', { writes: true }, async (t) => {
    await t.run('add note', { label: 'a' });
    await t.show('notes');
  }),
]);
const noRecipes: RunPos = () => Promise.reject(new Error('no recipe runs here'));
const noWords: FeatureChecks['words'] = { title: '', commands: {}, events: {}, projections: {}, fields: {}, values: {} };
const deps = (entry: Omit<FeatureChecks, 'words'>, runPos: RunPos = noRecipes, only?: string) => ({ registry, groupId: 'g', actor: { kind: 'customer' } as const, runPos, checks: [{ ...entry, words: noWords }], ...(only !== undefined && { only }) });

describe('pos <feature> verify', () => {
  it('reports what the passing checks exercised; a process counts when a command emitted its event, with the commands it issues', async () => {
    const report = await verify('notebook', target, deps({ feature: notebook, checks, recipes: [] }));
    expect(report.passed).toEqual(['adds a note and reads it']);
    expect(report.exercised).toEqual({ commands: ['add note', 'clear notes'], projections: ['notes'], processes: ['mail-note'] });
  });

  it('a full run names every command, projection or process no passing check exercised', async () => {
    const report = await verify('notebook', target, deps({ feature: notebook, checks, recipes: [] }));
    expect(report.unexercised).toEqual(['command archive note']);
  });

  it('a process no check can reach counts as proven elsewhere; one with a seam to drill, or with no reason given, is refused', async () => {
    const bookkeeping = defineProcess({ name: 'book-note', intent: 'x', on: [Added], seam: null, issues: [], react: () => Promise.resolve([]), fallback: () => [] });
    const ledgerDeclared = declareFeature([] as const, [] as const)({ name: 'ledger', pillar: 'none', intent: 'x', commands: {}, events: {} });
    const ledger = defineFeature(ledgerDeclared, { decider: deciderFor<typeof ledgerDeclared>().define({}), records: [], projections: [], processes: [bookkeeping], seams: [], consumes: [Added] });
    const ledgerChecks = defineChecks(ledger, (check) => [check('reads nothing', { writes: false }, () => Promise.resolve())]);
    const elsewhere = { process: 'book-note', testFile: 'features/ledger/cloud/tests/book.test.ts', why: 'live trading only' };
    const both = { ...deps({ feature: ledger, checks: ledgerChecks, recipes: [], provenElsewhere: [elsewhere] }), registry: buildRegistry([notebook, ledger]) };
    expect(await verify('ledger', target, both)).toMatchObject({ failed: [], unexercised: [], provenElsewhere: [elsewhere] });
    const seamed = await verify('notebook', target, deps({ feature: notebook, checks, recipes: [], provenElsewhere: [{ process: 'mail-note', testFile: 'features/notebook/x.test.ts', why: 'x' }] }));
    expect(seamed.failed).toEqual([{ name: 'proven elsewhere: mail-note', error: "proven elsewhere refused: verify can exercise 'mail-note' by drilling its seam 'mailbox'" }]);
    expect(seamed.provenElsewhere).toEqual([]);
    const unexplained = await verify('ledger', target, { ...deps({ feature: ledger, checks: ledgerChecks, recipes: [], provenElsewhere: [{ ...elsewhere, why: ' ' }] }), registry: buildRegistry([notebook, ledger]) });
    expect(unexplained).toMatchObject({ failed: [{ name: 'proven elsewhere: book-note', error: "proven elsewhere refused: 'book-note' gives no reason why no check can reach it" }], unexercised: ['process book-note'] });
  });

  it('a run with --check, or with a skipped check, judges no coverage', async () => {
    expect((await verify('notebook', target, deps({ feature: notebook, checks, recipes: [] }, noRecipes, 'adds'))).unexercised).toEqual([]);
    const readOnly = await verify('notebook', { ...target, info: { kind: 'cloud', readOnly: true } }, deps({ feature: notebook, checks, recipes: [] }));
    expect(readOnly).toMatchObject({ skipped: ['adds a note and reads it'], unexercised: [] });
  });

  it('a check that may write only to the emulator is skipped on a cloud, writable or not, before it runs a command', async () => {
    const ran: string[] = [];
    const cloud: Target = { ...target, info: { kind: 'cloud', readOnly: false }, run: (feature, command, input, as) => (ran.push(command), target.run(feature, command, input, as)) };
    const emulatorOnly = defineChecks(notebook, (check) => [
      check('adds a note on the emulator alone', { writes: true, emulator: true }, async (t) => {
        await t.run('add note', { label: 'a' });
      }),
    ]);
    expect(await verify('notebook', cloud, deps({ feature: notebook, checks: emulatorOnly, recipes: [] }))).toMatchObject({ skipped: ['adds a note on the emulator alone'], passed: [] });
    expect(ran).toEqual([]);
    expect(await verify('notebook', target, deps({ feature: notebook, checks: emulatorOnly, recipes: [] }))).toMatchObject({ skipped: [], passed: ['adds a note on the emulator alone'] });
  });

  it('--no-recipes runs the checks and judges coverage, and runs no recipe', async () => {
    const byHand = recipe('add by hand', { intent: 'x', steps: [{ line: 'notebook add-note --label a', expect: 'accepted' }] });
    const report = await verify('notebook', target, { ...deps({ feature: notebook, checks, recipes: [byHand] }), recipes: false });
    expect(report).toMatchObject({ passed: ['adds a note and reads it'], unexercised: ['command archive note'], recipes: { passed: [], failed: [], pending: [] } });
  });

  it('every recipe starts on a fresh emulator of its own, never one a run before left, so F10 skips them on its kept reruns (--no-recipes)', async () => {
    const firstSteps: { state: string; held: boolean }[] = [];
    const runPos: RunPos = (argv) => {
      const state = argv[argv.indexOf('--state') + 1] ?? '';
      if (!firstSteps.some((seen) => seen.state === state)) firstSteps.push({ state, held: existsSync(state) });
      mkdirSync(state, { recursive: true });
      writeFileSync(join(state, 'events'), 'kept');
      return Promise.resolve({ code: 0, out: JSON.stringify({ ok: true, result: { outcome: 'accepted', events: [] } }), err: '' });
    };
    const one = recipe('one', { intent: 'x', steps: [{ line: 'notebook add-note --label a', expect: 'accepted' }] });
    const two = recipe('two', { intent: 'x', steps: [{ line: 'notebook add-note --label b', expect: 'accepted' }] });
    for (let run = 0; run < 2; run++) await verify('notebook', target, deps({ feature: notebook, checks, recipes: [one, two] }, runPos));
    expect(firstSteps).toHaveLength(4);
    expect(firstSteps.every((seen) => !seen.held)).toBe(true);
  });

  it('runs each recipe line through pos as written, with a fresh {phone}, captures from the envelope, and the --emulator --state --json flags', async () => {
    const calls: (readonly string[])[] = [];
    const runPos: RunPos = (argv) => {
      calls.push(argv);
      const result = argv.includes('add-note') ? { outcome: 'accepted', events: [{ payload: { label: 'b' } }] } : { outcome: 'rows', rows: [] };
      return Promise.resolve({ code: 0, out: JSON.stringify({ ok: true, result }), err: '' });
    };
    const byHand = recipe('add by hand', {
      intent: 'x',
      steps: [
        { line: 'notebook add-note --label a --phone {phone}', expect: 'accepted', capture: { label: 'events.0.payload.label' } },
        { line: 'notebook show notes --last {label}', expect: 'rows' },
      ],
    });
    const report = await verify('notebook', target, deps({ feature: notebook, checks, recipes: [byHand] }, runPos));
    expect(report.recipes).toEqual({ passed: ['add by hand'], failed: [], pending: [] });
    expect(calls[0]?.slice(0, 6)).toEqual(['node', 'pos', 'notebook', 'add-note', '--label', 'a']);
    expect(calls[0]?.[7]).toMatch(/^\+6012\d{7}$/);
    expect(calls[0]?.slice(8, 10)).toEqual(['--emulator', '--state']);
    expect(calls[0]?.at(-1)).toBe('--json');
    expect(calls[1]?.slice(2, 7)).toEqual(['notebook', 'show', 'notes', '--last', 'b']);
  });

  it('a pending recipe (R-022) runs and is reported pending, holding or not, never failed or passed', async () => {
    const runPos: RunPos = () => Promise.resolve({ code: 1, out: JSON.stringify({ ok: false, result: { outcome: 'refused', refusal: 'notebook full' } }), err: '' });
    const shape = recipe('one too many', { intent: 'x', pending: 'notebook.capacity', steps: [{ line: 'notebook add-note --label a', events: ['note added'] }] });
    const holds = recipe('already', { intent: 'x', pending: 'notebook.capacity', steps: [{ line: 'notebook add-note --label a', expect: { refused: 'notebook full' } }] });
    expect((await verify('notebook', target, deps({ feature: notebook, checks, recipes: [shape, holds] }, runPos))).recipes).toEqual({
      passed: [],
      failed: [],
      pending: [
        { name: 'one too many', journey: 'notebook.capacity', holds: false },
        { name: 'already', journey: 'notebook.capacity', holds: true },
      ],
    });
  });

  it('events: [] promises the answer emitted nothing: a repeat that records an event fails the recipe', async () => {
    const answer = (events: readonly unknown[]): RunPos => () => Promise.resolve({ code: 0, out: JSON.stringify({ ok: true, result: { outcome: 'accepted', events } }), err: '' });
    const repeat = recipe('repeat changes nothing', { intent: 'x', steps: [{ line: 'notebook add-note --label a', expect: 'accepted', events: [] }] });
    const recorded = await verify('notebook', target, deps({ feature: notebook, checks, recipes: [repeat] }, answer([{ kind: 'note added', payload: { label: 'a' } }])));
    expect(recorded.recipes.passed).toEqual([]);
    expect(recorded.recipes.failed[0]?.error).toMatch(/expected no events, got 'note added'/);
    const quiet = await verify('notebook', target, deps({ feature: notebook, checks, recipes: [repeat] }, answer([])));
    expect(quiet.recipes.passed).toEqual(['repeat changes nothing']);
  });

  it('a value in double quotes is one argument, as a shell reads the line', async () => {
    const calls: (readonly string[])[] = [];
    const runPos: RunPos = (argv) => {
      calls.push(argv);
      return Promise.resolve({ code: 0, out: JSON.stringify({ ok: true, result: { outcome: 'accepted', events: [] } }), err: '' });
    };
    const quoted = recipe('quoted', { intent: 'x', steps: [{ line: 'notebook add-note --label "two words"', expect: 'accepted' }] });
    expect((await verify('notebook', target, deps({ feature: notebook, checks, recipes: [quoted] }, runPos))).recipes).toEqual({ passed: ['quoted'], failed: [], pending: [] });
    expect(calls[0]?.slice(2, 6)).toEqual(['notebook', 'add-note', '--label', 'two words']);
  });

  it('a recipe that sets --at on one step and reads the real clock on another fails before it runs, naming the steps', async () => {
    const calls: (readonly string[])[] = [];
    const runPos: RunPos = (argv) => {
      calls.push(argv);
      return Promise.resolve({ code: 0, out: JSON.stringify({ ok: true, result: { outcome: 'accepted', events: [] } }), err: '' });
    };
    const mixed = recipe('mixed clock', {
      intent: 'x',
      steps: [
        { line: 'notebook add-note --label a', expect: 'accepted' },
        { line: 'notebook add-note --label b --at-station tok --at 2026-11-01T12:01:00+08:00', expect: 'accepted' },
      ],
    });
    const report = await verify('notebook', target, deps({ feature: notebook, checks, recipes: [mixed] }, runPos));
    expect(report.recipes.passed).toEqual([]);
    expect(report.recipes.failed[0]?.error).toMatch(/^steps 1 read the real clock while another step sets --at/);
    expect(calls).toEqual([]);
  });

  it('onClock gives every step its own --at: the last one set before it, or the start', async () => {
    const calls: (readonly string[])[] = [];
    const runPos: RunPos = (argv) => {
      calls.push(argv);
      return Promise.resolve({ code: 0, out: JSON.stringify({ ok: true, result: { outcome: 'accepted', events: [] } }), err: '' });
    };
    const pinned = recipe('pinned clock', {
      intent: 'x',
      steps: onClock('2026-10-26T10:00:00+08:00', [
        { line: 'notebook add-note --label a', expect: 'accepted' },
        { line: 'notebook add-note --label b --at 2026-11-01T12:01:00+08:00', expect: 'accepted' },
        { line: 'notebook add-note --label a --at-station tok', expect: 'accepted' },
      ]),
    });
    expect(pinned.steps.map((step) => step.line)).toEqual([
      'notebook add-note --label a --at 2026-10-26T10:00:00+08:00',
      'notebook add-note --label b --at 2026-11-01T12:01:00+08:00',
      'notebook add-note --label a --at-station tok --at 2026-11-01T12:01:00+08:00',
    ]);
    expect((await verify('notebook', target, deps({ feature: notebook, checks, recipes: [pinned] }, runPos))).recipes.passed).toEqual(['pinned clock']);
    expect(calls).toHaveLength(3);
  });

  it('{phone2} is another fresh phone than {phone}, and each is the same wherever it recurs', async () => {
    const phones: string[] = [];
    const runPos: RunPos = (argv) => {
      phones.push(argv[5] ?? '');
      return Promise.resolve({ code: 0, out: JSON.stringify({ ok: true, result: { outcome: 'accepted', events: [] } }), err: '' });
    };
    const two = recipe('two people', {
      intent: 'x',
      steps: ['{phone}', '{phone2}', '{phone}', '{phone2}'].map((phone) => ({ line: `notebook add-note --label ${phone}`, expect: 'accepted' as const })),
    });
    expect((await verify('notebook', target, deps({ feature: notebook, checks, recipes: [two] }, runPos))).recipes).toEqual({ passed: ['two people'], failed: [], pending: [] });
    const [first, second, third, fourth] = phones;
    expect(first).toMatch(/^\+6012\d{7}$/);
    expect(second).toMatch(/^\+6012\d{7}$/);
    expect(second).not.toBe(first);
    expect([third, fourth]).toEqual([first, second]);
  });

  it('recipes run side by side through the lanes it is given, each verdict reported against its own recipe, and never through runPos', async () => {
    const steps = [{ line: 'notebook add-note --label a', expect: 'accepted' as const }];
    const recipes = [recipe('first', { intent: 'x', steps }), recipe('second', { intent: 'x', steps }), recipe('third', { intent: 'x', pending: 'notebook.capacity', steps })];
    const handed: string[] = [];
    const recipeLanes = (feature: string, given: readonly { name: string }[]) => {
      handed.push(feature, ...given.map((r) => r.name));
      return Promise.resolve([{ held: false as const, why: 'boom' }, { held: true as const }, { held: true as const }]);
    };
    const report = await verify('notebook', target, { ...deps({ feature: notebook, checks, recipes }), recipeLanes });
    expect(handed).toEqual(['notebook', 'first', 'second', 'third']);
    expect(report.recipes).toEqual({ passed: ['second'], failed: [{ name: 'first', error: 'boom' }], pending: [{ name: 'third', journey: 'notebook.capacity', holds: true }] });
  });

  it('a recipe line that does not answer as it says fails the recipe, naming the step', async () => {
    const refusing: RunPos = () => Promise.resolve({ code: 1, out: JSON.stringify({ ok: false, result: { outcome: 'refused', refusal: 'notebook full' } }), err: '' });
    const report = await verify('notebook', target, deps({ feature: notebook, checks, recipes: [recipe('add', { intent: 'x', steps: [{ line: 'notebook add-note --label a', expect: 'accepted' }] })] }, refusing));
    expect(report.recipes.failed).toEqual([{ name: 'add', error: 'step 1 `pos notebook add-note --label a`: exit 1: {"outcome":"refused","refusal":"notebook full"}' }]);
  });

  it('a step that expects invalid input holds when the line exits 2 as invalid with an issue of those words, and fails otherwise', async () => {
    const answering = (code: number, result: object): RunPos => () => Promise.resolve({ code, out: JSON.stringify({ ok: false, result }), err: '' });
    const turnedAway = recipe('no label', { intent: 'x', steps: [{ line: 'notebook add-note', expect: { invalid: 'a note names its label' } }] });
    const run = async (runPos: RunPos) => (await verify('notebook', target, deps({ feature: notebook, checks, recipes: [turnedAway] }, runPos))).recipes;
    expect(await run(answering(2, { outcome: 'invalid', issues: [{ path: 'label', message: 'a note names its label' }] }))).toEqual({ passed: ['no label'], failed: [], pending: [] });
    expect((await run(answering(2, { outcome: 'invalid', issues: [{ path: 'label', message: 'Required' }] }))).failed).toEqual([
      { name: 'no label', error: 'step 1 `pos notebook add-note`: expected the invalid input \'a note names its label\', got exit 2 {"outcome":"invalid","issues":[{"path":"label","message":"Required"}]}' },
    ]);
    expect((await run(answering(0, { outcome: 'accepted', events: [] }))).failed).toHaveLength(1);
  });

  it("a refusal step's detail holds every field it names", async () => {
    const refusing: RunPos = () => Promise.resolve({ code: 1, out: JSON.stringify({ ok: false, result: { outcome: 'refused', refusal: 'notebook full', detail: { most: 3, held: 3 } } }), err: '' });
    const run = async (detail: Readonly<Record<string, unknown>>) =>
      (await verify('notebook', target, deps({ feature: notebook, checks, recipes: [recipe('full', { intent: 'x', steps: [{ line: 'notebook add-note --label a', expect: { refused: 'notebook full', detail } }] })] }, refusing))).recipes;
    expect(await run({ most: 3 })).toEqual({ passed: ['full'], failed: [], pending: [] });
    expect((await run({ most: 4 })).failed).toEqual([
      { name: 'full', error: 'step 1 `pos notebook add-note --label a`: expected the refusal \'notebook full\' {"most":4}, got exit 1 {"outcome":"refused","refusal":"notebook full","detail":{"most":3,"held":3}}' },
    ]);
  });

  it("a recipe step's events and row assert what it promises: the kinds emitted, and one shown row holding the fields, captured values filled", async () => {
    const answers = (label: string): RunPos => (argv) => {
      const result = argv.includes('add-note') ? { outcome: 'accepted', events: [{ kind: 'note added', payload: { label: 'b' } }] } : { outcome: 'rows', rows: [{ label: 'a', pinned: false }, { label, pinned: true }] };
      return Promise.resolve({ code: 0, out: JSON.stringify({ ok: true, result }), err: '' });
    };
    const promised = (events: readonly string[]) =>
      recipe('pin by hand', {
        intent: 'x',
        steps: [
          { line: 'notebook add-note --label a', events, capture: { label: 'events.0.payload.label' } },
          { line: 'notebook show notes', row: { label: '{label}', pinned: true } },
        ],
      });
    const run = async (events: readonly string[], label: string) => (await verify('notebook', target, deps({ feature: notebook, checks, recipes: [promised(events)] }, answers(label)))).recipes;
    expect(await run(['note added'], 'b')).toEqual({ passed: ['pin by hand'], failed: [], pending: [] });
    expect((await run(['note added', 'note pinned'], 'b')).failed).toEqual([{ name: 'pin by hand', error: "step 1 `pos notebook add-note --label a`: expected the events 'note pinned', got 'note added'" }]);
    expect((await run(['note added'], 'c')).failed).toEqual([
      { name: 'pin by hand', error: 'step 2 `pos notebook show notes`: expected a row {"label":"b","pinned":true}, got [{"label":"a","pinned":false},{"label":"c","pinned":true}]' },
    ]);
  });

  it("a recipe step's noRow fails when a shown row holds every field it names, captured values filled, and holds when none does", async () => {
    const answers = (rows: readonly unknown[]): RunPos => (argv) => {
      const result = argv.includes('add-note') ? { outcome: 'accepted', events: [{ kind: 'note added', payload: { label: 'b' } }] } : { outcome: 'rows', rows };
      return Promise.resolve({ code: 0, out: JSON.stringify({ ok: true, result }), err: '' });
    };
    const hidden = recipe('hide pinned b', {
      intent: 'x',
      steps: [
        { line: 'notebook add-note --label a', capture: { label: 'events.0.payload.label' } },
        { line: 'notebook show notes', noRow: { label: '{label}', pinned: true } },
      ],
    });
    const run = async (rows: readonly unknown[]) => (await verify('notebook', target, deps({ feature: notebook, checks, recipes: [hidden] }, answers(rows)))).recipes;
    expect(await run([{ label: 'a', pinned: true }, { label: 'b', pinned: false }])).toEqual({ passed: ['hide pinned b'], failed: [], pending: [] });
    expect((await run([{ label: 'a', pinned: true }, { label: 'b', pinned: true }])).failed).toEqual([
      { name: 'hide pinned b', error: 'step 2 `pos notebook show notes`: expected no row {"label":"b","pinned":true}, got [{"label":"b","pinned":true}]' },
    ]);
  });

  describe("a recipe step's printed", () => {
    const receipt = (...lines: readonly unknown[]) => ({ key: 'e1', document: { kind: 'receipt', trading: 'test', lines } });
    const NOTHING = { observed: null, key: 'e1' };
    const inbox = (code: number, result: unknown): RunPos => (argv) => {
      const answer = argv.includes('add-note') ? { outcome: 'accepted', events: [{ kind: 'note added', eventId: 'e1', payload: { label: 'b' } }] } : result;
      return Promise.resolve({ code: argv.includes('add-note') ? 0 : code, out: JSON.stringify({ ok: code === 0, result: answer }), err: '' });
    };
    const reads = (printed: NonNullable<RecipeStep['printed']>) =>
      recipe('reprint', {
        intent: 'x',
        steps: [
          { line: 'notebook add-note --label a', capture: { eventId: 'events.0.eventId', label: 'events.0.payload.label' } },
          { line: 'seam printer inbox --key {eventId}', printed },
        ],
      });
    const run = async (printed: NonNullable<RecipeStep['printed']>, code: number, result: unknown) => (await verify('notebook', target, deps({ feature: notebook, checks, recipes: [reads(printed)] }, inbox(code, result)))).recipes;
    const COPY = { kind: 'text', text: 'COPY', size: 'large' } as const;
    const NUMBER = { kind: 'pair', left: 'Label', right: '{label}' } as const;

    it('holds when the document holds its kind and the lines in order, captured values filled, other lines between and around them', async () => {
      const printed = receipt({ kind: 'text', text: 'Buzzer 7', size: 'huge' }, COPY, { kind: 'rule' }, { kind: 'pair', left: 'Label', right: 'b' }, { kind: 'rule' });
      expect(await run({ kind: 'receipt', trading: 'test', lines: [COPY, NUMBER] }, 0, printed)).toEqual({ passed: ['reprint'], failed: [], pending: [] });
    });

    it('fails naming the first line it cannot find in order, and what was printed', async () => {
      const wrongSize = receipt({ kind: 'text', text: 'COPY', size: 'normal' }, { kind: 'pair', left: 'Label', right: 'b' });
      expect((await run({ kind: 'receipt', lines: [COPY, NUMBER] }, 0, wrongSize)).failed).toEqual([
        {
          name: 'reprint',
          error:
            'step 2 `pos seam printer inbox --key e1`: expected a receipt holding [{"kind":"text","text":"COPY","size":"large"},{"kind":"pair","left":"Label","right":"b"}] in order, found no {"kind":"text","text":"COPY","size":"large"}; got {"kind":"receipt","trading":"test","lines":[{"kind":"text","text":"COPY","size":"normal"},{"kind":"pair","left":"Label","right":"b"}]}',
        },
      ]);
      const outOfOrder = receipt({ kind: 'pair', left: 'Label', right: 'b' }, COPY);
      expect((await run({ kind: 'receipt', lines: [COPY, NUMBER] }, 0, outOfOrder)).failed).toEqual([
        {
          name: 'reprint',
          error:
            'step 2 `pos seam printer inbox --key e1`: expected a receipt holding [{"kind":"text","text":"COPY","size":"large"},{"kind":"pair","left":"Label","right":"b"}] in order, found no {"kind":"pair","left":"Label","right":"b"} after printed line 2; got {"kind":"receipt","trading":"test","lines":[{"kind":"pair","left":"Label","right":"b"},{"kind":"text","text":"COPY","size":"large"}]}',
        },
      ]);
    });

    it('fails on another kind or trading mode', async () => {
      expect((await run({ kind: 'close slip', trading: 'live' }, 0, receipt(COPY))).failed).toEqual([
        { name: 'reprint', error: 'step 2 `pos seam printer inbox --key e1`: expected a live close slip, got {"kind":"receipt","trading":"test","lines":[{"kind":"text","text":"COPY","size":"large"}]}' },
      ]);
    });

    it('fails when nothing was printed under the key', async () => {
      expect((await run({ kind: 'receipt', lines: [COPY] }, 1, NOTHING)).failed).toEqual([
        {
          name: 'reprint',
          error: 'step 2 `pos seam printer inbox --key e1`: expected a receipt holding [{"kind":"text","text":"COPY","size":"large"}] in order, got nothing printed under the key: exit 1 {"observed":null,"key":"e1"}',
        },
      ]);
    });

    describe('refused when the recipe loads, so it never stands as a proof', () => {
      const add = { line: 'notebook add-note --label a', capture: { eventId: 'events.0.eventId' } } as const;
      const load = (...steps: readonly RecipeStep[]) => () => recipe('reprint', { intent: 'x', steps });

      it('on a line other than the printer inbox', () => {
        expect(load(add, { line: 'notebook show notes', printed: { kind: 'receipt' } })).toThrow("recipe 'reprint' step 2 `pos notebook show notes`: `printed` is read only on a `seam printer inbox --key <id>` line");
        expect(load(add, { line: 'seam scale inbox --key {eventId}', printed: 'nothing' })).toThrow('`printed` is read only on a `seam printer inbox --key <id>` line');
        expect(load(add, { line: 'seam printer inbox --key {eventId} --at 2026-11-18T12:00:00+08:00', printed: { kind: 'receipt' } })).not.toThrow();
      });

      it("'nothing' on a key no earlier step captured", () => {
        const refused = "`printed: 'nothing'` needs a key an earlier step captured from an event id";
        expect(load(add, { line: 'seam printer inbox --key e1', printed: 'nothing' })).toThrow(refused);
        expect(load(add, { line: 'seam printer inbox --key {phone}', printed: 'nothing' })).toThrow(refused);
        expect(load(add, { line: 'seam printer inbox --key {askedId}', printed: 'nothing' })).toThrow(refused);
        expect(load({ line: 'seam printer inbox --key {eventId}', printed: 'nothing' }, add)).toThrow(refused);
        expect(load({ ...add, line: 'seam printer inbox --key {eventId}', printed: 'nothing' })).toThrow(refused);
        expect(load({ line: 'notebook show notes', capture: { billId: 'rows.0.billId' } }, { line: 'seam printer inbox --key {billId}', printed: 'nothing' })).toThrow(refused);
        expect(load(add, { line: 'seam printer inbox --key {eventId}', printed: 'nothing' })).not.toThrow();
        expect(load({ line: 'notebook show notes', capture: { issued: 'rows.0.billIssuedEventId' } }, { line: 'seam printer inbox --key {issued}', printed: 'nothing' })).not.toThrow();
        expect(load({ line: 'notebook show notes', capture: { issued: 'rows.0.billIssuedEventIds' } }, { line: 'seam printer inbox --key {issued}', printed: 'nothing' })).toThrow(refused);
      });

      it('an empty expectation', () => {
        const refused = '`printed` names nothing to find on the paper';
        expect(load(add, { line: 'seam printer inbox --key {eventId}', printed: {} })).toThrow(refused);
        expect(load(add, { line: 'seam printer inbox --key {eventId}', printed: { lines: [] } })).toThrow(refused);
        expect(load(add, { line: 'seam printer inbox --key {eventId}', printed: { kind: 'receipt', lines: [] } })).toThrow(refused);
      });

      it('an inbox line with more than one --key', () => {
        const refused = 'more than one `--key`';
        expect(load(add, { line: 'seam printer inbox --key {eventId} --key x', printed: 'nothing' })).toThrow(refused);
        expect(load(add, { line: 'seam printer inbox --key {eventId} --key={eventId}', printed: { kind: 'receipt' } })).toThrow(refused);
        expect(load(add, { line: 'seam printer inbox --key {eventId} --key x' })).toThrow(refused);
        expect(load(add, { line: 'seam printer inbox --key={eventId}', printed: 'nothing' })).not.toThrow();
      });

      // Counted in the words the runner hands the CLI, whatever the spelling: the CLI would read the second key.
      it.each(['--key  x', '"--key" x', '--key='])("an inbox line with a second key spelled '%s'", (second) => {
        expect(load(add, { line: `seam printer inbox --key {eventId} ${second}`, printed: 'nothing' })).toThrow('more than one `--key`');
      });

      it('expect beside printed', () => {
        expect(load(add, { line: 'seam printer inbox --key {eventId}', expect: 'accepted', printed: { kind: 'receipt' } })).toThrow('`expect` beside `printed`');
      });

      it('and by the runner, for a recipe built without recipe()', async () => {
        const literal = { name: 'reprint', intent: 'x', steps: [add, { line: 'notebook show notes', printed: 'nothing' as const }] };
        const report = (await verify('notebook', target, deps({ feature: notebook, checks, recipes: [literal] }, inbox(1, NOTHING)))).recipes;
        expect(report.failed).toEqual([{ name: 'reprint', error: expect.stringContaining('`printed` is read only on a `seam printer inbox --key <id>` line') as unknown }]);
      });

      it('and by the runner, for an inbox line whose second key is quoted, though nothing is printed under the key the CLI reads', async () => {
        // The paper is under e1, the first key; the CLI reads the last, x, where nothing is, so 'nothing' would hold.
        const printer: RunPos = (argv) => {
          const keys = argv.flatMap((arg, i) => (arg === '--key' ? [argv[i + 1]] : []));
          return keys.at(-1) === 'e1' ? inbox(0, receipt(COPY))(argv) : inbox(1, NOTHING)(argv);
        };
        const literal = { name: 'reprint', intent: 'x', steps: [add, { line: 'seam printer inbox --key {eventId} "--key" x', printed: 'nothing' as const }] };
        const report = (await verify('notebook', target, deps({ feature: notebook, checks, recipes: [literal] }, printer))).recipes;
        expect(report.failed).toEqual([{ name: 'reprint', error: expect.stringContaining('more than one `--key`') as unknown }]);
      });
    });

    it("'nothing' holds on exit 1 with nothing observed, and fails with what was printed", async () => {
      expect(await run('nothing', 1, NOTHING)).toEqual({ passed: ['reprint'], failed: [], pending: [] });
      expect((await run('nothing', 0, receipt(COPY))).failed).toEqual([
        { name: 'reprint', error: 'step 2 `pos seam printer inbox --key e1`: expected nothing printed, got exit 0 {"key":"e1","document":{"kind":"receipt","trading":"test","lines":[{"kind":"text","text":"COPY","size":"large"}]}}' },
      ]);
    });
  });

  it('refuses a check defined for another feature', async () => {
    const other = { ...checks[0], feature: 'shelf' } as (typeof checks)[number];
    await expect(verify('notebook', target, deps({ feature: notebook, checks: [other], recipes: [] }))).rejects.toThrow("the check 'adds a note and reads it' was defined for shelf, not notebook");
  });
});
