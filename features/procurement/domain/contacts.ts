import { z } from 'zod';
import { CommandId, Email, GROUP_KIND, Instant, OPERATIONS_GATE, PersonName, Phone, RecordId, SupplierContactId, defineCommand, defineEvent, defineProjection, defineRecord } from '@makan/contracts';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { SupplierEnded, SupplierId } from '../../wms/domain/index.ts';

const TokenHash = z.string().regex(/^[0-9a-f]{64}$/).brand<'TokenHash'>();

const PassHash = z.string().regex(/^[0-9a-f]{64}$/).brand<'SupplierPassHash'>();

const SupplierPass = z.string().regex(/^[A-Za-z0-9_-]{43}$/).brand<'SupplierPass'>();

const SignInToken = z.string().regex(/^[A-Za-z0-9_-]{32}$/).brand<'SignInToken'>();

export const DeliveryFailure = z.enum(['service down', 'address rejected', 'not configured', 'no contact on record', 'timed out']);

/** The hash a sign-in link's token is kept as on its challenge, so the token itself is held nowhere. */
export function hashSignInToken(challengeId: RecordId, token: string): z.infer<typeof TokenHash> {
  return TokenHash.parse(bytesToHex(sha256(utf8ToBytes(`supplier sign-in:${challengeId}:${token}`))));
}

/** The identity a supplier pass is held under: its hash, never the pass. */
export function supplierPassIdentityOf(pass: string): { passHash: z.infer<typeof PassHash> } {
  return { passHash: PassHash.parse(bytesToHex(sha256(utf8ToBytes(`supplier pass:${pass}`)))) };
}

export const supplierContact = defineRecord({
  name: 'supplier contact',
  intent: "A person at a supplier who signs in to the supplier portal: the supplier, their name, email (identity) and WhatsApp number if given. Personal; outside the log; erased when the contact is removed.",
  schema: z.object({ supplierId: SupplierId, name: PersonName, email: Email, whatsapp: Phone.nullable() }),
  identity: ['email'],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: false },
});

export const supplierSignIn = defineRecord({
  name: 'supplier sign-in',
  intent: "One email's sign-in link: the contact it is for, when it was asked for and sent, the hash of its token, and when it was used. Expires a day after its last write.",
  schema: z.object({
    email: Email,
    supplierContactId: SupplierContactId,
    requestedAt: Instant,
    pendingRequest: CommandId.nullable(),
    tokenHash: TokenHash.nullable(),
    sentAt: Instant.nullable(),
    usedAt: Instant.nullable(),
  }),
  identity: ['email'],
  retention: { kind: 'expires', hoursAfterLastWrite: 24 },
});

export const supplierPass = defineRecord({
  name: 'supplier pass',
  intent: "The hash of the pass a supplier contact's browser holds, and when it stops opening the portal; one per contact, replaced at each sign-in. Erased with the contact.",
  schema: z.object({ passHash: PassHash, expiresAt: Instant }),
  identity: ['passHash'],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: false },
});

export const contactRecords = [supplierContact, supplierSignIn, supplierPass] as const;

const AddSupplierContact = defineCommand({
  kind: 'add supplier contact',
  intent:
    "An owner or operations manager adds a person at a supplier who signs in to the supplier portal (fnb-pos docs/spec/procurement.md 7): their name, email and, if given, WhatsApp number. An invitation goes to that email, and they sign in with a link sent to it; no password. Refused, with nothing recorded: a supplier not on the list or no longer used; an email already a contact of the group.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ supplierId: SupplierId, name: PersonName, email: Email, whatsapp: Phone.nullable().default(null) }),
});

export const RemoveSupplierContact = defineCommand({
  kind: 'remove supplier contact',
  intent: "An owner or operations manager removes a supplier contact: their name, email and number are erased and the portal stops opening for them at once, on every browser. Refused, with nothing recorded: a contact the group does not have or has removed.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ supplierContactId: SupplierContactId }),
});

/** The reveal of one contact's email and WhatsApp number to an owner or operations manager (the manifest's identity reveal); their name is on every staff row already. */
export const RevealSupplierContact = defineCommand({
  kind: 'reveal supplier contact',
  intent: "Show an owner or operations manager one supplier contact's email and WhatsApp number, recording who saw them; the list shows the contact's name only. Refused, with nothing recorded: a contact the group does not have or has removed.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ supplierContactId: SupplierContactId }),
});

export const RecordSupplierInvitationDelivery = defineCommand({
  kind: 'record supplier invitation delivery',
  intent: "The invite-supplier-contact process reports whether a new contact's invitation to the portal went out, or why it did not. Not issued by a person.",
  actorKinds: ['system'],
  schema: z.object({ supplierContactId: SupplierContactId, delivery: z.discriminatedUnion('status', [z.object({ status: z.literal('sent') }), z.object({ status: z.literal('not delivered'), reason: DeliveryFailure })]) }),
});

const StartSupplierSignIn = defineCommand({
  kind: 'start supplier sign-in',
  intent:
    "A supplier contact types their email on the portal's sign-in page, and a sign-in link goes to it, good once for 15 minutes (procurement.md 7). The answer is the same whether or not the email is a contact's, so the page tells no one who is; a second ask while a link is on its way or still good sends no second one, so no one else's ask cancels the link a contact holds.",
  actorKinds: ['customer'],
  schema: z.object({ email: Email }),
});

export const RecordSupplierSignInDelivery = defineCommand({
  kind: 'record supplier sign-in delivery',
  intent: "The send-supplier-sign-in process reports whether the link went out: the hash of its token when it did, or why it did not. Not issued by a person.",
  actorKinds: ['system'],
  schema: z.object({
    challengeId: RecordId,
    request: CommandId,
    delivery: z.discriminatedUnion('status', [z.object({ status: z.literal('sent'), tokenHash: TokenHash }), z.object({ status: z.literal('not delivered'), reason: DeliveryFailure })]),
  }),
});

const SignInSupplier = defineCommand({
  kind: 'sign in supplier',
  intent:
    "A supplier contact opens their sign-in link: the browser sends the link's challenge and token and a pass it drew, and the pass opens the portal on that browser for 30 days, ending any earlier one. Refused, with nothing recorded: a link unknown, used, older than 15 minutes, or with a wrong token, and one whose contact was removed, all answered alike.",
  actorKinds: ['customer'],
  schema: z.object({ challengeId: RecordId, token: SignInToken, pass: SupplierPass }),
});

export const SupplierContactAdded = defineEvent({
  kind: 'supplier contact added',
  version: 1,
  intent: 'A person at a supplier was added as a portal contact. Ids only: their name, email and number are on the contact record.',
  payload: z.object({ supplierContactId: SupplierContactId, supplierId: SupplierId }),
  traits: GROUP_KIND,
});

export const SupplierContactRemoved = defineEvent({
  kind: 'supplier contact removed',
  version: 1,
  intent: "A supplier contact was removed from their supplier: their record is erased and their pass no longer opens the portal.",
  payload: z.object({ supplierContactId: SupplierContactId, supplierId: SupplierId }),
  traits: GROUP_KIND,
});

/** Who saw a contact's email and number, and when (the envelope): the trail of `reveal supplier contact`. */
export const SupplierContactRevealed = defineEvent({
  kind: 'supplier contact revealed',
  version: 1,
  intent: "An owner or operations manager saw a supplier contact's email and WhatsApp number: the trail of who saw them and when (the envelope). The email and number are never in the log.",
  payload: z.object({ supplierContactId: SupplierContactId }),
  traits: GROUP_KIND,
});

export const SupplierInvitationSent = defineEvent({
  kind: 'supplier invitation sent',
  version: 1,
  intent: "A new contact's invitation went to their email: a link to the portal's sign-in page, with no sign-in in it.",
  payload: z.object({ supplierContactId: SupplierContactId }),
  traits: GROUP_KIND,
});

export const SupplierInvitationNotSent = defineEvent({
  kind: 'supplier invitation not sent',
  version: 1,
  intent: "A new contact's invitation did not go out, and why; they can still sign in from the portal's sign-in page.",
  payload: z.object({ supplierContactId: SupplierContactId, reason: DeliveryFailure }),
  traits: GROUP_KIND,
});

export const SupplierSignInRequested = defineEvent({
  kind: 'supplier sign-in requested',
  version: 1,
  intent: "An email asked for a sign-in link. Every ask gets one, under a new challenge id, so the answer tells no one whether the email is a contact's; the send-supplier-sign-in process sends a link only where the challenge exists, a contact's ask with no link on its way and none still good. Names the challenge, never the email.",
  payload: z.object({ challengeId: RecordId }),
  traits: GROUP_KIND,
});

export const SupplierSignInSent = defineEvent({
  kind: 'supplier sign-in sent',
  version: 1,
  intent: 'A sign-in link went out. Its token is held only as a hash on the challenge.',
  payload: z.object({ challengeId: RecordId }),
  traits: GROUP_KIND,
});

export const SupplierSignInNotSent = defineEvent({
  kind: 'supplier sign-in not sent',
  version: 1,
  intent: 'A sign-in link did not go out, and why.',
  payload: z.object({ challengeId: RecordId, reason: DeliveryFailure }),
  traits: GROUP_KIND,
});

export const SupplierSignedIn = defineEvent({
  kind: 'supplier signed in',
  version: 1,
  intent: "A supplier contact opened their link: a new pass opens the portal on that browser, and any earlier one stops.",
  payload: z.object({ supplierContactId: SupplierContactId, challengeId: RecordId }),
  traits: GROUP_KIND,
});

export const contactCommandEntries = {
  'add supplier contact': { command: AddSupplierContact, emits: ['supplier contact added'], refuses: ['unknown supplier', SupplierEnded.kind, 'already a supplier contact'] },
  'remove supplier contact': { command: RemoveSupplierContact, emits: ['supplier contact removed'], refuses: ['unknown supplier contact'] },
  'reveal supplier contact': { command: RevealSupplierContact, emits: ['supplier contact revealed'], refuses: ['unknown supplier contact'] },
  'record supplier invitation delivery': { command: RecordSupplierInvitationDelivery, emits: ['supplier invitation sent', 'supplier invitation not sent'], refuses: [] },
  'start supplier sign-in': { command: StartSupplierSignIn, emits: ['supplier sign-in requested'], refuses: [], publicLimit: { max: 30, windowMs: 60 * 60_000, perDay: 300 } },
  'record supplier sign-in delivery': { command: RecordSupplierSignInDelivery, emits: ['supplier sign-in sent', 'supplier sign-in not sent'], refuses: ['unknown challenge'] },
  'sign in supplier': { command: SignInSupplier, emits: ['supplier signed in'], refuses: ['sign-in link not valid'], publicLimit: { max: 300, windowMs: 10 * 60_000 } },
} as const;

export const contactEventEntries = {
  'supplier contact added': SupplierContactAdded,
  'supplier contact removed': SupplierContactRemoved,
  'supplier contact revealed': SupplierContactRevealed,
  'supplier invitation sent': SupplierInvitationSent,
  'supplier invitation not sent': SupplierInvitationNotSent,
  'supplier sign-in requested': SupplierSignInRequested,
  'supplier sign-in sent': SupplierSignInSent,
  'supplier sign-in not sent': SupplierSignInNotSent,
  'supplier signed in': SupplierSignedIn,
} as const;

/**
 * Every supplier contact of the group, oldest first, removed ones kept: the
 * supplier, who added them and when, when they last signed in, and whether
 * they were removed. Ids only: a staff read gains each contact's name from
 * the contact record (the manifest's identity), and the email and number come
 * only on the answer of `reveal supplier contact`.
 */
export const supplierContacts = defineProjection({
  name: 'supplier-contacts',
  staffReads: { 'operations-manager': 'all', 'warehouse-manager': 'all' },
  intent: 'Every supplier contact, oldest first: the supplier, who added them and when, when they last signed in to the portal, and whether they were removed.',
  consumes: [SupplierContactAdded, SupplierContactRemoved, SupplierSignedIn],
  row: z.object({ supplierContactId: SupplierContactId, supplierId: SupplierId, addedAt: Instant, lastSignedInAt: Instant.nullable(), removed: z.boolean() }),
  query: z.object({ supplierId: SupplierId.optional() }),
  keyOf: (event) => event.payload.supplierContactId,
  apply: (row, event) => {
    if (event.kind === 'supplier contact added') return { supplierContactId: event.payload.supplierContactId, supplierId: event.payload.supplierId, addedAt: event.eventTime, lastSignedInAt: null, removed: false };
    if (row === undefined) throw new Error(`procurement: '${event.kind}' for ${event.payload.supplierContactId}, never added`);
    return event.kind === 'supplier contact removed' ? { ...row, removed: true } : { ...row, lastSignedInAt: event.eventTime };
  },
});

/**
 * How many contacts each supplier has on the portal now, removed ones not
 * counted: a purchase order goes on the portal only to a supplier with one.
 */
export const supplierContactCounts = defineProjection({
  name: 'supplier-contact-counts',
  intent: 'How many contacts each supplier has on the portal now, removed ones not counted.',
  consumes: [SupplierContactAdded, SupplierContactRemoved],
  row: z.object({ supplierId: SupplierId, contacts: z.number().int().min(0) }),
  query: z.object({ supplierId: SupplierId.optional() }),
  keyOf: (event) => event.payload.supplierId,
  apply: (row, event) => ({ supplierId: event.payload.supplierId, contacts: Math.max(0, (row?.contacts ?? 0) + (event.kind === 'supplier contact added' ? 1 : -1)) }),
});

export const contactCommands = [AddSupplierContact, RemoveSupplierContact, RevealSupplierContact, RecordSupplierInvitationDelivery, StartSupplierSignIn, RecordSupplierSignInDelivery, SignInSupplier] as const;

export const contactEvents = [SupplierContactAdded, SupplierContactRemoved, SupplierContactRevealed, SupplierInvitationSent, SupplierInvitationNotSent, SupplierSignInRequested, SupplierSignInSent, SupplierSignInNotSent, SupplierSignedIn] as const;

export const contactProjections = [supplierContacts, supplierContactCounts] as const;
