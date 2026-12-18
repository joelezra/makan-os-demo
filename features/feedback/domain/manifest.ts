import { declareFeature, defineFeature } from '@makan/contracts';
import { mediaStore } from '../../../seams/media-store/port/index.ts';
import { AddFeedbackTester, ChangeFeedbackStatus, GiveFeedback, MarkFeedbackSentToGithub, RemoveFeedbackTester, ReplyToFeedback, SendFeedbackToGithub, SetFeedbackToolkit, commands } from './commands.ts';
import { decider } from './decider.ts';
import {
  FeedbackGiven,
  FeedbackGithubIssueNotOpened,
  FeedbackGithubIssueRequested,
  FeedbackReplied,
  FeedbackSentToGithub,
  FeedbackStatusChanged,
  FeedbackTesterAdded,
  FeedbackTesterRemoved,
  FeedbackToolkitSet,
  events,
} from './events.ts';
import { processes } from './process.ts';
import { projections } from './projections.ts';
import { MEDIA_SLOTS } from './values.ts';

export const declared = declareFeature(commands, events)({
  name: 'feedback',
  pillar: 'none',
  intent: 'Staff and testers send a bug, an idea or a blocker from any screen, with a marked-up screenshot or a recording and what the page knew; a manager reads, answers and sends it to GitHub.',
  commands: {
    'give feedback': { command: GiveFeedback, emits: ['feedback given'], refuses: ['feedback toolkit off'] },
    'change feedback status': { command: ChangeFeedbackStatus, emits: ['feedback status changed'], refuses: ['no such feedback', 'status unchanged'] },
    'reply to feedback': { command: ReplyToFeedback, emits: ['feedback replied'], refuses: ['no such feedback'] },
    'send feedback to github': { command: SendFeedbackToGithub, emits: ['feedback github issue requested'], refuses: ['no such feedback', 'already on github', 'github issue requested'] },
    'mark feedback sent to github': { command: MarkFeedbackSentToGithub, emits: ['feedback sent to github', 'feedback github issue not opened'], refuses: ['no such feedback'] },
    'set feedback toolkit': { command: SetFeedbackToolkit, emits: ['feedback toolkit set'], refuses: [] },
    'add feedback tester': { command: AddFeedbackTester, emits: ['feedback tester added'], refuses: ['already a tester'] },
    'remove feedback tester': { command: RemoveFeedbackTester, emits: ['feedback tester removed'], refuses: ['not a tester'] },
  },
  events: {
    'feedback given': FeedbackGiven,
    'feedback status changed': FeedbackStatusChanged,
    'feedback replied': FeedbackReplied,
    'feedback github issue requested': FeedbackGithubIssueRequested,
    'feedback sent to github': FeedbackSentToGithub,
    'feedback github issue not opened': FeedbackGithubIssueNotOpened,
    'feedback toolkit set': FeedbackToolkitSet,
    'feedback tester added': FeedbackTesterAdded,
    'feedback tester removed': FeedbackTesterRemoved,
  },
});

export const manifest = defineFeature(declared, {
  decider,
  records: [],
  projections,
  processes,
  seams: [...processes.map((process) => process.seam), mediaStore],
  media: { seam: mediaStore, slots: MEDIA_SLOTS },
  consumes: [],
});
