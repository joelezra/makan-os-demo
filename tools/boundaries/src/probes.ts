import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, repoFiles } from './repo.ts';

export const PROBE_ROOT = join(REPO_ROOT, 'tools/boundaries/probes/repo/');

export interface Probe {
  /** Relative to PROBE_ROOT, as the engines report it. */
  readonly file: string;
  /** Rule ids from the `// probe:` header; empty for `// probe: none`. */
  readonly expects: readonly string[];
}

/** Every probe file with its header. A code file without one is an error, so a probe cannot silently assert nothing. */
export function probeFiles(): readonly Probe[] {
  return repoFiles()
    .filter((file) => file.startsWith('tools/boundaries/probes/repo/') && /\.(tsx?|css|kt)$/.test(file))
    .map((path) => {
      const file = path.slice('tools/boundaries/probes/repo/'.length);
      const match = /^(?:\/\/ probe: (.+)|\/\* probe: (.+) \*\/)$/m.exec(readFileSync(join(REPO_ROOT, path), 'utf8').split('\n')[0] ?? '');
      const header = match?.[1] ?? match?.[2];
      if (header === undefined) throw new Error(`${path}: line 1 is not \`// probe: <ids>\` or \`// probe: none\` (in CSS, \`/* probe: <ids> */\`)`);
      return { file, expects: header === 'none' ? [] : header.split(' ').sort() };
    });
}
