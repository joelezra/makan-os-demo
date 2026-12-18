import type { IssueOpening, IssueTrackerAdapter } from '../port/index.ts';

/**
 * Issues on GitHub through its REST API (POST /repos/{owner}/{repo}/issues).
 * The token is a fine-grained personal access token limited to the one
 * repository with Issues: read and write (Metadata: read comes with it). Labels
 * that do not exist yet are created by GitHub on the first issue that names them.
 *
 * Dedupes on `idempotencyKey` for an hour in memory, so a process run again
 * after a timeout does not open the issue twice; across a restart it may.
 */
export interface GithubConfig {
  /** `owner/name`. */
  readonly repository: string;
  readonly token: string;
  /** The app's address, the link back to the item: `https://staging.example.com`. */
  readonly appUrl: URL;
  readonly api?: URL;
  readonly timeoutMs?: number;
  /** Injected in tests; the global `fetch` otherwise. */
  readonly fetch?: typeof fetch;
}

const DEDUPE_MS = 60 * 60_000;
const DEFAULT_TIMEOUT_MS = 4_000;

export function githubAdapter(config: GithubConfig): IssueTrackerAdapter {
  const send = config.fetch ?? fetch;
  const api = config.api ?? new URL('https://api.github.com');
  const recent = new Map<string, { readonly opening: IssueOpening; readonly at: number }>();
  return {
    async open(request) {
      const now = Date.now();
      for (const [key, entry] of recent) if (now - entry.at > DEDUPE_MS) recent.delete(key);
      const seen = recent.get(request.idempotencyKey);
      if (seen) return seen.opening;

      const link = new URL(request.linkPath, config.appUrl).toString();
      const body = `${request.body}\n\n[Open the item in makan-os](${link})`;
      let response: Response;
      try {
        response = await send(new URL(`/repos/${config.repository}/issues`, api), {
          method: 'POST',
          headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${config.token}`, 'content-type': 'application/json', 'x-github-api-version': '2022-11-28', 'user-agent': 'makan-os' },
          body: JSON.stringify({ title: request.title, body, labels: request.labels }),
          signal: AbortSignal.timeout(config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        });
      } catch {
        return { status: 'not opened', reason: 'tracker down' };
      }
      if (response.status >= 500) return { status: 'not opened', reason: 'tracker down' };
      const answer = (await response.json().catch(() => ({}))) as { number?: unknown; html_url?: unknown };
      if (response.status !== 201 || typeof answer.number !== 'number' || typeof answer.html_url !== 'string') return { status: 'not opened', reason: 'tracker refused' };
      const opening: IssueOpening = { status: 'opened', number: answer.number, url: answer.html_url };
      recent.set(request.idempotencyKey, { opening, at: now });
      return opening;
    },
  };
}
