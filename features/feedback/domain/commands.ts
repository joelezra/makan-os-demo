import { z } from 'zod';
import { ENVIRONMENTS, Instant, LanguageCode, MarketCode, RecordId, SHARED_GATE, StaffId, defineCommand } from '@makan/contracts';
import {
  FEEDBACK_KINDS,
  FEEDBACK_LIMITS,
  MEDIA_ID_PATTERN,
  MEDIA_SLOT_NAMES,
  MEDIA_TYPES,
  PROBLEM_KINDS,
  SETTABLE_STATUSES,
  STEP_KINDS,
  STEP_ROLES,
  TOOLKIT_MODES,
  type MediaSlot,
} from './values.ts';

/** What the tester wrote: required, the one free text an item carries. */
export const FeedbackText = z.string().trim().min(1).max(FEEDBACK_LIMITS.description).brand<'FeedbackText'>();
/** A manager's answer to an item, which the tester reads under My feedback. */
export const ReplyText = z.string().trim().min(1).max(FEEDBACK_LIMITS.reply).brand<'FeedbackReply'>();
/** A step's or a problem's words, already scrubbed by the toolkit (values.ts `scrub`). */
const ContextLabel = z.string().max(FEEDBACK_LIMITS.label).brand<'ContextLabel'>();
const ContextText = z.string().max(FEEDBACK_LIMITS.text).brand<'ContextText'>();
/** A path of the app, its query reduced to the safe keys (values.ts `cleanPath`). */
export const ContextPath = z.string().regex(/^\/\S*$/).max(FEEDBACK_LIMITS.path).brand<'ContextPath'>();
const AppVersion = z.string().regex(/^[0-9A-Za-z.+_-]{1,40}$/).brand<'AppVersion'>();
/** The browser and system, as `Chrome 141 on macOS`. */
const BrowserName = z.string().regex(/^[0-9A-Za-z .()/_-]{1,60}$/).brand<'BrowserName'>();
const MediaId = z.string().regex(MEDIA_ID_PATTERN).brand<'MediaId'>();
/** An opened issue's address on GitHub. */
export const IssueUrl = z.url({ protocol: /^https$/ }).max(300).brand<'IssueUrl'>();

export const FeedbackKind = z.enum(FEEDBACK_KINDS);
export const ToolkitMode = z.enum(TOOLKIT_MODES);

const FeedbackStep = z.object({
  at: Instant,
  kind: z.enum(STEP_KINDS),
  label: ContextLabel,
  role: z.enum(STEP_ROLES).nullable(),
});

const FeedbackProblem = z.object({
  at: Instant,
  kind: z.enum(PROBLEM_KINDS),
  text: ContextText,
  /** A request's HTTP status, 0 when it never got an answer; null for anything but a request. */
  status: z.number().int().min(0).max(599).nullable(),
});

/** What the toolkit read off the page when the item was sent. Nothing a person typed, no name, no phone. */
export const FeedbackContext = z.object({
  path: ContextPath,
  /** The browser's clock when it was sent, beside the cloud's event time. */
  at: Instant,
  language: LanguageCode,
  market: MarketCode.nullable(),
  appVersion: AppVersion,
  environment: z.enum(ENVIRONMENTS),
  device: z.object({
    browser: BrowserName,
    touch: z.boolean(),
    width: z.number().int().min(0).max(20_000),
    height: z.number().int().min(0).max(20_000),
    pixelRatio: z.number().min(0.25).max(8),
  }),
  steps: z.array(FeedbackStep).max(FEEDBACK_LIMITS.steps),
  problems: z.array(FeedbackProblem).max(FEEDBACK_LIMITS.problems),
});

/** A stored picture, recording or voice note the item points at; the bytes live in the media store, never in the log. */
export const FeedbackMedia = z.object({
  mediaId: MediaId,
  slot: z.enum(MEDIA_SLOT_NAMES as readonly [MediaSlot, ...MediaSlot[]]),
  contentType: z.enum(MEDIA_TYPES),
  bytes: z.number().int().min(1),
  seconds: z.number().min(0).max(600).nullable(),
});

export const GiveFeedback = defineCommand({
  kind: 'give feedback',
  intent: 'Send a bug, an idea or a blocker from the screen in front of you, with what the toolkit captured.',
  actorKinds: ['staff'],
  /** Any staff member, owner or outlet manager, gives feedback; it acts on no outlet (staff-roles section 2: shared). */
  staff: SHARED_GATE,
  schema: z.object({
    kind: FeedbackKind,
    description: FeedbackText,
    media: z.array(FeedbackMedia).max(FEEDBACK_LIMITS.media),
    context: FeedbackContext,
  }),
});

export const ChangeFeedbackStatus = defineCommand({
  kind: 'change feedback status',
  intent: 'Move an item to seen, in progress, fixed or won\'t do.',
  actorKinds: ['staff'],
  schema: z.object({ feedbackId: RecordId, status: z.enum(SETTABLE_STATUSES) }),
});

export const ReplyToFeedback = defineCommand({
  kind: 'reply to feedback',
  intent: 'Answer an item; the tester reads it under My feedback.',
  actorKinds: ['staff'],
  schema: z.object({ feedbackId: RecordId, reply: ReplyText }),
});

export const SendFeedbackToGithub = defineCommand({
  kind: 'send feedback to github',
  intent: 'Open a GitHub issue for an item: its words and context, no media, a link back here.',
  actorKinds: ['staff'],
  schema: z.object({ feedbackId: RecordId }),
});

/** Why no issue opened: the tracker is not set up, it said no, it did not answer (in time), or the item is gone. */
export const IssueNotOpened = z.enum(['not configured', 'tracker refused', 'tracker down', 'timed out', 'no such feedback']);

export const MarkFeedbackSentToGithub = defineCommand({
  kind: 'mark feedback sent to github',
  intent: 'Record the issue the tracker opened for an item, or why none opened.',
  actorKinds: ['system'],
  schema: z.object({
    feedbackId: RecordId,
    outcome: z.discriminatedUnion('status', [
      z.object({ status: z.literal('opened'), number: z.number().int().min(1), url: IssueUrl }),
      z.object({ status: z.literal('not opened'), reason: IssueNotOpened }),
    ]),
  }),
});

export const SetFeedbackToolkit = defineCommand({
  kind: 'set feedback toolkit',
  intent: 'Choose who sees the feedback toolkit: staff outside production, testers in production too, or nobody.',
  actorKinds: ['staff'],
  schema: z.object({ mode: ToolkitMode }),
});

export const AddFeedbackTester = defineCommand({
  kind: 'add feedback tester',
  intent: 'Name a staff member a tester, who sees the toolkit in production when it is on for testers.',
  actorKinds: ['staff'],
  schema: z.object({ staffId: StaffId }),
});

export const RemoveFeedbackTester = defineCommand({
  kind: 'remove feedback tester',
  intent: 'Take a staff member off the testers.',
  actorKinds: ['staff'],
  schema: z.object({ staffId: StaffId }),
});

export const commands = [GiveFeedback, ChangeFeedbackStatus, ReplyToFeedback, SendFeedbackToGithub, MarkFeedbackSentToGithub, SetFeedbackToolkit, AddFeedbackTester, RemoveFeedbackTester] as const;
