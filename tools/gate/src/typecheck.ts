import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cacheBase, restoreTsc, saveTsc, sourcesDigest, takeSlot } from './cache.ts';
import { eslintHeapMb, memoryLimit } from './lint.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');

/**
 * `pnpm typecheck`: `tsc -b` over the solution. With a cache slot (the one
 * the gate hands it in MAKAN_CACHE_SLOT, else one it takes itself, cache.ts)
 * it starts from the build state the last green run left there and saves its
 * own after a green run, so a fresh checkout, a new worktree included, checks
 * again only what changed and what depends on it.
 * MAKAN_CACHE_REFRESH (main.ts: every run on main) starts cold and still saves.
 * A green run also writes `tsc-green` (sourcesDigest), which lint.ts reads.
 */
export function typecheck(root = ROOT, slot = process.env['MAKAN_CACHE_SLOT'], refresh = process.env['MAKAN_CACHE_REFRESH'] === '1'): number {
  const cached = slot !== undefined && slot !== '';
  const green = cached ? join(slot, 'tsc-green') : undefined;
  const before = green !== undefined && existsSync(green) ? readFileSync(green, 'utf8') : undefined;
  if (green !== undefined) rmSync(green, { force: true });
  if (cached && !refresh) process.stdout.write(`typecheck: ${String(restoreTsc(root, join(slot, 'tsc')))} cached build files restored from ${join(slot, 'tsc')}\n`);
  const { status } = spawnSync(join(root, 'node_modules', '.bin', 'tsc'), ['-b'], { cwd: root, stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: tscNodeOptions(process.env['NODE_OPTIONS'], memoryLimit()) } });
  if (status === 0 && cached) {
    const digest = sourcesDigest(root);
    // The slot already holds the build state of these very sources: copying it again is all the cost of a run that checked nothing.
    if (refresh || digest !== before) saveTsc(root, join(slot, 'tsc'));
    writeFileSync(join(slot, 'tsc-green'), digest);
  }
  return status ?? 1;
}

/**
 * The NODE_OPTIONS tsc runs with: the heap ESLint gets (eslintHeapMb) ahead of
 * the caller's own options, so a heap the caller names still wins. Node's
 * default, about 2 GB, ran out on a cold `tsc -b` of the whole solution on
 * the CI runner on 14 Dec 2026, at 199 of its 204 s.
 */
export function tscNodeOptions(existing: string | undefined, limitBytes: number): string {
  return [`--max-old-space-size=${String(eslintHeapMb(limitBytes))}`, existing ?? ''].join(' ').trim();
}

/** The gate's slot, else one of the cache (cacheBase) this process holds until it exits; undefined with no cache or every slot taken. */
function ownSlot(env: NodeJS.ProcessEnv): string | undefined {
  if (env['MAKAN_CACHE_SLOT'] !== undefined) return env['MAKAN_CACHE_SLOT'];
  const base = cacheBase(env);
  return base === undefined ? undefined : takeSlot(base)?.dir;
}

if (import.meta.main) process.exit(typecheck(ROOT, ownSlot(process.env)));
