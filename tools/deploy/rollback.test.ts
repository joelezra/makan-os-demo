import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('rollback.sh', import.meta.url));

function repo(): { dir: string; commit: string } {
  const dir = mkdtempSync(join(tmpdir(), 'rollback-'));
  const git = (...args: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' }).stdout.trim();
  git('init', '-q');
  mkdirSync(join(dir, 'packages/cloud/src/store'), { recursive: true });
  writeFileSync(join(dir, 'packages/cloud/src/store/0009-earlier.sql'), 'select 1;\n');
  git('add', '.');
  git('commit', '-q', '-m', 'before projection stores');
  return { dir, commit: git('rev-parse', 'HEAD') };
}

describe('rollback.sh', () => {
  it('refuses a commit from before projection stores, before it checks anything out', () => {
    const { dir, commit } = repo();
    const run = spawnSync('sh', [SCRIPT, 'live', commit], { cwd: dir, encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('predates projection stores');
    expect(run.stderr).toContain('Roll forward');
    expect(spawnSync('git', ['worktree', 'list'], { cwd: dir, encoding: 'utf8' }).stdout.trim().split('\n')).toHaveLength(1);
  });
});
