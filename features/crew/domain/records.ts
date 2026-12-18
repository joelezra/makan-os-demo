import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { z } from 'zod';
import { PersonName, Phone, defineRecord } from '@makan/contracts';

/** The sha256 of a secret, as hex: a sign-up link's token, a PIN's keyed hash or a crew pass. The secret itself is never kept. */
export const SecretHash = z.string().length(64).brand<'SecretHash'>();
export type SecretHash = z.infer<typeof SecretHash>;

/**
 * The hash of a secret under a purpose and a salt, so the same PIN at two crew members hashes apart: sha256 of
 * `<purpose>:<salt>:<secret>` as hex. A PIN reaches a decider only as the cloud's keyed hash of it
 * (kit/keyed-secret.ts), so what is kept for a PIN cannot be undone by trying every PIN without the cloud's key;
 * a link's token and a crew pass are long random secrets, hashed as sent (the command center reproduces a token's
 * hash with Web Crypto, salt empty).
 */
export function secretHashOf(purpose: 'sign-up link' | 'sign-up pin' | 'crew pin' | 'crew pass', salt: string, secret: string): SecretHash {
  return SecretHash.parse(bytesToHex(sha256(utf8ToBytes(`${purpose}:${salt}:${secret}`))));
}

/**
 * A sign-up link's secrets (fnb-pos docs/spec/staff-app.md A2): the hash of
 * the token its address holds and of the PIN the manager gives with it. The
 * command center makes both and shows them once; the events name only the
 * link, and whether it is open, closed or locked is read from them.
 */
export const crewSignUpLink = defineRecord({
  name: 'crew sign-up link',
  intent: "A crew sign-up link's token hash (identity) and its PIN hash. Expires after the longest a link stays open.",
  schema: z.object({ tokenHash: SecretHash, pinHash: SecretHash }),
  identity: ['tokenHash'],
  retention: { kind: 'expires', hoursAfterLastWrite: 31 * 24 },
});

/**
 * A crew member's phone (identity), name and own PIN hash, outside the log
 * (A2). One phone, one crew account in a group. Erased when the
 * registration is declined, so the phone may sign up again.
 *
 * The wrong PINs typed in a row are counted here, not in events: a sign-in
 * names only a phone, and its answer carries its events, so an event of a
 * wrong PIN would tell whoever typed a phone number whose it is. Whether the
 * crew member may sign in (approved, not ended) is read from the events.
 */
export const crewMemberRecord = defineRecord({
  name: 'crew member',
  intent: "A crew member's phone (identity), name, PIN hash and wrong PINs typed in a row at sign-in. Personal; outside the log; erasable.",
  schema: z.object({ phone: Phone, name: PersonName, pinHash: SecretHash, pinAttempts: z.number().int().min(0) }),
  identity: ['phone'],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: false },
});

/** The hash of the pass a crew member's phone holds after sign-in, one per crew member, replaced at each sign-in and erased when the crew member is ended (A2, A3). */
export const crewPass = defineRecord({
  name: 'crew pass',
  intent: "The hash of the secret a crew member's phone signs in with; one per crew member, replaced at each sign-in, erased when they are ended.",
  schema: z.object({ passHash: SecretHash }),
  identity: ['passHash'],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: false },
});

/** The identity a crew pass is held under: what sign-in writes and what the cloud looks a pass up by. */
export function crewPassIdentityOf(pass: string): { passHash: SecretHash } {
  return { passHash: secretHashOf('crew pass', '', pass) };
}

export const records = [crewSignUpLink, crewMemberRecord, crewPass] as const;
export type CrewRecordKind = (typeof records)[number];
