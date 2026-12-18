import type { ZodType, z } from 'zod';
import type { Emitted, KindTraits, StoredEvent } from '../envelope.ts';
import type { NoPersonalCheck, personalBrand } from '../personal.ts';

/**
 * An event kind: name, version, payload schema, traits. The payload must hold
 * no personal field (ADR 0005 Q5.2): a `personal()` field in an event payload
 * is a compile error at `defineEvent`, before the audit ever runs. Nor a free
 * text string, which could carry a personal value past that check: every
 * string leaf is a zod brand or a literal union (`NoFreeTextCheck`). Versioning
 * per ADR 0005 A.7: a changed shape is a new version with an upcaster from the
 * old one, stored events are never rewritten.
 */
export interface EventKind<K extends string, V extends number, P, T extends KindTraits> {
  readonly kind: K;
  readonly kindVersion: V;
  readonly payload: ZodType<P>;
  readonly traits: T;
  /** One line of what happened, in the past tense. For MAP.gen.md and help. */
  readonly intent: string;
  /** Upcasters keyed by older version number; applied on read. */
  readonly upcast: Readonly<Record<number, (older: unknown) => P>>;
  /**
   * Build an emission. The only way a decider makes one, so kind and version
   * are never typed by hand. `scopeFields` is derived from the traits: `{}`
   * for a group-scoped kind, where an `outletId` does not compile.
   */
  emit(payload: P, scopeFields: ScopeFieldsOf<T>): Emitted<K, V, P, T>;
}

type Primitive = string | number | boolean | bigint | symbol | null | undefined;

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` fits a record keyed by a pattern (`n:${string}`, `string`), never one keyed by literals
type HasHole<K extends string> = {} extends Record<K, 1> ? true : false;

/** An object whose keys are free text: a `string` or pattern index with values; a key that is a brand or a literal is fine. */
type FreeKeyed<T> = [Exclude<Extract<keyof T, string>, z.core.$brand>] extends [never] ? false : [T[keyof T]] extends [never] ? false : HasHole<Exclude<Extract<keyof T, string>, z.core.$brand>>;

/**
 * T with every free-text leaf replaced by `never`, recursively. A string leaf
 * passes as a zod brand (`string & $brand<'X'>`) or a literal union
 * (`'sms' | 'whatsapp'`); plain `string` and a template with a hole
 * (`n:${string}`) do not, as a value or as a record key. A function or a
 * class instance with methods (`Uint8Array`) could carry text too, so it
 * fails as well. `Personal<_>` and `any` are `NoPersonalCheck`'s.
 */
type NoFreeText<T> =
  T extends { readonly [personalBrand]: unknown }
    ? T
    : T extends string
      ? T extends z.core.$brand
        ? T
        : string extends T
          ? never
          : HasHole<T> extends true
            ? never
            : T
      : T extends Primitive
        ? T
        : T extends (...args: never[]) => unknown
          ? never
          : T extends readonly (infer U)[]
            ? readonly NoFreeText<U>[]
            : FreeKeyed<T> extends true
              ? never
              : { readonly [K in keyof T]: NoFreeText<T[K]> };

/** `unknown` when every string in T is a brand, a literal union or personal; otherwise a type the schema lacks, naming the rule. */
export type NoFreeTextCheck<T, Where extends string> = [T] extends [NoFreeText<T>]
  ? unknown
  : { readonly [K in `${Where} holds no free-text string (T02): brand it, use an enum or mark it personal()`]: never };

export type ScopeFieldsOf<T extends KindTraits> = Omit<Emitted<string, number, unknown, T>, 'kind' | 'kindVersion' | 'payload'>;

export function defineEvent<const K extends string, const V extends number, P, const T extends KindTraits>(spec: {
  kind: K;
  version: V;
  intent: string;
  payload: ZodType<P> & NoPersonalCheck<P, 'an event payload'> & NoFreeTextCheck<P, 'an event payload'>;
  traits: T;
  upcast?: Readonly<Record<number, (older: unknown) => P>>;
}): EventKind<K, V, P, T> {
  const { kind, version, intent, payload, traits, upcast = {} } = spec;
  return Object.freeze({
    kind,
    kindVersion: version,
    intent,
    payload,
    traits,
    upcast,
    // The scope fields are exactly what the traits demand (`{}` for a group kind), so spreading them builds the Emitted type.
    emit: (body: P, scopeFields: ScopeFieldsOf<T>) => ({ kind, kindVersion: version, payload: body, ...scopeFields }) as Emitted<K, V, P, T>,
  });
}

export type AnyEventKind = EventKind<string, number, unknown, KindTraits>;
export type EventOf<E extends AnyEventKind> = E extends EventKind<infer K, infer V, infer P, infer T> ? StoredEvent<K, V, P, T> : never;
export type EmittedOf<E extends AnyEventKind> = E extends EventKind<infer K, infer V, infer P, infer T> ? Emitted<K, V, P, T> : never;

/** Narrow a stored event union to one kind: `ofKind(e, MemberJoined)`. */
export function ofKind<E extends AnyEventKind>(event: StoredEvent, kind: E): event is EventOf<E> {
  return event.kind === kind.kind && event.kindVersion === kind.kindVersion;
}
