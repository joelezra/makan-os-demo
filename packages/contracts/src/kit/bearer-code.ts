import { z } from 'zod';
import type { AnyCommandKind } from './command.ts';
import type { AnyEventKind } from './event.ts';

/**
 * Bearer codes: secrets printed on something a person carries, where whoever
 * holds the code holds its value (a cash voucher card). The rules that make
 * one safe are the cloud's, so a feature only declares where its codes are:
 *
 *   - the cloud draws each code from the operating system's random source
 *     when a `mint` command arrives; no secret is sent, and none is stored;
 *   - the store keeps a keyed hash of each code (an HMAC whose key is held
 *     outside the database) and never the code; the feature's event carries
 *     those keys, and the store indexes them in the same transaction as the
 *     event, from the event's own payload, so the index can be rebuilt;
 *   - a `resolve` command arrives with a code in clear; the cloud swaps it
 *     for what the index says the code names (or null) before the body is
 *     parsed, so the decider, the events and the outcome log never see it;
 *   - the codes leave the cloud once, in the answer to the request that
 *     minted them. A retry of that command id answers its events and no code.
 *
 * The indexed event is one the cloud's own stream appends (a command's, or a
 * deferred command's from the inbox); a station's ingested events are not indexed.
 *
 * A field the cloud fills is sealed: whatever the caller sent in it is thrown
 * away first, so no caller chooses a key or names a card it did not scan.
 */

/** A code as the cloud mints it: ten characters of Crockford base32 (no I, L, O or U), about 50 bits. */
export const BEARER_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{10}$/;
export const BEARER_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const BEARER_CODE_LENGTH = 10;

/** The most codes one command mints. */
export const MAX_MINTED_CODES = 10_000;

/** The keyed hash of a code, as hex: what an event and the index hold in the code's place. */
export const BearerCodeKey = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .brand<'BearerCodeKey'>();
export type BearerCodeKey = z.infer<typeof BearerCodeKey>;

/** What a mint command's sealed field holds once the cloud filled it: which key made the hashes, and one hash per code, in order. */
export const MintedKeys = z.object({ keyId: z.number().int().min(1).max(32767), keys: z.array(BearerCodeKey).min(1).max(MAX_MINTED_CODES) });
export type MintedKeys = z.infer<typeof MintedKeys>;

/** What a code names, as its feature's event says it: ids and numbers only, never the code. */
export type BearerRef = Readonly<Record<string, string | number>>;

export interface BearerMint {
  readonly command: AnyCommandKind;
  /** How many codes this body asks for, read from the body parsed without its sealed field; 0 when it asks for none. */
  countOf(body: unknown): number;
  /** The body field the cloud fills with a MintedKeys: the schema declares it optional, and the decider refuses a body without it. */
  readonly into: string;
  /**
   * The minted codes as the file that is handed over once (a sheet for a printer), from the accepted answer's
   * events and its codes in order. A caller that saves the codes for a person (the CLI's `--codes-to`) writes
   * this; without it, one code a line.
   */
  fileOf?(events: readonly { readonly kind: string; readonly payload: unknown }[], codes: readonly string[]): string;
}

export interface BearerResolve {
  readonly command: AnyCommandKind;
  /** The body field holding the code as scanned. The cloud removes it before the body is parsed. */
  readonly from: string;
  /** The body field the cloud fills with the code's BearerRef, or null when the index holds no such code. */
  readonly into: string;
  /** What the printed text starts with before the code (`KMV-`), in its exact spelling: dropped before the code is hashed, never hashed with it. */
  readonly prefix?: string;
}

export interface BearerIndexEntry {
  readonly keyId: number;
  readonly codeKey: string;
  readonly ref: BearerRef;
}

/** An event that carries code keys, and what each names: the store indexes these when it appends the event. */
export interface BearerIndex {
  readonly event: AnyEventKind;
  entriesOf(payload: unknown): readonly BearerIndexEntry[];
}

export interface BearerCodesJoin {
  readonly mint?: readonly BearerMint[];
  readonly resolve?: readonly BearerResolve[];
  /** Each event that carries keys (one per kind of code): a resolve answers whichever names the code, so each kind's ref has its own fields. */
  readonly index: readonly BearerIndex[];
}

/**
 * The code in a scanned text: the declared prefix dropped from its front when
 * it is there, and the ten characters that follow, exactly as sent. Nothing is
 * folded: small letters, a look-alike letter (I, L, O) or a space make the
 * text no code, and the answer null. The scanner's side spells a code the one
 * canonical way before it sends it; the cloud hashes what it is given.
 */
export function bearerCodeOf(text: string, prefix?: string): string | null {
  const code = prefix !== undefined && text.startsWith(prefix) ? text.slice(prefix.length) : text;
  return BEARER_CODE_PATTERN.test(code) ? code : null;
}
