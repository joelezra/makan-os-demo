import type { z } from 'zod';

/** The longest a one-time value is kept: a few minutes, so a value nobody read does not outlive the moment it was for. */
export const ONE_TIME_VALUE_MAX_KEEP_MS = 5 * 60 * 1000;

/**
 * A one-time value: something a station effect learns from a seam that the
 * station must use once and never keep (a single-use code the cloud minted for
 * one bill, printed on that bill's receipt and shown on its paid screen). It
 * lives in the station's memory only, keyed by a record id (the bill), and is
 * gone after `keepMs`, once it is used and let go, or when the station
 * restarts. It is never an event, a projection row, an outcome or a log line.
 * An effect gives it and another effect or a screen reads it; only the effects
 * that declare it (`gives`, `reads`) may.
 */
export interface OneTimeValue<T> {
  readonly name: string;
  readonly intent: string;
  readonly value: z.ZodType<T>;
  /** How long it is kept at most, from when it is given: up to ONE_TIME_VALUE_MAX_KEEP_MS. */
  readonly keepMs: number;
}

export type AnyOneTimeValue = OneTimeValue<unknown>;
export type HeldOf<V> = V extends OneTimeValue<infer T> ? T : never;

/** Declares a one-time value; throws on a keep longer than ONE_TIME_VALUE_MAX_KEEP_MS or not above 0. */
export function defineOneTimeValue<T>(spec: OneTimeValue<T>): OneTimeValue<T> {
  if (!(spec.keepMs > 0 && spec.keepMs <= ONE_TIME_VALUE_MAX_KEEP_MS)) throw new Error(`one-time value '${spec.name}' keeps for ${String(spec.keepMs)} ms: give 1 to ${String(ONE_TIME_VALUE_MAX_KEEP_MS)}`);
  return Object.freeze({ ...spec });
}
