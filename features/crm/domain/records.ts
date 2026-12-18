import { z } from 'zod';
import { CommandId, DayMonth, Instant, PersonName, Phone, RecordId, defineRecord } from '@makan/contracts';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { CodeHash, Gender, SourceTag, Utm, YearOfBirth } from './commands.ts';

const PassHash = z.string().length(64).brand<'PassHash'>();
type PassHash = z.infer<typeof PassHash>;

/**
 * CRM's two personal records (ADR 0005 Q5.2 b, register 7.5). Both are keyed
 * by identity on the phone; the store indexes an HMAC of it, never the
 * plaintext (kit/record.ts). The log refers to them by id only.
 *
 * Written only through accepted Decisions. A challenge is written by
 * `start sign-up`, armed by `record sign-up code delivery`, counted by a
 * wrong code, verified by `verify sign-up code`, consumed by a right `join`, erased by `erase member`. The member
 * record is written once, by the `join` that consumes the challenge, and
 * erased by `erase member`.
 */

/**
 * One open challenge per phone: a repeat `start sign-up` for the same phone
 * re-arms it (a new code replaces the old one) instead of opening another, so
 * the trailing-hour request list is the rate limit and only the latest code
 * is good. Deleted a day after its last write, so a phone that never joined
 * does not outlive the day.
 */
export const phoneChallenge = defineRecord({
  name: 'phone challenge',
  intent: 'Phone (identity) of a sign-up in progress, the code hash, attempts, expiry, consumed. Personal and secret; outside the log; swept after 24 hours.',
  schema: z.object({
    phone: Phone,
    source: SourceTag,
    /** The utm triple of the link or QR the code was asked from; null for none, and for a challenge stored before utm was kept. */
    utm: Utm.nullable().default(null),
    /** The voucher (offer id) a voucher's own QR names: the link gives that one of its campaign's; null for the campaign's link, and for a challenge stored before it was kept. */
    offer: RecordId.nullable().default(null),
    /**
     * The live member already holding this phone when the code was asked for,
     * or null. Read at `start sign-up`, revealed only after a right code. Never
     * an erased member: this record holds the plaintext phone, so naming the
     * erased id here would re-link the phone to the erased profile.
     */
    memberOfPhone: RecordId.nullable(),
    /**
     * True when the phone's holder was erased: its identity key is kept (ruling
     * 8), so `join` refuses it as `member erased`, with no second voucher. A
     * challenge stored before this field existed predates every erasure (an
     * erasure deletes the phone's challenge), so it reads as false.
     */
    memberOfPhoneErased: z.boolean().default(false),
    /** Instants of code requests, trimmed by the decider on each request: the resend wait reads the last. */
    requestedAt: z.array(Instant),
    sentAt: z.array(Instant).default([]),
    /** The `start sign-up` (its command id) whose delivery is not yet recorded, or null: while one is, `start sign-up` answers `resend too soon` for `resendAfterSeconds` after the request, so a burst sends one code. Only the delivery of that request clears it, so a late outcome of an older one leaves it. Stored before it existed reads as none. */
    pendingRequest: CommandId.nullable().default(null),
    /** sha256(challengeId:code). Null until the adapter reports a send. */
    codeHash: CodeHash.nullable(),
    codeSentAt: Instant.nullable(),
    attempts: z.number().int().min(0),
    /** The `join` command that turned this challenge into a member. */
    consumedBy: CommandId.nullable(),
    /**
     * Set by `verify sign-up code` on a right code: the hash of the browser's
     * member pass (passIdentityOf) and when. A `join` with no code must send
     * that pass, so the challenge id alone, which events and logs carry, is no
     * credential. A new code clears it. Stored before it existed reads as none.
     */
    verified: z.object({ passHash: PassHash, at: Instant }).nullable().default(null),
  }),
  identity: ['phone'],
  retention: { kind: 'expires', hoursAfterLastWrite: 24 },
});
export type PhoneChallenge = typeof phoneChallenge;

/**
 * The member record. Phone, name, gender, birthday and year of birth
 * live here and nowhere else; a member who joined before one was asked holds none of it.
 * Race is not kept: sign-up stopped asking it and the store's migration 0011
 * wiped the answers given before (2026-11-11). Unique
 * per group on the phone's identity key, which is what "exactly one voucher
 * per verified phone" rests on: one phone, one member, one `voucher issued`.
 * `erase member` deletes the data and keeps the identity key (ruling 8, Joel
 * 2026-10-07), so the same phone cannot claim a second opening voucher.
 */
export const memberRecord = defineRecord({
  name: 'member',
  intent: 'Phone (identity), name, gender, birthday and year of birth (none on a member who joined before 2026-10-22, when they were optional). No race (wiped 2026-11-11, migration 0011). Personal; outside the log; erasable.',
  schema: z.object({
    phone: Phone,
    /** Optional here: a member who joined before a name was required holds none. */
    name: PersonName.optional(),
    gender: Gender.optional(),
    birthday: DayMonth.optional(),
    yearOfBirth: YearOfBirth.optional(),
  }),
  identity: ['phone'],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: true },
});
export type MemberRecord = typeof memberRecord;

export const memberPass = defineRecord({
  name: 'member pass',
  intent: "The hash of the secret behind a member's QR code and member page; one per member, replaced at each sign-in. Erased with the member.",
  schema: z.object({ passHash: PassHash }),
  identity: ['passHash'],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: false },
});
export type MemberPassRecord = typeof memberPass;

export function passIdentityOf(pass: string): { passHash: PassHash } {
  return { passHash: PassHash.parse(bytesToHex(sha256(utf8ToBytes(`member pass:${pass}`)))) };
}

export const records = [phoneChallenge, memberRecord, memberPass] as const;
export type CrmRecordKind = (typeof records)[number];
