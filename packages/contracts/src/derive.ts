import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { CommandId, uuidLayout } from './ids.ts';

/**
 * A command id derived from (namespace, name): SHA-256 into the UUID layout,
 * version and variant bits set. The same pair gives the same id on the cloud
 * and on a station, so a step issued again after a crash replays instead of
 * deciding twice. A derived id does not sort by time; nothing orders by
 * command id.
 */
export function deriveCommandId(namespace: string, name: string): CommandId {
  return CommandId.parse(uuidLayout(sha256(utf8ToBytes(`${namespace}\n${name}`)).slice(0, 16)));
}
