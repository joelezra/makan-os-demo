import { join } from 'node:path';

/** The Mac's CI runners are named makan-mac-<slot>-<time> (tools/ci-runner/runner.sh). */
export const MAC_RUNNER = 'makan-mac-';

/**
 * A CI runner that is not the Mac's: a fresh VM (GitHub's, or Ubicloud's, which counts as self-hosted) that runs
 * nothing but this job. The Mac's container shares the machine with Joel's work, so it keeps the configs' own caps.
 */
export function onRentedRunner(env: NodeJS.ProcessEnv): boolean {
  return env['CI'] !== undefined && !(env['RUNNER_NAME'] ?? '').startsWith(MAC_RUNNER);
}

/**
 * The test workers vitest.config.ts, packages/command-center/playwright.config.ts and `pnpm features check`'s
 * verify lanes run (the gate hands them on as MAKAN_WORKERS). MAKAN_WORKERS when set. On a rented runner: every
 * core but one, left for the cloud server the e2e workers share, since the configs' own caps left most of it idle
 * (run 45207265555: 4 Playwright workers on 16 cores). Off CI: a quarter of the cores, two at least (3 on Joel's
 * 15-core Mac), so the one heavy run lock.ts lets through leaves the machine to its owner. On the Mac's CI runner,
 * undefined: each config keeps its own cap.
 */
export function workersFor(env: NodeJS.ProcessEnv, cores: number): number | undefined {
  const given = Number(env['MAKAN_WORKERS']);
  if (Number.isInteger(given) && given > 0) return given;
  if (onRentedRunner(env)) return Math.max(2, cores - 1);
  return env['CI'] === undefined ? Math.max(2, Math.floor(cores / 4)) : undefined;
}

/** workersFor off CI only: on CI, undefined, so `pnpm features check`'s verify lanes keep their memory-aware count and `pos` its lane per CPU. */
export function localWorkers(env: NodeJS.ProcessEnv, cores: number): number | undefined {
  return env['CI'] === undefined ? workersFor(env, cores) : undefined;
}

/** The gate cache's folder name in a rented runner's RUNNER_TEMP: ci.yml's actions/cache restores and saves `${{ runner.temp }}/makan-gate-cache`. */
export const RENTED_CACHE = 'makan-gate-cache';

/**
 * MAKAN_CACHE on a rented runner that sets none: a folder in the job's own temp folder. The VM starts empty,
 * so ci.yml restores it from main's last green run, and saves it from main.
 */
export function rentedCache(env: NodeJS.ProcessEnv): string | undefined {
  const temp = env['RUNNER_TEMP'];
  return onRentedRunner(env) && temp !== undefined && temp !== '' ? join(temp, RENTED_CACHE) : undefined;
}
