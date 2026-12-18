import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/**
 * Setup copied the runner's files with cp, which keeps the mode of a file it
 * overwrites: a runner.sh first installed at 644 stayed 644 after every later
 * setup. launchd runs it through /bin/bash, but calling it directly
 * (`runner.sh status`) failed with permission denied. Installing over such a copy must leave
 * runner.sh executable and the rest not. Only the copy step runs, into a
 * throwaway HOME: never launchd, Docker or the live runner.
 */
const RUNNER = new URL('../../ci-runner/runner.sh', import.meta.url).pathname;

it('re-installing the CI runner over a 644 runner.sh leaves it at 755', () => {
  const home = mkdtempSync(join(tmpdir(), 'ci-runner-home-'));
  const installed = join(home, 'Library/Application Support/makan-ci-runner');
  mkdirSync(installed, { recursive: true });
  for (const [file, mode] of [['runner.sh', 0o644], ['entrypoint.sh', 0o755]] as const) {
    writeFileSync(join(installed, file), 'an earlier copy\n');
    chmodSync(join(installed, file), mode);
  }

  execFileSync('bash', ['-c', 'source "$1" && install_files', '_', RUNNER], { env: { ...process.env, HOME: home } });

  const mode = (file: string) => (statSync(join(installed, file)).mode & 0o777).toString(8);
  expect({ runner: mode('runner.sh'), entrypoint: mode('entrypoint.sh'), dockerfile: mode('Dockerfile') })
    .toEqual({ runner: '755', entrypoint: '644', dockerfile: '644' });
});

/**
 * Every slot ran on the same first 8 CPUs with 6 GiB, and the lint of a big
 * branch (#231) peaked at 6.2 GiB: the kernel killed ESLint and the gate
 * printed nothing. Each slot now gets CPUs of its own (MAKAN_RUNNER_CPUS per
 * slot, default 4), so two jobs at once leave the rest of the Docker VM to
 * the Mac, and 8 GiB by default (two fit Docker Desktop's 20 GB with room to spare).
 */
it('gives each runner slot its own CPUs, as many as MAKAN_RUNNER_CPUS asks, within the Docker VM', () => {
  const cpus = (slot: number, count: string, ncpu: number) =>
    execFileSync('bash', ['-c', 'source "$1" && slot_cpus "$2" "$3" "$4"', '_', RUNNER, String(slot), count, String(ncpu)], { encoding: 'utf8' }).trim();
  expect([cpus(1, '4', 12), cpus(2, '4', 12)]).toEqual(['0-3', '4-7']);
  expect(cpus(3, '4', 12)).toBe('8-11');
  // A VM with fewer CPUs than the slots ask for: the slots share what there is rather than naming a CPU the VM lacks.
  expect([cpus(1, '4', 6), cpus(2, '4', 6)]).toEqual(['0-3', '2-5']);
  expect(cpus(1, '4', 2)).toBe('0-1');
});

it('refuses an old cpuset-style MAKAN_RUNNER_CPUS instead of giving every slot all CPUs', () => {
  const check = (value: string) => spawnSync('bash', ['-c', 'source "$1" && check_cpus', '_', RUNNER], { encoding: 'utf8', env: { ...process.env, MAKAN_RUNNER_CPUS: value } });
  const old = check('0-7');
  expect(old.status).toBe(1);
  expect(old.stderr).toContain("MAKAN_RUNNER_CPUS is '0-7', but it is now the CPUs per slot, a count such as 4: re-run setup with it unset or set to a count");
  expect(check('4').status).toBe(0);
  expect(check('0').status).toBe(1);
});

it('caps each runner container at 8 GiB unless MAKAN_RUNNER_MEMORY says otherwise', () => {
  const memory = (env: Record<string, string>) => execFileSync('bash', ['-c', 'source "$1" && printf %s "$MEMORY"', '_', RUNNER], { encoding: 'utf8', env: { ...process.env, ...env } });
  expect(memory({})).toBe('8g');
  expect(memory({ MAKAN_RUNNER_MEMORY: '12g' })).toBe('12g');
});
