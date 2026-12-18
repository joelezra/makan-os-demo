import type { ZodType, z } from 'zod';
import type { Actor, ActorKind } from '../actor.ts';
import { OWNER_ONLY, type StaffAccess, type StaffGate } from '../staff-access.ts';
import type { CommandId, GroupId, Instant, OutletId, StationId } from '../ids.ts';
import type { NoFreeTextCheck } from './event.ts';
import type { StationContext } from './station.ts';

/**
 * A command kind: one schema, parsed at the boundary, and the body the
 * decider receives is its output. A command may carry personal fields (a
 * phone on `start sign-up`, a name on `join`); commands are transient and
 * never stored, events are. Every string in a body is `personal()`, a brand
 * or a literal union (T02), so none is unclassified free text.
 *
 * `actorKinds` is authorisation data on the kind (spec obligation 1): who may
 * issue it. The public page is a `customer`; a process manager is `system`.
 * No CLI field here: the CLI derives its flags from `schema` (CLI standard s2).
 * What a command may emit and refuse is declared on the manifest, beside the
 * event kinds it names (kit/feature.ts).
 */
export interface CommandKind<K extends string, Body, A extends readonly ActorKind[] = readonly ActorKind[]> {
  readonly kind: K;
  readonly schema: ZodType<Body>;
  /** Kept literal, so the manifest can require a `publicLimit` exactly when `customer` is in it (kit/feature.ts). */
  readonly actorKinds: A;
  /** Prose for `--help` and the agent tool description. One line. */
  readonly intent: string;
  /**
   * Who of the staff may issue it, when `staff` is among its actor kinds (staff-access.ts): the owner only,
   * unless it names outlet managers and where its outlet is (R5, R6). The runtime gates on it before `decide`.
   */
  readonly staff: StaffGate<Body>;
  /** Body fields, not ids, whose value the command outcome log keeps (a source tag): never a personal field. Ids are kept without asking. */
  readonly logged: readonly string[];
  /** Our ops issue it on a deployed cloud with OPS_TOKEN, as the system actor of process OPS_PROCESS; that actor issues nothing else. */
  readonly ops?: true;
  /**
   * The most bytes one request body of this command holds, past the cloud's 64 KB for every other route: a whole
   * import file in one request. Only on a command no public caller issues (LARGE_BODY_ACTOR_KINDS) and whose
   * outlet is not in its body, so the cloud authorises its caller before it reads a byte; at most MOST_COMMAND_BODY_BYTES.
   */
  readonly maxBodyBytes?: number;
}

/** The most bytes any command may declare as its `maxBodyBytes`. */
export const MOST_COMMAND_BODY_BYTES = 2 * 1024 * 1024;

/**
 * The actor kinds a command that declares `maxBodyBytes` may name: none is public. A customer (the public page),
 * a member (a pass from public sign-up) and a device (a station login on a public kiosk) never send a large body.
 */
export const LARGE_BODY_ACTOR_KINDS = ['staff', 'supervised', 'system'] as const satisfies readonly ActorKind[];
type LargeBodyActorKind = (typeof LARGE_BODY_ACTOR_KINDS)[number];

/**
 * Why a command's `maxBodyBytes` cannot stand, or null: a size that is no whole number of bytes from 1 to the
 * ceiling, an actor kind outside LARGE_BODY_ACTOR_KINDS, or a gate that reads its outlet from the body, which
 * no gate can read before the body is. defineCommand refuses one, and the registry one that reached it past
 * defineCommand (a spread, a cast).
 */
export function bodySizeProblem(command: Pick<AnyCommandKind, 'actorKinds' | 'staff' | 'maxBodyBytes'>): string | null {
  const { maxBodyBytes, actorKinds, staff } = command;
  if (maxBodyBytes === undefined) return null;
  if (!(Number.isSafeInteger(maxBodyBytes) && maxBodyBytes > 0 && maxBodyBytes <= MOST_COMMAND_BODY_BYTES)) return `declares maxBodyBytes ${String(maxBodyBytes)}: a whole number of bytes from 1 to ${String(MOST_COMMAND_BODY_BYTES)}`;
  const open = actorKinds.find((kind) => !LARGE_BODY_ACTOR_KINDS.some((large) => large === kind));
  if (open !== undefined) return `declares maxBodyBytes, but a ${open} may issue it: only a command of ${LARGE_BODY_ACTOR_KINDS.join(', ')} takes a large body`;
  if ('outlet' in staff && 'in' in staff.outlet && staff.outlet.in === 'body') return 'declares maxBodyBytes, but its outlet is in its body: its caller must be authorised before the body is read';
  return null;
}

/** The process our ops act as: the system actor an `Authorization: Ops <token>` request is, on an `ops` command only. */
export const OPS_PROCESS = 'ops';

/**
 * The schema keeps its own type on the kind (`& { schema: S }`), so a
 * caller that writes the command's input (a check, the page) is typed by
 * `z.input` of it, not only the decider by its output.
 */
export function defineCommand<const K extends string, const A extends readonly ActorKind[], S extends ZodType>(spec: {
  kind: K;
  intent: string;
  actorKinds: A;
  staff?: StaffGate<z.output<S>>;
  logged?: readonly (keyof z.output<S> & string)[];
  ops?: true;
  /** A command a public caller may issue declares none: its body stays within the cloud's 64 KB. */
  maxBodyBytes?: [Exclude<A[number], LargeBodyActorKind>] extends [never] ? number : never;
  schema: S & NoFreeTextCheck<z.output<S>, 'a command body'>;
}): CommandKind<K, z.output<S>, A> & { readonly schema: S } {
  if (spec.ops === true && (spec.actorKinds.length !== 1 || spec.actorKinds[0] !== 'system')) throw new Error(`command '${spec.kind}' is for our ops, so its only actor kind is system`);
  const { maxBodyBytes } = spec;
  const staff = spec.staff ?? OWNER_ONLY;
  const sizeProblem = bodySizeProblem({ actorKinds: spec.actorKinds, staff, ...(maxBodyBytes !== undefined && { maxBodyBytes }) });
  if (sizeProblem !== null) throw new Error(`command '${spec.kind}' ${sizeProblem}`);
  // A schema's output is z.output of it by definition; tsc cannot relate a generic S to ZodType<z.output<S>>.
  const schema = spec.schema as S & ZodType<z.output<S>>;
  return Object.freeze({ kind: spec.kind, intent: spec.intent, actorKinds: spec.actorKinds, staff, logged: spec.logged ?? [], ...(spec.ops === true && { ops: true }), ...(maxBodyBytes !== undefined && { maxBodyBytes }), schema });
}

/**
 * Whether this kind of actor may issue the command: its kind among the command's, and our ops only an ops command.
 * A staff member is gated further by the command's `staff` gate against the account's access (`gateCommand`),
 * which the runtime reads from the staff list: never by the role an actor names.
 */
export function mayIssue(command: Pick<AnyCommandKind, 'actorKinds' | 'ops'>, actor: Actor): boolean {
  if (actor.kind === 'system' && actor.process === OPS_PROCESS && command.ops !== true) return false;
  return command.actorKinds.includes(actor.kind);
}

/** What a caller sends for a command: the input of its schema (a phone as typed, not the parsed Phone). */
export type InputOf<C extends AnyCommandKind> = C extends { readonly schema: infer S extends ZodType } ? z.input<S> : unknown;

export type AnyCommandKind = CommandKind<string, unknown>;

export type BodyOf<C extends AnyCommandKind> = C extends CommandKind<string, infer B> ? B : never;
export type CommandOf<C extends AnyCommandKind> = C extends CommandKind<infer K, infer B> ? { readonly kind: K; readonly body: B } : never;

export { cliName } from '../client.ts';

/**
 * A command as issued: body plus who, when, where. The executor builds it; the
 * decider reads `issuedAt` instead of a clock and `actor` instead of a session.
 * `outletId` is present only for outlet-scoped commands; CRM has none at the pilot.
 * `station` is the bound station the request came from (a `Station` token), whoever the actor is:
 * staff signed in on a cashier station, or the station itself as the `device` actor.
 */
export interface Issued<C extends { readonly kind: string; readonly body: unknown }> {
  readonly kind: C['kind'];
  readonly body: C['body'];
  readonly commandId: CommandId;
  readonly groupId: GroupId;
  readonly outletId?: OutletId;
  readonly actor: Actor;
  readonly station?: StationId;
  readonly issuedAt: Instant;
  /** The staff access the runtime's gate admitted the command on (R6), when the actor is staff: a decider that reads an outlet from state holds an outlet manager to it (`bind station`). */
  readonly access?: StaffAccess;
  /** Set by the station executor on a command decided at a station (RATIONALE 3.1): read it through `atStation`, never set it. */
  readonly stationContext?: StationContext;
}
