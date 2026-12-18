import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseTable, tableOf, vendored, type JourneyTable } from './journeys-table.ts';

/**
 * `pnpm features journeys:sync [--repo <fnb-pos checkout>] [--ref <commit or branch>]`:
 * vendors the Journeys table of fnb-pos docs/spec/mvp.md at one commit as
 * tools/features/journeys.fnb-pos.txt. With no --ref it fetches the
 * checkout's origin and reads origin/main. It only reads fnb-pos.
 */
export interface SyncOptions {
  readonly repo?: string;
  readonly ref?: string;
}

const DEFAULT_FNB_POS = join(homedir(), 'Documents/fnb-pos');

export function syncJourneys(root: string, options: SyncOptions = {}): JourneyTable & { readonly commit: string } {
  const repo = options.repo ?? process.env['FNB_POS_REPO'] ?? DEFAULT_FNB_POS;
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (options.ref === undefined) git('fetch', '--quiet', 'origin');
  const commit = git('rev-parse', '--verify', `${options.ref ?? 'origin/main'}^{commit}`).trim();
  const table = tableOf(git('show', `${commit}:docs/spec/mvp.md`));
  const parsed = parseTable(table);
  writeFileSync(join(root, 'tools/features/journeys.fnb-pos.txt'), vendored({ commit, table }));
  return { commit, ...parsed };
}
