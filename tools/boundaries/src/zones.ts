import { Minimatch } from 'minimatch';
import { zones, type Zone } from '../rules.ts';
import { repoFiles } from './repo.ts';

/** The options @eslint/config-array matches `files` and `ignores` with, so a zone means here what it means to ESLint. */
const OPTIONS = { dot: true, allowWindowsEscape: true };
const matchers = new Map<string, Minimatch>();
const matches = (file: string, pattern: string): boolean => {
  const matcher = matchers.get(pattern) ?? new Minimatch(pattern, OPTIONS);
  matchers.set(pattern, matcher);
  return matcher.match(file);
};

/** Whether an ESLint config block (or a zone) applies to a repo-relative file. */
export function applies(file: string, block: { readonly files?: readonly unknown[]; readonly ignores?: readonly unknown[] }): boolean {
  const patterns = (list: readonly unknown[] | undefined) => (list ?? []).filter((p): p is string => typeof p === 'string');
  return patterns(block.files).some((p) => matches(file, p)) && !patterns(block.ignores).some((p) => matches(file, p));
}

export function zonesOf(file: string, list: readonly Zone[] = zones): readonly Zone[] {
  return list.filter((zone) => applies(file, zone));
}

const SOURCE = /\.(c|m)?(t|j)sx?$/;

/** Every source file the zones must cover: the probe tree is linted by probes.test.ts, docs/ holds none (repo.test.ts). */
export function sourceFiles(): string[] {
  return repoFiles().filter((file) => SOURCE.test(file) && !file.startsWith('tools/boundaries/probes/') && !file.startsWith('docs/'));
}
