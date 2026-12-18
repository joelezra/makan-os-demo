// crm's own type claims: its manifest compiles against its folder, and the
// design claim (g) holds, a `join` carries no phone, so "verified phone" is
// true by construction (the phone is the one the challenge holds). The
// kit's claims (T04-T06) are proven on a fixture in
// packages/contracts/src/tests/claims.type-test.ts. Every `@ts-expect-error`
// must be used: tsc fails with TS2578 if the line under it compiles.
import type { z } from 'zod';
import { declareFeature, type BodyOf, type Personal, type Phone, type RecordId } from '@makan/contracts';
import { Join, NoticeVersion, SignUpCode, StartSignUp, commands } from '../commands.ts';
import { events } from '../events.ts';
import { declared, manifest } from '../manifest.ts';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

declare const id: RecordId;
declare const phone: Phone;

// --- positive controls: the real manifest, redeclared against the folder's tuples ---

export const positiveManifest = manifest;
export const positiveRedeclared = declareFeature(commands, events)({ name: 'crm', pillar: 'CRM', intent: 'x', commands: declared.commands, events: declared.events });

// --- (g) the `join` command type has no phone field --------------------------

type JoinBody = BodyOf<typeof Join>;
export type JoinHasNoPhone = Expect<Equal<'phone' extends keyof JoinBody ? true : false, false>>;
// @ts-expect-error T04 (g) there is no phone on a join body
export type JoinPhone = JoinBody['phone'];
declare const personalName: JoinBody['name'];
declare const personalGender: JoinBody['gender'];
export const joinBody: JoinBody = {
  challengeId: id,
  code: SignUpCode.parse('123456'),
  name: personalName,
  gender: personalGender,
  consent: { noticeVersion: NoticeVersion.parse('ngj-draft-2026-10'), channels: { whatsapp: true, sms: false } },
  // @ts-expect-error T04 (g) a phone cannot be passed to join
  phone,
};
// Control: `start sign-up` is where the phone is, and it is personal there.
export type StartSignUpPhoneIsPersonal = Expect<Equal<BodyOf<typeof StartSignUp>['phone'], Personal<string & z.core.$brand<'Phone'>>>>;
