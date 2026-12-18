import { Actor } from './actor.ts';
import { StaffAccess } from './staff-access.ts';
import { BusinessDay, MoneyRulesVersion, TaxIdentitySnapshot, type StoredEvent } from './envelope.ts';
import { CommandId, EventId, FIRST_SERIES, GroupId, Instant, OutletId, RecordId, Sequence, StationId, stationStream } from './ids.ts';
import type { Decision, Detail, LoadedState, RecordMatch, StateEntry, StateSpec } from './kit/decider.ts';
import type { AnyEventKind, EventOf } from './kit/event.ts';
import { mayIssue } from './kit/command.ts';
import type { AnyFeature } from './kit/feature.ts';
import { rebuild, rowKeyOf, type AnyProjection, type FoldAt } from './kit/projection.ts';
import type { StationContext } from './kit/station.ts';
import { canonicalIdentity, type AnyRecordKind, type DataOf, type RecordWrite, type RecordsReader } from './kit/record.ts';

/**
 * Test helpers exported as `@makan/contracts/testing`. Pure; no vitest import,
 * so they serve any runner and the CLI checks alike. `@makan/contracts/testing/vitest`
 * registers the matchers at the bottom with vitest's `expect`.
 *
 * `given(feature, groupId).records([...]).events([...]).when(command, {actor, at})`
 * seeds the records, folds the given events through the feature's projections
 * (the same `apply` the store runs), resolves the handler's `load` against
 * both, stamps the issued command and returns the Decision, plus matchers
 * `toAccept`, `toRefuse` (by refusal name), `toWriteRecord`, `toEraseRecord`.
 *
 * It runs the checks the runtime runs around a decision, so a test cannot pass
 * on a decision the runtime would reject: the body parses against the
 * command's schema, the actor kind may issue the command, every emitted
 * payload parses against its event kind, every emission and refusal is one
 * the manifest declares, and every record a write leaves behind parses
 * against its record's schema, and none writes to a record seeded as erased.
 */
/** Whether a record's data meets one `records matching` condition, as the store's SQL does: a missing field meets only `missing`, and one of another type meets none. */
function meets(data: unknown, match: RecordMatch): boolean {
  const value = match.path.reduce<unknown>((at, key) => (typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined), data);
  if ('missing' in match) return value === undefined || value === null;
  if ('is' in match) return value === match.is;
  return typeof value === 'number' && (match.from === undefined || value >= match.from) && (match.until === undefined || value <= match.until);
}

export function given(feature: AnyFeature, groupId: string, ...alongside: readonly AnyFeature[]): GivenBuilder {
  const build = (records: readonly FixtureRecord[]): GivenBuilder => ({
    records: (more) => build([...records, ...more]),
    events: (events) => ({
      when: (command, issued) => decideUnderTest(feature, groupId, records, fixtureStream(feature, groupId, events, ...alongside), command, issued),
    }),
  });
  return build([]);
}
export interface GivenBuilder {
  records(records: readonly FixtureRecord[]): GivenBuilder;
  events(events: readonly FixtureEvent[]): WhenBuilder;
}
export interface WhenBuilder {
  when(command: CommandFixture, issued: IssuedFixture): DecisionUnderTest;
}
export interface CommandFixture {
  readonly kind: string;
  readonly body: unknown;
  /** Defaults to a fixed id; pass one when the test names the record the command creates. */
  readonly commandId?: string;
}
export interface IssuedFixture {
  readonly actor: unknown;
  readonly at: string;
  /** The bound station the command comes through, as the cloud resolves a `Station` token. */
  readonly station?: string;
  /** A command decided at a station: the context its executor hands the decider (read through `atStation`). */
  readonly stationContext?: StationContext;
  /** A staff actor's access, as the runtime reads it from the staff list, parsed as StaffAccess: an owner's when the actor is an owner and none is given; an outlet manager names its outlets here. */
  readonly access?: unknown;
}
export interface FixtureRecord {
  readonly record: AnyRecordKind;
  readonly id: string;
  /** For an erased record, the data it held: only its identity is read, and only if its retention keeps the key. */
  readonly data: unknown;
  readonly erased?: boolean;
}
/** An event to stamp into a fixture stream. Events that share a `commandId` were one commit (a `join`'s three). */
export interface FixtureEvent {
  readonly kind: string;
  readonly payload: unknown;
  readonly at?: string;
  readonly commandId?: string;
  readonly outlet?: FixtureOutlet;
  /** The station that raised a station-raised kind (its stream and station id). */
  readonly station?: string;
  /** A sale-path kind's tax identity: FIXTURE_TAX_IDENTITY at the event's outlet when left out. */
  readonly snapshot?: unknown;
}
/** Where an outlet-scoped fixture event happened: the outlet and the business day it belongs to. */
export interface FixtureOutlet {
  readonly outletId: string;
  readonly businessDay: { readonly date: string; readonly timezone: string; readonly reportingHour: number };
}
export interface DecisionUnderTest {
  readonly decision: Decision<EmittedUnderTest, string, RecordWrite>;
}
export interface EmittedUnderTest {
  readonly kind: string;
  readonly kindVersion: number;
  readonly payload: unknown;
}

/** The made-up legal entity a fixture's sale-path event is stamped under unless it gives its own `snapshot`, at the event's outlet. */
export const FIXTURE_TAX_IDENTITY = {
  legalEntityId: '00000000-0000-7000-8000-00000000e171',
  legalEntityName: 'Fixture Sdn. Bhd.',
  ssmNumber: '202601000999',
  oldSsmNumber: null,
  tin: 'C1000009990',
  sstRegistration: null,
  brandId: '00000000-0000-7000-8000-00000000b4a0',
} as const;

const DEFAULT_COMMAND_ID = '00000000-0000-7000-8000-000000000000';
const DEFAULT_AT = '2026-01-01T00:00:00+08:00';
const FIXTURE_ACTOR: Actor = { kind: 'system', process: 'fixture' };
const fixtureEventId = (sequence: number) => EventId.parse(`00000000-0000-7000-8000-${sequence.toString(16).padStart(12, '0')}`);
const fixtureCommandId = (sequence: number) => CommandId.parse(`00000000-0000-7000-9000-${sequence.toString(16).padStart(12, '0')}`);

const shownWrite = (w: RecordWrite) => (w.op === 'set' ? { record: w.record.name, id: w.id, set: w.set } : { record: w.record.name, erase: w.target });

/** A fixture staff actor's access: the one given, else an owner's for an owner. A role from before staff roles (`manager`, `cashier`) acts in no fixture: the runtime admits neither (R2). */
function fixtureAccess(role: string, given: unknown): StaffAccess {
  if (given !== undefined) {
    const access = StaffAccess.parse(given);
    if (access.role !== role) throw new Error(`a fixture actor of role '${role}' names access of role '${access.role}': the runtime restamps the actor's role from its access`);
    return access;
  }
  if (role === 'owner') return { role: 'owner' };
  if (role === 'operations-manager') return { role: 'operations-manager' };
  throw new Error(role === 'outlet-manager' ? 'a fixture outlet manager names its access: { role: \'outlet-manager\', outletIds: [...] }' : `a fixture staff actor of role '${role}' acts nowhere: an account is an owner, an operations manager or an outlet manager (staff roles R2)`);
}

function decideUnderTest(
  feature: AnyFeature,
  groupId: string,
  records: readonly FixtureRecord[],
  stream: readonly StoredEvent[],
  command: CommandFixture,
  fixture: IssuedFixture,
): DecisionUnderTest {
  const entry = feature.commands[command.kind];
  const handler = feature.decider[command.kind];
  if (entry === undefined || handler === undefined) throw new Error(`${feature.name} has no command kind '${command.kind}'`);
  const issued = {
    kind: command.kind,
    body: entry.command.schema.parse(command.body),
    commandId: CommandId.parse(command.commandId ?? DEFAULT_COMMAND_ID),
    groupId: GroupId.parse(groupId),
    actor: Actor.parse(fixture.actor),
    ...(fixture.station !== undefined && { station: StationId.parse(fixture.station) }),
    issuedAt: Instant.parse(fixture.at),
    ...(fixture.stationContext !== undefined && { stationContext: fixture.stationContext }),
  };
  const access = issued.actor.kind === 'staff' ? fixtureAccess(issued.actor.role, fixture.access) : undefined;
  if (!entry.command.actorKinds.includes(issued.actor.kind)) {
    throw new Error(`'${command.kind}' may not be issued by a ${issued.actor.kind} actor`);
  }
  if (!mayIssue(entry.command, issued.actor)) throw new Error(`'${command.kind}' may not be issued by a ${issued.actor.kind === 'staff' ? issued.actor.role : issued.actor.kind}`);
  // The runtime's role gate (gateCommand), before decide; the outlet half needs the cloud's stations, so the staff recipes prove it.
  if (access !== undefined && !entry.command.staff.roles.some((role) => role === access.role)) throw new Error(`'${command.kind}' may not be issued by an ${access.role}: its gate admits ${entry.command.staff.roles.join(', ')}`);
  const stamped = access === undefined ? issued : { ...issued, access };

  const seeded = records.map((r) => ({ record: r.record, id: RecordId.parse(r.id), data: r.record.schema.parse(r.data), erased: r.erased === true }));
  const find = (record: AnyRecordKind, match: (r: (typeof seeded)[number]) => boolean) => seeded.find((r) => r.record.name === record.name && match(r));
  const keyKept = (record: AnyRecordKind) => record.retention.kind === 'until erased' && record.retention.keepIdentityKeyOnErasure;
  const resolve = (state: StateEntry): unknown => {
    switch (state.from) {
      case 'projection row':
        // A projection that reads peers is folded at the station deciding the command.
        return rebuild(state.projection, stream, fixture.stationContext === undefined ? undefined : { station: fixture.stationContext.stationId, kind: fixture.stationContext.kind }).get(state.key);
      case 'record':
        return find(state.record, (r) => !r.erased && r.id === state.id)?.data;
      case 'record by identity': {
        const key = canonicalIdentity(state.record, state.identity);
        const found = find(state.record, (r) => !r.erased && canonicalIdentity(r.record, r.data) === key);
        return found && { id: found.id, data: found.data };
      }
      case 'identity holder': {
        const key = canonicalIdentity(state.record, state.identity);
        const found = find(state.record, (r) => (!r.erased || keyKept(r.record)) && canonicalIdentity(r.record, r.data) === key);
        return found && { id: found.id, erased: found.erased };
      }
      case 'records matching': {
        const matched = seeded
          .filter((r) => r.record.name === state.record.name && !r.erased && (state.ids === undefined || state.ids.includes(r.id)) && state.where.every((match) => meets(r.data, match)))
          .map((r) => r.id)
          .sort((a, b) => b.localeCompare(a));
        const after = state.after;
        return { ids: matched.filter((id) => after === undefined || id < after).slice(0, state.limit), count: matched.length };
      }
    }
  };
  const loadAll = (spec: StateSpec) => Object.fromEntries(Object.entries(spec).map(([name, s]) => [name, resolve(s)]));
  const first = loadAll(handler.load(stamped));
  const second = handler.thenLoad === undefined ? first : { ...first, ...loadAll(handler.thenLoad(first as LoadedState<StateSpec>, stamped)) };
  const state = handler.lastLoad === undefined ? second : { ...second, ...loadAll(handler.lastLoad(second as LoadedState<StateSpec>, stamped)) };
  const decision = handler.decide(state as LoadedState<StateSpec>, stamped);

  if (decision.outcome === 'refused') {
    if (!entry.refuses.includes(decision.refusal)) throw new Error(`'${command.kind}' refused '${decision.refusal}', which its manifest entry does not declare`);
    return { decision };
  }
  for (const emitted of decision.events as readonly EmittedUnderTest[]) {
    const kind = feature.events[emitted.kind];
    if (kind === undefined || !entry.emits.includes(emitted.kind)) throw new Error(`'${command.kind}' emitted '${emitted.kind}', which its manifest entry does not declare`);
    if (kind.kindVersion !== emitted.kindVersion) throw new Error(`'${emitted.kind}' emitted as v${String(emitted.kindVersion)}; the kind is v${String(kind.kindVersion)}`);
    kind.payload.parse(emitted.payload);
    if (kind.traits.salePath) TaxIdentitySnapshot.parse((emitted as { readonly snapshot?: unknown }).snapshot);
  }
  const after = new Map(seeded.filter((r) => !r.erased).map((r) => [`${r.record.name}:${r.id}`, r.data]));
  const erased = new Set(seeded.filter((r) => r.erased).map((r) => `${r.record.name}:${r.id}`));
  for (const write of decision.records as readonly RecordWrite[]) {
    if (!feature.records.some((r) => r.name === write.record.name)) throw new Error(`${feature.name} wrote '${write.record.name}', which is not one of its records`);
    switch (write.op) {
      case 'erase':
        break;
      case 'set': {
        const key = `${write.record.name}:${write.id}`;
        if (erased.has(key)) throw new Error(`the write targets ${key}, which is erased`);
        const merged = { ...after.get(key), ...write.set };
        const parsed = write.record.schema.safeParse(merged);
        if (!parsed.success) throw new Error(`the write leaves ${key} invalid: ${parsed.error.message}`);
        after.set(key, merged);
        break;
      }
    }
  }
  return { decision: decision as DecisionUnderTest['decision'] };
}

/** Stamp fixture events into a stored group stream: envelope, gapless sequence from 1, deterministic ids. */
export function fixtureStream(feature: AnyFeature, groupId: string, events: readonly FixtureEvent[], ...alongside: readonly AnyFeature[]): readonly StoredEvent[] {
  return events.map((event, index) => {
    const kind = [feature, ...alongside].map((f) => f.events[event.kind]).find((k) => k !== undefined);
    if (kind === undefined) throw new Error(`${feature.name} does not define the event kind '${event.kind}'`);
    const sequence = index + 1;
    return storedEvent(kind, event.payload, {
      groupId,
      sequence,
      ...(event.at !== undefined && { at: event.at }),
      ...(event.commandId !== undefined && { commandId: event.commandId }),
      ...(event.outlet !== undefined && { outlet: event.outlet }),
      ...(event.station !== undefined && { station: event.station }),
      ...(event.snapshot !== undefined && { snapshot: event.snapshot }),
    });
  });
}

/**
 * One typed stored event of a kind, for a process test. Group-scoped kinds,
 * outlet-scoped kinds given their outlet, and station-raised kinds given
 * their station too (stamped in that station's stream). A money kind gets
 * money-rules version 1, and a sale-path kind the `snapshot` given, else
 * FIXTURE_TAX_IDENTITY at its outlet.
 */
export function storedEvent<E extends AnyEventKind>(
  kind: E,
  payload: unknown,
  envelope: { readonly groupId: string; readonly eventId?: string; readonly commandId?: string; readonly at?: string; readonly sequence?: number; readonly outlet?: FixtureOutlet; readonly station?: string; readonly snapshot?: unknown },
): EventOf<E> {
  const { scope, stationRaised, salePath, money } = kind.traits;
  if (!salePath && envelope.snapshot !== undefined) throw new Error(`'${kind.kind}' is not on the sale path: it takes no tax snapshot`);
  if (stationRaised !== (envelope.station !== undefined)) throw new Error(`'${kind.kind}' ${stationRaised ? 'is station-raised: give the fixture its station' : 'is not station-raised: it takes no station'}`);
  if ((scope === 'outlet') !== (envelope.outlet !== undefined)) throw new Error(`'${kind.kind}' is ${scope}-scoped: ${scope === 'outlet' ? 'give the fixture its outlet' : 'it takes no outlet'}`);
  const sequence = envelope.sequence ?? 1;
  const groupId = GroupId.parse(envelope.groupId);
  const at = Instant.parse(envelope.at ?? DEFAULT_AT);
  const event = {
    kind: kind.kind,
    kindVersion: kind.kindVersion,
    payload: kind.payload.parse(payload),
    eventId: envelope.eventId === undefined ? fixtureEventId(sequence) : EventId.parse(envelope.eventId),
    streamId: envelope.station === undefined ? groupId : stationStream(StationId.parse(envelope.station), FIRST_SERIES),
    commandId: envelope.commandId === undefined ? fixtureCommandId(sequence) : CommandId.parse(envelope.commandId),
    groupId,
    actor: FIXTURE_ACTOR,
    eventTime: at,
    sequence: Sequence.parse(sequence),
    recordedTime: at,
    ...(envelope.outlet !== undefined && { outletId: OutletId.parse(envelope.outlet.outletId), businessDay: BusinessDay.parse(envelope.outlet.businessDay) }),
    ...(envelope.station !== undefined && { stationId: StationId.parse(envelope.station) }),
    ...(money && { moneyRulesVersion: MoneyRulesVersion.parse(1) }),
    ...(salePath && { snapshot: TaxIdentitySnapshot.parse(envelope.snapshot ?? { ...FIXTURE_TAX_IDENTITY, outletId: envelope.outlet?.outletId }) }),
  };
  return event as unknown as EventOf<E>;
}

// --- Projection contract ---------------------------------------------------

/**
 * ADR 0005 A.5 as one function: fold incrementally, rebuild from scratch,
 * assert equal; assert every consumed kind occurs in the fixture. Throws with
 * the projection's name on the first failure.
 *
 * "Incremental" is the store's fold: commit by commit (events sharing a
 * command id), each row read back from storage as JSON (the store keeps rows
 * as jsonb) and parsed against the row schema, handed to `apply` frozen, and
 * checked against the row schema before it is stored. "Rebuilt" is `rebuild`,
 * one in-memory fold of the whole stream. A fold that mutates its input, keeps
 * something JSON cannot hold, or depends on where its row came from fails here.
 */
export function projectionContract(projection: AnyProjection, stream: readonly StoredEvent[], at?: FoldAt): void {
  const { name } = projection;
  for (const kind of projection.consumes) {
    if (!stream.some((e) => e.kind === kind.kind && e.kindVersion === kind.kindVersion)) {
      throw new Error(`${name}: the fixture has no '${kind.kind}' v${String(kind.kindVersion)} event`);
    }
  }
  const rebuilt = rebuild(projection, stream, at);
  for (const [key, row] of rebuilt) checkRow(projection, key, row);
  const stored = foldIncrementally(projection, stream, at);
  for (const key of new Set([...rebuilt.keys(), ...stored.keys()])) {
    const a = rebuilt.get(key);
    const b = stored.get(key);
    if (!sameData(a, b)) {
      throw new Error(`${name}: row '${key}' rebuilt differs from incremental\n  rebuilt:     ${JSON.stringify(a)}\n  incremental: ${JSON.stringify(b)}`);
    }
  }
}

function foldIncrementally(projection: AnyProjection, stream: readonly StoredEvent[], at?: FoldAt): Map<string, unknown> {
  const storage = new Map<string, string>();
  const load = (key: string): object | undefined => {
    const json = storage.get(key);
    if (json === undefined) return undefined;
    const parsed = projection.row.safeParse(JSON.parse(json));
    if (!parsed.success) throw new Error(`${projection.name}: row '${key}' does not survive storage as JSON: ${parsed.error.message}`);
    return parsed.data;
  };
  for (const commit of commits(stream)) {
    const working = new Map<string, object>();
    for (const event of commit) {
      const key = rowKeyOf(projection, event, at);
      if (key === null) continue;
      const before = working.get(key) ?? load(key);
      const frozen = before === undefined ? undefined : deepFreeze(before);
      try {
        working.set(key, projection.apply(frozen, event, at));
      } catch (error) {
        if (frozen !== undefined && error instanceof TypeError && /read.only|not extensible|Cannot (assign|add|delete|define)/i.test(error.message)) {
          throw new Error(`${projection.name}: apply changed the row it was given (row '${key}', '${event.kind}'); return a new row instead`);
        }
        throw error;
      }
    }
    for (const [key, row] of working) {
      checkRow(projection, key, row);
      storage.set(key, JSON.stringify(row));
    }
  }
  return new Map([...storage].map(([key, json]) => [key, JSON.parse(json) as unknown]));
}

function checkRow(projection: AnyProjection, key: string, row: unknown): void {
  const parsed = projection.row.safeParse(row);
  if (!parsed.success) throw new Error(`${projection.name}: row '${key}' does not match the row schema: ${parsed.error.message}`);
}

function commits(stream: readonly StoredEvent[]): StoredEvent[][] {
  const groups: StoredEvent[][] = [];
  for (const event of stream) {
    const last = groups.at(-1);
    if (last?.[0]?.commandId === event.commandId) last.push(event);
    else groups.push([event]);
  }
  return groups;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

/** Structural equality of plain data, with a property holding `undefined` read as absent (as jsonb stores it). */
function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameData(x, b[i]));
  if (Object.getPrototypeOf(a) !== Object.prototype) return false;
  const present = (o: object) => Object.entries(o).filter(([, v]) => v !== undefined);
  const entriesA = present(a);
  const entriesB = new Map(present(b));
  return entriesA.length === entriesB.size && entriesA.every(([k, v]) => entriesB.has(k) && sameData(v, entriesB.get(k)));
}

// --- Records for process tests ----------------------------------------------

/** In-memory RecordsReader for process tests. Writes exist only on the test helper, not on the reader a process sees. */
export interface MemoryRecords extends RecordsReader {
  with(record: AnyRecordKind, groupId: GroupId | string, id: string, data: unknown): MemoryRecords;
}

export function memoryRecords(): MemoryRecords {
  const make = (rows: ReadonlyMap<string, unknown>): MemoryRecords => ({
    get<R extends AnyRecordKind>(record: R, groupId: GroupId, id: RecordId) {
      return Promise.resolve((rows.get(`${record.name}:${groupId}:${id}`) ?? null) as DataOf<R> | null);
    },
    with(record, groupId, id, data) {
      const key = `${record.name}:${GroupId.parse(groupId)}:${RecordId.parse(id)}`;
      return make(new Map(rows).set(key, record.schema.parse(data)));
    },
  });
  return make(new Map());
}

// --- Matchers ----------------------------------------------------------------

/** The part of a runner's matcher context the matchers use; vitest's and jest's both fit. */
export interface MatcherContext {
  equals(actual: unknown, expected: unknown): boolean;
}
export interface MatcherResult {
  readonly pass: boolean;
  message(): string;
}
export interface ExpectedEvent {
  readonly kind: string;
  readonly payload: unknown;
}

const show = (value: unknown) => JSON.stringify(value, null, 2);
const outcomeOf = (d: DecisionUnderTest['decision']) => (d.outcome === 'refused' ? `refused '${d.refusal}'` : `accepted with ${show(d.events.map((e) => e.kind))}`);

export const decisionMatchers = {
  /** Accepted, with exactly these events (kind and payload) in this order. */
  toAccept(this: MatcherContext, received: DecisionUnderTest, events: readonly ExpectedEvent[]): MatcherResult {
    const d = received.decision;
    if (d.outcome === 'refused') return { pass: false, message: () => `expected accepted, got ${outcomeOf(d)}` };
    const actual = d.events.map((e) => ({ kind: e.kind, payload: e.payload }));
    const pass = this.equals(actual, events);
    return { pass, message: () => (pass ? `expected not to accept with these events` : `expected events ${show(events)}\nreceived ${show(actual)}`) };
  },

  /** Refused with this refusal, and this detail when given. */
  toRefuse(this: MatcherContext, received: DecisionUnderTest, refusal: string, detail?: Detail): MatcherResult {
    const d = received.decision;
    const pass = d.outcome === 'refused' && d.refusal === refusal && (detail === undefined || this.equals(d.detail, detail));
    return { pass, message: () => (pass ? `expected not to refuse '${refusal}'` : `expected refused '${refusal}'${detail ? ` ${show(detail)}` : ''}, got ${outcomeOf(d)}${d.outcome === 'refused' && d.detail ? ` ${show(d.detail)}` : ''}`) };
  },

  /** Accepted with a write to this record id that sets at least these fields. */
  toWriteRecord(this: MatcherContext, received: DecisionUnderTest, record: AnyRecordKind, id: string, set: object): MatcherResult {
    const d = received.decision;
    const writes = d.outcome === 'accepted' ? d.records.filter((w) => w.op === 'set' && w.record.name === record.name && w.id === id) : [];
    const pass = writes.some((w) => w.op === 'set' && Object.entries(set).every(([k, v]) => k in w.set && this.equals((w.set as Readonly<Record<string, unknown>>)[k], v)));
    return {
      pass,
      message: () => (pass ? `expected no write to ${record.name} ${id} setting ${show(set)}` : `expected a write to ${record.name} ${id} setting ${show(set)}\nreceived ${d.outcome === 'accepted' ? show(d.records.map(shownWrite)) : outcomeOf(d)}`),
    };
  },

  /** Accepted with an erasure of this record, by `{ id }` or by `{ identity }`. */
  toEraseRecord(this: MatcherContext, received: DecisionUnderTest, record: AnyRecordKind, target: object): MatcherResult {
    const d = received.decision;
    const pass = d.outcome === 'accepted' && d.records.some((w) => w.op === 'erase' && w.record.name === record.name && this.equals(w.target, target));
    return {
      pass,
      message: () => (pass ? `expected no erasure of ${record.name} ${show(target)}` : `expected an erasure of ${record.name} ${show(target)}\nreceived ${d.outcome === 'accepted' ? show(d.records.map(shownWrite)) : outcomeOf(d)}`),
    };
  },
};
export { FIXTURE_OWNER } from './fixture-staff.ts';
