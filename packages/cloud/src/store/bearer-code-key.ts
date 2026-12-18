import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import type { GroupId } from '@makan/contracts';

/**
 * The key of a bearer code (kit/bearer-code.ts): HMAC-SHA256 over (group id,
 * the code) with a secret only the cloud holds (`CARD_CODE_KEY_SECRET`). The
 * events and the store's code index hold this key and never the code, so:
 *   - a read of the log or of `code_index` alone reveals no code: a code has
 *     about 50 bits, and a plain hash of it would fall to trying them all;
 *   - the same code in another group has another key.
 * It is its own secret, not the identity key's: that one can be turned by
 * re-keying from the phones still held, and this one cannot, because no code
 * is held. A new secret takes a new key id and makes the codes minted from
 * then on; an older one stays to read its codes until their last day, then goes.
 */
export function bearerCodeKey(secret: Uint8Array, groupId: GroupId, code: string): Uint8Array {
  return hmac(sha256, secret, utf8ToBytes(`${groupId}\nbearer code\n${code}`));
}

/** The secrets by key id, and the id new codes are keyed with. */
export interface BearerCodeKeys {
  readonly mintWith: number;
  readonly keys: ReadonlyMap<number, Uint8Array>;
}
