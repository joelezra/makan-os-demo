import { z } from 'zod';
import { Actor, CommandId, EventId, Instant, OutletId, StationId, cliName, objectFields, type AnyCommandKind, type GroupId, type Registry } from '@makan/contracts';
import type { Outcome } from './group-runtime.ts';

/**
 * The command outcome log (blueprint ruling R-002): one row per answered
 * command, refusals included, beside the event log and outside the group
 * stream. A refused attempt changes no state, so it is no event; without this
 * row it would be lost at the moment it happened. Fraud (card-code
 * enumeration, a double redeem per staff), broken promises at the counter
 * (`outside its days and hours` per business day) and every funnel's
 * denominator are read from here.
 *
 * Nothing personal: the body is never kept. A row names the body fields given
 * and keeps the value only of a field that is an id (a UUID) or that its
 * command declares `logged` (a source tag), and never of a personal field.
 * Codes, passes and card codes are bearer secrets and stay out.
 */
const ANSWERS = ['accepted', 'refused', 'not allowed', 'invalid', 'unknown command', 'unauthenticated', 'error'] as const;
const AnswerKind = z.enum(ANSWERS);

/** Rows and rejection counts are kept this long, then the dispatcher's poll deletes them (Joel, 2026-10-28). */
const OUTCOME_RETENTION_YEARS = 3;
const KIND_MAX = 64;
/** The kind a row keeps for a command no feature declares: the caller's own text never reaches the log. */
export const UNKNOWN_KIND = 'unknown';

const Ref = z.union([z.string(), z.array(z.string())]);
const Detail = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));

export const CommandOutcomeRow = z.object({
  /** The log's own order: newest first when listed, and the cursor `after` pages by. */
  position: z.string(),
  /** The caller's, else one minted for a command that reached its decider; null for an answer before that (`not allowed`, `invalid`, unknown) when the caller sent no valid one. */
  commandId: CommandId.nullable(),
  kind: z.string(),
  /** The feature declaring the kind; null for an unknown command. */
  feature: z.string().nullable(),
  /** Null when no actor could be made of the request (`unauthenticated`). */
  actor: Actor.nullable(),
  stationId: StationId.nullable(),
  /** The outlet of the events an accepted command appended, when outlet-scoped. */
  outletId: OutletId.nullable(),
  issuedAt: Instant,
  decidedAt: Instant,
  latencyMs: z.number().int().min(0),
  outcome: AnswerKind,
  /** A declared refusal, or the reason a caller was not let in. */
  refusal: z.string().nullable(),
  detail: Detail.nullable(),
  /** The ids the body named, by field: `voucherId`, `campaignId`, `printRun`... Empty when the body did not parse or was never read (`not allowed`, an unknown command). */
  refs: z.record(z.string(), Ref),
  /** The names of the body fields given, never their values. */
  fields: z.array(z.string()),
  /** For `invalid`: the paths of the fields that did not parse. */
  invalid: z.array(z.string()),
  eventIds: z.array(EventId),
  /** The same command id answered again from its stored events (a retry). */
  replayed: z.boolean(),
});
export type CommandOutcomeRow = z.infer<typeof CommandOutcomeRow>;
export type NewCommandOutcome = Omit<CommandOutcomeRow, 'position'>;

/** What `pos outcomes` and `GET /api/g/:groupId/outcomes` take: each field given narrows the rows. */
export const OutcomeQuery = z.object({
  /** The kind as declared (`redeem voucher`) or as the CLI spells it (`redeem-voucher`). */
  kind: z.string().min(1).max(KIND_MAX).optional(),
  outcome: AnswerKind.optional(),
  refusal: z.string().min(1).max(KIND_MAX).optional(),
  limit: z.number().int().min(1).max(500).optional(),
  after: z.string().regex(/^\d+$/).optional(),
});
export type OutcomeQuery = z.infer<typeof OutcomeQuery>;

/** An answer the runtime did not decide: the HTTP layer or a target turned the caller away before an actor existed. */
export type TurnedAway = { readonly outcome: 'unauthenticated'; readonly refusal: string } | { readonly outcome: 'invalid'; readonly issues: readonly { path: string; message: string }[] };

export interface Answered {
  readonly groupId: GroupId;
  readonly kind: string;
  readonly command: { readonly feature: string; readonly kind: AnyCommandKind } | undefined;
  readonly actor: Actor | null;
  readonly commandId: CommandId | null;
  readonly station: StationId | undefined;
  /** The raw body as sent: only its top-level field names are read. */
  readonly sent: unknown;
  /** The body as its schema parsed it, when it did. */
  readonly parsed: unknown;
  readonly issuedAt: Instant;
  readonly decidedAt: Instant;
  /** `error`: a decider or the store threw; the row keeps no message and no stack, which may hold a value. */
  readonly answer: (Exclude<Outcome, { readonly outcome: 'unknown group' }> & { readonly replayed?: true; readonly deferred?: readonly EventId[] }) | TurnedAway | { readonly outcome: 'error' };
}

export function outcomeRowOf(a: Answered): NewCommandOutcome {
  const base = {
    commandId: a.commandId,
    kind: a.command === undefined ? UNKNOWN_KIND : a.kind,
    feature: a.command?.feature ?? null,
    actor: a.actor,
    stationId: a.station ?? null,
    outletId: null,
    issuedAt: a.issuedAt,
    decidedAt: a.decidedAt,
    latencyMs: Math.max(0, Date.parse(a.decidedAt) - Date.parse(a.issuedAt)),
    outcome: a.answer.outcome,
    refusal: null,
    detail: null,
    refs: a.command === undefined ? {} : refsOf(a.command.kind, a.parsed),
    fields: a.command === undefined ? [] : fieldNames(a.command.kind, a.sent),
    invalid: [],
    eventIds: [],
    replayed: false,
  } satisfies NewCommandOutcome;
  const { answer } = a;
  switch (answer.outcome) {
    case 'accepted':
      return {
        ...base,
        outletId: answer.events.map(outletOf).find((id) => id !== null) ?? null,
        eventIds: [...answer.events.map((event) => event.eventId), ...(answer.deferred ?? [])],
        replayed: answer.replayed === true,
      };
    case 'refused':
      return { ...base, refusal: answer.refusal, detail: answer.detail ?? null };
    case 'unauthenticated':
      return { ...base, refusal: answer.refusal };
    case 'invalid':
      return { ...base, invalid: answer.issues.map((issue) => issue.path) };
    case 'not allowed':
    case 'unknown command':
    case 'error':
      return base;
  }
}

/** The query as the store filters rows: a kind in the CLI's spelling becomes the declared kind. */
export function outcomeFilterOf(query: OutcomeQuery, registry: Registry): Readonly<Record<string, string>> {
  const declared = query.kind === undefined ? undefined : (registry.features.flatMap((feature) => Object.keys(feature.commands)).find((kind) => cliName(kind) === cliName(query.kind ?? '')) ?? query.kind);
  return { ...(declared !== undefined && { kind: declared }), ...(query.outcome !== undefined && { outcome: query.outcome }), ...(query.refusal !== undefined && { refusal: query.refusal }) };
}

/** The years-ago instant before which rows and rejection counts are deleted. */
export function outcomeRetentionCutoff(now: Instant): Instant {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - OUTCOME_RETENTION_YEARS);
  return Instant.parse(cutoff.toISOString());
}

function outletOf(event: object): OutletId | null {
  const parsed = OutletId.safeParse((event as { readonly outletId?: unknown }).outletId);
  return parsed.success ? parsed.data : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** The ids a parsed body names, and the fields its command declares logged; never a personal field. */
function refsOf(command: AnyCommandKind, parsed: unknown): Record<string, string | string[]> {
  if (typeof parsed !== 'object' || parsed === null) return {};
  const shapes = objectFields(command.schema);
  const logged = new Set<string>(command.logged);
  const refs: Record<string, string | string[]> = {};
  for (const [field, value] of Object.entries(parsed)) {
    if (shapes?.get(field)?.personal !== false) continue;
    if (isId(value) || (logged.has(field) && typeof value === 'string')) refs[field] = value;
    else if (Array.isArray(value) && value.length > 0 && value.every(isId)) refs[field] = [...value];
  }
  return refs;
}

/** The fields of the command's schema the caller sent; a name the schema does not declare is the caller's text and stays out. */
function fieldNames(command: AnyCommandKind, sent: unknown): string[] {
  if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) return [];
  const declared = objectFields(command.schema);
  return Object.keys(sent).filter((name) => declared?.has(name) === true && (sent as Record<string, unknown>)[name] !== undefined);
}
