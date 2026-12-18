import { z } from 'zod';
import { CrewMemberId, KeyedSecret, OUTLET_ID_GATE, OutletId, PersonName, Phone, RecordId, defineCommand } from '@makan/contracts';
import { SecretHash } from './records.ts';
import { PIN_DIGITS, SIGN_UP_LINK_DAYS } from './values.ts';

/** A crew sign-up link's id (fnb-pos docs/spec/staff-app.md A2). */
export const SignUpLinkId = RecordId;

const SignUpToken = z.string().min(32).max(128).regex(/^[A-Za-z0-9_-]+$/).brand<'SignUpToken'>();

const Pin = z.string().regex(new RegExp(`^\\d{${String(PIN_DIGITS)}}$`)).brand<'Pin'>();

const CrewPassSecret = z.string().min(32).max(128).regex(/^[A-Za-z0-9_-]+$/).brand<'CrewPassSecret'>();

export const AddCrewSignUpLink = defineCommand({
  kind: 'add crew sign-up link',
  intent: "A manager of the outlet adds a crew sign-up link: the command center makes its token and PIN and shows them once; it sends the token's hash, and the PIN the cloud keys before anything keeps it; the link stays open the days picked (A2, J02).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ linkId: SignUpLinkId, outletId: OutletId, tokenHash: SecretHash, pin: Pin.optional(), pinKey: KeyedSecret.optional(), days: z.number().int().min(SIGN_UP_LINK_DAYS.min).max(SIGN_UP_LINK_DAYS.max) }),
});

export const EndCrewSignUpLink = defineCommand({
  kind: 'end crew sign-up link',
  intent: 'A manager of the outlet closes a sign-up link before it runs out; nobody can register through it again (A2).',
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ linkId: SignUpLinkId, outletId: OutletId }),
});

export const RegisterCrewMember = defineCommand({
  kind: 'register crew member',
  intent: "Someone opens a sign-up link on their phone and registers with their phone number, their name, the link's PIN and a PIN of their own; the registration waits on a manager of the outlet (A2).",
  actorKinds: ['customer'],
  schema: z.object({ token: SignUpToken, signUpPin: Pin.optional(), signUpPinKey: KeyedSecret.optional(), phone: Phone, name: PersonName, pin: Pin.optional(), pinKey: KeyedSecret.optional() }),
});

export const AdmitCrewMember = defineCommand({
  kind: 'admit crew member',
  intent: "A manager of the outlet approves a registration: the crew member can sign in to the staff app (A2).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ crewMemberId: CrewMemberId, outletId: OutletId }),
});

export const DeclineCrewMember = defineCommand({
  kind: 'decline crew member',
  intent: 'A manager of the outlet declines a registration: its phone and name are erased, and the phone may register again (A2).',
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ crewMemberId: CrewMemberId, outletId: OutletId }),
});

export const EndCrewMember = defineCommand({
  kind: 'end crew member',
  intent: "A manager of the outlet ends a crew member who left: their sign-in stops at once, and so does their staff credit QR (A3).",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ crewMemberId: CrewMemberId, outletId: OutletId }),
});

export const SignInCrewMember = defineCommand({
  kind: 'sign in crew member',
  intent: "A crew member signs in to the staff app with their phone number and PIN; their phone keeps the pass it sent, and a pass kept before stops working (A2). An unknown phone, one not approved and a wrong PIN all answer alike, with no event, so the answer tells nobody whose phone it is.",
  actorKinds: ['customer'],
  schema: z.object({ phone: Phone, pin: Pin.optional(), pinKey: KeyedSecret.optional(), pass: CrewPassSecret }),
});

export const UnlockCrewMember = defineCommand({
  kind: 'unlock crew member',
  intent: 'A manager of the outlet unlocks a crew member whose sign-in five wrong PINs in a row locked: their own PIN signs them in again (A2). Refused when their sign-in is not locked.',
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ crewMemberId: CrewMemberId, outletId: OutletId }),
});

export const commands = [AddCrewSignUpLink, EndCrewSignUpLink, RegisterCrewMember, AdmitCrewMember, DeclineCrewMember, EndCrewMember, SignInCrewMember, UnlockCrewMember] as const;
