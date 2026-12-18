import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';

/**
 * "main is red" (.github/workflows/main-red.yml, main-red-fix.yml). Pull
 * requests merge without being up to date with main, so two that pass alone
 * can break main together. When a ci run on main or live fails, `alert` opens
 * one issue per branch (assigned to Joel, labelled `main-red` on main) or
 * comments on the one open, with the failing jobs and steps, a log tail and
 * the merges since the last green run; the next green run closes it. On main,
 * when the `check` job failed, it also starts the fixer: Claude, primed by
 * .github/main-red/PROMPT.md, finds the merge that broke main and commits a
 * fix or a revert, holding a read-only token. `open-pr` then checks those
 * commits and opens the one pull request for them, labelled `main-red-fix`.
 *
 * Everything that decides is a pure function of what the API returned
 * (`decide`, `report`, `planPr`), so main-red.test.ts drives it without
 * GitHub; the `gh` and `git` calls only gather facts and carry out the plan.
 */

export const LABEL = 'main-red';
export const FIX_LABEL = 'main-red-fix';
/** The first attempt and two more after a fix merged and main stayed red; then Joel. */
export const MAX_ATTEMPTS = 3;
/** The fix job times out at 45 minutes, so an attempt with no outcome after this is over. */
const ATTEMPT_LIVES_MS = 60 * 60 * 1000;
const TAIL_LINES = 40;
const TAIL_JOBS = 3;
const LINE_CHARS = 300;

export type Run = { readonly id: number; readonly branch: string; readonly sha: string; readonly conclusion: 'success' | 'failure'; readonly url: string };
export type FailedJob = { readonly name: string; readonly steps: readonly string[]; readonly tail: string };
export type Merge = { readonly sha: string; readonly subject: string; readonly author: string; readonly pr?: { readonly number: number; readonly title: string; readonly author: string } };
/** The commits on the branch's first-parent line since its last green ci run; `green` is undefined when there is none. */
export type Range = { readonly green: string | undefined; readonly merges: readonly Merge[] };
/** An issue's body and its comments, oldest first. */
export type Post = { readonly body: string; readonly createdAt: string };
export type Issue = { readonly number: number; readonly posts: readonly Post[] };
export type FixPr = { readonly number: number; readonly state: 'OPEN' | 'CLOSED' | 'MERGED'; readonly branch: string };

export type Facts = {
  readonly run: Run;
  /** False when `check` passed and only a deploy after it failed. */
  readonly checkFailed: boolean;
  readonly failed: readonly FailedJob[];
  readonly range: Range;
  readonly issue: Issue | undefined;
  readonly fixPrs: readonly FixPr[];
  /** CLAUDE_CODE_OAUTH_TOKEN is set. */
  readonly fixerReady: boolean;
  readonly now: number;
};

export type Fixer =
  | { readonly kind: 'start'; readonly attempt: number }
  | { readonly kind: 'hold'; readonly why: string }
  | { readonly kind: 'none' };

export type Decision =
  | { readonly kind: 'quiet' }
  | { readonly kind: 'close'; readonly issue: number; readonly body: string }
  | { readonly kind: 'report'; readonly issue: number | undefined; readonly title: string; readonly labelled: boolean; readonly body: string; readonly fixer: Fixer };

export const titleOf = (branch: string): string => `${branch} is red`;
export const fixBranch = (issue: number, attempt: string): string => `main-red/${String(issue)}-${attempt}`;
const attemptMark = (attempt: number): string => `<!-- main-red:attempt ${String(attempt)} -->`;
export const outcomeMark = (attempt: string): string => `<!-- main-red:outcome ${attempt} -->`;

const marks = (posts: readonly Post[], kind: 'attempt' | 'outcome'): Map<string, number> => {
  const found = new Map<string, number>();
  for (const post of posts) for (const [, n] of post.body.matchAll(new RegExp(`<!-- main-red:${kind} (\\w+) -->`, 'g'))) if (n !== undefined) found.set(n, Date.parse(post.createdAt));
  return found;
};

/** Whether this red run starts the fixer, and why not when it does not. */
export function fixerFor(facts: Facts): Fixer {
  if (facts.run.branch !== 'main' || !facts.checkFailed) return { kind: 'none' };
  if (!facts.fixerReady) return { kind: 'hold', why: 'not configured: the CLAUDE_CODE_OAUTH_TOKEN secret is not set (`claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN`)' };
  if (facts.issue === undefined) return { kind: 'start', attempt: 1 };
  const { number, posts } = facts.issue;
  const open = facts.fixPrs.find((pr) => pr.state === 'OPEN' && pr.branch.startsWith(fixBranch(number, '')));
  if (open !== undefined) return { kind: 'hold', why: `waiting on #${String(open.number)}, its fix for this issue` };
  const attempts = marks(posts, 'attempt');
  const outcomes = marks(posts, 'outcome');
  const running = [...attempts].find(([n, at]) => !outcomes.has(n) && facts.now - at < ATTEMPT_LIVES_MS);
  if (running !== undefined) return { kind: 'hold', why: `attempt ${running[0]} is still running` };
  if (attempts.size >= MAX_ATTEMPTS) return { kind: 'hold', why: `needs Joel: ${String(attempts.size)} automatic attempts used on this issue` };
  return { kind: 'start', attempt: attempts.size + 1 };
}

export function decide(facts: Facts): Decision {
  const { run, issue } = facts;
  if (run.conclusion === 'success') {
    if (issue === undefined) return { kind: 'quiet' };
    const left = facts.fixPrs.filter((pr) => pr.state === 'OPEN' && pr.branch.startsWith(fixBranch(issue.number, '')));
    const note = left.length === 0 ? '' : `\n\nStill open, likely no longer needed: ${left.map((pr) => `#${String(pr.number)}`).join(', ')}.`;
    return { kind: 'close', issue: issue.number, body: `ci is green again on ${run.branch} at ${run.sha}: ${run.url}${note}` };
  }
  const fixer = fixerFor(facts);
  return { kind: 'report', issue: issue?.number, title: titleOf(run.branch), labelled: run.branch === 'main', body: report(facts, fixer), fixer };
}

export type Job = { readonly id: number; readonly name: string; readonly conclusion: string | null; readonly steps: readonly { readonly name: string; readonly conclusion: string | null }[] };

/** The failed jobs worth a log tail: `check` only fans in the gate jobs, so it counts only when it failed alone. */
export function culprits(jobs: readonly Job[]): readonly Job[] {
  const failed = jobs.filter((job) => job.conclusion === 'failure');
  const others = failed.filter((job) => job.name !== 'check');
  return others.length > 0 ? others : failed;
}

const clip = (line: string): string => (line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}...` : line);

/**
 * The end of a job's log: the lines up to its last `##[error]` (the failing
 * step's own output, before the post-job cleanup steps), without the
 * timestamps GitHub prefixes.
 */
export function tailOf(log: string): string {
  const lines = log.split('\n').map((line) => line.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').trimEnd());
  const error = lines.findLastIndex((line) => line.includes('##[error]'));
  const end = error === -1 ? lines.length : error + 1;
  return lines.slice(Math.max(0, end - TAIL_LINES), end).map(clip).join('\n');
}

const fence = (text: string): string => {
  const ticks = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([run]) => run.length + 1)));
  return `${ticks}\n${text}\n${ticks}`;
};

export function report(facts: Facts, fixer: Fixer): string {
  const { run, failed, range } = facts;
  const short = (sha: string) => sha.slice(0, 10);
  const jobs = failed.length === 0 ? ['- (no failed job reported; open the run)'] : failed.map((job) => `- \`${job.name}\`${job.steps.length === 0 ? '' : `: step ${job.steps.map((s) => `\`${s}\``).join(', ')}`}`);
  const tails = failed.slice(0, TAIL_JOBS).map((job) => `<details><summary>Log tail: ${job.name}</summary>\n\n${fence(job.tail)}\n\n</details>`);
  const merges = range.merges.map((m) => (m.pr === undefined ? `| ${short(m.sha)} | - | ${m.subject} | ${m.author} |` : `| ${short(m.sha)} | #${String(m.pr.number)} | ${m.pr.title} | @${m.pr.author} |`));
  const since = range.green === undefined
    ? 'No green ci run on this branch was found, so the range is unknown.'
    : [`Since the last green run at ${short(range.green)} (${String(merges.length)} on the first-parent line):`, '', '| Commit | PR | Title | Author |', '|---|---|---|---|', ...merges].join('\n');
  const fixLine = fixer.kind === 'start'
    ? `Fixer: attempt ${String(fixer.attempt)} of ${String(MAX_ATTEMPTS)} starting (.github/workflows/main-red-fix.yml). ${attemptMark(fixer.attempt)}`
    : fixer.kind === 'hold' ? `Fixer: not started, ${fixer.why}.` : facts.checkFailed ? '' : 'Fixer: not started, `check` passed and a deploy after it failed, which is not a merge clash.';
  return [`ci failed on ${run.branch} at ${run.sha}: ${run.url}`, '', 'Failed:', ...jobs, '', ...tails, '', since, '', fixLine].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** What the fixer job hands back (its --json-schema in main-red-fix.yml). */
export type Outcome = { readonly kind: 'fix' | 'revert' | 'none'; readonly culprit: string; readonly title: string; readonly body: string };

/** Paths a fixer commit never touches: workflows, deploys, the CI runner, the gate's own judges and secrets. */
const FORBIDDEN = [/^\.github\//, /^tools\/deploy\//, /^tools\/ci-runner\//, /^docs\/deploy\.md$/, /^tools\/gate\/src\/(attestation|secrets|personal-data|main-red)/, /^\.gitleaks\.toml$/, /^\.no-mistakes\.yaml$/, /(^|\/)\.env(\.|$)/, /(^|\/)\.npmrc$/];

export type PrPlan = { readonly kind: 'open'; readonly title: string; readonly body: string } | { readonly kind: 'refuse'; readonly why: string };

/** Whether the fixer's commits become a pull request, from its outcome, the files they change and the fix job's result. */
export function planPr(input: { readonly issue: number; readonly attempt: string; readonly job: string; readonly outcome: Outcome | undefined; readonly onBase: boolean; readonly commits: number; readonly paths: readonly string[] }): PrPlan {
  const { issue, outcome, commits, paths } = input;
  if (input.job !== 'success') return { kind: 'refuse', why: `the fix job ended ${input.job}, so nothing it made is opened` };
  if (outcome === undefined) return { kind: 'refuse', why: 'the fixer returned no outcome' };
  if (outcome.kind === 'none' || commits === 0) return { kind: 'refuse', why: `the fixer made no change: ${outcome.body || outcome.title}` };
  if (!input.onBase) return { kind: 'refuse', why: 'the fixer\'s commits do not build on the main it started from' };
  const forbidden = paths.filter((path) => FORBIDDEN.some((rule) => rule.test(path)));
  if (forbidden.length > 0) return { kind: 'refuse', why: `the fixer's commits touch paths it must leave alone (${forbidden.join(', ')})` };
  const body = [
    `Refs #${String(issue)} (main is red). ${outcome.kind === 'revert' ? 'Reverts' : 'Fixes the clash from'} ${outcome.culprit}.`,
    '',
    outcome.body,
    '',
    '---',
    `Opened by the main-red fixer (attempt ${input.attempt}, .github/workflows/main-red-fix.yml). It has no no-mistakes attestation, so the \`attestation\` check fails: Joel reviews it and merges with \`--admin\`. ci ran by workflow_dispatch, since a pull request opened by the Actions token starts no workflow.`,
  ].join('\n');
  return { kind: 'open', title: outcome.title, body };
}

/* The rest runs in the jobs: `node tools/gate/src/main-red.ts alert|open-pr`. */

const gh = (...args: string[]): string => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const ghJson = (...args: string[]): unknown => JSON.parse(gh(...args));
const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim();

function openIssue(repo: string, branch: string): Issue | undefined {
  const found = (ghJson('issue', 'list', '-R', repo, '--state', 'open', '--limit', '100', '--json', 'number,title') as { number: number; title: string }[]).find((i) => i.title === titleOf(branch));
  if (found === undefined) return undefined;
  const view = ghJson('issue', 'view', String(found.number), '-R', repo, '--json', 'body,createdAt,comments') as { body: string; createdAt: string; comments: Post[] };
  return { number: found.number, posts: [{ body: view.body, createdAt: view.createdAt }, ...view.comments] };
}

function rangeOf(repo: string, branch: string, sha: string): Range | 'stale' {
  const green = gh('api', `repos/${repo}/actions/workflows/ci.yml/runs?branch=${branch}&event=push&status=success&per_page=1`, '--jq', '.workflow_runs[0].head_sha // empty').trim();
  if (green === '') return { green: undefined, merges: [] };
  type Commit = { sha: string; parents: { sha: string }[]; commit: { message: string; author: { name: string } }; author: { login: string } | null };
  const compare = ghJson('api', `repos/${repo}/compare/${green}...${sha}`) as { status: string; commits: Commit[] };
  // A newer commit already went green: this run is about the past.
  if (compare.status === 'behind' || compare.status === 'identical') return 'stale';
  const bySha = new Map(compare.commits.map((c) => [c.sha, c]));
  const merges: Merge[] = [];
  for (let at = bySha.get(sha); at !== undefined; at = bySha.get(at.parents[0]?.sha ?? '')) {
    const pulls = ghJson('api', `repos/${repo}/commits/${at.sha}/pulls`) as { number: number; title: string; merged_at: string | null; user: { login: string } }[];
    const pr = pulls.find((p) => p.merged_at !== null);
    merges.push({ sha: at.sha, subject: at.commit.message.split('\n')[0] ?? '', author: at.author?.login ?? at.commit.author.name, ...(pr === undefined ? {} : { pr: { number: pr.number, title: pr.title, author: pr.user.login } }) });
  }
  return { green, merges };
}

function output(env: NodeJS.ProcessEnv, values: Record<string, string>): void {
  const file = env['GITHUB_OUTPUT'];
  if (file !== undefined) appendFileSync(file, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(''));
}

function alert(env: NodeJS.ProcessEnv): number {
  const repo = env['GH_REPO'] ?? '';
  const run: Run = { id: Number(env['RUN_ID']), branch: env['BRANCH'] ?? '', sha: env['SHA'] ?? '', conclusion: env['CONCLUSION'] === 'success' ? 'success' : 'failure', url: env['RUN_URL'] ?? '' };
  const issue = openIssue(repo, run.branch);
  const jobs = run.conclusion === 'failure' ? (ghJson('api', `repos/${repo}/actions/runs/${String(run.id)}/jobs?per_page=100`) as { jobs: Job[] }).jobs : [];
  const range = run.conclusion === 'failure' ? rangeOf(repo, run.branch, run.sha) : { green: undefined, merges: [] };
  if (range === 'stale') {
    process.stdout.write(`main-red: ${run.sha} is behind ${run.branch}'s last green run; nothing to say\n`);
    return 0;
  }
  const failed = culprits(jobs).map((job, i) => ({
    name: job.name,
    steps: job.steps.filter((s) => s.conclusion === 'failure').map((s) => s.name),
    tail: i < TAIL_JOBS ? tailOf(gh('api', `repos/${repo}/actions/jobs/${String(job.id)}/logs`)) : '',
  }));
  const fixPrs = (ghJson('pr', 'list', '-R', repo, '--state', 'all', '--label', FIX_LABEL, '--limit', '100', '--json', 'number,state,headRefName') as { number: number; state: FixPr['state']; headRefName: string }[]).map((pr) => ({ number: pr.number, state: pr.state, branch: pr.headRefName }));
  const checkFailed = jobs.some((job) => job.name === 'check' && job.conclusion !== 'success');
  const decision = decide({ run, checkFailed, failed, range, issue, fixPrs, fixerReady: env['FIXER_READY'] === 'true', now: Date.now() });
  if (decision.kind === 'quiet') return 0;
  if (decision.kind === 'close') {
    gh('issue', 'close', String(decision.issue), '-R', repo, '--comment', decision.body);
    return 0;
  }
  let number = decision.issue;
  if (number === undefined) {
    if (decision.labelled) gh('label', 'create', LABEL, '-R', repo, '--color', 'B60205', '--description', 'main is red: a ci run on main failed', '--force');
    const url = gh('issue', 'create', '-R', repo, '--title', decision.title, '--assignee', 'joelezra', ...(decision.labelled ? ['--label', LABEL] : []), '--body', decision.body).trim();
    number = Number(url.split('/').pop());
  } else {
    gh('issue', 'comment', String(number), '-R', repo, '--body', decision.body);
  }
  if (decision.fixer.kind === 'hold') process.stdout.write(`::notice::main-red fixer not started: ${decision.fixer.why}\n`);
  if (decision.fixer.kind === 'start') output(env, { fix: 'true', issue: String(number), attempt: String(decision.fixer.attempt) });
  return 0;
}

function openPr(env: NodeJS.ProcessEnv): number {
  try {
    return openPrOrThrow(env);
  } catch (error) {
    // Report the attempt over even when opening failed, so the next red run is not held waiting on it.
    const why = (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? '';
    gh('issue', 'comment', env['ISSUE'] ?? '', '-R', env['GH_REPO'] ?? '', '--body', `Fixer attempt ${env['ATTEMPT'] ?? ''} failed to open its pull request: ${why}\n\n${outcomeMark(env['ATTEMPT'] ?? '')}`);
    throw error;
  }
}

function openPrOrThrow(env: NodeJS.ProcessEnv): number {
  const repo = env['GH_REPO'] ?? '';
  const issue = Number(env['ISSUE']);
  const attempt = env['ATTEMPT'] ?? '';
  const base = env['BASE'] ?? '';
  const bundle = env['BUNDLE'] ?? '';
  let outcome: Outcome | undefined;
  try {
    outcome = env['OUTCOME'] ? (JSON.parse(env['OUTCOME']) as Outcome) : undefined;
  } catch {
    outcome = undefined;
  }
  let commits = 0;
  let paths: string[] = [];
  let onBase = false;
  if (base !== '' && existsSync(bundle)) {
    git('fetch', '--no-tags', bundle, '+HEAD:refs/heads/main-red-fix');
    onBase = spawnSync('git', ['merge-base', '--is-ancestor', base, 'main-red-fix']).status === 0;
    commits = Number(git('rev-list', '--count', `${base}..main-red-fix`));
    paths = git('diff', '--name-only', base, 'main-red-fix').split('\n').filter(Boolean);
  }
  const plan = planPr({ issue, attempt, job: env['FIX_RESULT'] ?? '', outcome, onBase, commits, paths });
  const runUrl = `${env['GITHUB_SERVER_URL'] ?? ''}/${repo}/actions/runs/${env['GITHUB_RUN_ID'] ?? ''}`;
  if (plan.kind === 'refuse') {
    const last = Number(attempt) >= MAX_ATTEMPTS ? ` That was the last automatic attempt: needs Joel.` : ' The next red run on main starts another attempt.';
    gh('issue', 'comment', String(issue), '-R', repo, '--body', `Fixer attempt ${attempt} opened no pull request: ${plan.why}.${last} ${runUrl}\n\n${outcomeMark(attempt)}`);
    return 0;
  }
  const branch = fixBranch(issue, attempt);
  git('push', 'origin', `main-red-fix:refs/heads/${branch}`);
  gh('label', 'create', FIX_LABEL, '-R', repo, '--color', '0E8A16', '--description', 'A fix or revert opened by the main-red fixer', '--force');
  const url = gh('pr', 'create', '-R', repo, '--base', 'main', '--head', branch, '--label', FIX_LABEL, '--title', plan.title, '--body', plan.body).trim();
  gh('workflow', 'run', 'ci.yml', '-R', repo, '--ref', branch);
  gh('issue', 'comment', String(issue), '-R', repo, '--body', `Fixer attempt ${attempt} opened ${url} (${outcome?.kind ?? 'fix'} of ${outcome?.culprit ?? '?'}). ${runUrl}\n\n${outcomeMark(attempt)}`);
  return 0;
}

if (import.meta.main) {
  const command = process.argv[2];
  process.exit(command === 'alert' ? alert(process.env) : command === 'open-pr' ? openPr(process.env) : 2);
}
