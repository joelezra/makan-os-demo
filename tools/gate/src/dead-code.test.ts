import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * PR #209 merged an exported type nothing imports, and PR #86 removed the
 * last import of an export in a file it never touched. The check runs knip
 * on a real repository and fails only on what is unused now and was not on
 * the base.
 */
const CHECK = join(import.meta.dirname, 'dead-code.ts');
const roots: string[] = [];

const git = (root: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });

const LIB = 'export const used = 1;\nexport const helper = 2;\nexport const legacy = 3;\n';

/** A repository on `main` whose lib.ts holds `legacy`, already dead on the base, plus `baseFiles`, then a branch `side` with `files` written and committed. */
function branch(files: Readonly<Record<string, string>>, baseFiles: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'gate-dead-code-'));
  roots.push(root);
  git(root, 'init', '-q', '-b', 'main');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', private: true, type: 'module' }));
  writeFileSync(join(root, 'knip.json'), '{}');
  writeFileSync(join(root, 'index.ts'), "import { helper, used } from './lib.ts';\nconsole.log(used, helper);\n");
  writeFileSync(join(root, 'lib.ts'), LIB);
  for (const [path, text] of Object.entries(baseFiles)) writeFileSync(join(root, path), text);
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  git(root, 'checkout', '-qb', 'side');
  for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'side', '--allow-empty');
  return root;
}

const check = (root: string, ...args: string[]) => {
  const run = spawnSync(process.execPath, [CHECK, ...args], { cwd: root, encoding: 'utf8' });
  return { status: run.status, out: run.stdout + run.stderr };
};

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('dead-code', () => {
  it('fails on an export and an exported type the branch added that nothing imports, naming each and its fix; the dead export already on the base is not named', () => {
    const root = branch({ 'lib.ts': `${LIB}export const fresh = 4;\nexport type Fresh = { readonly n: number };\n` });

    const { status, out } = check(root, '--base', 'main');

    expect(out).toContain('lib.ts:4: export `fresh` has no caller: delete it, or drop `export` if the file uses it');
    expect(out).toContain('lib.ts:5: exported type `Fresh` has no user: delete it, or drop `export` if the file uses it');
    expect(out).not.toContain('legacy');
    expect(status).toBe(1);
  });

  it('fails on an export whose last importer the branch removed, in a file the branch never touched', () => {
    const root = branch({ 'index.ts': "import { used } from './lib.ts';\nconsole.log(used);\n" });

    const { status, out } = check(root, '--base', 'main');

    expect(out).toContain('lib.ts:2: export `helper` has no caller');
    expect(out).not.toContain('legacy');
    expect(status).toBe(1);
  });

  it('passes when the branch imports what it exports, and when it moves a file whose dead export was already on the base', () => {
    const root = branch({
      'lib.ts': `${LIB}export const fresh = 4;\n`,
      'index.ts': "import { fresh, helper, used } from './lib.ts';\nconsole.log(used, helper, fresh);\n",
    });
    renameSync(join(root, 'lib.ts'), join(root, 'shared.ts'));
    writeFileSync(join(root, 'index.ts'), "import { fresh, helper, used } from './shared.ts';\nconsole.log(used, helper, fresh);\n");
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'move');

    const { status, out } = check(root, '--base', 'main');

    expect(out).toContain('dead-code: nothing is newly unused');
    expect(status).toBe(0);
  });

  it('fails on a file the branch added that nothing imports, and sees an edit not yet committed', () => {
    const root = branch({ 'orphan.ts': 'export const lonely = 1;\n' });
    writeFileSync(join(root, 'lib.ts'), `${LIB}export function draft() {}\n`);

    const { status, out } = check(root, '--base', 'main');

    expect(out).toContain("orphan.ts: nothing imports this file and no entry names it: delete it, import it where it is used, or, when a person or a tool runs it by path, add it to its workspace's `entry` in knip.json");
    expect(out).toContain('lib.ts:4: export `draft` has no caller');
    expect(status).toBe(1);
  });

  it('passes when the branch moves a file nothing imported on the base either', () => {
    const root = branch({}, { 'stale.ts': 'export const stale = 1;\n' });
    git(root, 'mv', 'stale.ts', 'moved.ts');
    git(root, 'commit', '-qm', 'move');

    const { status, out } = check(root, '--base', 'main');

    expect(out).toContain('dead-code: nothing is newly unused');
    expect(status).toBe(0);
  });

  it('fails on a file whose last importer the branch removed', () => {
    const root = branch({ 'index.ts': "import { helper, used } from './lib.ts';\nconsole.log(used, helper);\n" }, {
      'util.ts': 'export const util = 1;\n',
      'index.ts': "import { helper, used } from './lib.ts';\nimport { util } from './util.ts';\nconsole.log(used, helper, util);\n",
    });

    const { status, out } = check(root, '--base', 'main');

    expect(out).toContain('util.ts: nothing imports this file and no entry names it');
    expect(status).toBe(1);
  });

  it('passes with no base to compare against (CI on main), and is an error, never a pass, for a base git cannot read', () => {
    const root = branch({ 'lib.ts': `${LIB}export const fresh = 4;\n` });

    expect(check(root).status).toBe(0);
    const unknown = check(root, '--base', 'no-such-ref');
    expect(unknown.out).toContain('dead-code: git cannot find the merge base of no-such-ref and HEAD');
    expect(unknown.status).toBe(2);
  });
});
