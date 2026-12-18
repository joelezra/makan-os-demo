import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { evaluate } from './expression.ts';
import { culprits, decide, type Facts, type FixPr, type Issue, MAX_ATTEMPTS, planPr, tailOf } from './main-red.ts';

type Step = { id?: string; if?: string; uses?: string; run?: string; with?: Record<string, string>; env?: Record<string, string> };
type Job = { if?: string; 'runs-on'?: string; uses?: string; needs?: string; permissions?: Record<string, string>; concurrency?: { group: string; 'cancel-in-progress': boolean }; 'timeout-minutes'?: number; steps?: Step[]; with?: Record<string, string>; secrets?: Record<string, string> };
type Workflow = { on: Record<string, unknown>; permissions: Record<string, string>; jobs: Record<string, Job> };
const read = (name: string) => parse(readFileSync(new URL(`../../../.github/workflows/${name}`, import.meta.url), 'utf8')) as Workflow;
const alertFlow = read('main-red.yml');
const fixFlow = read('main-red-fix.yml');
const ci = read('ci.yml') as unknown as { name: string };

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-11-26T12:00:00Z');
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const red = { id: 7, branch: 'main', sha: 'bad0000000', conclusion: 'failure', url: 'https://run/7' } as const;
const facts = (over: Partial<Facts> = {}): Facts => ({
  run: red,
  checkFailed: true,
  failed: [{ name: 'gate unit', steps: ['Run pnpm run ci --job unit'], tail: 'FAIL adapters.test.ts\n##[error]Process completed with exit code 1.' }],
  range: { green: 'good000000', merges: [{ sha: 'bad0000000', subject: 'Merge pull request #281', author: 'joelezra', pr: { number: 281, title: 'Card terminal seam', author: 'joelezra' } }, { sha: 'mid0000000', subject: 'tidy', author: 'Joel' }] },
  issue: undefined,
  fixPrs: [],
  fixerReady: true,
  now: NOW,
  ...over,
});
const issue = (...posts: [string, number][]): Issue => ({ number: 42, posts: posts.map(([body, msAgo]) => ({ body, createdAt: at(msAgo) })) });
const attempt = (n: number) => `Fixer: attempt ${String(n)} <!-- main-red:attempt ${String(n)} -->`;
const outcome = (n: number) => `Fixer attempt ${String(n)} opened ... <!-- main-red:outcome ${String(n)} -->`;
const fixer = (f: Facts) => { const d = decide(f); return d.kind === 'report' ? d.fixer : d.kind; };

describe('main went red: one issue per branch while ci is red on main or live (GRD-05)', () => {
  it('a red run on main opens one labelled issue with the failed jobs, a log tail and the merges since green, and starts the fixer', () => {
    const decision = decide(facts());
    expect(decision).toMatchObject({ kind: 'report', issue: undefined, title: 'main is red', labelled: true, fixer: { kind: 'start', attempt: 1 } });
    if (decision.kind !== 'report') throw new Error('no report');
    expect(decision.body).toContain('ci failed on main at bad0000000: https://run/7');
    expect(decision.body).toContain('- `gate unit`: step `Run pnpm run ci --job unit`');
    expect(decision.body).toContain('FAIL adapters.test.ts');
    expect(decision.body).toContain('Since the last green run at good000000 (2 on the first-parent line)');
    expect(decision.body).toContain('| bad0000000 | #281 | Card terminal seam | @joelezra |');
    expect(decision.body).toContain('| mid0000000 | - | tidy | Joel |');
    expect(decision.body).toContain('<!-- main-red:attempt 1 -->');
  });

  it('a red run with the issue open comments on it; live gets its own unlabelled issue and no fixer', () => {
    expect(decide(facts({ issue: issue(['body', 2 * HOUR]) }))).toMatchObject({ kind: 'report', issue: 42 });
    expect(decide(facts({ run: { ...red, branch: 'live' } }))).toMatchObject({ kind: 'report', title: 'live is red', labelled: false, fixer: { kind: 'none' } });
  });

  it('a deploy that failed after a green check is reported, but is no clash for the fixer', () => {
    const decision = decide(facts({ checkFailed: false }));
    expect(decision).toMatchObject({ kind: 'report', fixer: { kind: 'none' } });
    if (decision.kind === 'report') expect(decision.body).toContain('`check` passed and a deploy after it failed');
  });

  it('the next green run closes the issue and names fix PRs left open; a green run with none open says nothing', () => {
    const green = { ...red, conclusion: 'success', sha: 'fine000000' } as const;
    const open: FixPr = { number: 300, state: 'OPEN', branch: 'main-red/42-1' };
    expect(decide(facts({ run: green, issue: issue(['body', HOUR]), fixPrs: [open, { number: 9, state: 'OPEN', branch: 'main-red/7-1' }] }))).toEqual({ kind: 'close', issue: 42, body: 'ci is green again on main at fine000000: https://run/7\n\nStill open, likely no longer needed: #300.' });
    expect(decide(facts({ run: green }))).toEqual({ kind: 'quiet' });
  });

  it('with no CLAUDE_CODE_OAUTH_TOKEN the issue says how to set it, and no fixer starts', () => {
    const decision = decide(facts({ fixerReady: false }));
    expect(decision).toMatchObject({ fixer: { kind: 'hold' } });
    if (decision.kind === 'report') expect(decision.body).toContain('CLAUDE_CODE_OAUTH_TOKEN secret is not set');
  });
});

describe('the fixer: one at a time per issue, at most three automatic attempts, then Joel', () => {
  it('waits while its fix PR is open or an attempt is still running', () => {
    expect(fixer(facts({ issue: issue([attempt(1), 3 * HOUR], [outcome(1), 2 * HOUR]), fixPrs: [{ number: 300, state: 'OPEN', branch: 'main-red/42-1' }] }))).toEqual({ kind: 'hold', why: 'waiting on #300, its fix for this issue' });
    expect(fixer(facts({ issue: issue([attempt(1), 10 * 60 * 1000]) }))).toEqual({ kind: 'hold', why: 'attempt 1 is still running' });
  });

  it('starts the next attempt once the last one reported, or when it outlived its timeout', () => {
    expect(fixer(facts({ issue: issue([attempt(1), 3 * HOUR], [outcome(1), 2 * HOUR]), fixPrs: [{ number: 300, state: 'MERGED', branch: 'main-red/42-1' }] }))).toEqual({ kind: 'start', attempt: 2 });
    expect(fixer(facts({ issue: issue([attempt(1), 2 * HOUR]) }))).toEqual({ kind: 'start', attempt: 2 });
  });

  it(`after ${String(MAX_ATTEMPTS)} attempts it says "needs Joel" instead of starting another`, () => {
    const used = issue([attempt(1), 9 * HOUR], [outcome(1), 8 * HOUR], [attempt(2), 7 * HOUR], [outcome(2), 6 * HOUR], [attempt(3), 5 * HOUR], [outcome(3), 4 * HOUR]);
    const decision = decide(facts({ issue: used }));
    expect(decision).toMatchObject({ fixer: { kind: 'hold', why: 'needs Joel: 3 automatic attempts used on this issue' } });
    if (decision.kind === 'report') expect(decision.body).not.toContain('main-red:attempt 4');
  });
});

describe('a fixer PR opens only for commits that build on main and leave workflows, deploys and secrets alone', () => {
  const ok = { issue: 42, attempt: '1', job: 'success', outcome: { kind: 'fix', culprit: '#281 (bad0000000)', title: 'Fix main after #281', body: 'what and why' }, onBase: true, commits: 1, paths: ['packages/station/src/runtime/adapters.test.ts'] } as const;

  it('opens a PR that links the issue and says Joel merges it past attestation', () => {
    const plan = planPr(ok);
    expect(plan).toMatchObject({ kind: 'open', title: 'Fix main after #281' });
    if (plan.kind === 'open') {
      expect(plan.body).toMatch(/^Refs #42 \(main is red\)\. Fixes the clash from #281/);
      expect(plan.body).toContain('`attestation` check fails: Joel reviews it and merges with `--admin`');
    }
  });

  it('refuses a failed job, no outcome, no change, commits off the base, and forbidden paths', () => {
    expect(planPr({ ...ok, job: 'failure' })).toMatchObject({ kind: 'refuse' });
    expect(planPr({ ...ok, outcome: undefined })).toMatchObject({ kind: 'refuse' });
    expect(planPr({ ...ok, outcome: { ...ok.outcome, kind: 'none' } })).toMatchObject({ kind: 'refuse' });
    expect(planPr({ ...ok, commits: 0 })).toMatchObject({ kind: 'refuse' });
    expect(planPr({ ...ok, onBase: false })).toMatchObject({ kind: 'refuse' });
    for (const path of ['.github/workflows/ci.yml', 'tools/deploy/deploy.sh', 'tools/ci-runner/runner.sh', 'docs/deploy.md', 'tools/gate/src/attestation.ts', 'tools/gate/src/main-red.ts', '.gitleaks.toml', '.no-mistakes.yaml', 'packages/cloud/.env', 'packages/cloud/.env.staging', '.npmrc']) {
      expect(planPr({ ...ok, paths: [...ok.paths, path] }), path).toMatchObject({ kind: 'refuse' });
    }
    expect(planPr({ ...ok, paths: ['packages/cloud/src/environment.ts'] })).toMatchObject({ kind: 'open' });
  });
});

describe('the failed jobs reported are the gate jobs, or `check` when it failed alone', () => {
  const job = (name: string, conclusion: string) => ({ id: 1, name, conclusion, steps: [] });
  it('drops the fan-in check when a gate job failed, and keeps it otherwise', () => {
    expect(culprits([job('gate static', 'success'), job('gate unit', 'failure'), job('gate browser', 'cancelled'), job('check', 'failure'), job('deploy-staging', 'skipped')]).map((j) => j.name)).toEqual(['gate unit']);
    expect(culprits([job('check', 'failure'), job('deploy-staging', 'skipped')]).map((j) => j.name)).toEqual(['check']);
    expect(culprits([job('check', 'success'), job('deploy-staging', 'failure')]).map((j) => j.name)).toEqual(['deploy-staging']);
  });
});

describe('the log tail is the failing step, not the cleanup after it', () => {
  it('ends at the last ##[error], without timestamps', () => {
    const log = ['2026-11-26T01:02:03.4567890Z ##[group]Run pnpm run ci', ...Array.from({ length: 50 }, (_, i) => `2026-11-26T01:02:03.4567890Z line ${String(i)}`), '2026-11-26T01:02:04.0000000Z ##[error]Process completed with exit code 1.', '2026-11-26T01:02:05.0000000Z Post job cleanup.'].join('\n');
    const tail = tailOf(log).split('\n');
    expect(tail).toHaveLength(40);
    expect(tail.at(-1)).toBe('##[error]Process completed with exit code 1.');
    expect(tail[0]).toBe('line 11');
  });
});

describe('the workflows: triggers, tokens and runners', () => {
  const runsOn = (job: Job, CHECK_RUNS_ON?: string) => evaluate(job['runs-on'] ?? '', { vars: { CHECK_RUNS_ON } });

  it('alert follows ci on pushes to main and live, skips a cancelled run, and holds only what it needs', () => {
    expect(alertFlow.on['workflow_run']).toEqual({ workflows: [ci.name], types: ['completed'], branches: ['main', 'live'] });
    const alert = alertFlow.jobs['alert'];
    if (alert === undefined) throw new Error('no alert job');
    for (const event of ['push', 'pull_request']) {
      for (const conclusion of ['success', 'failure', 'cancelled']) {
        const runs = Boolean(evaluate(alert.if ?? '', { github: { event: { workflow_run: { event, conclusion } } } }));
        expect(runs, `${event} ${conclusion}`).toBe(event === 'push' && conclusion !== 'cancelled');
      }
    }
    expect(alertFlow.permissions).toEqual({});
    expect(alert.permissions).toEqual({ issues: 'write', contents: 'read', actions: 'read', 'pull-requests': 'read' });
    expect(alert.concurrency?.['cancel-in-progress']).toBe(false);
    expect(alert.steps?.find((s) => s.id === 'alert')?.run).toBe('node tools/gate/src/main-red.ts alert');
  });

  it('the fixer is called only when alert said so, with the secret passed on', () => {
    expect(alertFlow.jobs['fix']).toMatchObject({ needs: 'alert', if: "needs.alert.outputs.fix == 'true'", uses: './.github/workflows/main-red-fix.yml', secrets: { CLAUDE_CODE_OAUTH_TOKEN: '${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}' } });
    expect(Object.keys(fixFlow.on).sort()).toEqual(['workflow_call', 'workflow_dispatch']);
  });

  it('Claude runs one at a time on Opus 5.5, from a pinned commit, with a read-only token, and skips with a notice when the secret is empty', () => {
    const fix = fixFlow.jobs['fix'];
    if (fix?.steps === undefined) throw new Error('no fix job');
    expect(fix.permissions).toEqual({ contents: 'read', issues: 'read', 'pull-requests': 'read', actions: 'read' });
    expect(fix.concurrency).toEqual({ group: 'main-red-fix', 'cancel-in-progress': false });
    expect(fix['timeout-minutes']).toBe(45);
    const claude = fix.steps.find((s) => s.id === 'claude');
    expect(claude?.uses).toMatch(/^anthropics\/claude-code-action@[0-9a-f]{40}$/);
    expect(claude?.with?.['claude_code_oauth_token']).toBe('${{ steps.ready.outputs.token }}');
    expect(claude?.with?.['github_token']).toBe('${{ github.token }}');
    expect(claude?.with?.['claude_args']).toContain('--model claude-opus-5-5');
    const ready = fix.steps[0];
    expect(ready?.id).toBe('ready');
    expect(ready?.run).toContain('::notice::CLAUDE_CODE_OAUTH_TOKEN is not set');
    expect(ready?.env?.['TOKEN']).toBe('${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}');
    for (const step of fix.steps.slice(1)) expect(step.if, step.uses ?? step.run).toMatch(/steps\.ready\.outputs\.ready == 'true'|steps\.claude\.outputs\.execution_file != ''/);
    expect(fixFlow.jobs['open-pr']?.if).toBe("always() && needs.fix.outputs.ready == 'true'");
  });

  it('every job runs on Ubicloud when CHECK_RUNS_ON names it, else on GitHub\'s runners, never the Mac', () => {
    const jobs = { alert: alertFlow.jobs['alert'], fix: fixFlow.jobs['fix'], 'open-pr': fixFlow.jobs['open-pr'] };
    const ubicloud = { alert: 'ubicloud-standard-2', fix: 'ubicloud-standard-8', 'open-pr': 'ubicloud-standard-2' };
    for (const [name, job] of Object.entries(jobs)) {
      if (job === undefined) throw new Error(`no ${name} job`);
      expect(runsOn(job, '"ubicloud-standard-8"'), name).toBe(ubicloud[name as keyof typeof ubicloud]);
      expect(runsOn(job, '["self-hosted", "linux", "ARM64", "makan"]'), name).toBe('ubuntu-latest');
      expect(runsOn(job), name).toBe('ubuntu-latest');
    }
  });

  it('the prompt the fixer is primed with is committed and read from main', () => {
    const prompt = fixFlow.jobs['fix']?.steps?.find((s) => s.id === 'prompt')?.run ?? '';
    expect(prompt).toContain('cat .github/main-red/PROMPT.md');
    const text = readFileSync(new URL('../../../.github/main-red/PROMPT.md', import.meta.url), 'utf8');
    for (const must of ['AGENTS.md', 'MAP.gen.md', 'git revert -m 1', 'pnpm run ci --job', 'Never touch live']) expect(text).toContain(must);
  });
});
