import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cacheBase, takeSlot } from './cache.ts';
import { freePort } from './free-port.ts';
import { holdHeavy } from './lock.ts';
import { workersFor } from './runner.ts';
import { JOBS, STEPS, TIERS, changeOf, planOf, withBase, type Change, type Facts, type Job, type Step, type Tier, type Uses } from './steps.ts';

/**
 * `pnpm run ci [--tier static|push|merge] [--base <ref>] [--job <job>]`: the steps
 * the tier and the change call for (steps.ts), in order, stopping at the
 * first red one. Without `--tier` it is the merge tier, every step; without
 * `--base` (or a base git cannot read, or on main) the change is everything;
 * `--job` keeps one CI job's steps (ci.yml's matrix). Exit code: 0 green, 2
 * for flags it does not take, else the failing step's. Off CI every tier but
 * static first waits its turn for the machine's heavy lock (lock.ts holdHeavy).
 */
export function runGate(steps: readonly Step[], env: NodeJS.ProcessEnv): number {
  for (const [i, step] of steps.entries()) {
    const args = ['run', step.script, ...(step.args ?? [])];
    const vars = Object.entries(step.env ?? {}).map(([name, value]) => `${name}=${value} `);
    process.stdout.write(`\ngate ${String(i + 1)}/${String(steps.length)}: ${vars.join('')}pnpm ${args.join(' ')}  (${step.why})\n`);
    const started = performance.now();
    const { status } = spawnSync('pnpm', args, { stdio: 'inherit', env: { ...env, ...step.env } });
    process.stdout.write(`gate time: ${step.script} ${((performance.now() - started) / 1000).toFixed(1)} s\n`);
    if (status !== 0) {
      process.stderr.write(`\ngate: red at ${step.script} (exit ${String(status)})\n`);
      return status ?? 1;
    }
  }
  process.stdout.write(`\ngate: green, ${String(steps.length)} steps\n`);
  return 0;
}

/**
 * The steps' environment: without the GIT_ variables a git hook exports (which
 * point git at the pushing repository), but with config given as GIT_CONFIG_COUNT,
 * GIT_CONFIG_KEY_<n> and GIT_CONFIG_VALUE_<n>: ci.yml trusts the checkout that
 * way in Playwright's image, where the job runs as root over a folder the
 * runner's user owns, so `vite build` can read the commit. And,
 * off CI with no E2E_PORT given, the e2e server on `port` (a free one) rather
 * than the fixture's 4173, so two gates at once, or a gate beside a running
 * e2e or dev server, never collide. CI keeps 4173. Off CI and on a rented CI
 * runner it also sets MAKAN_WORKERS to the cores the tests may use (runner.ts).
 */
export function gateEnv(env: NodeJS.ProcessEnv, port: number, cores: number = availableParallelism()): NodeJS.ProcessEnv {
  const steps = Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('GIT_') || /^GIT_CONFIG_(?:COUNT|KEY_\d+|VALUE_\d+)$/.test(name)));
  const workers = workersFor(env, cores);
  const withWorkers = workers === undefined ? steps : { ...steps, MAKAN_WORKERS: String(workers) };
  return env['CI'] !== undefined || env['E2E_PORT'] !== undefined ? withWorkers : { ...withWorkers, E2E_PORT: String(port) };
}

/**
 * With a cache folder (cache.ts cacheBase: off CI one per user, shared by
 * every clone), the steps get MAKAN_CACHE_SLOT, one slot of it this gate holds
 * until it exits (cache.ts); typecheck starts from it, and lint does off CI.
 * On main they run cold and write the cache again (MAKAN_CACHE_REFRESH), so
 * what main ships was always checked from nothing.
 */
export function cacheEnv(env: NodeJS.ProcessEnv, refresh: boolean): NodeJS.ProcessEnv {
  const base = cacheBase(env);
  if (base === undefined) return env;
  const slot = takeSlot(base);
  process.stdout.write(slot === null ? `gate: no cache slot in ${base} (every slot in use, or the folder cannot be written), running uncached\n` : `gate: cache ${slot.dir}${refresh ? ' (refresh: cold run, then saved)' : ''}\n`);
  if (slot === null) return env;
  return { ...env, MAKAN_CACHE_SLOT: slot.dir, ...(refresh ? { MAKAN_CACHE_REFRESH: '1' } : {}) };
}

export type GateFlags = { readonly tier: Tier; readonly base?: string; readonly job?: Job } | { readonly usage: string };

const isJob = (name: string): name is Job => (JOBS as readonly string[]).includes(name);
const isTier = (name: string): name is Tier => (TIERS as readonly string[]).includes(name);

export function gateFlags(argv: readonly string[]): GateFlags {
  let tier: Tier = 'merge';
  let base: string | undefined;
  let job: Job | undefined;
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value = ''] = [argv[i], argv[i + 1]];
    if (flag === '--tier' && isTier(value)) tier = value;
    else if (flag === '--base' && value !== '') base = value;
    else if (flag === '--job' && isJob(value)) job = value;
    else return { usage: `usage: pnpm run ci [--tier ${TIERS.join('|')}] [--base <ref>] [--job ${JOBS.join('|')}]` };
  }
  return { tier, ...(base !== undefined && { base }), ...(job !== undefined && { job }) };
}

/**
 * What changed on this branch against `base`, read from git: everything on main, without a base, or when git cannot answer.
 * `ref` is CI's GITHUB_REF, passed by the caller (undefined: no ref), never read here: a default read from the environment made a test's answer depend on the CI it ran on.
 */
export function changeAgainst(base: string | undefined, git: (args: readonly string[]) => string | null, ref: string | undefined, uses: Uses = new Map()): { readonly change: Change; readonly why: string } {
  if (git(['rev-parse', '--abbrev-ref', 'HEAD']) === 'main' || ref === 'refs/heads/main') return { change: { kind: 'everything' }, why: 'on main' };
  if (base === undefined) return { change: { kind: 'everything' }, why: 'no --base' };
  const listed = git(['diff', '--name-only', `${base}...HEAD`]);
  if (listed === null) return { change: { kind: 'everything' }, why: `git cannot diff against ${base}` };
  const paths = listed.split('\n').filter((path) => path !== '');
  return { change: changeOf(paths, { onMain: false, uses }), why: `${String(paths.length)} files changed against ${base}` };
}

const REPO_ROOT = new URL('../../../', import.meta.url).pathname;
const CODE = /\.tsx?$/;
/** A feature's folder: not features/_template, not the workspace's node_modules. */
const FEATURE_NAME = /^[a-z][a-z0-9-]*$/;

/** Which features each feature's code imports, read from its import specifiers (`../../organisation/...`). */
export function featureUses(root: string = REPO_ROOT): Uses {
  const dir = join(root, 'features');
  const names = featureNames(root);
  return new Map(
    names.map((name) => {
      const sources = readdirSync(join(dir, name), { recursive: true, encoding: 'utf8' }).filter((file) => CODE.test(file) && !file.includes('node_modules')).map((file) => readFileSync(join(dir, name, file), 'utf8'));
      return [name, new Set(names.filter((other) => other !== name && sources.some((source) => new RegExp(`from '(?:\\.\\./)+${other}/`).test(source))))];
    }),
  );
}

/** The feature folders: not features/_template, not the workspace's node_modules. */
function featureNames(root: string): readonly string[] {
  return readdirSync(join(root, 'features'), { withFileTypes: true }).filter((entry) => entry.isDirectory() && FEATURE_NAME.test(entry.name)).map((entry) => entry.name);
}

const COMMAND_CENTER = join(REPO_ROOT, 'packages/command-center');
const IN_FEATURE = /^features\/([^/]+)\/e2e\//;

/** Playwright's list as its JSON reporter gives it: a suite per file and per describe block, each test once per project that runs it. */
export interface ListedSuite {
  readonly specs: readonly { readonly file: string; readonly tests: readonly { readonly projectName: string }[] }[];
  readonly suites?: readonly ListedSuite[];
}

/** Per feature, the Playwright projects that list a test of it; a feature of which no project lists a test is absent. */
export function listedProjects(suites: readonly ListedSuite[] = playwrightList()): ReadonlyMap<string, ReadonlySet<string>> {
  const listed = new Map<string, Set<string>>();
  const walk = (suite: ListedSuite): void => {
    for (const spec of suite.specs) {
      const feature = IN_FEATURE.exec(spec.file)?.[1];
      if (feature !== undefined) for (const test of spec.tests) listed.set(feature, (listed.get(feature) ?? new Set()).add(test.projectName));
    }
    suite.suites?.forEach(walk);
  };
  suites.forEach(walk);
  return listed;
}

/** Playwright's own command line, run by node itself: under `pnpm exec` a timeout's kill reaches pnpm and leaves Playwright running, the gate still waiting on it. Resolved per list, so a gate run that never lists needs no Playwright. */
const playwrightCli = (): string => createRequire(join(COMMAND_CENTER, 'package.json')).resolve('@playwright/test/cli');

/** How long the list may take: about 2 s on CI, so only a hung one reaches it. */
const LIST_TIMEOUT_MS = 2 * 60_000;

/**
 * Every feature's tests as Playwright lists them, every project unsharded (the
 * run's MAKAN_E2E_ variables left out); a list that fails, or hangs past
 * `timeout`, throws, so the gate goes red instead of waiting out the job.
 */
export function playwrightList({ cli = playwrightCli(), timeout = LIST_TIMEOUT_MS }: { readonly cli?: string; readonly timeout?: number } = {}): readonly ListedSuite[] {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('MAKAN_E2E_')));
  // The `features/` filter keeps the features' tests, and makes the run a targeted one, which takes no heavy lock (lock.ts targetedRun).
  const run = spawnSync(process.execPath, [cli, 'test', '--list', '--reporter=json', 'features/'], { cwd: COMMAND_CENTER, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout, killSignal: 'SIGKILL' });
  if (run.error !== undefined) throw new Error(`playwright test --list in ${COMMAND_CENTER} failed: ${run.error.message}`);
  if (run.status !== 0) throw new Error(`playwright test --list exited ${String(run.status)} in ${COMMAND_CENTER}:\n${run.stderr}${run.stdout}`);
  return (JSON.parse(run.stdout) as { readonly suites: readonly ListedSuite[] }).suites;
}

/**
 * The features that declare a page (a route in their values entry) and are
 * not `tested`, the features of which Playwright lists a test (an e2e/ folder
 * with no spec in it is no test). A page is what a browser test drives, so
 * gate.test holds this list empty. An entry that is missing or does not load
 * counts as declaring pages, so a mistake here is red, never silent.
 */
export async function pagesWithoutBrowserTests(tested: ReadonlySet<string>, root: string = REPO_ROOT): Promise<readonly string[]> {
  const paged = await Promise.all(
    featureNames(root).map(async (name) => {
      try {
        const { routes } = (await import(pathToFileURL(join(root, 'features', name, 'domain', 'values.ts')).href)) as { readonly routes?: unknown };
        return typeof routes === 'object' && routes !== null && Object.keys(routes).length === 0 ? [] : [name];
      } catch {
        return [name];
      }
    }),
  );
  return paged.flat().filter((name) => !tested.has(name)).sort();
}

function gitOut(args: readonly string[]): string | null {
  const run = spawnSync('git', args, { encoding: 'utf8' });
  return run.status === 0 ? run.stdout.trim() : null;
}

function said(change: Change): string {
  switch (change.kind) {
    case 'everything':
      return 'everything';
    case 'docs':
      return 'docs only';
    case 'features':
      return `only features/${change.features.join(', features/')}`;
  }
}

if (import.meta.main) {
  const flags = gateFlags(process.argv.slice(2));
  if ('usage' in flags) {
    process.stderr.write(`${flags.usage}\n`);
    process.exit(2);
  }
  if (flags.tier !== 'static') holdHeavy(`pnpm run ci ${process.argv.slice(2).join(' ')}`.trim());
  const { change, why } = changeAgainst(flags.base, gitOut, process.env['GITHUB_REF'], featureUses());
  // Playwright lists the tests only when a feature-scoped browser step asks, never on the static tier or outside a browser job.
  let listed: ReadonlyMap<string, ReadonlySet<string>> | undefined;
  const facts: Facts = { listedIn: (feature) => (listed ??= listedProjects()).get(feature) ?? new Set() };
  const plan = withBase(planOf(flags.tier, change, facts, flags.job), flags.base);
  process.stdout.write(`gate: ${flags.tier} tier${flags.job === undefined ? '' : `, job ${flags.job}`}, change ${said(change)} (${why}): ${String(plan.length)} of ${String(STEPS.length)} steps\n`);
  process.exit(runGate(plan, cacheEnv(gateEnv(process.env, await freePort()), why === 'on main')));
}
