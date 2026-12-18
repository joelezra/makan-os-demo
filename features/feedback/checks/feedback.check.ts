import { defineChecks, payloadOf, type CheckContext, type CommandInput } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { DEFAULT_TOOLKIT_MODE } from '../domain/values.ts';

/**
 * feedback's checks. Together they exercise every command, projection and
 * process, which `pos feedback verify` observes. They run on any target and
 * against whatever the group holds, so they find their own item by id and
 * put the switch back as they found it.
 */
type T = CheckContext<typeof feature>;

const at = '2026-10-19T10:00:00+08:00';
/** An item as the toolkit sends one: a path with its query cleaned, two steps, one failed request, no media. */
export const item = (description: string): CommandInput<typeof feature, 'give feedback'> => ({
    kind: 'bug',
    description,
    media: [],
    context: {
      path: '/g/demo/members-list?tab=all',
      at,
      language: 'en',
      market: 'MY',
      appVersion: '0.0.0-check',
      environment: 'test',
      device: { browser: 'Chrome 141 on macOS', touch: false, width: 1440, height: 900, pixelRatio: 2 },
      steps: [
        { at, kind: 'navigate', label: '/g/demo/members-list', role: null },
        { at, kind: 'click', label: 'Search', role: 'button' },
      ],
      problems: [{ at, kind: 'request', text: 'GET /api/g/demo/show/members-list', status: 500 }],
    },
  });

async function give(t: T, description: string): Promise<string> {
  return String(payloadOf(await t.run('give feedback', item(description)), 'feedback given')['feedbackId']);
}

const inboxRow = async (t: T, feedbackId: string) => (await t.show('feedback-inbox', { feedbackId }))[0];

export const feedbackChecks = defineChecks(feature, (check) => [
  check('an item sent from a screen reaches the inbox and the sender\'s own list, then moves, gets an answer, and both lists show it', { writes: true }, async (t) => {
    const feedbackId = await give(t, 'The search finds nobody');
    t.expect(await inboxRow(t, feedbackId)).toMatchObject({ feedbackId, kind: 'bug', status: 'new', github: { state: 'none' }, context: { path: '/g/demo/members-list?tab=all' } });
    t.expect((await t.show('my-feedback')).find((row) => row['feedbackId'] === feedbackId)).toMatchObject({ status: 'new', replies: [] });

    await t.run('change feedback status', { feedbackId, status: 'in progress' });
    t.expect(await t.run('change feedback status', { feedbackId, status: 'in progress' })).toBeRefused('status unchanged');
    await t.run('reply to feedback', { feedbackId, reply: 'Looking at it today' });
    t.expect((await t.show('my-feedback')).find((row) => row['feedbackId'] === feedbackId)).toMatchObject({ status: 'in progress', replies: [{ reply: 'Looking at it today' }] });
    t.expect(await inboxRow(t, feedbackId)).toMatchObject({ status: 'in progress', replies: [{ reply: 'Looking at it today' }] });
  }),

  check('a manager sends an item to GitHub: a tracker that is down is recorded, asking again opens the issue, and a third ask is refused', { writes: true }, async (t) => {
    const feedbackId = await give(t, 'The voucher list jumps when I scroll');
    await t.drill('open-github-issue', 'down');
    await t.run('send feedback to github', { feedbackId });
    await t.eventually(async () => {
      t.expect(await inboxRow(t, feedbackId)).toMatchObject({ github: { state: 'not opened', reason: 'tracker down' }, status: 'new' });
    });
    await t.drill('open-github-issue', 'opened');
    await t.run('send feedback to github', { feedbackId });
    await t.eventually(async () => {
      t.expect(await inboxRow(t, feedbackId)).toMatchObject({ github: { state: 'opened' }, status: 'sent to github' });
    });
    t.expect(await t.run('send feedback to github', { feedbackId })).toBeRefused('already on github');
  }),

  check('the switch: a tester is named once, the toolkit turned off refuses items, and both go back as they were', { writes: true }, async (t) => {
    const [before] = await t.show('feedback-switch');
    const mode = (before?.['mode'] as typeof DEFAULT_TOOLKIT_MODE | undefined) ?? DEFAULT_TOOLKIT_MODE;
    const staffId = '0192a1b2-0000-7000-8000-00000000c0de';
    if ((before?.['testers'] as readonly string[] | undefined)?.includes(staffId) === true) await t.run('remove feedback tester', { staffId });
    await t.run('add feedback tester', { staffId });
    t.expect(await t.run('add feedback tester', { staffId })).toBeRefused('already a tester');
    t.expect(((await t.show('feedback-switch'))[0]?.['testers'] as readonly string[] | undefined)?.includes(staffId)).toBe(true);
    await t.run('remove feedback tester', { staffId });
    t.expect(await t.run('remove feedback tester', { staffId })).toBeRefused('not a tester');

    await t.run('set feedback toolkit', { mode: 'off' });
    t.expect(await t.run('give feedback', item('Nobody should see this'))).toBeRefused('feedback toolkit off');
    await t.run('set feedback toolkit', { mode });
  }),
]);
