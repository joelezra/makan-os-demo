import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import type { Arrival } from './contract.ts';

const run = (root: string, command: string, args: readonly string[]) => spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

const git = (root: string, args: readonly string[]): string | undefined => {
  const answer = run(root, 'git', args);
  return answer.status === 0 ? answer.stdout.trim() : undefined;
};

export const head = (root: string): string => git(root, ['rev-parse', 'HEAD']) ?? 'unknown';

export function repo(root: string): string | undefined {
  const url = git(root, ['remote', 'get-url', 'origin']);
  const github = url === undefined ? undefined : /github\.com[:/]([\w.-]+\/[\w.-]+?)(\.git)?$/.exec(url)?.[1];
  return github === undefined ? undefined : `https://github.com/${github}`;
}

export const dirty = (root: string): boolean => (git(root, ['status', '--porcelain']) ?? '') !== '';

const exec = promisify(execFile);

const later = async (root: string, command: string, args: readonly string[]): Promise<string | undefined> => {
  try {
    return (await exec(command, [...args], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })).stdout.trim();
  } catch {
    return undefined;
  }
};

const isAncestor = (root: string, commit: string, of: string): boolean => run(root, 'git', ['merge-base', '--is-ancestor', commit, of]).status === 0;

interface PullRequest {
  readonly number: number;
  readonly headRefName: string;
  readonly baseRefName: string;
}

async function pullRequests(root: string): Promise<readonly PullRequest[]> {
  try {
    return JSON.parse((await later(root, 'gh', ['pr', 'list', '--state', 'all', '--limit', '200', '--json', 'number,headRefName,baseRefName'])) ?? '[]') as PullRequest[];
  } catch {
    return [];
  }
}

async function prOf(root: string, commit: string, subject: string, prs: readonly PullRequest[]): Promise<number | undefined> {
  const squashed = /\(#(\d+)\)\s*$/.exec(subject)?.[1];
  if (squashed !== undefined) return Number(squashed);
  const branches = new Set(((await later(root, 'git', ['for-each-ref', '--contains', commit, '--format=%(refname:lstrip=3)', 'refs/remotes/origin/'])) ?? '').split('\n'));
  const containing = prs.filter((pr) => branches.has(pr.headRefName) && !branches.has(pr.baseRefName));
  return containing.sort((a, b) => a.number - b.number)[0]?.number;
}

export async function arrivals(root: string, traces: readonly { readonly id: string; readonly text: string; readonly paths: readonly string[] }[]): Promise<ReadonlyMap<string, Arrival>> {
  const prs = await pullRequests(root);
  const prByCommit = new Map<string, number | undefined>();
  const found = new Map<string, Arrival>();
  for (const trace of traces) {
    const first = (await later(root, 'git', ['log', '--reverse', '--format=%H%x1f%aI%x1f%s', `-S${trace.text}`, '--', ...trace.paths]))?.split('\n')[0];
    const [commit, date, subject] = first?.split('\x1f') ?? [];
    if (commit === undefined || date === undefined || subject === undefined || commit === '') continue;
    if (!prByCommit.has(commit)) prByCommit.set(commit, await prOf(root, commit, subject, prs));
    const pr = prByCommit.get(commit);
    found.set(trace.id, { commit, date, subject, ...(pr !== undefined && { pr }) });
  }
  return found;
}

const DATE = /^\d{4}-\d{2}-\d{2}/;

export function since(root: string, ref: string): { readonly ref: string; readonly found: boolean; readonly isNew: (arrival: Arrival) => boolean } {
  if (DATE.test(ref)) {
    const from = Date.parse(ref);
    return { ref, found: !Number.isNaN(from), isNew: (arrival) => Date.parse(arrival.date) >= from };
  }
  const commit = /^\w[\w./-]*$/.test(ref) ? git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]) : undefined;
  if (commit === undefined) return { ref, found: false, isNew: () => false };
  return { ref, found: true, isNew: (arrival) => !isAncestor(root, arrival.commit, commit) };
}
