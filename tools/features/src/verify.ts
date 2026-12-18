import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import type { Registry } from '@makan/contracts';
import { localWorkers } from '@makan/gate/runner';
import type { Finding } from './check.ts';

/**
 * F10: every feature's checks pass on a fresh emulator and again on the state they left, exercise every
 * command, projection and process of its manifest, and its recipes run as
 * written, at least one check and one recipe each; a declared library
 * instead has unit tests of its own and declares no command, projection or
 * process. `pos <f> verify` does
 * the running (packages/cli/src/verify.ts); this runs it per registered
 * feature across the process boundary, as an agent would, and reads its
 * JSON envelope. Was the gate's `verify:emulator` step, which named crm.
 */
export interface VerifyReport {
  readonly passed: readonly string[];
  readonly failed: readonly { readonly name: string; readonly error: string }[];
  readonly skipped: readonly string[];
  readonly unexercised: readonly string[];
  readonly recipes: {
    readonly passed: readonly string[];
    readonly failed: readonly { readonly name: string; readonly error: string }[];
    readonly pending?: readonly { readonly name: string; readonly journey: string; readonly holds: boolean }[];
  };
  readonly crowds?: { readonly failed: readonly { readonly name: string; readonly error: string }[] };
  /** The processes the feature's checks name as proven elsewhere and verify accepted (packages/cli/src/kit.ts ProvenElsewhere). */
  readonly provenElsewhere?: readonly { readonly process: string; readonly testFile: string; readonly why: string }[];
}

export type Verified = VerifyReport | { readonly broken: string };

/** Verifies a feature, running its recipes on at most `recipeLanes` worker threads. */
export type Verify = (feature: string, recipeLanes: number) => Verified | Promise<Verified>;

/**
 * How many times F10 runs a feature's verify on one kept emulator state: a check or crowd that takes a fixed id
 * or name (a pass, a phone, a station's outlet) passes on a fresh emulator and fails on every run after, as
 * `pnpm pos <f> verify` does run on a developer's kept .pos/emulator.
 */
const KEPT_RUNS = 3;

/** How a later run's finding names its kept state. */
const ON_KEPT = 'on one kept emulator';

/**
 * `pos <feature> verify --emulator --state <folder> --json`, KEPT_RUNS times on one fresh state folder, each in a
 * child process unless a test gives its own `once`. The runs after the first skip the recipes (`--no-recipes`), on
 * purpose: runRecipe (packages/cli/src/recipe-run.ts) runs each recipe on a fresh emulator in a temp folder of its own,
 * never this state, so running them again proves nothing about kept state and only adds gate time. A test in
 * packages/cli/tests/verify.test.ts holds that premise.
 */
export function posVerify(root: string, once: VerifyOnce = verifyProcess(root)): Verify {
  return async (feature, recipeLanes) => {
    const state = mkdtempSync(join(tmpdir(), `verify-${feature}-`));
    try {
      const runs: Verified[] = [];
      for (let run = 1; run <= KEPT_RUNS; run++) {
        const report = await once(feature, recipeLanes, ['--state', state, ...(run > 1 ? ['--no-recipes'] : [])]);
        runs.push(report);
        if ('broken' in report) break;
      }
      return onKeptState(runs);
    } finally {
      rmSync(state, { recursive: true, force: true });
    }
  };
}

/** One `pos <feature> verify --emulator --json <args>`, its recipes on at most `recipeLanes` worker threads. */
export type VerifyOnce = (feature: string, recipeLanes: number, args: readonly string[]) => Promise<Verified>;

/** VerifyOnce in a child process, as an agent runs it, its recipe lanes in POS_RECIPE_LANES. */
function verifyProcess(root: string): VerifyOnce {
  return (feature, recipeLanes, args) =>
    new Promise<Verified>((resolve) => {
      const child = spawn(process.execPath, [join(root, 'packages/cli/src/main.ts'), feature, 'verify', '--emulator', '--json', ...args], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, POS_RECIPE_LANES: String(recipeLanes) } });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
      child.on('error', (error) => {
        resolve({ broken: error.message });
      });
      child.on('close', (status) => {
        try {
          resolve((JSON.parse(stdout) as { result: VerifyReport }).result);
        } catch {
          resolve({ broken: `exit ${String(status)}: ${stderr.trim() || stdout.trim()}` });
        }
      });
    });
}

/**
 * One report of a feature's verify runs on one kept state: the first run's, with each later run's failed checks
 * and crowds that did not fail on the first run added, their error naming the run, and its unexercised entries that
 * the first run exercised, each naming the run. A later run that gave no report breaks the whole.
 */
function onKeptState(runs: readonly Verified[]): Verified {
  const [first, ...later] = runs;
  if (first === undefined) return { broken: 'never ran' };
  if ('broken' in first) return first;
  const failed = [...first.failed];
  const crowds = [...(first.crowds?.failed ?? [])];
  const unexercised = [...first.unexercised];
  for (const [i, report] of later.entries()) {
    const run = `run ${String(i + 2)} of ${String(KEPT_RUNS)} ${ON_KEPT}`;
    if ('broken' in report) return { broken: `${run}: ${report.broken}` };
    const again = (onFirst: readonly { readonly name: string }[], failures: readonly { readonly name: string; readonly error: string }[]) =>
      failures.filter(({ name }) => !onFirst.some((f) => f.name === name)).map(({ name, error }) => ({ name, error: `${run}: ${error}` }));
    failed.push(...again(first.failed, report.failed));
    crowds.push(...again(first.crowds?.failed ?? [], report.crowds?.failed ?? []));
    unexercised.push(...report.unexercised.filter((entry) => !first.unexercised.includes(entry)).map((entry) => `${entry} (${run})`));
  }
  return { ...first, failed, unexercised, crowds: { failed: crowds } };
}

/** A feature F10 verifies, and how many recipes it declares: the weight of its share of the lanes. */
export interface Verifiable {
  readonly feature: string;
  readonly recipes: number;
}

/** When a verify starts and on how many recipe lanes. */
interface Planned {
  readonly feature: string;
  readonly recipeLanes: number;
}

/**
 * The verifies in the order they start, each with its recipe lanes: most recipes first (longest processing time
 * first), each its share of the lanes by recipe count, max(1, round(lanes x recipes / all recipes)), never more than
 * the lanes. A verify runs its checks on one thread and its recipes on its lanes, so on equal shares the feature with
 * the most recipes sets the job's time while the others' lanes sit idle (crm held 63 of 156 recipes on 7 Dec 2026).
 */
function lanePlan(features: readonly Verifiable[], lanes: number): readonly Planned[] {
  const all = Math.max(1, features.reduce((sum, { recipes }) => sum + recipes, 0));
  return [...features].sort((a, b) => b.recipes - a.recipes).map(({ feature, recipes }) => ({ feature, recipeLanes: Math.min(lanes, Math.max(1, Math.round((lanes * recipes) / all))) }));
}

/**
 * Each feature's verify (posVerify: KEPT_RUNS times on one kept state): F10 judges it, the journey report reads which recipes passed.
 * Each is its own process with its own emulator, so they run side by side, in lanePlan's order and on its recipe lanes:
 * each time lanes come free, the first waiting verify whose lanes fit starts, so the lanes in use never pass `lanes`,
 * as many as the test workers (tools/gate/src/runner.ts: a quarter of the CPUs off CI), else as `verifyLanes` allows.
 * A lane holds its own emulator, so lanes past the CPUs or the memory only add memory (the CI runner's 6 GB ran out).
 * The reports come back in the features' order.
 */
export async function runVerify(features: readonly Verifiable[], verify: Verify, lanes: number = localWorkers(process.env, availableParallelism()) ?? verifyLanes({ cpus: availableParallelism(), constrained: process.constrainedMemory(), total: totalmem() })): Promise<ReadonlyMap<string, Verified>> {
  const reports = new Map<string, Verified>();
  const waiting = [...lanePlan(features, lanes)];
  let free = lanes;
  const fill = async (): Promise<void> => {
    const started: Promise<void>[] = [];
    for (let i = 0; i < waiting.length; ) {
      const next = waiting[i];
      if (next === undefined || next.recipeLanes > free) i++;
      else {
        waiting.splice(i, 1);
        free -= next.recipeLanes;
        started.push(run(next));
      }
    }
    await Promise.all(started);
  };
  const run = async ({ feature, recipeLanes }: Planned): Promise<void> => {
    reports.set(feature, await verify(feature, recipeLanes));
    free += recipeLanes;
    await fill();
  };
  await fill();
  return new Map(features.map(({ feature }) => [feature, reports.get(feature) ?? { broken: 'never ran' }]));
}

/**
 * What F10 knows of a library, a feature whose declaration says `library: true`: whether it
 * has unit tests of its own (a `*.test.ts` under its domain's tests folder, which V02 holds
 * to exactly one vitest project), and every command, projection or process it declares,
 * which a library may not.
 */
export interface Library {
  readonly tested: boolean;
  readonly declares: readonly string[];
}

/** The registry's libraries, by name. Only a declaration makes a library: an empty manifest is an ordinary feature still. */
export function librariesOf(registry: Registry, files: readonly string[]): ReadonlyMap<string, Library> {
  return new Map(
    registry.features
      .filter((feature) => feature.library === true)
      .map((feature) => {
        const tests = `features/${feature.name}/domain/tests/`;
        return [
          feature.name,
          {
            tested: files.some((file) => file.startsWith(tests) && file.endsWith('.test.ts')),
            declares: [
              ...Object.keys(feature.commands).map((name) => `command ${name}`),
              ...feature.projections.map((projection) => `projection ${projection.name}`),
              ...feature.processes.map((declared) => `process ${declared.name}`),
            ],
          },
        ];
      }),
  );
}

/** F10. A pending recipe (R-022) counts as the feature's recipe here; F15 judges it (journeys.ts pendingRule). */
export function verifyRule(reports: ReadonlyMap<string, Verified>, options: { readonly libraries?: ReadonlyMap<string, Library>; readonly readFile?: (file: string) => string | undefined } = {}): readonly Finding[] {
  const libraries = options.libraries ?? new Map<string, Library>();
  const readFile = options.readFile ?? (() => undefined);
  const judged = [...libraries].flatMap(([feature, library]): Finding[] => {
    const manifest = `features/${feature}/domain/manifest.ts`;
    return [
      ...(library.tested ? [] : [{ rule: 'F10' as const, file: manifest, message: 'a library has no unit tests of its own', fix: `add a *.test.ts to features/${feature}/domain/tests` }]),
      ...library.declares.map((entry): Finding => ({ rule: 'F10', file: manifest, message: `a library declares ${entry}`, fix: 'move it to a feature that is not a library, or drop `library: true` and give the feature a check and a recipe' })),
    ];
  });
  return [...judged, ...[...reports].filter(([feature]) => !libraries.has(feature)).flatMap(([feature, report]): Finding[] => {
    const file = `features/${feature}/checks/index.ts`;
    const fix = `run \`pnpm pos ${feature} verify\` ${String(KEPT_RUNS)} times in a row (it keeps .pos/emulator between runs) and make each pass: a check takes fresh ids and names each run (freshPhone)`;
    if ('broken' in report) return [{ rule: 'F10', file, message: `pos ${feature} verify gave no report: ${report.broken}`, fix }];
    return [
      ...(report.passed.length === 0 ? [{ rule: 'F10' as const, file, message: 'no check passed: a feature has at least one', fix }] : []),
      ...(report.recipes.passed.length + report.recipes.failed.length + (report.recipes.pending?.length ?? 0) === 0 ? [{ rule: 'F10' as const, file, message: 'no recipe: a feature shows how to drive it by hand', fix: `add a recipe to features/${feature}/checks (recipe() from @makan/cli/kit)` }] : []),
      ...report.failed.map(({ name, error }): Finding => ({ rule: 'F10', file, message: `check '${name}' failed: ${error}`, fix })),
      ...report.unexercised.map((entry): Finding => ({ rule: 'F10', file, message: `no passing check exercised ${entry}`, fix: entry.endsWith(`${ON_KEPT})`) ? fix : `run, show or drill it in a check of features/${feature}/checks` })),
      ...report.recipes.failed.map(({ name, error }): Finding => ({ rule: 'F10', file, message: `recipe '${name}' failed: ${error}`, fix: 'make the recipe say what pos does, or pos do what the recipe says' })),
      ...(report.provenElsewhere ?? []).flatMap((entry) => provenElsewhereFindings(feature, entry, readFile)),
      ...(report.crowds?.failed ?? []).map(({ name, error }): Finding => ({ rule: 'F10', file, message: `crowd '${name}' failed: ${error}`, fix: `run \`pnpm pos ${feature} crowd ${name} --count 3\` ${String(KEPT_RUNS)} times in a row (it keeps .pos/emulator between runs) and make each pass: a crowd takes fresh ids and names each run (freshPhone)` })),
    ];
  })];
}

function provenElsewhereFindings(feature: string, entry: { readonly process: string; readonly testFile: string }, readFile: (file: string) => string | undefined): readonly Finding[] {
  const file = `features/${feature}/checks/index.ts`;
  const fix = `name a test under features/${feature}/ whose text names '${entry.process}' or its const`;
  if (!entry.testFile.startsWith(`features/${feature}/`) || entry.testFile.includes('..')) return [{ rule: 'F10', file, message: `process ${entry.process} is proven elsewhere by ${entry.testFile}, outside features/${feature}/`, fix }];
  const text = readFile(entry.testFile);
  if (text === undefined) return [{ rule: 'F10', file, message: `process ${entry.process} is proven elsewhere by ${entry.testFile}, which does not exist`, fix }];
  const camel = entry.process.replace(/-([a-z])/g, (_dash, letter: string) => letter.toUpperCase());
  return text.includes(entry.process) || text.includes(camel) ? [] : [{ rule: 'F10', file, message: `process ${entry.process} is proven elsewhere by ${entry.testFile}, which never names it`, fix }];
}

/** The features `pos <f> verify` runs for: not a library, which has nothing to verify, while each verify process holds about 1 GB (the CI runner's 6 GB ran out with one per library). */
export function verifiable(features: readonly string[], libraries: ReadonlyMap<string, Library>): readonly string[] {
  return features.filter((feature) => !libraries.has(feature));
}

/** What one `pos <f> verify` process holds at its peak, with headroom: about 1.1 GB measured (2026-11-07). */
const VERIFY_BYTES = 1.5 * 1024 ** 3;

/**
 * How many verify lanes run at once: one per CPU, but no more than the memory holds at VERIFY_BYTES each, one at
 * least. The memory is the process's constraint (`process.constrainedMemory()`, the cgroup limit of the CI runner's
 * container), else the machine's; 0 or undefined means no constraint, and one past the machine counts as the machine.
 */
export function verifyLanes(machine: { readonly cpus: number; readonly constrained: number | undefined; readonly total: number }): number {
  const memory = machine.constrained === undefined || machine.constrained === 0 ? machine.total : Math.min(machine.constrained, machine.total);
  return Math.max(1, Math.min(machine.cpus, Math.floor(memory / VERIFY_BYTES)));
}
