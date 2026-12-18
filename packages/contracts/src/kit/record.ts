import type { ZodType } from 'zod';
import type { GroupId, RecordId } from '../ids.ts';

/**
 * A personal record: the group-scoped record of ADR 0005 Q5.2 (b) and register
 * row 7.5. The event log refers to it by id and holds none of its fields. It is
 * NOT a projection: it cannot be rebuilt from the log, by design, and it can be
 * erased while the log stands. CRM has two (`phone challenge`, `member`);
 * buyer capture (e-invoice) is the next.
 *
 * Writes happen in exactly one place: the `records` half of a decider's
 * accepted Decision, applied by the executor in the same transaction as the
 * append. So a record is written only when the domain accepted the command
 * that carried its data.
 *
 * `identity` names the fields that make a record unique within a group (the
 * phone). The store never indexes the plaintext: it keeps a unique index on
 * an identity key, HMAC-SHA256 over (group, record, canonical identity) with
 * a secret only `cloud` holds (cloud/src/store/schema.sql). A decider looks a
 * record up by identity through `recordByIdentity` in its `load`.
 *
 * `retention` is what the store's sweep and erasure do with it: a challenge
 * expires a day after its last write; a member stays until erased, and an
 * erasure may keep the identity key so one voucher per phone survives it.
 */
export type Retention =
  | { readonly kind: 'expires'; readonly hoursAfterLastWrite: number }
  | { readonly kind: 'until erased'; readonly keepIdentityKeyOnErasure: boolean };

export interface RecordKind<Name extends string, D extends object, I extends string> {
  readonly name: Name;
  readonly schema: ZodType<D>;
  readonly identity: readonly I[];
  readonly retention: Retention;
  /** One line for MAP.gen.md: what it holds and why it is not in the log. */
  readonly intent: string;
}

export function defineRecord<const Name extends string, D extends object, const I extends keyof D & string>(spec: {
  name: Name;
  intent: string;
  schema: ZodType<D>;
  identity: readonly I[];
  retention: Retention;
}): RecordKind<Name, D, I> {
  return Object.freeze({ ...spec });
}

export type AnyRecordKind = RecordKind<string, object, string>;
export type DataOf<R> = R extends RecordKind<string, infer D, string> ? D : never;
export type IdentityOf<R> = R extends RecordKind<string, infer D, infer I> ? Pick<D, I & keyof D> : never;

/**
 * A record write the decider returns inside an accepted Decision: `set`
 * merges fields into what exists; `erase` deletes a record's data (PDPA
 * erasure), found by id or by identity, and keeps or drops its identity key
 * per the record's `retention`. An erased record is never written again.
 */
export type RecordWrite<R extends AnyRecordKind = AnyRecordKind> = RecordSet<R> | RecordErasure<R>;
export interface RecordSet<R extends AnyRecordKind = AnyRecordKind> {
  readonly op: 'set';
  readonly record: R;
  readonly id: RecordId;
  readonly set: Partial<DataOf<R>>;
}
export interface RecordErasure<R extends AnyRecordKind = AnyRecordKind> {
  readonly op: 'erase';
  readonly record: R;
  readonly target: { readonly id: RecordId } | { readonly identity: IdentityOf<R> };
}

/** One write per record kind of the union, so `set` is checked against its own record. */
export type RecordWriteOf<R extends AnyRecordKind> = R extends AnyRecordKind ? RecordWrite<R> : never;

export function write<R extends AnyRecordKind>(record: R, id: RecordId, set: Partial<DataOf<R>>): RecordSet<R> {
  return { op: 'set', record, id, set };
}

/** Erase the record with this id. Nothing to erase is not an error: an erasure converges. */
export function erase<R extends AnyRecordKind>(record: R, id: RecordId): RecordErasure<R> {
  return { op: 'erase', record, target: { id } };
}

/** Erase the record holding this identity, if any: how a decider reaches a record it knows by its personal data only. */
export function eraseByIdentity<R extends AnyRecordKind>(record: R, identity: IdentityOf<R>): RecordErasure<R> {
  return { op: 'erase', record, target: { identity } };
}

/**
 * The identity of a record as one canonical string: the identity fields in
 * the order the record declares them. The store keys its identity index on an
 * HMAC of (group, record name, this string); the test helpers compare it. One
 * definition, so a lookup by identity finds what a write indexed.
 */
export function canonicalIdentity(record: AnyRecordKind, identity: object): string {
  const fields = identity as Readonly<Record<string, unknown>>;
  // eslint-disable-next-line no-restricted-properties -- E06 exit: the store HMACs this string at once; it is never kept or logged
  return JSON.stringify(record.identity.map((field) => fields[field] ?? null));
}

/**
 * The read side a process manager is given. No write method: writes go
 * through Decisions. No lookup by identity: only a decider needs that, and it
 * asks through `load` so the read happens under the stream lock.
 */
export interface RecordsReader {
  get<R extends AnyRecordKind>(record: R, groupId: GroupId, id: RecordId): Promise<DataOf<R> | null>;
}
