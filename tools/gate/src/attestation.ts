import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { GENERATOR, isDerived, regenerateIn, type Regenerate } from './derived.ts';

/**
 * The `attestation` check (the judge job in .github/workflows/attestation.yml
 * posts it as the makan-os-attest app, see main): a pull request merges only
 * when the no-mistakes run that raised it ended clean. It reads the
 * attestation no-mistakes writes into the PR body
 * (`<!-- no-mistakes-pipeline-attestation:v1 {...} -->`) and the step summary
 * lines under it, and fails on anything an agent could have waved through
 * itself: an override, a skipped intent, review, push or ci step (test,
 * document and lint may be skipped before they start: this repository runs
 * no-mistakes review-only, AGENTS.md, and CI's required `check` runs the gate),
 * a step skipped at a gate after it ran, a finding still open as a warning or an
 * error, a high risk rating (on the review's summary line, or a `🚨 High` line
 * in the `## Risk Assessment` section no-mistakes writes, where the rating
 * lands when the review had findings), or an attestation of another commit. Joel alone merges past it (the
 * ruleset's bypass), so a judgment the pipeline could not settle reaches him
 * instead of being approved by the agent it judged.
 *
 * Why: six PRs merged over a failing test step (#231, #242, #256, #257, #259,
 * #261: `override_reason` "configured test command failed"), #214 merged with
 * a review error still open, #269 carried no attestation at all; nothing
 * stopped any of them.
 *
 * It is a guardrail, not a signature: an agent can hand-edit the body. The
 * job is triggered by pull_request_target, so GitHub runs main's workflow, and
 * the workflow checks out main's copy of this file: a PR can loosen neither.
 */

const MARKER = '<!-- no-mistakes-pipeline-attestation:v1 ';
const CLOSE = ' -->';

type AttestedStep = { readonly step: string; readonly status: string; readonly override_reason?: string };
type Attestation = { readonly head_sha: string; readonly steps: readonly AttestedStep[] };

/**
 * The statuses a step may have and still pass. A validation step must have
 * completed. `rebase` is `skipped` when the branch already holds the base
 * (no-mistakes' shouldSkipRebase), which is the good case. `test`, `document`
 * and `lint` are `skipped` in a review-only run (`no-mistakes axi run --skip
 * test,document,lint`, AGENTS.md): CI's required `check` runs the gate they
 * repeated, at 67 of 118 agent-hours in November 2026. `pr` and `ci` are still
 * running when the body is written; `ci` is never skipped, so the run still
 * watches CI and fixes what it finds. A step this list does not name must have
 * completed, so a step a newer no-mistakes adds is held to the strict rule
 * until named here.
 */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  rebase: ['completed', 'skipped'],
  test: ['completed', 'skipped'],
  document: ['completed', 'skipped'],
  lint: ['completed', 'skipped'],
  pr: ['completed', 'running', 'pending'],
  ci: ['completed', 'running', 'pending'],
};
const REQUIRED = ['intent', 'review', 'test', 'document', 'lint', 'push'] as const;
/**
 * The steps a review-only run skips. Each passes only when it was skipped
 * before it ran: no-mistakes then writes just `Step was skipped.` under its
 * summary (prsummary.go buildStepDetails); a step skipped at a gate shows
 * what it found (#115, #116 skipped a failing test).
 */
const REVIEW_ONLY_SKIPS: ReadonlySet<string> = new Set(['Test', 'Document', 'Lint']);
const PLANNED_SKIP = 'Step was skipped.';
/** The steps no-mistakes writes a `<summary>` line for (pr and ci are still running when it writes the body). */
const SUMMARISED: ReadonlySet<string> = new Set([...REQUIRED, 'rebase']);

/**
 * A section: from `after` to the first `## ` heading that sits outside every
 * `<details>` block (a finding quoted inside one may hold a `## ` line of its
 * own), or to the end.
 */
function section(after: string): string {
  let depth = 0;
  const lines = after.split('\n');
  for (const [i, line] of lines.entries()) {
    if (depth === 0 && line.startsWith('## ')) return lines.slice(0, i).join('\n');
    depth += (line.match(/<details>/g) ?? []).length - (line.match(/<\/details>/g) ?? []).length;
  }
  return after;
}

/**
 * A step's summary line passes when it passed (✅), when every finding was
 * fixed (🔧 ... ✅), when what is left is information only (`N info(s)`, or a
 * review with no finding that rated the change low or medium risk), when
 * rebase skipped, or when a review-only step was skipped before it ran.
 * Everything else fails: a warning or an error left open, `findings
 * unavailable`, a high risk rating, any other skip.
 */
function summaryProblem(icon: string, step: string, text: string, block: string): string | undefined {
  if (icon === '✅') return undefined;
  if (icon === '🔧' && text.endsWith('✅')) return undefined;
  if (icon === '⏭️' && step === 'Rebase') return undefined;
  if (icon === '⏭️' && REVIEW_ONLY_SKIPS.has(step)) return block.trim() === PLANNED_SKIP ? undefined : `${step} was skipped after it ran: skip it when the run starts (--skip), never at a gate`;
  if (icon === '⚠️' && (/^\d+ infos?$/.test(text) || /^(low|medium) risk$/.test(text))) return undefined;
  if (icon === '⏭️') return `${step} was skipped`;
  return `${step} ended "${text}": a warning, an error or an unknown result is still open`;
}

/** Whether a `🚨 High` line sits in any top-level `## Risk Assessment` section. */
function ratedHigh(body: string): boolean {
  let depth = 0;
  const lines = body.split('\n');
  for (const [i, line] of lines.entries()) {
    if (depth === 0 && line.trimEnd() === '## Risk Assessment' && section(lines.slice(i + 1).join('\n')).split('\n').some((risk) => risk.trimStart().startsWith('🚨 High'))) return true;
    depth += (line.match(/<details>/g) ?? []).length - (line.match(/<\/details>/g) ?? []).length;
  }
  return false;
}

function attestationOf(body: string): { readonly attestation?: Attestation; readonly at: number; readonly problem?: string } {
  const at = body.indexOf(MARKER);
  if (at < 0) return { at, problem: 'no no-mistakes attestation in the PR body: raise the PR through `no-mistakes axi run --skip test,document,lint`' };
  const start = at + MARKER.length;
  const end = body.indexOf(CLOSE, start);
  if (end < 0) return { at, problem: 'the no-mistakes attestation is not closed' };
  try {
    const parsed = JSON.parse(body.slice(start, end)) as Partial<Attestation>;
    if (typeof parsed.head_sha !== 'string' || !Array.isArray(parsed.steps)) return { at, problem: 'the no-mistakes attestation has no head_sha or steps' };
    return { at, attestation: parsed as Attestation };
  } catch {
    return { at, problem: 'the no-mistakes attestation is not JSON' };
  }
}

/**
 * Why the PR head is not the attested commit plus only clean merges of the
 * base branch, or undefined when it is. The ruleset makes a PR merge up to
 * date with main, so GitHub's "Update branch" (or a hand `git merge
 * origin/main`) adds a merge commit no-mistakes never saw; that one is fine
 * when git's own merge of its two parents gives exactly its tree. It is also
 * fine when it differs from git's merge only in derived files (derived.ts),
 * each still a plain file, and each of those, and each one git left
 * conflicted, is byte for byte what main's generator writes from the merge
 * (a conflict in MAP.gen.md resolved by `pnpm features gen`). A commit with
 * changes of its own, or a merge whose result was edited anywhere else, is not.
 */
export type HeadCheck = (attested: string, head: string) => string | undefined;

/** Every reason this PR body may not merge at `headSha`; empty when it may. */
export function judge(body: string, headSha: string, headCheck: HeadCheck): readonly string[] {
  const { attestation, at, problem } = attestationOf(body);
  if (attestation === undefined) return [problem ?? 'no attestation'];
  const problems: string[] = [];
  if (attestation.head_sha !== headSha) {
    const moved = headCheck(attestation.head_sha, headSha);
    if (moved !== undefined) problems.push(`the attestation is for ${attestation.head_sha}, the PR head is ${headSha}: ${moved}`);
  }
  for (const { step, status, override_reason } of attestation.steps) {
    if (override_reason !== undefined) problems.push(`${step} was overridden: "${override_reason}"`);
    if (!(ALLOWED[step] ?? ['completed']).includes(status)) problems.push(`${step} is ${status}, not completed`);
  }
  for (const step of REQUIRED) if (!attestation.steps.some((s) => s.step === step)) problems.push(`${step} is missing from the attestation`);
  // One summary line per step no-mistakes renders, so a body it cannot read fails rather than passing on zero matches.
  // Each line's block, up to its `</details>`, is read ahead without being consumed, so every summary line is still matched.
  const summaries = new Map<string, string[]>();
  for (const match of section(body.slice(at)).matchAll(/<summary>(\S+) \*\*([A-Za-z ]+)\*\* - (.*?)<\/summary>(?=([\s\S]*?)(?:<\/details>|$))/g)) {
    const step = (match[2] ?? '').toLowerCase();
    summaries.set(step, [...(summaries.get(step) ?? []), match[0]]);
    const found = summaryProblem(match[1] ?? '', match[2] ?? '', (match[3] ?? '').trim(), match[4] ?? '');
    if (found !== undefined) problems.push(found);
  }
  for (const { step } of attestation.steps) {
    if (!SUMMARISED.has(step)) continue;
    const count = summaries.get(step)?.length ?? 0;
    if (count !== 1) problems.push(`${step} has ${String(count)} readable summary lines, not one: the body is not in the shape no-mistakes writes`);
  }
  if (ratedHigh(body)) problems.push('the review rated the change high risk: Joel decides');
  return problems;
}

/**
 * The HeadCheck over a git clone that holds both commits, `base` (a ref such
 * as origin/main) and `main`, the default branch: a merge regenerates derived
 * files only with the generator of the main commit it merged, and only when
 * that commit's GENERATOR is `main`'s own (an older main commit, perhaps one
 * the branch already holds, may carry a generator main has since changed). A
 * merge of a commit the branch already holds brings nothing and fails.
 */
export function cleanMergesOf(base: string, cwd: string, { main = base, regenerate = regenerateIn(cwd) }: { readonly main?: string; readonly regenerate?: Regenerate } = {}): HeadCheck {
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const ancestor = (older: string, newer: string) => {
    try {
      git('merge-base', '--is-ancestor', older, newer);
      return true;
    } catch {
      return false;
    }
  };
  const generatorOf = (ref: string) => {
    try {
      return git('rev-parse', '--verify', `${ref}:${GENERATOR}`);
    } catch {
      return `no ${GENERATOR} in ${ref}`;
    }
  };
  type Regeneration = { readonly commit: string; readonly generator: string; readonly expected: ReadonlyMap<string, Buffer> };
  /** Why the merge `commit` of `second` into `first` is neither git's merge nor git's merge with derived files regenerated; else the files to regenerate. */
  const mergeOf = (commit: string, first: string, second: string): string | Regeneration | undefined => {
    const short = commit.slice(0, 8);
    const remerged = spawnSync('git', ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', first, second], { cwd, encoding: 'utf8' });
    if (remerged.status !== 0 && remerged.status !== 1) return `git could not merge ${short}'s parents again: re-run no-mistakes`;
    const [merged = '', ...conflicts] = remerged.stdout.split('\0').filter((part) => part !== '');
    const tree = git('rev-parse', `${commit}^{tree}`);
    if (conflicts.length === 0 && merged === tree) return undefined;
    const byHand = conflicts.filter((path) => !isDerived(path));
    if (byHand.length > 0) return `${short} resolved a merge conflict by hand (${byHand.join(', ')}): re-run no-mistakes`;
    const rows = git('diff-tree', '-r', '-z', '--no-renames', '--raw', merged, tree).split('\0').filter((part) => part !== '');
    const paths = new Set(conflicts);
    for (let i = 0; i < rows.length; i += 2) {
      const [modeBefore, modeAfter, , , status] = (rows[i] ?? '').replace(/^:/, '').split(' ');
      const path = rows[i + 1] ?? '';
      if (!isDerived(path)) return `${short} changes more than its merge of ${base} (${path}): re-run no-mistakes`;
      if (status !== 'M' || modeBefore !== '100644' || modeAfter !== '100644') return `${short} adds, removes or retypes the derived file ${path} instead of regenerating it: re-run no-mistakes`;
      paths.add(path);
    }
    if (!ancestor(second, main)) return `${short} regenerates derived files in a merge of ${second.slice(0, 8)}, which is not on ${main}: re-run no-mistakes`;
    // An older main commit is on main too; its generator may write what today's no longer does (a feature since unwired).
    if (generatorOf(second) !== generatorOf(main)) return `${short} regenerates derived files in a merge of ${second.slice(0, 8)}, whose generator is not ${main}'s: merge ${main} again`;
    const expected = new Map<string, Buffer>();
    for (const path of paths) {
      try {
        expected.set(path, execFileSync('git', ['cat-file', 'blob', `${tree}:${path}`], { cwd, stdio: ['ignore', 'pipe', 'ignore'] }));
      } catch {
        return `${short} has no derived file ${path} to check: re-run no-mistakes`;
      }
    }
    return { commit, generator: second, expected };
  };
  return (attested, head) => {
    if (!ancestor(attested, head)) return 'the attested commit is not in the branch: re-run no-mistakes';
    const commits = git('rev-list', '--first-parent', '--parents', `${attested}..${head}`).split('\n').map((line) => line.split(' '));
    if (commits.at(-1)?.[1] !== attested) return 'the attested commit is not on the branch\'s first-parent line: re-run no-mistakes';
    const regenerations: Regeneration[] = [];
    for (const [commit = '', first = '', second, ...more] of commits) {
      if (second === undefined || more.length > 0) return `${commit.slice(0, 8)} was pushed past no-mistakes: re-run it`;
      if (!ancestor(second, base)) return `${commit.slice(0, 8)} merges a commit that is not on ${base}: re-run no-mistakes`;
      if (ancestor(second, first)) return `${commit.slice(0, 8)} merges ${second.slice(0, 8)}, which the branch already holds: re-run no-mistakes`;
      const found = mergeOf(commit, first, second);
      if (typeof found === 'string') return found;
      if (found !== undefined) regenerations.push(found);
    }
    // Every git read is done before the merge's code first runs.
    for (const { commit, generator, expected } of regenerations) {
      let fresh: ReadonlyMap<string, Buffer>;
      try {
        fresh = regenerate(commit, generator, [...expected.keys()]);
      } catch (error) {
        return `${commit.slice(0, 8)} differs from git's merge in derived files main's generator could not regenerate (${error instanceof Error ? error.message : String(error)}): re-run no-mistakes`;
      }
      for (const [path, bytes] of expected) if (fresh.get(path)?.equals(bytes) !== true) return `${commit.slice(0, 8)} ${path} is not what main's generator writes from the merge: re-run no-mistakes`;
    }
    return undefined;
  };
}

/**
 * `text` as one workflow command's data: GitHub ends a command at a newline,
 * so a path or a body line holding one could start a command of its own
 * (`::notice::`, `::add-mask::`). Every control character is written out as
 * `\uXXXX` and `%` as `%25` (GitHub's escape, which it decodes on display).
 */
export const commandData = (text: string): string => text.replaceAll('%', '%25').replace(/[\u0000-\u001f\u007f]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

export type PullRequestEvent = { readonly pull_request: { readonly number: number; readonly head: { readonly sha: string; readonly repo: { readonly full_name: string } | null }; readonly base: { readonly ref: string } }; readonly repository: { readonly full_name: string; readonly default_branch: string } };

/**
 * `regenerate` for a PR whose head is in the base repository; for a fork's
 * (or a deleted fork's, whose head repo is null) one that throws, so a merge
 * that differs from git's in derived files fails and needs a no-mistakes run.
 */
export function regenerateFor(event: PullRequestEvent, regenerate: Regenerate): Regenerate {
  if (event.pull_request.head.repo?.full_name === event.repository.full_name) return regenerate;
  return () => {
    throw new Error('a fork PR\'s derived files are not regenerated');
  };
}

/** The check run the job reports, named `attestation`, the context the ruleset requires. */
export const CHECK = 'attestation';

/** The finished check run for a verdict: success only on no problem. */
export function checkRunOf(problems: readonly string[], headSha: string): { readonly conclusion: 'success' | 'failure'; readonly output: { readonly title: string; readonly summary: string } } {
  if (problems.length === 0) return { conclusion: 'success', output: { title: 'clean no-mistakes run', summary: `The no-mistakes attestation in the PR body is clean for ${headSha}.` } };
  const title = `${String(problems.length)} problem(s); only Joel merges past this (ruleset bypass)`;
  return { conclusion: 'failure', output: { title, summary: problems.map((found) => `- ${found}`).join('\n') } };
}

/**
 * The judge's calls to GitHub's REST API under `api`, each on a connection of
 * its own (`connection: close`). The regeneration blocks the event loop for
 * about a minute (spawnSync), long enough for GitHub to drop an idle
 * keep-alive connection; a pooled one would take the call that finishes the
 * check before Node read the close, and fail with "other side closed",
 * leaving the check in progress (#410).
 */
export const gitHub = (api: string) => (path: string, token: string, init: { readonly method?: string; readonly body?: unknown } = {}): Promise<Response> =>
  fetch(`${api}${path}`, {
    method: init.method ?? 'GET',
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', connection: 'close' },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });

/**
 * In the job: the head is the event's (the commit this check reports on); the
 * body is read fresh from the API, so a re-run after no-mistakes rewrote the
 * body judges the new one, not the event's copy.
 *
 * The verdict is the `attestation` check run, posted as the makan-os-attest
 * GitHub App (ATTEST_TOKEN, minted in the job from the `attestation`
 * environment, which only main's workflow may use), never as the job's
 * GITHUB_TOKEN: any workflow a PR adds can post a check of any name with its
 * own GITHUB_TOKEN, and the ruleset pins `attestation` to the app, so only
 * this job can satisfy it. It is opened in progress first, so a run that dies
 * before its verdict leaves the head blocked rather than an earlier pass on it
 * standing. GITHUB_TOKEN only reads the PR. Neither token reaches the
 * merge's code: the regeneration's containers get no runner environment
 * (derived.ts).
 */
async function main(env: NodeJS.ProcessEnv): Promise<number> {
  const event = JSON.parse(readFileSync(env['GITHUB_EVENT_PATH'] ?? '', 'utf8')) as PullRequestEvent;
  const { number, head, base } = event.pull_request;
  const github = gitHub(`https://api.github.com/repos/${event.repository.full_name}`);
  const checkToken = env['ATTEST_TOKEN'] ?? '';
  const details_url = `${env['GITHUB_SERVER_URL'] ?? 'https://github.com'}/${event.repository.full_name}/actions/runs/${env['GITHUB_RUN_ID'] ?? ''}`;
  const opened = await github('/check-runs', checkToken, { method: 'POST', body: { name: CHECK, head_sha: head.sha, status: 'in_progress', details_url } });
  if (!opened.ok) {
    process.stderr.write(`attestation: GitHub answered ${String(opened.status)} opening the ${CHECK} check run\n`);
    return 2;
  }
  const { id } = (await opened.json()) as { id: number };
  const finish = async (verdict: ReturnType<typeof checkRunOf>): Promise<boolean> => {
    const closed = await github(`/check-runs/${String(id)}`, checkToken, { method: 'PATCH', body: { status: 'completed', ...verdict } });
    if (!closed.ok) process.stderr.write(`attestation: GitHub answered ${String(closed.status)} completing the ${CHECK} check run\n`);
    return closed.ok;
  };

  const answer = await github(`/pulls/${String(number)}`, env['GITHUB_TOKEN'] ?? '');
  if (!answer.ok) {
    const problem = `GitHub answered ${String(answer.status)} for PR #${String(number)}`;
    process.stderr.write(`attestation: ${problem}\n`);
    await finish(checkRunOf([problem], head.sha));
    return 2;
  }
  const { body } = (await answer.json()) as { body: string | null };
  // The job checks out the base with full history and fetches the PR head (attestation.yml).
  const problems = judge(body ?? '', head.sha, cleanMergesOf(`origin/${base.ref}`, process.cwd(), { main: `origin/${event.repository.default_branch}`, regenerate: regenerateFor(event, regenerateIn(process.cwd())) }));
  for (const found of problems) process.stdout.write(`::error::${commandData(found)}\n`);
  const verdict = checkRunOf(problems, head.sha);
  process.stdout.write(problems.length === 0 ? `attestation: clean for ${head.sha}\n` : `attestation: ${verdict.output.title}\n`);
  if (!(await finish(verdict))) return 2;
  return problems.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exit(await main(process.env));
