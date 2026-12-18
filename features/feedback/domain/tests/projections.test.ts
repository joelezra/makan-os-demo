import { describe, expect, it } from 'vitest';
import { rebuild } from '@makan/contracts';
import { fixtureStream, projectionContract } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { inbox, mine, toolkitSwitch } from '../projections.ts';
import { feedbackId, given, groupId, ownerId, testerId } from './fixtures.ts';

const stream = fixtureStream(feature, groupId, [
  given(),
  { kind: 'feedback status changed', payload: { feedbackId, status: 'seen' } },
  { kind: 'feedback replied', payload: { feedbackId, by: ownerId, reply: 'Which outlet?' } },
  { kind: 'feedback github issue requested', payload: { feedbackId } },
  { kind: 'feedback github issue not opened', payload: { feedbackId, reason: 'tracker down' } },
  { kind: 'feedback github issue requested', payload: { feedbackId } },
  { kind: 'feedback sent to github', payload: { feedbackId, number: 7, url: 'https://github.com/joelezra/makan-os/issues/7' } },
  { kind: 'feedback toolkit set', payload: { mode: 'testers' } },
  { kind: 'feedback tester added', payload: { staffId: testerId } },
  { kind: 'feedback tester added', payload: { staffId: ownerId } },
  { kind: 'feedback tester removed', payload: { staffId: ownerId } },
]);

describe('feedback projections', () => {
  for (const projection of feature.projections) {
    it(`${projection.name}: incremental equals rebuilt`, () => {
      projectionContract(projection, stream);
    });
  }

  it('the inbox holds the item as it now stands: status, replies, the issue', () => {
    expect(rebuild(inbox, stream).get(feedbackId)).toMatchObject({
      status: 'sent to github',
      by: testerId,
      replies: [{ by: ownerId, reply: 'Which outlet?' }],
      github: { state: 'opened', number: 7 },
    });
  });

  it("the sender's list holds the summary and the answers, keyed so only they read it", () => {
    expect(mine.staffField).toBe('by');
    expect(rebuild(mine, stream).get(feedbackId)).toMatchObject({ by: testerId, status: 'sent to github', media: 1, replies: [{ reply: 'Which outlet?' }] });
  });

  it('the switch holds the mode and the testers, once each', () => {
    expect(rebuild(toolkitSwitch, stream).get('group')).toEqual({ mode: 'testers', testers: [testerId] });
  });
});
