import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * The dead-code check (`pnpm run dead-code --base <ref>`): knip (knip.json)
 * over the working tree and over the merge base of `<ref>` and HEAD, failing
 * on what is unused now and was not on the base: an export or exported type
 * the branch added that nothing imports, one whose last importer the branch
 * removed (in a file it never touched: PR #86), and a file nothing imports.
 * Dead code already on the base fails nobody, so no baseline file is kept for
 * parallel branches to fight over. Both runs read the working tree's
 * knip.json, so a change to it is judged by its effect on the code alone.
 *
 * The base is `git archive`d into a temporary folder and installed from the
 * pnpm store: its workspace links must point at its own packages, not this
 * checkout's. Without `--base` (CI on main) there is nothing to compare and
 * it passes; a base git cannot read is an error, never a pass.
 *
 * Dependencies are not judged: a shell declares what the features and seams
 * it compiles import (F05 in tools/features), which knip reads as unused.
 */
type Kind = 'export' | 'type' | 'file';

interface Finding {
  readonly path: string;
  readonly kind: Kind;
  readonly name: string;
  readonly line: number;
}

interface Item {
  readonly name: string;
  readonly line?: number;
}

/** The part of knip's JSON report (`--reporter json`) read here. */
interface KnipReport {
  readonly issues: readonly { readonly file: string; readonly files?: readonly Item[]; readonly exports?: readonly Item[]; readonly types?: readonly Item[] }[];
}

const KNIP = join(import.meta.dirname, '..', '..', '..', 'node_modules', 'knip', 'bin', 'knip.js');

function findings(report: KnipReport): readonly Finding[] {
  return report.issues.flatMap((issue) => [
    ...(issue.files ?? []).map((): Finding => ({ path: issue.file, kind: 'file', name: '', line: 1 })),
    ...(issue.exports ?? []).map(({ name, line = 1 }): Finding => ({ path: issue.file, kind: 'export', name, line })),
    ...(issue.types ?? []).map(({ name, line = 1 }): Finding => ({ path: issue.file, kind: 'type', name, line })),
  ]);
}

/** What is unused at head and was not on the base, a renamed file matched to its base path. */
function newlyDead(base: KnipReport, head: KnipReport, renamedFrom: ReadonlyMap<string, string>): readonly Finding[] {
  const key = (finding: Finding, path: string) => `${finding.kind} ${path} ${finding.name}`;
  const before = new Set(findings(base).map((finding) => key(finding, finding.path)));
  return findings(head)
    .filter((finding) => !before.has(key(finding, renamedFrom.get(finding.path) ?? finding.path)))
    .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}

function said(finding: Finding): string {
  const at = `${finding.path}:${String(finding.line)}`;
  switch (finding.kind) {
    case 'export':
      return `${at}: export \`${finding.name}\` has no caller: delete it, or drop \`export\` if the file uses it`;
    case 'type':
      return `${at}: exported type \`${finding.name}\` has no user: delete it, or drop \`export\` if the file uses it`;
    case 'file':
      return `${finding.path}: nothing imports this file and no entry names it: delete it, import it where it is used, or, when a person or a tool runs it by path, add it to its workspace's \`entry\` in knip.json`;
  }
}

function knip(cwd: string, config: string): KnipReport {
  const run = spawnSync(process.execPath, [KNIP, '--config', config, '--reporter', 'json', '--include', 'files,exports,types', '--no-exit-code', '--no-progress', '--no-config-hints'], { cwd, encoding: 'utf8', maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`${run.stderr}\nknip failed in ${cwd} (exit ${String(run.status)})`);
  const report = JSON.parse(run.stdout) as Partial<KnipReport>;
  if (!Array.isArray(report.issues)) throw new Error('knip printed no `issues` list: its JSON report changed shape');
  return { issues: report.issues };
}

/** knip over the tree at `commit`, archived and installed in a temporary folder. */
function knipAt(commit: string, config: string): KnipReport {
  const dir = mkdtempSync(join(tmpdir(), 'makan-dead-code-'));
  try {
    const archive = spawnSync('sh', ['-c', `git archive --format=tar ${commit} | tar -x -C "${dir}"`], { encoding: 'utf8' });
    if (archive.status !== 0) throw new Error(`git archive ${commit}: ${archive.stderr}`);
    const install = spawnSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--ignore-scripts'], { cwd: dir, encoding: 'utf8' });
    if (install.status !== 0) throw new Error(`pnpm install of ${commit}: ${install.stdout}${install.stderr}`);
    return knip(dir, config);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Each file renamed since `commit`, by its new path (`git diff --name-status -M`). */
function renamesSince(commit: string): ReadonlyMap<string, string> {
  const renamed = new Map<string, string>();
  for (const line of git(['diff', '--name-status', '--find-renames', commit]).split('\n')) {
    const [status = '', from, to] = line.split('\t');
    if (status.startsWith('R') && from !== undefined && to !== undefined) renamed.set(to, from);
  }
  return renamed;
}

function git(args: readonly string[]): string {
  const run = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
}

if (import.meta.main) {
  const at = process.argv.indexOf('--base');
  const base = at === -1 ? undefined : process.argv[at + 1];
  if (base === undefined) {
    process.stdout.write('dead-code: no --base, so no branch to judge: passed\n');
    process.exit(0);
  }
  const mergeBase = spawnSync('git', ['merge-base', base, 'HEAD'], { encoding: 'utf8' });
  if (mergeBase.status !== 0) {
    process.stderr.write(`dead-code: git cannot find the merge base of ${base} and HEAD\n`);
    process.exit(2);
  }
  const commit = mergeBase.stdout.trim();
  const config = resolve('knip.json');
  let found: readonly Finding[];
  try {
    found = newlyDead(knipAt(commit, config), knip('.', config), renamesSince(commit));
  } catch (error) {
    process.stderr.write(`dead-code: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  }
  process.stdout.write(`dead-code: knip over the working tree and over ${commit.slice(0, 12)}, the merge base with ${base}\n`);
  for (const finding of found) process.stderr.write(`${said(finding)}\n`);
  if (found.length > 0) {
    process.stderr.write(`\ndead-code: ${String(found.length)} unused now and not on the base\n`);
    process.exit(1);
  }
  process.stdout.write('dead-code: nothing is newly unused\n');
}
