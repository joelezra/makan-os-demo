import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

type Kind = 'red' | 'green';

export interface Report {
  readonly testResults: readonly {
    readonly name: string;
    readonly status: string;
    readonly message: string;
    readonly assertionResults: readonly { readonly fullName: string; readonly status: string; readonly failureMessages: readonly string[] }[];
  }[];
}

export interface Run {
  readonly files: readonly string[];
  readonly report: Report;
  readonly root: string;
  readonly exited: number | null;
}

interface Verdict {
  readonly holds: boolean;
  readonly lines: readonly string[];
}

const firstLine = (text: string): string => text.split('\n')[0]?.trim() ?? '';
const missingCode = /but (?:got )?'.*(?:is not a function|is not a constructor|is not defined|Cannot (?:read|set) properties of (?:undefined|null))/;
const assertion = (failure: string): boolean => (/^AssertionError\b/.test(firstLine(failure)) && !missingCode.test(firstLine(failure))) || (/^Error:/.test(firstLine(failure)) && failure.includes('__VITEST_EXTEND_ASSERTION__'));

export function judgeProof(kind: Kind, { files: named, report, root, exited }: Run): Verdict {
  const reasons: string[] = [];
  const files = report.testResults.map((file) => ({ ...file, name: relative(root, file.name) }));
  const wanted = new Set(named.map((file) => relative(root, resolve(root, file))));
  for (const file of wanted) if (!files.some((one) => one.name === file)) reasons.push(`${file} did not run at this commit. Fix: name a vitest file that exists here, by its path from the repository root.`);
  for (const file of files) if (!wanted.has(file.name)) reasons.push(`${file.name} ran, but the proof does not name it (vitest matched a named path inside its own). Fix: name every file by its full path from the repository root, and only the files the proof is about.`);
  const tests = files.flatMap((file) => file.assertionResults.map((test) => ({ ...test, file: file.name })));
  const broken = new Set(files.filter((file) => file.status === 'failed' && (file.message !== '' || !file.assertionResults.some((test) => test.status === 'failed'))).map((file) => file.name));
  for (const file of files.filter((one) => broken.has(one.name))) {
    const error = file.message === '' ? 'an error vitest printed above' : firstLine(file.message);
    if (file.assertionResults.length === 0) reasons.push(`${file.name} did not load (${error}), so none of its tests ran. Fix: ${kind === 'red' ? 'make the test load at this commit, the module, function or element it imports present as a stub that answers wrongly, so it fails on its expect' : 'make the file load: the module it imports must exist at this commit'}.`);
    else reasons.push(`${file.name} failed outside its tests (${error}), so its results prove nothing. Fix: make its module code and every beforeAll and afterAll, in a describe too, run without an error at this commit, so only each test's expect decides it.`);
  }
  const ran = tests.filter((test) => test.status === 'passed' || test.status === 'failed');
  if (ran.length === 0 && reasons.length === 0) reasons.push(`no test ran. Fix: name the test files the proof is about (vitest *.test.ts or *.test.tsx).`);
  const failed = ran.filter((test) => test.status === 'failed');
  if (kind === 'red') {
    if (ran.length > 0 && failed.length === 0) reasons.push(`every test passed, so this commit does not show the bug. Fix: run the red proof at the commit before the fix, with only the test added.`);
    for (const test of failed) {
      const failure = test.failureMessages[0] ?? '';
      if (!assertion(failure)) reasons.push(`'${test.fullName}' (${test.file}) failed with "${firstLine(failure)}", not on an assertion. Fix: when the test calls something missing, give it a stub that answers wrongly, so it reaches its expect and fails there; when nothing is missing and the crash itself is the bug, pnpm proof cannot tell it from a missing stub and does not accept this red, so say so where the proof is handed in instead of adding a stub.`);
    }
    if (reasons.length > 0) return { holds: false, lines: reasons };
    return { holds: true, lines: [`${String(failed.length)} of ${String(ran.length)} tests failed on an assertion`] };
  }
  for (const test of failed) reasons.push(`'${test.fullName}' (${test.file}) failed: "${firstLine(test.failureMessages[0] ?? '')}". Fix: run the green proof at the commit that holds the fix, with every named test passing.`);
  for (const test of tests.filter((one) => !broken.has(one.file) && one.status !== 'passed' && one.status !== 'failed')) reasons.push(`'${test.fullName}' (${test.file}) was ${test.status}, so it proves nothing. Fix: remove its .skip or .todo, or fix the beforeAll error vitest printed above it, or leave its file out of the proof.`);
  if (reasons.length === 0 && exited !== 0) reasons.push(`vitest ended the run ${exited === null ? 'on a signal' : `with exit ${String(exited)}`} though every named test passed (an unhandled error or rejection, which its output above names). Fix: make the run end without an error at this commit.`);
  if (reasons.length > 0) return { holds: false, lines: reasons };
  return { holds: true, lines: [`${String(ran.length)} of ${String(ran.length)} tests passed`] };
}

export function proofArgs(argv: readonly string[]): { readonly kind: Kind; readonly files: readonly string[] } | string {
  const [kind, ...files] = argv;
  if ((kind !== 'red' && kind !== 'green') || files.length === 0) return 'usage: pnpm proof red|green <test files...> > <log>: red at the base with only the test added, green at the PR head';
  const other = files.filter((file) => !/\.test\.tsx?$/.test(file));
  if (other.length > 0) return `proof: ${other.join(', ')} is not a vitest test file (*.test.ts, *.test.tsx). Fix: name the vitest files the proof is about.`;
  return { kind, files };
}

function git(args: readonly string[]): string {
  const run = spawnSync('git', args, { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
}

if (import.meta.main) {
  const args = proofArgs(process.argv.slice(2));
  if (typeof args === 'string') {
    process.stderr.write(`${args}\n`);
    process.exit(2);
  }
  const root = git(['rev-parse', '--show-toplevel']).trim();
  const sha = git(['rev-parse', 'HEAD']).trim();
  const uncommitted = git(['status', '--porcelain', '--untracked-files=all']).split('\n').filter((line) => line !== '').map((line) => line.slice(3));
  process.stdout.write(`# ${sha}\n# pnpm proof ${args.kind} ${args.files.join(' ')} (tree: ${uncommitted.length === 0 ? 'committed' : `uncommitted: ${uncommitted.join(', ')}`})\n`);
  const dir = mkdtempSync(join(tmpdir(), 'makan-proof-'));
  try {
    const json = join(dir, 'report.json');
    const run = spawnSync(join(root, 'node_modules/.bin/vitest'), ['run', ...args.files, '--reporter=default', '--reporter=json', `--outputFile.json=${json}`], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
    const verdict: Verdict = existsSync(json)
      ? judgeProof(args.kind, { files: args.files, report: JSON.parse(readFileSync(json, 'utf8')) as Report, root, exited: run.status })
      : { holds: false, lines: [`vitest wrote no report (${run.error?.message ?? `exit ${String(run.status)}`}). Fix: run \`pnpm install\` when node_modules/.bin/vitest is missing, else fix the error vitest printed above.`] };
    const said = verdict.holds ? `# proof ${args.kind} holds at ${sha}: ${verdict.lines.join('; ')}` : [`# proof ${args.kind} REFUSED at ${sha}:`, ...verdict.lines.map((line) => `#   ${line}`)].join('\n');
    process.stdout.write(`${said}\n`);
    if (!verdict.holds) process.stderr.write(`${said}\n`);
    process.exitCode = verdict.holds ? 0 : 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
