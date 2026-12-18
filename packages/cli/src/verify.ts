import { isDeepStrictEqual } from 'node:util';
import { Instant, cliName, type Actor, type AnyFeature, type AnyProcess, type Registry } from '@makan/contracts';
import type { WireOutcome } from '@makan/cloud';
import { featureChecks } from './features.gen.ts';
import { CheckFailure, type AtStation, type Crowd, type CheckContext, type Expectation, type FeatureChecks, type MemberByPass, type ProvenElsewhere, type Recipe } from './kit.ts';
import type { RecipeLanes } from './recipe-lanes.ts';
import { matches, runRecipe, type RecipeVerdict, type RunPos } from './recipe-run.ts';
import { runCrowd } from './crowd.ts';
import type { CallAs, Target } from './target.ts';

/**
 * `pos <feature> verify [--check <name>]`: run the feature's checks (from
 * features/<f>/checks, through the generated features.gen.ts: no folder
 * scan, no dynamic import), in their order, against the target; skip
 * `writes: true` checks on a read-only target. On the emulator a full run
 * also runs the feature's recipes, each line through `pos`'s own argv
 * parser on a fresh emulator.
 *
 * Coverage is observed: each passing check records the commands it ran, the
 * projections it showed and the processes it drilled; a process also counts
 * when a command it ran emitted an event the process reacts to, and the
 * commands a process issues count with it. A full run (no --check, nothing
 * skipped) that leaves a manifest entry unexercised fails (F10). A process
 * no check can reach by design counts when the feature's checks name it as
 * proven elsewhere (ProvenElsewhere); an entry for a process a check could
 * reach (a seam to drill, or an event a command of its own emits) fails as
 * a check would.
 *
 * Verified at a level (CLI standard s8) means: emulator, every command,
 * projection and process exercised by a passing check, every recipe passing
 * (CI); bench and live arrive with the station.
 */
export interface Exercised {
  readonly commands: readonly string[];
  readonly projections: readonly string[];
  readonly processes: readonly string[];
}

export interface VerifyReport {
  readonly passed: readonly string[];
  readonly failed: readonly { name: string; error: string }[];
  readonly skipped: readonly string[];
  /** What the passing checks exercised, sorted. */
  readonly exercised: Exercised;
  /** Manifest entries no passing check exercised; judged only on a full run. */
  readonly unexercised: readonly string[];
  /** The processes the feature's checks name as proven elsewhere and verify accepted, for `features check` to hold each to its test file. */
  readonly provenElsewhere: readonly ProvenElsewhere[];
  readonly recipes: {
    readonly passed: readonly string[];
    readonly failed: readonly { name: string; error: string }[];
    /** Recipes that will prove a journey once its logic lands: whether each holds yet, judged by nobody here. */
    readonly pending: readonly { name: string; journey: string; holds: boolean }[];
  };
  /** Each crowd, on the emulator in a full run, with a few people: a crowd cannot rot between load tests. */
  readonly crowds: {
    readonly passed: readonly string[];
    readonly failed: readonly { name: string; error: string }[];
  };
}

export type { RunPos } from './recipe-run.ts';

export interface VerifyDeps {
  readonly registry: Registry;
  readonly groupId: string;
  readonly actor: Actor;
  readonly only?: string;
  readonly runPos: RunPos;
  /** Runs the recipes side by side (recipe-lanes.ts); without it they run one after another through `runPos`. */
  readonly recipeLanes?: RecipeLanes;
  /** The composition to read checks from; features.gen.ts by default. */
  readonly checks?: readonly FeatureChecks[];
  /** False skips the recipes: each runs on a fresh emulator of its own (recipe-run.ts), so a run again on a kept state need not repeat them. */
  readonly recipes?: boolean;
}

export async function verify(feature: string, target: Target, deps: VerifyDeps): Promise<VerifyReport> {
  const own = (deps.checks ?? featureChecks).find((entry) => entry.feature.name === feature);
  const manifest = deps.registry.feature(feature);
  if (manifest === undefined) throw new CheckFailure(`no feature '${feature}' in the registry`);
  const stray = own?.checks.find((spec) => spec.feature !== feature);
  if (stray !== undefined) throw new CheckFailure(`the check '${stray.name}' was defined for ${stray.feature}, not ${feature}`);
  const selected = (own?.checks ?? []).filter((c) => deps.only === undefined || c.name === deps.only || c.name.startsWith(deps.only));

  const passed: string[] = [];
  const failed: { name: string; error: string }[] = [];
  const skipped: string[] = [];
  const seen = { commands: new Set<string>(), projections: new Set<string>(), processes: new Set<string>() };
  for (const spec of selected) {
    if ((spec.writes && target.info.readOnly) || (spec.schedules && target.tick === undefined) || (spec.emulator && target.info.kind !== 'emulator')) {
      skipped.push(spec.name);
      continue;
    }
    const record = { commands: new Set<string>(), projections: new Set<string>(), processes: new Set<string>() };
    try {
      await spec.run(checkContext(manifest, target, deps, record));
      passed.push(spec.name);
      for (const key of ['commands', 'projections', 'processes'] as const) for (const name of record[key]) seen[key].add(name);
    } catch (error) {
      failed.push({ name: spec.name, error: error instanceof Error ? error.message : String(error) });
    }
  }

  // An across-groups projection answers no `show` (it names other groups): it is exercised once every command emitting what it folds ran.
  for (const projection of manifest.projections) {
    if (projection.acrossGroups !== true) continue;
    const folds = new Set(projection.consumes.map((event) => event.kind));
    const emitters = Object.entries(manifest.commands).filter(([, entry]) => entry.emits.some((kind: string) => folds.has(kind)));
    if (emitters.length > 0 && emitters.every(([name]) => seen.commands.has(name))) seen.projections.add(projection.name);
  }

  const provenElsewhere = (own?.provenElsewhere ?? []).filter((entry) => {
    const refused = entry.why.trim() === '' ? `proven elsewhere refused: '${entry.process}' gives no reason why no check can reach it` : notProvableElsewhere(manifest, entry.process);
    if (refused === null) return true;
    failed.push({ name: `proven elsewhere: ${entry.process}`, error: refused });
    return false;
  });
  for (const entry of provenElsewhere) seen.processes.add(entry.process);

  const full = deps.only === undefined && skipped.length === 0;
  const declared = [
    ...Object.keys(manifest.commands).map((name) => ['command', name, seen.commands] as const),
    ...manifest.projections.map((p) => ['projection', p.name, seen.projections] as const),
    ...manifest.processes.map((p) => ['process', p.name, seen.processes] as const),
  ];
  const sortedOf = (set: ReadonlySet<string>) => [...set].sort();
  const onEmulator = full && target.info.kind === 'emulator';
  const recipes = onEmulator && deps.recipes !== false ? await runRecipes(feature, own?.recipes ?? [], deps) : { passed: [], failed: [], pending: [] };
  const crowds = onEmulator ? await runCrowds(own?.crowds ?? [], manifest, target, deps.actor) : { passed: [], failed: [] };
  return {
    passed,
    failed,
    skipped,
    exercised: { commands: sortedOf(seen.commands), projections: sortedOf(seen.projections), processes: sortedOf(seen.processes) },
    unexercised: full ? declared.filter(([, name, set]) => !set.has(name)).map(([kind, name]) => `${kind} ${name}`) : [],
    provenElsewhere,
    recipes,
    crowds,
  };
}

function notProvableElsewhere(feature: AnyFeature, name: string): string | null {
  const process = feature.processes.find((p) => p.name === name);
  if (process === undefined) return `${feature.name} declares no process '${name}'`;
  if (process.seam !== null) return `proven elsewhere refused: verify can exercise '${name}' by drilling its seam '${process.seam.name}'`;
  const emitted = new Set(Object.values(feature.commands).flatMap((entry) => entry.emits));
  const own = process.on.find((event) => emitted.has(event.kind));
  if (own !== undefined) return `proven elsewhere refused: verify can exercise '${name}' by running the command that emits '${own.kind}'`;
  return null;
}

function checkContext(feature: AnyFeature, target: Target, deps: VerifyDeps, record: { commands: Set<string>; projections: Set<string>; processes: Set<string> }): CheckContext<AnyFeature> {
  const answeredBy = new WeakMap<object, string>();
  const used = new Set<string>();
  const exercise = (process: AnyProcess) => {
    record.processes.add(process.name);
    for (const issued of process.issues) record.commands.add(issued.kind);
  };
  return {
    async run(kind, input, as) {
      if (!(kind in feature.commands)) throw new CheckFailure(`${feature.name} declares no command '${kind}'`);
      const outcome = await target.run(feature.name, cliName(kind), input, callAs(deps.actor, as));
      answeredBy.set(outcome, kind);
      record.commands.add(kind);
      if (outcome.outcome === 'accepted') {
        for (const process of feature.processes) if (process.on.some((on) => outcome.events.some((event) => event.kind === on.kind))) exercise(process);
      }
      return outcome;
    },
    async show(projection, query, as) {
      if (!feature.projections.some((p) => p.name === projection)) throw new CheckFailure(`${feature.name} declares no projection '${projection}'`);
      const result = await target.show(feature.name, projection, query, callAs(deps.actor, as));
      if (result.outcome !== 'rows') throw new CheckFailure(`show ${projection}: ${JSON.stringify(result)}`);
      record.projections.add(projection);
      return result.rows as readonly Record<string, unknown>[];
    },
    async tick(name) {
      const schedule = (feature.schedules ?? []).find((s) => s.name === name);
      if (schedule === undefined || target.tick === undefined) throw new CheckFailure(`${feature.name} has no schedule '${name}' this target can run`);
      await target.tick(feature.name, name);
      for (const command of schedule.commands(Instant.parse(new Date().toISOString()))) record.commands.add(command.kind);
    },
    async drill(processName, scenario) {
      const process = feature.processes.find((p) => p.name === processName);
      if (process === undefined) throw new CheckFailure(`${feature.name} declares no process '${processName}'`);
      await target.drill(feature.name, processName, scenario);
      exercise(process);
    },
    async observe(seam, key) {
      if (!target.observe) throw new CheckFailure(`the ${target.info.kind} target observes no seam`);
      return target.observe(seam.name, key);
    },
    async eventually(probe, timeoutMs = 5_000) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        try {
          return await probe();
        } catch (error) {
          if (Date.now() > deadline) throw error;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
    },
    expect: (value) => expectation(value, (outcome) => answeredBy.get(outcome), feature),
    alongside: (other) => checkContext(other, target, deps, { commands: new Set(), projections: new Set(), processes: new Set() }),
    freshPhone() {
      for (;;) {
        const [n = 0] = crypto.getRandomValues(new Uint32Array(1));
        const phone = `+6012${String(n % 10_000_000).padStart(7, '0')}`;
        if (!used.has(phone)) {
          used.add(phone);
          return phone;
        }
      }
    },
  };
}

function expectation<T>(value: T, answeredBy: (outcome: object) => string | undefined, feature: AnyFeature): Expectation<AnyFeature, T> {
  const show = (v: unknown) => JSON.stringify(v);
  return {
    toBe(expected) {
      if (!Object.is(value, expected)) throw new CheckFailure(`expected ${show(value)} to be ${show(expected)}`);
    },
    toEqual(expected) {
      if (!isDeepStrictEqual(value, expected)) throw new CheckFailure(`expected ${show(value)} to equal ${show(expected)}`);
    },
    toMatchObject(expected) {
      if (!matches(value, expected)) throw new CheckFailure(`expected ${show(value)} to match ${show(expected)}`);
    },
    toBeRefused(refusal: string) {
      const outcome = value as WireOutcome;
      const kind = typeof value === 'object' && value !== null ? answeredBy(value) : undefined;
      // tsc holds a typed check to the declared refusals; this holds one that reached here past the types.
      if (kind !== undefined && feature.commands[kind]?.refuses.includes(refusal) !== true) throw new CheckFailure(`the check asserts '${refusal}', which '${kind}' does not declare`);
      if (outcome.outcome !== 'refused' || outcome.refusal !== refusal) throw new CheckFailure(`expected a refusal '${refusal}', got ${show(value)}`);
    },
  };
}

/** People per crowd in verify: enough to run them side by side. */
const VERIFY_CROWD = 3;

async function runCrowds(crowds: readonly Crowd[], feature: AnyFeature, target: Target, staff: Actor): Promise<VerifyReport['crowds']> {
  const passed: string[] = [];
  const failed: { name: string; error: string }[] = [];
  for (const crowd of crowds) {
    try {
      const report = await runCrowd(crowd, feature, target, { count: VERIFY_CROWD, staff });
      if (report.failed === 0) passed.push(crowd.name);
      else failed.push({ name: crowd.name, error: report.failures.map((f) => f.why).join('; ') });
    } catch (error) {
      failed.push({ name: crowd.name, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { passed, failed };
}

/** Each recipe on its own fresh emulator (recipe-run.ts), side by side when the deps bring lanes. */
async function runRecipes(feature: string, recipes: readonly Recipe[], deps: VerifyDeps): Promise<VerifyReport['recipes']> {
  const verdicts = deps.recipeLanes !== undefined ? await deps.recipeLanes(feature, recipes) : await sequentially(recipes, deps.runPos);
  const passed: string[] = [];
  const failed: { name: string; error: string }[] = [];
  const pending: { name: string; journey: string; holds: boolean }[] = [];
  for (const [i, recipe] of recipes.entries()) {
    const verdict = verdicts[i] ?? { held: false, why: 'no verdict' };
    if (recipe.pending !== undefined) pending.push({ name: recipe.name, journey: recipe.pending, holds: verdict.held });
    else if (verdict.held) passed.push(recipe.name);
    else failed.push({ name: recipe.name, error: verdict.why });
  }
  return { passed, failed, pending };
}

async function sequentially(recipes: readonly Recipe[], runPos: RunPos): Promise<readonly RecipeVerdict[]> {
  const verdicts: RecipeVerdict[] = [];
  for (const recipe of recipes) verdicts.push(await runRecipe(recipe, runPos));
  return verdicts;
}

function callAs(actor: Actor, as: Actor | MemberByPass | AtStation | undefined): CallAs {
  if (as === undefined) return { actor };
  if ('pass' in as) return { actor, pass: as.pass };
  if ('station' in as) return { actor: as.actor ?? actor, station: as.station };
  return { actor: as };
}
