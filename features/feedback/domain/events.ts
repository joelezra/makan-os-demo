import { z } from 'zod';
import { GROUP_KIND, RecordId, StaffId, defineEvent } from '@makan/contracts';
import { FeedbackContext, FeedbackKind, FeedbackMedia, FeedbackText, IssueNotOpened, IssueUrl, ReplyText, ToolkitMode } from './commands.ts';
import { SETTABLE_STATUSES } from './values.ts';

/**
 * The role of the staff member who gave an item: an owner, an operations
 * manager or an outlet manager (fnb-pos docs/spec/staff-roles.md R1, D-086),
 * or `cashier` for an item a cashier gave before roles changed. Never
 * `manager` (R2).
 */
export const GiverRole = z.enum(['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager', 'cashier']);
export type GiverRole = z.infer<typeof GiverRole>;

const givenFields = { feedbackId: RecordId, by: StaffId, kind: FeedbackKind, description: FeedbackText, media: z.array(FeedbackMedia), context: FeedbackContext };

/** Version 1 named the roles before staff roles changed: `manager` or `cashier`. */
const GivenV1 = z.object({ ...givenFields, role: z.enum(['manager', 'cashier']) });

export const FeedbackGiven = defineEvent({
  kind: 'feedback given',
  version: 2,
  intent: 'A staff member sent an item from a screen: what kind, their words, the media it points at, what the toolkit captured.',
  payload: z.object({ ...givenFields, role: GiverRole }),
  traits: GROUP_KIND,
  // A manager of version 1 held the whole group, which an owner holds now: the staff-roles migration makes each an owner (section 4).
  upcast: {
    1: (older) => {
      const given = GivenV1.parse(older);
      const role: GiverRole = given.role === 'manager' ? 'owner' : 'cashier';
      return { ...given, role };
    },
  },
});

export const FeedbackStatusChanged = defineEvent({
  kind: 'feedback status changed',
  version: 1,
  intent: 'A manager moved an item to another status.',
  payload: z.object({ feedbackId: RecordId, status: z.enum(SETTABLE_STATUSES) }),
  traits: GROUP_KIND,
});

export const FeedbackReplied = defineEvent({
  kind: 'feedback replied',
  version: 1,
  intent: 'A manager answered an item.',
  payload: z.object({ feedbackId: RecordId, by: StaffId, reply: ReplyText }),
  traits: GROUP_KIND,
});

export const FeedbackGithubIssueRequested = defineEvent({
  kind: 'feedback github issue requested',
  version: 1,
  intent: 'A manager asked for a GitHub issue for an item; the open-github-issue process opens it.',
  payload: z.object({ feedbackId: RecordId }),
  traits: GROUP_KIND,
});

export const FeedbackSentToGithub = defineEvent({
  kind: 'feedback sent to github',
  version: 1,
  intent: 'The issue for an item opened on GitHub: its number and address.',
  payload: z.object({ feedbackId: RecordId, number: z.number().int().min(1), url: IssueUrl }),
  traits: GROUP_KIND,
});

export const FeedbackGithubIssueNotOpened = defineEvent({
  kind: 'feedback github issue not opened',
  version: 1,
  intent: 'No issue opened for an item, and why; a manager may ask again.',
  payload: z.object({ feedbackId: RecordId, reason: IssueNotOpened }),
  traits: GROUP_KIND,
});

export const FeedbackToolkitSet = defineEvent({
  kind: 'feedback toolkit set',
  version: 1,
  intent: 'A manager chose who sees the feedback toolkit.',
  payload: z.object({ mode: ToolkitMode }),
  traits: GROUP_KIND,
});

export const FeedbackTesterAdded = defineEvent({
  kind: 'feedback tester added',
  version: 1,
  intent: 'A staff member became a tester.',
  payload: z.object({ staffId: StaffId }),
  traits: GROUP_KIND,
});

export const FeedbackTesterRemoved = defineEvent({
  kind: 'feedback tester removed',
  version: 1,
  intent: 'A staff member is no longer a tester.',
  payload: z.object({ staffId: StaffId }),
  traits: GROUP_KIND,
});

export const events = [
  FeedbackGiven,
  FeedbackStatusChanged,
  FeedbackReplied,
  FeedbackGithubIssueRequested,
  FeedbackSentToGithub,
  FeedbackGithubIssueNotOpened,
  FeedbackToolkitSet,
  FeedbackTesterAdded,
  FeedbackTesterRemoved,
] as const;
