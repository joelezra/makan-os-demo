import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import ts from 'typescript';
import { claim } from './lock.ts';
import { rentedCache } from './runner.ts';

/**
 * The build cache between runs: TypeScript's build state (`tsc -b` output and
 * .tsbuildinfo) and, off CI, the lint manifest (lint.ts), in a folder outside
 * the checkout (cacheBase). Off CI that folder is one per user, so every clone
 * and worktree on the machine starts from the build state the last green
 * typecheck left, wherever it ran. The gate (main.ts) takes one slot of it and
 * hands the steps MAKAN_CACHE_SLOT; `pnpm typecheck` on its own takes one too.
 *
 * A slot is a folder one process holds at a time (its lock is lock.ts
 * `claim`), so two runs at once (two gates, two worktrees) never write the same
 * files: the first free one of `SLOTS` is taken; with none free the run goes
 * uncached. Clear every cache: `rm -rf ~/.cache/makan/gate`, or the folder
 * MAKAN_CACHE names (docs in AGENTS.md).
 */
const SLOTS = 4;

export interface Slot {
  readonly dir: string;
  readonly release: () => void;
}

/**
 * The cache's folder: MAKAN_CACHE when set (the Mac's CI runner sets a volume
 * per runner slot; an empty one turns the cache off); else on a rented CI
 * runner a folder in its temp folder (runner.ts rentedCache, which ci.yml
 * restores and saves); else off CI one folder per user, shared by every clone
 * and worktree; else none.
 */
export function cacheBase(env: NodeJS.ProcessEnv, home: string = homedir()): string | undefined {
  const given = env['MAKAN_CACHE'];
  if (given !== undefined) return given === '' ? undefined : given;
  return rentedCache(env) ?? (env['CI'] === undefined ? join(home, '.cache', 'makan', 'gate') : undefined);
}

export function takeSlot(base: string, slots = SLOTS): Slot | null {
  for (let n = 1; n <= slots; n += 1) {
    const dir = join(base, `slot-${String(n)}`);
    const lock = join(dir, 'lock');
    try {
      mkdirSync(dir, { recursive: true });
      if (!claim(lock)) continue;
    } catch {
      return null;
    }
    let held = true;
    const release = () => {
      if (held) rmSync(lock, { recursive: true, force: true });
      held = false;
    };
    process.once('exit', release);
    return { dir, release };
  }
  return null;
}

/** Every project of the solution at `root`, parsed from its tsconfig, following the references from the root one. */
function tscProjects(root: string): readonly ts.ParsedCommandLine[] {
  const projects: ts.ParsedCommandLine[] = [];
  const seen = new Set<string>();
  const visit = (config: string) => {
    if (seen.has(config)) return;
    seen.add(config);
    const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined });
    if (parsed === undefined) return;
    projects.push(parsed);
    for (const reference of parsed.projectReferences ?? []) visit(ts.resolveProjectReferencePath(reference));
  };
  visit(join(root, 'tsconfig.json'));
  return projects;
}

/**
 * What `tsc -b` writes for the solution at `root`: each project's output
 * folder and .tsbuildinfo, repository-relative, read from the tsconfigs
 * themselves so a new project or a moved outDir needs no edit here.
 */
export function tscOutputs(root: string): readonly string[] {
  const outputs = new Set<string>();
  for (const { options } of tscProjects(root)) {
    if (options.outDir !== undefined) outputs.add(relative(root, options.outDir));
    const buildInfo = ts.getTsBuildInfoEmitOutputFilePath(options);
    if (buildInfo !== undefined) outputs.add(relative(root, buildInfo));
  }
  // A .tsbuildinfo inside an outDir is copied with it.
  return [...outputs].filter((output) => ![...outputs].some((other) => other !== output && output.startsWith(`${other}/`))).sort();
}

/** Per source file `tsc -b` compiles, repository-relative, the declaration files it emits for it: the file's type surface, what its importers see. */
export function declarationsOf(root: string): ReadonlyMap<string, readonly string[]> {
  const declarations = new Map<string, string[]>();
  for (const project of tscProjects(root)) {
    for (const file of project.fileNames) {
      const emitted = ts.getOutputFileNames(project, file, false).filter((output) => output.endsWith('.d.ts'));
      if (emitted.length > 0) declarations.set(relative(root, file), [...(declarations.get(relative(root, file)) ?? []), ...emitted.map((output) => relative(root, output))]);
    }
  }
  return declarations;
}

/**
 * A digest of every file the solution compiles, by content. typecheck.ts
 * writes it to the slot after a green `tsc -b` (`tsc-green`); lint.ts reads a
 * declaration file as a source's type surface only while the digest still
 * matches, so a declaration older than its source is never trusted.
 */
export function sourcesDigest(root: string): string {
  const files = [...new Set(tscProjects(root).flatMap((project) => project.fileNames))].sort();
  const digest = createHash('sha256');
  for (const file of files) digest.update(`${relative(root, file)} ${existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : '-'}\n`);
  return digest.digest('hex');
}

/**
 * Puts the cached build state into the checkout. Every restored file is dated
 * 1970, older than any source, so `tsc -b` never takes a project as up to date
 * from its timestamps alone: it rebuilds each one incrementally, checking
 * again every file whose content (its hash in .tsbuildinfo) changed and every
 * file that depends on one. Only into a checkout with no build state of its
 * own (a fresh clone or worktree, CI's checkout): one that has some keeps it,
 * since its own state matches its sources and `tsc -b` then skips what is up
 * to date by timestamp, where restored files make it re-hash every project
 * (5.6 s instead of 0.8 s on Joel's Mac). Returns the files restored.
 */
export function restoreTsc(root: string, cache: string): number {
  const outputs = tscOutputs(root);
  if (!existsSync(cache) || outputs.some((output) => existsSync(join(root, output)))) return 0;
  let restored = 0;
  for (const output of outputs) {
    const from = join(cache, output);
    if (!existsSync(from)) continue;
    const to = join(root, output);
    rmSync(to, { recursive: true, force: true });
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to, { recursive: true });
    restored += backdate(to);
  }
  return restored;
}

/** Replaces the cache with the checkout's build state, after a green `tsc -b`; a half-written copy never replaces a whole one. */
export function saveTsc(root: string, cache: string): void {
  const next = `${cache}.next`;
  rmSync(next, { recursive: true, force: true });
  for (const output of tscOutputs(root)) {
    const from = join(root, output);
    if (!existsSync(from)) continue;
    mkdirSync(dirname(join(next, output)), { recursive: true });
    cpSync(from, join(next, output), { recursive: true });
  }
  rmSync(cache, { recursive: true, force: true });
  mkdirSync(dirname(cache), { recursive: true });
  renameSync(next, cache);
}

function backdate(path: string): number {
  if (!statSync(path).isDirectory()) {
    utimesSync(path, 0, 0);
    return 1;
  }
  return readdirSync(path).reduce((count, name) => count + backdate(join(path, name)), 0);
}
