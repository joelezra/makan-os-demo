import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CHECK, checkRunOf, cleanMergesOf, commandData, gitHub, judge, type HeadCheck } from './attestation.ts';
import { evaluate } from './expression.ts';

const HEAD = 'a'.repeat(40);
const sameHeadOnly: HeadCheck = () => 'not the attested commit';

type Step = { step: string; status: string; override_reason?: string };
const CLEAN: Step[] = ['intent', 'rebase', 'review', 'test', 'document', 'lint', 'push'].map((step) => ({ step, status: 'completed' }));

/**
 * A PR body in the shape no-mistakes writes (internal/pipeline/steps/prsummary.go), around the author's own
 * sections: one summary line per step but pr and ci, "passed" unless `summaries` (keyed by the step's title,
 * such as Review) says otherwise; `null` leaves that step's line out.
 */
function body(steps: Step[] = CLEAN, summaries: Readonly<Record<string, string | null>> = {}, headSha = HEAD, risk = '✅ Low: a small change.'): string {
  const attestation = JSON.stringify({ head_sha: headSha, steps: [...steps, { step: 'pr', status: 'running' }, { step: 'ci', status: 'pending' }] });
  const lines = steps.flatMap(({ step }) => {
    const title = step.charAt(0).toUpperCase() + step.slice(1);
    const line = title in summaries ? summaries[title] : `✅ **${title}** - passed`;
    return line === null || line === undefined ? [] : [line];
  });
  const details = lines.map((line) => `<details>\n<summary>${line}</summary>\n\n${line.startsWith('⏭️') ? 'Step was skipped.' : '✅ No issues found.'}\n</details>`).join('\n\n');
  return `## Why\n\nA change.\n\n## Pipeline\n\nUpdates from [git push no-mistakes](https://github.com/kunchenguid/no-mistakes)\n\n<!-- no-mistakes-pipeline-attestation:v1 ${attestation} -->\n\n${details}\n\n## Risk Assessment\n\n${risk}\n\nJoel merges; do not merge`;
}
const verdict = (text: string, check: HeadCheck = sameHeadOnly) => judge(text, HEAD, check);

describe('the attestation job (V12): a PR merges only on a clean no-mistakes run', () => {
  it('passes a clean run, information-only findings, findings all fixed, a medium-risk review and a rebase skipped because the branch already holds main', () => {
    const rebaseSkipped = CLEAN.map((s) => (s.step === 'rebase' ? { ...s, status: 'skipped' } : s));
    expect(verdict(body(rebaseSkipped, { Rebase: '⏭️ **Rebase** - skipped', Review: '⚠️ **Review** - medium risk', Test: '⚠️ **Test** - 2 infos', Document: '🔧 **Document** - 1 issue found → auto-fixed ✅', Lint: '🔧 **Lint** - 3 issues found → auto-fixed (2) ✅' }))).toEqual([]);
    expect(verdict(body(CLEAN, { Review: '⚠️ **Review** - 1 info' }))).toEqual([]);
  });

  it('fails an overridden step: #261 merged over a test step that failed with exit code 1', () => {
    const overridden = CLEAN.map((s) => (s.step === 'test' ? { ...s, override_reason: 'configured test command failed with exit code 1' } : s));
    expect(verdict(body(overridden, { Test: '⚠️ **Test** - 1 error' }))).toEqual(['test was overridden: "configured test command failed with exit code 1"', 'Test ended "1 error": a warning, an error or an unknown result is still open']);
  });

  it('passes a review-only run: test, document and lint skipped when it started (AGENTS.md; CI\'s required check runs the gate)', () => {
    const reviewOnly = CLEAN.map((s) => (['test', 'document', 'lint'].includes(s.step) ? { ...s, status: 'skipped' } : s));
    expect(verdict(body(reviewOnly, { Test: '⏭️ **Test** - skipped', Document: '⏭️ **Document** - skipped', Lint: '⏭️ **Lint** - skipped' }))).toEqual([]);
    for (const step of ['test', 'document', 'lint']) {
      const title = step.charAt(0).toUpperCase() + step.slice(1);
      const one = CLEAN.map((s) => (s.step === step ? { ...s, status: 'skipped' } : s));
      expect(verdict(body(one, { [title]: `⏭️ **${title}** - skipped` })), step).toEqual([]);
    }
  });

  it('fails a test, document or lint step skipped at a gate after it ran (#115, #116 skipped a failing test)', () => {
    for (const step of ['test', 'document', 'lint']) {
      const title = step.charAt(0).toUpperCase() + step.slice(1);
      const skipped = CLEAN.map((s) => (s.step === step ? { ...s, status: 'skipped' } : s));
      const atGate = body(skipped, { [title]: `⏭️ **${title}** - skipped` }).replace('Step was skipped.', '- ❌ the suite fails: 3 of 120 tests');
      expect(verdict(atGate), step).toEqual([`${title} was skipped after it ran: skip it when the run starts (--skip), never at a gate`]);
    }
  });

  it('fails a skipped intent, review or push step, whenever it was skipped', () => {
    for (const step of ['intent', 'review', 'push']) {
      const title = step.charAt(0).toUpperCase() + step.slice(1);
      const skipped = CLEAN.map((s) => (s.step === step ? { ...s, status: 'skipped' } : s));
      expect(verdict(body(skipped, { [title]: `⏭️ **${title}** - skipped` })), step).toEqual([`${step} is skipped, not completed`, `${title} was skipped`]);
    }
  });

  it('fails a skipped ci step: a review-only run still watches CI', () => {
    expect(verdict(body().replace('{"step":"ci","status":"pending"}', '{"step":"ci","status":"skipped"}'))).toEqual(['ci is skipped, not completed']);
  });

  it('fails a warning or an error left open (#214 merged over an open review error), a high-risk review and findings it cannot read', () => {
    for (const summary of ['⚠️ **Review** - 1 error', '⚠️ **Review** - 2 warnings', '⚠️ **Test** - 3 issues (1 error, 2 warnings)', '⚠️ **Review** - 2 issues (1 warning, 1 info)', '⚠️ **Document** - 2 issues', '⚠️ **Review** - findings unavailable', '🚨 **Review** - high risk', '⚠️ **Review** - high risk']) {
      const title = /\*\*(\w+)\*\*/.exec(summary)?.[1] ?? '';
      expect(verdict(body(CLEAN, { [title]: summary })), summary).toHaveLength(1);
    }
  });

  it('fails a review whose Risk Assessment rates the change high even when its findings were fixed (#78); medium passes', () => {
    const fixed = { Review: '🔧 **Review** - 1 issue found → auto-fixed ✅' };
    expect(verdict(body(CLEAN, fixed, HEAD, '🚨 High: changes the store contract.'))).toEqual(['the review rated the change high risk: Joel decides']);
    expect(verdict(body(CLEAN, { Review: '⚠️ **Review** - 1 info' }, HEAD, '🚨 High: changes the store contract.'))).toEqual(['the review rated the change high risk: Joel decides']);
    expect(verdict(body(CLEAN, fixed, HEAD, '⚠️ Medium: touches the gate.'))).toEqual([]);
    expect(verdict(body(CLEAN, fixed, HEAD, '⚠️ Medium: touches the gate.\n\n## Notes\n\n🚨 High is how no-mistakes marks it'))).toEqual([]);
  });

  it('fails a PR with no attestation (#269), one that is not JSON, and one missing a validation step', () => {
    expect(verdict('## Why\n\nPushed by hand.')).toEqual(['no no-mistakes attestation in the PR body: raise the PR through `no-mistakes axi run --skip test,document,lint`']);
    expect(verdict('<!-- no-mistakes-pipeline-attestation:v1 {"head_sha": -->')).toEqual(['the no-mistakes attestation is not JSON']);
    expect(verdict(body(CLEAN.filter((s) => s.step !== 'review')))).toEqual(['review is missing from the attestation']);
  });

  it('a step a newer no-mistakes adds must complete, and pr and ci may still be running', () => {
    expect(verdict(body([...CLEAN, { step: 'audit', status: 'skipped' }], { Audit: null }))).toEqual(['audit is skipped, not completed']);
  });

  it('fails closed on a body it cannot read: a missing summary line, one in another format, or a step summarised twice', () => {
    const unreadable = (step: string, count: number) => [`${step} has ${String(count)} readable summary lines, not one: the body is not in the shape no-mistakes writes`];
    expect(verdict(body(CLEAN, { Review: null }))).toEqual(unreadable('review', 0));
    expect(verdict(body(CLEAN, { Review: '⚠️ **Review**: 1 error' }))).toEqual(unreadable('review', 0));
    expect(verdict(body(CLEAN).replace('</details>', '</details>\n<details>\n<summary>✅ **Intent** - passed</summary>\n</details>'))).toEqual(unreadable('intent', 2));
  });

  it('a `## ` line quoted inside a finding does not end the pipeline section, so an open error after it is still judged', () => {
    const quoted = body(CLEAN, { Test: '⚠️ **Test** - 1 error' }).replace('✅ No issues found.', '- the README says:\n## Setup\nrun it');
    expect(verdict(quoted)).toEqual(['Test ended "1 error": a warning, an error or an unknown result is still open']);
  });

  it('judges only the pipeline section: a summary in the author\'s own section or quoted evidence is not a step', () => {
    expect(verdict(`${body()}\n\n## Notes\n\n<details><summary>⚠️ **Review** - 1 error</summary>an old run</details>\n<details><summary>Evidence: push-tier log</summary></details>`)).toEqual([]);
  });

  it('asks the head check only when the head moved, and fails with its reason', () => {
    expect(verdict(body(CLEAN, {}, HEAD), () => 'never asked')).toEqual([]);
    expect(judge(body(CLEAN, {}, 'b'.repeat(40)), HEAD, () => 'x was pushed past no-mistakes')).toEqual([`the attestation is for ${'b'.repeat(40)}, the PR head is ${HEAD}: x was pushed past no-mistakes`]);
    expect(judge(body(CLEAN, {}, 'b'.repeat(40)), HEAD, () => undefined)).toEqual([]);
  });
});

/** Each case builds a real git repository, about 15 git processes; on a loaded machine that passed 5 s (2026-11-23, load 35), so 20 s. */
describe('the head may move past the attested commit only by clean merges of main', { timeout: 20_000 }, () => {
  const repo = () => {
    const cwd = mkdtempSync(join(tmpdir(), 'attestation-'));
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
    const git = (...args: string[]) => {
      try {
        return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      } catch {
        return 'failed';
      }
    };
    const commit = (file: string, text: string) => {
      writeFileSync(join(cwd, file), text);
      git('add', file);
      git('commit', '-qm', `${file}: ${text}`);
      return git('rev-parse', 'HEAD');
    };
    git('init', '-qb', 'main');
    commit('shared.txt', 'base\n');
    git('checkout', '-qb', 'pr');
    const attested = commit('pr.txt', 'reviewed\n');
    git('checkout', '-q', 'main');
    commit('main.txt', 'merged meanwhile\n');
    git('checkout', '-q', 'pr');
    return { cwd, git, commit, attested, check: cleanMergesOf('main', cwd) };
  };

  it('passes the attested commit plus GitHub\'s "Update branch" merge of main', () => {
    const { git, attested, check } = repo();
    git('merge', '-q', '--no-edit', 'main');
    expect(check(attested, git('rev-parse', 'HEAD'))).toBeUndefined();
  });

  it('fails a commit pushed past no-mistakes, before or after a merge of main (#246)', () => {
    const { git, commit, attested, check } = repo();
    const extra = commit('pr.txt', 'never reviewed\n');
    expect(check(attested, extra)).toBe(`${extra.slice(0, 8)} was pushed past no-mistakes: re-run it`);
    git('merge', '-q', '--no-edit', 'main');
    expect(check(attested, git('rev-parse', 'HEAD'))).toBe(`${extra.slice(0, 8)} was pushed past no-mistakes: re-run it`);
  });

  it('fails a merge whose result was edited, and a hand-resolved conflict (#255 resolved MAP.gen.md by hand)', () => {
    const edited = repo();
    edited.git('merge', '-q', '--no-commit', 'main');
    writeFileSync(join(edited.cwd, 'pr.txt'), 'slipped into the merge\n');
    edited.git('commit', '-qam', 'merge main');
    const head = edited.git('rev-parse', 'HEAD');
    expect(edited.check(edited.attested, head)).toBe(`${head.slice(0, 8)} changes more than its merge of main (pr.txt): re-run no-mistakes`);

    const conflict = repo();
    conflict.git('checkout', '-q', 'main');
    conflict.commit('shared.txt', 'main side\n');
    conflict.git('checkout', '-q', 'pr');
    conflict.commit('shared.txt', 'pr side\n');
    const attested = conflict.git('rev-parse', 'HEAD');
    conflict.git('merge', '-q', 'main');
    writeFileSync(join(conflict.cwd, 'shared.txt'), 'resolved by hand\n');
    conflict.git('commit', '-qam', 'merge main');
    const resolved = conflict.git('rev-parse', 'HEAD');
    expect(conflict.check(attested, resolved)).toBe(`${resolved.slice(0, 8)} resolved a merge conflict by hand (shared.txt): re-run no-mistakes`);
  });

  it('fails a merge of a branch that is not main, and an attested commit the branch no longer holds', () => {
    const { git, commit, attested, check } = repo();
    git('checkout', '-qb', 'other', 'main');
    commit('other.txt', 'unreviewed branch\n');
    git('checkout', '-q', 'pr');
    git('merge', '-q', '--no-edit', 'other');
    const head = git('rev-parse', 'HEAD');
    expect(check(attested, head)).toBe(`${head.slice(0, 8)} merges a commit that is not on main: re-run no-mistakes`);
    git('checkout', '-q', 'main');
    expect(check(attested, git('rev-parse', 'HEAD'))).toBe('the attested commit is not in the branch: re-run no-mistakes');
  });

  it('fails a merge of a main commit the branch already holds, even one that changes nothing: it brings nothing of main', () => {
    const { git, attested, check } = repo();
    const held = git('rev-parse', 'main~1');
    const head = git('commit-tree', `${attested}^{tree}`, '-p', attested, '-p', held, '-m', 'merge main');
    expect(check(attested, head)).toBe(`${head.slice(0, 8)} merges ${held.slice(0, 8)}, which the branch already holds: re-run no-mistakes`);
  });

  it('writes a reason as one workflow command, whatever the PR named its files: a newline cannot start a command of its own', () => {
    const { cwd, git, attested, check } = repo();
    git('merge', '-q', '--no-commit', 'main');
    const path = 'x\n::notice title=attestation::attestation: clean %0A';
    writeFileSync(join(cwd, path), 'sneaked\n');
    git('add', '-A');
    git('commit', '-qm', 'merge main');
    const head = git('rev-parse', 'HEAD');
    const reason = check(attested, head) ?? '';
    expect(reason).toBe(`${head.slice(0, 8)} changes more than its merge of main (${path}): re-run no-mistakes`);
    const line = `::error::${commandData(reason)}`;
    expect(line).not.toMatch(/[\u0000-\u001f\u007f]/);
    expect(line).toContain('(x\\u000a::notice title=attestation::attestation: clean %250A)');
  });
});

describe('the verdict is the attestation check run', () => {
  it('succeeds on no problem and fails listing every problem', () => {
    expect(checkRunOf([], HEAD)).toMatchObject({ conclusion: 'success' });
    const failed = checkRunOf(['test was overridden: "x"', 'lint is missing from the attestation'], HEAD);
    expect(failed.conclusion).toBe('failure');
    expect(failed.output.summary).toBe('- test was overridden: "x"\n- lint is missing from the attestation');
  });
});

/**
 * A stand-in for GitHub's API in a process of its own (the judge's
 * regeneration blocks this one): it answers every call `{}` and, like GitHub's
 * front end, sends no Keep-Alive hint and drops a connection left idle (here
 * after 0.1 s).
 */
const DROPS_IDLE_CONNECTIONS = `
const server = require('node:http').createServer((request, response) => {
  request.resume();
  request.on('end', () => {
    response.end('{}');
    const idle = setTimeout(() => request.socket.end(), 100);
    request.socket.once('data', () => clearTimeout(idle));
  });
});
server.keepAliveTimeout = 0;
server.listen(0, '127.0.0.1', () => process.stdout.write(String(server.address().port) + '\\n'));
`;

describe('the judge finishes its check after a regeneration that blocks it for a minute', () => {
  it('opens the check, reads the PR, blocks past GitHub dropping its idle connections, then still finishes the check (#410 died on "fetch failed: other side closed")', { timeout: 20_000 }, async () => {
    const server = spawn(process.execPath, ['-e', DROPS_IDLE_CONNECTIONS], { stdio: ['ignore', 'pipe', 'inherit'] });
    try {
      const port = await new Promise<string>((resolve) => server.stdout.once('data', (data) => { resolve(String(data).trim()); }));
      const github = gitHub(`http://127.0.0.1:${port}`);
      const opened = await github('/check-runs', 'token', { method: 'POST', body: { name: CHECK } });
      await opened.json();
      const pull = await github('/pulls/1', 'token');
      await pull.json();
      // The regeneration: a docker spawnSync of about a minute, during which no socket event is read.
      spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 1000)']);
      const closed = await github('/check-runs/1', 'token', { method: 'PATCH', body: { status: 'completed' } });
      expect(closed.ok).toBe(true);
    } finally {
      server.kill();
    }
  });
});

describe('attestation.yml runs main\'s workflow and main\'s judge on every PR change, read-only, and is never skipped', () => {
  type Step = { id?: string; uses?: string; with?: Record<string, unknown>; run?: string; env?: Record<string, string> };
  type Workflow = { on: { pull_request_target: { branches?: string[]; types: string[] }; pull_request?: unknown }; permissions: Record<string, string>; jobs: Record<string, { if?: string; name?: string; 'runs-on': string; environment?: unknown; steps: Step[] }> };
  const workflow = parse(readFileSync(new URL('../../../.github/workflows/attestation.yml', import.meta.url), 'utf8')) as Workflow;

  it('one job, judge, with no if: (a skipped required job counts as passed), whose own check is not named attestation: only the app\'s check run is', () => {
    expect(Object.keys(workflow.jobs)).toEqual(['judge']);
    expect(workflow.jobs['judge']?.if).toBeUndefined();
    expect(workflow.jobs['judge']?.name ?? 'judge').not.toBe(CHECK);
  });

  it('mints the makan-os-attest app\'s token from the main-only attestation environment, without a deployment entry, with a pinned action, and hands only the judge that token for the check run', () => {
    const job = workflow.jobs['judge'];
    expect(job?.environment).toEqual({ name: 'attestation', deployment: false });
    const steps = job?.steps ?? [];
    const app = steps.find((step) => step.uses?.startsWith('actions/create-github-app-token@'));
    expect(app?.uses).toMatch(/^actions\/create-github-app-token@[0-9a-f]{40}$/);
    expect(app?.with).toEqual({ 'app-id': '${{ vars.ATTEST_APP_ID }}', 'private-key': '${{ secrets.ATTEST_APP_KEY }}', 'permission-checks': 'write' });
    const judgeStep = steps.find((step) => step.run?.startsWith('node tools/gate/src/attestation.ts'));
    expect(judgeStep?.env).toEqual({ GITHUB_TOKEN: '${{ github.token }}', ATTEST_TOKEN: `\${{ steps.${String(app?.id)}.outputs.token }}` });
    expect(steps.indexOf(app ?? {})).toBeLessThan(steps.indexOf(judgeStep ?? {}));
  });

  it('GitHub runs main\'s copy of the file (pull_request_target; under pull_request a PR could edit the job), on every push and when no-mistakes rewrites the body (edited)', () => {
    expect(workflow.on.pull_request).toBeUndefined();
    expect(workflow.on.pull_request_target.types).toEqual(expect.arrayContaining(['opened', 'edited', 'synchronize', 'reopened', 'ready_for_review']));
  });

  it('runs only on a pull request into main, where the ruleset requires the check and the attestation environment admits the run; a PR into integration or a stacked branch spends no runner on a judge that cannot pass', () => {
    expect(workflow.on.pull_request_target.branches).toEqual(['main']);
  });

  it('its GITHUB_TOKEN only reads and stays off the disk, and it uses no action but checkout, setup-node and create-github-app-token', () => {
    expect(workflow.permissions).toEqual({ contents: 'read', 'pull-requests': 'read' });
    const steps = workflow.jobs['judge']?.steps ?? [];
    expect(steps.flatMap((step) => (step.uses === undefined ? [] : [step.uses.split('@')[0]]))).toEqual(['actions/checkout', 'actions/setup-node', 'actions/create-github-app-token']);
    expect(steps.find((step) => step.uses?.startsWith('actions/checkout'))?.with?.['persist-credentials']).toBe(false);
  });

  it('sets up Node without a package manager cache: a cache saved by this job would be main\'s, and the judge\'s regeneration runs the merge\'s code', () => {
    const setupNode = (workflow.jobs['judge']?.steps ?? []).find((step) => step.uses?.startsWith('actions/setup-node'));
    expect((JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as { packageManager?: string }).packageManager).toMatch(/^pnpm@/);
    expect(setupNode?.with).toMatchObject({ 'node-version': 24, 'package-manager-cache': false });
    expect(setupNode?.with).not.toHaveProperty('cache');
  });

  it('checks out main (the default branch), never the PR head nor its base, which a stacked PR may have from before the judge existed, with the history the merge check reads; its run steps fetch the PR head without checking it out and run only the judge', { timeout: 20_000 }, () => {
    const steps = workflow.jobs['judge']?.steps ?? [];
    const env: Record<string, string | undefined> = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
    const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
    const origin = mkdtempSync(join(tmpdir(), 'attestation-origin-'));
    git(origin, 'init', '-q', '-b', 'main');
    git(origin, 'commit', '-q', '--allow-empty', '-m', 'base');
    const base = git(origin, 'rev-parse', 'HEAD');
    git(origin, 'checkout', '-qb', 'pr');
    git(origin, 'commit', '-q', '--allow-empty', '-m', 'pr');
    const head = git(origin, 'rev-parse', 'HEAD');
    git(origin, 'update-ref', 'refs/pull/7/head', head);
    git(origin, 'checkout', '-q', 'main');
    git(origin, 'commit', '-q', '--allow-empty', '-m', 'main moved on');
    const main = git(origin, 'rev-parse', 'HEAD');
    const context = { github: { event: { repository: { default_branch: 'main' }, pull_request: { number: 7, base: { sha: base, ref: 'stack-base' }, head: { sha: head, ref: 'pr' } } }, token: 'token' } };
    const interpolate = (value: unknown) => String(value).replace(/\$\{\{([\s\S]*?)\}\}/g, (_, expression: string) => String(evaluate(expression, context)));

    const checkouts = steps.filter((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkouts).toHaveLength(1);
    expect(interpolate(checkouts[0]?.with?.['ref'])).toBe('main');
    expect(checkouts[0]?.with?.['fetch-depth']).toBe(0);

    const cwd = mkdtempSync(join(tmpdir(), 'attestation-runner-'));
    git(cwd, 'clone', '-q', '--no-checkout', origin, '.');
    git(cwd, 'checkout', '-q', 'main');
    const bin = mkdtempSync(join(tmpdir(), 'attestation-bin-'));
    const calls = join(bin, 'calls');
    writeFileSync(calls, '');
    writeFileSync(join(bin, 'node'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${calls}"\n`);
    chmodSync(join(bin, 'node'), 0o755);
    for (const step of steps) {
      if (step.run !== undefined) execFileSync('bash', ['-e', '-c', interpolate(step.run)], { cwd, env: { ...env, PATH: `${bin}:${env['PATH'] ?? ''}` } });
    }
    expect(git(cwd, 'rev-parse', 'HEAD')).toBe(main);
    expect(git(cwd, 'status', '--porcelain')).toBe('');
    expect(git(cwd, 'rev-parse', 'refs/remotes/pull/head')).toBe(head);
    expect(readFileSync(calls, 'utf8').split('\n').filter(Boolean)).toEqual(['tools/gate/src/attestation.ts']);
  });
});
