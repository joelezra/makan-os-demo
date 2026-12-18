import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { judgeProof, proofArgs, type Report, type Run } from './proof.ts';

const ROOT = '/repo';
const CRASH_FIX = 'Fix: when the test calls something missing, give it a stub that answers wrongly, so it reaches its expect and fails there; when nothing is missing and the crash itself is the bug, pnpm proof cannot tell it from a missing stub and does not accept this red, so say so where the proof is handed in instead of adding a stub.';
const file = (name: string, tests: Report['testResults'][number]['assertionResults'], message = ''): Report['testResults'][number] => ({ name: `${ROOT}/${name}`, status: tests.some((t) => t.status === 'failed') || message !== '' ? 'failed' : 'passed', message, assertionResults: tests });
const run = (report: Report, exited: number, files = report.testResults.map((one) => one.name.slice(ROOT.length + 1))): Run => ({ files, report, root: ROOT, exited });
const test = (fullName: string, status: string, failure?: string) => ({ fullName, status, failureMessages: failure === undefined ? [] : [`${failure}\n    at /repo/x.test.ts:3:7`] });

describe('pnpm proof red', () => {
  it('refuses the red log of task 244: the test file failed to load on a missing import, so no test ran', () => {
    const report = { testResults: [file('packages/command-center/src/kit/tests/group-face.test.tsx', [], 'Failed to resolve import "../group-face.tsx" from "packages/command-center/src/kit/tests/group-face.test.tsx". Does the file exist?')] };
    const verdict = judgeProof('red', run(report, 1));
    expect(verdict.holds).toBe(false);
    expect(verdict.lines).toHaveLength(1);
    expect(verdict.lines[0]).toContain('packages/command-center/src/kit/tests/group-face.test.tsx did not load (Failed to resolve import "../group-face.tsx"');
    expect(verdict.lines[0]).toContain('Fix: make the test load at this commit, the module, function or element it imports present as a stub that answers wrongly, so it fails on its expect.');
  });

  it('refuses a red that failed on a missing method, naming the test and its error, then the fix', () => {
    const verdict = judgeProof('red', run({ testResults: [file('a.test.ts', [test('reads the face', 'failed', 'TypeError: kit.face is not a function')])] }, 1));
    expect(verdict).toEqual({ holds: false, lines: [`'reads the face' (a.test.ts) failed with "TypeError: kit.face is not a function", not on an assertion. ${CRASH_FIX}`] });
  });

  it('refuses a red whose toThrow caught a missing method, as vitest 5 words it, not as an assertion', () => {
    const failure = "AssertionError: expected [Function sync] to throw error including 'refused' but got '{}.face is not a function'";
    const verdict = judgeProof('red', run({ testResults: [file('a.test.ts', [test('refuses a stranger', 'failed', failure)])] }, 1));
    expect(verdict).toEqual({ holds: false, lines: [`'refuses a stranger' (a.test.ts) failed with "${failure}", not on an assertion. ${CRASH_FIX}`] });
  });

  it('refuses a red whose not.toThrow caught a missing method, as vitest words it, not as an assertion', () => {
    const failure = "AssertionError: expected [Function] to not throw an error but 'TypeError: kit.face is not a function' was thrown";
    expect(judgeProof('red', run({ testResults: [file('a.test.ts', [test('reads the face', 'failed', failure)])] }, 1)).holds).toBe(false);
  });

  it('holds on a red whose toThrow caught the wrong refusal of code that ran', () => {
    const failure = "AssertionError: expected [Function sync] to throw error including 'refused' but got 'the pass is closed'";
    expect(judgeProof('red', run({ testResults: [file('a.test.ts', [test('refuses a stranger', 'failed', failure)])] }, 1)).holds).toBe(true);
  });

  it('refuses a red where every test passed', () => {
    const verdict = judgeProof('red', run({ testResults: [file('a.test.ts', [test('reads the face', 'passed')])] }, 1));
    expect(verdict.lines).toEqual(['every test passed, so this commit does not show the bug. Fix: run the red proof at the commit before the fix, with only the test added.']);
  });

  it('refuses a red where no test ran', () => {
    expect(judgeProof('red', run({ testResults: [file('a.test.ts', [test('later', 'skipped')])] }, 1)).lines).toEqual(['no test ran. Fix: name the test files the proof is about (vitest *.test.ts or *.test.tsx).']);
  });

  it('refuses a red whose beforeAll threw with the file failure, not as "no test ran"', () => {
    const report = { testResults: [file('a.test.ts', [test('reads the face', 'skipped')], 'Error: no database')] };
    expect(judgeProof('red', run(report, 1)).lines).toEqual([`a.test.ts failed outside its tests (Error: no database), so its results prove nothing. Fix: make its module code and every beforeAll and afterAll, in a describe too, run without an error at this commit, so only each test's expect decides it.`]);
  });

  it('holds on a failed custom matcher, as vitest prints a failed toAccept (Error, from __VITEST_EXTEND_ASSERTION__)', () => {
    const failure = 'Error: expected accepted, got refused 1\n    at Proxy.__VITEST_EXTEND_ASSERTION__ (file:///repo/node_modules/vitest/dist/chunks/index.aTZaPVhf.js:2601:12)\n    at Proxy.methodWrapper (file:///repo/node_modules/chai/index.js:1737:25)';
    const report = { testResults: [file('a.test.ts', [{ fullName: 'joins', status: 'failed', failureMessages: [failure] }])] };
    expect(judgeProof('red', run(report, 1))).toEqual({ holds: true, lines: ['1 of 1 tests failed on an assertion'] });
  });

  it('refuses a red where a custom matcher threw a TypeError on what a wrong stub returned, before it could judge', () => {
    const failure = "TypeError: Cannot read properties of undefined (reading 'decision')\n    at Object.toAccept (/repo/packages/contracts/src/testing.ts:416:20)\n    at Proxy.__VITEST_EXTEND_ASSERTION__ (file:///repo/node_modules/vitest/dist/chunks/index.aTZaPVhf.js:2586:12)";
    const report = { testResults: [file('a.test.ts', [{ fullName: 'joins', status: 'failed', failureMessages: [failure] }])] };
    expect(judgeProof('red', run(report, 1)).lines).toEqual([`'joins' (a.test.ts) failed with "TypeError: Cannot read properties of undefined (reading 'decision')", not on an assertion. ${CRASH_FIX}`]);
  });

  it('refuses a red whose test threw a plain Error from the code under test, not from an expect', () => {
    expect(judgeProof('red', run({ testResults: [file('a.test.ts', [test('joins', 'failed', 'Error: boom')])] }, 1)).holds).toBe(false);
  });

  it('refuses a red whose describe beforeAll threw (file failed, no message, its tests skipped) with the file failure', () => {
    const report = { testResults: [{ ...file('a.test.ts', [test('d reads the face', 'skipped')]), status: 'failed' }] };
    expect(judgeProof('red', run(report, 1)).lines).toEqual([`a.test.ts failed outside its tests (an error vitest printed above), so its results prove nothing. Fix: make its module code and every beforeAll and afterAll, in a describe too, run without an error at this commit, so only each test's expect decides it.`]);
  });

  it('holds when every failure is an assertion of a test that loaded', () => {
    const report = { testResults: [file('a.test.ts', [test('reads the face', 'failed', 'AssertionError: expected undefined to be \'Kampong Mala\''), test('keeps the rest', 'passed')])] };
    expect(judgeProof('red', run(report, 1))).toEqual({ holds: true, lines: ['1 of 2 tests failed on an assertion'] });
  });
});

describe('pnpm proof green', () => {
  it('refuses a green with a failed or a skipped test, each named with its fix', () => {
    const report = { testResults: [file('a.test.ts', [test('reads the face', 'failed', 'AssertionError: expected 1 to be 2'), test('later', 'skipped'), test('keeps the rest', 'passed')])] };
    expect(judgeProof('green', run(report, 1))).toEqual({
      holds: false,
      lines: [
        `'reads the face' (a.test.ts) failed: "AssertionError: expected 1 to be 2". Fix: run the green proof at the commit that holds the fix, with every named test passing.`,
        `'later' (a.test.ts) was skipped, so it proves nothing. Fix: remove its .skip or .todo, or fix the beforeAll error vitest printed above it, or leave its file out of the proof.`,
      ],
    });
  });

  it('holds when every named test passed', () => {
    expect(judgeProof('green', run({ testResults: [file('a.test.ts', [test('reads the face', 'passed')])] }, 0))).toEqual({ holds: true, lines: ['1 of 1 tests passed'] });
  });

  it('refuses a green whose file failed after every test passed (an afterAll threw), naming the file and its fix', () => {
    const report = { testResults: [file('a.test.ts', [test('reads the face', 'passed')], 'Error: the pool did not close')] };
    expect(judgeProof('green', run(report, 1))).toEqual({ holds: false, lines: [`a.test.ts failed outside its tests (Error: the pool did not close), so its results prove nothing. Fix: make its module code and every beforeAll and afterAll, in a describe too, run without an error at this commit, so only each test's expect decides it.`] });
  });

  it('refuses a green whose beforeAll threw with the file failure only, not as skipped tests', () => {
    const report = { testResults: [file('a.test.ts', [test('reads the face', 'skipped')], 'Error: no database')] };
    expect(judgeProof('green', run(report, 1)).lines).toEqual([`a.test.ts failed outside its tests (Error: no database), so its results prove nothing. Fix: make its module code and every beforeAll and afterAll, in a describe too, run without an error at this commit, so only each test's expect decides it.`]);
  });

  it('refuses a green where every test passed but vitest failed the run (an unhandled rejection)', () => {
    expect(judgeProof('green', run({ testResults: [file('a.test.ts', [test('reads the face', 'passed')])] }, 1)).lines).toEqual(['vitest ended the run with exit 1 though every named test passed (an unhandled error or rejection, which its output above names). Fix: make the run end without an error at this commit.']);
  });
});

describe('pnpm proof files', () => {
  it('refuses a green where a named file did not run, though every test that ran passed', () => {
    const report = { testResults: [file('features/bar/domain/tests/decider.test.ts', [test('decides', 'passed')])] };
    expect(judgeProof('green', run(report, 0, ['features/bar/domain/tests/decider.test.ts', 'features/bar/domain/tests/join.test.ts'])).lines).toEqual(['features/bar/domain/tests/join.test.ts did not run at this commit. Fix: name a vitest file that exists here, by its path from the repository root.']);
  });

  it('refuses a proof where vitest ran a file nobody named (a.test.ts matched a.test.tsx)', () => {
    const report = { testResults: [file('a.test.ts', [test('one', 'passed')]), file('a.test.tsx', [test('two', 'passed')])] };
    expect(judgeProof('green', run(report, 0, ['./a.test.ts'])).lines).toEqual(['a.test.tsx ran, but the proof does not name it (vitest matched a named path inside its own). Fix: name every file by its full path from the repository root, and only the files the proof is about.']);
  });
});

describe('pnpm proof arguments', () => {
  it('takes red or green and vitest files only, and says what to name instead', () => {
    expect(proofArgs(['red', 'a.test.ts'])).toEqual({ kind: 'red', files: ['a.test.ts'] });
    expect(proofArgs(['red'])).toMatch(/^usage: pnpm proof red\|green <test files\.\.\.>/);
    expect(proofArgs(['green', 'features/bar/e2e/join.spec.ts'])).toBe('proof: features/bar/e2e/join.spec.ts is not a vitest test file (*.test.ts, *.test.tsx). Fix: name the vitest files the proof is about.');
  });
});

const FIXTURES: Record<string, string> = {
  'missing-to-throw.test.ts': "const kit = {};\ntest('refuses a stranger', () => { expect(() => kit.face()).toThrow('refused'); });\n",
  'missing-not-to-throw.test.ts': "const kit = {};\ntest('reads the face', () => { expect(() => kit.face()).not.toThrow(); });\n",
  'matcher.test.ts': "expect.extend({ toAccept: () => ({ pass: false, message: () => 'expected accepted, got refused' }) });\ntest('joins', () => { expect(1).toAccept(); });\n",
  'assertion.test.ts': "test('reads the face', () => { expect(undefined).toBe('Kampong Mala'); });\n",
};

describe('pnpm proof red over what vitest itself prints', () => {
  it('refuses a missing method under toThrow and under not.toThrow, and holds on a failed custom matcher and a failed expect', () => {
    const vitest = fileURLToPath(new URL('../../../node_modules/.bin/vitest', import.meta.url));
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'makan-proof-fixtures-')));
    try {
      for (const [name, body] of Object.entries(FIXTURES)) writeFileSync(join(dir, name), body);
      writeFileSync(join(dir, 'vitest.config.mjs'), "export default { test: { globals: true, include: ['*.test.ts'] } };\n");
      const json = join(dir, 'report.json');
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('VITEST') && key !== 'NODE_OPTIONS'));
      const ran = spawnSync(vitest, ['run', '--root', dir, '--config', join(dir, 'vitest.config.mjs'), '--reporter=json', `--outputFile.json=${json}`], { cwd: dir, env, encoding: 'utf8' });
      const report = JSON.parse(readFileSync(json, 'utf8')) as Report;
      const holds = (name: string): boolean => judgeProof('red', { files: [name], report: { testResults: report.testResults.filter((one) => one.name === join(dir, name)) }, root: dir, exited: ran.status }).holds;
      expect(Object.fromEntries(Object.keys(FIXTURES).map((name) => [name, holds(name)]))).toEqual({
        'missing-to-throw.test.ts': false,
        'missing-not-to-throw.test.ts': false,
        'matcher.test.ts': true,
        'assertion.test.ts': true,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
