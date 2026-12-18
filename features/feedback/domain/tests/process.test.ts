import { describe, expect, it } from 'vitest';
import { rebuild, type AnyProjection, type GroupId } from '@makan/contracts';
import { fixtureStream, memoryRecords } from '@makan/contracts/testing';
import { issueTrackerEmulator } from '../../../../seams/issue-tracker/emulator/index.ts';
import { feature } from '../index.ts';
import { issueFor, openGithubIssue } from '../process.ts';
import { inbox } from '../projections.ts';
import { feedbackId, given, groupId } from './fixtures.ts';

/** The process against the issue tracker emulator, armed with each scenario its seam declares. */
const stream = fixtureStream(feature, groupId, [given(), { kind: 'feedback github issue requested', payload: { feedbackId } }]);
const requested = stream[1];
const projections = {
  get: <P extends AnyProjection>(projection: P, _group: GroupId, key: string) => Promise.resolve(rebuild(projection, stream).get(key) as ReturnType<P['apply']> | undefined),
  list: () => Promise.resolve([]),
};

const run = async (scenario: string, deps = projections) => {
  const adapter = issueTrackerEmulator();
  adapter.arm(scenario as 'opened');
  if (requested?.kind !== 'feedback github issue requested') throw new Error('fixture');
  const commands = await openGithubIssue.react(requested as Parameters<typeof openGithubIssue.react>[0], { adapter, records: memoryRecords(), projections: deps });
  return { commands, adapter };
};

describe('open-github-issue', () => {
  it('opens the issue and records its number and address', async () => {
    const { commands, adapter } = await run('opened');
    expect(commands).toEqual([{ kind: 'mark feedback sent to github', body: { feedbackId, outcome: { status: 'opened', number: 1, url: 'https://github.com/makan-os-emulator/issues/issues/1' } } }]);
    expect(adapter.observed()[0]).toMatchObject({ title: '[bug] The members list is empty after I filter', labels: ['feedback', 'bug'], linkPath: `/feedback?item=${feedbackId}` });
  });

  it('records why no issue opened, for every failure the seam declares', async () => {
    for (const [scenario, reason] of [['refused', 'tracker refused'], ['down', 'tracker down'], ['not-configured', 'not configured']] as const) {
      expect((await run(scenario)).commands).toEqual([{ kind: 'mark feedback sent to github', body: { feedbackId, outcome: { status: 'not opened', reason } } }]);
    }
  });

  it('records no such feedback when the item is not in the inbox, and timed out as its fallback', async () => {
    const empty = { get: () => Promise.resolve(undefined), list: () => Promise.resolve([]) };
    expect((await run('opened', empty)).commands).toEqual([{ kind: 'mark feedback sent to github', body: { feedbackId, outcome: { status: 'not opened', reason: 'no such feedback' } } }]);
    expect(openGithubIssue.fallback(requested as Parameters<typeof openGithubIssue.fallback>[0])).toEqual([{ kind: 'mark feedback sent to github', body: { feedbackId, outcome: { status: 'not opened', reason: 'timed out' } } }]);
  });

  it('writes the issue from the item: words, where, version, steps and problems, and no media or person', () => {
    const row = rebuild(inbox, stream).get(feedbackId);
    if (row === undefined) throw new Error('fixture');
    const issue = issueFor(row);
    expect(issue.body).toContain('The members list is empty after I filter');
    expect(issue.body).toContain('| Screen | `/g/0192a1b2-0000-7000-8000-000000000001/members-list?tab=all` |');
    expect(issue.body).toContain('| App version | 0.0.0-test (staging) |');
    expect(issue.body).toContain('- 10:00:00 click: button New voucher');
    expect(issue.body).toContain('- 10:00:00 request 500: GET /api/g/x/show/members-list');
    expect(issue.body).toContain('| Media in the inbox | screenshot |');
    expect(issue.body).not.toContain(row.media[0]?.mediaId ?? 'none');
    expect(issue.body).not.toContain(row.by);
  });
});
