import { GROUP_ROW, accept, deciderFor, recordIdOf, refuse, row } from '@makan/contracts';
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
} from './events.ts';
import type { declared } from './manifest.ts';
import { inbox, toolkitSwitch } from './projections.ts';
import { DEFAULT_TOOLKIT_MODE } from './values.ts';

const { on, define } = deciderFor<typeof declared>();

const item = (feedbackId: string) => ({ item: row(inbox, feedbackId) });
const settings = () => ({ settings: row(toolkitSwitch, GROUP_ROW) });

/**
 * Pure. Who sent an item is the command's actor (a staff member), never a
 * field the page fills in. The decider cannot tell the environment, so it
 * refuses only what the group decided: an item while the toolkit is off. The
 * page shows the toolkit by `toolkitShows` (values.ts).
 */
export const decider = define({
  'give feedback': on('give feedback', {
    load: settings,
    decide(state, command) {
      if ((state.settings?.mode ?? DEFAULT_TOOLKIT_MODE) === 'off') return refuse('feedback toolkit off');
      if (command.actor.kind !== 'staff' || command.access === undefined) throw new Error('give feedback is a staff command, gated by the runtime on the account\'s access');
      const { kind, description, media, context } = command.body;
      const feedbackId = recordIdOf(command.commandId);
      return accept([FeedbackGiven.emit({ feedbackId, by: command.actor.staffId, role: command.access.role, kind, description, media, context }, {})]);
    },
  }),

  'change feedback status': on('change feedback status', {
    load: (command) => item(command.body.feedbackId),
    decide(state, command) {
      if (state.item === undefined) return refuse('no such feedback');
      if (state.item.status === command.body.status) return refuse('status unchanged');
      return accept([FeedbackStatusChanged.emit(command.body, {})]);
    },
  }),

  'reply to feedback': on('reply to feedback', {
    load: (command) => item(command.body.feedbackId),
    decide(state, command) {
      if (state.item === undefined) return refuse('no such feedback');
      if (command.actor.kind !== 'staff') throw new Error('reply to feedback is a staff command');
      return accept([FeedbackReplied.emit({ ...command.body, by: command.actor.staffId }, {})]);
    },
  }),

  'send feedback to github': on('send feedback to github', {
    load: (command) => item(command.body.feedbackId),
    decide(state, command) {
      if (state.item === undefined) return refuse('no such feedback');
      if (state.item.github.state === 'opened') return refuse('already on github');
      if (state.item.github.state === 'requested') return refuse('github issue requested');
      return accept([FeedbackGithubIssueRequested.emit(command.body, {})]);
    },
  }),

  'mark feedback sent to github': on('mark feedback sent to github', {
    load: (command) => item(command.body.feedbackId),
    decide(state, command) {
      if (state.item === undefined) return refuse('no such feedback');
      const { feedbackId, outcome } = command.body;
      return outcome.status === 'opened'
        ? accept([FeedbackSentToGithub.emit({ feedbackId, number: outcome.number, url: outcome.url }, {})])
        : accept([FeedbackGithubIssueNotOpened.emit({ feedbackId, reason: outcome.reason }, {})]);
    },
  }),

  'set feedback toolkit': on('set feedback toolkit', {
    load: settings,
    decide: (_state, command) => accept([FeedbackToolkitSet.emit(command.body, {})]),
  }),

  'add feedback tester': on('add feedback tester', {
    load: settings,
    decide(state, command) {
      if (state.settings?.testers.includes(command.body.staffId) === true) return refuse('already a tester');
      return accept([FeedbackTesterAdded.emit(command.body, {})]);
    },
  }),

  'remove feedback tester': on('remove feedback tester', {
    load: settings,
    decide(state, command) {
      if (state.settings?.testers.includes(command.body.staffId) !== true) return refuse('not a tester');
      return accept([FeedbackTesterRemoved.emit(command.body, {})]);
    },
  }),
});
