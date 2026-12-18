import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The derived files: each is written whole by `pnpm features gen` and never
 * edited by hand (F02 holds it to the generator; tools/features/src/derived.test.ts
 * holds this list to exactly what gen writes). A merge of main may differ from
 * git's own merge in these files only, and only when each differing one is
 * byte for byte what main's generator writes from the merge (the attestation
 * judge, attestation.ts). The judge reads this list from its own checkout of
 * main (attestation.yml), so a branch that adds a path here gains nothing
 * until it has merged. `*` is one feature folder's name.
 *
 * Not derived: AGENTS.md (pnpm agents-md writes its rule table, people write
 * the rest), pnpm-lock.yaml (no generator renders it offline), and the probe
 * tools/boundaries/probes/repo/packages/domain/src/features.gen.ts.
 */
export const DERIVED = [
  'features/*/MAP.gen.md',
  'features/*/SHOWROOM.gen.json',
  'packages/cli/help.snapshot.json',
  'packages/cli/src/features.gen.ts',
  'packages/cloud/src/seams.gen.ts',
  'packages/command-center/e2e/routes.gen.ts',
  'packages/command-center/src/features.gen.ts',
  'packages/command-center/src/site.gen.ts',
  'packages/command-center/src/stock-station.gen.ts',
  'packages/domain/src/features.gen.ts',
  'packages/emulators/src/seams.gen.ts',
  'packages/station/src/features.gen.ts',
  'packages/station/src/ports.gen.ts',
  'packages/station/src/seams.gen.ts',
  'tools/features/journeys.gen.json',
] as const;

/** A feature folder's name (tools/features/layout.json `roots.features.name`). */
const UNIT = '[a-z][a-z0-9-]*';
const PATTERNS = DERIVED.map((pattern) => new RegExp(`^${pattern.replaceAll('.', '\\.').replace('*', UNIT)}$`));

export const isDerived = (path: string): boolean => PATTERNS.some((pattern) => pattern.test(path));

/** The generator's code. The judge runs a main commit's copy of it; everything else gen reads (the registry, the CLI, layout.json) is its input. */
export const GENERATOR = 'tools/features/src';

/**
 * What the generator writes at each of `paths` when it runs over `commit`'s
 * tree with `generator`'s copy of GENERATOR. Throws when it cannot say: a git
 * error, no generator in `generator`, an install or a generator that fails or
 * outlives its time, a path the generator did not write.
 */
export type Regenerate = (commit: string, generator: string, paths: readonly string[]) => ReadonlyMap<string, Buffer>;

/** The sandbox gen runs in: Node 24 with git, pinned by its multi-platform index digest. */
const SANDBOX_IMAGE = 'node:24-bookworm@sha256:4140e303c3dcf97edde1e42837bcb8db8c5d349d20582990d9b3ee99ee71481e';

/** The registry main installs from; a PR's .npmrc never picks another. */
const REGISTRY = 'https://registry.npmjs.org/';

/** The judge's own checkout of main: its .npmrc and its package.json's pnpm replace the PR's. */
const JUDGE_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** How much of a failing step's output reaches the job log. */
const OUTPUT_SHOWN = 200;

/** The node image's own unprivileged user: every step the merge's files steer runs as it. */
const SANDBOX_USER = '1000:1000';

/** Each container's limits: processes (threads count) and memory, swap included. */
const LIMITS = ['--pids-limit', '1024', '--memory', '4g', '--memory-swap', '4g'];

/**
 * What the scratch's git runs with besides the host variables: no system or
 * global config (a runner's /etc/gitconfig configures git-lfs, whose filter
 * would fetch from the URL a PR's .lfsconfig names) and no system attributes.
 */
const SCRATCH_GIT = { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1' };

/** The scratch's own attributes, which outrank every .gitattributes in the tree: its files are written as their blobs hold them, through no filter, ident or line-ending conversion. */
const RAW = '* -filter -ident -text -working-tree-encoding\n';

/**
 * The Regenerate over the clone at `repo`. On the host, and only with git, the
 * judge builds the scratch: a repository of its own holding `commit`'s tree
 * (read through a temporary alternate of `repo`'s objects, removed before the
 * tree leaves the host) as raw blobs, with no system or global git config and
 * no filter (RAW), every derived file deleted, so no byte of one (a
 * hand-edited composition is code the registry would import) is read or run,
 * GENERATOR replaced by `generator`'s and .npmrc by main's. The scratch then
 * goes into a docker volume as a tar stream, and everything the merge's files
 * steer runs in containers of SANDBOX_IMAGE over that volume, mounted at a
 * fresh path: the image's unprivileged user, LIMITS, a read-only root, a tmpfs
 * /tmp, no capabilities, no-new-privileges, HOME=/tmp and no host variable,
 * and no host folder mounted but main's pnpm, read-only.
 * `pnpm install` runs with main's pnpm (fetched on the host by corepack),
 * main's registry, a store in the volume beside the tree (off the tmpfs, which
 * the memory limit counts, and on the tree's disk, so pnpm hardlinks), no
 * install script, no pnpmfile and the PR's packageManager ignored (`store`, a
 * docker volume, lets the replay tests share one store; the judge gives none);
 * then `pnpm features gen` runs with no network.
 * Each derived file comes back over a container's stdout, and only if it is a
 * plain file. So the merge's code and the PR's pnpm settings see neither the
 * runner's processes, its token, its files nor `repo`, and the host reads
 * nothing they wrote but those bytes. Throws, so the judge fails closed, when
 * docker is missing, its daemon is down or the image cannot be pulled; a
 * failing step's message carries its name, its exit and at most OUTPUT_SHOWN
 * characters of its output with every host variable's value cut out.
 */
export function regenerateIn(repo: string, { timeout = 10 * 60_000, store }: { readonly timeout?: number; readonly store?: string } = {}): Regenerate {
  const hostEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const hostValues = Object.values(process.env).filter((value): value is string => value !== undefined && value.length >= 6).sort((a, b) => b.length - a.length);
  const shown = (output: string) => {
    // A stack's frames and node's version line say nothing a reader needs; the error line before them does.
    let text = output.split('\n').filter((line) => line.trim() !== '' && !/^\s+at /.test(line) && !/^Node\.js v/.test(line)).join(' ').replace(/[\u0000-\u001f\u007f]+/g, ' ');
    for (const value of hostValues) text = text.replaceAll(value, '…');
    return text.trim().slice(-OUTPUT_SHOWN);
  };
  const run = (step: string, command: string, args: readonly string[], { input, env = hostEnv }: { readonly input?: Buffer; readonly env?: NodeJS.ProcessEnv } = {}): Buffer => {
    const done = spawnSync(command, args, { env, input, timeout, killSignal: 'SIGKILL', maxBuffer: 512 * 1024 * 1024 });
    if (done.error !== undefined) throw new Error(`${step} could not run (${(done.error as NodeJS.ErrnoException).code ?? 'error'})`);
    if (done.status !== 0) throw new Error(`${step} exited ${String(done.status ?? done.signal)}: ${shown(`${done.stdout.toString()} ${done.stderr.toString()}`)}`);
    return done.stdout;
  };
  const git = (cwd: string, ...args: string[]) => run(`git ${args[0] ?? ''}`, 'git', ['-C', cwd, ...args], { env: { ...hostEnv, ...SCRATCH_GIT } }).toString();
  return (commit, generator, paths) => {
    const { corepack, pnpm } = mainPnpm(run);
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'makan-derived-')));
    const volume = `makan-derived-${randomUUID()}`;
    // A fresh path each run, so the merge's code finds no fixed place that says it runs in the judge. The tree is a folder the sandbox's user makes in the volume: git refuses a repository whose top folder another user owns.
    const mount = `/${randomUUID()}`;
    const tree = `${mount}/repo`;
    const containers: string[] = [];
    const sandbox = (step: string, { network = 'none', user = SANDBOX_USER, workdir = tree, env = {}, input, command }: { readonly network?: 'bridge' | 'none'; readonly user?: string; readonly workdir?: string; readonly env?: Readonly<Record<string, string>>; readonly input?: Buffer; readonly command: readonly string[] }) => {
      const name = `${volume}-${String(containers.length)}`;
      containers.push(name);
      const flags = ['--rm', '--name', name, '--network', network, '--user', user, ...LIMITS, '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '-e', 'HOME=/tmp', ...Object.entries(env).flatMap(([key, value]) => ['-e', `${key}=${value}`]), '-v', `${volume}:${mount}:nocopy`, '-v', `${corepack}:${corepack}:ro`, ...(store === undefined ? [] : ['-v', `${store}:/store:nocopy`]), '-w', workdir, ...(input === undefined ? [] : ['-i'])];
      return run(step, 'docker', ['run', ...flags, SANDBOX_IMAGE, ...command], input === undefined ? {} : { input });
    };
    try {
      const [merged = '', source = ''] = [commit, generator].map((ref) => git(repo, 'rev-parse', '--verify', `${ref}^{commit}`).trim());
      const alternates = join(scratch, '.git/objects/info/alternates');
      git(scratch, 'init', '-q', '--template=');
      mkdirSync(join(scratch, '.git/info'), { recursive: true });
      writeFileSync(join(scratch, '.git/info/attributes'), RAW);
      mkdirSync(join(scratch, '.git/objects/info'), { recursive: true });
      writeFileSync(alternates, `${git(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir').trim()}/objects\n`);
      git(scratch, 'read-tree', merged);
      git(scratch, 'checkout-index', '-a');
      for (const path of git(scratch, 'ls-files', '-z').split('\0')) if (isDerived(path)) rmSync(join(scratch, path), { force: true });
      git(scratch, 'rm', '-r', '-q', '-f', '--ignore-unmatch', '--', GENERATOR);
      git(scratch, 'checkout', source, '--', GENERATOR);
      rmSync(alternates);
      rmSync(join(scratch, '.npmrc'), { force: true });
      copyFileSync(join(JUDGE_ROOT, '.npmrc'), join(scratch, '.npmrc'));
      const archive = run('tar', 'tar', ['-c', ...(process.platform === 'darwin' ? ['--no-xattrs', '--no-mac-metadata'] : []), '-C', scratch, '.'], { env: { ...hostEnv, COPYFILE_DISABLE: '1' } });
      if (spawnSync('docker', ['image', 'inspect', SANDBOX_IMAGE], { env: hostEnv, stdio: 'ignore' }).status !== 0) run('docker pull', 'docker', ['pull', '-q', SANDBOX_IMAGE]);
      run('docker volume create', 'docker', ['volume', 'create', volume]);
      // A new volume's root belongs to root; root, with no capability, opens it (and the tests' store) to the sandbox's user. nocopy keeps docker from resetting that mode from the image on each mount.
      sandbox('opening the volume', { user: '0:0', workdir: mount, command: ['chmod', '0777', mount, ...(store === undefined ? [] : ['/store'])] });
      sandbox('unpacking the tree', { workdir: mount, input: archive, command: ['sh', '-c', 'mkdir -- "$1" && exec tar -x --no-same-owner -C "$1" -f -', 'sh', tree] });
      sandbox('pnpm install', {
        network: 'bridge',
        env: { npm_config_registry: REGISTRY },
        command: ['node', pnpm, 'install', '--frozen-lockfile', '--ignore-scripts', '--ignore-pnpmfile', `--store-dir=${store === undefined ? `${mount}/store` : '/store'}`, '--modules-dir=node_modules', '--virtual-store-dir=node_modules/.pnpm', `--config.registry=${REGISTRY}`, '--config.manage-package-manager-versions=false', '--config.package-manager-strict=false', '--config.pm-on-fail=ignore'],
      });
      sandbox('pnpm features gen', { command: ['node', join(GENERATOR, 'main.ts'), 'gen'] });
      return new Map(paths.map((path) => [path, sandbox(`reading ${path}`, { command: ['sh', '-c', '[ -f "$1" ] && [ ! -h "$1" ] && exec cat -- "$1"; echo "the generator left $1 as something other than a file in its tree" >&2; exit 3', 'sh', path] })]));
    } finally {
      for (const name of containers) spawnSync('docker', ['rm', '--force', name], { env: hostEnv, stdio: 'ignore' });
      spawnSync('docker', ['volume', 'rm', '--force', volume], { env: hostEnv, stdio: 'ignore' });
      rmSync(scratch, { recursive: true, force: true });
    }
  };
}

/** Main's pnpm, fetched once for the process (fetched is the folder that holds it, removed when the process exits). */
let fetched: { readonly corepack: string; readonly pnpm: string } | undefined;

/**
 * Main's pnpm (JUDGE_ROOT's packageManager), fetched by corepack into a host
 * folder the sandbox mounts read-only. Every regeneration in a process
 * (each merge of main a PR holds, each case of the tests) installs with the
 * same pnpm, so it is fetched from the registry once, not once a merge: under
 * load the fetch was the slowest step of a regeneration (1 s alone, 3.5 to
 * 4.4 s on average with three judges running at once).
 */
function mainPnpm(run: (step: string, command: string, args: readonly string[], options: { readonly env: NodeJS.ProcessEnv }) => Buffer): { readonly corepack: string; readonly pnpm: string } {
  if (fetched !== undefined) return fetched;
  const packageManager = (JSON.parse(readFileSync(join(JUDGE_ROOT, 'package.json'), 'utf8')) as { packageManager?: string }).packageManager ?? '';
  const [, version = ''] = /^pnpm@([^+]+)/.exec(packageManager) ?? [];
  if (version === '') throw new Error(`main's package.json names no pnpm: ${packageManager}`);
  const corepack = realpathSync(mkdtempSync(join(tmpdir(), 'makan-derived-pnpm-')));
  // mkdtemp makes it 0700 and the runner's user owns it: a container's root, with no capability, could not enter the mount.
  chmodSync(corepack, 0o755);
  try {
    run('corepack', 'corepack', [packageManager, '--version'], { env: { PATH: process.env['PATH'] ?? '', HOME: corepack, COREPACK_HOME: corepack, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', COREPACK_ENABLE_STRICT: '0' } });
  } catch (error) {
    rmSync(corepack, { recursive: true, force: true });
    throw error;
  }
  process.once('exit', () => {
    rmSync(corepack, { recursive: true, force: true });
  });
  fetched = { corepack, pnpm: join(corepack, 'v1', 'pnpm', version, 'bin', 'pnpm.cjs') };
  return fetched;
}
