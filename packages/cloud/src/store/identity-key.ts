import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { canonicalIdentity, type AnyRecordKind, type GroupId } from '@makan/contracts';

/**
 * The identity key of a record: HMAC-SHA256 over (group id, record name,
 * canonical JSON of the record's identity fields) with a secret only the
 * cloud holds (`IDENTITY_KEY_SECRET`). The store's unique identity index is on
 * this key, never on the plaintext phone, so:
 *   - a read of `record_identities` alone reveals no phone;
 *   - an erasure can delete the member's data and keep the key, and one
 *     voucher per phone still holds for that phone (if Joel allows it);
 *   - the station never computes it: identification at the station (Q11.1)
 *     is a cloud call.
 * Rotating the secret means re-keying every identity row from the plaintext
 * still held; erased records cannot be re-keyed, which is the cost of keeping them.
 */
export function identityKey(secret: Uint8Array, groupId: GroupId, record: AnyRecordKind, identity: object): Uint8Array {
  return hmac(sha256, secret, utf8ToBytes(`${groupId}\n${record.name}\n${canonicalIdentity(record, identity)}`));
}
