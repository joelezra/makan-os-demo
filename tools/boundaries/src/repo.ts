import { execFileSync } from 'node:child_process';

export const REPO_ROOT = new URL('../../../', import.meta.url).pathname;

/** Every file git sees: tracked and untracked, ignored excluded, so a file nobody wired anywhere still shows. */
export function repoFiles(root = REPO_ROOT): string[] {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((file) => file !== '');
}
