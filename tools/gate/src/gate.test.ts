import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { MAC_RUNNER, RENTED_CACHE, localWorkers, rentedCache, workersFor } from './runner.ts';
import { cacheBase } from './cache.ts';
import { lintRuns } from './lint.ts';
import { changeAgainst, featureUses, gateEnv, gateFlags, listedProjects, pagesWithoutBrowserTests, playwrightList, runGate, type ListedSuite } from './main.ts';
import { freePort } from './free-port.ts';
import { evaluate } from './expression.ts';
import { BROWSER_JOBS, JOBS, STEPS, changeOf, planOf, withBase, withDependents, type BrowserRun, type Change, type Facts, type Job as GateJob, type Step, type Tier } from './steps.ts';

/**
 * CI never ran, ci.yml and `pnpm ci` listed different steps, and unit 3
 * skipped test:pg because it needed a database. The gate is one list; CI and
 * the pre-push hook run it and nothing else; test:pg brings its own Postgres
 * and never touches DATABASE_URL.
 */
const REPO_ROOT = new URL('../../../', import.meta.url).pathname;
const POSTGRES = join(REPO_ROOT, 'tools/gate/src/postgres.ts');
const read = (path: string) => readFileSync(`${REPO_ROOT}${path}`, 'utf8');
const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
const everything: Change = { kind: 'everything' };
/** Facts where Playwright lists, per feature, a test in these projects. */
const listing = (projects: Readonly<Record<string, readonly string[]>>): Facts => ({ listedIn: (feature) => new Set(projects[feature] ?? []) });
const noSpecs = listing({});
const browserJobs = JOBS.filter((job) => job in BROWSER_JOBS);
const shown = (steps: readonly Step[]) => steps.map((step) => [step.script, ...(step.args ?? [])].join(' '));
const COMMAND_CENTER = join(REPO_ROOT, 'packages/command-center');
type Project = { readonly name?: string; readonly dependencies?: readonly string[] };
const config = async () => (await import(`${COMMAND_CENTER}/playwright.config.ts`)) as { projectsFor: (only: string | undefined) => readonly Project[]; shardOf: (shard: string | undefined) => { current: number; total: number } | null };
const withoutShard = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('MAKAN_E2E_')));
/** The tests Playwright lists for these projects and shard (none named: every project, unsharded), one `[project] › file:line:column › title` line each. */
const listed = (vars: Readonly<Record<string, string>>): string[] =>
  execFileSync('pnpm', ['exec', 'playwright', 'test', '--list', '--reporter=list'], { cwd: COMMAND_CENTER, env: { ...withoutShard(process.env), ...vars }, encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('['));

describe('one gate', () => {
  it('`pnpm run ci` runs tools/gate, and every step is a root script', () => {
    expect(scripts['ci']).toBe('node tools/gate/src/main.ts');
    expect(STEPS.map((step) => step.script).filter((script) => scripts[script] === undefined)).toEqual([]);
  });

  it('the steps run without the GIT_ variables a git hook exports, so a pre-push gate in a worktree reads each repository a step names, not the pushing one', () => {
    expect(gateEnv({ PATH: '/bin', GIT_DIR: '/repo/.git/worktrees/w', GIT_INDEX_FILE: 'x', E2E_PORT: '4273' }, 5555, 8)).toEqual({ PATH: '/bin', E2E_PORT: '4273', MAKAN_WORKERS: '2' });
  });

  it("the steps keep config given through GIT_CONFIG_COUNT: in Playwright's image the build reads the commit only from a checkout ci.yml trusts that way", () => {
    const trust = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: '*' };
    expect(gateEnv({ PATH: '/bin', CI: 'true', RUNNER_NAME: `${MAC_RUNNER}1-1795445539`, GIT_DIR: '/repo/.git', ...trust }, 5555, 8)).toEqual({ PATH: '/bin', CI: 'true', RUNNER_NAME: `${MAC_RUNNER}1-1795445539`, ...trust });
  });

  it('off CI the e2e server takes a free port, so two gates, or a gate beside a running e2e or dev server, never share 4173; CI keeps the fixed one', () => {
    expect(gateEnv({ PATH: '/bin' }, 5555, 8)).toEqual({ PATH: '/bin', E2E_PORT: '5555', MAKAN_WORKERS: '2' });
    expect(gateEnv({ PATH: '/bin', CI: 'true', RUNNER_NAME: `${MAC_RUNNER}1-1795445539` }, 5555, 10)).toEqual({ PATH: '/bin', CI: 'true', RUNNER_NAME: `${MAC_RUNNER}1-1795445539` });
  });

  it('on a rented CI runner (GitHub or Ubicloud) the tests use every core but one; the Mac\'s CI runner keeps the configs\' caps', () => {
    expect(gateEnv({ CI: 'true', RUNNER_NAME: 'ubicloud-vm-x3m1k' }, 5555, 8)).toMatchObject({ MAKAN_WORKERS: '7' });
    expect(gateEnv({ CI: 'true', RUNNER_NAME: 'GitHub Actions 1000000123' }, 5555, 2)).toMatchObject({ MAKAN_WORKERS: '2' });
    expect(gateEnv({ CI: 'true', RUNNER_NAME: `${MAC_RUNNER}1-1795445539` }, 5555, 10)).not.toHaveProperty('MAKAN_WORKERS');
  });

  it('off CI the tests, the verify lanes and the recipe lanes use a quarter of the cores, two at least, so a heavy run leaves the machine to its owner; MAKAN_WORKERS still wins', () => {
    expect(workersFor({}, 15)).toBe(3);
    expect(workersFor({}, 4)).toBe(2);
    expect(workersFor({ MAKAN_WORKERS: '6' }, 15)).toBe(6);
    expect(workersFor({ CI: 'true', RUNNER_NAME: `${MAC_RUNNER}1-1795445539` }, 15)).toBeUndefined();
    expect(localWorkers({}, 15)).toBe(3);
    expect(localWorkers({ CI: 'true', RUNNER_NAME: 'ubicloud-vm-x3m1k', MAKAN_WORKERS: '15' }, 16)).toBeUndefined();
    expect(gateEnv({ PATH: '/bin' }, 5555, 16)).toMatchObject({ MAKAN_WORKERS: '4' });
    expect(gateEnv({ PATH: '/bin', MAKAN_WORKERS: '1' }, 5555, 16)).toMatchObject({ MAKAN_WORKERS: '1' });
  });

  it('off CI the build cache is one per user, so every clone and worktree starts from the same build state; MAKAN_CACHE names another or, empty, turns it off; CI caches only where the runner says', () => {
    expect(cacheBase({}, '/Users/someone')).toBe('/Users/someone/.cache/makan/gate');
    expect(cacheBase({ MAKAN_CACHE: '/elsewhere' }, '/Users/someone')).toBe('/elsewhere');
    expect(cacheBase({ MAKAN_CACHE: '' }, '/Users/someone')).toBeUndefined();
    expect(cacheBase({ CI: 'true', RUNNER_NAME: `${MAC_RUNNER}1-1795445539` }, '/Users/someone')).toBeUndefined();
    expect(cacheBase({ CI: 'true', RUNNER_NAME: `${MAC_RUNNER}1-1795445539`, MAKAN_CACHE: '/home/runner/.cache/makan-gate' }, '/Users/someone')).toBe('/home/runner/.cache/makan-gate');
    expect(cacheBase({ CI: 'true', RUNNER_NAME: 'ubicloud-vm-x3m1k', RUNNER_TEMP: '/home/runner/work/_temp' }, '/Users/someone')).toBe(`/home/runner/work/_temp/${RENTED_CACHE}`);
  });

  it('a free port is one a server can listen on', async () => {
    const port = await freePort();
    const server = createServer();
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(port, resolve));
    await new Promise((resolve) => server.close(resolve));
    expect(port).toBeGreaterThan(0);
  });

  type Job = { needs?: string | string[]; if?: string; container?: string; env?: Record<string, string>; permissions?: unknown; 'runs-on'?: string; strategy?: { matrix?: { include?: Record<string, string>[] } }; steps?: { uses?: string; if?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, string> }[] };
  const workflow = () => parse(read('.github/workflows/ci.yml')) as { on: unknown; concurrency: unknown; jobs: Record<string, Job> };

  it("ci.yml's gate jobs run the install and `pnpm run ci` for one job, nothing else, once per change but a draft's; `check` passes only when every gate job did; the deploys run only after it: staging from main, live from the live branch and never from main", () => {
    const ci = workflow();
    expect(Object.keys(ci.jobs)).toEqual(['gate', 'check', 'deploy-staging', 'deploy-live']);
    const gate = ci.jobs['gate'];
    expect(gate?.steps?.flatMap((step) => (step.run === undefined ? [] : [step.run.trim()]))).toEqual(['pnpm install --frozen-lockfile', "pnpm run ci --job ${{ matrix.job }} ${{ github.event_name == 'pull_request' && format('--base origin/{0}', github.base_ref) || '' }}"]);
    const check = ci.jobs['check'];
    expect([check?.needs].flat()).toEqual(['gate']);
    expect(check?.steps).toEqual([{ run: 'test "$GATE" = success', env: { GATE: '${{ needs.gate.result }}' } }]);
    expect(check?.permissions).toEqual({});
    for (const job of [gate, check]) {
      expect(JSON.stringify(job)).not.toContain('DATABASE_URL');
      // The runner, rented or the Mac's, gets the code and a token that can only read it: no secret, no write scope.
      expect(JSON.stringify(job)).not.toMatch(/secrets\./);
    }
    expect(gate?.permissions).toEqual({ contents: 'read' });
    expect(gate?.steps?.[0]?.with).toEqual({ 'fetch-depth': 0 });
    const deploys = { 'deploy-staging': ['main', 'tools/deploy/deploy.sh staging', 'makan-os-test'], 'deploy-live': ['live', 'tools/deploy/deploy.sh live', 'makan-os-staging'] } as const;
    for (const [name, [branch, run, project]] of Object.entries(deploys)) {
      const deploy = ci.jobs[name];
      expect([deploy?.needs].flat()).toEqual(['check']);
      expect(deploy?.if).toBe(`github.event_name == 'push' && github.ref == 'refs/heads/${branch}'`);
      expect(deploy?.steps?.at(-1)?.run).toBe(run);
      expect(deploy?.steps?.find((step) => step.with?.['service_account'] !== undefined)?.with?.['service_account']).toBe(`makan-deployer@${project}.iam.gserviceaccount.com`);
    }
    const { workflow_dispatch: dispatch, ...events } = ci.on as Record<string, unknown>;
    expect(events).toEqual({ push: { branches: ['main', 'live'] }, pull_request: { types: ['opened', 'synchronize', 'reopened', 'ready_for_review'] } });
    expect(dispatch).toMatchObject({ inputs: { runs_on: { required: false, default: '' } } });
    // A draft runs nothing (GitHub merges no draft); every other pull request and every push to main or live runs the check.
    const draft = "github.event_name != 'pull_request' || !github.event.pull_request.draft";
    expect(gate?.if).toBe(draft);
    // always(): a failed or cancelled gate job makes `check` red; a skipped `check` would count as passing.
    expect(check?.if).toBe(`always() && (${draft})`);
    expect(ci.concurrency).toEqual({ group: 'ci-${{ github.event_name }}-${{ github.ref }}', 'cancel-in-progress': true });
  });

  it('`check` needs every gate job: each job of ci.yml but `check` and the deploys after it is one `check` needs', () => {
    const ci = workflow();
    const needs = [ci.jobs['check']?.needs].flat();
    const afterCheck = Object.keys(ci.jobs).filter((name) => [ci.jobs[name]?.needs].flat().includes('check'));
    expect(afterCheck).toEqual(['deploy-staging', 'deploy-live']);
    expect(Object.keys(ci.jobs).filter((name) => name !== 'check' && !afterCheck.includes(name))).toEqual(needs);
  });

  it('the gate matrix runs every job of steps.ts exactly once, each on a Ubicloud size; every step runs in exactly one job, the browser steps in every browser job', () => {
    const include = workflow().jobs['gate']?.strategy?.matrix?.include ?? [];
    expect(include.map((entry) => entry['job'])).toEqual([...JOBS]);
    for (const job of JOBS) expect(planOf('merge', everything, noSpecs, job).length, job).toBeGreaterThan(0);
    for (const step of STEPS as readonly Step[]) {
      const holders = JOBS.filter((job) => planOf('merge', everything, noSpecs, job).some((planned) => planned.script === step.script && planned.job === step.job));
      expect(holders, step.script).toEqual(step.job === 'browser' ? browserJobs : [step.job]);
    }
    for (const entry of include) expect(JSON.parse(entry['ubicloud'] ?? '""')).toMatch(/^ubicloud-standard-(2|4|8|16|30)$/);
  });

  it("`--job` keeps one job's steps, and a browser job's browser steps get its projects and the e2e step its shard; together the jobs run the plan once", () => {
    const plan = planOf('merge', everything, noSpecs);
    const others = JOBS.filter((job) => !browserJobs.includes(job));
    const byJob = (job: GateJob) => planOf('merge', everything, noSpecs, job);
    expect([...others.flatMap(byJob), ...byJob('browser-phone-1')].map((step) => step.script).sort()).toEqual(plan.map((step) => step.script).sort());
    expect(shown(byJob('static'))).toEqual(['secrets', 'personal-data', 'suppressions', 'comments check', 'typecheck', 'dead-code', 'site-budget', 'test:pg']);
    expect(shown(byJob('lint'))).toEqual(['lint']);
    expect(shown(byJob('unit'))).toEqual(['pending', 'test']);
    const envs = (job: GateJob) => byJob(job).map((step) => [step.script, step.env]);
    const projects = (names: string) => ({ MAKAN_E2E_PROJECTS: names });
    expect(envs('browser-phone-1')).toEqual([['pending', projects('phone-360')], ['e2e:browsers', projects('phone-360')], ['e2e:list', projects('phone-360')], ['e2e', { ...projects('phone-360'), MAKAN_E2E_SHARD: '1/2' }]]);
    expect(envs('browser-desktop-2')).toEqual([['pending', projects('desktop')], ['e2e:browsers', projects('desktop')], ['e2e:list', projects('desktop')], ['e2e', { ...projects('desktop'), MAKAN_E2E_SHARD: '2/2' }]]);
    expect(envs('browser-journeys')).toEqual(['pending', 'e2e:browsers', 'e2e:list', 'e2e'].map((script) => [script, projects('journeys,station-web')]));
    expect(envs('browser-serial')).toEqual(['pending', 'e2e:browsers', 'e2e:list', 'e2e'].map((script) => [script, projects('drills,dev')]));
    expect(plan.every((step) => step.env === undefined)).toBe(true);
    expect(gateFlags(['--job', 'browser-phone-1', '--base', 'origin/main'])).toEqual({ tier: 'merge', job: 'browser-phone-1', base: 'origin/main' });
    for (const job of JOBS) expect(gateFlags(['--job', job])).toEqual({ tier: 'merge', job });
    for (const bad of [['--job', 'nope'], ['--job'], ['--job', 'browser-phone'], ['--shard', '1/2']]) expect(gateFlags(bad), bad.join(' ')).toHaveProperty('usage');
  });

  it('a feature-scoped run gives browser tests only to the browser jobs whose projects run a spec the changed features hold, with only those features; the other browser jobs, and every one on a docs-only run, run only the pending guard; a docs-only run starts no lint', () => {
    const facts = listing({ menu: ['phone-360', 'desktop'], kds: ['phone-360', 'desktop', 'journeys', 'drills'], till: ['station-web'], 'journey-only': ['phone-360', 'journeys'] });
    const started = (change: Change) => Object.fromEntries(JOBS.map((job) => [job, shown(planOf('merge', change, facts, job))] as const).filter(([, steps]) => steps.length > 0));
    const browser = (...features: string[]) => ['pending', 'e2e:browsers', ...['e2e:list', 'e2e'].map((script) => [script, ...features.map((feature) => `features/${feature}/e2e/`)].join(' '))];
    const guardOnly = Object.fromEntries(browserJobs.map((job) => [job, ['pending']]));
    const shared = (...features: string[]) => ({
      static: ['secrets', 'personal-data', 'suppressions', 'comments check', 'typecheck', 'dead-code', 'site-budget', 'test:pg'],
      lint: ['lint'],
      features: [['features check', ...features.map((feature) => `--feature ${feature}`)].join(' ')],
      unit: ['pending', 'test'],
      ...guardOnly,
    });
    const plain = (...features: string[]) => Object.fromEntries(['browser-phone-1', 'browser-phone-2', 'browser-desktop-1', 'browser-desktop-2'].map((job) => [job, browser(...features)]));
    expect(started({ kind: 'features', features: ['menu'] })).toEqual({ ...shared('menu'), ...plain('menu') });
    expect(started({ kind: 'features', features: ['kds'] })).toEqual({ ...shared('kds'), ...plain('kds'), 'browser-journeys': browser('kds'), 'browser-serial': browser('kds') });
    expect(started({ kind: 'features', features: ['till'] })).toEqual({ ...shared('till'), 'browser-journeys': browser('till') });
    expect(started({ kind: 'features', features: ['menu', 'till'] })).toEqual({ ...shared('menu', 'till'), ...plain('menu'), 'browser-journeys': browser('till') });
    // A spec whose tests are all tagged journey(): Playwright lists them in phone-360 and journeys, never in desktop, so no desktop shard starts to find none.
    expect(started({ kind: 'features', features: ['journey-only'] })).toEqual({ ...shared('journey-only'), 'browser-phone-1': browser('journey-only'), 'browser-phone-2': browser('journey-only'), 'browser-journeys': browser('journey-only') });
    expect(started({ kind: 'features', features: ['bare'] })).toEqual(shared('bare'));
    expect(started({ kind: 'docs' })).toEqual({ static: ['secrets', 'personal-data'], unit: ['pending', 'test'], ...guardOnly });
  });

  it('the browser jobs together run every Playwright project, each in one job or in every shard of one, no shard holding a project with dependencies, each waiting only on projects of its own job, each on its own server', async () => {
    const all = (await config()).projectsFor(undefined);
    const runs = Object.values(BROWSER_JOBS) as readonly BrowserRun[];
    expect([...new Set(runs.flatMap((run) => run.projects))].sort()).toEqual(all.map((project) => project.name).sort());
    for (const { name } of all) {
      const holders = runs.filter((run) => (run.projects as readonly (string | undefined)[]).includes(name));
      const shards = holders.map((run) => run.shard);
      expect(shards, name).toEqual(shards[0] === undefined ? [undefined] : shards.map((_, i) => `${String(i + 1)}/${String(shards.length)}`));
      if (shards.length > 1) expect(holders.every((run) => run.projects.length === 1), name).toBe(true);
    }
    for (const run of runs) {
      const projects = (await config()).projectsFor(run.projects.join(','));
      expect(projects.map((project) => project.name)).toEqual(all.map((project) => project.name).filter((name) => (run.projects as readonly (string | undefined)[]).includes(name)));
      for (const project of projects) expect(project.dependencies, project.name).toEqual((all.find((each) => each.name === project.name)?.dependencies ?? []).filter((name) => (run.projects as readonly string[]).includes(name)));
      if (run.shard !== undefined) expect(all.find((project) => project.name === run.projects[0])?.dependencies ?? [], run.projects[0]).toEqual([]);
    }
    const { projectsFor, shardOf } = await config();
    expect(projectsFor('phone-360,drills').find((project) => project.name === 'drills')?.dependencies).toEqual(['phone-360']);
    expect(() => projectsFor('phone-360,tablet')).toThrow(/tablet/);
    expect([undefined, '', '1/2', '2/2'].map(shardOf)).toEqual([null, null, { current: 1, total: 2 }, { current: 2, total: 2 }]);
    for (const bad of ['0/2', '3/2', '1', 'a/b', '1/2/3']) expect(() => shardOf(bad), bad).toThrow(/MAKAN_E2E_SHARD/);
  });

  it("each sharded project's shards hold its whole test list, each test in one shard", { timeout: 60_000 }, () => {
    const sharded = Object.values(BROWSER_JOBS as Readonly<Record<string, BrowserRun>>).filter((run) => run.shard !== undefined);
    const projects = [...new Set(sharded.map((run) => run.projects.join(',')))];
    expect(projects).toEqual(['phone-360', 'desktop']);
    for (const names of projects) {
      const whole = listed({ MAKAN_E2E_PROJECTS: names });
      const shards = sharded.filter((run) => run.projects.join(',') === names).map((run) => listed({ MAKAN_E2E_PROJECTS: names, MAKAN_E2E_SHARD: run.shard ?? '' }));
      expect(whole.length, names).toBeGreaterThan(100);
      for (const shard of shards) expect(shard.length, names).toBeGreaterThan(0);
      expect(shards.flat().sort(), names).toEqual([...whole].sort());
    }
  });

  it('for every feature of this repository, a run scoped to it starts exactly the browser jobs whose projects list a test of it (listedProjects agrees with Playwright\'s own list)', { timeout: 60_000 }, () => {
    const tests = listed({}).map((line) => /^\[([^\]]+)\] › (\S+?):\d/.exec(line)?.slice(1) ?? []);
    const projects = listedProjects();
    const facts: Facts = { listedIn: (feature) => projects.get(feature) ?? new Set() };
    expect(projects.size).toBeGreaterThan(0);
    for (const feature of readdirSync(join(REPO_ROOT, 'features')).filter((name) => !name.startsWith('_') && name !== 'node_modules')) {
      for (const job of browserJobs) {
        const runs = (BROWSER_JOBS as Readonly<Record<string, BrowserRun>>)[job]?.projects ?? [];
        const listedThere = tests.some(([project, file]) => (runs as readonly (string | undefined)[]).includes(project) && file?.startsWith(`features/${feature}/e2e/`) === true);
        const planned = planOf('merge', { kind: 'features', features: [feature] }, facts, job).some((step) => step.script === 'e2e');
        expect(planned, `${feature} in ${job}`).toBe(listedThere);
      }
    }
  });

  it('every browser job is red on a feature-scoped selection that finds no tests, a sharded one too, where Playwright under `shard` passes', { timeout: 120_000 }, () => {
    const nowhere = 'features/probe-no-specs/e2e/';
    const env = withoutShard(process.env);
    // Playwright's own: under a shard, a run that finds no tests is green, so the shard's own run cannot be the guard.
    expect(spawnSync('pnpm', ['exec', 'playwright', 'test', '--list', nowhere], { cwd: COMMAND_CENTER, env: { ...env, MAKAN_E2E_PROJECTS: 'phone-360', MAKAN_E2E_SHARD: '1/2' }, stdio: 'ignore' }).status).toBe(0);
    const facts = listing({ 'probe-no-specs': ['phone-360', 'desktop', 'journeys', 'station-web', 'drills', 'dev'] });
    for (const job of browserJobs) {
      const steps = planOf('merge', { kind: 'features', features: ['probe-no-specs'] }, facts, job).filter((step) => step.script !== 'e2e:browsers');
      expect(steps.at(-1)?.args, job).toEqual([nowhere]);
      expect(runGate(steps, env), job).not.toBe(0);
    }
  });

  it("a fork's pull request never runs on the Mac's runners, whose pnpm store outlives the job; a Ubicloud label sizes each gate job by its matrix entry and runs `check` on GitHub's ubuntu-latest; every runner but the Mac's sets up Node and restores GitHub's caches", () => {
    type Step = { uses?: string; if?: string };
    const ci = workflow();
    const mac = ['self-hosted', 'linux', 'ARM64', 'makan'];
    const macVar = JSON.stringify(mac);
    const repository = 'joelezraa/makan-os';
    const pullRequest = (head: string) => ({ event_name: 'pull_request', repository, event: { pull_request: { head: { repo: { full_name: head } } } } });
    const push = { event_name: 'push', repository, ref: 'refs/heads/main' };
    const dispatch = { event_name: 'workflow_dispatch', repository, ref: 'refs/heads/fm/try-a-runner' };
    for (const [name, size] of [['gate', 'ubicloud-standard-4'], ['check', 'ubuntu-latest']] as const) {
      const runsOn = ci.jobs[name]?.['runs-on'] ?? '';
      const at = (context: Record<string, unknown>) => evaluate(runsOn, { matrix: { ubicloud: '"ubicloud-standard-4"' }, inputs: {}, ...context });
      expect(at({ github: pullRequest('stranger/makan-os'), vars: {} }), name).toBe('ubuntu-latest');
      expect(at({ github: pullRequest('stranger/makan-os'), vars: { CHECK_RUNS_ON: macVar } }), name).toBe('ubuntu-latest');
      expect(at({ github: pullRequest('stranger/makan-os'), vars: { CHECK_RUNS_ON: '"ubicloud-standard-8"' } }), name).toBe('ubuntu-latest');
      expect(at({ github: pullRequest(repository), vars: {} }), name).toEqual(mac);
      expect(at({ github: push, vars: {} }), name).toEqual(mac);
      expect(at({ github: push, vars: { CHECK_RUNS_ON: '"ubuntu-latest"' } }), name).toBe('ubuntu-latest');
      expect(at({ github: push, vars: { CHECK_RUNS_ON: '"ubicloud-standard-8"' } }), name).toBe(size);
      expect(at({ github: pullRequest(repository), vars: { CHECK_RUNS_ON: '"ubicloud"' } }), name).toBe(size);
      expect(at({ github: dispatch, inputs: { runs_on: '"ubicloud-standard-8"' }, vars: {} }), name).toBe(size);
      expect(at({ github: dispatch, inputs: { runs_on: '"ubuntu-latest"' }, vars: { CHECK_RUNS_ON: '"ubicloud-standard-8"' } }), name).toBe('ubuntu-latest');
      expect(at({ github: dispatch, inputs: { runs_on: '' }, vars: {} }), name).toEqual(mac);
      expect(at({ github: pullRequest('stranger/makan-os'), inputs: { runs_on: macVar }, vars: {} }), name).toBe('ubuntu-latest');
    }
    const steps = ci.jobs['gate']?.steps ?? [];
    const githubOnly = steps.filter((step: Step) => step.uses?.startsWith('actions/setup-node') || step.uses?.startsWith('actions/cache'));
    expect(githubOnly.map((step) => step.uses?.split('@')[0])).toEqual(['actions/setup-node', 'actions/cache/restore', 'actions/cache/save']);
    // Ubicloud's runners count as self-hosted like the Mac's, but have no Node 24: only the Mac's name tells them apart.
    const anyJob = { job: 'static' };
    for (const step of githubOnly) {
      const runs = (runner: Record<string, string>, matrix: Record<string, string>, github: Record<string, string> = push) => evaluate(step.if ?? 'true', { runner, matrix, github });
      expect(runs({ environment: 'self-hosted', name: `${MAC_RUNNER}2-1763900000` }, anyJob), step.uses).toBe(false);
      expect(JOBS.some((job) => runs({ environment: 'self-hosted', name: 'ubicloud-vm-x3m1k' }, { job }) === true), step.uses).toBe(true);
      expect(JOBS.some((job) => runs({ environment: 'github-hosted', name: 'GitHub Actions 1000000123' }, { job }) === true), step.uses).toBe(true);
    }
  });

  it("the gate's cache is restored only in the job holding typecheck, from the folder the gate uses on a rented runner, and saved by a push to main and by this repository's pull requests, each into its own scope", () => {
    const steps = workflow().jobs['gate']?.steps ?? [];
    const typecheckJob = STEPS.find((step) => step.script === 'typecheck')?.job;
    const ubicloud = { environment: 'self-hosted', name: 'ubicloud-vm-x3m1k' };
    const restore = steps.find((step) => step.uses?.startsWith('actions/cache/restore'));
    const save = steps.find((step) => step.uses?.startsWith('actions/cache/save'));
    for (const step of [restore, save]) expect(step?.with?.['path']).toBe(`\${{ runner.temp }}/${RENTED_CACHE}`);
    expect(JOBS.filter((job) => evaluate(restore?.if ?? 'true', { runner: ubicloud, matrix: { job } }) === true)).toEqual([typecheckJob]);
    const saves = (github: Record<string, unknown>, hit = 'false') => JOBS.filter((job) => evaluate(save?.if ?? 'true', { runner: ubicloud, matrix: { job }, github, steps: { 'gate-cache': { outputs: { 'cache-hit': hit } } } }) === true);
    const pullRequest = (from: string) => ({ event_name: 'pull_request', ref: 'refs/pull/1/merge', repository: 'joelezraa/makan-os', event: { pull_request: { head: { repo: { full_name: from } } } } });
    expect(saves({ event_name: 'push', ref: 'refs/heads/main' })).toEqual([typecheckJob]);
    expect(saves({ event_name: 'push', ref: 'refs/heads/main' }, 'true')).toEqual([]);
    expect(saves(pullRequest('joelezraa/makan-os'))).toEqual([typecheckJob]);
    expect(saves(pullRequest('joelezraa/makan-os'), 'true')).toEqual([]);
    expect(saves(pullRequest('someone/makan-os'))).toEqual([]);
    expect(saves({ event_name: 'push', ref: 'refs/heads/live' })).toEqual([]);
    expect(save?.with?.['key']).toBe('${{ steps.gate-cache.outputs.cache-primary-key }}');
    expect(rentedCache({ CI: 'true', RUNNER_NAME: 'ubicloud-vm-x3m1k', RUNNER_TEMP: '/home/runner/work/_temp' })).toBe(`/home/runner/work/_temp/${RENTED_CACHE}`);
    expect(rentedCache({ CI: 'true', RUNNER_NAME: `${MAC_RUNNER}1-1795445539`, RUNNER_TEMP: '/tmp' })).toBeUndefined();
    expect(rentedCache({ RUNNER_TEMP: '/tmp' })).toBeUndefined();
  });

  /**
   * This read the checkout's own core.hooksPath, so it went red in every clone
   * that wires its own hook on purpose, and workers learned to approve past a
   * red gate. What the repo promises is that `pnpm install` wires .githooks:
   * run its prepare script in a fresh repository and ask git which pre-push
   * hook it would run there.
   */
  it('`pnpm install` wires the pre-push hook', () => {
    const work = mkdtempSync(join(tmpdir(), 'prepare-test-'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
    execFileSync('git', ['init', '-q'], { cwd: work, env });
    execFileSync('sh', ['-c', scripts['prepare'] ?? 'false'], { cwd: work, env });
    expect(execFileSync('git', ['rev-parse', '--git-path', 'hooks/pre-push'], { cwd: work, env, encoding: 'utf8' }).trim()).toBe('.githooks/pre-push');
    expect(statSync(`${REPO_ROOT}.githooks/pre-push`).mode & 0o111).not.toBe(0);
  });

  /**
   * no-mistakes pins core.hookspath to its bare repository's hooks folder in
   * per-worktree config (so its post-receive survives a shared-config write),
   * and each run's linked worktree starts with that pin (`git worktree add`
   * copies config.worktree). That folder has no pre-push, so the pipeline's
   * push to origin ran no static tier: a stale MAP.gen.md reached CI (task
   * 332, run 01M97D8NDT7G3987DSRS515MGK). The run's `pnpm install` must wire
   * .githooks in that worktree and leave the bare repository's own hooks alone.
   */
  it("`pnpm install` wires the pre-push hook in a no-mistakes run's worktree, and leaves the gate's hooks alone", () => {
    const root = mkdtempSync(join(tmpdir(), 'prepare-pipeline-test-'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
    const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
    const [source, bare, run] = ['source', 'gate.git', 'run'].map((name) => join(root, name)) as [string, string, string];
    mkdirSync(source);
    git(source, 'init', '-q');
    git(source, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'base');
    git(root, 'clone', '-q', '--bare', source, bare);
    git(bare, 'config', 'extensions.worktreeConfig', 'true');
    git(bare, 'config', '--worktree', 'core.bare', 'true');
    git(bare, 'config', '--unset', 'core.bare');
    git(bare, 'config', '--worktree', 'core.hookspath', join(bare, 'hooks'));
    git(bare, 'worktree', 'add', '-q', '--detach', run);
    git(run, 'config', '--worktree', 'core.hookspath', join(bare, 'hooks'));
    execFileSync('sh', ['-c', scripts['prepare'] ?? 'false'], { cwd: run, env });
    expect(git(run, 'rev-parse', '--git-path', 'hooks/pre-push')).toBe('.githooks/pre-push');
    expect(git(bare, 'rev-parse', '--git-path', 'hooks/post-receive')).toBe(join(bare, 'hooks/post-receive'));
    expect(() => git(bare, 'config', '--file', join(bare, 'config'), '--get', 'core.hookspath')).toThrow();
  });

  it('install refuses a Node without import.meta.main (24.2), which every entry point gates on: on 24.0 the gate would run nothing and exit 0', () => {
    expect((JSON.parse(read('package.json')) as { engines: { node: string } }).engines.node).toBe('>=24.2');
    expect(read('.npmrc').split('\n')).toContain('engine-strict=true');
  });

  /**
   * Main went red twice in 40 minutes (runs 47588955391, 47592324115) at
   * `playwright install --with-deps chromium`: apt could not reach Ubuntu's
   * mirrors, and no test ran. No CI run installs OS packages: the browser jobs
   * run in Playwright's image, which holds chromium and its libraries, and the
   * Mac's image holds them too.
   */
  it('no CI step and no gate step installs OS packages: nothing runs `playwright install --with-deps`', () => {
    const workflows = readdirSync(`${REPO_ROOT}.github/workflows`).filter((name) => /\.ya?ml$/.test(name));
    const runs = workflows.flatMap((name) => Object.values((parse(read(`.github/workflows/${name}`)) as { jobs: Record<string, Job> }).jobs).flatMap((job) => (job.steps ?? []).flatMap((step) => (step.run === undefined ? [] : [`${name}: ${step.run}`]))));
    expect(runs.filter((run) => /--with-deps|install-deps/.test(run))).toEqual([]);
    expect(Object.entries(scripts).filter(([, script]) => /--with-deps|install-deps/.test(script))).toEqual([]);
  });

  /**
   * The image holds the browsers of one Playwright release, at
   * PLAYWRIGHT_BROWSERS_PATH. At another version `playwright install` would
   * download chromium on every run and the image's libraries could miss what
   * it needs, so the tag is the installed @playwright/test's version.
   */
  it("the browser jobs run in Playwright's image at the installed @playwright/test version, on every runner but the Mac's (no Docker there); no other job runs in a container", () => {
    const installed = (JSON.parse(read('packages/command-center/node_modules/@playwright/test/package.json')) as { version: string }).version;
    const gate = workflow().jobs['gate'];
    const repository = 'joelezraa/makan-os';
    const push = { event_name: 'push', repository, ref: 'refs/heads/main' };
    const fork = { event_name: 'pull_request', repository, event: { pull_request: { head: { repo: { full_name: 'stranger/makan-os' } } } } };
    const container = (job: string, github: Record<string, unknown>, vars: Record<string, string>) => evaluate(gate?.container ?? "''", { matrix: { job }, github, vars, inputs: {} });
    const image = (value: unknown) => (value as { image?: string } | null | undefined)?.image ?? value;
    for (const job of JOBS) {
      const browser = job in BROWSER_JOBS;
      for (const [github, vars] of [[push, { CHECK_RUNS_ON: '"ubicloud-standard-8"' }], [push, { CHECK_RUNS_ON: '"ubuntu-latest"' }], [fork, {}]] as const) {
        expect(image(container(job, github, vars)), `${job} ${JSON.stringify(vars)}`).toBe(browser ? `mcr.microsoft.com/playwright:v${installed}-noble` : '');
      }
      expect(container(job, push, {}), `${job} on the Mac`).toBe('');
    }
  });
});

describe('tiers and the changed-files rule (R-021)', () => {
  const run = (tier: Tier, change: Change, tested: readonly string[] = ['menu']) => shown(planOf(tier, change, listing(Object.fromEntries(tested.map((feature) => [feature, ['phone-360']])))));

  it("the pre-push hook's steps are a subset of CI's, and CI runs every step; the job main requires is `check`, on every pull request", () => {
    const ci = run('merge', everything);
    expect(ci).toEqual((STEPS as readonly Step[]).map((step) => [step.script, ...(step.args ?? [])].join(' ')));
    expect(run('push', everything)).toEqual(['secrets --pushed', 'personal-data --pushed', 'suppressions', 'comments check', 'features check --allow-pending', 'typecheck', 'lint', 'dead-code', 'test', 'site-budget']);
    expect(run('static', everything)).toEqual(['secrets --pushed', 'personal-data --pushed', 'suppressions', 'comments check', 'features check --static']);
    const scripts = (tier: Tier) => planOf(tier, everything, noSpecs).map((step) => step.script);
    expect(scripts('static').every((script) => scripts('push').includes(script))).toBe(true);
    expect(scripts('push').every((script) => scripts('merge').includes(script))).toBe(true);
    expect(ci).toContain('features check');
    const yml = read('.github/workflows/ci.yml');
    expect(yml).toContain('\n  check:\n    needs: gate\n');
    expect(yml).not.toContain('--tier');
  });

  it("V13 and V14 judge the branch against the gate's own base, never a ref they name themselves", () => {
    const judged = withBase(planOf('static', everything, noSpecs), 'origin/release').filter((step) => step.script === 'suppressions' || step.script === 'comments');
    expect(judged.map((step) => [step.script, ...(step.args ?? [])].join(' '))).toEqual(['suppressions --base origin/release', 'comments check --base origin/release']);
  });

  it('a diff decides the change, never a judgement: docs only, the features it stays inside, else everything', () => {
    const of = (...paths: string[]) => changeOf(paths, { onMain: false });
    expect(of('docs/design/0001.md', 'README.md', 'packages/cloud/README.md')).toEqual({ kind: 'docs' });
    expect(of('features/menu/domain/decider.ts', 'features/menu/MAP.gen.md', 'docs/a.md')).toEqual({ kind: 'features', features: ['menu'] });
    expect(of('features/kds/ui/a.tsx', 'features/menu/checks/recipes.ts')).toEqual({ kind: 'features', features: ['kds', 'menu'] });
    for (const shared of ['packages/cloud/src/main.ts', 'seams/one-time-code/port/index.ts', 'tools/gate/src/steps.ts', 'pnpm-lock.yaml', '.github/workflows/ci.yml', 'package.json', 'features/package.json', 'features/_template/domain/index.ts', 'AGENTS.md', 'CLAUDE.md']) {
      expect(of('features/menu/domain/decider.ts', shared)).toEqual(everything);
    }
    expect(of()).toEqual(everything);
    expect(changeOf(['docs/a.md'], { onMain: true })).toEqual(everything);
  });

  it('docs only runs the leak checks and the unit tests (they hold docs/ to no code); one feature runs its checks, recipes and browser tests and the shared steps; a shared package runs everything', () => {
    expect(run('merge', { kind: 'docs' })).toEqual(['secrets', 'personal-data', 'pending', 'test', 'pending']);
    expect(run('push', { kind: 'docs' })).toEqual(['secrets --pushed', 'personal-data --pushed', 'test']);
    expect(run('push', { kind: 'features', features: ['menu'] })[4]).toBe('features check --feature menu --allow-pending');
    expect(run('static', { kind: 'docs' })).toEqual(['secrets --pushed', 'personal-data --pushed']);
    expect(run('static', { kind: 'features', features: ['menu'] })).toEqual(['secrets --pushed', 'personal-data --pushed', 'suppressions', 'comments check', 'features check --feature menu --static']);
    expect(run('merge', { kind: 'features', features: ['menu'] })).toEqual(['secrets', 'personal-data', 'suppressions', 'comments check', 'features check --feature menu', 'typecheck', 'lint', 'dead-code', 'pending', 'test', 'site-budget', 'test:pg', 'pending', 'e2e:browsers', 'e2e:list features/menu/e2e/', 'e2e features/menu/e2e/']);
    expect(run('push', { kind: 'features', features: ['kds', 'menu'] })).toEqual(['secrets --pushed', 'personal-data --pushed', 'suppressions', 'comments check', 'features check --feature kds --feature menu --allow-pending', 'typecheck', 'lint', 'dead-code', 'test', 'site-budget']);
  });

  it('a feature-scoped e2e run names only the changed features that have browser tests (features/<f>/e2e/), and is left out when none has: Playwright never gets a path with no specs, and "No tests found" stays a failure where specs exist', () => {
    const merge = (features: readonly string[], tested: readonly string[]) => run('merge', { kind: 'features', features }, tested).filter((line) => line.startsWith('e2e ') || line === 'e2e');
    expect(merge(['kds', 'menu'], ['kds', 'till'])).toEqual(['e2e features/kds/e2e/']);
    expect(merge(['kds', 'till'], ['kds', 'till'])).toEqual(['e2e features/kds/e2e/ features/till/e2e/']);
    expect(merge(['menu', 'bar'], ['kds'])).toEqual([]);
    expect(run('merge', { kind: 'everything' }, [])).toContain('e2e');
  });

  it("the features with browser tests are those of which Playwright lists a test, in the projects that list it, read from Playwright's JSON list, describe blocks included", () => {
    /** A file's suite: per test, the projects that list it; a describe block is a suite inside. */
    const suite = (file: string, tests: readonly (readonly string[])[], suites: readonly ListedSuite[] = []): ListedSuite => ({ specs: tests.map((projects) => ({ file, tests: projects.map((projectName) => ({ projectName })) })), suites });
    const report: readonly ListedSuite[] = [
      suite('features/kds/e2e/ticket.spec.ts', [['phone-360', 'desktop']]),
      // Every test tagged journey(), inside a describe block: desktop leaves them to journeys.
      suite('features/bar/e2e/join.spec.ts', [], [suite('features/bar/e2e/join.spec.ts', [['phone-360', 'journeys']])]),
      suite('features/till/e2e/till.station.spec.ts', [['station-web']]),
      suite('packages/command-center/e2e/shell.spec.ts', [['phone-360', 'desktop']]),
    ];
    expect(listedProjects(report)).toEqual(new Map([['kds', new Set(['phone-360', 'desktop'])], ['bar', new Set(['phone-360', 'journeys'])], ['till', new Set(['station-web'])]]));
  });

  it('a pending recipe (R-022) is let through on the push tier only: features check gets --allow-pending there and never in CI (F15 in tools/features judges it)', () => {
    const features = (tier: Tier, change: Change) => planOf(tier, change, noSpecs).find((step) => step.script === 'features')?.args ?? [];
    for (const change of [everything, { kind: 'features', features: ['menu'] } as const]) {
      expect(features('push', change)).toContain('--allow-pending');
      expect(features('merge', change)).not.toContain('--allow-pending');
      expect(features('static', change)).toContain('--static');
      expect(features('push', change)).not.toContain('--static');
    }
  });

  it('no tree holding a pending recipe (R-022) gets a green unit or browser job: in CI each runs `pnpm features pending` first, whatever changed, and the first red step ends the job; the other jobs, and the pre-push and push tiers, never run it', () => {
    const facts = listing({ menu: ['phone-360', 'desktop', 'journeys', 'station-web', 'drills', 'dev'] });
    const changes: readonly Change[] = [everything, { kind: 'docs' }, { kind: 'features', features: ['menu'] }, { kind: 'features', features: ['bare'] }];
    for (const job of ['unit', ...browserJobs] as const) for (const change of changes) expect(shown(planOf('merge', change, facts, job))[0], `${job} on ${change.kind}`).toBe('pending');
    for (const job of JOBS.filter((job) => job !== 'unit' && !browserJobs.includes(job))) expect(shown(planOf('merge', everything, facts, job)), job).not.toContain('pending');
    for (const tier of ['static', 'push'] as const) expect(shown(planOf(tier, everything, facts)), tier).not.toContain('pending');
  });

  it('a changed feature brings every feature that imports it, however indirectly, read from the import specifiers', () => {
    const root = mkdtempSync(join(tmpdir(), 'gate-uses-'));
    const source = (path: string, text: string) => {
      mkdirSync(join(root, 'features', path, '..'), { recursive: true });
      writeFileSync(join(root, 'features', path), text);
    };
    source('kds/domain/index.ts', "export const kds = 1;\n");
    source('menu/checks/recipes.ts', "import { kds } from '../../kds/domain/index.ts';\n");
    source('till/ui/page.tsx', "import { menu } from '../../../menu/domain/index.ts';\n");
    source('_template/domain/index.ts', "import { kds } from '../../kds/domain/index.ts';\n");
    const uses = featureUses(root);
    expect(uses).toEqual(new Map([['kds', new Set()], ['menu', new Set(['kds'])], ['till', new Set(['menu'])]]));
    expect(withDependents(new Set(['kds']), uses)).toEqual(['kds', 'menu', 'till']);
    expect(withDependents(new Set(['till']), uses)).toEqual(['till']);
    expect(changeOf(['features/kds/ui/a.tsx'], { onMain: false, uses })).toEqual({ kind: 'features', features: ['kds', 'menu', 'till'] });
  });

  describe('browser tests of the changed features', () => {
    /** A repository with features that do and do not declare a page in their values entry, and do and do not have an e2e/ folder. */
    const fixture = (features: Readonly<Record<string, { readonly routes: boolean; readonly e2e: boolean }>>) => {
      const root = mkdtempSync(join(tmpdir(), 'gate-e2e-'));
      for (const [feature, { routes, e2e }] of Object.entries(features)) {
        mkdirSync(join(root, 'features', feature, 'domain'), { recursive: true });
        writeFileSync(join(root, 'features', feature, 'domain', 'values.ts'), `export const routes = ${routes ? `{ home: { path: '/${feature}', access: 'public', intent: 'A page.' } }` : '{}'};\n`);
        if (e2e) {
          mkdirSync(join(root, 'features', feature, 'e2e'), { recursive: true });
          writeFileSync(join(root, 'features', feature, 'e2e', 'home.spec.ts'), '');
        }
      }
      return root;
    };
    const e2eStep = (features: readonly string[], tested: ReadonlySet<string>) => planOf('merge', { kind: 'features', features }, listing(Object.fromEntries([...tested].map((feature) => [feature, ['phone-360']])))).find((step) => step.script === 'e2e');

    it('a feature with pages and no e2e/ folder is red', async () => {
      const root = fixture({ 'probe-paged': { routes: true, e2e: false }, 'probe-tested': { routes: true, e2e: true }, 'probe-pageless': { routes: false, e2e: false } });
      expect(await pagesWithoutBrowserTests(new Set(['probe-tested']), root)).toEqual(['probe-paged']);
    });

    it('every feature in this repository with pages has a browser test Playwright lists, an e2e/ folder with no spec in it being none', { timeout: 60_000 }, async () => {
      expect(await pagesWithoutBrowserTests(new Set(listedProjects().keys()))).toEqual([]);
    });

    it('a Playwright list that hangs fails the step instead of holding the job', () => {
      const hangs = join(mkdtempSync(join(tmpdir(), 'gate-hung-list-')), 'cli.js');
      writeFileSync(hangs, 'setInterval(() => {}, 1000);\n');
      expect(() => playwrightList({ cli: hangs, timeout: 500 })).toThrow(/playwright test --list .* failed: .*ETIMEDOUT/);
    });

    it('the e2e step never passes on finding no tests', () => {
      expect(e2eStep(['probe-tested'], new Set(['probe-tested']))?.args).not.toContain('--pass-with-no-tests');
    });
  });

  it('on main, with no base, or when git cannot diff, the change is everything; flags it does not take are a usage error', () => {
    const git = (answers: Readonly<Record<string, string | null>>) => (args: readonly string[]) => answers[args[0] ?? ''] ?? null;
    expect(changeAgainst('origin/main', git({ 'rev-parse': 'main', diff: 'docs/a.md' }), undefined).change).toEqual(everything);
    expect(changeAgainst('origin/main', git({ 'rev-parse': 'fm/x', diff: 'docs/a.md' }), 'refs/heads/main').change).toEqual(everything);
    expect(changeAgainst(undefined, git({ 'rev-parse': 'fm/x', diff: 'docs/a.md' }), undefined).change).toEqual(everything);
    expect(changeAgainst('origin/gone', git({ 'rev-parse': 'fm/x', diff: null }), undefined).change).toEqual(everything);
    expect(changeAgainst('origin/main', git({ 'rev-parse': 'fm/x', diff: 'features/menu/ui/join.tsx\n' }), undefined).change).toEqual({ kind: 'features', features: ['menu'] });
    expect(gateFlags([])).toEqual({ tier: 'merge' });
    expect(gateFlags(['--tier', 'push', '--base', 'origin/main'])).toEqual({ tier: 'push', base: 'origin/main' });
    expect(gateFlags(['--tier', 'static'])).toEqual({ tier: 'static' });
    expect(gateFlags(['--tier', 'fast'])).toHaveProperty('usage');
  });

  it("the ref is the one passed, never the environment's: a run on main's CI (GITHUB_REF=refs/heads/main) still scopes a branch's diff", () => {
    vi.stubEnv('GITHUB_REF', 'refs/heads/main');
    try {
      const git = (args: readonly string[]) => ({ 'rev-parse': 'fm/x', diff: 'features/menu/ui/join.tsx\n' })[args[0] ?? ''] ?? null;
      expect(changeAgainst('origin/main', git, 'refs/heads/fm/x').change).toEqual({ kind: 'features', features: ['menu'] });
      expect(changeAgainst('origin/main', git, undefined).change).toEqual({ kind: 'features', features: ['menu'] });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

/**
 * The hook once ran `pnpm run ci` on the folder `git push` ran in: pushing
 * branch B from worktree A gated A's files, uncommitted ones too. It gates
 * each pushed commit in a worktree of its own. A throwaway repository holds
 * the hook, and a fake pnpm on PATH records each call and the commit it ran on.
 * Each test starts about 20 real git and shell processes (init, commits, the
 * hook's worktree add and remove): about 100 ms idle, 1 to 2.6 s beside the
 * rest of the suite, and past vitest's 5 s default once on a loaded CI runner.
 */
describe('the pre-push hook gates exactly the pushed commits', { timeout: 30_000 }, () => {
  const ZERO = '0'.repeat(40);
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...gitless(), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();
  const gitless = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));

  function repo(gateExit: number) {
    const root = mkdtempSync(join(tmpdir(), 'hook-test-'));
    const work = join(root, 'work');
    const bin = join(root, 'bin');
    const scratch = join(root, 'tmp');
    mkdirSync(join(work, '.githooks'), { recursive: true });
    mkdirSync(bin);
    mkdirSync(scratch);
    copyFileSync(`${REPO_ROOT}.githooks/pre-push`, join(work, '.githooks/pre-push'));
    writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\necho "$* @ $(git rev-parse HEAD) $(cat file)" >> ${join(root, 'calls')}\necho "pnpm $1 says"\ncase "$*" in "run ci --tier "*) exit ${String(gateExit)} ;; esac\nexit 0\n`);
    chmodSync(join(bin, 'pnpm'), 0o755);
    git(work, 'init', '-q', '-b', 'a');
    const commit = (content: string) => {
      writeFileSync(join(work, 'file'), content);
      git(work, 'add', '-A');
      git(work, 'commit', '-qm', content);
      return git(work, 'rev-parse', 'HEAD');
    };
    const pushed = commit('pushed');
    const other = commit('checked out');
    writeFileSync(join(work, 'file'), 'uncommitted');
    const push = (stdin: string, env: NodeJS.ProcessEnv = {}) => spawnSync(join(work, '.githooks/pre-push'), ['origin', 'git@example:x.git'], { cwd: work, input: stdin, encoding: 'utf8', env: { ...gitless(), ...env, PATH: `${bin}:${process.env['PATH'] ?? ''}`, TMPDIR: scratch } });
    const calls = () => (existsSync(join(root, 'calls')) ? readFileSync(join(root, 'calls'), 'utf8').trim().split('\n') : []);
    const left = () => ({ worktrees: git(work, 'worktree', 'list').split('\n').length, scratch: readdirSync(scratch) });
    const setRemote = (branch: string, sha: string) => git(work, 'update-ref', `refs/remotes/origin/${branch}`, sha);
    return { pushed, other, push, calls, left, setRemote };
  }

  it('installs and runs `pnpm run ci --tier static --base origin/main` once per distinct pushed commit, on that commit and not the working tree, skips a delete, and removes its worktree', () => {
    const { pushed, other, push, calls, left } = repo(0);
    const run = push(`refs/heads/b ${pushed} refs/heads/b ${ZERO}\nrefs/heads/c ${pushed} refs/heads/c ${ZERO}\n(delete) ${ZERO} refs/heads/gone ${other}\n`);
    expect(run.status).toBe(0);
    expect(calls()).toEqual([`install --frozen-lockfile --prefer-offline @ ${pushed} pushed`, `run ci --tier static --base origin/main @ ${pushed} pushed`]);
    expect(left()).toEqual({ worktrees: 1, scratch: [] });
  });

  it("fails the push with the gate's code, and still removes its worktree", () => {
    const { pushed, push, left } = repo(3);
    expect(push(`refs/heads/b ${pushed} refs/heads/b ${ZERO}\n`).status).toBe(3);
    expect(left()).toEqual({ worktrees: 1, scratch: [] });
  });

  it('a red static tier fails the push naming the fix; MAKAN_PUSH_GATE (agents set it until 2026-12) no longer changes the tier', () => {
    const { pushed, push, calls, left } = repo(3);
    const red = push(`refs/heads/b ${pushed} refs/heads/b ${ZERO}\n`);
    expect(red.status).toBe(3);
    expect(red.stderr).toContain('pre-push: the static tier is red; fix the findings above (`pnpm features gen` for F02), commit, push again');
    expect(calls()).toEqual([`install --frozen-lockfile --prefer-offline @ ${pushed} pushed`, `run ci --tier static --base origin/main @ ${pushed} pushed`]);
    expect(left()).toEqual({ worktrees: 1, scratch: [] });
    for (const value of ['ci', 'local']) {
      expect(push(`refs/heads/b ${pushed} refs/heads/b ${ZERO}\n`, { MAKAN_PUSH_GATE: value }).status).toBe(3);
      expect(calls().at(-1)).toBe(`run ci --tier static --base origin/main @ ${pushed} pushed`);
    }
  });

  /**
   * Git relays a pre-push hook's stdout to a terminal, but a no-mistakes run's
   * push step reports only the push's stderr, and the gate prints its findings
   * on stdout, so the hook prints everything on stderr: the gate's findings
   * and an install's failure alike (task 334).
   */
  it('a red static tier prints the gate and the install on stderr, so a pipeline push shows the findings', () => {
    const { pushed, push } = repo(3);
    const red = push(`refs/heads/b ${pushed} refs/heads/b ${ZERO}\n`);
    expect(red.stderr).toContain('pnpm install says');
    expect(red.stderr).toContain('pnpm run says');
    expect(red.stdout).toBe('');
  });

  it('gates a commit built on origin/integration against origin/integration, and one main already holds against origin/main', () => {
    const { pushed, other, push, calls, setRemote } = repo(0);
    setRemote('main', pushed);
    setRemote('integration', other);
    expect(push(`refs/heads/lane ${other} refs/heads/lane ${ZERO}\n`).status).toBe(0);
    expect(calls().at(-1)).toBe(`run ci --tier static --base origin/integration @ ${other} checked out`);
    expect(push(`refs/heads/b ${pushed} refs/heads/b ${ZERO}\n`).status).toBe(0);
    expect(calls().at(-1)).toBe(`run ci --tier static --base origin/main @ ${pushed} pushed`);
  });

  it('a push of deletes only gates nothing', () => {
    const { other, push, calls } = repo(0);
    expect(push(`(delete) ${ZERO} refs/heads/gone ${other}\n`).status).toBe(0);
    expect(calls()).toEqual([]);
  });
});

describe('test:pg brings its own Postgres', () => {
  const answers = (url: string) =>
    new Promise<boolean>((resolve) => {
      const socket = connect(Number(new URL(url).port), '127.0.0.1')
        .once('connect', () => {
          socket.end();
          resolve(true);
        })
        .once('error', () => {
          resolve(false);
        });
    });

  it("exits with the command's code when TEST_PG_URL is given, and passes it on as is", () => {
    const run = spawnSync('node', [POSTGRES, 'sh', '-c', '[ "$TEST_PG_URL" = postgres://ci@example:5432/x ] && exit 7'], { env: { ...process.env, TEST_PG_URL: 'postgres://ci@example:5432/x' } });
    expect(run.status).toBe(7);
  });

  it('ignores DATABASE_URL and an empty TEST_PG_URL: a throwaway server answers while the command runs, its code comes back, and the server is gone after', () => {
    const seen = join(mkdtempSync(join(tmpdir(), 'gate-test-')), 'url');
    const child = `const url = process.env.TEST_PG_URL; require('node:net').connect(Number(new URL(url).port), '127.0.0.1').once('connect', () => { require('node:fs').writeFileSync(${JSON.stringify(seen)}, url); process.exit(7); }).once('error', () => process.exit(3));`;
    const run = spawnSync('node', [POSTGRES, 'node', '-e', child], { env: { ...process.env, DATABASE_URL: 'postgres://precious@db.example:5432/production', TEST_PG_URL: '' } });
    expect(run.status).toBe(7);
    const url = readFileSync(seen, 'utf8');
    expect(url).toMatch(/^postgres:\/\/postgres:[^@]+@localhost:\d+\/postgres$/);
    return expect(answers(url)).resolves.toBe(false);
  }, 120_000);

  it('passes SIGTERM to the command', async () => {
    const seen = join(mkdtempSync(join(tmpdir(), 'gate-test-')), 'signal');
    const child = `process.on('SIGTERM', () => { require('node:fs').writeFileSync(${JSON.stringify(seen)}, 'SIGTERM'); process.exit(0); }); setInterval(() => undefined, 1000); process.stdout.write('ready');`;
    const parent = spawn('node', [POSTGRES, 'node', '-e', child], { env: { ...process.env, TEST_PG_URL: 'postgres://ci@example:5432/x' }, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((resolve) => parent.stdout.once('data', resolve));
    parent.kill('SIGTERM');
    const code = await new Promise((resolve) => parent.once('exit', resolve));
    expect(existsSync(seen) ? readFileSync(seen, 'utf8') : 'not received').toBe('SIGTERM');
    expect(code).toBe(0);
  });
});

describe('lint', () => {
  it('runs ESLint once per surface of a layout root, then per top-level folder, then over the rest, so every file is linted once', () => {
    const runs = lintRuns([
      { name: 'features', folder: true, surfaces: [{ name: 'domain', folders: ['features/alpha/domain', 'features/beta/domain'] }, { name: 'ui', folders: ['features/alpha/ui'] }, { name: 'station', folders: [] }] },
      { name: 'packages', folder: true },
      { name: 'docs', folder: true },
      { name: 'node_modules', folder: true },
      { name: '.githooks', folder: true },
      { name: 'eslint.config.js', folder: false },
    ]);
    const quiet = '--no-error-on-unmatched-pattern';
    expect(runs).toEqual([
      ['features/alpha/domain', 'features/beta/domain', quiet],
      ['features/alpha/ui', quiet],
      ['features', '--ignore-pattern', 'features/*/domain/', '--ignore-pattern', 'features/*/ui/', '--ignore-pattern', 'features/*/station/', quiet],
      ['packages', quiet],
      ['.', '--ignore-pattern', 'features/', '--ignore-pattern', 'packages/', quiet],
    ]);
  });

  it('runs a heavy surface of more than eight folders in two halves, and a light one of as many in one run', () => {
    const nine = (surface: string) => ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((unit) => `features/${unit}/${surface}`);
    const runs = lintRuns([{ name: 'features', folder: true, surfaces: [{ name: 'domain', folders: nine('domain') }, { name: 'ui', folders: nine('ui') }] }]);
    const quiet = '--no-error-on-unmatched-pattern';
    expect(runs.slice(0, 3)).toEqual([
      [...nine('domain').slice(0, 5), quiet],
      [...nine('domain').slice(5), quiet],
      [...nine('ui'), quiet],
    ]);
  });

  it('runs a light surface of twenty folders in two even parts of at most twelve', () => {
    const twenty = Array.from({ length: 20 }, (_, unit) => `features/f${String(unit)}/checks`);
    const runs = lintRuns([{ name: 'features', folder: true, surfaces: [{ name: 'checks', folders: twenty }] }]);
    expect(runs.slice(0, 2).map((run) => run.length - 1)).toEqual([10, 10]);
    expect(runs.slice(0, 2).flatMap((run) => run.slice(0, -1))).toEqual(twenty);
  });

  it('runs a heavy surface of seventeen folders in three even parts of at most eight', () => {
    const seventeen = Array.from({ length: 17 }, (_, unit) => `features/f${String(unit)}/domain`);
    const runs = lintRuns([{ name: 'features', folder: true, surfaces: [{ name: 'domain', folders: seventeen }] }]);
    expect(runs.slice(0, 3).map((run) => run.length - 1)).toEqual([6, 6, 5]);
    expect(runs.slice(0, 3).flatMap((run) => run.slice(0, -1))).toEqual(seventeen);
  });
});
