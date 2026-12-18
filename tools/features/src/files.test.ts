import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filesUnder } from './files.ts';

const git = (root: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });

describe('the files the features tool reads', () => {
  it('are refused while a merge is unresolved, naming the file, then listed once each when it is resolved', () => {
    const root = mkdtempSync(join(tmpdir(), 'features-files-'));
    try {
      git(root, 'init', '-q', '-b', 'main');
      writeFileSync(join(root, 'index.ts'), 'export const checks = [];\n');
      git(root, 'add', '.');
      git(root, 'commit', '-qm', 'base');
      git(root, 'checkout', '-qb', 'side');
      writeFileSync(join(root, 'index.ts'), 'export const checks = [side];\n');
      git(root, 'commit', '-qam', 'side');
      git(root, 'checkout', '-q', 'main');
      writeFileSync(join(root, 'index.ts'), 'export const checks = [main];\n');
      git(root, 'commit', '-qam', 'main');
      expect(() => git(root, 'merge', '-q', 'side')).toThrow();

      expect(() => filesUnder(root)).toThrow('unresolved merge in index.ts: resolve and `git add` them, then run this again');

      writeFileSync(join(root, 'index.ts'), 'export const checks = [main, side];\n');
      git(root, 'add', 'index.ts');
      expect(filesUnder(root)).toEqual(['index.ts']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
