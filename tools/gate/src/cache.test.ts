import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { restoreTsc, saveTsc, takeSlot, tscOutputs } from './cache.ts';
import { tscNodeOptions } from './typecheck.ts';
import { declaresGlobals, eslintEnd, eslintHeapMb, fileRuns, heapWarning, heavyRun, inLanes, lintPlan, lintRuns, lintSlot, memoryLimit, runHeaps, runSeconds, scheduleEslint, type ImportGraph, type LintManifest } from './lint.ts';

const REPO_ROOT = new URL('../../../', import.meta.url).pathname;

/**
 * The gate's cache (cache.ts, lint.ts). ESLint's own --cache once said green
 * on a switch left non-exhaustive (E02) by a union changed in another file:
 * it re-lints only files whose content changed. lintPlan re-lints a changed
 * file's importers too, and falls back to every file where the graph cannot
 * follow a change.
 */
describe('lintPlan', () => {
  // kinds.ts <- use.ts <- page.ts; other.ts imports nothing
  const graph: ImportGraph = new Map([
    ['kinds.ts', []],
    ['use.ts', ['kinds.ts']],
    ['page.ts', ['use.ts']],
    ['other.ts', []],
  ]);
  const files = new Map([...graph.keys()].map((file) => [file, `hash-${file}`]));
  const manifest: LintManifest = { key: 'k', files: Object.fromEntries([...graph].map(([file, imports]) => [file, { hash: `hash-${file}`, global: false, imports, surface: `surface-${file}` }])) };
  const local = () => false;
  const unknown = () => null;
  const plan = (current: ReadonlyMap<string, string>, options: { previous?: LintManifest | null; key?: string; graph?: ImportGraph; global?: (file: string) => boolean; surface?: (file: string) => string | null } = {}) =>
    lintPlan(options.previous === undefined ? manifest : options.previous, options.key ?? 'k', current, options.graph ?? graph, options.global ?? local, options.surface ?? unknown);
  const edited = (file: string) => new Map([...files, [file, 'new']]);
  const listed = (result: ReturnType<typeof lintPlan>) => (result.kind === 'files' ? result.files : result.kind);

  it('lints nothing when nothing changed', () => {
    expect(listed(plan(files))).toEqual([]);
  });

  it('lints a changed file and every file that imports it, however indirectly', () => {
    expect(listed(plan(edited('kinds.ts')))).toEqual(['kinds.ts', 'page.ts', 'use.ts']);
    expect(listed(plan(edited('page.ts')))).toEqual(['page.ts']);
  });

  it('lints a changed file alone when its type surface is the same as before, and with its importers when the surface changed', () => {
    expect(listed(plan(edited('kinds.ts'), { surface: (file) => `surface-${file}` }))).toEqual(['kinds.ts']);
    expect(listed(plan(edited('kinds.ts'), { surface: (file) => (file === 'kinds.ts' ? 'new' : `surface-${file}`) }))).toEqual(['kinds.ts', 'page.ts', 'use.ts']);
  });

  it('lints a new file and what imports it', () => {
    const added = new Map([...files, ['new.ts', 'h']]);
    expect(listed(plan(added, { graph: new Map([...graph, ['new.ts', []], ['other.ts', ['new.ts']]]) }))).toEqual(['new.ts', 'other.ts']);
  });

  it("lints a deleted file's importers, as the last green lint saw them, and theirs", () => {
    const current = new Map([...files].filter(([file]) => file !== 'kinds.ts'));
    expect(listed(plan(current, { graph: new Map([...graph].filter(([file]) => file !== 'kinds.ts').map(([file, imports]) => [file, imports.filter((i) => i !== 'kinds.ts')])) }))).toEqual(['page.ts', 'use.ts']);
  });

  it('lints every file with no green lint cached, or when the key changed', () => {
    expect(plan(files, { previous: null }).kind).toBe('full');
    expect(plan(files, { key: 'other' }).kind).toBe('full');
  });

  it('lints every file when a changed or deleted file declares globals, before or after the change', () => {
    expect(plan(edited('other.ts'), { global: (file) => file === 'other.ts' }).kind).toBe('full');
    const wasGlobal: LintManifest = { ...manifest, files: { ...manifest.files, 'other.ts': { hash: 'hash-other.ts', global: true, imports: [], surface: null } } };
    expect(plan(edited('other.ts'), { previous: wasGlobal }).kind).toBe('full');
    expect(plan(new Map([...files].filter(([file]) => file !== 'other.ts')), { previous: wasGlobal }).kind).toBe('full');
  });

  it('lints every file when a changed file is outside the import graph, and lints an unchanged one outside it every run', () => {
    const outside = new Map([...files, ['loose.ts', 'h']]);
    const before: LintManifest = { ...manifest, files: { ...manifest.files, 'loose.ts': { hash: 'h', global: false, imports: null, surface: null } } };
    expect(listed(plan(outside, { previous: before }))).toEqual(['loose.ts']);
    expect(plan(new Map([...outside, ['loose.ts', 'new']]), { previous: before }).kind).toBe('full');
  });
});

describe('lintSlot', () => {
  it('plans from the slot in the pre-push gate, never on CI, which lints every file uncached', () => {
    expect(lintSlot({ MAKAN_CACHE_SLOT: '/c/slot-1' })).toBe('/c/slot-1');
    expect(lintSlot({ MAKAN_CACHE_SLOT: '/c/slot-1', CI: 'true' })).toBeUndefined();
    expect(lintSlot({})).toBeUndefined();
  });
});

/**
 * ESLint ran with a fixed 6144 MB heap in a 6 GiB runner container; a big
 * branch's `eslint features` (#231) grew past the container, the kernel
 * killed it, and the gate went red at lint with nothing printed (a killed
 * child has no exit code, so `status ?? 1` read as a plain failure).
 */
describe('the ESLint heap and its end', () => {
  const GiB = 1024 ** 3;

  // Measured on main's code: `eslint features` runs out of heap at 5120 MB and passes at 5632.
  it("sizes the heap from the container's memory limit less 512 MB, so a 6 GiB runner still lints main", () => {
    expect(eslintHeapMb(9 * GiB)).toBe(8704);
    expect(eslintHeapMb(6 * GiB)).toBe(5632);
  });

  it('never goes below 2048 MB', () => {
    expect(eslintHeapMb(2 * GiB)).toBe(2048);
  });

  it("gives tsc the ESLint heap ahead of the caller's own options, so a heap the caller names wins", () => {
    expect(tscNodeOptions(undefined, 6 * GiB)).toBe('--max-old-space-size=5632');
    expect(tscNodeOptions('--max-old-space-size=6000', 6 * GiB)).toBe('--max-old-space-size=5632 --max-old-space-size=6000');
  });

  // Ubicloud's VMs set no cgroup limit: a fixed 6144 MB there ran out on `eslint features/<f>/domain` (live heap 5924 MB) whatever the VM's size.
  it("reads the limit from cgroup v2, then v1; with none, or the \"max\" and huge values that mean none, it is the machine's RAM", () => {
    const files = (entries: Record<string, string>) => (path: string) => entries[path] ?? null;
    const machine = 16 * GiB;
    expect(memoryLimit(files({ '/sys/fs/cgroup/memory.max': '9663676416\n' }), machine)).toBe(9663676416);
    expect(memoryLimit(files({ '/sys/fs/cgroup/memory.max': 'max\n' }), machine)).toBe(machine);
    expect(memoryLimit(files({ '/sys/fs/cgroup/memory/memory.limit_in_bytes': '6442450944\n' }), machine)).toBe(6442450944);
    expect(memoryLimit(files({ '/sys/fs/cgroup/memory/memory.limit_in_bytes': '9223372036854771712\n' }), machine)).toBe(machine);
    expect(memoryLimit(files({}), machine)).toBe(machine);
    expect(memoryLimit(files({ '/sys/fs/cgroup/memory.max': String(32 * GiB) }), machine)).toBe(machine);
    expect(eslintHeapMb(memoryLimit(files({}), machine))).toBe(15872);
  });

  // What a 2-lane lint holds beside its two heaps, measured 7 Dec 2026 (board evidence 336): ubicloud-standard-4
  // at rest 1247 MB (run 47767870263), the gate's own Node and pnpm processes about 100 MB each, three of them,
  // and per ESLint process 842 MB beyond its heap at most (`eslint packages`, RSS less heapTotal). The heap the
  // runs reach today: `eslint features/*\/domain` 7281 MB (a heavy run), `eslint features/*\/station` 2884 MB
  // (the most of the light runs).
  it('gives a heavy and a light run heap ceilings, the heavy the larger, that fit the memory together with both ESLint processes and the machine beside them, else runs one lane', () => {
    const MiB = 1024 ** 2;
    for (let limitMb = 2048; limitMb <= 64 * 1024; limitMb += 64) {
      const { lanes, heavy, light } = runHeaps(limitMb * MiB);
      if (lanes === 1) {
        expect([heavy, light]).toEqual([eslintHeapMb(limitMb * MiB), eslintHeapMb(limitMb * MiB)]);
        continue;
      }
      expect(1247 + 3 * 100 + 2 * 842 + heavy + light, `${String(limitMb)} MB`).toBeLessThanOrEqual(limitMb);
      expect(heavy).toBeGreaterThan(light);
      expect(heavy).toBeGreaterThanOrEqual(7281);
      expect(light).toBeGreaterThanOrEqual(2884);
    }
    expect(runHeaps(15991 * MiB)).toEqual({ lanes: 2, heavy: 9011, light: 3579 });
    expect(runHeaps(12 * GiB).lanes).toBe(1);
    expect(runHeaps(8 * GiB).lanes).toBe(1);
  });

  it('says so when ESLint is killed by a signal, naming the heap and the limit, and fails', () => {
    expect(eslintEnd({ status: 0, signal: null }, 7680, 9 * GiB, null)).toEqual({ code: 0, said: null });
    expect(eslintEnd({ status: 1, signal: null }, 7680, 9 * GiB, null)).toEqual({ code: 1, said: null });
    expect(eslintEnd({ status: null, signal: 'SIGKILL' }, 4608, 6 * GiB, null)).toEqual({
      code: 1,
      said: "eslint was killed (SIGKILL), most likely out of memory: its heap was 4608 MB in 6144 MB of memory (a bigger runner: ci.yml's gate matrix, or MAKAN_RUNNER_MEMORY on the Mac)",
    });
    expect(eslintEnd({ status: null, signal: null, error: Object.assign(new Error('spawnSync node_modules/.bin/eslint ENOENT'), { code: 'ENOENT' }) }, 7680, 9 * GiB, null)).toEqual({ code: 1, said: 'eslint did not start: ENOENT' });
    // Node at its --max-old-space-size ends on SIGABRT after printing its heap error (checked 7 Dec 2026, Node 24).
    expect(eslintEnd({ status: null, signal: 'SIGABRT' }, 3579, 15991 * 1024 ** 2, 'HEAP_NEEDS_MB.light')).toEqual({
      code: 1,
      said: "eslint aborted (SIGABRT), most likely at its heap ceiling of 3579 MB (Node's heap error is above): lint less in this run (lintRuns), raise HEAP_NEEDS_MB.light, or 15991 MB of memory (a bigger runner: ci.yml's gate matrix, or MAKAN_RUNNER_MEMORY on the Mac)",
    });
    // One lane's heap is eslintHeapMb of the limit, which HEAP_NEEDS_MB does not set, so raising it is no advice there.
    expect(eslintEnd({ status: null, signal: 'SIGABRT' }, 11776, 12 * GiB, null)).toEqual({
      code: 1,
      said: "eslint aborted (SIGABRT), most likely at its heap ceiling of 11776 MB (Node's heap error is above): lint less in this run (lintRuns), or 12288 MB of memory (a bigger runner: ci.yml's gate matrix, or MAKAN_RUNNER_MEMORY on the Mac)",
    });
    expect(eslintEnd({ status: null, signal: 'SIGTERM' }, 6144, 8 * GiB, null).said).toBe("eslint was killed (SIGTERM): its heap was 6144 MB in 8192 MB of memory (a bigger runner: ci.yml's gate matrix, or MAKAN_RUNNER_MEMORY on the Mac)");
  });
});

describe('declaresGlobals', () => {
  it('is true for a script and for declare global or declare module, false for a plain module', () => {
    expect(declaresGlobals('a.ts', 'const x = 1;')).toBe(true);
    expect(declaresGlobals('a.ts', "export {};\ndeclare global { interface Window { x: number } }")).toBe(true);
    expect(declaresGlobals('a.d.ts', "declare module '*.png' { const src: string; export default src; }")).toBe(true);
    expect(declaresGlobals('a.ts', "import { x } from './x.ts';\nexport const y = x;")).toBe(false);
  });
});

describe('fileRuns', () => {
  it('splits a file list like lintRuns splits the repository: one run per surface of a layout root and per top-level folder, then the rest', () => {
    const entries = [
      { name: 'features', folder: true, surfaces: [{ name: 'domain', folders: ['features/alpha/domain'] }, { name: 'ui', folders: ['features/alpha/ui'] }] },
      { name: 'tools', folder: true },
      { name: 'eslint.config.js', folder: false },
    ];
    expect(fileRuns(['tools/a.ts', 'features/alpha/ui/b.tsx', 'eslint.config.js', 'features/beta/domain/c.ts', 'features/alpha/domain/d.ts', 'features/e.ts'], entries)).toEqual([
      ['features/beta/domain/c.ts', 'features/alpha/domain/d.ts', '--no-warn-ignored'],
      ['features/alpha/ui/b.tsx', '--no-warn-ignored'],
      ['features/e.ts', '--no-warn-ignored'],
      ['tools/a.ts', '--no-warn-ignored'],
      ['eslint.config.js', '--no-warn-ignored'],
    ]);
  });

  it('splits listed files of a surface by their feature folders as lintRuns splits the surface, so a partial run holds no more projects than a full one', () => {
    const entries = [{ name: 'features', folder: true, surfaces: [{ name: 'checks', folders: [] }, { name: 'domain', folders: [] }] }];
    const checks = Array.from({ length: 20 }, (_, unit) => [`features/f${String(unit)}/checks/a.ts`, `features/f${String(unit)}/checks/b.ts`]).flat();
    const domain = Array.from({ length: 17 }, (_, unit) => `features/f${String(unit)}/domain/a.ts`);
    const runs = fileRuns([...checks, ...domain], entries);
    const featuresOf = (run: readonly string[]) => new Set(run.filter((arg) => !arg.startsWith('--')).map((file) => file.split('/')[1])).size;
    expect(runs.map(featuresOf)).toEqual([10, 10, 6, 6, 5]);
    expect(runs.flatMap((run) => run.filter((arg) => !arg.startsWith('--')))).toEqual([...checks, ...domain]);
  });
});

describe('ESLint lanes', () => {
  it('weighs a run over listed files as the run over their surface or folder, and the run over the rest as an unmeasured folder', () => {
    const entries = [
      { name: 'features', folder: true, surfaces: [{ name: 'domain', folders: ['features/alpha/domain', 'features/beta/domain'] }] },
      { name: 'tools', folder: true },
      { name: 'eslint.config.js', folder: false },
    ];
    const [domain, rest, tools, other] = lintRuns(entries);
    const listed = fileRuns(['features/beta/domain/a.ts', 'features/alpha/index.ts', 'tools/t/c.ts', 'eslint.config.js'], entries);
    expect(listed.map(runSeconds)).toEqual([domain, rest, tools, other].map((run) => runSeconds(run ?? [])));
    expect(runSeconds(['newfolder', '--no-error-on-unmatched-pattern'])).toBe(runSeconds(other ?? []));
    expect(runSeconds(domain ?? [])).toBeGreaterThan(runSeconds(tools ?? []));
  });

  it('runs every task, no more than the lanes at once, never two heavy ones together, the rest heaviest first, and a failed one stops none', async () => {
    const started: string[] = [];
    const running = new Set<string>();
    let most = 0;
    let heaviestTogether = false;
    const lanes = new Map<string, number>();
    const task = (name: string, weight: number, code: number, heavy = false) => ({
      heavy,
      weight,
      run: async (lane: number) => {
        started.push(name);
        lanes.set(name, lane);
        running.add(name);
        most = Math.max(most, running.size);
        heaviestTogether ||= running.has('heavy') && running.has('second heavy');
        await new Promise((resolve) => setTimeout(resolve, weight));
        running.delete(name);
        return code;
      },
    });
    const codes = await inLanes([task('light', 5, 0), task('red', 20, 1), task('heavy', 40, 0, true), task('middle', 10, 0), task('second heavy', 15, 0, true), task('most files', 50, 0)], 2);
    expect(codes).toEqual([0, 1, 0, 0, 0, 0]);
    expect(started).toEqual(['heavy', 'most files', 'second heavy', 'red', 'middle', 'light']);
    expect(most).toBe(2);
    expect(heaviestTogether).toBe(false);
    expect([lanes.get('heavy'), lanes.get('second heavy'), lanes.get('most files')]).toEqual([0, 0, 1]);
  });

  // Measured on ubicloud-standard-4 (board evidence 336): `eslint packages` and `eslint features/*/domain` together peaked at 14.3 of 15.6 GB.
  it('keeps packages and the domain surfaces apart on a repo-like layout', async () => {
    const entries = [
      { name: 'features', folder: true, surfaces: ['domain', 'ui'].map((surface) => ({ name: surface, folders: [`features/alpha/${surface}`, `features/beta/${surface}`] })) },
      { name: 'packages', folder: true },
      { name: 'tools', folder: true },
      { name: 'seams', folder: true },
      { name: 'eslint.config.js', folder: false },
    ];
    const running = new Set<string>();
    let together = false;
    await inLanes(
      lintRuns(entries).map((args) => {
        const weight = runSeconds(args);
        return {
          heavy: heavyRun(args),
          weight,
          run: async () => {
            const name = args[0] ?? '';
            running.add(name);
            together ||= running.has('packages') && running.has('features/alpha/domain');
            await new Promise((resolve) => setTimeout(resolve, weight / 4));
            running.delete(name);
          },
        };
      }),
      2,
    );
    expect(together).toBe(false);
    expect(fileRuns(['features/beta/domain/a.ts', 'packages/p/b.ts', 'tools/t/c.ts'], entries).map(heavyRun)).toEqual([true, true, false]);
  });

  it('in one lane runs every task heaviest first', async () => {
    const started: string[] = [];
    const task = (name: string, weight: number) => ({ heavy: false, weight, run: () => Promise.resolve(started.push(name)) });
    await inLanes([task('c', 1), task('a', 3), task('d', 0), task('b', 2)], 1);
    expect(started).toEqual(['a', 'b', 'c', 'd']);
  });

  // A run's ceiling decides whether it passes or aborts, so it must not hang on the lane timing hands it.
  it("gives a run the same heap ceiling on a full and on an incremental plan, whatever lane it lands in, and what runs at once fits the memory", async () => {
    const MiB = 1024 ** 2;
    const limit = 15992 * MiB;
    const entries = [
      { name: 'features', folder: true, surfaces: ['domain', 'station', 'ui'].map((surface) => ({ name: surface, folders: [`features/alpha/${surface}`, `features/beta/${surface}`] })) },
      { name: 'packages', folder: true },
      { name: 'tools', folder: true },
      { name: 'eslint.config.js', folder: false },
    ];
    // What a run lints: a surface of features, else its top-level folder.
    const what = (args: readonly string[]) => {
      const [top = '', , surface = ''] = (args[0] ?? '').split('/');
      return top === 'features' && ['domain', 'station', 'ui'].includes(surface) ? `features/*/${surface}` : top;
    };
    const ceilings = async (runs: readonly (readonly string[])[]) => {
      const heaps = new Map<string, number>();
      let held = 0;
      let most = 0;
      await scheduleEslint(
        runs.map((args) => ({ args, shown: args.join(' ') })),
        limit,
        async ({ args }, _lane, heap) => {
          heaps.set(what(args), heap);
          held += heap;
          most = Math.max(most, held);
          await new Promise((resolve) => setTimeout(resolve, runSeconds(args) / 8));
          held -= heap;
        },
      );
      return { heaps, most };
    };
    const full = await ceilings(lintRuns(entries));
    for (const files of [['features/alpha/station/s.ts', 'tools/t/c.ts'], ['features/beta/domain/a.ts', 'features/alpha/station/s.ts', 'tools/t/c.ts'], ['features/beta/ui/p.tsx'], ['packages/p/b.ts', 'features/alpha/ui/p.tsx']]) {
      const incremental = await ceilings(fileRuns(files, entries));
      expect(Object.fromEntries(incremental.heaps), files.join(' ')).toEqual(Object.fromEntries([...incremental.heaps.keys()].map((key) => [key, full.heaps.get(key)])));
    }
    expect(full.heaps.get('features/*/domain')).toBeGreaterThan(full.heaps.get('features/*/station') ?? Infinity);
    expect(full.most + 1600 + 2 * 900, 'the ceilings of what ran at once, the machine and both ESLint processes beside them').toBeLessThanOrEqual(15992);
  });

  it('warns, naming the run, its heap peak, its ceiling and what to raise, once a run passes 85% of its heap ceiling', () => {
    // Today's `eslint features/*/domain` heap peak on the Mac (board evidence 336 round 4): 6975 MB of a 9011 MB ceiling.
    expect(heapWarning('features/*/domain', 6975, 9011, 'HEAP_NEEDS_MB.heavy')).toBeNull();
    expect(heapWarning('features/*/domain', 7659, 9011, 'HEAP_NEEDS_MB.heavy')).toBeNull();
    expect(heapWarning('features/*/domain', 7660, 9011, 'HEAP_NEEDS_MB.heavy')).toBe(
      'lint warning: heap peak 7660 MB is 85% of its 9011 MB ceiling, which aborts the run red: raise HEAP_NEEDS_MB.heavy in tools/gate/src/lint.ts before then: features/*/domain',
    );
    expect(heapWarning('tools', 3400, 3579, 'HEAP_NEEDS_MB.light')).toBe('lint warning: heap peak 3400 MB is 95% of its 3579 MB ceiling, which aborts the run red: raise HEAP_NEEDS_MB.light in tools/gate/src/lint.ts before then: tools');
    expect(heapWarning('tools', 11000, 11776, null)).toBe(
      "lint warning: heap peak 11000 MB is 93% of its 11776 MB ceiling, which aborts the run red: a bigger runner (ci.yml's gate matrix, or MAKAN_RUNNER_MEMORY on the Mac) before then: tools",
    );
  });
});

describe('takeSlot', () => {
  it('gives each gate its own slot, the next one when the first is held, none when all are, and the slot back on release', () => {
    const base = mkdtempSync(join(tmpdir(), 'gate-cache-'));
    const first = takeSlot(base, 2);
    const second = takeSlot(base, 2);
    expect([first?.dir, second?.dir]).toEqual([join(base, 'slot-1'), join(base, 'slot-2')]);
    expect(takeSlot(base, 2)).toBeNull();
    first?.release();
    expect(takeSlot(base, 2)?.dir).toBe(join(base, 'slot-1'));
  });

  it('takes over a lock whose process is gone', () => {
    const base = mkdtempSync(join(tmpdir(), 'gate-cache-'));
    const dead = spawnSync('node', ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout;
    const lock = join(base, 'slot-1', 'lock');
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, 'owner.json'), JSON.stringify({ host: hostname(), pid: Number(dead) }));
    expect(takeSlot(base, 1)?.dir).toBe(join(base, 'slot-1'));
    expect(readdirSync(join(base, 'slot-1')).sort()).toEqual(['lock']);
  });

  it.each([
    ['a dead lock', false],
    ['a dead lock whose takeover died', true],
  ])('never gives one slot to two gates racing over %s', async (_, diedTakingOver) => {
    const base = mkdtempSync(join(tmpdir(), 'gate-cache-'));
    const dead = Number(spawnSync('node', ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout);
    for (const n of [1, 2]) {
      const lock = join(base, `slot-${String(n)}`, 'lock');
      mkdirSync(lock, { recursive: true });
      writeFileSync(join(lock, 'owner.json'), JSON.stringify({ host: hostname(), pid: dead }));
      if (!diedTakingOver) continue;
      mkdirSync(`${lock}.takeover`);
      const old = new Date(Date.now() - 120_000);
      utimesSync(`${lock}.takeover`, old, old);
    }
    const gate = `import { takeSlot } from ${JSON.stringify(new URL('./cache.ts', import.meta.url).pathname)}; const slot = takeSlot(${JSON.stringify(base)}, 2); process.stdout.write(slot?.dir ?? 'none'); setTimeout(() => undefined, 1500);`;
    const taken = await Promise.all(
      Array.from({ length: 6 }, () => new Promise<string>((resolve) => {
        const child = spawn('node', ['--input-type=module', '-e', gate], { stdio: ['ignore', 'pipe', 'inherit'] });
        let out = '';
        child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
        child.once('exit', () => {
          resolve(out);
        });
      })),
    );
    const held = taken.filter((dir) => dir !== 'none');
    expect(new Set(held).size).toBe(held.length);
    expect(held.length).toBeGreaterThan(0);
  }, 20_000);

  it('leaves a dead lock to the gate already taking it over, and takes over one whose takeover died', () => {
    const base = mkdtempSync(join(tmpdir(), 'gate-cache-'));
    const dead = Number(spawnSync('node', ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout);
    const lock = join(base, 'slot-1', 'lock');
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, 'owner.json'), JSON.stringify({ host: hostname(), pid: dead }));
    mkdirSync(`${lock}.takeover`);
    expect(takeSlot(base, 2)?.dir).toBe(join(base, 'slot-2'));
    const old = new Date(Date.now() - 120_000);
    utimesSync(`${lock}.takeover`, old, old);
    expect(takeSlot(base, 2)?.dir).toBe(join(base, 'slot-1'));
  });

  it('gives no slot, so the run goes uncached, when the cache folder cannot be written', () => {
    const base = mkdtempSync(join(tmpdir(), 'gate-cache-'));
    mkdirSync(join(base, 'slot-1'));
    chmodSync(join(base, 'slot-1'), 0o555);
    chmodSync(base, 0o555);
    try {
      expect(takeSlot(base, 2)).toBeNull();
    } finally {
      chmodSync(base, 0o755);
      chmodSync(join(base, 'slot-1'), 0o755);
    }
  });
});

describe('tsc build state', () => {
  it("names every project's output folder and .tsbuildinfo, read from the solution's tsconfigs", () => {
    const outputs = tscOutputs(REPO_ROOT);
    expect(outputs).toContain('packages/contracts/dist');
    expect(outputs).toContain('packages/contracts/tsconfig.tsbuildinfo');
    expect(outputs).toContain('packages/command-center/.tsbuild/app');
    expect(outputs.every((output) => !output.startsWith('..') && !output.startsWith('/'))).toBe(true);
  });

  it('saves and restores a project into a checkout with no build state, dating what it restores 1970 so tsc never trusts timestamps alone; a checkout with its own keeps it', () => {
    const root = mkdtempSync(join(tmpdir(), 'gate-tsc-'));
    mkdirSync(join(root, 'p', 'src'), { recursive: true });
    writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ files: [], references: [{ path: 'p' }] }));
    writeFileSync(join(root, 'p', 'tsconfig.json'), JSON.stringify({ compilerOptions: { composite: true, outDir: 'out', rootDir: 'src' }, include: ['src'] }));
    mkdirSync(join(root, 'p', 'out'));
    writeFileSync(join(root, 'p', 'out', 'a.d.ts'), 'export {};');
    const cache = join(root, '..', `${root.split('/').pop() ?? ''}-cache`);
    saveTsc(root, cache);
    expect(existsSync(join(cache, 'p', 'out', 'a.d.ts'))).toBe(true);
    writeFileSync(join(root, 'p', 'out', 'a.d.ts'), 'its own');
    expect(restoreTsc(root, cache)).toBe(0);
    expect(readFileSync(join(root, 'p', 'out', 'a.d.ts'), 'utf8')).toBe('its own');
    rmSync(join(root, 'p', 'out'), { recursive: true });
    expect(restoreTsc(root, cache)).toBe(1);
    expect(readFileSync(join(root, 'p', 'out', 'a.d.ts'), 'utf8')).toBe('export {};');
    expect(statSync(join(root, 'p', 'out', 'a.d.ts')).mtimeMs).toBe(0);
  });
});
