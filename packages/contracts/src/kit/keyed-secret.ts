import { z } from 'zod';
import type { AnyCommandKind } from './command.ts';

/** A keyed hash of a secret, as hex: what a body holds in a secret's place once the cloud has keyed it. */
export const KeyedSecret = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .brand<'KeyedSecret'>();
export type KeyedSecret = z.infer<typeof KeyedSecret>;

/**
 * Keyed secrets: a short secret a person types (a six-digit PIN) that a
 * command checks or sets. A plain hash of one falls to trying every value in
 * seconds, so the cloud never lets the secret past its first step:
 *
 *   - the command's body carries the secret in clear in its `from` field;
 *   - before the body is parsed, the cloud checks that field against its
 *     schema, takes it out and puts in `into` an HMAC of (group id, purpose,
 *     secret) whose key is held outside the database;
 *   - the decider, the events, the records and the outcome log see only that
 *     keyed hash, which a feature may salt and hash again before it keeps it.
 *
 * Whatever a caller sent in `into` is thrown away first, so no caller
 * chooses a key. A body whose `from` is missing or does not fit reaches the
 * decider without `into`, and the decider refuses it as a wrong secret.
 */
export interface KeyedSecretField {
  readonly command: AnyCommandKind;
  /** The body field holding the secret as typed; its schema declares it optional, and the cloud removes it before the body is parsed. */
  readonly from: string;
  /** The body field the cloud fills with the secret's KeyedSecret; its schema declares it optional. */
  readonly into: string;
  /** What the secret is for, keyed with it, so one value typed for two purposes keys apart. */
  readonly purpose: string;
}
