import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { holdFullRun, holdHeavy, HEAVY_HOLDER, heavyLock, targetedRun } from './lock.ts';

const LOCK_TS = new URL('./lock.ts', import.meta.url).pathname;

function freshLock(): string {
  return join(mkdtempSync(join(tmpdir(), 'makan-heavy-')), 'heavy.lock');
}

function ownerOf(lock: string): { pid: number; what: string; cwd: string } {
  return JSON.parse(readFileSync(join(lock, 'owner.json'), 'utf8')) as { pid: number; what: string; cwd: string };
}

/** A process that holds the lock for `ms`, then exits; resolves once it holds it. */
function holder(lock: string, ms: number): Promise<{ pid: number; exited: Promise<void> }> {
  const script = `import { holdHeavy } from ${JSON.stringify(LOCK_TS)}; holdHeavy('the other run', { lock: ${JSON.stringify(lock)}, env: {} }); console.log('held'); setTimeout(() => {}, ${String(ms)});`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = new Promise<void>((resolve) => {
    child.once('exit', () => {
      resolve();
    });
  });
  return new Promise((resolve, reject) => {
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (chunk.includes('held') && child.pid !== undefined) resolve({ pid: child.pid, exited });
    });
    child.once('exit', (code) => {
      reject(new Error(`holder exited early (${String(code)})`));
    });
  });
}

describe('holdHeavy: one heavy run on the machine at a time (lock.ts)', () => {
  it('lives in a per-user folder, outside any checkout', () => {
    expect(heavyLock('/Users/someone')).toBe('/Users/someone/.cache/makan/heavy.lock');
  });

  it('takes nothing on CI', () => {
    const lock = freshLock();
    holdHeavy('gate', { lock, env: { CI: 'true' } })();
    expect(existsSync(lock)).toBe(false);
  });

  it('takes a free lock at once, names its holder, and hands the lock to its children through the environment', () => {
    const lock = freshLock();
    const env: NodeJS.ProcessEnv = {};
    const said: string[] = [];
    const release = holdHeavy('pnpm run ci', { lock, env, say: (line) => said.push(line) });
    expect(said).toEqual([]);
    expect(ownerOf(lock)).toMatchObject({ pid: process.pid, what: 'pnpm run ci', cwd: process.cwd() });
    expect(env[HEAVY_HOLDER]).toBe(String(process.pid));
    release();
    expect(existsSync(lock)).toBe(false);
  });

  it('does not wait for the lock its parent holds: the gate runs vitest, vitest runs verify', () => {
    const lock = freshLock();
    const env: NodeJS.ProcessEnv = {};
    const release = holdHeavy('pnpm run ci', { lock, env });
    const said: string[] = [];
    const inner = holdHeavy('vitest', { lock, env: { ...env }, say: (line) => said.push(line), poll: 10, sleep: () => expect.fail('waited for its own parent') });
    inner();
    expect(said).toEqual([]);
    expect(existsSync(lock)).toBe(true);
    release();
  });

  it('queues behind a live holder, says who it waits for, and runs once that holder exits', async () => {
    const lock = freshLock();
    const other = await holder(lock, 1500);
    const said: string[] = [];
    const started = performance.now();
    const release = holdHeavy('playwright', { lock, env: {}, say: (line) => said.push(line), poll: 100 });
    expect(performance.now() - started).toBeGreaterThan(500);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(`waiting for the other run (pid ${String(other.pid)}, ${process.cwd()})`);
    expect(ownerOf(lock).pid).toBe(process.pid);
    release();
    await other.exited;
  });

  it('takes over a lock whose process is gone, without waiting', () => {
    const lock = freshLock();
    const gone = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' });
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, 'owner.json'), JSON.stringify({ host: hostname(), pid: Number(gone.stdout.trim()), what: 'a killed gate', cwd: '/gone' }));
    const release = holdHeavy('gate', { lock, env: {}, sleep: () => expect.fail('waited for a dead process') });
    expect(ownerOf(lock).pid).toBe(process.pid);
    release();
  });

  it('takes over a lock whose pid now belongs to another process, without waiting', async () => {
    const lock = freshLock();
    const stranger = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
    const exited = new Promise<void>((resolve) => {
      stranger.once('exit', () => {
        resolve();
      });
    });
    try {
      mkdirSync(lock, { recursive: true });
      writeFileSync(join(lock, 'owner.json'), JSON.stringify({ host: hostname(), pid: stranger.pid, started: Date.now() - 86_400_000, what: 'a killed gate', cwd: '/gone' }));
      const release = holdHeavy('gate', { lock, env: {}, sleep: () => expect.fail('waited for a process that is not the owner') });
      expect(ownerOf(lock).pid).toBe(process.pid);
      release();
    } finally {
      stranger.kill();
      await exited;
    }
  });

  it('queues behind a live holder whatever locale the waiting run has, so ps prints a date it can read', async () => {
    const lock = freshLock();
    const other = await holder(lock, 800);
    const locale = process.env['LC_ALL'];
    process.env['LC_ALL'] = 'zh_CN.UTF-8';
    try {
      const said: string[] = [];
      const release = holdHeavy('vitest', { lock, env: {}, say: (line) => said.push(line), poll: 50 });
      expect(said[0]).toContain('waiting for the other run');
      release();
    } finally {
      if (locale === undefined) delete process.env['LC_ALL'];
      else process.env['LC_ALL'] = locale;
      await other.exited;
    }
  });

  it('queues behind a parent marker that names a process that no longer holds the lock', async () => {
    const lock = freshLock();
    const other = await holder(lock, 800);
    const said: string[] = [];
    const release = holdHeavy('vitest', { lock, env: { [HEAVY_HOLDER]: '1' }, say: (line) => said.push(line), poll: 50 });
    expect(said[0]).toContain('waiting for the other run');
    release();
    await other.exited;
  });

  it('runs without the lock, saying so once, when its folder cannot be written', () => {
    const folder = mkdtempSync(join(tmpdir(), 'makan-heavy-'));
    const dead = Number(spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout);
    mkdirSync(join(folder, 'dead.lock'));
    writeFileSync(join(folder, 'dead.lock', 'owner.json'), JSON.stringify({ host: hostname(), pid: dead, what: 'killed gate' }));
    chmodSync(folder, 0o555);
    try {
      for (const lock of [join(folder, 'heavy.lock'), join(folder, 'cache', 'heavy.lock'), join(folder, 'dead.lock')]) {
        const said: string[] = [];
        const env: NodeJS.ProcessEnv = {};
        holdHeavy('vitest', { lock, env, say: (line) => said.push(line), sleep: () => expect.fail('waited on a lock it can never make') })();
        expect(said).toEqual([`vitest: cannot take the heavy lock ${lock} (EACCES), running without it`]);
        expect(env[HEAVY_HOLDER]).toBeUndefined();
      }
    } finally {
      chmodSync(folder, 0o755);
    }
  });
});

describe('targetedRun: a run of a few named tests takes no lock, a full run does', () => {
  it('names a test file or folder: targeted', () => {
    expect(targetedRun(['run', 'tools/gate/src/lock.test.ts'])).toBe(true);
    expect(targetedRun(['test', 'features/some-feature/e2e/'])).toBe(true);
    expect(targetedRun(['test', 'sign-up.spec.ts', '--project', 'desktop'])).toBe(true);
  });

  it('names no test path: the whole suite, so it queues', () => {
    expect(targetedRun(['run'])).toBe(false);
    expect(targetedRun(['test'])).toBe(false);
    expect(targetedRun(['test', '--project', 'desktop', '--workers=2'])).toBe(false);
    expect(targetedRun(['run', '--reporter=dot'])).toBe(false);
  });
});

describe('holdFullRun: a test runner\'s config queues only the runner\'s own full run', () => {
  const VITEST = '/repo/node_modules/.pnpm/vitest@5/node_modules/vitest/vitest.mjs';
  const PLAYWRIGHT = '/repo/node_modules/.pnpm/@playwright+test@1/node_modules/@playwright/test/cli.js';

  it('holds the lock for `vitest run` and `playwright test` over the whole suite', () => {
    for (const [runner, argv] of [['vitest', ['node', VITEST, 'run']], ['playwright test', ['node', PLAYWRIGHT, 'test']]] as const) {
      const lock = freshLock();
      holdFullRun(runner, argv, { lock, env: {} });
      expect(ownerOf(lock)).toMatchObject({ pid: process.pid, what: runner });
      rmSync(lock, { recursive: true });
    }
  });

  it('takes nothing when another tool loads the config (knip), in a worker, for named tests, or for an interactive watch', () => {
    const lock = freshLock();
    holdFullRun('vitest', ['node', '/repo/node_modules/knip/bin/knip.js', '--reporter', 'json'], { lock, env: {} });
    holdFullRun('playwright test', ['node', '/repo/node_modules/knip/bin/knip.js'], { lock, env: {} });
    holdFullRun('vitest', ['node', VITEST, 'run'], { lock, env: { VITEST_WORKER_ID: '1' } });
    holdFullRun('playwright test', ['node', PLAYWRIGHT, 'test'], { lock, env: { TEST_WORKER_INDEX: '0' } });
    holdFullRun('vitest', ['node', VITEST, 'run', 'tools/gate/src/lock.test.ts'], { lock, env: {} });
    holdFullRun('vitest', ['node', VITEST], { lock, env: {}, interactive: true });
    expect(existsSync(lock)).toBe(false);
  });
});
