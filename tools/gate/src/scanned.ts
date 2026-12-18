import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * What the leak checks (secrets.ts, personal-data.ts) read, from their flags:
 *
 *   --pushed --base <ref>   the push tier: every commit in <ref>..HEAD, each
 *                           commit's own added lines, so a value added and then
 *                           removed in the same push is still caught (it would
 *                           reach GitHub in the history all the same).
 *   --base <ref>            CI on a pull request: the tree at HEAD, and the
 *                           branch's commits too.
 *   (neither)               CI on main, or `pnpm run ci` without a base: the
 *                           tree at HEAD.
 *
 * A base git cannot read falls back to the tree, so a check never passes
 * because it read nothing.
 */
export interface Scan {
  readonly tree: boolean;
  /** A git revision range, or null for none. */
  readonly commits: string | null;
  readonly said: string;
}

export function scanArgs(argv: readonly string[], git: (args: readonly string[]) => boolean = gitOk): Scan {
  const pushed = argv.includes('--pushed');
  const at = argv.indexOf('--base');
  const base = at === -1 ? undefined : argv[at + 1];
  if (base === undefined || !git(['rev-parse', '--verify', '--quiet', `${base}^{commit}`])) return { tree: true, commits: null, said: base === undefined ? 'the tree at HEAD' : `the tree at HEAD (git cannot read ${base})` };
  const commits = `${base}..HEAD`;
  return pushed ? { tree: false, commits, said: `the commits in ${commits}` } : { tree: true, commits, said: `the tree at HEAD and the commits in ${commits}` };
}

function gitOk(args: readonly string[]): boolean {
  return spawnSync('git', args, { stdio: 'ignore' }).status === 0;
}

/** HEAD's tracked files, written to a temporary folder (`git archive`): what a push ships, never an untracked or ignored file of the checkout. */
export function headTree(): { readonly dir: string; readonly files: readonly string[]; readonly remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'makan-scan-'));
  const archive = spawnSync('sh', ['-c', `git archive --format=tar HEAD | tar -x -C "${dir}"`], { stdio: 'inherit' });
  if (archive.status !== 0) throw new Error('git archive HEAD failed');
  const files = git(['ls-tree', '-r', '-z', '--name-only', 'HEAD']).split('\0').filter((path) => path !== '');
  return {
    dir,
    files,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export interface Added {
  readonly commit: string;
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

/** Each line the commits in `range` add, with its file and line number in that commit (`git log -p`); a merge adds what it changes from its first parent. */
export function addedLines(range: string): readonly Added[] {
  return parseLog(git(['log', '-p', '-U0', '--diff-merges=first-parent', '--no-color', '--no-ext-diff', '--no-renames', '--format=commit %H', range]));
}

export function parseLog(log: string): readonly Added[] {
  const added: Added[] = [];
  let [commit, path, line, header] = ['', '', 0, false];
  for (const text of log.split('\n')) {
    if (text.startsWith('commit ')) commit = text.slice('commit '.length);
    else if (text.startsWith('diff --git ')) [path, header] = ['', true];
    else if (header && text.startsWith('+++ ')) path = text === '+++ /dev/null' ? '' : text.slice('+++ b/'.length);
    else if (text.startsWith('@@ ')) [line, header] = [Number(/\+(\d+)/.exec(text)?.[1] ?? 0), false];
    else if (!header && text.startsWith('+') && path !== '') added.push({ commit, path, line: line++, text: text.slice(1) });
  }
  return added;
}

function git(args: readonly string[]): string {
  const run = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
}
