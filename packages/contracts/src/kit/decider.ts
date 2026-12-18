import type { RecordId } from '../ids.ts';
import type { CommandOf, Issued } from './command.ts';
import type { EmittedOf } from './event.ts';
import type { AnyDeclaration, CommandKindsOf, EventKindsOf } from './feature.ts';
import type { AnyProjection, RowOf } from './projection.ts';
import type { AnyRecordKind, DataOf, IdentityOf, RecordWriteOf } from './record.ts';

/**
 * The decider: `(state, command) -> decision`, pure (proposal section 2, ADR
 * 0005 consequences). No database, no clock, no randomness: time arrives on
 * the issued command, new record ids derive from the command id
 * (`recordIdOf`), settings arrive as state.
 *
 * One handler per command kind. A handler names the state it needs in `load`
 * (projection rows, records by id, records by identity, identity holders),
 * in `thenLoad` what it needs that only the first state names (a
 * challenge's member, an identification's member), and in `lastLoad` what
 * only the second names (that member's inviter); the executor reads
 * those inside the transaction, under the stream lock, calls `decide`, then
 * appends the events, applies the record writes and folds the new events
 * into every projection, all in one commit.
 *
 * The handler's return type is narrowed by the manifest (kit/feature.ts): a
 * handler for kind K may emit only the kinds the manifest says K emits and
 * refuse only with the refusals it says K refuses. An undeclared emission or
 * refusal is a compile error in decider.ts, not a runtime audit finding.
 *
 * Accepted decisions may carry record writes; that is the only path that
 * writes personal data. A refusal is a domain answer, not an error: the CLI
 * maps it to exit code 1 (CLI standard s5) and nothing is written.
 */

export type Detail = Readonly<Record<string, string | number | boolean>>;

export interface Accepted<Ev, Rw> {
  readonly outcome: 'accepted';
  readonly events: readonly Ev[];
  readonly records: readonly Rw[];
}
export interface Refused<X extends string> {
  readonly outcome: 'refused';
  readonly refusal: X;
  readonly detail?: Detail;
}
export type Decision<Ev, X extends string, Rw> = Accepted<Ev, Rw> | Refused<X>;

export function accept<Ev, Rw = never>(events: readonly Ev[], records: readonly Rw[] = []): Accepted<Ev, Rw> {
  return { outcome: 'accepted', events, records };
}
export function refuse<const X extends string>(refusal: X, detail?: Detail): Refused<X> {
  return detail === undefined ? { outcome: 'refused', refusal } : { outcome: 'refused', refusal, detail };
}

// --- State a handler loads -------------------------------------------------

export interface ProjectionRowEntry<P extends AnyProjection> {
  readonly from: 'projection row';
  readonly projection: P;
  readonly key: string;
}
export interface RecordEntry<R extends AnyRecordKind> {
  readonly from: 'record';
  readonly record: R;
  readonly id: RecordId;
}
export interface RecordByIdentityEntry<R extends AnyRecordKind> {
  readonly from: 'record by identity';
  readonly record: R;
  readonly identity: IdentityOf<R>;
}
/** Who holds an identity key, erased or not: an erasure that keeps the key keeps the holder. */
export interface IdentityHolderEntry<R extends AnyRecordKind> {
  readonly from: 'identity holder';
  readonly record: R;
  readonly identity: IdentityOf<R>;
}
/**
 * One condition on a record's data, at `path` (a field, or a field of a
 * field): equal to `is`, a number within `from` and `until`, both
 * inclusive, or `missing` (the field is absent or null). A record without
 * the field meets only `missing`.
 */
export type RecordMatch =
  | { readonly path: readonly string[]; readonly is: string | number }
  | { readonly path: readonly string[]; readonly from?: number; readonly until?: number }
  | { readonly path: readonly string[]; readonly missing: true };

/**
 * The records of a kind whose data meets every condition (none: every
 * record), erased ones never, among `ids` when it names some: how many, and
 * a page of their ids, newest first (ids are UUIDv7), after `after`. Matched
 * by the store, so a decider learns who matches without any record's data
 * leaving the store.
 */
export interface RecordsMatchingEntry<R extends AnyRecordKind> {
  readonly from: 'records matching';
  readonly record: R;
  readonly where: readonly RecordMatch[];
  readonly ids?: readonly RecordId[];
  readonly after?: RecordId;
  readonly limit: number;
}
export function recordsMatching<R extends AnyRecordKind>(
  record: R,
  where: readonly RecordMatch[],
  page: { readonly ids?: readonly RecordId[]; readonly after?: RecordId; readonly limit: number },
): RecordsMatchingEntry<R> {
  return { from: 'records matching', record, where, ...(page.ids !== undefined && { ids: page.ids }), ...(page.after !== undefined && { after: page.after }), limit: page.limit };
}
export interface RecordsMatched {
  readonly ids: readonly RecordId[];
  readonly count: number;
}

export type StateEntry = ProjectionRowEntry<AnyProjection> | RecordEntry<AnyRecordKind> | RecordByIdentityEntry<AnyRecordKind> | IdentityHolderEntry<AnyRecordKind> | RecordsMatchingEntry<AnyRecordKind>;
export type StateSpec = Readonly<Record<string, StateEntry>>;

export function row<P extends AnyProjection>(projection: P, key: string): ProjectionRowEntry<P> {
  return { from: 'projection row', projection, key };
}
export function record<R extends AnyRecordKind>(record: R, id: RecordId): RecordEntry<R> {
  return { from: 'record', record, id };
}
/** The record holding this identity, read through the store's keyed identity index. An erased record holds no data, so it is not found here. */
export function recordByIdentity<R extends AnyRecordKind>(record: R, identity: IdentityOf<R>): RecordByIdentityEntry<R> {
  return { from: 'record by identity', record, identity };
}

/**
 * The id holding this identity key and whether its record was erased. Only a
 * record whose retention keeps its identity key on erasure can be found
 * erased: that is how one voucher per phone survives an erasure (ruling 8).
 */
export function identityHolder<R extends AnyRecordKind>(record: R, identity: IdentityOf<R>): IdentityHolderEntry<R> {
  return { from: 'identity holder', record, identity };
}

export type Loaded<En> =
  En extends ProjectionRowEntry<infer P>
    ? RowOf<P> | undefined
    : En extends RecordEntry<infer R>
      ? DataOf<R> | undefined
      : En extends RecordByIdentityEntry<infer R>
        ? { readonly id: RecordId; readonly data: DataOf<R> } | undefined
        : En extends IdentityHolderEntry<AnyRecordKind>
          ? { readonly id: RecordId; readonly erased: boolean } | undefined
          : En extends RecordsMatchingEntry<AnyRecordKind>
            ? RecordsMatched
            : never;
export type LoadedState<S extends StateSpec> = { readonly [K in keyof S]: Loaded<S[K]> };

// --- Handlers typed from the manifest's declaration -----------------------

type EntryOf<Dc extends AnyDeclaration, K extends string> = Dc['commands'] extends { readonly [P in K]: infer En } ? En : never;
export type EmitsOf<Dc extends AnyDeclaration, K extends string> = EntryOf<Dc, K> extends { readonly emits: readonly (infer X)[] } ? X : never;
export type RefusesOf<Dc extends AnyDeclaration, K extends string> = EntryOf<Dc, K> extends { readonly refuses: readonly (infer X extends string)[] } ? X : never;
export type IssuedOf<Dc extends AnyDeclaration, K extends string> = Issued<CommandOf<Extract<CommandKindsOf<Dc>, { readonly kind: K }>>>;
export type EmittedFor<Dc extends AnyDeclaration, K extends string> = EmittedOf<Extract<EventKindsOf<Dc>, { readonly kind: EmitsOf<Dc, K> }>>;
export type DecisionFor<Dc extends AnyDeclaration, K extends string, R extends AnyRecordKind> = Decision<EmittedFor<Dc, K>, RefusesOf<Dc, K>, RecordWriteOf<R>>;

/** A handler with its state type hidden, as the decider map and the runtime hold it. */
export interface Handler<Dc extends AnyDeclaration, K extends string, R extends AnyRecordKind> {
  readonly kind: K;
  load(command: IssuedOf<Dc, K>): StateSpec;
  thenLoad?(state: LoadedState<StateSpec>, command: IssuedOf<Dc, K>): StateSpec;
  lastLoad?(state: LoadedState<StateSpec>, command: IssuedOf<Dc, K>): StateSpec;
  decide(state: LoadedState<StateSpec>, command: IssuedOf<Dc, K>): DecisionFor<Dc, K, R>;
}

/** One handler per command kind of the declaration. A missing kind is a missing property. */
export type Decider<Dc extends AnyDeclaration, R extends AnyRecordKind> = {
  readonly [K in CommandKindsOf<Dc>['kind']]: Handler<Dc, K, R>;
};

/**
 * A handler of any feature, as the registry, the runtime and the tools hold
 * it. Structural on purpose: a `Handler<Dc, K, R>` instantiation is compared
 * by variance, which would make `Handler<crm, 'join'>` unrelated to
 * `Handler<any, string>`.
 */
export interface AnyHandler {
  readonly kind: string;
  load(command: Issued<{ readonly kind: string; readonly body: unknown }>): StateSpec;
  thenLoad?(state: LoadedState<StateSpec>, command: Issued<{ readonly kind: string; readonly body: unknown }>): StateSpec;
  lastLoad?(state: LoadedState<StateSpec>, command: Issued<{ readonly kind: string; readonly body: unknown }>): StateSpec;
  decide(state: LoadedState<StateSpec>, command: Issued<{ readonly kind: string; readonly body: unknown }>): Decision<unknown, string, unknown>;
}
export type AnyDecider = Readonly<Record<string, AnyHandler>>;

/**
 * Curried on the declaration's type (imported with `import type` from
 * manifest.ts, so there is no runtime cycle) and the feature's record kinds:
 *
 *   const { on, define } = deciderFor<typeof declared, CrmRecordKind>();
 *   export const decider = define({ join: on('join', { load: (c) => ({...}), decide(state, c) {...} }) });
 *
 * `on` infers the state type from `load` and types `decide`'s state from it.
 */
export function deciderFor<Dc extends AnyDeclaration, R extends AnyRecordKind = never>() {
  function on<K extends CommandKindsOf<Dc>['kind'], S extends StateSpec, S2 extends StateSpec, S3 extends StateSpec>(
    kind: K,
    handler: {
      readonly load: (command: IssuedOf<Dc, K>) => S;
      readonly thenLoad: (state: LoadedState<S>, command: IssuedOf<Dc, K>) => S2;
      readonly lastLoad: (state: LoadedState<S> & LoadedState<S2>, command: IssuedOf<Dc, K>) => S3;
      readonly decide: (state: LoadedState<S> & LoadedState<S2> & LoadedState<S3>, command: IssuedOf<Dc, K>) => DecisionFor<Dc, K, R>;
    },
  ): Handler<Dc, K, R>;
  function on<K extends CommandKindsOf<Dc>['kind'], S extends StateSpec, S2 extends StateSpec>(
    kind: K,
    handler: {
      readonly load: (command: IssuedOf<Dc, K>) => S;
      readonly thenLoad: (state: LoadedState<S>, command: IssuedOf<Dc, K>) => S2;
      readonly decide: (state: LoadedState<S> & LoadedState<S2>, command: IssuedOf<Dc, K>) => DecisionFor<Dc, K, R>;
    },
  ): Handler<Dc, K, R>;
  function on<K extends CommandKindsOf<Dc>['kind'], S extends StateSpec>(
    kind: K,
    handler: {
      readonly load: (command: IssuedOf<Dc, K>) => S;
      readonly decide: (state: LoadedState<S>, command: IssuedOf<Dc, K>) => DecisionFor<Dc, K, R>;
    },
  ): Handler<Dc, K, R>;
  function on<K extends CommandKindsOf<Dc>['kind']>(kind: K, handler: Omit<Handler<Dc, K, R>, 'kind'>): Handler<Dc, K, R> {
    return { kind, ...handler };
  }
  const define = (handlers: Decider<Dc, R>): Decider<Dc, R> => handlers;
  return { on, define };
}
