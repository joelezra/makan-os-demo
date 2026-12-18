/**
 * The gate: the one ordered list `pnpm run ci` runs. The pre-push hook and
 * ci.yml run `pnpm run ci` and nothing else (gate.test.ts), so they cannot
 * disagree about what a step is. Each step is a root script, so each command
 * is defined once (package.json) and the order and membership once (here).
 *
 * Which steps a run takes is decided here too, from these inputs and no
 * judgement (R-021):
 *
 *   tier   the pre-push hook runs only the `static` steps, for everyone: the
 *          leak checks and `features check --static`, which caught 16 CI
 *          rounds in November 2026 (F02, F04). `push` (typecheck, lint, the
 *          unit tests) runs only by hand. CI runs every step, and its check
 *          is required before merge, so nothing reaches main unchecked.
 *          Measured 2026-10-16: the push tier is about 90 s locally, the
 *          whole list about 205 s, Playwright alone 113 s; 2026-12-03: the
 *          static tier about 10 s, the push tier about 13 min.
 *   change the files changed against the base (`changeOf`). Docs only runs the
 *          `always` steps; changes inside features/<f>/ only run the feature
 *          steps for those features and the features that import them;
 *          anything else, or a run on main, runs every step in full.
 *   facts  what Playwright lists (`Facts`): a feature-scoped e2e run names
 *          only the changed features of which its projects list a test, and
 *          is left out when none has one.
 *   job    CI splits the run across parallel jobs (ci.yml's `gate` matrix):
 *          `--job <job>` keeps the steps of one `Job`. Without it every step
 *          runs, as the pre-push hook and a developer run it.
 *
 * Self-sufficient after `pnpm install`: test:pg starts its own Postgres
 * unless TEST_PG_URL is set, and the browsers step is idempotent.
 * `pnpm ci` is pnpm's clean install, not this script: always `pnpm run ci`.
 */
/** Each tier runs the steps of the tiers before it too. */
export const TIERS = ['static', 'push', 'merge'] as const;
export type Tier = (typeof TIERS)[number];

/**
 * When a step runs, by what changed: `always` (docs only too), `code` (any
 * change but docs only), `feature` (any change but docs only, narrowed to the
 * changed features when only features changed).
 */
export type Scope = 'always' | 'code' | 'feature';

/**
 * The CI job a step runs in, one of ci.yml's `gate` matrix entries, each on a
 * runner sized for it (gate.test holds the matrix to this list): `static` the
 * single-threaded checks, `lint` the longest of them (224 s of static's 311,
 * median of 23 PR runs, 7 Dec 2026), so the others finish beside it,
 * `features` the feature gate's verify lanes, `unit` vitest, and the browser
 * jobs (`BROWSER_JOBS`) Playwright.
 */
export const JOBS = ['static', 'lint', 'features', 'unit', 'browser-phone-1', 'browser-phone-2', 'browser-desktop-1', 'browser-desktop-2', 'browser-journeys', 'browser-serial'] as const;
export type Job = (typeof JOBS)[number];

/** A Playwright project (packages/command-center/playwright.config.ts; gate.test holds BROWSER_JOBS to its list). */
type Project = 'phone-360' | 'desktop' | 'journeys' | 'station-web' | 'drills' | 'dev';

/** A browser job: the Playwright projects it runs, and for a sharded one its shard of them, `<current>/<total>`. */
export interface BrowserRun {
  readonly projects: readonly Project[];
  readonly shard?: `${number}/${number}`;
}

/**
 * The browser jobs, each running the `browser` steps for some of Playwright's
 * projects, named to it in MAKAN_E2E_PROJECTS, and a sharded one its shard of
 * them in MAKAN_E2E_SHARD (the config's `shard`); together they hold every
 * project once, a sharded one in every shard of it. Each job runs its own
 * server, so a project waits only on projects of its own job (the dependencies
 * order the projects that share one server). No sharded job holds a dependent
 * project: a shard holding one (journeys, drills, dev) runs every project it
 * depends on in full, so one shard ran 370 of 375 tests (run 45795055117).
 * Laid out by measured test-seconds on 3 workers (medians of 24 runs, 7 Dec
 * 2026): phone-360 706 and desktop 715, each split in two; journeys 189 with
 * station-web 51; drills 24 with dev 75, which first waits about 30 s for
 * `pnpm dev` to start, each in one worker.
 */
export const BROWSER_JOBS = {
  'browser-phone-1': { projects: ['phone-360'], shard: '1/2' },
  'browser-phone-2': { projects: ['phone-360'], shard: '2/2' },
  'browser-desktop-1': { projects: ['desktop'], shard: '1/2' },
  'browser-desktop-2': { projects: ['desktop'], shard: '2/2' },
  'browser-journeys': { projects: ['journeys', 'station-web'] },
  'browser-serial': { projects: ['drills', 'dev'] },
} as const satisfies Partial<Record<Job, BrowserRun>>;

const isBrowserJob = (job: Job): job is keyof typeof BROWSER_JOBS => job in BROWSER_JOBS;

export interface Step {
  /** The root script, run as `pnpm run <script> [...args]`. */
  readonly script: string;
  /** Arguments for the script, passed as they are (never after `--`, which pnpm would forward literally). */
  readonly args?: readonly string[];
  readonly why: string;
  /** The first tier that runs it: `static` every pre-push hook, `push` by hand (`pnpm run ci --tier push`), `merge` CI only. */
  readonly tier: Tier;
  readonly scope: Scope;
  /** For a `feature` step: its arguments when only these features changed, given the Playwright projects the run holds, or null to leave the step out. */
  readonly forFeatures?: (features: readonly string[], facts: Facts, runs: readonly Project[]) => readonly string[] | null;
  /** Arguments added on the push tier only: features check lets a pending recipe (R-022) through there, never in CI. */
  readonly onPush?: readonly string[];
  /** Arguments added on the static tier only: features check skips the recipes there. */
  readonly onStatic?: readonly string[];
  /** The step reads the gate's `--base <ref>`, appended to its arguments when the run has one (`withBase`). */
  readonly takesBase?: boolean;
  /** `browser`: every browser job runs it, for that job's projects. */
  readonly job: Job | 'browser';
  /** In a sharded browser job the step runs only the job's shard (MAKAN_E2E_SHARD). */
  readonly takesShard?: boolean;
  /** Variables added to the step's environment: a browser job's MAKAN_E2E_PROJECTS and MAKAN_E2E_SHARD (`planOf`). */
  readonly env?: Readonly<Record<string, string>>;
}

/**
 * A browser step's arguments when only `features` changed: the e2e folders of
 * those of which the run's projects list a test, or null to leave the step
 * out when none has one, since Playwright fails a run that finds no tests ("No
 * tests found"), which must stay a failure where tests exist. A feature with
 * pages always has one (gate.test, pagesWithoutBrowserTests).
 */
function browserSpecs(features: readonly string[], { listedIn }: Facts, runs: readonly Project[]): readonly string[] | null {
  const tested = features.filter((feature) => runs.some((project) => listedIn(feature).has(project)));
  return tested.length === 0 ? null : tested.map((feature) => `features/${feature}/e2e/`);
}

export const STEPS = [
  {
    script: 'secrets',
    why: 'gitleaks at a pinned version (.gitleaks.toml): the pushed commits on the static and push tiers, the tree and the branch in CI',
    tier: 'static',
    scope: 'always',
    onPush: ['--pushed'],
    onStatic: ['--pushed'],
    takesBase: true,
    job: 'static',
  },
  {
    script: 'personal-data',
    why: 'no real IC, Malaysian mobile number, email address or card number (tools/gate/src/personal-data.allow.ts names the made-up ones): the pushed commits on the static and push tiers, the tree and the branch in CI',
    tier: 'static',
    scope: 'always',
    onPush: ['--pushed'],
    onStatic: ['--pushed'],
    takesBase: true,
    job: 'static',
  },
  {
    script: 'suppressions',
    why: 'V14, a suppression only falls (tools/gate/src/suppressions.ts): no count of eslint-suppressions.json raised and no key added against the merge base, but under a git rename or in the PR that adds the rule\'s row to tools/boundaries/rules.ts',
    tier: 'static',
    scope: 'code',
    takesBase: true,
    job: 'static',
  },
  {
    script: 'comments',
    args: ['check'],
    why: "V13, no new code comment (tools/gate/src/comments.ts): no banned comment the branch adds against the merge base, one whose words no file it touches held there",
    tier: 'static',
    scope: 'code',
    takesBase: true,
    job: 'static',
  },
  {
    script: 'features',
    args: ['check'],
    why: "pnpm features check: folders, generated files and maps current, shell projects, no feature's name outside it, declared deps, the manifests, then every feature's checks and recipes on the emulator",
    tier: 'static',
    scope: 'feature',
    forFeatures: (features) => ['check', ...features.flatMap((feature) => ['--feature', feature])],
    onPush: ['--allow-pending'],
    onStatic: ['--static'],
    job: 'features',
  },
  { script: 'typecheck', why: 'tsc -b: manifests vs their folders, opaque Personal, no free text in events, public limits, the type claims', tier: 'push', scope: 'code', job: 'static' },
  { script: 'lint', why: 'ESLint (one block per zone) and dependency-cruiser over the whole repository', tier: 'push', scope: 'code', job: 'lint' },
  {
    script: 'dead-code',
    why: 'knip (knip.json) over the tree and the merge base: no export, exported type or file unused now that was used, or absent, on the base; dead code already on the base fails nobody',
    tier: 'push',
    scope: 'code',
    takesBase: true,
    job: 'static',
  },
  {
    script: 'pending',
    why: 'no recipe is pending (`pnpm features pending`, R-022): F15 fails `check` on one, which the unit tests cannot make pass, so the job is red at once and never green beside it',
    tier: 'merge',
    scope: 'always',
    job: 'unit',
  },
  { script: 'test', why: 'vitest: every *.test.ts, the store contract on PGlite, the rule probes (no code under docs/), this gate', tier: 'push', scope: 'always', job: 'unit' },
  { script: 'site-budget', why: "the ordering site's budgets on a production build (tools/gate/src/site-budget.ts): site.html's first load under 320 KB brotli with none of the staff app's modules, the 3D tier under 1.5 MB with KTX2 textures", tier: 'push', scope: 'code', job: 'static' },
  { script: 'test:pg', why: 'the store contract and the work pool time limits on a throwaway Postgres 17, or on TEST_PG_URL when a developer names one', tier: 'merge', scope: 'code', job: 'static' },
  {
    script: 'pending',
    why: 'no recipe is pending (`pnpm features pending`, R-022): F15 fails `check` on one, which the browser tests cannot make pass, so every browser job is red at once, one with no tests to run too, and never green beside it',
    tier: 'merge',
    scope: 'always',
    job: 'browser',
  },
  {
    script: 'e2e:browsers',
    why: "Playwright chromium, installed once, never its system libraries: CI's runners hold them (ci.yml runs the browser jobs in Playwright's image)",
    tier: 'merge',
    scope: 'feature',
    job: 'browser',
    // Only when the e2e step runs: a browser job whose projects run no spec of the changed features has nothing to install for.
    forFeatures: (features, facts, runs) => (browserSpecs(features, facts, runs) === null ? null : []),
  },
  {
    script: 'e2e:list',
    why: 'Playwright lists the tests of the e2e step below without its shard, and fails on finding none: under `shard` Playwright passes a run that finds no tests',
    tier: 'merge',
    scope: 'feature',
    job: 'browser',
    forFeatures: browserSpecs,
  },
  {
    script: 'e2e',
    why: 'Playwright at 360 px and desktop; scoped to the changed features that have browser tests (a feature with pages always has them: gate.test)',
    tier: 'merge',
    scope: 'feature',
    job: 'browser',
    takesShard: true,
    forFeatures: browserSpecs,
  },
] as const satisfies readonly Step[];

/** What a step's arguments depend on: per feature, the Playwright projects that list a test of it, Playwright's own answer (main.ts listedProjects), asked only by a feature-scoped browser step. */
export interface Facts {
  readonly listedIn: (feature: string) => ReadonlySet<string>;
}

/** What a diff touched, as the gate reads it. */
export type Change = { readonly kind: 'everything' } | { readonly kind: 'docs' } | { readonly kind: 'features'; readonly features: readonly string[] };

const EVERYTHING: Change = { kind: 'everything' };
/** Prose no step reads as code. AGENTS.md and CLAUDE.md are not: a test holds their rule table to tools/boundaries/rules.ts. */
const DOCS = /^(?:docs\/.*|(?!AGENTS\.md$|CLAUDE\.md$)(?:[^/]+\/)*[^/]+\.md)$/;
const FEATURE = /^features\/([a-z][a-z0-9-]*)\//;

/**
 * The change a list of changed paths (relative to the repository root) is:
 * on main, nothing listed, or any path outside docs and features/<f>/ (packages/,
 * seams/, tools/, the lockfile, the CI files...) is everything.
 */
export function changeOf(paths: readonly string[], options: { readonly onMain: boolean; readonly uses?: Uses }): Change {
  if (options.onMain || paths.length === 0) return EVERYTHING;
  const features = new Set<string>();
  for (const path of paths) {
    const feature = FEATURE.exec(path)?.[1];
    if (feature !== undefined) features.add(feature);
    else if (!DOCS.test(path)) return EVERYTHING;
  }
  return features.size === 0 ? { kind: 'docs' } : { kind: 'features', features: withDependents(features, options.uses ?? new Map()) };
}

/** Per feature, the other features its code imports (crm's recipes and pages import organisation's). */
export type Uses = ReadonlyMap<string, ReadonlySet<string>>;

/** The changed features and every feature that imports one of them, however indirectly: a change to organisation can break crm's recipes. */
export function withDependents(changed: ReadonlySet<string>, uses: Uses): readonly string[] {
  const reached = new Set(changed);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [feature, imported] of uses) {
      if (!reached.has(feature) && [...imported].some((name) => reached.has(name))) {
        reached.add(feature);
        grew = true;
      }
    }
  }
  return [...reached].sort();
}

/**
 * The steps a run takes, in the list's order, each with the arguments it runs
 * with: every step, or with `job` the steps of that CI job, where a browser
 * job's browser steps run its projects and its e2e step its shard.
 */
export function planOf(tier: Tier, change: Change, facts: Facts, job?: Job): readonly Step[] {
  const browser: BrowserRun | undefined = job !== undefined && isBrowserJob(job) ? BROWSER_JOBS[job] : undefined;
  const runs: readonly Project[] = browser?.projects ?? Object.values(BROWSER_JOBS as Readonly<Record<string, BrowserRun>>).flatMap((run) => run.projects);
  const env = (step: Step) => (browser === undefined ? {} : { env: { MAKAN_E2E_PROJECTS: browser.projects.join(','), ...(step.takesShard === true && browser.shard !== undefined && { MAKAN_E2E_SHARD: browser.shard }) } });
  return (STEPS as readonly Step[])
    .filter((step) => job === undefined || step.job === (browser === undefined ? job : 'browser'))
    .filter((step) => TIERS.indexOf(step.tier) <= TIERS.indexOf(tier))
    .flatMap((step): Step[] => {
      switch (change.kind) {
        case 'everything':
          return [step];
        case 'docs':
          return step.scope === 'always' ? [step] : [];
        case 'features': {
          if (step.scope !== 'feature' || step.forFeatures === undefined) return [step];
          const args = step.forFeatures(change.features, facts, runs);
          return args === null ? [] : [{ ...step, args }];
        }
      }
    })
    .map((step) => {
      const added = tier === 'push' ? step.onPush : tier === 'static' ? step.onStatic : undefined;
      return { ...(added === undefined ? step : { ...step, args: [...(step.args ?? []), ...added] }), ...env(step) };
    });
}

/** The plan with `--base <ref>` added to each step that takes it, when the run has a base. */
export function withBase(plan: readonly Step[], base: string | undefined): readonly Step[] {
  return base === undefined ? plan : plan.map((step) => (step.takesBase === true ? { ...step, args: [...(step.args ?? []), '--base', base] } : step));
}
