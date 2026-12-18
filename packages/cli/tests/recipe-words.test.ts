import { describe, expect, it } from 'vitest';
import { onClock, pinsClock, readsPrinterInbox, recipeWords, type Recipe } from '../src/kit.ts';
import { runRecipe, type RunPos } from '../src/recipe-run.ts';

/**
 * One reading of a recipe line: the words recipeWords splits are the words the runner hands `pos`, so every check that
 * reads a line's options (the inbox key, the clock, the showroom's actor and files) reads what the CLI will get.
 */
describe('recipeWords: the words pos gets from a recipe line', () => {
  it('splits at runs of spaces and keeps a double-quoted run as one word without its quotes', () => {
    expect(recipeWords('seam printer inbox --key k1')).toEqual(['seam', 'printer', 'inbox', '--key', 'k1']);
    expect(recipeWords('  seam  printer   inbox --key  k1 ')).toEqual(['seam', 'printer', 'inbox', '--key', 'k1']);
    expect(recipeWords('notes add-note --label "a b" "--station" u1')).toEqual(['notes', 'add-note', '--label', 'a b', '--station', 'u1']);
    expect(recipeWords('seam printer inbox --key=k1')).toEqual(['seam', 'printer', 'inbox', '--key=k1']);
  });

  it('reads a quote inside a word as part of it, so `--name="a b"` is two words (no shell quoting mid-word)', () => {
    expect(recipeWords('notes add-note --name="a b"')).toEqual(['notes', 'add-note', '--name="a', 'b"']);
  });
});

describe('readsPrinterInbox', () => {
  it('is the printer inbox line, in the words the CLI gets', () => {
    expect(readsPrinterInbox('seam printer inbox --key k1')).toBe(true);
    expect(readsPrinterInbox('"seam"  printer inbox --key k1')).toBe(true);
    expect(readsPrinterInbox('seam printer arm paper-out')).toBe(false);
    expect(readsPrinterInbox('seam scale inbox')).toBe(false);
  });
});

describe('pinsClock and onClock read --at in the words the CLI gets', () => {
  it('pinsClock sees a quoted, a spaced and a `--at=` clock, and not `--at-station`', () => {
    expect(pinsClock('notes add-note --at 2026-11-01T12:00:00+08:00')).toBe(true);
    expect(pinsClock('notes add-note "--at" 2026-11-01T12:00:00+08:00')).toBe(true);
    expect(pinsClock('notes add-note --at=2026-11-01T12:00:00+08:00')).toBe(true);
    expect(pinsClock('notes add-note --at-station tok')).toBe(false);
  });

  it("onClock keeps a step's own `--at  x` and `\"--at\" x`, and carries its instant to the next step", () => {
    const steps = onClock('2026-10-26T10:00:00+08:00', [
      { line: 'notes add-note --at  2026-11-01T12:00:00+08:00' },
      { line: 'notes add-note' },
      { line: 'notes add-note "--at" 2026-11-02T12:00:00+08:00' },
      { line: 'notes add-note' },
      { line: 'notes add-note --at=2026-11-03T12:00:00+08:00' },
      { line: 'notes add-note' },
    ]);
    expect(steps.map((step) => step.line)).toEqual([
      'notes add-note --at  2026-11-01T12:00:00+08:00',
      'notes add-note --at 2026-11-01T12:00:00+08:00',
      'notes add-note "--at" 2026-11-02T12:00:00+08:00',
      'notes add-note --at 2026-11-02T12:00:00+08:00',
      'notes add-note --at=2026-11-03T12:00:00+08:00',
      'notes add-note --at 2026-11-03T12:00:00+08:00',
    ]);
  });
});

describe('runRecipe hands pos the words the checks read', () => {
  const answering =
    (result: Readonly<Record<string, unknown>>, calls: (readonly string[])[] = []): RunPos =>
    (argv) => {
      calls.push(argv);
      return Promise.resolve({ code: 0, out: JSON.stringify({ ok: true, result: { outcome: 'accepted', events: [], ...result } }), err: '' });
    };

  it("adds no second --at to a step's own `--at=` clock when the caller pins one", async () => {
    const calls: (readonly string[])[] = [];
    const pinned: Recipe = { name: 'pinned', intent: 'x', steps: [{ line: 'notes add-note --at=2026-11-01T12:00:00+08:00', expect: 'accepted' }] };
    expect(await runRecipe(pinned, answering({}, calls), { at: () => '2026-12-01T09:00:00Z' })).toEqual({ held: true });
    expect(calls[0]?.filter((arg) => arg === '--at' || arg.startsWith('--at='))).toEqual(['--at=2026-11-01T12:00:00+08:00']);
  });

  const filling: Recipe = {
    name: 'fills a key',
    intent: 'x',
    steps: [
      { line: 'notes add-note', expect: 'accepted', capture: { k: 'id' } },
      { line: 'seam printer inbox --key {k}', expect: 'accepted' },
    ],
  };

  it.each([
    ['a space', 'e1 --key e2'],
    ['a tab', 'e1\te2'],
    ['a double quote', 'e1"'],
    ['a leading --', '--key=e2'],
    ['nothing', ''],
  ])('refuses a captured value holding %s, which would hand the CLI other words than the line checked', async (_what, captured) => {
    const calls: (readonly string[])[] = [];
    const verdict = await runRecipe(filling, answering({ id: captured }, calls));
    expect(verdict.held ? 'held' : verdict.why).toMatch(/^step 2: \{k\} /);
    expect(calls).toHaveLength(1);
  });

  it('fills a captured id and a fresh {phone} as one word each', async () => {
    const calls: (readonly string[])[] = [];
    const fills: Recipe = {
      name: 'fills',
      intent: 'x',
      steps: [
        { line: 'notes add-note --phone {phone}', expect: 'accepted', capture: { k: 'id' } },
        { line: 'seam printer inbox --key {k}', expect: 'accepted' },
      ],
    };
    expect(await runRecipe(fills, answering({ id: 'evt-1' }, calls))).toEqual({ held: true });
    expect(calls[0]?.slice(2, 6)).toEqual(['notes', 'add-note', '--phone', expect.stringMatching(/^\+60\d+$/)]);
    expect(calls[1]?.slice(2, 7)).toEqual(['seam', 'printer', 'inbox', '--key', 'evt-1']);
  });
});
