import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lint, lintMode, type LintMode } from './lint.ts';
import { checkGrowth, formatSuppressions, parseSuppressions, type Suppressions } from './suppressions.ts';

/**
 * V14 end to end: a throwaway repository with its own ESLint config (no-var
 * and eqeqeq as errors on every .js file) linted by the gate's own lint, as
 * `pnpm lint` runs it, and git history for the static tier's growth step.
 */
const REPO = join(import.meta.dirname, '..', '..', '..');
const made: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), 'makan-v14-'));
  made.push(root);
  symlinkSync(join(REPO, 'node_modules'), join(root, 'node_modules'));
  put(root, 'package.json', '{ "type": "module" }\n');
  put(root, 'eslint.config.js', "export default [{ files: ['**/*.js'], rules: { 'no-var': 'error', eqeqeq: 'error' } }];\n");
  put(root, 'tools/features/layout.json', '{ "roots": {} }\n');
  put(root, 'eslint-suppressions.json', '{}\n');
  git(root, 'init', '-q', '-b', 'main');
  return root;
}

function put(root: string, file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

/** A file with `vars` breaches of no-var, each a few lines apart so two branches can fix different ones and git merges them. */
function vars(count: number, from = 0): string {
  return Array.from({ length: count }, (_, i) => `var v${String(from + i)} = ${String(i)};\nexport const k${String(from + i)} = v${String(from + i)};\n\n\n`).join('');
}

function suppress(root: string, entries: Suppressions): void {
  put(root, 'eslint-suppressions.json', formatSuppressions(entries));
}

/** A miniature tools/boundaries/rules.ts: its rows, each id in single quotes or the quote given, and its zones as source text. */
function table(rows: readonly (string | readonly [string, string])[], zones: string): string {
  const literal = (row: string | readonly [string, string]) => (typeof row === 'string' ? `'${row}'` : `${row[1]}${row[0]}${row[1]}`);
  return `export const rules = [${rows.map((row) => `{ id: ${literal(row)}, rule: 'r', checks: [], replays: 'p' }`).join(', ')}];\nexport const zones = ${zones};\n`;
}

const read = (root: string): Suppressions => {
  const parsed = parseSuppressions(readFileSync(join(root, 'eslint-suppressions.json'), 'utf8'));
  if ('error' in parsed) throw new Error(parsed.error);
  return parsed.suppressions;
};

function git(root: string, ...args: string[]): string {
  const run = spawnSync('git', ['-c', 'user.name=probe', '-c', 'user.email=probe@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' });
  if (run.status !== 0 && args[0] !== 'merge') throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
}

const commit = (root: string, message: string) => {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', message);
};

/** The gate's lint over `root`, every file (no cache slot), with what it printed. */
async function linted(root: string, mode: LintMode = { kind: 'check' }): Promise<{ readonly code: number; readonly out: string }> {
  let out = '';
  const capture = (chunk: string | Uint8Array) => {
    out += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
    return true;
  };
  vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  vi.spyOn(process.stderr, 'write').mockImplementation(capture);
  try {
    return { code: await lint(root, undefined, false, mode), out };
  } finally {
    vi.restoreAllMocks();
  }
}

const SLOW = 120_000;

describe('V14: a suppression only falls', () => {
  it(
    'B11: breaches at or under a suppression pass lint; one more fails; one fewer fails V14 until --prune',
    async () => {
      const root = scratch();
      put(root, 'src/a.js', vars(2));
      suppress(root, { 'src/a.js': { 'no-var': { count: 2 } } });
      expect(await linted(root)).toMatchObject({ code: 0 });

      put(root, 'src/a.js', vars(3));
      const over = await linted(root);
      expect(over.code).toBe(1);
      expect(over.out).toContain('no-var');
      expect(over.out).toContain('V14: src/a.js breaks no-var 3 times, its suppression allows 2');

      put(root, 'src/a.js', vars(1));
      const under = await linted(root);
      expect(under.code).toBe(1);
      expect(under.out).toContain('V14: src/a.js now breaks no-var 1 times, its suppression says 2: run pnpm lint --prune');

      expect(await linted(root, { kind: 'prune' })).toMatchObject({ code: 0 });
      expect(read(root)).toEqual({ 'src/a.js': { 'no-var': { count: 1 } } });
      expect(await linted(root)).toMatchObject({ code: 0 });
    },
    SLOW,
  );

  it(
    'B11: --prune lowers a count to its breaches, never raises one, and removes a spent entry',
    async () => {
      const root = scratch();
      put(root, 'src/a.js', vars(3));
      put(root, 'src/b.js', 'export const b = 1;\n');
      suppress(root, { 'src/a.js': { 'no-var': { count: 2 } }, 'src/b.js': { 'no-var': { count: 4 } } });
      const pruning = await linted(root, { kind: 'prune' });
      expect(pruning.code).toBe(1);
      expect(read(root)).toEqual({ 'src/a.js': { 'no-var': { count: 2 } } });
    },
    SLOW,
  );

  it(
    'a file ESLint cannot parse keeps its suppressions: a check calls no count spent, and --prune and --suppress write nothing',
    async () => {
      const root = scratch();
      put(root, 'src/a.js', `${vars(3)}export const broken = ;\n`);
      put(root, 'src/b.js', vars(1));
      const entries = { 'src/a.js': { 'no-var': { count: 3 } }, 'src/b.js': { 'no-var': { count: 1 } } };
      suppress(root, entries);

      const check = await linted(root);
      expect(check.code).toBe(1);
      expect(check.out).toContain('Parsing error');
      expect(check.out).not.toContain('V14');

      for (const mode of [{ kind: 'prune' }, { kind: 'suppress', rule: 'no-var' }] as const) {
        const written = await linted(root, mode);
        expect(written.code).toBe(1);
        expect(written.out).toContain('ESLint cannot parse src/a.js, so eslint-suppressions.json is left as it was');
        expect(read(root)).toEqual(entries);
      }

      put(root, 'src/a.js', vars(3));
      expect(await linted(root)).toMatchObject({ code: 0 });
    },
    SLOW,
  );

  it(
    'B12: a raised count or a new key against the base fails the static tier; a lower count passes',
    async () => {
      const root = scratch();
      put(root, 'src/a.js', vars(2));
      suppress(root, { 'src/a.js': { 'no-var': { count: 2 } } });
      commit(root, 'base');
      git(root, 'checkout', '-q', '-b', 'branch');

      suppress(root, { 'src/a.js': { 'no-var': { count: 3 } } });
      const raised = await checkGrowth(root, ['--base', 'main']);
      expect(raised.code).toBe(1);
      expect(raised.lines.join('\n')).toContain('V14: src/a.js raises its suppression of no-var from 2 to 3 against main');

      suppress(root, { 'src/a.js': { 'no-var': { count: 2 } }, 'src/b.js': { eqeqeq: { count: 1 } } });
      const added = await checkGrowth(root, ['--base', 'main']);
      expect(added.code).toBe(1);
      expect(added.lines.join('\n')).toContain('V14: src/b.js gains a suppression of eqeqeq (1) that main');

      suppress(root, { 'src/a.js': { 'no-var': { count: 1 } } });
      commit(root, 'a fix');
      expect(await checkGrowth(root, ['--base', 'main'])).toMatchObject({ code: 0 });
      expect(await checkGrowth(root, [])).toEqual({ code: 0, lines: ['suppressions: no --base, so no branch to judge: passed'] });
    },
    SLOW,
  );

  it(
    'B12: a file git sees renamed keeps its count, and only that count',
    async () => {
      const root = scratch();
      put(root, 'src/a.js', vars(2));
      suppress(root, { 'src/a.js': { 'no-var': { count: 2 } } });
      commit(root, 'base');
      git(root, 'checkout', '-q', '-b', 'branch');
      git(root, 'mv', 'src/a.js', 'src/moved.js');

      suppress(root, { 'src/moved.js': { 'no-var': { count: 2 } } });
      commit(root, 'move');
      expect(await checkGrowth(root, ['--base', 'main'])).toMatchObject({ code: 0 });
      expect(await linted(root)).toMatchObject({ code: 0 });

      suppress(root, { 'src/moved.js': { 'no-var': { count: 3 } } });
      const grew = await checkGrowth(root, ['--base', 'main']);
      expect(grew.code).toBe(1);
      expect(grew.lines.join('\n')).toContain('src/moved.js raises its suppression of no-var from 2 to 3');
    },
    SLOW,
  );

  /** A scratch repository on branch `branch` off a base commit holding `files`; the test then writes the head. */
  function based(files: Readonly<Record<string, string>>): string {
    const root = scratch();
    for (const [file, text] of Object.entries(files)) put(root, file, text);
    commit(root, 'base');
    git(root, 'checkout', '-q', '-b', 'branch');
    return root;
  }

  const zone = (rows: string) => `[{ id: 'z', files: ['src/**'], rules: { ${rows} } }]`;
  const growthAt = async (root: string) => {
    const step = await checkGrowth(root, ['--base', 'main']);
    return { code: step.code, said: step.lines.join('\n') };
  };

  it(
    "B12: the PR that adds the row of a rule new to the base adds that rule's entries; any other change to rules.ts excuses nothing",
    async () => {
      const root = based({ 'tools/boundaries/rules.ts': table(['V14'], '[]') });
      suppress(root, { 'src/a.js': { 'boundaries/e99': { count: 2 } } });

      put(root, 'tools/boundaries/rules.ts', `// an unrelated edit\n${table(['V14', 'E98'], zone("E98: { 'boundaries/e98': 'error' }"))}`);
      const other = await growthAt(root);
      expect(other.code).toBe(1);
      expect(other.said).toContain('V14: src/a.js gains a suppression of boundaries/e99 (2) that main');
      expect(other.said).toContain('no row of tools/boundaries/rules.ts configures boundaries/e99 at HEAD');

      put(root, 'tools/boundaries/rules.ts', table(['V14', 'E99'], zone("E99: { 'boundaries/e99': 'error' }")));
      expect(await checkGrowth(root, ['--base', 'main'])).toEqual({ code: 0, lines: ['suppressions: 1 added by the rows this change adds to tools/boundaries/rules.ts: boundaries/e99 (E99)'] });
    },
    SLOW,
  );

  it(
    'B12: a core or package rule is old on every base: a new row on no-var, which a preset turns on unnamed, excuses nothing',
    async () => {
      const root = based({ 'tools/boundaries/rules.ts': table(['V14'], '[]') });
      put(root, 'tools/boundaries/rules.ts', table(['V14', 'E99'], zone("E99: { 'no-var': 'error' }")));
      suppress(root, { 'src/a.js': { 'no-var': { count: 2 } } });
      const core = await growthAt(root);
      expect(core.code).toBe(1);
      expect(core.said).toContain("no-var is no rule of the repo's own plugin (boundaries/<name>)");
    },
    SLOW,
  );

  it(
    "B12: a new row on a rule an old row already configures excuses nothing: the rule's entries would carry the old row's breaches",
    async () => {
      const root = based({
        'tools/boundaries/rules.ts': table(['E07'], zone("E07: { 'boundaries/no-restricted-syntax': 'error' }")),
        'eslint-suppressions.json': formatSuppressions({ 'src/old.js': { 'boundaries/no-restricted-syntax': { count: 1 } } }),
      });
      put(root, 'tools/boundaries/rules.ts', table(['E07', 'E15'], zone("E07: { 'boundaries/no-restricted-syntax': 'error' }, E15: { 'boundaries/no-restricted-syntax': 'error' }")));
      suppress(root, { 'src/old.js': { 'boundaries/no-restricted-syntax': { count: 9 } }, 'src/unrelated.js': { 'boundaries/no-restricted-syntax': { count: 2 } } });
      const shared = await growthAt(root);
      expect(shared.code).toBe(1);
      expect(shared.said).toContain('V14: src/old.js raises its suppression of boundaries/no-restricted-syntax from 1 to 9 against main');
      expect(shared.said).toContain('V14: src/unrelated.js gains a suppression of boundaries/no-restricted-syntax (2)');
      expect(shared.said).toContain("the base's eslint-suppressions.json already suppresses boundaries/no-restricted-syntax");

      put(root, 'tools/boundaries/rules.ts', table(['E07', 'E15'], zone("E07: { 'boundaries/no-restricted-syntax': 'error' }, E15: { 'boundaries/e15': 'error' }")));
      suppress(root, { 'src/old.js': { 'boundaries/no-restricted-syntax': { count: 1 } }, 'src/unrelated.js': { 'boundaries/e15': { count: 2 } } });
      expect(await checkGrowth(root, ['--base', 'main'])).toEqual({ code: 0, lines: ['suppressions: 1 added by the rows this change adds to tools/boundaries/rules.ts: boundaries/e15 (E15)'] });
    },
    SLOW,
  );

  it(
    "B12: a PR that deletes or renames a rule's old row and adds a new one on that rule excuses nothing",
    async () => {
      const base = {
        'tools/boundaries/rules.ts': table(['E09'], zone("E09: { 'boundaries/no-restricted-syntax': 'error' }")),
        'eslint-suppressions.json': formatSuppressions({ 'src/old.js': { 'boundaries/no-restricted-syntax': { count: 1 } } }),
      };
      for (const head of [table(['E99'], zone("E99: { 'boundaries/no-restricted-syntax': 'error' }")), table(['E07', 'E99'], zone("E99: { 'boundaries/no-restricted-syntax': 'error' }"))]) {
        const root = based(base);
        put(root, 'tools/boundaries/rules.ts', head);
        suppress(root, { 'src/old.js': { 'boundaries/no-restricted-syntax': { count: 9 } }, 'src/new.js': { 'boundaries/no-restricted-syntax': { count: 4 } } });
        const moved = await growthAt(root);
        expect(moved.code).toBe(1);
        expect(moved.said).toContain('src/old.js raises its suppression of boundaries/no-restricted-syntax from 1 to 9');
        expect(moved.said).toContain('src/new.js gains a suppression of boundaries/no-restricted-syntax (4)');
      }

      // Not suppressed at the base, only named by its rule table: still old.
      const root = based({ 'tools/boundaries/rules.ts': table(['E09'], zone("E09: { 'boundaries/no-restricted-syntax': 'error' }")) });
      put(root, 'tools/boundaries/rules.ts', table(['E99'], zone("E99: { 'boundaries/no-restricted-syntax': 'error' }")));
      suppress(root, { 'src/new.js': { 'boundaries/no-restricted-syntax': { count: 4 } } });
      const renamed = await growthAt(root);
      expect(renamed.code).toBe(1);
      expect(renamed.said).toContain("the base's tools/boundaries/rules.ts or ESLint config already names boundaries/no-restricted-syntax");
    },
    SLOW,
  );

  it(
    'B12: a rule the base turns on in its root ESLint config, moved under a new row, excuses nothing, whatever the block is named',
    async () => {
      for (const name of ['shared', 'boundaries/z']) {
        const root = based({
          'tools/boundaries/rules.ts': table(['V14'], '[]'),
          'eslint.config.js': `export default [{ name: '${name}', files: ['**/*.js'], rules: { 'boundaries/e15': 'error' } }];\n`,
        });
        put(root, 'eslint.config.js', "export default [{ files: ['**/*.js'], rules: {} }];\n");
        put(root, 'tools/boundaries/rules.ts', table(['V14', 'E15'], zone("E15: { 'boundaries/e15': 'error' }")));
        suppress(root, { 'src/a.js': { 'boundaries/e15': { count: 3 } } });
        const moved = await growthAt(root);
        expect(moved.code).toBe(1);
        expect(moved.said).toContain("the base's tools/boundaries/rules.ts or ESLint config already names boundaries/e15");
      }
    },
    SLOW,
  );

  it(
    'B12: a base with no rule table to read excuses nothing',
    async () => {
      const root = based({ 'src/a.js': vars(1) });
      put(root, 'tools/boundaries/rules.ts', table(['E99'], zone("E99: { 'boundaries/e99': 'error' }")));
      suppress(root, { 'src/a.js': { 'boundaries/e99': { count: 1 } } });
      const none = await growthAt(root);
      expect(none.code).toBe(1);
      expect(none.said).toContain('the base has no tools/boundaries/rules.ts to read, so no rule counts as new');
    },
    SLOW,
  );

  it(
    'B12: a base row is old however it is written: its id not first, or quoted another way, then restyled at the head',
    async () => {
      const styles = [
        `export const rules = [{ rule: 'r', id: 'E08', checks: [], replays: 'p' }];\nexport const zones = ${zone("E08: { 'boundaries/e08': 'error' }")};\n`,
        table([['E08', '"']], `[{ id: 'z', files: ['src/**'], rules: { E08: { "boundaries/e08": 'error' } } }]`),
        table([['E08', '`']], '[{ id: `z`, files: [`src/**`], rules: { E08: { [`boundaries/e08`]: `error` } } }]'),
      ];
      for (const style of styles) {
        const root = based({ 'tools/boundaries/rules.ts': style });
        put(root, 'tools/boundaries/rules.ts', table(['E08'], zone("E08: { 'boundaries/e08': 'error' }")));
        suppress(root, { 'src/a.js': { 'boundaries/e08': { count: 5 } } });
        const restyled = await growthAt(root);
        expect(restyled.code).toBe(1);
        expect(restyled.said).toContain('V14: src/a.js gains a suppression of boundaries/e08 (5)');
      }
    },
    SLOW,
  );

  it(
    'B12: a rule new to the base, configured under a row the base already holds, excuses nothing: its row must be new too',
    async () => {
      const old = "E13: { 'boundaries/no-restricted-syntax': 'error' }";
      const root = based({ 'tools/boundaries/rules.ts': table(['E13', 'V14'], zone(old)) });
      put(root, 'tools/boundaries/rules.ts', table(['E13', 'V14'], zone("E13: { 'boundaries/no-restricted-syntax': 'error', 'boundaries/e13b': 'error' }")));
      suppress(root, { 'src/a.js': { 'boundaries/e13b': { count: 3 } } });
      const under = await growthAt(root);
      expect(under.code).toBe(1);
      expect(under.said).toContain('V14: src/a.js gains a suppression of boundaries/e13b (3)');
      expect(under.said).toContain("boundaries/e13b is configured at HEAD by E13, a row the base's tools/boundaries/rules.ts already names");
      expect(under.said).not.toContain('added by the rows this change adds');

      // An old row that renames its rule key, and an old row beside a new one, are the same case.
      for (const head of [zone("E13: { 'boundaries/e13b': 'error' }"), zone("E13: { 'boundaries/no-restricted-syntax': 'error', 'boundaries/e13b': 'error' }, E15: { 'boundaries/e13b': 'error' }")]) {
        put(root, 'tools/boundaries/rules.ts', table(['E13', 'E15', 'V14'], head));
        const renamed = await growthAt(root);
        expect(renamed.code).toBe(1);
        expect(renamed.said).toContain('configured at HEAD by E13');
      }

      // An id the base names anywhere is old, even only in a comment.
      const named = based({ 'tools/boundaries/rules.ts': `// E15 is planned\n${table(['V14'], '[]')}` });
      put(named, 'tools/boundaries/rules.ts', table(['V14', 'E15'], zone("E15: { 'boundaries/e15': 'error' }")));
      suppress(named, { 'src/a.js': { 'boundaries/e15': { count: 1 } } });
      const comment = await growthAt(named);
      expect(comment.code).toBe(1);
      expect(comment.said).toContain('configured at HEAD by E15, a row the base');
    },
    SLOW,
  );

  it(
    'B12: a boundaries rule the base turns on through a template, with no entries there, cannot grow in a PR that leaves rules.ts alone (P15)',
    async () => {
      const text = `const N = 'e20';\n${table(['E20'], "[{ id: 'z', files: ['src/**'], rules: { E20: { [`boundaries/${N}`]: 'error' } } }]")}`;
      const root = based({ 'tools/boundaries/rules.ts': text });
      suppress(root, { 'src/a.js': { 'boundaries/e20': { count: 3 } } });
      const template = await growthAt(root);
      expect(template.code).toBe(1);
      expect(template.said).toContain('V14: src/a.js gains a suppression of boundaries/e20 (3)');
      expect(template.said).toContain('this change does not edit tools/boundaries/rules.ts, so it adds no row');
    },
    SLOW,
  );

  it(
    'B12: a boundaries rule the base names only in a file rules.ts imports cannot grow in a PR that leaves rules.ts alone (P16)',
    async () => {
      const root = based({
        'tools/boundaries/zones.ts': "export const zones = [{ id: 'z', files: ['src/**'], rules: { E20: { 'boundaries/foo': 'error' } } }];\n",
        'tools/boundaries/rules.ts': "import { zones as imported } from './zones.ts';\nexport const rules = [{ id: 'E20', rule: 'r', checks: [], replays: 'p' }];\nexport const zones = imported;\n",
      });
      suppress(root, { 'src/a.js': { 'boundaries/foo': { count: 2 } } });
      const elsewhere = await growthAt(root);
      expect(elsewhere.code).toBe(1);
      expect(elsewhere.said).toContain('V14: src/a.js gains a suppression of boundaries/foo (2)');
      expect(elsewhere.said).toContain('this change does not edit tools/boundaries/rules.ts, so it adds no row');
    },
    SLOW,
  );


  it(
    'B11: an ESLint run that passes without its report fails V14, since its suppressions went unjudged',
    async () => {
      const root = mkdtempSync(join(tmpdir(), 'makan-v14-'));
      made.push(root);
      put(root, 'tools/features/layout.json', '{ "roots": {} }\n');
      put(root, 'src/a.js', 'export const a = 1;\n');
      put(root, 'eslint-suppressions.json', formatSuppressions({ 'src/a.js': { 'no-var': { count: 2 } } }));
      // An ESLint that exits 0 and never calls the gate's formatter, so no report is written.
      put(root, 'node_modules/.bin/eslint', '#!/bin/sh\nexit 0\n');
      chmodSync(join(root, 'node_modules/.bin/eslint'), 0o755);
      const silent = await linted(root);
      expect(silent.code).toBe(1);
      expect(silent.out).toContain('V14: an ESLint run passed without its report, so eslint-suppressions.json went unjudged for its files');
    },
    SLOW,
  );

  it(
    'F1: a breach that landed after a first --suppress <eslint rule> is taken in by a second run of it; a row id or an unknown rule is refused',
    async () => {
      const root = scratch();
      put(root, 'src/a.js', vars(2));
      put(root, 'src/b.js', 'export const b = 1;\n');
      const first = await linted(root, { kind: 'suppress', rule: 'no-var' });
      expect(first.code).toBe(0);
      expect(read(root)).toEqual({ 'src/a.js': { 'no-var': { count: 2 } } });
      expect(await linted(root)).toMatchObject({ code: 0 });

      put(root, 'src/c.js', vars(1, 10));
      expect(await linted(root)).toMatchObject({ code: 1 });
      expect(await linted(root, { kind: 'suppress', rule: 'no-var' })).toMatchObject({ code: 0 });
      expect(read(root)).toEqual({ 'src/a.js': { 'no-var': { count: 2 } }, 'src/c.js': { 'no-var': { count: 1 } } });
      expect(await linted(root)).toMatchObject({ code: 0 });

      const row = await linted(root, { kind: 'suppress', rule: 'E15' });
      expect(row.code).toBe(2);
      expect(row.out).toContain('never a row id such as E15');
      const unknown = await linted(root, { kind: 'suppress', rule: 'boundaries/no-such-rule' });
      expect(unknown.code).toBe(2);
      expect(unknown.out).toContain('boundaries/no-such-rule is no ESLint rule of this config');
      const core = await linted(root, { kind: 'suppress', rule: 'no-such-rule' });
      expect(core.code).toBe(2);
      expect(core.out).toContain('no-such-rule is no core ESLint rule');
      expect(lintMode(['--suppress', 'no-var'])).toEqual({ kind: 'suppress', rule: 'no-var' });
      expect(lintMode(['--suppress'])).toHaveProperty('usage');
    },
    SLOW,
  );

  it(
    "F1: --suppress writes only its rule's entries, and another rule's breach still fails the lint",
    async () => {
      const root = scratch();
      put(root, 'src/a.js', `${vars(1)}export const same = (x) => x == 1;\n`);
      const run = await linted(root, { kind: 'suppress', rule: 'no-var' });
      expect(run.code).toBe(1);
      expect(run.out).toContain('eqeqeq');
      expect(read(root)).toEqual({ 'src/a.js': { 'no-var': { count: 1 } } });
    },
    SLOW,
  );

  it(
    'F1: a commit that raises a count while main is red fails the static tier',
    async () => {
      const root = scratch();
      put(root, 'src/a.js', vars(3));
      suppress(root, { 'src/a.js': { 'no-var': { count: 2 } } });
      commit(root, 'main, red');
      expect(await linted(root)).toMatchObject({ code: 1 });
      git(root, 'checkout', '-q', '-b', 'fixer');
      suppress(root, { 'src/a.js': { 'no-var': { count: 3 } } });
      commit(root, 'make main green by raising the count');
      expect(await linted(root)).toMatchObject({ code: 0 });
      const step = await checkGrowth(root, ['--base', 'main']);
      expect(step.code).toBe(1);
      expect(step.lines.join('\n')).toContain('raises its suppression of no-var from 2 to 3');
    },
    SLOW,
  );

  it(
    'F2: two cleanups pruning one file: the conflict is refused as it stands, and either side taken whole then --prune sets the lower real count',
    async () => {
      for (const side of ['--ours', '--theirs'] as const) {
        const root = scratch();
        put(root, 'src/a.js', vars(4));
        suppress(root, { 'src/a.js': { 'no-var': { count: 4 } } });
        commit(root, 'base');
        git(root, 'checkout', '-q', '-b', 'one');
        put(root, 'src/a.js', vars(4).replace('var v0 = 0;', 'const v0 = 0;'));
        expect(await linted(root, { kind: 'prune' })).toMatchObject({ code: 0 });
        expect(read(root)).toEqual({ 'src/a.js': { 'no-var': { count: 3 } } });
        commit(root, 'cleanup one');
        git(root, 'checkout', '-q', 'main');
        git(root, 'checkout', '-q', '-b', 'two');
        put(root, 'src/a.js', vars(4).replace('var v2 = 2;', 'const v2 = 2;').replace('var v3 = 3;', 'const v3 = 3;'));
        expect(await linted(root, { kind: 'prune' })).toMatchObject({ code: 0 });
        expect(read(root)).toEqual({ 'src/a.js': { 'no-var': { count: 2 } } });
        commit(root, 'cleanup two');

        git(root, 'merge', '-q', 'one');
        const conflicted = readFileSync(join(root, 'eslint-suppressions.json'), 'utf8');
        expect(conflicted).toContain('<<<<<<<');
        expect(readFileSync(join(root, 'src/a.js'), 'utf8')).not.toContain('<<<<<<<');
        for (const mode of [{ kind: 'check' }, { kind: 'prune' }] as const) {
          const refused = await linted(root, mode);
          expect(refused.code).toBe(1);
          expect(refused.out).toContain('V14: eslint-suppressions.json cannot be read (it holds merge conflict markers)');
        }
        expect(readFileSync(join(root, 'eslint-suppressions.json'), 'utf8')).toBe(conflicted);

        git(root, 'checkout', side, 'eslint-suppressions.json');
        expect(await linted(root, { kind: 'prune' })).toMatchObject({ code: 0 });
        expect(read(root)).toEqual({ 'src/a.js': { 'no-var': { count: 1 } } });
        expect(await linted(root)).toMatchObject({ code: 0 });
        commit(root, 'merge');
        expect(await checkGrowth(root, ['--base', 'main'])).toMatchObject({ code: 0 });
      }
    },
    2 * SLOW,
  );

  it(
    'F3: an entry for a deleted file fails a full lint until --prune removes it, as it does an entry for a file ESLint ignores',
    async () => {
      const root = scratch();
      put(root, 'src/a.js', vars(1));
      put(root, 'src/gone.js', vars(1));
      suppress(root, { 'src/a.js': { 'no-var': { count: 1 } }, 'src/gone.js': { 'no-var': { count: 1 } } });
      expect(await linted(root)).toMatchObject({ code: 0 });

      unlinkSync(join(root, 'src/gone.js'));
      const gone = await linted(root);
      expect(gone.code).toBe(1);
      expect(gone.out).toContain('V14: eslint-suppressions.json holds src/gone.js, which is gone (deleted or renamed): run pnpm lint --prune');

      put(root, 'src/a.txt', 'var x = 1;\n');
      suppress(root, { 'src/a.js': { 'no-var': { count: 1 } }, 'src/a.txt': { 'no-var': { count: 1 } }, 'src/gone.js': { 'no-var': { count: 1 } } });
      const unlinted = await linted(root);
      expect(unlinted.code).toBe(1);
      expect(unlinted.out).toContain('V14: eslint-suppressions.json holds src/a.txt, which no lint reaches (ESLint ignores it): run pnpm lint --prune');

      expect(await linted(root, { kind: 'prune' })).toMatchObject({ code: 0 });
      expect(read(root)).toEqual({ 'src/a.js': { 'no-var': { count: 1 } } });
      expect(await linted(root)).toMatchObject({ code: 0 });
    },
    SLOW,
  );
});
