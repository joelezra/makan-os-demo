import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices, type Project } from '@playwright/test';
import { holdFullRun } from '@makan/gate/lock';
import { workersFor } from '@makan/gate/runner';
import { E2E } from './e2e/fixture.ts';

/**
 * The product's pages as journeys, against the real cloud composition
 * (e2e/server.ts: PGlite in memory, every seam on its emulator adapter,
 * the built command center served by the cloud). Two projects: a 360 px
 * phone with touch, the size a public page opens on, and a desktop browser;
 * the tests tagged with a product journey (`journey()`, e2e/fixture.ts) run
 * on desktop in project journeys instead, recorded, two at a time after
 * the phone, and e2e/videos.reporter.ts keeps each video for the showroom;
 * then project drills, the `*.drill.spec.ts` journeys that arm a seam's
 * emulator scenario for the whole server, alone in one worker after the
 * rest; then project dev, the `*.dev.spec.ts` journeys against `pnpm dev`;
 * and project station-web, the `*.station.spec.ts` checks of the station app
 * (packages/station's web export, e2e/station.ts) at each screen size a
 * feature lists, in one worker that builds the export once.
 *
 * `pnpm e2e` (root) builds the app first. One server for the run; the
 * journeys use their own data, so they run in parallel.
 *
 * The journeys are this shell's e2e/ and every feature's e2e surface
 * (tools/features/layout.json), so testDir is the repository root; the
 * server, test-results/ and the report stay beside this file.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const AT_ROOT = `^${ROOT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
const JOURNEYS = ['packages/command-center/e2e', 'features/[^/]+/e2e'];
/** Spec files under the journey folders, anchored at the root, so a copy elsewhere (the probe tree) is no journey. */
const specsUnder = (suffix: string) => new RegExp(`${AT_ROOT}(${JOURNEYS.join('|')})/.+${suffix}$`);
/** Journeys against `pnpm dev` started as a person would (e2e/dev-process.ts): `*.dev.spec.ts`. */
const DEV = specsUnder('\\.dev\\.spec\\.ts');
/** Journeys that arm a seam scenario (the SMS gateway down) on the one server, which every other journey's sends would meet: `*.drill.spec.ts`. */
const DRILLS = specsUnder('\\.drill\\.spec\\.ts');
/** The station app in a browser (e2e/station.ts: its web export, built once, served static), at the screen sizes a feature lists: `*.station.spec.ts`. */
const STATION = specsUnder('\\.station\\.spec\\.ts');
const SHOTS = new RegExp(`${AT_ROOT}(${JOURNEYS.join('|')})/shots/.+\\.spec\\.ts$`);

const PROJECTS: readonly Project[] = [
  { name: 'phone-360', testIgnore: [DEV, DRILLS, STATION, SHOTS], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 }, browserName: 'chromium' } },
  { name: 'desktop', testIgnore: [DEV, DRILLS, STATION, SHOTS], grepInvert: /@journey/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
  // Recorded for the showroom (e2e/videos.reporter.ts) off CI only: CI keeps no video, and encoding one costs the runner CPU.
  { name: 'journeys', testIgnore: [DEV, DRILLS, STATION, SHOTS], grep: /@journey/, workers: 2, dependencies: ['phone-360'], use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, video: process.env['CI'] !== undefined ? 'off' : 'on' } },
  { name: 'drills', testMatch: DRILLS, workers: 1, dependencies: ['phone-360', 'desktop', 'journeys'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 }, browserName: 'chromium' } },
  // `pnpm dev` rebuilds dist/, which the e2e server serves: after the others, in one worker, so one `pnpm dev` serves every dev journey.
  { name: 'dev', testMatch: DEV, workers: 1, dependencies: ['phone-360', 'desktop', 'journeys', 'drills'], use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
  // Each spec sets the viewport per screen size; one worker, so the station's web export is built once.
  { name: 'station-web', testMatch: STATION, workers: 1, timeout: 120_000, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, video: process.env['CI'] !== undefined ? 'off' : 'on' } },
];

const SHOTS_PROJECT: Project = { name: 'shots', testMatch: SHOTS, workers: 1, timeout: 300_000, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } };

/** Every project this config defines: the default run's, and shots, which runs only when MAKAN_E2E_PROJECTS names it (.github/workflows/shots.yml). */
export const ALL_PROJECTS: readonly Project[] = [...PROJECTS, SHOTS_PROJECT];

/**
 * The projects of this run: every one but shots, or those MAKAN_E2E_PROJECTS names (comma-separated), which CI's browser jobs set
 * (tools/gate/src/steps.ts BROWSER_JOBS) to split the projects across runners. Each job runs its own server, so a
 * project waits only on the projects its own run holds: the dependencies order the projects that share one server.
 */
export function projectsFor(only: string | undefined): Project[] {
  if (only === undefined || only === '') return [...PROJECTS];
  const names = only.split(',');
  const unknown = names.filter((name) => !ALL_PROJECTS.some((project) => project.name === name));
  if (unknown.length > 0) throw new Error(`MAKAN_E2E_PROJECTS names no project ${unknown.join(', ')} (packages/command-center/playwright.config.ts)`);
  return ALL_PROJECTS.filter((project) => names.includes(project.name ?? '')).map((project) => ({ ...project, dependencies: (project.dependencies ?? []).filter((name) => names.includes(name)) }));
}

/**
 * The shard of this run: none, or the `<current>/<total>` MAKAN_E2E_SHARD names, which a sharded CI browser job sets
 * (tools/gate/src/steps.ts BROWSER_JOBS). Under a shard Playwright passes a run that finds no tests, so the gate lists
 * the same tests unsharded first (its e2e:list step).
 */
export function shardOf(shard: string | undefined): { readonly current: number; readonly total: number } | null {
  if (shard === undefined || shard === '') return null;
  const [current, total] = (/^(\d+)\/(\d+)$/.exec(shard) ?? []).slice(1).map(Number);
  if (current === undefined || total === undefined || current < 1 || current > total) throw new Error(`MAKAN_E2E_SHARD is ${shard}, not <current>/<total> with 1 <= current <= total (packages/command-center/playwright.config.ts)`);
  return { current, total };
}

// Off CI, a full run queues for the machine (tools/gate/src/lock.ts holdFullRun).
holdFullRun('playwright test');

export default defineConfig({
  testDir: ROOT,
  testMatch: specsUnder('\\.spec\\.ts'),
  fullyParallel: true,
  // One cloud process serves every worker. Off CI a quarter of the CPUs and on a rented CI runner every one but one (tools/gate/src/runner.ts);
  // the Mac's CI runner every CPU up to 4 (2 on a private repo's runner, where half was 1 worker and 12 minutes).
  workers: workersFor(process.env, availableParallelism()) ?? Math.max(1, Math.min(4, availableParallelism())),
  forbidOnly: process.env['CI'] !== undefined,
  retries: process.env['CI'] !== undefined ? 1 : 0,
  reporter: process.env['CI'] !== undefined ? [['list'], ['html', { open: 'never' }], ['./e2e/videos.reporter.ts']] : [['list'], ['./e2e/videos.reporter.ts']],
  use: { baseURL: `http://localhost:${String(E2E.port)}`, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: projectsFor(process.env['MAKAN_E2E_PROJECTS']),
  shard: shardOf(process.env['MAKAN_E2E_SHARD']),
  webServer: {
    command: 'node e2e/server.ts',
    url: `http://localhost:${String(E2E.port)}/api/health`,
    reuseExistingServer: false,
    stdout: 'pipe',
    timeout: 60_000,
  },
});
