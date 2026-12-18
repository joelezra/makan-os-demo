import type { ZodError, ZodType } from 'zod';
import {
  CommandId,
  bearerCodeOf,
  cliName,
  authorityOf,
  DECIDED_AT_THE_STATION,
  NOT_IN_YOUR_EDITION,
  gateCommand,
  mayIssue,
  runsIn,
  OutletId,
  StaffId,
  StockLocationId,
  staffReadRule,
  type Actor,
  type AnyFeature,
  type HeldStockLocations,
  type NamedStockLocation,
  type GateRefusal,
  type NamedOutlet,
  type Pillar,
  type StaffAccess,
  type StaffGate,
  type AnyProjection,
  type BearerMint,
  type BearerResolve,
  type KeyedSecretField,
  type Emitted,
  type EventId,
  type LoadedState,
  type StateSpec,
  type GroupId,
  type IdMinter,
  Instant,
  type KindTraits,
  type RecordWrite,
  type Registry,
  type SetMediaSlotBody,
  type StationId,
  type StockStationReads,
  type StoredEvent,
} from '@makan/contracts';
import type { GroupStreamTx, KeptStaffAccount, ProjectionRows, RejectionCount, Store } from '../store/store.ts';
import { outletTradingModes, tradingStampOf } from '../trading.ts';
import { OutcomeQuery, UNKNOWN_KIND, outcomeFilterOf, outcomeRowOf, type CommandOutcomeRow, type NewCommandOutcome, type TurnedAway } from './outcome-log.ts';

/**
 * The group runtime: the cloud's one way to change state and the one way to
 * read it. Every caller (public page route, command center route, CLI
 * --emulator target, the process dispatcher, Playwright through HTTP) goes
 * through `execute` and `query`. This is the module that makes the rest thin.
 *
 * execute(groupId, actor, request):
 *   0. the group was never opened -> 'unknown group', counted, nothing decided or logged (R-022)
 *   1. look the kind up in the registry; unknown -> Outcome 'unknown command'
 *   2. actor.kind in command.actorKinds, else -> 'not allowed', before the body is read, so a caller who may
 *      not issue the kind costs no parsing; a staff actor's access is read from the staff list (R11, never the
 *      role the actor names): none (an ended or unknown account), or a role the command's gate leaves out ->
 *      'not allowed', or 'owner only' where the gate says so
 *   2d. a command of a feature whose pillar the group's edition lacks (registry `edition()`; none set runs every
 *       pillar, a kernel feature runs in every edition) -> refused 'not in your edition', before the body is read
 *   2c. after the body parses, the outlet the command acts on (its gate says where: a body field, the station
 *       it came through, or shared) against an outlet manager's outlets -> 'outside your outlets' (R6);
 *       a refused command emits nothing, and the decider gets the access it was admitted on (`Issued.access`)
 *   2a. a command decided at the station (`authority: 'station'`) -> refused 'decided at the station', nothing written
 *   2b. bearer codes (kit/bearer-code.ts), when the feature declares the kind: the fields the cloud fills are
 *       dropped from the body whatever the caller sent; a scanned code is taken out and swapped for what
 *       the store's index says it names (or null), so no code goes further than this step; a mint
 *       command gets the keys of codes drawn here, and the codes ride back on the accepted answer, once;
 *       keyed secrets (kit/keyed-secret.ts) likewise: a secret a person typed is swapped for its keyed hash
 *   3. parse `request.body` with the kind's schema; failure -> 'invalid'; the media slots command (kit/media.ts
 *      MediaSlotsJoin) naming a slot no feature declares single -> 'invalid' too
 *   4. store.withGroupStream(groupId, tx):
 *        a. tx.receiptOf(commandId, issuer, kind, body): 'same' -> return this issuer's events under the id (idempotent
 *           replay); 'other' -> 'invalid'. With no receipt (a command from before receipts, or past RECEIPT_HOURS), this
 *           issuer's events replay when this kind emits them all, but never a customer's; events of another issuer ->
 *           'invalid' for a client, ignored for a system command. An accepted command keeps its receipt (tx.keepReceipt).
 *        b. handler = feature.decider[kind]; state = tx.load(groupId, handler.load(issued))
 *        c. decision = handler.decide(state, issued)
 *        d. refused -> return the refusal (nothing written to the stream)
 *        e. stamp envelopes: eventId minted, streamId = groupId, commandId, actor, eventTime = issuedAt, and an
 *           outlet-scoped event its outlet's trading stamp (live, or test at the first test epoch: trading.ts)
 *        f. stored = tx.append(events); tx.writeRecords(decision.records); tx.project(registry.projections(), stored)
 *   5. append the answer, whatever it was, to the command outcome log (outcome-log.ts), outside the transaction;
 *      a decider or store error is logged as `error` and then rethrown
 *   6. wake the process dispatcher (best effort; the cursor makes it safe to miss)
 *   7. return accepted with the stored events
 *
 * There is no per-feature step: no resolver, no binding file. A feature that
 * needs a record looks it up in its handler's `load`, and the store resolves
 * it under the lock.
 *
 * Idempotency: same commandId twice -> same events back, nothing appended
 * (make-operations-idempotent). Crash after commit, before the reply -> the
 * client retries with the same commandId and gets the committed events.
 *
 * Personal data: `request.body` may carry it; `Outcome` never does (events
 * cannot, by type). The runtime logs kinds and ids, never bodies.
 */
export interface GroupRuntime {
  execute(groupId: GroupId, actor: Actor, request: CommandRequest): Promise<Outcome>;
  /**
   * The answer to this caller for this command before its body is read, logged as `execute` logs it, or null
   * when only the body can refuse them now: the gate `execute` runs first, run alone. The HTTP layer asks it
   * before it reads the body of a command that declares `maxBodyBytes` (http/commands.ts); `execute` runs the
   * gate again on the body it then reads, so a role ended in between is still refused.
   */
  admit(groupId: GroupId, actor: Actor, request: Omit<CommandRequest, 'body' | 'credentials'>): Promise<Outcome | null>;
  /**
   * Projection rows for `pos <feature> show <projection>` and the command center. Query parsed with the projection's query schema.
   * A projection of a feature whose pillar the group's edition does not run is refused `not in your edition`, after the actor
   * kind's check and before the query is parsed, as `execute` refuses its commands; a kernel feature's is always read.
   */
  query(groupId: GroupId, actor: Actor, feature: string, projection: string, query: unknown): Promise<QueryResult>;
  /** Append the events deferred commands left in the group's inbox, under the lock, in one transaction; answers how many. The dispatcher runs it. */
  drainInbox(groupId: GroupId): Promise<number>;
  /** Log a command the caller's boundary answered before an actor existed (an unknown member pass or station, a body that is not JSON). */
  turnAway(groupId: GroupId, request: CommandRequest, answer: TurnedAway): Promise<void>;
  /** The command outcome log, newest first: an owner's or the system's read (R8). */
  outcomes(groupId: GroupId, actor: Actor, query: unknown): Promise<OutcomesResult>;
  /** What the log keeps no row for, counted per reason, route and hour, newest first: requests for an unknown group, and the ones the per-IP limits turned away. An owner of `groupId` or the system reads it. */
  rejections(groupId: GroupId, actor: Actor): Promise<RejectionsResult>;
  /**
   * What a staff account may reach, read from the staff list now (R11): its role and outlets, or null for an
   * account that is ended or that the group never added. The one source every gate reads, the HTTP layer's too.
   */
  staffAccess(groupId: GroupId, staffId: StaffId): Promise<StaffAccess | null>;
  /** The pillars the group's edition turns on, read now, or null when none is set and it runs every pillar: what `execute` refuses a command by, `query` a read by, the dispatcher runs a process or a schedule by, and the staff session lists the features of. */
  pillarsOn(groupId: GroupId): Promise<readonly Pillar[] | null>;
  /** The registry this runtime serves; the HTTP layer builds its routes from it. */
  readonly registry: Registry;
}

export interface CommandRequest {
  readonly kind: string;
  readonly body: unknown;
  /** Client-generated for idempotency; the runtime mints one when absent (CLI without --command-id, the public page's first try). */
  readonly commandId?: string;
  /** The bound station the command came through (auth/actor.ts): the decider reads the outlet from it. */
  readonly station?: StationId;
  /**
   * A new password hash for the account the command's staff events touch
   * (auth/staff-accounts.ts, a reset): written in the transaction that
   * appends them, so the log never holds a reset the hash missed (G60). Never
   * logged, and never in an event.
   */
  readonly credentials?: { readonly staffId: StaffId; readonly passwordHash: string };
}

export type Outcome =
  /** `minted`: the bearer codes drawn for this command, in the order of their keys; on the first answer only, never on a retry's (kit/bearer-code.ts). */
  | { readonly outcome: 'accepted'; readonly events: readonly StoredEvent[]; readonly minted?: readonly string[] }
  /** `refusal` is one of the feature's declared refusals (manifest `refuses`); the page and the CLI switch on it. */
  | { readonly outcome: 'refused'; readonly refusal: string; readonly detail?: Readonly<Record<string, string | number | boolean>> }
  | { readonly outcome: 'invalid'; readonly issues: readonly { path: string; message: string }[] }
  | { readonly outcome: 'not allowed'; readonly actorKind: Actor['kind'] }
  | { readonly outcome: 'unknown command'; readonly kind: string }
  /** No one opened the group: nothing was decided, and the request is only counted (R-022). */
  | { readonly outcome: 'unknown group' };


export type QueryResult =
  | { readonly outcome: 'rows'; readonly rows: readonly object[]; readonly projection: AnyProjection }
  | { readonly outcome: 'invalid'; readonly issues: readonly { path: string; message: string }[] }
  | { readonly outcome: 'not allowed'; readonly actorKind: Actor['kind'] }
  | Extract<Outcome, { readonly outcome: 'refused' }>
  | { readonly outcome: 'unknown projection'; readonly feature: string; readonly projection: string };

export type OutcomesResult =
  | { readonly outcome: 'rows'; readonly rows: readonly CommandOutcomeRow[] }
  | { readonly outcome: 'invalid'; readonly issues: readonly { path: string; message: string }[] }
  | { readonly outcome: 'not allowed'; readonly actorKind: Actor['kind'] };

/** An answer as the runtime holds it, for a group that exists: a replay is marked, and a deferred command's events are named, not yet stored. */
type Answer = Exclude<Outcome, { readonly outcome: 'unknown group' }> & { readonly replayed?: true; readonly deferred?: readonly EventId[] };

/** What `decide` answers: an answer, or the error a decider or the store threw, which the log keeps before it is rethrown. */
type Decided = Answer | { readonly outcome: 'error'; readonly error: unknown };

export type RejectionsResult = { readonly outcome: 'rows'; readonly rows: readonly RejectionCount[] } | { readonly outcome: 'not allowed'; readonly actorKind: Actor['kind'] };


export interface GroupRuntimeDeps {
  readonly store: Store;
  readonly registry: Registry;
  readonly ids: IdMinter;
  readonly clock: () => Instant;
  /** Called after a commit so the dispatcher runs without waiting for its poll. */
  readonly onCommitted?: (groupId: GroupId) => void;
  /**
   * The bearer token a deployment issues ops staff commands with (STAFF_DEV_TOKEN): an owner of its one group
   * by configuration, with no account. Never set where `fromProcessEnv` refuses it (production, a real SMS sender).
   */
  readonly devOwner?: { readonly groupId: GroupId; readonly staffId: StaffId };
}

/** Rows a `show` answers when its query names no `limit`. */
const DEFAULT_LIMIT = 100;
const MOST_LOCATIONS_AT_AN_OUTLET = 500;

export function groupRuntime(deps: GroupRuntimeDeps): GroupRuntime {
  const { store, registry, ids, clock, onCommitted } = deps;

  const staffList = registry.staffAccounts();
  /** The access a staff account holds now, read from the staff list on every request (R11). */
  const staffAccess = async (groupId: GroupId, staffId: StaffId): Promise<StaffAccess | null> => {
    if (deps.devOwner !== undefined && deps.devOwner.groupId === groupId && deps.devOwner.staffId === staffId) return { role: 'owner' };
    if (staffList === undefined) return null;
    const held = await store.projections.get(staffList.projection, groupId, staffId);
    return held === undefined ? null : staffList.accessOf(held);
  };
  const editionJoin = registry.edition();
  const pillarsOn = async (groupId: GroupId): Promise<readonly Pillar[] | null> => {
    if (editionJoin === undefined) return null;
    const held = await store.projections.get(editionJoin.projection, groupId, editionJoin.key);
    return held === undefined ? null : editionJoin.pillarsOf(held);
  };
  /** An owner of the group, or the system, reads the log and the rejections (R8). */
  const readsTheLog = async (groupId: GroupId, actor: Actor): Promise<boolean> => actor.kind === 'system' || (actor.kind === 'staff' && (await staffAccess(groupId, actor.staffId))?.role === 'owner');
  /** Sign-in's accounts follow the staff list in the transaction that folded its events (section 3): role, end, and sessions ended by a reset or an end (R11). */
  const keepAccounts = async (tx: GroupStreamTx, groupId: GroupId, stored: readonly StoredEvent[], credentials: CommandRequest['credentials']): Promise<void> => {
    if (staffList === undefined) {
      if (credentials !== undefined) throw new Error('a password hash came with a command, but the registry has no staff list to keep it');
      return;
    }
    const consumed = new Set(staffList.projection.consumes.map((kind) => kind.kind));
    const ending = new Set(staffList.endsSessions.map((kind) => kind.kind));
    const touched = new Map<string, boolean>();
    for (const event of stored) {
      if (!consumed.has(event.kind)) continue;
      const key = staffList.projection.keyOf(event);
      if (key === null) continue;
      touched.set(key, (touched.get(key) ?? false) || ending.has(event.kind));
    }
    const kept: KeptStaffAccount[] = [];
    for (const [key, endSessions] of touched) {
      const held = await tx.projections.get(staffList.projection, groupId, key);
      const account = held === undefined ? null : staffList.accountOf(held);
      const staffId = StaffId.safeParse(key);
      if (account === null || !staffId.success) throw new Error(`staff-list holds no account '${key}' after folding its events`);
      const passwordHash = credentials?.staffId === staffId.data && endSessions ? credentials.passwordHash : undefined;
      kept.push({ staffId: staffId.data, role: account.role, endedAt: account.endedAt, endSessions, ...(passwordHash !== undefined && { passwordHash }) });
    }
    // A hash whose account no event here ends the sessions of is never written: the transaction rolls back rather than log a reset without it.
    if (credentials !== undefined && !kept.some((account) => account.passwordHash !== undefined)) throw new Error(`'${stored[0]?.kind ?? 'no event'}' did not reset the account the password hash is for`);
    if (kept.length > 0) await tx.keepStaffAccounts(groupId, kept);
  };
  /** The outlet a bound station trades at, from the feature that binds stations; undefined for a station the group never bound. */
  const stationOutlet = async (groupId: GroupId, stationId: StationId): Promise<OutletId | undefined> => {
    for (const feature of registry.features) {
      const join = feature.stationPass;
      if (join === undefined) continue;
      const [bound] = await store.projections.list(join.projection, groupId, { limit: 1, filter: join.boundFilterOf(stationId) });
      if (bound !== undefined) return join.outletOf(bound) ?? undefined;
    }
    return undefined;
  };
  const stationStockLocation = async (groupId: GroupId, stationId: StationId): Promise<string | undefined> => {
    for (const feature of registry.features) {
      const join = feature.stationPass;
      if (join === undefined) continue;
      const [bound] = await store.projections.list(join.projection, groupId, { limit: 1, filter: join.boundFilterOf(stationId) });
      if (bound !== undefined) return join.stockLocationOf(bound) ?? undefined;
    }
    return undefined;
  };
  /** The outlet a command acts on, from where its gate says (R6): a body field, the station it came through, or none (shared); an outlet not found is `unresolved`, which refuses an outlet manager. */
  const namedOutlet = async (gate: StaffGate, groupId: GroupId, body: unknown, station: StationId | undefined): Promise<NamedOutlet> => {
    if (!('outlet' in gate)) return { unresolved: true };
    const where = gate.outlet;
    if ('shared' in where) return { shared: true };
    if ('fromStation' in where) {
      const outletId = station === undefined ? undefined : await stationOutlet(groupId, station);
      return outletId === undefined ? { unresolved: true } : { outletId };
    }
    // No request carries an envelope outlet to the cloud: such a command names none here.
    if (where.in === 'envelope') return { unresolved: true };
    const named: unknown = typeof body === 'object' && body !== null ? Object.entries(body).find(([field]) => field === where.field)?.[1] : undefined;
    const outletId = OutletId.safeParse(named);
    return outletId.success ? { outletId: outletId.data } : { unresolved: true };
  };

  const locationsJoin = registry.features.find((feature) => feature.stockLocations !== undefined)?.stockLocations;
  const locationOf = async (groupId: GroupId, stockLocationId: unknown): Promise<NamedStockLocation> => {
    const id = StockLocationId.safeParse(stockLocationId);
    if (!id.success || locationsJoin === undefined) return { unresolved: true };
    const held = await store.projections.get(locationsJoin.projection, groupId, id.data);
    return held === undefined ? { unresolved: true } : { stockLocationId: id.data, outletId: locationsJoin.outletOf(held) };
  };
  const namedStockLocation = async (gate: StaffGate, feature: AnyFeature, groupId: GroupId, body: unknown): Promise<NamedStockLocation> => {
    if (!('stockLocation' in gate) || typeof body !== 'object' || body === null) return { unresolved: true };
    const fields = body as Readonly<Record<string, unknown>>;
    const where = gate.stockLocation;
    if (where.in === 'body') return locationOf(groupId, fields[where.field]);
    const list = feature.projections.find((projection) => projection.name === where.list);
    const key = fields[where.key];
    if (list === undefined || typeof key !== 'string') return { unresolved: true };
    const held = await store.projections.get(list, groupId, key);
    return locationOf(groupId, held === undefined ? undefined : (held as Readonly<Record<string, unknown>>)[where.field]);
  };
  const colleaguesOutlet = async (projection: AnyProjection, groupId: GroupId, crewMemberId: string): Promise<unknown> => {
    const join = projection.crewColleagues;
    if (join === undefined) return NO_HOLDER;
    const [own] = await store.projections.list(projection, groupId, { limit: 1, filter: { [join.crewField]: crewMemberId } });
    const outlet = own === undefined ? undefined : (own as Readonly<Record<string, unknown>>)[join.outletField];
    return typeof outlet === 'string' ? outlet : NO_HOLDER;
  };
  const heldLocations = async (groupId: GroupId, held: HeldStockLocations): Promise<readonly string[]> => {
    if ('stockLocationIds' in held) return held.stockLocationIds;
    if (locationsJoin === undefined) return [];
    const join = locationsJoin;
    const atOutlets = await Promise.all(held.ofOutlets.map((outletId) => store.projections.list(join.projection, groupId, { limit: MOST_LOCATIONS_AT_AN_OUTLET, filter: join.atOutletFilter(outletId) })));
    return atOutlets.flat().map((row) => (row as { readonly stockLocationId: string }).stockLocationId);
  };

  /** Whether the group was opened (R-022); a group never closes, so a yes is remembered. */
  const known = new Set<GroupId>();
  const opened = async (groupId: GroupId): Promise<boolean> => {
    if (known.has(groupId)) return true;
    if (!(await store.groups.exists(groupId))) return false;
    known.add(groupId);
    return true;
  };
  /** A request for a group id nobody opened is counted per route and hour, never a row, so a flood of made-up ids writes nothing it can grow. */
  const countUnknownGroup = (request: CommandRequest, at: Instant): Promise<void> => {
    const found = registry.commandKind(request.kind);
    return store.outcomes.countRejection('unknown group', found === undefined ? UNKNOWN_KIND : `${found.feature.name}/${cliName(request.kind)}`, at);
  };
  /** Append an answer to the outcome log, if its group was opened. */
  const keep = async (groupId: GroupId, request: CommandRequest, row: NewCommandOutcome): Promise<void> => {
    if (await opened(groupId)) await store.outcomes.append(groupId, row);
    else await countUnknownGroup(request, row.decidedAt);
  };

  /** What each command kind declares of bearer codes (kit/bearer-code.ts). */
  const bearer = new Map<string, { readonly mint?: BearerMint; readonly resolve?: BearerResolve; readonly fits?: (ref: unknown) => boolean }>();
  for (const feature of registry.features) {
    for (const mint of feature.bearerCodes?.mint ?? []) bearer.set(mint.command.kind, { ...bearer.get(mint.command.kind), mint });
    for (const resolve of feature.bearerCodes?.resolve ?? []) {
      bearer.set(resolve.command.kind, { ...bearer.get(resolve.command.kind), resolve, fits: fitsField(resolve.command.kind, resolve.command.schema, resolve.into) });
    }
  }
  const keyed = new Map<string, readonly { readonly field: KeyedSecretField; readonly fits: (typed: unknown) => boolean }[]>();
  for (const feature of registry.features) {
    for (const field of feature.keyedSecrets ?? []) {
      fitsField(field.command.kind, field.command.schema, field.into);
      keyed.set(field.command.kind, [...(keyed.get(field.command.kind) ?? []), { field, fits: fitsField(field.command.kind, field.command.schema, field.from) }]);
    }
  }
  const keyedBody = (groupId: GroupId, kind: string, body: unknown): unknown => {
    const declared = keyed.get(kind);
    if (declared === undefined || typeof body !== 'object' || body === null || Array.isArray(body)) return body;
    return declared.reduce<Readonly<Record<string, unknown>>>((fields, { field, fits }) => {
      const typed = fields[field.from];
      const rest = Object.fromEntries(Object.entries(fields).filter(([name]) => name !== field.from && name !== field.into));
      if (typed === undefined) return rest;
      if (typeof typed !== 'string' || !fits(typed)) return { ...rest, [field.from]: typed };
      return { ...rest, [field.into]: store.keyedSecret(groupId, field.purpose, typed) };
    }, body as Readonly<Record<string, unknown>>);
  };

  /**
   * The body as the schema may see it: without the code a caller scanned and without anything they put in a
   * field the cloud fills, and with the scanned code's name in its place. The code stops here.
   */
  const sealed = async (groupId: GroupId, kind: string, given: unknown): Promise<unknown> => {
    const body = keyedBody(groupId, kind, given);
    const declared = bearer.get(kind);
    if (declared === undefined || typeof body !== 'object' || body === null || Array.isArray(body)) return body;
    const { mint, resolve, fits } = declared;
    const fields = body as Readonly<Record<string, unknown>>;
    const own = new Set([mint?.into, resolve?.into, resolve?.from]);
    const rest = Object.fromEntries(Object.entries(fields).filter(([name]) => !own.has(name)));
    if (resolve === undefined) return rest;
    const scanned = fields[resolve.from];
    const code = typeof scanned === 'string' ? bearerCodeOf(scanned, resolve.prefix) : null;
    const named = code === null ? null : await store.codes.resolve(groupId, code);
    return { ...rest, [resolve.into]: named !== null && fits?.(named) === true ? named : null };
  };

  /**
   * Everything that refuses this caller this command without its body, in this order: the command, the actor
   * kind, the staff list's access, the role, a station's command; and, for a command that declares
   * `maxBodyBytes`, whose outlet is never in its body (kit/command.ts), the outlet too. `decide` runs it first;
   * `admit` runs it alone, before the HTTP layer reads such a command's body. `acting` is the actor as the log
   * names it: the role the staff list held, never the one a caller named.
   */
  const gateBeforeBody = async (
    groupId: GroupId,
    actor: Actor,
    request: Pick<CommandRequest, 'kind' | 'station'>,
  ): Promise<{ readonly acting: Actor } & ({ readonly refused: Answer } | { readonly found: NonNullable<ReturnType<Registry['commandKind']>>; readonly access: StaffAccess | undefined })> => {
    const found = registry.commandKind(request.kind);
    if (!found) return { acting: actor, refused: { outcome: 'unknown command', kind: request.kind } };
    const { command } = found;
    if (!mayIssue(command, actor)) return { acting: actor, refused: { outcome: 'not allowed', actorKind: actor.kind } };
    // A staff member's role, read from the staff list, against the command's gate (R5, R9, R11); the outlet below for a declared body size, else once the body parses.
    const access = actor.kind === 'staff' ? await staffAccess(groupId, actor.staffId) : undefined;
    if (access === null) return { acting: actor, refused: { outcome: 'not allowed', actorKind: actor.kind } };
    const acting = actor.kind === 'staff' && access !== undefined ? { ...actor, role: access.role } : actor;
    if (access !== undefined && !command.staff.roles.some((role) => role === access.role)) return { acting, refused: gateRefusal('refusal' in command.staff ? command.staff.refusal : 'not allowed', actor) };
    if (found.feature.pillar !== 'none' && !runsIn(found.feature.pillar, await pillarsOn(groupId))) return { acting, refused: { outcome: 'refused', refusal: NOT_IN_YOUR_EDITION } };
    // A station command is decided by the station that issues it, against its own stream (RATIONALE 3.1): the cloud never decides one.
    if (authorityOf(command) === 'station') return { acting, refused: { outcome: 'refused', refusal: DECIDED_AT_THE_STATION } };
    if (command.maxBodyBytes !== undefined && access !== undefined) {
      const gate = gateCommand(command.staff, access, await namedOutlet(command.staff, groupId, undefined, request.station), await namedStockLocation(command.staff, found.feature, groupId, undefined));
      if (!gate.admitted) return { acting, refused: gateRefusal(gate.refusal, actor) };
    }
    return { acting, found, access };
  };

  /** The answer to one command, with the command id, the body as sent less any bearer code, and the parsed body the outcome log reads. */
  const decide = async (
    groupId: GroupId,
    actor: Actor,
    request: CommandRequest,
    issuedAt: Instant,
  ): Promise<{ readonly outcome: Decided; readonly actor: Actor; readonly commandId: CommandId | null; readonly sent: unknown; readonly parsed: unknown; readonly minted?: readonly string[] }> => {
    const given = request.commandId === undefined ? undefined : commandIdGiven(request.commandId);
    const gated = await gateBeforeBody(groupId, actor, request);
    const { acting } = gated;
    const answer = (outcome: Decided, parsed?: unknown, sent: unknown = request.body) => ({ outcome, actor: acting, commandId: given ?? null, sent, parsed });
    if ('refused' in gated) return answer(gated.refused);
    const { found: { feature, command }, access } = gated;
    const entry = feature.commands[request.kind];
    const handler = feature.decider[request.kind];
    if (!entry || !handler) throw new Error(`${feature.name} declares '${request.kind}' without a handler`);
    // A store that cannot resolve or mint (no key set, the database down) is an error like any other: logged with no body, then thrown.
    const failed = (error: unknown) => answer({ outcome: 'error', error }, undefined, undefined);
    let sent: unknown;
    try {
      sent = await sealed(groupId, request.kind, request.body);
    } catch (error) {
      return failed(error);
    }
    const asked = command.schema.safeParse(sent);
    if (!asked.success) return answer({ outcome: 'invalid', issues: issuesOf(asked.error) }, undefined, sent);
    if (given === null) return answer(NOT_A_COMMAND_ID, asked.data, sent);
    const slotIssue = singleSlotIssue(registry, request.kind, asked.data);
    if (slotIssue !== null) return answer({ outcome: 'invalid', issues: [slotIssue] }, asked.data, sent);
    if (access !== undefined) {
      const gate = gateCommand(command.staff, access, await namedOutlet(command.staff, groupId, asked.data, request.station), await namedStockLocation(command.staff, feature, groupId, asked.data));
      if (!gate.admitted) return answer(gateRefusal(gate.refusal, actor), asked.data, sent);
    }
    const commandId = given ?? ids.commandId();
    // The codes a mint command asks for are drawn here and held in memory only: their keys go into the body, and the codes back to the caller.
    const mint = bearer.get(request.kind)?.mint;
    const count = mint === undefined ? 0 : mint.countOf(asked.data);
    if (count > 0 && entry.deferred === true) throw new Error(`'${request.kind}' is deferred and mints bearer codes: a deferred command mints none`);
    let drawn: Awaited<ReturnType<Store['codes']['mint']>> | undefined;
    try {
      drawn = mint === undefined || count <= 0 ? undefined : await store.codes.mint(groupId, count);
    } catch (error) {
      return failed(error);
    }
    const body = mint === undefined || drawn === undefined ? asked : command.schema.safeParse({ ...(sent as object), [mint.into]: { keyId: drawn.keyId, keys: drawn.codes.map((minted) => minted.codeKey) } });
    if (!body.success) return answer({ outcome: 'invalid', issues: issuesOf(body.error) }, undefined, sent);
    const issued = { kind: request.kind, body: body.data, commandId, groupId, actor: acting, ...(access !== undefined && { access }), ...(request.station !== undefined && { station: request.station }), issuedAt };

    type Load = <S extends StateSpec>(spec: S) => Promise<LoadedState<S>>;
    /** The decision on loaded state, held to its manifest entry (the decider's types do that; these checks hold one that reached here through a cast), with its events stamped. */
    const judged = async (load: Load, rows: ProjectionRows) => {
      const first = await load(handler.load(issued));
      const second = handler.thenLoad === undefined ? first : { ...first, ...(await load(handler.thenLoad(first, issued))) };
      const state = handler.lastLoad === undefined ? second : { ...second, ...(await load(handler.lastLoad(second, issued))) };
      const decision = handler.decide(state, issued);
      if (decision.outcome === 'refused') {
        if (!entry.refuses.includes(decision.refusal)) throw new Error(`'${request.kind}' refused '${decision.refusal}', which its manifest entry does not declare`);
        return { refused: decision.detail === undefined ? ({ outcome: 'refused', refusal: decision.refusal } as const) : ({ outcome: 'refused', refusal: decision.refusal, detail: decision.detail } as const) };
      }
      const emitted = decision.events as readonly Emitted<string, number, unknown, KindTraits>[];
      for (const event of emitted) {
        if (!entry.emits.includes(event.kind)) throw new Error(`'${request.kind}' emitted '${event.kind}', which its manifest entry does not declare`);
      }
      const writes = decision.records as readonly RecordWrite[];
      for (const write of writes) {
        if (!feature.records.some((r) => r.name === write.record.name)) throw new Error(`${feature.name} wrote '${write.record.name}', which is not one of its records`);
      }
      // Stamp the envelope. The store checks each kind's traits and payload in toRow.
      const enveloped = emitted.map((event) => ({ ...event, eventId: ids.eventId(), streamId: groupId, commandId, groupId, actor: acting, eventTime: issued.issuedAt }));
      const modeOf = await outletTradingModes(registry, rows, enveloped);
      const events = enveloped.map((event) => {
        const { outletId } = event as { readonly outletId?: OutletId };
        return outletId === undefined ? event : { ...event, trading: tradingStampOf(modeOf(outletId)) };
      });
      return { events, writes };
    };

    const deferred = async (): Promise<Answer> => {
      // No lock, no replay: the inbox keeps a command id's events once, so a retry under it adds nothing however late, and an event once per kind, payload and minute across command ids.
      const decided = await judged((spec) => store.read(groupId, spec), store.projections);
      if ('refused' in decided) return decided.refused;
      if (decided.writes.length > 0) throw new Error(`'${request.kind}' is deferred and wrote a record: a deferred command writes none`);
      if (request.credentials !== undefined) throw new Error(`'${request.kind}' is deferred: a password hash is written only beside the events it is appended with`);
      const kept = await store.inbox.put(groupId, commandId, decided.events);
      return { outcome: 'accepted', events: [], deferred: kept.map((event) => event.eventId) };
    };

    const streamed = () =>
      store.withGroupStream(groupId, async (tx): Promise<Answer> => {
        // A retry is the same issuer's, of the same kind and body: another caller's events under the id are never its answer.
        // A process's id a client claimed first is still decided, so no caller can skip a system command.
        const issuer = issuerOf(acting);
        const receipt = await tx.receiptOf(commandId, issuer, request.kind, asked.data);
        const held = await tx.eventsOfCommand(commandId);
        const ours = held.filter((event) => issuerOf(event.actor) === issuer);
        if (receipt === 'same') return { outcome: 'accepted', events: ours, replayed: true };
        if (receipt === 'other') return COMMAND_ID_TAKEN;
        // No receipt: a command from before receipts or past its day, held to its events' issuer and kind. Every anonymous
        // customer is one issuer, and a member id is the id of its join, so a customer's command is never replayed without one.
        if (ours.length > 0 && acting.kind !== 'customer' && ours.every((event) => entry.emits.includes(event.kind))) return { outcome: 'accepted', events: ours, replayed: true };
        if (ours.length > 0 || (held.length > 0 && acting.kind !== 'system')) return COMMAND_ID_TAKEN;
        const decided = await judged((spec) => tx.load(groupId, spec), tx.projections);
        if ('refused' in decided) return decided.refused;
        // Only sign-in issues an accepted reset, with the hash it writes beside the event: one without it, from the command route or the CLI, would end the account's sessions and keep the old password.
        if (staffList !== undefined && request.kind === staffList.commands.resetPassword.kind && request.credentials === undefined) throw new Error(`'${request.kind}' came without the new password's hash: only sign-in's reset issues it`);
        await tx.keepReceipt(commandId, issuer, request.kind, asked.data);
        const stored = await tx.append(decided.events);
        await tx.writeRecords(groupId, decided.writes);
        await tx.project(registry.projections(), stored);
        await keepAccounts(tx, groupId, stored, request.credentials);
        return { outcome: 'accepted', events: stored };
      });

    const outcome = await (entry.deferred === true ? deferred() : streamed()).catch((error: unknown): Decided => ({ outcome: 'error', error }));
    // A retry answers the events the first try stored: the codes drawn for it now name nothing, and are dropped.
    const minted = drawn !== undefined && outcome.outcome === 'accepted' && outcome.replayed !== true ? drawn.codes.map((code) => code.code) : undefined;
    return { outcome, actor: acting, commandId, sent, parsed: body.data, ...(minted !== undefined && { minted }) };
  };

  return {
    registry,
    staffAccess,
    pillarsOn,

    async admit(groupId, actor, head) {
      const issuedAt = clock();
      const request = { ...head, body: undefined };
      if (!(await opened(groupId))) {
        await countUnknownGroup(request, issuedAt);
        return { outcome: 'unknown group' };
      }
      const gated = await gateBeforeBody(groupId, actor, request);
      if (!('refused' in gated)) return null;
      const found = registry.commandKind(request.kind);
      const command = found === undefined ? undefined : { feature: found.feature.name, kind: found.command };
      const commandId = request.commandId === undefined ? null : commandIdGiven(request.commandId);
      await keep(groupId, request, outcomeRowOf({ groupId, kind: request.kind, command, actor: gated.acting, commandId, station: request.station, sent: undefined, parsed: undefined, issuedAt, decidedAt: clock(), answer: gated.refused }));
      return gated.refused;
    },

    async execute(groupId, actor, request) {
      const issuedAt = clock();
      if (!(await opened(groupId))) {
        await countUnknownGroup(request, issuedAt);
        return { outcome: 'unknown group' };
      }
      const found = registry.commandKind(request.kind);
      const command = found === undefined ? undefined : { feature: found.feature.name, kind: found.command };
      const answered = await decide(groupId, actor, request, issuedAt);
      const { outcome } = answered;
      const row = outcomeRowOf({ groupId, kind: request.kind, command, actor: answered.actor, commandId: answered.commandId, station: request.station, sent: answered.sent, parsed: answered.parsed, issuedAt, decidedAt: clock(), answer: outcome });
      if (outcome.outcome === 'error') {
        // The caller gets the error as before; a log that fails too (the database is down) must not replace it.
        await keep(groupId, request, row).catch(() => undefined);
        throw outcome.error;
      }
      await keep(groupId, request, row);
      if (outcome.outcome !== 'accepted') return outcome;
      if (outcome.replayed !== true && (outcome.events.length > 0 || (outcome.deferred?.length ?? 0) > 0)) onCommitted?.(groupId);
      return { outcome: 'accepted', events: outcome.events, ...(answered.minted !== undefined && { minted: answered.minted }) };
    },

    async drainInbox(groupId) {
      if (!(await store.inbox.waiting(groupId))) return 0;
      const stored = await store.withGroupStream(groupId, async (tx) => {
        const events = await tx.takeInbox();
        const appended = await tx.append(events);
        await tx.project(registry.projections(), appended);
        return appended;
      });
      return stored.length;
    },

    async turnAway(groupId, request, answer) {
      const at = clock();
      const found = registry.commandKind(request.kind);
      const command = found === undefined ? undefined : { feature: found.feature.name, kind: found.command };
      const commandId = request.commandId === undefined ? null : commandIdGiven(request.commandId);
      await keep(groupId, request, outcomeRowOf({ groupId, kind: request.kind, command, actor: null, commandId, station: request.station, sent: request.body, parsed: undefined, issuedAt: at, decidedAt: at, answer }));
    },

    async rejections(groupId, actor) {
      if (!(await readsTheLog(groupId, actor))) return { outcome: 'not allowed', actorKind: actor.kind };
      return { outcome: 'rows', rows: await store.outcomes.rejections(DEFAULT_LIMIT) };
    },

    async outcomes(groupId, actor, query) {
      if (!(await readsTheLog(groupId, actor))) return { outcome: 'not allowed', actorKind: actor.kind };
      const parsed = OutcomeQuery.safeParse(query ?? {});
      if (!parsed.success) return { outcome: 'invalid', issues: issuesOf(parsed.error) };
      const rows = await store.outcomes.list(groupId, { limit: parsed.data.limit ?? DEFAULT_LIMIT, ...(parsed.data.after !== undefined && { after: parsed.data.after }), filter: outcomeFilterOf(parsed.data, registry) });
      return { outcome: 'rows', rows };
    },

    async query(groupId, actor, feature, name, query) {
      const projection = registry.projection(feature, name);
      if (!projection) return { outcome: 'unknown projection', feature, projection: name };
      if (!mayQuery(actor, projection) && projection.publicByKey === undefined) return { outcome: 'not allowed', actorKind: actor.kind };
      const pillar = registry.feature(feature)?.pillar ?? 'none';
      if (pillar !== 'none' && !runsIn(pillar, await pillarsOn(groupId))) return { outcome: 'refused', refusal: NOT_IN_YOUR_EDITION };
      // A caller with no query fields may send nothing or `{}`, whichever the projection's query schema takes.
      const empty = query === undefined || isEmptyObject(query);
      const parsed = empty ? [undefined, {}].map((none) => projection.query.safeParse(none)).find((p) => p.success) ?? projection.query.safeParse(query) : projection.query.safeParse(query);
      if (!parsed.success) return { outcome: 'invalid', issues: issuesOf(parsed.error) };
      // Anyone reads the one row they name by its key; reading more is for who may read the projection otherwise.
      const byKey = projection.publicByKey !== undefined && typeof (parsed.data as Record<string, unknown> | undefined)?.[projection.publicByKey.field] === 'string';
      if (byKey) return { outcome: 'rows', rows: await store.projections.list(projection, groupId, pageOf(parsed.data)), projection };
      if (!mayQuery(actor, projection)) return { outcome: 'not allowed', actorKind: actor.kind };
      if (actor.kind === 'device' && projection.stationField === undefined && !stockStationMayRead(projection.stockStationReads, await stationStockLocation(groupId, actor.stationId), parsed.data)) return { outcome: 'not allowed', actorKind: actor.kind };
      const access = actor.kind === 'staff' ? await staffAccess(groupId, actor.staffId) : undefined;
      if (access === null) return { outcome: 'not allowed', actorKind: actor.kind };
      const ownRows = actor.kind === 'staff' && projection.staffField !== undefined ? { field: projection.staffField, staffId: actor.staffId } : null;
      const read = ownRows === null && access !== undefined ? staffRead(access, projection, parsed.data) : 'whole';
      if (read === 'refused') return { outcome: 'not allowed', actorKind: actor.kind };
      const page = pageOf(parsed.data);
      if (typeof read === 'object') page.within = 'held' in read ? { fields: read.fields, values: await heldLocations(groupId, read.held) } : read;
      if (ownRows !== null) page.filter[ownRows.field] = ownRows.staffId;
      if (actor.kind === 'member' && projection.memberField !== undefined) page.filter[projection.memberField] = actor.memberId;
      if (actor.kind === 'crew' && projection.crewField !== undefined) page.filter[projection.crewField] = actor.crewMemberId;
      if (actor.kind === 'supplier' && projection.supplierField !== undefined) page.filter[projection.supplierField] = actor.supplierId;
      if (actor.kind === 'crew' && projection.crewColleagues !== undefined) page.filter[projection.crewColleagues.outletField] = await colleaguesOutlet(projection, groupId, actor.crewMemberId);
      if (actor.kind === 'device' && projection.stationField !== undefined) page.filter[projection.stationField] = actor.stationId;
      const identity = projection.identity ?? registry.feature(feature)?.identity;
      for (const field of identity?.record.identity ?? []) {
        if (identity === undefined || !(field in page.filter)) continue;
        const holder = await store.records.holderOf(identity.record, groupId, { [field]: page.filter[field] });
        page.filter = { ...Object.fromEntries(Object.entries(page.filter).filter(([name]) => name !== field)), [identity.rowField]: holder ?? NO_HOLDER };
      }
      const rows = await store.projections.list(projection, groupId, page);
      return { outcome: 'rows', rows, projection };
    },
  };
}

/** The role gate's answer (R5, R6): `not allowed` is the outcome the actor kind gets; `owner only` and `outside your outlets` are refusals, named so the page and the terminal can say why. */
function gateRefusal(refusal: GateRefusal, actor: Actor): Answer {
  return refusal === 'not allowed' ? { outcome: 'not allowed', actorKind: actor.kind } : { outcome: 'refused', refusal };
}

/**
 * A projection's query as a page: `limit` and `after` page by row key; every
 * other field given narrows the rows to those holding that value. One rule
 * for every projection, so no feature writes a query handler.
 */
const NO_HOLDER = 'no record holds this identity';

/** How long a command's receipt is kept for its retries; the dispatcher's poll sweeps it after (receiptCutoff). */
export const RECEIPT_HOURS = 24;
export const receiptCutoff = (now: Instant): Instant => Instant.parse(new Date(Date.parse(now) - RECEIPT_HOURS * 3_600_000).toISOString());

/** Why a body of the registry's media slots command names no single slot of the registry, or null: any other kind, or a slot that is one. */
function singleSlotIssue(registry: Registry, kind: string, body: unknown): { path: string; message: string } | null {
  if (kind !== registry.mediaSlots()?.set.kind) return null;
  const { feature, slot } = body as SetMediaSlotBody;
  return registry.singleSlots().some((single) => single.feature === feature && single.slot === slot) ? null : { path: 'slot', message: `${feature} has no single media slot ${slot}` };
}

/**
 * A command id as a caller may give it: in small letters. The schema also takes capitals, for what is stored with them
 * (ids.ts), but postgres keeps a uuid in small letters, so a record named in capitals is not the one read back.
 */
export const commandIdGiven = (given: string): CommandId | null => (given === given.toLowerCase() ? (CommandId.safeParse(given).data ?? null) : null);
export const NOT_A_COMMAND_ID = { outcome: 'invalid', issues: [{ path: 'commandId', message: 'a command id is a UUIDv7 written in small letters' }] } as const;

/** The answer to a client whose command id already names another caller's command, or another kind or body: none of its events. */
const COMMAND_ID_TAKEN = { outcome: 'invalid', issues: [{ path: 'commandId', message: 'this command id names another command' }] } as const;

/** Who issued a command, whatever role they held then: a staff member whose role changed since still retries their own command. */
function issuerOf(actor: Actor): string {
  switch (actor.kind) {
    case 'staff':
      return `staff ${actor.staffId}`;
    case 'supervised':
      return `supervised ${actor.agentId} ${actor.approvedBy}`;
    case 'system':
      return `system ${actor.process}`;
    case 'device':
      return `device ${actor.stationId}`;
    case 'member':
      return `member ${actor.memberId}`;
    case 'crew':
      return `crew ${actor.crewMemberId}`;
    case 'customer':
      return 'customer';
    case 'supplier':
      return `supplier ${actor.supplierContactId}`;
  }
}

function pageOf(query: unknown): { limit: number; after?: string; filter: Record<string, unknown>; within?: { fields: readonly string[]; values: readonly string[] } } {
  const page: { limit: number; after?: string; filter: Record<string, unknown>; within?: { fields: readonly string[]; values: readonly string[] } } = { limit: DEFAULT_LIMIT, filter: {} };
  if (typeof query !== 'object' || query === null) return page;
  for (const [field, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (field === 'limit' && typeof value === 'number') page.limit = value;
    else if (field === 'after' && typeof value === 'string') page.after = value;
    else page.filter[field] = value;
  }
  return page;
}

function isEmptyObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null && Object.keys(value).length === 0;
}

/** The most issues an `invalid` answer carries, and so its outcome log row: enough to fix a form, never a body's worth. */
export const MAX_ISSUES = 20;

/** zod issues as path and message, the first MAX_ISSUES of them. zod never puts the input value in a message, so no personal data leaves here. */
function issuesOf(error: ZodError): readonly { path: string; message: string }[] {
  return error.issues.slice(0, MAX_ISSUES).map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message }));
}

/**
 * Who may read what, by actor kind, deliberately small: `staff` reads every
 * projection of its group; `customer` reads none (the public page learns the
 * outcome of its own commands from `execute`, not from a query); `system`
 * reads all; `member` reads the projections that name a member field, only
 * its own rows (the query narrows them); `crew` the same through a crew field; `device` reads the projections that
 * name a station field, only its own station's rows, and a stock station
 * those that declare `stockStationReads` (`stockStationMayRead`); `supplier` reads the
 * projections that name a supplier field, only its own supplier's rows. A staff member's role
 * narrows it further after the query parses (`staffRead`), except on a
 * projection naming a staff field, where every staff member reads only the
 * rows holding their own id. A `publicByKey` projection is read by anyone
 * naming one row's key (`query`), past this rule.
 */
export function mayQuery(actor: Actor, projection: AnyProjection): boolean {
  if (projection.acrossGroups === true) return false;
  if (projection.public === true) return true;
  switch (actor.kind) {
    case 'staff':
    case 'system':
      return true;
    case 'member':
      return projection.memberField !== undefined;
    case 'crew':
      return projection.crewField !== undefined || projection.crewReadsAll === true || projection.crewColleagues !== undefined;
    case 'device':
      return projection.stationField !== undefined || projection.stockStationReads !== undefined;
    case 'supplier':
      return projection.supplierField !== undefined;
    case 'customer':
    case 'supervised':
      return false;
  }
}

/**
 * Whether a stock station bound to `stockLocationId` reads a projection's
 * rows for this query: every row where it declares `all`, else only with a
 * query naming that location in one of its `oneOf` fields. A device bound to
 * no stock location reads none.
 */
export function stockStationMayRead(reads: StockStationReads | undefined, stockLocationId: string | undefined, query: unknown): boolean {
  if (reads === undefined || stockLocationId === undefined) return false;
  if (reads === 'all') return true;
  const asked = typeof query === 'object' && query !== null ? (query as Record<string, unknown>) : {};
  return reads.oneOf.some((field) => asked[field] === stockLocationId);
}

/**
 * What a staff member reads of a list (R7, R8, `staffReadRule`): an owner the
 * whole of every list; an operations manager or an outlet manager only the
 * lists that reach them, as each says: the whole of it, only with a query
 * naming one of its fields, or only the rows of their own outlets (`within`,
 * narrowing whatever the query asks).
 */
export function staffRead(access: StaffAccess, projection: AnyProjection, query: unknown): 'whole' | 'refused' | { fields: readonly string[]; values: readonly string[] } | { fields: readonly string[]; held: HeldStockLocations } {
  const rule = staffReadRule(access, projection.staffReads);
  if (rule === undefined) return 'refused';
  if (rule === 'all') return 'whole';
  if ('outletField' in rule) return { fields: [rule.outletField], values: rule.outletIds };
  if ('stockLocationFields' in rule) return { fields: rule.stockLocationFields, held: rule.held };
  const given = typeof query === 'object' && query !== null ? Object.entries(query).filter(([, value]) => value !== undefined).map(([field]) => field) : [];
  return rule.oneOf.some((field) => given.includes(field)) ? 'whole' : 'refused';
}

function fitsField(kind: string, schema: ZodType, field: string): (ref: unknown) => boolean {
  const shape = (schema as { readonly shape?: Readonly<Record<string, ZodType>> }).shape;
  const into = shape?.[field];
  if (into === undefined) throw new Error(`'${kind}' names '${field}' for the cloud to fill or empty, so its schema is a plain object with that field`);
  return (ref) => into.safeParse(ref).success;
}
