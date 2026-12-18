import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * Locks made of folders, which only one process can make: the gate's cache
 * slots (cache.ts) and the machine's heavy lock (holdHeavy). A lock whose
 * process is gone (a killed gate, a cancelled CI job in a container now gone)
 * is taken over.
 */
export interface Owner {
  readonly host: string;
  readonly pid: number;
  /** What holds it and where, for the line a queued run prints. */
  readonly what?: string;
  readonly cwd?: string;
  /** When the owner started (epoch ms), so a pid the system has since given another process does not keep the lock live. */
  readonly started?: number;
}

/**
 * mkdir is atomic: the process that makes the lock folder holds it. A lock left
 * by a process that is gone is taken over once, by one process only: the takeover
 * itself holds `<lock>.takeover` (mkdir again) and checks the lock is still
 * dead under it, so a second process that also found it dead never removes the
 * lock the first one has just made. The dead lock is renamed to a name of its
 * own before it is removed, so the name is free at once; a takeover whose process
 * died is cleared the same way, and only when the folder moved is still old,
 * so a fresh takeover another process made meanwhile is never counted as cleared.
 * A lock that vanishes between the failed mkdir and the check is simply tried
 * again. Any error but EEXIST (an unwritable folder: EACCES, EROFS, ENOSPC) is
 * thrown, never taken for a busy lock.
 */
export function claim(lock: string, what?: string): boolean {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      mkdirSync(lock);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (alive(lock) || !takeOver(lock)) return false;
      continue;
    }
    try {
      writeFileSync(join(lock, 'owner.json'), JSON.stringify({ host: hostname(), pid: process.pid, started: Math.round(Date.now() - process.uptime() * 1000), ...(what !== undefined && { what, cwd: process.cwd() }) } satisfies Owner));
    } catch (error) {
      rmSync(lock, { recursive: true, force: true });
      throw error;
    }
    return true;
  }
  return false;
}

/** Removes a dead lock under `<lock>.takeover`; false when another process holds the takeover (the lock counts as busy). */
function takeOver(lock: string): boolean {
  const guard = `${lock}.takeover`;
  try {
    mkdirSync(guard);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (modifiedWithin(guard, 60_000)) return false;
    const tomb = bury(guard);
    if (tomb === null) return false;
    const stale = !modifiedWithin(tomb, 60_000);
    rmSync(tomb, { recursive: true, force: true });
    return stale;
  }
  try {
    if (alive(lock)) return false;
    const tomb = bury(lock);
    if (tomb !== null) rmSync(tomb, { recursive: true, force: true });
    return true;
  } finally {
    rmSync(guard, { recursive: true, force: true });
  }
}

/** Renames `path` to a name of its own, so only one process moves it; null when it is already gone. */
function bury(path: string): string | null {
  const tomb = `${path}.dead-${String(process.pid)}-${String(Date.now())}`;
  try {
    renameSync(path, tomb);
    return tomb;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return null;
  }
}

function modifiedWithin(path: string, ms: number): boolean {
  try {
    return statSync(path).mtimeMs > Date.now() - ms;
  } catch {
    return false;
  }
}

function ownerOf(lock: string): Owner | null {
  try {
    return JSON.parse(readFileSync(join(lock, 'owner.json'), 'utf8')) as Owner;
  } catch {
    return null;
  }
}

/** A lock is live while its owner runs on this host (a CI container has a host name of its own, so a pid reused in a later container is not mistaken for the owner) and its pid's process started when the owner did (a pid reused on this host is not the owner either). A lock with no owner file is live for a minute: it is being made. A lock that is gone is not live. */
function alive(lock: string): boolean {
  const owner = ownerOf(lock);
  if (owner === null) return modifiedWithin(lock, 60_000);
  if (owner.host !== hostname()) return false;
  try {
    process.kill(owner.pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EPERM') return false;
  }
  return owner.started === undefined || sameStart(owner.pid, owner.started);
}

/** Whether `pid`'s process started at `started` (epoch ms), give or take 30 s: ps prints whole seconds and the fork time, which on a loaded machine comes seconds before node starts its clock. A host without ps, or a date it prints that cannot be read, keeps the pid check alone. */
function sameStart(pid: number, started: number): boolean {
  let printed: string;
  try {
    printed = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C' } }).trim();
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
  const actual = Date.parse(printed);
  return Number.isNaN(actual) || Math.abs(actual - started) <= 30_000;
}

/**
 * A run that names test files or folders (`vitest run tools/gate/src/lock.test.ts`,
 * `playwright test features/<f>/e2e/`): a few tests, light enough to run beside
 * a full one, so it takes no lock. Any argument without a leading `-` that holds
 * a `/` or names a .test or .spec file counts, so a flag's value with a `/`
 * (`--reporter ./x.ts`) makes a run targeted too; no script passes one. A bare
 * name filter (`vitest run lock`), which may match the whole suite, does not.
 */
export function targetedRun(args: readonly string[]): boolean {
  return args.some((arg) => !arg.startsWith('-') && (arg.includes('/') || /\.(?:test|spec)\.tsx?$/.test(arg)));
}

/** The pid of the process holding the heavy lock, set for its children, so a run inside the gate (vitest, Playwright, `pos verify`) never waits for the gate itself. */
export const HEAVY_HOLDER = 'MAKAN_HEAVY_HOLDER';

/** The machine's heavy lock: one per user, outside every checkout, so every clone queues on the same one. */
export function heavyLock(home: string = homedir()): string {
  return join(home, '.cache', 'makan', 'heavy.lock');
}

export interface HoldOptions {
  readonly lock?: string;
  /** Read for CI and HEAVY_HOLDER, and given HEAVY_HOLDER once the lock is held, so children inherit it. */
  readonly env?: NodeJS.ProcessEnv;
  readonly poll?: number;
  readonly say?: (line: string) => void;
  readonly sleep?: (ms: number) => void;
}

/**
 * Off CI, waits until this process holds the machine's heavy lock, so full
 * runs (the gate, the whole vitest or Playwright suite, `pnpm features check`
 * over every feature) go one at a time however many clones start them: each
 * holds a GB or more per worker, and two at once took every core of Joel's
 * Mac. A targeted run (targetedRun) does not call it. Blocks synchronously (a config file cannot await),
 * says once per holder whom it waits for, and holds the lock until the process
 * exits; a holder killed without exiting leaves a lock the next run takes
 * over. Returns the release, which a caller that is done early may call. On CI
 * (a runner runs one job) and inside a run that already holds it, it takes nothing.
 */
export function holdHeavy(what: string, options: HoldOptions = {}): () => void {
  const env = options.env ?? process.env;
  const lock = options.lock ?? heavyLock();
  const nothing = () => undefined;
  if (env['CI'] !== undefined) return nothing;
  const parent = ownerOf(lock);
  if (parent !== null && String(parent.pid) === env[HEAVY_HOLDER] && alive(lock)) return nothing;
  const say = options.say ?? ((line: string) => process.stderr.write(`${line}\n`));
  const sleep = options.sleep ?? ((ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms));
  const tryClaim = (): boolean | null => {
    try {
      mkdirSync(dirname(lock), { recursive: true });
      return claim(lock, what);
    } catch (error) {
      say(`${what}: cannot take the heavy lock ${lock} (${(error as NodeJS.ErrnoException).code ?? String(error)}), running without it`);
      return null;
    }
  };
  let waitedFor: number | null = null;
  for (let claimed = tryClaim(); claimed !== true; claimed = tryClaim()) {
    if (claimed === null) return nothing;
    const holder = ownerOf(lock);
    if (holder !== null && holder.pid !== waitedFor) {
      waitedFor = holder.pid;
      say(`${what}: waiting for ${holder.what ?? 'another run'} (pid ${String(holder.pid)}, ${holder.cwd ?? 'unknown folder'}) to finish; one heavy run at a time on this machine (${lock})`);
    }
    sleep(options.poll ?? 2000);
  }
  env[HEAVY_HOLDER] = String(process.pid);
  let held = true;
  const release = () => {
    if (held) rmSync(lock, { recursive: true, force: true });
    held = false;
  };
  process.once('exit', release);
  return release;
}

/** Each test runner's CLI, as the script node runs (process.argv[1]). */
const RUNNERS = {
  vitest: /[\\/]vitest[\\/]vitest\.mjs$/,
  'playwright test': /[\\/]@playwright[\\/]test[\\/]cli\.js$/,
} as const;

/**
 * For a test runner's config file (vitest.config.ts, the Playwright config), which every process that
 * loads it runs: holds the heavy lock (holdHeavy) only when this process is that runner's own CLI starting
 * a full run. Not when another tool reads the config (knip's plugins, a test that imports it), not in one of
 * the runner's workers, not for a run that names its tests (targetedRun), and not for vitest's interactive
 * watch, which would hold it for good.
 */
export function holdFullRun(runner: keyof typeof RUNNERS, argv: readonly string[] = process.argv, options: HoldOptions & { readonly interactive?: boolean } = {}): void {
  const env = options.env ?? process.env;
  if (!RUNNERS[runner].test(argv[1] ?? '')) return;
  if (env['VITEST_WORKER_ID'] !== undefined || env['TEST_WORKER_INDEX'] !== undefined) return;
  const args = argv.slice(2);
  if (targetedRun(args)) return;
  if (runner === 'vitest' && !args.includes('run') && (options.interactive ?? process.stdin.isTTY)) return;
  holdHeavy(runner, options);
}
