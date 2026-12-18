import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint, Linter } from 'eslint';
import ts from 'typescript';
import { declarationsOf, sourcesDigest } from './cache.ts';
import type { RunReport } from './lint-format.ts';
import { SUPPRESSIONS_FILE, formatSuppressions, pruned, readSuppressions, suppressed, suppressionFindings, writeSuppressions, type Breaches, type Suppressions } from './suppressions.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');

/** A top-level folder ESLint runs over, and for a layout root (features, seams) the folders of each of its surfaces. */
export interface LintEntry {
  readonly name: string;
  readonly folder: boolean;
  readonly surfaces?: readonly { readonly name: string; readonly folders: readonly string[] }[];
}

/**
 * ESLint over the whole repository, one process per top-level folder and one
 * for the rest, so no process holds every project's types at once: a single
 * `eslint .` ran past a 4 GB heap on the CI runner. A layout root (features,
 * seams) runs once per surface, then over what its surfaces leave: each surface
 * is compiled by its own shell project, and one `eslint features` held every
 * shell's types and ran past a 7680 MB heap on an 8 GiB runner. Every file is
 * still linted once: the last run is `.` with the folders already linted left
 * out. A heavy surface (heavyRun) of more than HEAVY_FOLDERS_IN_ONE_RUN
 * folders runs in as few even parts as keep each at that many or fewer: one
 * `eslint features/*\/domain` reached 8778 of its 9011 MB heap on CI
 * (12 Dec 2026), its halves 7484 MB and 3587 MB.
 * A folder that holds no file ESLint lints (patches/, the pnpm patches)
 * passes (`--no-error-on-unmatched-pattern`); V03 still checks every source
 * file is in a zone.
 */
export function lintRuns(entries: readonly LintEntry[]): readonly (readonly string[])[] {
  const folders = lintFolders(entries);
  const runs = folders.flatMap(({ name, surfaces = [] }) => [
    ...surfaces.filter((surface) => surface.folders.length > 0).flatMap((surface) => inParts(surface.folders)),
    [name, ...surfaces.flatMap((surface) => ['--ignore-pattern', `${name}/*/${surface.name}/`])],
  ]);
  return [...runs, ['.', ...folders.flatMap(({ name }) => ['--ignore-pattern', `${name}/`])]].map((args) => [...args, '--no-error-on-unmatched-pattern']);
}

const HEAVY_FOLDERS_IN_ONE_RUN = 8;

const LIGHT_FOLDERS_IN_ONE_RUN = 12;

function inParts(folders: readonly string[]): readonly (readonly string[])[] {
  const most = heavyRun(folders) ? HEAVY_FOLDERS_IN_ONE_RUN : LIGHT_FOLDERS_IN_ONE_RUN;
  if (folders.length <= most) return [folders];
  const size = Math.ceil(folders.length / Math.ceil(folders.length / most));
  return Array.from({ length: Math.ceil(folders.length / size) }, (_, part) => folders.slice(part * size, (part + 1) * size));
}

function lintFolders(entries: readonly LintEntry[]): readonly LintEntry[] {
  return entries.filter((entry) => entry.folder && !entry.name.startsWith('.') && entry.name !== 'node_modules' && entry.name !== 'docs');
}

/** The same split for a list of files: one run per surface of a layout root and per top-level folder that holds one, then one for the rest; a surface's files split by their feature folders as inParts splits the surface, so a partial run never holds more projects than a full one. */
export function fileRuns(files: readonly string[], entries: readonly LintEntry[]): readonly (readonly string[])[] {
  const folders = lintFolders(entries);
  const order = [...folders.flatMap(({ name, surfaces = [] }) => [...surfaces.map((surface) => `${name}/*/${surface.name}`), name]), '.'];
  const groups = new Map<string, string[]>();
  for (const file of files) {
    const [top = '', , surface] = file.split('/');
    const entry = file.includes('/') ? folders.find((folder) => folder.name === top) : undefined;
    const group = entry === undefined ? '.' : entry.surfaces?.some((known) => known.name === surface) === true ? `${top}/*/${surface ?? ''}` : top;
    groups.set(group, [...(groups.get(group) ?? []), file]);
  }
  return order.flatMap((group) => {
    const listed = groups.get(group);
    if (listed === undefined) return [];
    const parts = group.includes('/*/') ? byFolder(listed) : [listed];
    return parts.map((part) => [...part, '--no-warn-ignored']);
  });
}

function byFolder(files: readonly string[]): readonly (readonly string[])[] {
  const folderOf = (file: string) => file.split('/').slice(0, 3).join('/');
  const folders = [...new Set(files.map(folderOf))];
  return inParts(folders).map((part) => files.filter((file) => part.includes(folderOf(file))));
}

/** The repository's top-level entries, with the surface folders of each layout root (tools/features/layout.json). */
function lintEntries(root: string): readonly LintEntry[] {
  const layout = JSON.parse(readFileSync(join(root, 'tools', 'features', 'layout.json'), 'utf8')) as { roots: Record<string, { surfaces: Record<string, unknown> }> };
  return readdirSync(root, { withFileTypes: true }).map((entry): LintEntry => {
    const names = entry.isDirectory() ? Object.keys(layout.roots[entry.name]?.surfaces ?? {}) : [];
    if (names.length === 0) return { name: entry.name, folder: entry.isDirectory() };
    const units = readdirSync(join(root, entry.name), { withFileTypes: true }).filter((unit) => unit.isDirectory()).map((unit) => unit.name);
    return { name: entry.name, folder: true, surfaces: names.map((name) => ({ name, folders: units.map((unit) => `${entry.name}/${unit}/${name}`).filter((folder) => existsSync(join(root, folder))) })) };
  });
}

/**
 * What the last green lint saw, kept in the gate's cache slot (cache.ts):
 * `key` covers everything a file's lint result can depend on besides source
 * files (the Node version, the lockfile, every JSON file: tsconfigs, package
 * manifests, layout.json; eslint.config.js and every file it imports), and per
 * linted file its content hash, whether it declares globals, the files it
 * imported (null: outside the import graph) and its type surface (a hash of
 * the declarations `tsc -b` emitted for it; null: none, or not trusted).
 */
export interface LintManifest {
  readonly key: string;
  readonly files: Readonly<Record<string, LintedFile>>;
}

export interface LintedFile {
  readonly hash: string;
  readonly global: boolean;
  readonly imports: readonly string[] | null;
  readonly surface: string | null;
}

/** The import graph dependency-cruiser reads: per module it cruised, the repository files it imports (type-only imports too). */
export type ImportGraph = ReadonlyMap<string, readonly string[]>;

export type LintPlan = { readonly kind: 'full'; readonly why: string } | { readonly kind: 'files'; readonly files: readonly string[]; readonly why: string };

/**
 * Which files a lint must check, given the last green lint. ESLint's own
 * `--cache` is not used: it re-lints only a file whose content changed, and
 * the type-aware rules read other files' types, so adding a member to a union
 * left an unchanged file's switch non-exhaustive (E02) and the cache said
 * green. Here a changed file is linted with every file that imports it,
 * however indirectly, and a deleted file's importers (as the last green lint
 * saw them) with theirs. A changed file whose type surface is the same as
 * before is linted alone: its importers see the same types (the rule
 * `tsc -b` itself uses to skip checking a file's dependents again). Anything the graph cannot follow lints everything:
 * no green lint cached, a different key, or a changed or deleted file that is
 * outside the graph or declares globals (a script file, `declare global`,
 * `declare module`), before or after the change. A file outside the graph is
 * linted on every run.
 */
export function lintPlan(previous: LintManifest | null, key: string, files: ReadonlyMap<string, string>, graph: ImportGraph, declaresGlobals: (file: string) => boolean, surface: (file: string) => string | null): LintPlan {
  if (previous === null) return { kind: 'full', why: 'no green lint cached' };
  if (previous.key !== key) return { kind: 'full', why: 'the lockfile, a JSON file, the ESLint config or Node changed' };
  const before = new Map(Object.entries(previous.files));
  const changed = [...files].filter(([file, hash]) => before.get(file)?.hash !== hash).map(([file]) => file);
  const deleted = [...before.keys()].filter((file) => !files.has(file));
  for (const file of changed) {
    if (!graph.has(file) || before.get(file)?.imports === null) return { kind: 'full', why: `${file} changed and is outside the import graph` };
    if (declaresGlobals(file) || before.get(file)?.global === true) return { kind: 'full', why: `${file} changed and declares globals` };
  }
  for (const file of deleted) {
    if (before.get(file)?.imports === null) return { kind: 'full', why: `${file} was deleted and was outside the import graph` };
    if (before.get(file)?.global === true) return { kind: 'full', why: `${file} was deleted and declared globals` };
  }
  const importers = new Map<string, string[]>();
  for (const [file, imports] of graph) for (const imported of imports) importers.set(imported, [...(importers.get(imported) ?? []), file]);
  const gone = new Set(deleted);
  const orphaned = [...before].filter(([file, entry]) => files.has(file) && (entry.imports ?? []).some((imported) => gone.has(imported))).map(([file]) => file);
  const reshaped = changed.filter((file) => {
    const now = surface(file);
    return now === null || now !== before.get(file)?.surface;
  });
  const reached = new Set([...changed, ...orphaned]);
  const queue = [...reshaped, ...orphaned];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    for (const importer of importers.get(file) ?? []) {
      if (!reached.has(importer)) {
        reached.add(importer);
        queue.push(importer);
      }
    }
  }
  const lint = [...files.keys()].filter((file) => reached.has(file) || !graph.has(file)).sort();
  return { kind: 'files', files: lint, why: `${String(changed.length)} changed (${String(reshaped.length)} with a new type surface) and ${String(deleted.length)} deleted since the last green lint` };
}

/** A file whose declarations reach files that never import it: a script (no import or export) or one with `declare global` or `declare module '...'`. */
export function declaresGlobals(path: string, text: string): boolean {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false);
  if (!ts.isExternalModule(source)) return true;
  return source.statements.some((statement) => ts.isModuleDeclaration(statement) && (ts.isStringLiteral(statement.name) || (statement.flags & ts.NodeFlags.GlobalAugmentation) !== 0));
}

const CODE = /\.[cm]?[jt]sx?$/;

function git(root: string, args: readonly string[]): string {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
}

const sha = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');

function importGraph(root: string): ImportGraph {
  const run = spawnSync(join(root, 'node_modules', '.bin', 'depcruise'), ['--config', 'tools/boundaries/dependency-cruiser.mjs', '--output-type', 'json', '.'], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`depcruise: ${run.stderr}`);
  const cruised = JSON.parse(run.stdout) as { modules: { source: string; coreModule?: boolean; dependencies: { resolved: string; coreModule?: boolean; couldNotResolve?: boolean }[] }[] };
  const local = (module: { source: string; coreModule?: boolean }) => module.coreModule !== true && !module.source.startsWith('node_modules/') && !module.source.includes('/node_modules/');
  const modules = new Set(cruised.modules.filter(local).map((module) => module.source));
  return new Map(cruised.modules.filter(local).map((module) => [module.source, [...new Set(module.dependencies.filter((dependency) => dependency.couldNotResolve !== true && modules.has(dependency.resolved)).map((dependency) => dependency.resolved))].sort()]));
}

/** The files ESLint lints: every code file git tracks or would track, less ESLint's ignores; and the key (LintManifest). */
async function snapshot(root: string, graph: ImportGraph): Promise<{ readonly files: ReadonlyMap<string, string>; readonly key: string }> {
  const listed = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter((file) => file !== '' && existsSync(join(root, file)));
  const eslint = new ESLint({ cwd: root });
  const code = listed.filter((file) => CODE.test(file));
  const ignored = await Promise.all(code.map((file) => eslint.isPathIgnored(join(root, file))));
  const files = new Map(code.filter((_, i) => ignored[i] !== true).map((file) => [file, sha(readFileSync(join(root, file)))]));
  const config = new Set(['eslint.config.js']);
  for (const file of config) for (const imported of graph.get(file) ?? []) config.add(imported);
  const keyed = [...listed.filter((file) => file === 'pnpm-lock.yaml' || file.endsWith('.json')), ...config].sort();
  const key = sha([process.version, ...keyed.map((file) => `${file}\0${sha(readFileSync(join(root, file)))}`)].join('\n'));
  return { files, key };
}

const MiB = 1024 ** 2;
/**
 * Memory the rest of a CI job holds beside ESLint's heap: its own code and
 * buffers (about 500 MB more RSS than heap), the gate, pnpm. Main's `eslint
 * features` needs more than 5120 MB of heap, so a 6 GiB runner must still give
 * it 5632: a bigger headroom turns that runner red with a heap out of memory.
 */
const HEADROOM_MB = 512;

/** The heap ESLint runs with: the memory this process may use less the headroom. */
export function eslintHeapMb(limitBytes: number): number {
  return Math.max(2048, Math.floor(limitBytes / MiB) - HEADROOM_MB);
}

/**
 * What two lanes leave beside their heaps, measured 7 Dec 2026 (board evidence
 * 336): the machine itself, 1247 MB at rest on ubicloud-standard-4, and the
 * gate's own Node and pnpm processes; and each ESLint process's memory beyond
 * its heap, at most 842 MB (`eslint packages`, RSS less heapTotal).
 */
const MACHINE_MB = 1600;
const BEYOND_HEAP_MB = 900;

/**
 * The heap each class of run reaches today: a heavy run (heavyRun)
 * `eslint features/*\/domain`, 7281 MB, and a light one `eslint
 * features/*\/station`, 2884 MB, the most of the rest. Two lanes run only
 * where each class's share leaves it GROWTH times that.
 */
const HEAP_NEEDS_MB = { heavy: 7300, light: 2900 } as const;
const GROWTH = 1.2;

/** How many lanes the runs take, and the heap ceiling of a heavy run (heavyRun) and of a light one, in MB. */
export interface RunHeaps {
  readonly lanes: 1 | 2;
  readonly heavy: number;
  readonly light: number;
}

/**
 * The heap ceilings, by class of run, so a run's ceiling is the same in
 * either lane and on a full or an incremental plan. At most one heavy run
 * runs at a time (inLanes), so what runs at once holds at most a heavy and
 * a light ceiling: two lanes split what the memory holds beside the machine
 * and both ESLint processes by what each class needs, and a run that outgrows
 * its share stops at its own ceiling with Node's heap error, instead of the
 * kernel killing whichever process it picks. On ubicloud-standard-4 (15991 MB
 * as CI reads it): 9011 and 3579 MB. One lane, where the memory cannot give
 * both that room, gives every run the heap one run alone gets (eslintHeapMb).
 */
export function runHeaps(limitBytes: number): RunHeaps {
  const heaps = Math.floor(limitBytes / MiB) - MACHINE_MB - 2 * BEYOND_HEAP_MB;
  const needed = HEAP_NEEDS_MB.heavy + HEAP_NEEDS_MB.light;
  if (heaps < needed * GROWTH) {
    const alone = eslintHeapMb(limitBytes);
    return { lanes: 1, heavy: alone, light: alone };
  }
  return { lanes: 2, heavy: Math.floor((heaps * HEAP_NEEDS_MB.heavy) / needed), light: Math.floor((heaps * HEAP_NEEDS_MB.light) / needed) };
}

/** One ESLint run: its arguments and what the log calls it. */
export interface EslintRun {
  readonly args: readonly string[];
  readonly shown: string;
}

/**
 * Runs every task, `lanes` at a time, telling each its lane. The heavy ones
 * (heavyRun) run one after the other in the first lane, never together: each
 * holds most of the memory (runHeaps). The rest go heaviest first to
 * whichever lane is free, so the lanes end close together. Every task runs
 * whatever another's result, so a red run never hides a later run's findings.
 * The results come back in the tasks' order.
 */
export async function inLanes<T>(tasks: readonly { readonly heavy: boolean; readonly weight: number; readonly run: (lane: number) => Promise<T> }[], lanes: number): Promise<T[]> {
  const sorted = tasks.map((task, index) => ({ ...task, index })).sort((a, b) => b.weight - a.weight);
  const heavy = sorted.filter((task) => task.heavy);
  const queue = sorted.filter((task) => !task.heavy);
  const results: T[] = [];
  const lane = async (own: typeof sorted, index: number) => {
    for (let task = own.shift() ?? queue.shift(); task !== undefined; task = own.shift() ?? queue.shift()) results[task.index] = await task.run(index);
  };
  await Promise.all(Array.from({ length: lanes }, (_, index) => lane(index === 0 ? heavy : [], index)));
  return results;
}

/**
 * Whether a run is one of the two that peaked at 14.3 GB together (7 Dec 2026, board evidence 336):
 * it lints only packages or features' domain surfaces, by folder or by file.
 */
export function heavyRun(args: readonly string[]): boolean {
  const named = args.filter((arg) => !arg.startsWith('--'));
  return named.length > 0 && named.every((path) => path === 'packages' || path.startsWith('packages/') || /^features\/[^/]+\/domain(\/|$)/.test(path));
}

/**
 * Seconds each run of lintRuns took, by what it lints: the times it printed
 * in two lanes on the Mac (7 Dec 2026, task 336). `features` and `seams` are
 * the runs over what their surfaces leave, `.` the run over the rest.
 */
const RUN_SECONDS: Readonly<Record<string, number>> = {
  'features/*/domain': 96,
  packages: 72,
  'features/*/station': 21,
  'features/*/checks': 19,
  tools: 18,
  'features/*/ui': 17,
  'features/*/cloud': 13,
  'seams/*/adapters': 11,
  'features/*/e2e': 7,
  'seams/*/device': 5,
  'seams/*/emulator': 5,
  features: 5,
  seams: 5,
  'seams/*/port': 3,
  patches: 1,
};

/** The run over the rest (`.`), and any folder or file no measured run names. */
const OTHER_SECONDS = 2;

/**
 * A run's weight: the seconds its run took (RUN_SECONDS), found by the first
 * folder or file it names, so a run over listed files weighs what the run
 * over their surface or folder does: loading the project's types is most of it.
 */
export function runSeconds(args: readonly string[]): number {
  const path = args.find((arg) => !arg.startsWith('--')) ?? '.';
  const [top = '.', , surface] = path.split('/');
  return RUN_SECONDS[`${top}/*/${surface ?? ''}`] ?? RUN_SECONDS[path.includes('/') ? top : path] ?? OTHER_SECONDS;
}

/**
 * The memory this process may use, in bytes: the cgroup v2 then v1 limit (the
 * Mac's runner containers), else the machine's RAM (a Ubicloud or GitHub VM,
 * a laptop). A fixed heap where no cgroup limit is read ignored the VM's size:
 * Ubicloud's runners set none, and the 6144 MB it gave ran out on `eslint
 * features/<f>/domain`, whose live heap reached 5924 MB.
 */
export function memoryLimit(read: (path: string) => string | null = readIfThere, machine = totalmem()): number {
  for (const path of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    const text = read(path)?.trim();
    if (text === undefined) continue;
    const bytes = Number(text);
    // cgroup v1 writes "no limit" as a number near 2^63, v2 as "max".
    return Number.isSafeInteger(bytes) && bytes > 0 && bytes < machine ? bytes : machine;
  }
  return machine;
}

function readIfThere(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/**
 * How an ESLint run ended. A child that ended on a signal has no exit code: a
 * SIGKILL on a CI runner is nearly always the kernel out of memory (the
 * container's limit, or the VM's RAM), a SIGABRT nearly always Node at its
 * heap ceiling. Either is said, with the heap and the limit, instead of a bare red.
 */
export function eslintEnd(ended: { readonly status: number | null; readonly signal: NodeJS.Signals | null; readonly error?: NodeJS.ErrnoException }, heapMb: number, limitBytes: number, raise: string | null): { readonly code: number; readonly said: string | null } {
  if (ended.error !== undefined) return { code: 1, said: `eslint did not start: ${ended.error.code ?? ended.error.message}` };
  if (ended.status !== null) return { code: ended.status, said: null };
  const memory = `${String(Math.floor(limitBytes / MiB))} MB of memory (a bigger runner: ci.yml's gate matrix, or MAKAN_RUNNER_MEMORY on the Mac)`;
  if (ended.signal === 'SIGABRT') return { code: 1, said: `eslint aborted (SIGABRT), most likely at its heap ceiling of ${String(heapMb)} MB (Node's heap error is above): lint less in this run (lintRuns), ${raise === null ? '' : `raise ${raise}, `}or ${memory}` };
  const oom = ended.signal === 'SIGKILL' ? ', most likely out of memory' : '';
  return { code: 1, said: `eslint was killed (${ended.signal ?? 'no signal'})${oom}: its heap was ${String(heapMb)} MB in ${memory}` };
}

/**
 * Loaded into each ESLint process: at exit it writes its peak resident memory
 * in KB and its heap in bytes to file descriptor 3, if the gate opened one.
 * ESLint's heap at exit is its peak: it holds the program's types to the end
 * (equal to the heap sampled every 50 ms for features/*\/domain, station,
 * checks and packages, 3% under it for tools; Mac, 7 Dec 2026, n=1 each).
 */
const PEAK_HOOK = `data:text/javascript,${encodeURIComponent("import{writeSync}from'node:fs';process.on('exit',()=>{try{writeSync(3,`${process.resourceUsage().maxRSS} ${process.memoryUsage().heapTotal}`)}catch{}})")}`;

/** What ESLint's runs found: their status, each linted file's breaches, whether every run reported, and the files ESLint could not parse, whose breaches are unknown. */
interface Linted {
  readonly code: number;
  readonly breaches: Breaches;
  readonly reported: boolean;
  readonly unparsed: ReadonlySet<string>;
}

/**
 * ESLint's runs (scheduleEslint). A run says when it starts, so a stalled one
 * shows; its output is held until it ends, then printed whole with its time
 * and peak memory, so two lanes never interleave their findings. A red run
 * makes the lint red with its status.
 */
async function eslintRuns(root: string, runs: readonly EslintRun[], quiet: string | null): Promise<Linted> {
  const limit = memoryLimit();
  const heaps = runHeaps(limit);
  const ceilings = heaps.lanes === 1 ? `heap at most ${String(heaps.heavy)} MB` : `heap at most ${String(heaps.heavy)} MB for a heavy run (packages, features/*/domain) and ${String(heaps.light)} MB for any other`;
  process.stdout.write(`lint: ${String(runs.length)} ESLint runs in ${String(heaps.lanes)} lane${heaps.lanes === 1 ? '' : 's'}, ${ceilings}, in ${String(Math.floor(limit / MiB))} MB of memory\n`);
  const reports = mkdtempSync(join(tmpdir(), 'makan-lint-'));
  try {
    const index = new Map(runs.map((run, i) => [run, i]));
    const ended = await scheduleEslint(runs, limit, (run, lane, heap, raise) => eslintRun(root, run.args, run.shown, lane, heap, limit, raise, join(reports, `${String(index.get(run))}.json`), quiet));
    return {
      code: ended.find(({ code }) => code !== 0)?.code ?? 0,
      breaches: new Map(ended.flatMap(({ report }) => Object.entries(report?.breaches ?? {}))),
      reported: ended.every(({ report }) => report !== null),
      unparsed: new Set(ended.flatMap(({ report }) => Object.entries(report?.left ?? {}).flatMap(([file, rules]) => ('' in rules ? [file] : [])))),
    };
  } finally {
    rmSync(reports, { recursive: true, force: true });
  }
}

/** The gate's ESLint formatter (lint-format.ts): it reports each run's breaches to the gate and prints ESLint's stylish output. */
const FORMATTER = join(import.meta.dirname, 'lint-format.ts');

/**
 * A run's code once its report is read: as ESLint said, but with `quiet`
 * (`pnpm lint --suppress <rule>`) an exit of 1 whose only errors left are
 * that rule's is green, since the rule's entries are written from this run.
 */
function runCode(code: number, report: RunReport | null, quiet: string | null): number {
  if (code !== 1 || quiet === null || report === null) return code;
  return Object.values(report.left).every((rules) => Object.keys(rules).every((rule) => rule === quiet)) ? 0 : code;
}

/**
 * Runs ESLint's runs in the lanes runHeaps gives (inLanes), each with its
 * class's heap ceiling, and the constant that raises it (null in one lane).
 */
export function scheduleEslint<T>(runs: readonly EslintRun[], limitBytes: number, start: (run: EslintRun, lane: number, heapMb: number, raise: string | null) => Promise<T>): Promise<T[]> {
  const heaps = runHeaps(limitBytes);
  return inLanes(
    runs.map((run) => {
      const heavy = heavyRun(run.args);
      const raise = heaps.lanes === 1 ? null : `HEAP_NEEDS_MB.${heavy ? 'heavy' : 'light'}`;
      return { heavy, weight: runSeconds(run.args), run: (lane: number) => start(run, lane, heavy ? heaps.heavy : heaps.light, raise) };
    }),
    heaps.lanes,
  );
}

/** The share of its heap ceiling past which a run warns: the domain run sat at 77% (6975 of 9011 MB, Mac, 7 Dec 2026). */
const WARN_AT = 0.85;

/** The line a run whose heap peak passed WARN_AT of its ceiling prints, else null: the lint stays green, the run is near going red. */
export function heapWarning(shown: string, heapMb: number, ceilingMb: number, raise: string | null): string | null {
  if (heapMb < ceilingMb * WARN_AT) return null;
  const fix = raise === null ? "a bigger runner (ci.yml's gate matrix, or MAKAN_RUNNER_MEMORY on the Mac)" : `raise ${raise} in tools/gate/src/lint.ts`;
  return `lint warning: heap peak ${String(heapMb)} MB is ${String(Math.round((heapMb * 100) / ceilingMb))}% of its ${String(ceilingMb)} MB ceiling, which aborts the run red: ${fix} before then: ${shown}`;
}

function eslintRun(root: string, args: readonly string[], shown: string, lane: number, heap: number, limit: number, raise: string | null, reportPath: string, quiet: string | null): Promise<{ readonly code: number; readonly report: RunReport | null }> {
  process.stdout.write(`eslint started in lane ${String(lane + 1)}, heap at most ${String(heap)} MB: ${shown}\n`);
  const started = performance.now();
  // The suppressions file applies on every run (ESLint reads it from the cwd); an entry above its breaches is the gate's V14, not ESLint's exit 2.
  const child = spawn(join(root, 'node_modules', '.bin', 'eslint'), [...args, '--format', FORMATTER, '--pass-on-unpruned-suppressions'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
    env: { ...process.env, NODE_OPTIONS: `--max-old-space-size=${String(heap)} --import=${PEAK_HOOK}`, MAKAN_LINT_REPORT: reportPath },
  });
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  let peak = '';
  child.stdout?.on('data', (chunk: Buffer) => out.push(chunk));
  child.stderr?.on('data', (chunk: Buffer) => err.push(chunk));
  child.stdio[3]?.on('data', (chunk: Buffer) => (peak += chunk.toString()));
  return new Promise((resolve) => {
    let ended = false;
    const end = (run: { readonly status: number | null; readonly signal: NodeJS.Signals | null; readonly error?: NodeJS.ErrnoException }) => {
      if (ended) return;
      ended = true;
      const exit = eslintEnd(run, heap, limit, raise);
      const report = readReport(reportPath);
      const code = runCode(exit.code, report, quiet);
      const { said } = exit;
      const [rssKb, heapBytes] = peak.split(' ').map(Number);
      const read = rssKb === undefined || heapBytes === undefined || !Number.isFinite(rssKb) || !Number.isFinite(heapBytes) ? null : { rssMb: Math.round(rssKb / 1024), heapMb: Math.round(heapBytes / MiB) };
      const warning = read === null ? null : heapWarning(shown, read.heapMb, heap, raise);
      const memory = read === null ? 'peak memory not read' : `peak ${String(read.rssMb)} MB, heap ${String(read.heapMb)} MB`;
      process.stdout.write(Buffer.concat([...out, Buffer.from(`eslint ${code === 0 ? 'green' : 'red'} in ${((performance.now() - started) / 1000).toFixed(1)} s, ${memory}: ${shown}\n${warning === null ? '' : `${warning}\n`}`)]));
      process.stderr.write(Buffer.concat([...err, Buffer.from(said === null ? '' : `${said}\n`)]));
      resolve({ code, report });
    };
    child.on('error', (error) => {
      end({ status: null, signal: null, error });
    });
    child.on('close', (status, signal) => {
      end({ status, signal });
    });
  });
}

/**
 * Per source file, a hash of the declarations `tsc -b` emitted for it, read
 * only when the slot's `tsc-green` (typecheck.ts) matches the sources as they
 * are now, so the declarations are those of these sources; else null for every file.
 */
function surfaces(root: string, slot: string): (file: string) => string | null {
  let green: string | null = null;
  try {
    green = readFileSync(join(slot, 'tsc-green'), 'utf8');
  } catch {
    return () => null;
  }
  if (green !== sourcesDigest(root)) return () => null;
  const declarations = declarationsOf(root);
  const known = new Map<string, string | null>();
  return (file) => {
    if (!known.has(file)) {
      const emitted = declarations.get(file);
      known.set(file, emitted === undefined || !emitted.every((output) => existsSync(join(root, output))) ? null : sha(emitted.map((output) => readFileSync(join(root, output), 'utf8')).join('\0')));
    }
    return known.get(file) ?? null;
  };
}

function readReport(path: string): RunReport | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as RunReport;
  } catch {
    return null;
  }
}

function readManifest(path: string): LintManifest | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as LintManifest;
  } catch {
    return null;
  }
}

/** The cache slot the lint plans from: MAKAN_CACHE_SLOT, but never on CI. */
export function lintSlot(env: NodeJS.ProcessEnv): string | undefined {
  return env['CI'] === undefined ? env['MAKAN_CACHE_SLOT'] : undefined;
}

/**
 * What `pnpm lint` does besides linting: `--prune` lowers each suppression to
 * its file's breaches and removes the spent ones; `--suppress <rule>` writes
 * the entries of one ESLint rule (`boundaries/<name>`, `no-var`), as many as
 * there are breaches now, in every file: how a new row's PR lands green, and
 * run again it takes in a breach that landed since. Both lint every file.
 */
export type LintMode = { readonly kind: 'check' } | { readonly kind: 'prune' } | { readonly kind: 'suppress'; readonly rule: string };

export function lintMode(argv: readonly string[]): LintMode | { readonly usage: string } {
  const [flag, rule] = argv;
  if (flag === undefined) return { kind: 'check' };
  if (argv.length === 1 && flag === '--prune') return { kind: 'prune' };
  if (argv.length === 2 && flag === '--suppress' && rule !== undefined && rule !== '' && !rule.startsWith('-')) return { kind: 'suppress', rule };
  return { usage: 'usage: pnpm lint [--prune | --suppress <eslint rule>]' };
}

/**
 * Why `rule` cannot be suppressed, or null: it must be an ESLint rule the
 * config can turn on, a core rule or `<plugin>/<rule>` of a plugin a block of
 * the root config registers. A row id (E15) is refused by name: a row's
 * entries are its ESLint rule's, which its zones in rules.ts name.
 */
async function suppressProblem(root: string, rule: string): Promise<string | null> {
  if (/^[A-Z]\d+$/.test(rule)) return `lint --suppress takes an ESLint rule name, never a row id such as ${rule}: the row's zones in tools/boundaries/rules.ts name its rule (boundaries/<name>, no-restricted-syntax...)`;
  if (!rule.includes('/')) {
    try {
      new Linter().verify('', { rules: { [rule]: 'error' } });
      return null;
    } catch {
      return `lint --suppress: ${rule} is no core ESLint rule: name a core rule or <plugin>/<rule>`;
    }
  }
  const config = (await import(pathToFileURL(join(root, 'eslint.config.js')).href)) as { readonly default: readonly { readonly plugins?: Readonly<Record<string, { readonly rules?: Readonly<Record<string, unknown>> }>> }[] };
  const known = new Set(config.default.flatMap((block) => Object.entries(block.plugins ?? {}).flatMap(([name, plugin]) => Object.keys(plugin.rules ?? {}).map((own) => `${name}/${own}`))));
  return known.has(rule) ? null : `lint --suppress: ${rule} is no ESLint rule of this config (eslint.config.js): name a core rule or <plugin>/<rule>`;
}

/**
 * The lint. Without a cache slot (MAKAN_CACHE_SLOT, cache.ts), or on CI
 * (`CI` set), every file, as lintRuns splits it: CI is the check main
 * requires, so its lint never trusts a cache; only the pre-push gate, whose
 * miss CI still catches, plans. With a slot off CI, the files lintPlan names,
 * and after a green run the manifest the next run starts from.
 * MAKAN_CACHE_REFRESH (main.ts: every run on main) lints every file and still
 * writes the manifest. `--prune` and `--suppress` (LintMode) lint every file.
 *
 * Every run applies eslint-suppressions.json (V14, suppressions.ts), and a
 * check fails on a count its file's breaches no longer reach, on one they
 * pass (ESLint lists them), on an entry for a file that is gone, and, on a
 * full lint, on an entry for a file no run linted: a dead entry for an ignored
 * file would come back to life when the ignore is lifted and silently suppress
 * that many new breaches, and the growth step never sees it, since the entry
 * did not grow.
 */
export async function lint(root = ROOT, slot = lintSlot(process.env), refresh = process.env['MAKAN_CACHE_REFRESH'] === '1', mode: LintMode = { kind: 'check' }): Promise<number> {
  const read = readSuppressions(root);
  if ('error' in read) {
    process.stderr.write(`${read.error}\n`);
    return 1;
  }
  const problem = mode.kind === 'suppress' ? await suppressProblem(root, mode.rule) : null;
  if (problem !== null) {
    process.stderr.write(`${problem}\n`);
    return 2;
  }
  const entries = lintEntries(root);
  if (slot === undefined || slot === '' || mode.kind !== 'check') {
    const linted = await eslintRuns(root, lintRuns(entries).map((args) => ({ args, shown: args.join(' ') })), mode.kind === 'suppress' ? mode.rule : null);
    return settle(root, read.suppressions, linted, true, mode);
  }
  const path = join(slot, 'eslint.json');
  const graph = importGraph(root);
  const { files, key } = await snapshot(root, graph);
  const previous = readManifest(path);
  const globals = new Map<string, boolean>();
  const isGlobal = (file: string) => {
    const known = globals.get(file) ?? declaresGlobals(file, readFileSync(join(root, file), 'utf8'));
    globals.set(file, known);
    return known;
  };
  const surface = surfaces(root, slot);
  const plan: LintPlan = refresh ? { kind: 'full', why: 'a refresh run (on main)' } : lintPlan(previous, key, files, graph, isGlobal, surface);
  process.stdout.write(plan.kind === 'full' ? `lint: every file (${plan.why})\n` : `lint: ${String(plan.files.length)} of ${String(files.size)} files (${plan.why})\n`);
  const runs = plan.kind === 'full' ? lintRuns(entries).map((args) => ({ args, shown: args.join(' ') })) : fileRuns(plan.files, entries).map((args) => ({ args, shown: `${String(args.length - 1)} listed files` }));
  const status = settle(root, read.suppressions, await eslintRuns(root, runs, null), plan.kind === 'full', mode);
  if (status !== 0) return status;
  const kept = plan.kind === 'full' || previous === null ? {} : previous.files;
  const next: LintManifest = {
    key,
    files: Object.fromEntries([...files].map(([file, hash]) => [file, { hash, global: kept[file]?.hash === hash ? kept[file].global : isGlobal(file), imports: graph.get(file) ?? null, surface: surface(file) } satisfies LintedFile])),
  };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.next`, JSON.stringify(next));
  renameSync(`${path}.next`, path);
  return 0;
}

/**
 * After the runs: a check prints what V14 finds and fails on it; a prune or a
 * suppress writes the file, and only from a lint that measured every file: a
 * run that crashed, or a file ESLint cannot parse, would read as no breaches.
 * A check judges the entries of the files it measured, calls an entry
 * unreached only when every run of a full lint reported, and fails when a run
 * passed without its report.
 */
function settle(root: string, suppressions: Suppressions, linted: Linted, full: boolean, mode: LintMode): number {
  if (mode.kind === 'check') {
    const measured = Object.fromEntries(Object.entries(suppressions).filter(([file]) => !linted.unparsed.has(file)));
    const found = [
      ...suppressionFindings(measured, linted.breaches, full && linted.reported, (file) => existsSync(join(root, file))),
      // ESLint green but a report missing or unreadable: its files' suppressions went unjudged, so the lint is not green.
      ...(linted.reported || linted.code !== 0 ? [] : [`V14: an ESLint run passed without its report, so ${SUPPRESSIONS_FILE} went unjudged for its files: run pnpm lint again; a report that never comes is a bug of the gate's formatter (tools/gate/src/lint-format.ts)`]),
    ];
    if (found.length > 0) process.stderr.write(`${found.join('\n')}\n`);
    return linted.code !== 0 ? linted.code : found.length > 0 ? 1 : 0;
  }
  const said = mode.kind === 'prune' ? 'lint --prune' : `lint --suppress ${mode.rule}`;
  const unmeasured = !linted.reported ? 'an ESLint run ended without its report' : linted.unparsed.size > 0 ? `ESLint cannot parse ${[...linted.unparsed].sort().join(', ')}` : null;
  if (unmeasured !== null) {
    process.stderr.write(`${said}: ${unmeasured}, so ${SUPPRESSIONS_FILE} is left as it was\n`);
    return linted.code === 0 ? 1 : linted.code;
  }
  const next = mode.kind === 'prune' ? pruned(suppressions, linted.breaches) : suppressed(suppressions, linted.breaches, mode.rule);
  const before = formatSuppressions(suppressions);
  const after = formatSuppressions(next);
  if (after !== before) writeSuppressions(root, next);
  const total = (text: string) => Object.values(JSON.parse(text) as Suppressions).flatMap((rules) => Object.values(rules)).reduce((sum, { count }) => sum + count, 0);
  process.stdout.write(`${said}: ${SUPPRESSIONS_FILE} ${after === before ? 'unchanged' : 'written'}, ${String(total(before))} suppressed breaches before, ${String(total(after))} now\n`);
  return linted.code;
}

if (import.meta.main) {
  const mode = lintMode(process.argv.slice(2));
  if ('usage' in mode) {
    process.stderr.write(`${mode.usage}\n`);
    process.exit(2);
  }
  const code = await lint(ROOT, lintSlot(process.env), process.env['MAKAN_CACHE_REFRESH'] === '1', mode);
  // dependency-cruiser after a green ESLint, as `pnpm lint` always ran them: here, so `pnpm lint --prune` reaches this file and not depcruise.
  process.exitCode = code !== 0 ? code : (spawnSync(join(ROOT, 'node_modules', '.bin', 'depcruise'), ['--config', 'tools/boundaries/dependency-cruiser.mjs', '--output-type', 'err-long', '.'], { cwd: ROOT, stdio: 'inherit' }).status ?? 1);
}
