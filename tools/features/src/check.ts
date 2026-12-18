import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';
import ts from 'typescript';
import type { Registry } from '@makan/contracts';
import { filesUnder } from './files.ts';
import { stale } from './gen.ts';
import { layout, placementOf, projectOf, unitNames } from './layout.ts';
import { featureNames, literalRule } from './literals.ts';
import { avoidedTerms, namesRule, personalRule, scenariosRule, termsRule } from './manifest.ts';
import { parityLedger, parityProofRule, parityRule, paritySummary } from './parity.ts';
import { declaredRecipes, floorRule, journeyList, journeyReport, journeyRule, journeys, pendingRule, type JourneyReport, type ProposedJourney } from './journeys.ts';
import { screenReport, screenTags, type ScreenReport } from './screens.ts';
import { showroomSources, wordsRule } from './showroom.ts';
import { librariesOf, runVerify, verifiable, verifyRule, type Verify } from './verify.ts';
import { pillarRule } from './pillars.ts';
import { glossaryRule, readGlossary } from './glossary.ts';

/**
 * `pnpm features check`: the feature gate. Input: a repository root (this
 * checkout, or tools/boundaries/probes/repo in the probe test) and, for the
 * rules that read what features declare, the registry. Output: findings
 * sorted by rule, file and line, each naming its row in
 * tools/boundaries/rules.ts and the one thing to do. Exit 0 clean, 1 with
 * findings, 2 when the tool itself failed (main.ts).
 *
 *   F01 a path under features/ or seams/ sits in a unit folder's surface folder or is a unit file;
 *       every feature folder registers a manifest of its name
 *   F02 the generated files are current (the compositions; with the registry, each MAP.gen.md and the help snapshot)
 *   F03 a features or seams code file is compiled by exactly the project layout.json names
 *   F04 no feature's names as a string literal outside its folder
 *   F05 every package such a file imports is declared by its shell and by its root's package.json
 *   F07 names use the glossary's words
 *   F08 every seam scenario is armable on its emulator
 *   F09 a recipe proves a journey tools/features/journeys.gen.json lists (approved or proposed), of its own feature
 *   F10 every feature's checks and recipes pass on a fresh emulator (`pos <f> verify`), only once the rules above found nothing
 *   F14 the parity ledger's rows claim no more than passing recipes prove (parity.ts)
 *   F15 no recipe is pending (R-022), unless `allowPending` (the gate's push tier)
 *   F17 a proven journey a person sees on a screen has a test tagged with its id on that surface (screens.ts; a report, never a finding)
 *   F18 a WMS feature and a POS, KDS or CRM feature never import each other (pillars.ts)
 *   F19 every declared command, event, projection, record and refusal has a row in docs/glossary (glossary.ts)
 *   T05 no personal field in an event payload or a projection row, the run-time half of a rule tsc also holds
 *
 * With F10 run, the result also says which product journeys a passing
 * recipe proves and which none does yet (journeys.ts): a report, since the
 * product lists journeys before they are built.
 */
export type FeatureRule = 'F01' | 'F02' | 'F03' | 'F04' | 'F05' | 'F07' | 'F08' | 'F09' | 'F10' | 'F11' | 'F13' | 'F14' | 'F15' | 'F18' | 'F19' | 'T05';

export interface Finding {
  readonly rule: FeatureRule;
  /** Repo-relative (relative to the checked root). */
  readonly file: string;
  readonly line?: number;
  readonly message: string;
  /** One imperative line. */
  readonly fix: string;
}

export interface CheckOptions {
  /** The features to hold the repository to: with it, the literal, manifest and generated-map rules run (and F04 reads its names even in the probe tree). */
  readonly registry?: Registry;
  /** The repository itself, not the probe tree: F02 renders each MAP.gen.md and the help snapshot, F01 matches folders to manifests, T05 and F07 run. */
  readonly full?: boolean;
  /** How F10 runs a feature's verify. */
  readonly verify?: Verify;
  /**
   * The features whose checks and recipes F10 runs (the gate's changed-files rule, R-021); every feature when absent.
   * Narrowed, the journey floor (F11) and the parity proofs are not judged: they need every feature's recipes.
   */
  readonly only?: readonly string[];
  /** Pending recipes (R-022) are reported, not findings: the gate's push tier. */
  readonly allowPending?: boolean;
  /** The emulator set F08 arms scenarios on. */
  readonly emulators?: Readonly<Record<string, { arm(scenario: string): void } | undefined>>;
}

export interface CheckResult {
  readonly findings: readonly Finding[];
  /** Only when F10 ran: the journeys a passing recipe proves, and the rest. */
  readonly journeys?: JourneyReport & {
    readonly floor: number;
    /** The fnb-pos commit the journeys were vendored at. */
    readonly commit: string;
    /** Not approved yet: listed apart, never counted. */
    readonly proposed: readonly ProposedJourney[];
    /** Unproven journeys whose id names no feature here yet, so no recipe can prove them. */
    readonly unowned: readonly string[];
  };
  /** Only when F10 ran over every feature: F17, the proven journeys on a screen no test of that screen tags. */
  readonly screens?: ScreenReport;
  /** Only when F10 ran: the parity ledger in numbers. */
  readonly parity?: string;
  /** Only when F10 ran: the recipes still pending, and whether each holds yet. */
  readonly pending?: readonly { readonly feature: string; readonly name: string; readonly journey: string; readonly holds: boolean }[];
  /** Only when F10 ran: each feature's verify, in the order they ended. */
  readonly times?: readonly VerifyTime[];
}

/** One feature's verify: its recipe lanes, and when it started and ended, in seconds since F10 began. */
export interface VerifyTime {
  readonly feature: string;
  readonly recipeLanes: number;
  readonly from: number;
  readonly to: number;
}

const CODE = /\.(c|m)?tsx?$/;

export async function check(root: string, options: CheckOptions = {}): Promise<CheckResult> {
  const files = filesUnder(root).filter((file) => !layout.fixtures.some((fixture) => file.startsWith(fixture)));
  const { registry } = options;
  const full = registry !== undefined && options.full === true;
  const declared = full ? await declaredRecipes(root, files, registry.features.map((feature) => feature.name)) : [];
  const findings = [
    ...layoutRule(files),
    ...(full ? namesRule(registry, unitNames('features', files)) : []),
    ...(await generatedRule(root, files, full ? registry : undefined)),
    ...projectsRule(root, files),
    ...(registry === undefined ? [] : literalRule(codeFiles(root, files), featureNames(registry))),
    ...(registry === undefined ? [] : pillarRule(codeFiles(root, files), registry)),
    ...depsRule(root, files),
    ...(full ? [...personalRule(registry), ...termsRule(registry, avoidedTerms()), ...glossaryRule(registry, readGlossary(root))] : []),
    ...(registry !== undefined && options.emulators !== undefined ? scenariosRule(registry, options.emulators) : []),
    ...(full ? journeyRule(declared, [...journeys(), ...journeyList().proposed]) : []),
    ...(full ? parityRule(parityLedger(), journeys()) : []),
    ...(full ? wordsRule(await showroomSources(root, files, registry)) : []),
  ];
  const sort = (list: readonly Finding[]) => [...list].sort((a, b) => a.rule.localeCompare(b.rule) || a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
  if (findings.length > 0 || registry === undefined || options.verify === undefined) return { findings: sort(findings) };
  const names = registry.features.map((feature) => feature.name);
  const unknown = (options.only ?? []).filter((name) => !names.includes(name));
  if (unknown.length > 0) throw new Error(`no feature ${unknown.map((name) => `'${name}'`).join(', ')}; features: ${names.join(', ')}`);
  const asked = names.filter((name) => options.only === undefined || options.only.includes(name));
  const libraries = new Map([...librariesOf(registry, files)].filter(([name]) => asked.includes(name)));
  const { verify } = options;
  const times: VerifyTime[] = [];
  const began = performance.now();
  const timed: Verify = async (feature, recipeLanes) => {
    const from = performance.now() - began;
    const report = await verify(feature, recipeLanes);
    times.push({ feature, recipeLanes, from: from / 1000, to: (performance.now() - began) / 1000 });
    return report;
  };
  const reports = await runVerify(
    verifiable(asked, libraries).map((feature) => ({ feature, recipes: declared.filter((recipe) => recipe.feature === feature).length })),
    timed,
  );
  const passed = (feature: string, recipe: string) => {
    const report = reports.get(feature);
    return report !== undefined && !('broken' in report) && report.recipes.passed.includes(recipe);
  };
  const { pending, findings: unready } = pendingRule(declared, reports, asked, options.allowPending === true);
  const verified = [...verifyRule(reports, { libraries, readFile: (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : undefined) }), ...unready];
  if (!full || options.only !== undefined) return { findings: sort(verified), pending, times };
  const list = journeyList();
  const report = journeyReport(declared, list.journeys, passed);
  const ledger = parityLedger();
  const unowned = report.unproven.filter((journey) => !names.includes(journey.id.split('.')[0] ?? '')).map((journey) => journey.id);
  return {
    pending,
    times,
    findings: sort([...verified, ...floorRule(report, list.provenFloor), ...parityProofRule(ledger, report)]),
    journeys: { ...report, floor: list.provenFloor, commit: list.commit, proposed: list.proposed, unowned },
    screens: screenReport(list.surfaces, report.proven, screenTags(root, files)),
    parity: paritySummary(ledger),
  };
}

/** Every code file F04 reads: TypeScript and JavaScript outside docs/ and the generated files. */
function codeFiles(root: string, files: readonly string[]): readonly { readonly path: string; readonly text: string }[] {
  return files.filter((file) => /\.(c|m)?(t|j)sx?$/.test(file) && !file.startsWith('docs/') && !/\.gen\.tsx?$/.test(file) && existsSync(join(root, file))).map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
}

/** F01: nothing under features/ or seams/ sits outside a known place, where no shell would compile it. */
function layoutRule(files: readonly string[]): readonly Finding[] {
  return files.flatMap((file): Finding[] => {
    const placed = placementOf(file);
    if (placed.kind !== 'stray') return [];
    const unitRoot = layout.roots[placed.root];
    return [{ rule: 'F01', file, message: placed.reason, fix: `move it into ${placed.root}/<${unitRoot?.unit ?? 'unit'}>/<surface>/ (surfaces: ${Object.keys(unitRoot?.surfaces ?? {}).join(', ')}), or delete it` }];
  });
}

/** F02: every generated file equals a fresh render. */
async function generatedRule(root: string, files: readonly string[], registry: Registry | undefined): Promise<readonly Finding[]> {
  return (await stale(root, files, registry)).map((file) => ({ rule: 'F02', file: file.path, message: 'differs from what `pnpm features gen` writes from the feature and seam folders', fix: 'run `pnpm features gen` and commit the result' }));
}

/** The repo-relative files of each tsconfig project layout.json names. */
function projectFiles(root: string): ReadonlyMap<string, ReadonlySet<string>> {
  const surfaces = Object.values(layout.roots).flatMap((unitRoot) => Object.values(unitRoot.surfaces));
  const projects = new Set(surfaces.flatMap((surface) => [surface.project, ...(surface.testProject === undefined ? [] : [surface.testProject])]));
  const host: ts.ParseConfigFileHost = {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  };
  const rel = (path: string) => relative(root, path).split(sep).join('/');
  return new Map(
    [...projects].map((project) => {
      const parsed = ts.getParsedCommandLineOfConfigFile(join(root, project), {}, host);
      return [project, new Set((parsed?.fileNames ?? []).map(rel))];
    }),
  );
}

/**
 * F03: a shell compiles its surface through an include glob; a file the glob
 * misses compiles nowhere, silently, and a file two globs reach gets two
 * compiler profiles. So each features or seams code file must be in the file
 * list of exactly the project layout.json names for its surface.
 */
function projectsRule(root: string, files: readonly string[]): readonly Finding[] {
  const projects = projectFiles(root);
  return files.flatMap((file): Finding[] => {
    const placed = placementOf(file);
    if (placed.kind !== 'surface' || !CODE.test(file)) return [];
    const expected = projectOf(placed.root, placed.surface, placed.test);
    const actual = [...projects].filter(([, members]) => members.has(file)).map(([project]) => project);
    if (actual.length === 1 && actual[0] === expected) return [];
    const where = actual.length === 0 ? 'in no project' : `in ${actual.join(' and ')}`;
    return [{ rule: 'F03', file, message: `${where}; layout.json compiles ${placed.surface}${placed.test ? ' tests' : ''} with ${expected}`, fix: `include ../../${placed.root}/*/${placed.surface}${placed.test ? `/${layout.testDir}` : ''} in ${expected} and in no other project` }];
  });
}

interface PackageJson {
  readonly name?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
}

/** `zod` -> `zod`, `@makan/contracts/testing` -> `@makan/contracts`; `./x.ts`, `node:fs` and a subpath import (`#station-event-store/sqlite`, its root package.json's own `imports`, resolved or not by R13) -> undefined. */
function packageOf(specifier: string): string | undefined {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('#') || specifier.startsWith('node:') || builtinModules.includes(specifier)) return undefined;
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

/**
 * F05: a shell compiles code it does not contain, so its package.json must
 * still name every package that code imports, or `pnpm --filter` and
 * deploys see a graph that lies; and the root's package.json (features/,
 * seams/) must name it, or Node cannot resolve it from there. Code needs a
 * dependency; a test file may use a devDependency; a shell's own kit
 * (`@makan/cli/kit` in the cli shell) is its own name.
 */
function depsRule(root: string, files: readonly string[]): readonly Finding[] {
  const packages = new Map<string, PackageJson | undefined>();
  const read = (path: string): PackageJson | undefined => {
    if (!packages.has(path)) packages.set(path, existsSync(join(root, path)) ? (JSON.parse(readFileSync(join(root, path), 'utf8')) as PackageJson) : undefined);
    return packages.get(path);
  };
  const declares = (path: string, name: string, dev: boolean) => {
    const json = read(path);
    return json?.name === name || json?.dependencies?.[name] !== undefined || (dev && json?.devDependencies?.[name] !== undefined);
  };
  return files.flatMap((file): Finding[] => {
    const placed = placementOf(file);
    if (placed.kind !== 'surface' || !CODE.test(file)) return [];
    const test = placed.test || layout.roots[placed.root]?.surfaces[placed.surface]?.testOnly === true || /\.(test|type-test|spec)\.tsx?$/.test(file);
    const shell = `${dirname(projectOf(placed.root, placed.surface, placed.test))}/package.json`;
    const rootPackage = `${placed.root}/package.json`;
    const imported = new Set(ts.preProcessFile(readFileSync(join(root, file), 'utf8'), true, true).importedFiles.flatMap((f) => packageOf(f.fileName) ?? []));
    return [...imported].sort().flatMap((name): Finding[] => [
      ...(declares(shell, name, test) ? [] : [{ rule: 'F05' as const, file, message: `imports ${name}, which ${shell}, the shell that compiles it, does not declare`, fix: `add ${name} to ${shell} ${test ? 'devDependencies' : 'dependencies'}` }]),
      ...(declares(rootPackage, name, true) ? [] : [{ rule: 'F05' as const, file, message: `imports ${name}, which ${rootPackage} does not declare, so it does not resolve from ${placed.root}/`, fix: `add ${name} to ${rootPackage}` }]),
    ]);
  });
}
