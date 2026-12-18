import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { headTree, scanArgs } from './scanned.ts';

/**
 * The secrets check (`pnpm run secrets`): gitleaks, with every default rule
 * and the allowlists in .gitleaks.toml, over what scanned.ts says (the pushed
 * commits on the push tier, the tree at HEAD and the branch's commits in CI).
 * A finding is printed redacted: file, line, rule and commit, never the value.
 *
 * gitleaks is a Go binary with no npm package, so this downloads the pinned
 * release from GitHub once into ~/.cache/makan-gate-tools and checks its
 * sha256 against the release's checksums file (copied below) on every run
 * before it runs it: a cache another job could write is never trusted.
 */
export const GITLEAKS_VERSION = '8.30.1';
const SHA256: Readonly<Record<string, string>> = {
  darwin_arm64: 'b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5',
  darwin_x64: 'dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709',
  linux_arm64: 'e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080',
  linux_x64: '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb',
};

const ROOT = join(import.meta.dirname, '..', '..', '..');
export const CONFIG = join(ROOT, '.gitleaks.toml');

/** The gitleaks binary, extracted from the verified release archive into a folder of its own that `remove` deletes. */
export function gitleaks(): { readonly bin: string; readonly remove: () => void } {
  const platform = `${process.platform}_${process.arch}`;
  const sha256 = SHA256[platform];
  if (sha256 === undefined) throw new Error(`secrets: no pinned gitleaks ${GITLEAKS_VERSION} for ${platform}; add its sha256 from the release's checksums file`);
  const name = `gitleaks_${GITLEAKS_VERSION}_${platform}.tar.gz`;
  const cache = join(homedir(), '.cache', 'makan-gate-tools');
  const archive = join(cache, name);
  if (!existsSync(archive) || digest(archive) !== sha256) {
    mkdirSync(cache, { recursive: true });
    const partial = `${archive}.${String(process.pid)}`;
    const url = `https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/${name}`;
    if (spawnSync('curl', ['-fsSL', '--retry', '3', '-o', partial, url], { stdio: 'inherit' }).status !== 0) throw new Error(`secrets: could not download ${url}`);
    renameSync(partial, archive);
  }
  const got = digest(archive);
  if (got !== sha256) {
    rmSync(archive, { force: true });
    throw new Error(`secrets: ${name} has sha256 ${got}, not the pinned ${sha256}; removed it`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'makan-gitleaks-'));
  if (spawnSync('tar', ['-xzf', archive, '-C', dir, 'gitleaks'], { stdio: 'inherit' }).status !== 0) throw new Error(`secrets: could not extract ${archive}`);
  return {
    bin: join(dir, 'gitleaks'),
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function digest(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** gitleaks' arguments for one scan: `dir` over a folder, or `git` over a revision range of the repository at `cwd`. */
export function gitleaksArgs(scan: { readonly dir: string } | { readonly commits: string }, config: string = CONFIG): readonly string[] {
  const common = ['--config', config, '--redact=100', '--no-banner', '--verbose', '--exit-code', '1'];
  return 'dir' in scan ? ['dir', ...common, scan.dir] : ['git', ...common, `--log-opts=--diff-merges=first-parent ${scan.commits}`, '.'];
}

if (import.meta.main) {
  const scan = scanArgs(process.argv.slice(2));
  process.stdout.write(`secrets: gitleaks ${GITLEAKS_VERSION} over ${scan.said}\n`);
  const tool = gitleaks();
  let status = 0;
  try {
    if (scan.tree) {
      const tree = headTree();
      try {
        status ||= spawnSync(tool.bin, gitleaksArgs({ dir: '.' }), { stdio: 'inherit', cwd: tree.dir }).status ?? 1;
      } finally {
        tree.remove();
      }
    }
    if (scan.commits !== null) status ||= spawnSync(tool.bin, gitleaksArgs({ commits: scan.commits }), { stdio: 'inherit' }).status ?? 1;
  } finally {
    tool.remove();
  }
  if (status !== 0)
    process.stderr.write(
      `\nsecrets: gitleaks found the secret(s) above, or failed. Remove each one; a real one has reached at least this machine and must be rotated too. For a made-up test value, add an allowlist with its reason to .gitleaks.toml.\n`,
    );
  process.exit(status);
}
