import { defineEmulator, type EmulatorControls } from '@makan/contracts';
import { ISSUE_TRACKER_SCENARIOS, issueTracker, type IssueOpening, type IssueRequest, type IssueTrackerAdapter } from '../port/index.ts';

type Scenario = (typeof ISSUE_TRACKER_SCENARIOS)[number];

/** An issue the emulator opened, with what it was asked for. */
interface OpenedIssue {
  readonly idempotencyKey: string;
  readonly linkPath: string;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly number: number;
  readonly url: string;
}

export interface IssueTrackerEmulator extends IssueTrackerAdapter, EmulatorControls<Scenario, OpenedIssue> {
  state(): IssueTrackerEmulatorState;
}

export interface IssueTrackerEmulatorState {
  readonly scenario: Scenario;
  readonly opened: readonly OpenedIssue[];
}

/** Where the emulator says its issues live: no such repository exists. */
export const EMULATED_ISSUES = 'https://github.com/makan-os-emulator/issues/issues';

const FAILURES: Readonly<Record<Exclude<Scenario, 'opened'>, IssueOpening>> = {
  refused: { status: 'not opened', reason: 'tracker refused' },
  down: { status: 'not opened', reason: 'tracker down' },
  'not-configured': { status: 'not opened', reason: 'not configured' },
};

/**
 * Scripted per scenario: `opened` numbers issues from 1 in the order asked
 * and answers a repeated idempotency key with the issue it opened; the others
 * open nothing. `observed()` lists the issues opened, so a check reads the
 * title and body a tracker would have received.
 */
export function issueTrackerEmulator(restored?: IssueTrackerEmulatorState): IssueTrackerEmulator {
  let scenario: Scenario = restored?.scenario ?? 'opened';
  let opened: OpenedIssue[] = [...(restored?.opened ?? [])];
  return {
    open(request: IssueRequest) {
      if (scenario !== 'opened') return Promise.resolve(FAILURES[scenario]);
      const seen = opened.find((issue) => issue.idempotencyKey === request.idempotencyKey);
      const issue = seen ?? { ...request, number: opened.length + 1, url: `${EMULATED_ISSUES}/${String(opened.length + 1)}` };
      if (seen === undefined) opened.push(issue);
      return Promise.resolve({ status: 'opened', number: issue.number, url: issue.url });
    },
    arm(armed) {
      if (!(ISSUE_TRACKER_SCENARIOS as readonly string[]).includes(armed)) throw new Error(`the issue tracker emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...opened],
    state: () => ({ scenario, opened: [...opened] }),
    reset() {
      scenario = 'opened';
      opened = [];
    },
  };
}

export const emulator = defineEmulator({
  seam: issueTracker,
  create: (restored?: IssueTrackerEmulatorState) => issueTrackerEmulator(restored),
  state: (emulator: IssueTrackerEmulator) => emulator.state(),
});
