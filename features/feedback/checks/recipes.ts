import { recipe } from '@makan/cli/kit';
import { item } from './feedback.check.ts';

/**
 * How a person or an agent drives feedback by hand: `pos` lines, run by
 * `pos feedback verify` on a fresh emulator exactly as written.
 */
const files = { 'item.json': JSON.stringify(item('The members list is empty after I search')) };

export const feedbackByHand = recipe('send an item and answer it from the terminal', {
  intent: 'Send an item as the toolkit would, read it in the inbox, move it to in progress and answer it; the sender reads the answer in their own list.',
  files,
  steps: [
    { line: 'feedback give-feedback --from item.json', expect: 'accepted', events: ['feedback given'], capture: { feedbackId: 'events.0.payload.feedbackId' } },
    { line: 'feedback show feedback-inbox --feedback-id {feedbackId}', expect: 'rows', row: { feedbackId: '{feedbackId}', status: 'new', kind: 'bug' } },
    { line: 'feedback change-feedback-status --feedback-id {feedbackId} --status "in progress"', expect: 'accepted', events: ['feedback status changed'] },
    { line: 'feedback reply-to-feedback --feedback-id {feedbackId} --reply "Fixed in the next build"', expect: 'accepted', events: ['feedback replied'] },
    { line: 'feedback show my-feedback', expect: 'rows', row: { feedbackId: '{feedbackId}', status: 'in progress', replies: [{ reply: 'Fixed in the next build' }] } },
  ],
});

export const githubByHand = recipe('send an item to GitHub', {
  intent: 'Send an item, then ask for its GitHub issue: the emulator opens issue 1 and the inbox shows it sent to GitHub.',
  files,
  steps: [
    { line: 'feedback give-feedback --from item.json', expect: 'accepted', capture: { feedbackId: 'events.0.payload.feedbackId' } },
    { line: 'feedback send-feedback-to-github --feedback-id {feedbackId}', expect: 'accepted', events: ['feedback github issue requested'] },
    { line: 'feedback show feedback-inbox --feedback-id {feedbackId}', expect: 'rows', row: { status: 'sent to github', github: { state: 'opened', number: 1 } } },
  ],
});

export const testersByHand = recipe('turn the toolkit on for a tester in production', {
  intent: 'Name a staff member a tester and turn the toolkit on for testers: in production only they see it.',
  steps: [
    { line: 'feedback add-feedback-tester --staff-id 0192a1b2-0000-7000-8000-00000000c0de', expect: 'accepted', events: ['feedback tester added'] },
    { line: 'feedback set-feedback-toolkit --mode testers', expect: 'accepted', events: ['feedback toolkit set'] },
    { line: 'feedback show feedback-switch', expect: 'rows', row: { mode: 'testers', testers: ['0192a1b2-0000-7000-8000-00000000c0de'] } },
  ],
});
