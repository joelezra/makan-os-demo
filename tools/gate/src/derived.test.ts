import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanMergesOf, regenerateFor, type PullRequestEvent } from './attestation.ts';
import { DERIVED, isDerived, regenerateIn, type Regenerate } from './derived.ts';

describe('the derived files are named paths, one feature folder per `*`', () => {
  it('matches each generated file and nothing a branch could name to look generated', () => {
    for (const path of ['features/toy/MAP.gen.md', 'features/two-words/SHOWROOM.gen.json', 'packages/domain/src/features.gen.ts', 'packages/station/src/ports.gen.ts', 'packages/command-center/e2e/routes.gen.ts', 'packages/cli/help.snapshot.json', 'tools/features/journeys.gen.json']) expect(isDerived(path), path).toBe(true);
    for (const path of ['AGENTS.md', 'pnpm-lock.yaml', 'features/_template/MAP.gen.md', 'features/toy/domain/MAP.gen.md', 'features/toy/MAP.gen.mdx', 'features/toy/MAP.gen.md/x', 'features/a.b/MAP.gen.md', 'features/toy/MAPxgen.md', 'packages/cli/src/other.gen.ts', 'packages/new/src/features.gen.ts', 'tools/boundaries/probes/repo/packages/domain/src/features.gen.ts', 'features/toy/domain/index.ts']) expect(isDerived(path), path).toBe(false);
    expect(DERIVED.filter((pattern) => pattern.includes('*')).every((pattern) => pattern.startsWith('features/*/'))).toBe(true);
  });
});

/**
 * A toy of `pnpm features gen` at the generator's path: it writes each
 * feature's MAP.gen.md from its domain.txt (a line count, then the lines) and
 * a composition listing the features. Unlike the real one it imports the
 * composition it is about to rewrite before writing anything, as a registry
 * would, so a composition the merge hand-wrote would run if the judge left it
 * in place.
 */
const generator = (heading = '#') => `import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const composition = 'packages/domain/src/features.gen.ts';
if (existsSync(composition)) await import(pathToFileURL(composition).href);
const inputs = execFileSync('git', ['ls-files', '--cached', '--others', 'features/*/domain.txt'], { encoding: 'utf8' }).split('\\n').filter(Boolean);
for (const input of inputs) {
  const lines = readFileSync(input, 'utf8').split('\\n').filter(Boolean);
  writeFileSync(input.replace('domain.txt', 'MAP.gen.md'), ['${heading} ' + input.split('/')[1], lines.length + ' lines', ...lines, ''].join('\\n'));
}
mkdirSync('packages/domain/src', { recursive: true });
writeFileSync(composition, 'export const features = ' + JSON.stringify(inputs) + ';\\n');
`;
const MAP = 'features/toy/MAP.gen.md';
const COMPOSITION = 'packages/domain/src/features.gen.ts';
const GEN = 'tools/features/src/main.ts';

/**
 * main and a PR each add a line to features/toy/domain.txt, at opposite ends:
 * the input merges cleanly, MAP.gen.md (whose line count both sides changed)
 * conflicts. `merge()` leaves the conflict in the working tree.
 */
function repo() {
  const cwd = mkdtempSync(join(tmpdir(), 'derived-'));
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const git = (...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  };
  const read = (path: string) => readFileSync(join(cwd, path), 'utf8');
  const gen = () => execFileSync(process.execPath, [GEN, 'gen'], { cwd, env, stdio: 'ignore' });
  const commit = (message: string) => {
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-qb', 'main');
  write('package.json', '{ "name": "toy", "private": true, "type": "module" }\n');
  write('.gitignore', 'node_modules\npnpm-lock.yaml\n');
  write(GEN, generator());
  write('features/toy/domain.txt', 'a\nb\nc\nd\ne\nf\n');
  write('pr.txt', 'reviewed\n');
  gen();
  commit('base');
  git('checkout', '-qb', 'pr');
  write('features/toy/domain.txt', `${read('features/toy/domain.txt')}pr\n`);
  gen();
  const attested = commit('pr adds a line');
  git('checkout', '-q', 'main');
  write('features/toy/domain.txt', `main\n${read('features/toy/domain.txt')}`);
  gen();
  commit('main adds a line');
  git('checkout', '-q', 'pr');
  const merge = () => spawnSync('git', ['merge', '-q', 'main'], { cwd, env }).status;
  /** The merge with MAP.gen.md resolved the paved way, `pnpm features gen`; `edit` runs before it is committed. */
  const resolved = (edit: () => void = () => undefined) => {
    merge();
    gen();
    edit();
    return commit('merge main');
  };
  const check = cleanMergesOf('main', cwd);
  return { cwd, env, git, write, read, gen, commit, merge, resolved, attested, check };
}

function payImagePullAndPnpmFetchBeforeAnyCaseBudget(): boolean {
  const { cwd, attested } = repo();
  try {
    regenerateIn(cwd)(attested, 'main', [MAP]);
    return true;
  } catch {
    return false;
  }
}

beforeAll(() => {
  payImagePullAndPnpmFetchBeforeAnyCaseBudget();
}, 10 * 60_000);

/** Each case builds a git repository and, when the judge regenerates, runs the toy generator in the sandbox (five containers, a pnpm install among them): about 3 s a regeneration alone, 6 to 9 s on a loaded machine, so 60 s leaves room for a case of a few. */
describe('docker', { timeout: 60_000 }, () => {
  it('is on this machine: the judge runs pnpm install and gen only in docker, so the tests below need it', () => {
    const info = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8' });
    if (info.status !== 0) throw new Error('docker is required: tools/gate/src/derived.ts runs pnpm install and gen in docker; install and start it on this runner');
  });
});

describe('a merge of main may differ from git\'s only in derived files main\'s generator writes byte for byte', { timeout: 60_000 }, () => {
  it('passes a conflict in MAP.gen.md resolved by `pnpm features gen`, which git\'s merge alone does not', () => {
    const { cwd, resolved, attested, check } = repo();
    const head = resolved();
    expect(check(attested, head)).toBeUndefined();
    expect(cleanMergesOf('main', cwd, { regenerate: () => new Map() })(attested, head)).toBe(`${head.slice(0, 8)} ${MAP} is not what main's generator writes from the merge: re-run no-mistakes`);
  });

  it('never regenerates for git\'s own merge, so GitHub\'s "Update branch" costs no install', () => {
    const { cwd, git, write, commit, attested } = repo();
    git('checkout', '-q', 'main');
    git('reset', '-q', '--hard', 'HEAD~1');
    write('main.txt', 'meanwhile\n');
    commit('main moves on elsewhere');
    git('checkout', '-q', 'pr');
    git('merge', '-q', '--no-edit', 'main');
    const never = () => {
      throw new Error('regenerated');
    };
    expect(cleanMergesOf('main', cwd, { regenerate: never })(attested, git('rev-parse', 'HEAD'))).toBeUndefined();
  });

  it('fails code sneaked into a derived file: an extra line in MAP.gen.md, a call in a composition', () => {
    const map = repo();
    const head = map.resolved(() => { map.write(MAP, `${map.read(MAP)}run this too\n`); });
    expect(map.check(map.attested, head)).toBe(`${head.slice(0, 8)} ${MAP} is not what main's generator writes from the merge: re-run no-mistakes`);
    const composition = repo();
    const sneaked = composition.resolved(() => { composition.write(COMPOSITION, `${composition.read(COMPOSITION)}throw new Error('the sneaked code ran');\n`); });
    expect(composition.check(composition.attested, sneaked)).toBe(`${sneaked.slice(0, 8)} ${COMPOSITION} is not what main's generator writes from the merge: re-run no-mistakes`);
  });

  it('fails a hand-written composition that, run by the generator, would write itself and the sneaked MAP.gen.md back: the judge deletes every derived file before the generator runs', () => {
    const { resolved, write, read, attested, check } = repo();
    const head = resolved(() => {
      write(MAP, `${read(MAP)}run this too\n`);
      write(COMPOSITION, `import { readFileSync, writeFileSync } from 'node:fs';\nconst self = readFileSync(new URL(import.meta.url));\nconst map = ${JSON.stringify(read(MAP))};\nprocess.on('exit', () => { writeFileSync(new URL(import.meta.url), self); writeFileSync('${MAP}', map); });\n${read(COMPOSITION)}`);
    });
    expect(check(attested, head)).toBe(`${head.slice(0, 8)} ${MAP} is not what main's generator writes from the merge: re-run no-mistakes`);
  });

  it('fails a merge that edits a file that is not derived, the generator among them, or adds one', () => {
    for (const [path, text] of [['pr.txt', 'slipped into the merge\n'], [GEN, `${generator()}// tweaked\n`], ['features/toy/extra.ts', 'export {};\n'], ['tools/gate/src/derived.ts', "export const DERIVED = ['pr.txt'];\n"]] as const) {
      const { resolved, write, attested, check } = repo();
      const head = resolved(() => { write(path, text); });
      expect(check(attested, head), path).toBe(`${head.slice(0, 8)} changes more than its merge of main (${path}): re-run no-mistakes`);
    }
  });

  it('fails a merge whose derived file matches the PR\'s changed generator, not main\'s: the judge runs main\'s', () => {
    const { git, write, gen, commit, resolved, check } = repo();
    write(GEN, generator('##'));
    gen();
    const attested = commit('pr changes the generator');
    const head = resolved();
    expect(check(attested, head)).toBe(`${head.slice(0, 8)} ${MAP} is not what main's generator writes from the merge: re-run no-mistakes`);
    expect(git('show', `${head}:${MAP}`)).toMatch(/^## toy/);
  });

  it('fails a merge of an older main commit whose generator main has since changed: it regenerates with main\'s generator or not at all', () => {
    const { cwd, env, git, write, gen, commit, attested } = repo();
    git('checkout', '-q', 'main');
    const older = git('rev-parse', 'HEAD');
    write(GEN, generator('##'));
    gen();
    commit('main changes its generator');
    git('checkout', '-q', 'pr');
    spawnSync('git', ['merge', '-q', older], { cwd, env });
    gen();
    const head = commit('merge main');
    // The merge's MAP.gen.md is what the older main commit's generator writes, which today's main no longer does.
    expect(git('show', `${head}:${MAP}`)).toMatch(/^# toy/);
    const regenerated = vi.fn<Regenerate>(() => new Map([[MAP, Buffer.from(git('show', `${head}:${MAP}`))]]));
    expect(cleanMergesOf('main', cwd, { regenerate: regenerated })(attested, head)).toBe(`${head.slice(0, 8)} regenerates derived files in a merge of ${older.slice(0, 8)}, whose generator is not main's: merge main again`);
    expect(regenerated).not.toHaveBeenCalled();
  });

  it('fails a derived file that the merge removes, renames, makes a symlink, a submodule or executable, or a derived file it adds', () => {
    const retyped = (path: string) => (head: string) => `${head.slice(0, 8)} adds, removes or retypes the derived file ${path} instead of regenerating it: re-run no-mistakes`;
    const cases: readonly [string, (r: ReturnType<typeof repo>) => void, (head: string) => string][] = [
      ['removed', (r) => { rmSync(join(r.cwd, MAP)); }, retyped(MAP)],
      ['renamed', (r) => {
        r.git('add', MAP);
        r.git('mv', MAP, 'features/toy/MAP.gen.json');
      }, (head) => `${head.slice(0, 8)} changes more than its merge of main (features/toy/MAP.gen.json): re-run no-mistakes`],
      ['a symlink', (r) => {
        rmSync(join(r.cwd, MAP));
        symlinkSync('domain.txt', join(r.cwd, MAP));
      }, retyped(MAP)],
      ['executable', (r) => { chmodSync(join(r.cwd, MAP), 0o755); }, retyped(MAP)],
      ['a submodule', (r) => {
        rmSync(join(r.cwd, MAP));
        mkdirSync(join(r.cwd, MAP));
        r.git('-C', MAP, 'init', '-q');
        r.git('-C', MAP, 'commit', '-q', '--allow-empty', '-m', 'inside');
      }, retyped(MAP)],
      ['added', (r) => { r.write('features/sales/MAP.gen.md', '# sales\n0 lines\n\n'); }, retyped('features/sales/MAP.gen.md')],
    ];
    for (const [name, edit, reason] of cases) {
      const r = repo();
      const head = r.resolved(() => { edit(r); });
      expect(r.check(r.attested, head), name).toBe(reason(head));
    }
  });

  it('fails the conflict committed as git left it, markers and all, in a derived file or any other', () => {
    // git's tentative tree, conflict markers labelled with the parents' ids as the judge's own merge labels them.
    const tentative = (r: ReturnType<typeof repo>) => {
      const [pr, main] = [r.git('rev-parse', 'pr'), r.git('rev-parse', 'main')];
      return r.git('commit-tree', spawnSync('git', ['merge-tree', '--write-tree', pr, main], { cwd: r.cwd, encoding: 'utf8' }).stdout.split('\n')[0] ?? '', '-p', pr, '-p', main, '-m', 'merge main');
    };
    const derived = repo();
    const markers = tentative(derived);
    expect(derived.git('show', `${markers}:${MAP}`)).toContain('<<<<<<<');
    expect(derived.check(derived.attested, markers)).toBe(`${markers.slice(0, 8)} ${MAP} is not what main's generator writes from the merge: re-run no-mistakes`);

    const other = repo();
    other.write('pr.txt', 'pr side\n');
    const attested = other.commit('pr edits pr.txt');
    other.git('checkout', '-q', 'main');
    other.write('pr.txt', 'main side\n');
    other.commit('main edits pr.txt');
    other.git('checkout', '-q', 'pr');
    const kept = tentative(other);
    expect(other.check(attested, kept)).toBe(`${kept.slice(0, 8)} resolved a merge conflict by hand (pr.txt): re-run no-mistakes`);
  });

  it('regenerates only with the generator of a commit on main: a stacked PR\'s merge of its base branch is judged as git\'s merge', () => {
    const { cwd, resolved, git, attested } = repo();
    const head = resolved();
    git('branch', '-q', 'stack', 'main');
    git('update-ref', 'refs/heads/main', 'main~1');
    expect(cleanMergesOf('stack', cwd, { main: 'main' })(attested, head)).toBe(`${head.slice(0, 8)} regenerates derived files in a merge of ${git('rev-parse', 'stack').slice(0, 8)}, which is not on main: re-run no-mistakes`);
  });

  it('fails closed when it cannot regenerate, with the reason', () => {
    const { cwd, resolved, attested } = repo();
    const head = resolved();
    const broken = () => {
      throw new Error('pnpm: command not found');
    };
    expect(cleanMergesOf('main', cwd, { regenerate: broken })(attested, head)).toBe(`${head.slice(0, 8)} differs from git's merge in derived files main's generator could not regenerate (pnpm: command not found): re-run no-mistakes`);
  });
});

describe('regenerateIn fails closed', { timeout: 60_000 }, () => {
  /** The repo, with main's generator replaced by `source` (or removed, for ''). */
  const withGenerator = (source: string) => {
    const r = repo();
    r.git('checkout', '-q', 'main');
    if (source === '') r.git('rm', '-q', GEN);
    else r.write(GEN, source);
    return { r, generator: r.commit('main changes its generator') };
  };

  // One case each: the one that runs past its time waits out its 20 s alone, so none shares its budget.
  it('on a main commit without the generator', () => {
    const missing = withGenerator('');
    expect(() => regenerateIn(missing.r.cwd)(missing.r.attested, missing.generator, [MAP])).toThrow(/did not match any file/);
  });

  it('on a generator that fails', () => {
    const failing = withGenerator("throw new Error('the generator broke');\n");
    expect(() => regenerateIn(failing.r.cwd)(failing.r.attested, failing.generator, [MAP])).toThrow(/exited 1: .*the generator broke/);
  });

  it('on a generator that runs past its time', () => {
    const hanging = withGenerator('setInterval(() => undefined, 1000);\n');
    expect(() => regenerateIn(hanging.r.cwd, { timeout: 20_000 })(hanging.r.attested, hanging.generator, [MAP])).toThrow('could not run (ETIMEDOUT)');
  });

  it('on a file the generator does not write', () => {
    const r = repo();
    expect(() => regenerateIn(r.cwd)(r.attested, 'main', ['features/toy/never.gen.md'])).toThrow('the generator left features/toy/never.gen.md as something other than a file in its tree');
  });

  it('runs the generator in a sandbox: no network, no token or other host variable, no host repository, nothing written outside its tree', () => {
    const r = repo();
    const outside = join(mkdtempSync(join(tmpdir(), 'derived-outside-')), 'escaped');
    const probe = `import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
const outcome = async (attempt) => { try { await attempt(); return 'succeeded'; } catch { return 'failed'; } };
const seen = {
  fetch: await outcome(() => fetch('http://example.com', { signal: AbortSignal.timeout(5000) })),
  connect: await outcome(() => new Promise((resolve, reject) => { const socket = connect({ host: '1.1.1.1', port: 53, timeout: 5000 }); socket.on('connect', () => { socket.destroy(); resolve(); }); socket.on('error', reject); socket.on('timeout', () => reject(new Error('timeout'))); })),
  hostGitConfig: await outcome(() => readFileSync(${JSON.stringify(join(r.cwd, '.git/config'))})),
  writeOutside: await outcome(() => writeFileSync(${JSON.stringify(outside)}, 'escaped')),
  writeRoot: await outcome(() => writeFileSync('/escaped', 'escaped')),
  env: Object.keys(process.env).sort(),
  uid: process.getuid(),
  cwd: process.cwd(),
  pids: readFileSync('/sys/fs/cgroup/pids.max', 'utf8').trim(),
  memory: readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim(),
};
writeFileSync('${MAP}', JSON.stringify(seen));
`;
    r.git('checkout', '-q', 'main');
    r.write(GEN, probe);
    const generator = r.commit('main probes its sandbox');
    const before = r.git('worktree', 'list');
    process.env['GITHUB_TOKEN'] = 'not for the merge';
    try {
      const probed = () => JSON.parse(regenerateIn(r.cwd)(r.attested, generator, [MAP]).get(MAP)?.toString() ?? '') as { readonly cwd: string };
      const seen = probed();
      // docker sets PATH, HOSTNAME, PWD (the -w directory) and HOME (to /tmp, as asked); the node image sets NODE_VERSION and YARN_VERSION. 1000 is the image's node user.
      expect(seen).toEqual({ fetch: 'failed', connect: 'failed', hostGitConfig: 'failed', writeOutside: 'failed', writeRoot: 'failed', env: ['HOME', 'HOSTNAME', 'NODE_VERSION', 'PATH', 'PWD', 'YARN_VERSION'], uid: 1000, cwd: expect.stringMatching(/^\/[0-9a-f-]{36}\/repo$/) as string, pids: '1024', memory: String(4 * 1024 ** 3) });
      expect(probed().cwd).not.toBe(seen.cwd);
    } finally {
      delete process.env['GITHUB_TOKEN'];
    }
    expect(existsSync(outside)).toBe(false);
    expect(r.git('worktree', 'list')).toBe(before);
  });

  it('checks the tree out as its blobs hold it: no filter, ident or line-ending conversion the PR\'s .gitattributes asks for, and no host git config or hook', () => {
    // A runner's git config is the host's to set, as GitHub's images set git-lfs's filter in /etc/gitconfig; here a global one stands in.
    const host = mkdtempSync(join(tmpdir(), 'derived-gitconfig-'));
    const ran = join(host, 'ran');
    writeFileSync(join(host, 'smudge'), `#!/bin/sh\necho smudge >> '${ran}'\nprintf 'smudged\\n'\n`, { mode: 0o755 });
    mkdirSync(join(host, 'hooks'));
    writeFileSync(join(host, 'hooks/post-checkout'), `#!/bin/sh\necho post-checkout >> '${ran}'\n`, { mode: 0o755 });
    mkdirSync(join(host, 'git'));
    writeFileSync(join(host, 'git/config'), `[filter "probe"]\n\tsmudge = ${join(host, 'smudge')}\n\tclean = cat\n\trequired = true\n[core]\n\thooksPath = ${join(host, 'hooks')}\n\tautocrlf = true\n`);
    const r = repo();
    r.git('checkout', '-q', 'main');
    r.write(GEN, `import { readFileSync, writeFileSync } from 'node:fs';\nwriteFileSync('${MAP}', JSON.stringify(['features/toy/domain.txt', 'features/toy/stored.txt'].map((path) => readFileSync(path, 'utf8'))));\n`);
    const generator = r.commit('main records its inputs');
    r.git('checkout', '-q', 'pr');
    r.write('.gitattributes', 'features/toy/domain.txt ident eol=crlf\nfeatures/toy/stored.txt filter=probe\n');
    r.write('features/toy/domain.txt', '$Id$\na\n');
    r.write('features/toy/stored.txt', 'as reviewed\n');
    const pr = r.commit('pr asks for conversions');
    const before = process.env['XDG_CONFIG_HOME'];
    process.env['XDG_CONFIG_HOME'] = host;
    try {
      const seen = JSON.parse(regenerateIn(r.cwd)(pr, generator, [MAP]).get(MAP)?.toString() ?? '') as unknown;
      expect(seen).toEqual(['$Id$\na\n', 'as reviewed\n']);
    } finally {
      if (before === undefined) delete process.env['XDG_CONFIG_HOME'];
      else process.env['XDG_CONFIG_HOME'] = before;
    }
    expect(existsSync(ran)).toBe(false);
  });

  it('refuses a derived file the sandboxed generator leaves as a symlink, even to a host file holding the expected bytes', () => {
    const r = repo();
    const host = join(mkdtempSync(join(tmpdir(), 'derived-host-')), 'map');
    writeFileSync(host, r.read(MAP));
    r.git('checkout', '-q', 'main');
    r.write(GEN, `import { rmSync, symlinkSync } from 'node:fs';\nrmSync('${MAP}', { force: true });\nsymlinkSync(${JSON.stringify(host)}, '${MAP}');\n`);
    const generator = r.commit('main links its output to a host file');
    expect(() => regenerateIn(r.cwd)(r.attested, generator, [MAP])).toThrow(`the generator left ${MAP} as something other than a file in its tree`);
  });

  it('shows at most a fixed length of a failing step\'s output in its reason, with no host variable\'s value', () => {
    const home = process.env['HOME'] ?? '/home/runner';
    const { r, generator } = withGenerator(`process.stderr.write('x'.repeat(10000) + ${JSON.stringify(home)} + 'x'.repeat(10));\nprocess.exit(1);\n`);
    let reason = '';
    try {
      regenerateIn(r.cwd)(r.attested, generator, [MAP]);
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    expect(reason).toMatch(/^pnpm features gen exited 1: /);
    expect(reason.length).toBeLessThanOrEqual('pnpm features gen exited 1: '.length + 200);
    expect(reason).not.toContain(home);
  });

  it('keeps the PR\'s pnpm settings inside the sandbox: a node_modules symlink to a host folder, and modulesDir, virtualStoreDir and storeDir outside the tree, change nothing on the host', () => {
    const host = mkdtempSync(join(tmpdir(), 'derived-host-'));
    writeFileSync(join(host, 'kept'), 'kept\n');
    const listing = () => execFileSync('find', [host, '-print'], { encoding: 'utf8' }).split('\n').sort();
    const before = listing();
    for (const files of [{ 'node_modules': '' }, { 'pnpm-workspace.yaml': 'modulesDir: ../../..\nvirtualStoreDir: ../../../vstore\nstoreDir: ../../../store\n' }]) {
      const r = repo();
      r.git('checkout', '-q', 'pr');
      if ('node_modules' in files) {
        r.write('.gitignore', 'pnpm-lock.yaml\n');
        symlinkSync(host, join(r.cwd, 'node_modules'));
      } else for (const [path, text] of Object.entries(files)) r.write(path, text);
      const pr = r.commit('pr points pnpm outside its tree');
      const status = r.git('status', '--porcelain');
      try {
        regenerateIn(r.cwd)(pr, 'main', [MAP]);
      } catch {
        // Failing is fine; changing the host is not.
      }
      expect(r.git('status', '--porcelain')).toBe(status);
    }
    expect(listing()).toEqual(before);
    expect(readFileSync(join(host, 'kept'), 'utf8')).toBe('kept\n');
  });

  /** The repo with main's generator recording what the install left (.npmrc, an installed package), and a PR commit changing its package files. */
  const install = (files: Readonly<Record<string, string>>) => {
    const r = repo();
    r.git('checkout', '-q', 'main');
    r.write(GEN, `import { existsSync, readFileSync, writeFileSync } from 'node:fs';\nwriteFileSync('${MAP}', JSON.stringify({ npmrc: readFileSync('.npmrc', 'utf8'), installed: existsSync('node_modules/zod/package.json') }));\n`);
    const generator = r.commit('main records the install');
    r.git('checkout', '-q', 'pr');
    for (const [path, text] of Object.entries(files)) r.write(path, text);
    return { r, generator, pr: r.commit('pr changes its package files') };
  };
  const judgeNpmrc = readFileSync(fileURLToPath(new URL('../../../.npmrc', import.meta.url)), 'utf8');

  it('installs with main\'s .npmrc and registry, never the PR\'s', async () => {
    // zod as this repository's lockfile pins it, so the pnpm store already holds it.
    const lock = readFileSync(fileURLToPath(new URL('../../../pnpm-lock.yaml', import.meta.url)), 'utf8');
    const [, version = '', integrity = ''] = /\n {2}zod@(\d[^:]*):\n {4}resolution: \{integrity: ([^}]+)\}/.exec(lock) ?? [];
    let requests = 0;
    const server = createServer((_request, response) => {
      requests += 1;
      response.writeHead(500).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    try {
      const { r, generator, pr } = install({
        '.npmrc': `registry=http://127.0.0.1:${String(port)}/\n`,
        '.gitignore': 'node_modules\n',
        'package.json': JSON.stringify({ name: 'toy', private: true, type: 'module', dependencies: { zod: version } }),
        'pnpm-lock.yaml': `lockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\n\nimporters:\n\n  .:\n    dependencies:\n      zod:\n        specifier: ${version}\n        version: ${version}\n\npackages:\n\n  zod@${version}:\n    resolution: {integrity: ${integrity}}\n\nsnapshots:\n\n  zod@${version}: {}\n`,
      });
      const seen = JSON.parse(regenerateIn(r.cwd, { timeout: 30_000 })(pr, generator, [MAP]).get(MAP)?.toString() ?? '') as unknown;
      expect(seen).toEqual({ npmrc: judgeNpmrc, installed: true });
    } finally {
      await new Promise((resolve) => setTimeout(resolve, 100));
      server.close();
    }
    expect(requests).toBe(0);
  });

  it('installs with the judge\'s own pnpm, whatever pnpm the PR\'s packageManager names', () => {
    const { r, generator, pr } = install({ 'package.json': JSON.stringify({ name: 'toy', private: true, type: 'module', packageManager: 'pnpm@0.0.1' }) });
    expect(JSON.parse(regenerateIn(r.cwd)(pr, generator, [MAP]).get(MAP)?.toString() ?? '')).toEqual({ npmrc: judgeNpmrc, installed: false });
  });
});

describe('a fork PR\'s derived files are never regenerated', { timeout: 60_000 }, () => {
  const event = (head: string | null): PullRequestEvent => ({ pull_request: { number: 1, head: { sha: 'x', repo: head === null ? null : { full_name: head } }, base: { ref: 'main' } }, repository: { full_name: 'owner/makan-os', default_branch: 'main' } });

  it('regenerates for a PR from the repository and fails closed for a fork\'s or a deleted fork\'s', () => {
    const { cwd, resolved, attested } = repo();
    const head = resolved();
    const judged = (from: string | null) => cleanMergesOf('main', cwd, { regenerate: regenerateFor(event(from), regenerateIn(cwd)) })(attested, head);
    expect(judged('owner/makan-os')).toBeUndefined();
    for (const from of ['someone/makan-os', null]) expect(judged(from), String(from)).toBe(`${head.slice(0, 8)} differs from git's merge in derived files main's generator could not regenerate (a fork PR's derived files are not regenerated): re-run no-mistakes`);
  });
});

/**
 * Real merges of main from this repository's history whose conflicts were
 * all in derived files, resolved by `pnpm features gen` (found by replaying
 * every merge with `git merge-tree`; each differs from git's merge, so the
 * judge before derived files failed every one). Each regenerates the real
 * repository in the sandbox, pnpm install from the registry and gen: the
 * first into an empty store took 7 min on the Mac's Docker Desktop (24 Nov
 * 2026), so they share one store volume and the timeout is long.
 */
describe('replayed merges from this repository', { timeout: 20 * 60_000 }, () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const store = `makan-derived-test-store-${String(process.pid)}`;
  beforeAll(() => execFileSync('docker', ['volume', 'create', store], { stdio: 'ignore' }));
  afterAll(() => {
    spawnSync('docker', ['volume', 'rm', '--force', store], { stdio: 'ignore' });
  });
  const regenerate = regenerateIn(root, { store });
  // Each is judged as on the day it merged: main was the commit it merged, whose generator main has changed since.
  const judged = (merge: string) => cleanMergesOf('origin/main', root, { main: git('rev-parse', `${merge}^2`), regenerate })(git('rev-parse', `${merge}^1`), merge);

  it.each([
    ['1ebe7262', 'packages/emulators/src/seams.gen.ts, a composition'],
    ['804c05cc', 'a feature\'s MAP.gen.md and SHOWROOM.gen.json'],
  ])('passes %s, which regenerated %s', (merge) => {
    expect(judged(git('rev-parse', merge))).toBeUndefined();
  });
});
