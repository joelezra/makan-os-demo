import { z } from 'zod';
import { GROUP_ROW, Instant, RecordId, StaffId, defineProjection } from '@makan/contracts';
import { ContextPath, FeedbackContext, FeedbackKind, FeedbackMedia, FeedbackText, IssueNotOpened, IssueUrl, ReplyText, ToolkitMode } from './commands.ts';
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
  GiverRole,
} from './events.ts';
import { DEFAULT_TOOLKIT_MODE, FEEDBACK_STATUSES } from './values.ts';

const Reply = z.object({ by: StaffId, reply: ReplyText, at: Instant });

/** Where an item stands with GitHub: never asked, asked and waiting, opened, or not opened and why. */
const GithubState = z.discriminatedUnion('state', [
  z.object({ state: z.literal('none') }),
  z.object({ state: z.literal('requested'), at: Instant }),
  z.object({ state: z.literal('opened'), number: z.number().int().min(1), url: IssueUrl }),
  z.object({ state: z.literal('not opened'), reason: IssueNotOpened }),
]);

const InboxRow = z.object({
  feedbackId: RecordId,
  by: StaffId,
  role: GiverRole,
  kind: FeedbackKind,
  description: FeedbackText,
  media: z.array(FeedbackMedia),
  context: FeedbackContext,
  status: z.enum(FEEDBACK_STATUSES),
  givenAt: Instant,
  replies: z.array(Reply),
  github: GithubState,
});
export type InboxRow = z.infer<typeof InboxRow>;

const inboxEvents = [FeedbackGiven, FeedbackStatusChanged, FeedbackReplied, FeedbackGithubIssueRequested, FeedbackSentToGithub, FeedbackGithubIssueNotOpened] as const;

/** Every item of the group, newest first: the manager's inbox, and the decider's state for every command about one item. */
export const inbox = defineProjection({
  name: 'feedback-inbox',
  intent: 'Every item sent, newest first, with its media, context, status, replies and GitHub issue.',
  consumes: inboxEvents,
  row: InboxRow,
  query: z.object({
    feedbackId: RecordId.optional(),
    status: z.enum(FEEDBACK_STATUSES).optional(),
    kind: FeedbackKind.optional(),
    limit: z.number().int().min(1).max(500).default(100),
    after: RecordId.optional(),
  }),
  order: 'descending',
  keyOf: (event) => event.payload.feedbackId,
  apply: (row, event): InboxRow => {
    if (event.kind === 'feedback given') {
      const { feedbackId, by, role, kind, description, media, context } = event.payload;
      return { feedbackId, by, role, kind, description, media, context, status: 'new', givenAt: event.eventTime, replies: [], github: { state: 'none' } };
    }
    if (row === undefined) throw new Error(`feedback-inbox: '${event.kind}' for ${event.payload.feedbackId}, which was never given`);
    switch (event.kind) {
      case 'feedback status changed':
        return { ...row, status: event.payload.status };
      case 'feedback replied':
        return { ...row, replies: [...row.replies, { by: event.payload.by, reply: event.payload.reply, at: event.eventTime }] };
      case 'feedback github issue requested':
        return { ...row, github: { state: 'requested', at: event.eventTime } };
      case 'feedback sent to github':
        return { ...row, status: 'sent to github', github: { state: 'opened', number: event.payload.number, url: event.payload.url } };
      case 'feedback github issue not opened':
        return { ...row, github: { state: 'not opened', reason: event.payload.reason } };
    }
  },
});

const MineRow = z.object({
  feedbackId: RecordId,
  by: StaffId,
  kind: FeedbackKind,
  description: FeedbackText,
  path: ContextPath,
  media: z.number().int().min(0),
  status: z.enum(FEEDBACK_STATUSES),
  givenAt: Instant,
  replies: z.array(z.object({ reply: ReplyText, at: Instant })),
});
export type MineRow = z.infer<typeof MineRow>;

/** The items a staff member sent, read by them alone (`staffField`): what the toolkit's My feedback lists. */
export const mine = defineProjection({
  name: 'my-feedback',
  intent: "A staff member's own items, newest first, with their status and the replies.",
  consumes: [FeedbackGiven, FeedbackStatusChanged, FeedbackReplied, FeedbackSentToGithub],
  row: MineRow,
  query: z.object({ limit: z.number().int().min(1).max(100).default(30), after: RecordId.optional() }),
  order: 'descending',
  staffField: 'by',
  keyOf: (event) => event.payload.feedbackId,
  apply: (row, event): MineRow => {
    if (event.kind === 'feedback given') {
      const { feedbackId, by, kind, description, media, context } = event.payload;
      return { feedbackId, by, kind, description, path: context.path, media: media.length, status: 'new', givenAt: event.eventTime, replies: [] };
    }
    if (row === undefined) throw new Error(`my-feedback: '${event.kind}' for ${event.payload.feedbackId}, which was never given`);
    switch (event.kind) {
      case 'feedback status changed':
        return { ...row, status: event.payload.status };
      case 'feedback replied':
        return { ...row, replies: [...row.replies, { reply: event.payload.reply, at: event.eventTime }] };
      case 'feedback sent to github':
        return { ...row, status: 'sent to github' };
    }
  },
});

const SwitchRow = z.object({ mode: ToolkitMode, testers: z.array(StaffId) });
export type SwitchRow = z.infer<typeof SwitchRow>;

/** One row per group: who sees the toolkit. Every staff role reads it, so the page can decide before it loads the toolkit. */
export const toolkitSwitch = defineProjection({
  name: 'feedback-switch',
  intent: 'Who sees the toolkit: the mode, and the staff named testers.',
  consumes: [FeedbackToolkitSet, FeedbackTesterAdded, FeedbackTesterRemoved],
  row: SwitchRow,
  /** Every staff member reads whether the toolkit shows (staff-roles section 2). */
  staffReads: { 'outlet-manager': 'all' },
  keyOf: () => GROUP_ROW,
  apply: (row, event): SwitchRow => {
    const current = row ?? { mode: DEFAULT_TOOLKIT_MODE, testers: [] };
    switch (event.kind) {
      case 'feedback toolkit set':
        return { ...current, mode: event.payload.mode };
      case 'feedback tester added':
        return { ...current, testers: [...current.testers.filter((id) => id !== event.payload.staffId), event.payload.staffId] };
      case 'feedback tester removed':
        return { ...current, testers: current.testers.filter((id) => id !== event.payload.staffId) };
    }
  },
});

export const projections = [inbox, mine, toolkitSwitch] as const;
