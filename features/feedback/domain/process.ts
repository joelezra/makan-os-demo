import { defineProcess } from '@makan/contracts';
import { href } from '@makan/contracts/client';
import { issueTracker, type IssueRequest } from '../../../seams/issue-tracker/port/index.ts';
import { IssueUrl, MarkFeedbackSentToGithub } from './commands.ts';
import { FeedbackGithubIssueRequested } from './events.ts';
import { inbox, type InboxRow } from './projections.ts';
import { routes } from './values.ts';

const TITLE_CHARACTERS = 72;
const STEPS_IN_ISSUE = 12;

/**
 * The issue for an item: its words, kind, where it was sent from, the app
 * version and the browser, the last steps and the problems the page saw. No
 * media (it stays in the inbox, behind sign-in) and nothing about the person
 * but their role; the link back goes to the inbox item.
 */
export function issueFor(row: InboxRow): Omit<IssueRequest, 'idempotencyKey'> {
  const { context } = row;
  const firstLine = row.description.split('\n')[0] ?? '';
  const title = `[${row.kind}] ${firstLine.length > TITLE_CHARACTERS ? `${firstLine.slice(0, TITLE_CHARACTERS - 1)}…` : firstLine}`;
  const steps = context.steps.slice(-STEPS_IN_ISSUE).map((step) => `- ${step.at.slice(11, 19)} ${step.kind}: ${step.role === null ? '' : `${step.role} `}${step.label}`);
  const problems = context.problems.map((problem) => `- ${problem.at.slice(11, 19)} ${problem.kind}${problem.status === null ? '' : ` ${String(problem.status)}`}: ${problem.text}`);
  const media = row.media.length === 0 ? 'none' : row.media.map((medium) => medium.slot).join(', ');
  const body = [
    row.description,
    '',
    '| | |',
    '|---|---|',
    `| Type | ${row.kind} |`,
    `| Screen | \`${context.path}\` |`,
    `| App version | ${context.appVersion} (${context.environment}) |`,
    `| Browser | ${context.device.browser}, ${String(context.device.width)}x${String(context.device.height)}${context.device.touch ? ', touch' : ''} |`,
    `| Language, market | ${context.language}, ${context.market ?? 'none'} |`,
    `| Sent | ${row.givenAt} by a ${row.role} |`,
    `| Media in the inbox | ${media} |`,
    '',
    `### Last steps (${String(steps.length)} of ${String(context.steps.length)})`,
    steps.length === 0 ? 'none' : steps.join('\n'),
    '',
    `### Problems (${String(problems.length)})`,
    problems.length === 0 ? 'none' : problems.join('\n'),
  ].join('\n');
  return {
    title,
    body,
    labels: ['feedback', row.kind],
    linkPath: href(routes.inbox, {}, { item: row.feedbackId }),
  };
}

/**
 * open-github-issue: `feedback github issue requested` -> issue tracker ->
 * `mark feedback sent to github`. Reads the item from the inbox projection;
 * past the dispatcher's timeout, or on a throw, it records `timed out` so a
 * manager can ask again.
 */
export const openGithubIssue = defineProcess({
  name: 'open-github-issue',
  intent: 'Open the GitHub issue a manager asked for and record its number, or why none opened.',
  on: [FeedbackGithubIssueRequested],
  seam: issueTracker,
  issues: [MarkFeedbackSentToGithub],
  async react(event, { adapter, projections }) {
    const { feedbackId } = event.payload;
    const row = await projections.get(inbox, event.groupId, feedbackId);
    if (row === undefined) return [{ kind: 'mark feedback sent to github', body: { feedbackId, outcome: { status: 'not opened', reason: 'no such feedback' } } }] as const;
    const opening = await adapter.open({ ...issueFor(row), idempotencyKey: event.eventId });
    const url = IssueUrl.safeParse(opening.status === 'opened' ? opening.url : undefined);
    const outcome =
      opening.status === 'not opened'
        ? ({ status: 'not opened', reason: opening.reason } as const)
        : url.success
          ? ({ status: 'opened', number: opening.number, url: url.data } as const)
          : ({ status: 'not opened', reason: 'tracker refused' } as const);
    return [{ kind: 'mark feedback sent to github', body: { feedbackId, outcome } }] as const;
  },
  fallback(event) {
    return [{ kind: 'mark feedback sent to github', body: { feedbackId: event.payload.feedbackId, outcome: { status: 'not opened', reason: 'timed out' } } }] as const;
  },
});

export const processes = [openGithubIssue] as const;
