import { defineSeam } from '@makan/contracts';

/**
 * The issue tracker seam: open an issue from a text the caller composed.
 * Adapters: the emulator (../emulator), GitHub's REST API (../adapters/github.ts)
 * and `off`, a tracker that is not set up (every request is `not configured`),
 * picked by ISSUE_TRACKER. The caller sends no media and no personal data;
 * the adapter adds the link back to the item from `linkPath` and its own
 * address of the app.
 *
 * `idempotencyKey` is the event id that asked for the issue, so a process run
 * again after a crash asks for the same issue, and an adapter that can dedupe
 * does.
 */
export interface IssueRequest {
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  /** The app path of the item the issue is about; the adapter makes it a link. */
  readonly linkPath: string;
  readonly idempotencyKey: string;
}

export type IssueOpening = { readonly status: 'opened'; readonly number: number; readonly url: string } | { readonly status: 'not opened'; readonly reason: IssueTrackerFailure };

export type IssueTrackerFailure = 'not configured' | 'tracker refused' | 'tracker down';

export interface IssueTrackerAdapter {
  open(request: IssueRequest): Promise<IssueOpening>;
}

export const ISSUE_TRACKER_SCENARIOS = ['opened', 'refused', 'down', 'not-configured'] as const;

export const issueTracker = defineSeam<IssueTrackerAdapter>()('issue tracker', ISSUE_TRACKER_SCENARIOS);
export type IssueTrackerSeam = typeof issueTracker;
