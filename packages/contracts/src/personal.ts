import { z, type ZodType } from 'zod';
import { DAYS_IN_MONTH } from './client.ts';

/**
 * The personal-data marker. ADR 0005 Q5.2 (b), register row 7.5, spec
 * assumption V7.2: the log holds no personal data. A field that is personal is
 * wrapped in `personal()`. The marker does two jobs:
 *
 *  1. Type level: `Personal<T>` is opaque: it carries T but is not a T, so a
 *     personal value cannot reach a plain field of an event, a log line, a URL
 *     or a vendor request. `reveal()` (`@makan/contracts/reveal`, importable
 *     only by adapters, emulators, the cloud store and tests) is the one exit.
 *     `defineEvent` requires its payload to satisfy `NoPersonal<P>`, so an
 *     event schema containing a personal field is a compile error at the definition.
 *  2. Runtime: the zod schema carries `meta({ personal: true })`, so
 *     `pnpm features check` (T05) walks every event schema and fails on a marked
 *     field, the CLI masks it in human output, and the JSON Schema generator
 *     annotates it for agent tools. The value itself stays a plain string or object.
 *
 * Personal fields may appear in commands (requests from the outside) and in
 * record schemas (records.ts). Never in events, projections or outcomes.
 */
export declare const personalBrand: unique symbol;
export interface Personal<out T> {
  readonly [personalBrand]: T;
}

type Unwrapped<T> = T extends Personal<infer U> ? U : T;

/**
 * Generic over the schema, not its output, so a branded schema keeps its brand.
 * Idempotent: a schema already personal stays `Personal<T>`, never `Personal<Personal<T>>`.
 */
export function personal<S extends ZodType>(schema: S): ZodType<Personal<Unwrapped<z.output<S>>>, z.input<S>> {
  return schema.meta({ personal: true }) as unknown as ZodType<Personal<Unwrapped<z.output<S>>>, z.input<S>>;
}

export function isPersonalSchema(schema: ZodType): boolean {
  return schema.meta()?.['personal'] === true;
}

type Primitive = string | number | boolean | bigint | symbol | null | undefined;
type IsAny<T> = 0 extends 1 & T ? true : false;

/**
 * T with every `Personal<_>` replaced by `never`, recursively. `any` (a
 * `z.any()` field) is `never` too: it could hold anything. The personal
 * check comes before primitives, so a branded id (`RecordId`, a string
 * intersected with a zod brand) passes through unchanged.
 */
export type NoPersonal<T> =
  IsAny<T> extends true
    ? never
    : T extends { readonly [personalBrand]: unknown }
      ? never
      : T extends Primitive
        ? T
        : T extends readonly (infer U)[]
          ? readonly NoPersonal<U>[]
          : { readonly [K in keyof T]: NoPersonal<T[K]> };

/**
 * Intersected onto a schema parameter: `unknown` when T holds no personal
 * field, otherwise an object type the schema lacks, so the call fails to
 * compile and the error names the rule. Used by `defineEvent` (payload) and
 * `defineProjection` (row).
 */
export type NoPersonalCheck<T, Where extends string> = [T] extends [NoPersonal<T>]
  ? unknown
  : { readonly [K in `${Where} holds no personal data (ADR 0005 Q5.2): move the field to a record`]: never };

// The personal values are personal by construction: the schema carries the
// marker and its output is `Personal<_>`, so a field typed with one cannot
// forget `personal()`, and one in an event payload fails `NoPersonal` and the audit.

/** Phone in E.164. Parsing Malaysian local forms (`012-345 6789`) happens in `start sign-up`'s schema. */
export const Phone = personal(z.string().regex(/^\+[1-9]\d{6,14}$/).brand<'Phone'>());
export type Phone = z.output<typeof Phone>;

/** An email address, trimmed and in lower case, so one address is one identity key however it was typed. */
export const Email = personal(z.string().trim().toLowerCase().max(254).pipe(z.email()).brand<'Email'>());
export type Email = z.output<typeof Email>;

/** Birthday as day and month only. The year is not asked (ruling 3, 2026-10-06). */
export const DayMonth = personal(
  z
    .object({ day: z.number().int().min(1).max(31), month: z.number().int().min(1).max(12) })
    .refine((d) => d.day <= (DAYS_IN_MONTH[d.month - 1] ?? 0), 'no such day in that month'),
);
export type DayMonth = z.output<typeof DayMonth>;

/** A person's name as they give it. */
export const PersonName = personal(z.string().trim().min(1).max(80));
export type PersonName = z.output<typeof PersonName>;

/** Mask for human output: +6012****789. Never applied to events, which have nothing to mask. */
export function maskPhone(phone: Phone): string {
  const value = phone as unknown as string;
  const head = value.slice(0, 5);
  const tail = value.slice(-3);
  return `${head}${'*'.repeat(Math.max(1, value.length - head.length - tail.length))}${tail}`;
}
