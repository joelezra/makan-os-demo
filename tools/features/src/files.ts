import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const git = (root: string, args: readonly string[]): string[] =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((line) => line !== '');

/**
 * Every file git sees under `root`, relative to it: tracked and untracked, ignored excluded, so a new feature counts before it is added.
 * Refuses while a merge is unresolved: git lists an unmerged file once per side, so a map written then names it three times (#194, #206).
 */
export function filesUnder(root: string): string[] {
  const unmerged = [...new Set(git(root, ['ls-files', '--unmerged']).map((line) => line.slice(line.indexOf('\t') + 1)))].sort();
  if (unmerged.length > 0) throw new Error(`unresolved merge in ${unmerged.join(', ')}: resolve and \`git add\` them, then run this again`);
  return git(root, ['ls-files', '--cached', '--others', '--exclude-standard']).sort();
}
