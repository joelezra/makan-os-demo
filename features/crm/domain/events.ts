import { z } from 'zod';
import { BearerCodeKey, GROUP_KIND, Instant, LanguageCode, MediaId, OUTLET_KIND, OutletId, RecordId, StationId, defineEvent, type EventOf } from '@makan/contracts';
import { AutomaticTerms, MemberPart, Benefit, VoucherReleaseReason, CalendarDate, Campaign, CardCode, CardLabel, CardReleaseReason, ReceiptNumber, OrderType, OrderTypes, PrintRunKind, CrmSettings, CurrencyCode, DeliveryFailure, MarketingChannel, MemberNumber, NoticeVersion, OfferName, OfferRef, OfferTerms, Personalisation, Programme, ProgrammeRevision, RevealPurpose, RevokeReason, Rounding, SegmentName, SegmentRule, SerialPrefix, SerialText, SourceTag, TierMove, Utm, OfferQuantity, VoucherWeight, VouchersGiven, Why, WithheldReason, GameRewardTier } from './commands.ts';
import { MAX_REVEAL } from './values.ts';

/**
 * CRM's event kinds. All group-scoped, cloud-written (ADR 0005 A.2: the cloud
 * writes one stream per group). None carries personal data or a secret: a
 * sign-up in progress is a `challengeId`, a member is a `memberId`; the phone,
 * the code hash, the name and the birthday live in records (records.ts).
 * `defineEvent` rejects a `personal()` field at compile time.
 *
 * Every kind states results, not diffs (ADR 0005 A.4): `consent recorded`
 * carries both marketing channels, `member joined` carries the source, and a
 * reader never replays to learn what one event means.
 */

/** A printed card, by its print run and serial number. */
export const CardRef = z.object({ printRunId: RecordId, serial: z.number().int().min(0) });
export type CardRef = z.infer<typeof CardRef>;

const SignUpCodeRequestedV1 = z.object({ challengeId: RecordId, source: SourceTag, channel: MarketingChannel });

export const SignUpCodeRequested = defineEvent({
  kind: 'sign-up code requested',
  version: 2,
  intent: 'A code was asked for on a challenge; one is to be sent on the channel in force. Same event for members and non-members. `card` is the printed card the join page was opened with, when the print run holds it.',
  payload: SignUpCodeRequestedV1.extend({ card: CardRef.nullable() }),
  traits: GROUP_KIND,
  upcast: { 1: (older) => ({ ...SignUpCodeRequestedV1.parse(older), card: null }) },
});

export const SignUpPhoneUnlocked = defineEvent({
  kind: 'sign-up phone unlocked',
  version: 1,
  intent: "A manager unlocked the challenge's phone: its wrong guesses and today's codes no longer count, and it may ask for a new code at once. The envelope's actor and time say who and when; the phone is never in it.",
  payload: z.object({ challengeId: RecordId }),
  traits: GROUP_KIND,
});

export const SignUpCodeLimitsTightened = defineEvent({
  kind: 'sign-up code limits tightened',
  version: 1,
  intent: "The once-per-group tightening ran: with it, the runtime replays the first answer to every later tick. A group with stored settings gets them in a `crm settings changed` beside it; a group with none keeps following the defaults.",
  payload: z.strictObject({}),
  traits: GROUP_KIND,
});

export const SignUpCodesPaused = defineEvent({
  kind: 'sign-up codes paused',
  version: 1,
  intent: "The group's daily code budget is reached by the delivery attempt just recorded, sent or not: no new sign-up code is asked for until the next market day. The staff's alert: the command center shows it, and it names the budget that was in force.",
  payload: z.object({ day: CalendarDate, budget: z.number().int().min(1) }),
  traits: GROUP_KIND,
});

export const SignUpCodeSent = defineEvent({
  kind: 'sign-up code sent',
  version: 1,
  intent: 'The adapter accepted the send. The code hash went to the challenge record, not here.',
  payload: z.object({ challengeId: RecordId, channel: MarketingChannel }),
  traits: GROUP_KIND,
});

export const SignUpCodeNotDelivered = defineEvent({
  kind: 'sign-up code not delivered',
  version: 1,
  intent: 'The adapter refused, failed or timed out; the person may ask again.',
  payload: z.object({ challengeId: RecordId, channel: MarketingChannel, reason: DeliveryFailure }),
  traits: GROUP_KIND,
});

export const SignUpCodeRejected = defineEvent({
  kind: 'sign-up code rejected',
  version: 1,
  intent: 'A typed code did not match. Attempt number stated so the limit is readable from one event.',
  payload: z.object({ challengeId: RecordId, attempt: z.number().int().positive() }),
  traits: GROUP_KIND,
});

export const SignUpCodeVerified = defineEvent({
  kind: 'sign-up code verified',
  version: 1,
  intent: 'A code typed on its own matched: the challenge may join with no code from the browser that typed it. Says whether the phone is already a member, known only after a right code; never the pass or its hash.',
  payload: z.object({ challengeId: RecordId, member: z.boolean() }),
  traits: GROUP_KIND,
});

export const MemberJoined = defineEvent({
  kind: 'member joined',
  version: 1,
  intent: 'A challenge phone matched its code and became a member, with their member number, the source tag and the utm triple of the link it came by, the outlet that recruited them, and the language of the page they joined on. Which optional fields were given, never their values.',
  /**
   * `utm` is left out when the link had none (and on every member who joined
   * before utm was kept); `language` on every member who joined before it was
   * kept; `memberNumber` on every member who joined before member numbers
   * were given. `campaignId` is the open campaign that held the scanned tag at
   * the join; absent when no campaign held it (and on every member who joined
   * before it was kept). `outletId` is the outlet that recruited the member:
   * the one the campaign or placement whose tag they came by stands at, null
   * when it names none; absent on every member who joined before it was kept.
   */
  payload: z.object({ memberId: RecordId, challengeId: RecordId, memberNumber: MemberNumber.optional(), source: SourceTag, campaignId: RecordId.optional(), utm: Utm.optional(), outletId: OutletId.nullable().optional(), language: LanguageCode.optional(), nameGiven: z.boolean(), birthdayGiven: z.boolean() }),
  traits: GROUP_KIND,
});

export const ConsentRecorded = defineEvent({
  kind: 'consent recorded',
  version: 1,
  intent: 'The notice version seen and the marketing channels agreed to, at this event time (ruling 5, register 7.9).',
  payload: z.object({
    memberId: RecordId,
    noticeVersion: NoticeVersion,
    channels: z.object({ whatsapp: z.boolean(), sms: z.boolean() }),
  }),
  traits: GROUP_KIND,
});

export const ConsentWithdrawn = defineEvent({
  kind: 'consent withdrawn',
  version: 1,
  intent: 'One marketing channel withdrawn. A compensating event; the original consent stands in the log.',
  payload: z.object({ memberId: RecordId, channel: MarketingChannel }),
  traits: GROUP_KIND,
});

const OpeningVoucherV1 = z.object({ memberId: RecordId, expiresAt: Instant.nullable() });

/** The opening voucher's campaign as it was built in, before every campaign was data: what a v1 voucher was issued by. */
const BUILT_IN_OPENING = {
  campaignId: '01920000-0000-7000-8000-000000000001',
  offerId: '01920000-0000-7000-8000-000000000002',
  name: 'Opening voucher',
  terms: { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null },
} as const;

const VoucherIssuedPayload = z.object({
  voucherId: RecordId,
  memberId: RecordId,
  campaignId: RecordId,
  campaignName: OfferName,
  offer: OfferRef,
  terms: OfferTerms,
  validFrom: Instant.nullable(),
  expiresAt: Instant.nullable(),
  why: Why,
  personalisation: Personalisation.nullable(),
  send: MarketingChannel.nullable(),
  drawId: RecordId.nullable(),
  card: CardRef.nullable(),
});

const VoucherIssuedV3 = VoucherIssuedPayload.omit({ drawId: true, card: true });
const VoucherIssuedV4 = VoucherIssuedPayload.omit({ card: true });

export const VoucherIssued = defineEvent({
  kind: 'voucher issued',
  version: 5,
  intent: 'A member holds a voucher of a campaign: the offer and its terms as given, when it can be used, why the member got it, and the draw or printed card it was claimed from, if any.',
  payload: VoucherIssuedPayload,
  traits: GROUP_KIND,
  upcast: {
    1: (older) => {
      const { memberId, expiresAt } = OpeningVoucherV1.parse(older);
      return {
        voucherId: memberId,
        memberId,
        campaignId: RecordId.parse(BUILT_IN_OPENING.campaignId),
        campaignName: OfferName.parse(BUILT_IN_OPENING.name),
        offer: { offerId: RecordId.parse(BUILT_IN_OPENING.offerId), revision: 1 },
        terms: OfferTerms.parse(BUILT_IN_OPENING.terms),
        validFrom: null,
        expiresAt,
        why: { kind: 'joined' } as const,
        personalisation: null,
        send: null,
        drawId: null,
        card: null,
      };
    },
    2: (older) => {
      const v2 = VoucherIssuedV3.extend({ campaignName: OfferName.optional() }).parse(older);
      return { ...v2, campaignName: v2.campaignName ?? OfferName.parse('Voucher'), drawId: null, card: null };
    },
    3: (older) => ({ ...VoucherIssuedV3.parse(older), drawId: null, card: null }),
    4: (older) => ({ ...VoucherIssuedV4.parse(older), card: null }),
  },
});

export const VoucherWithheld = defineEvent({
  kind: 'voucher withheld',
  version: 1,
  intent: 'A member would have got a campaign voucher and did not, and why.',
  payload: z.object({ campaignId: RecordId, memberId: RecordId, reason: WithheldReason }),
  traits: GROUP_KIND,
});

export const OfferPublished = defineEvent({
  kind: 'offer published',
  version: 1,
  intent: 'An offer in the catalogue at this revision: its name and terms, whole.',
  payload: z.object({ offerId: RecordId, revision: z.number().int().min(1), name: OfferName, terms: OfferTerms }),
  traits: GROUP_KIND,
});

export const VoucherRevised = defineEvent({
  kind: 'voucher revised',
  version: 1,
  intent: "An unused voucher follows its offer's new revision: the revision and terms it holds now, when it can be used (days counted from the day it was given), the revision it held before and that one's face value.",
  payload: z.object({
    voucherId: RecordId,
    memberId: RecordId,
    campaignId: RecordId,
    offer: OfferRef,
    fromRevision: z.number().int().min(1),
    terms: OfferTerms,
    validFrom: Instant.nullable(),
    expiresAt: Instant.nullable(),
    faceSenBefore: z.number().int().min(0),
  }),
  traits: GROUP_KIND,
});

/**
 * What one republish of an offer did, beside its `offer published`: whether
 * the vouchers already given follow it (`follow`) or keep their revision
 * (`keep`), how many moved, how many unused ones kept their terms (their new
 * last day already past, or a benefit personalised for the member), and how
 * many open campaigns now give the new revision. Who did it is the event's actor.
 */
export const OfferRevised = defineEvent({
  kind: 'offer revised',
  version: 1,
  intent: 'An offer was published again: from which revision to which, whether the vouchers already given follow it, how many moved and how many kept their terms, and how many open campaigns give the new revision.',
  payload: z.object({
    offerId: RecordId,
    fromRevision: z.number().int().min(1),
    toRevision: z.number().int().min(2),
    vouchersGiven: VouchersGiven,
    moved: z.number().int().min(0),
    keptPastLastDay: z.number().int().min(0),
    keptPersonalised: z.number().int().min(0),
    campaigns: z.number().int().min(0),
  }),
  traits: GROUP_KIND,
});

export const OfferArchived = defineEvent({
  kind: 'offer archived',
  version: 1,
  intent: 'No campaign may give the offer from now on; an automatic offer (automatic) applies to no order from now on.',
  /** `automatic`: the offer was given automatically, not by voucher; left out for a voucher offer, as every archive written before automatic offers is. */
  payload: z.object({ offerId: RecordId, automatic: z.boolean().optional() }),
  traits: GROUP_KIND,
});

/** An automatic offer (CONTEXT "Automatic offer") in the catalogue at this revision: its name and terms, whole. No voucher is ever given of it. */
export const AutomaticOfferPublished = defineEvent({
  kind: 'automatic offer published',
  version: 1,
  intent: 'An automatic offer in the catalogue at this revision: its name, conditions, reward, limits, priority, stackable, validity and control group, whole.',
  payload: z.object({ offerId: RecordId, revision: z.number().int().min(1), name: OfferName, terms: AutomaticTerms }),
  traits: GROUP_KIND,
});

/**
 * One automatic offer applied to one bill (CONTEXT "Offer use"), recorded when its payment was captured: what its
 * limits count. A use is one event for each member diner with their part, or one with no member when no diner was one;
 * each carries the bill and the use's whole amount, and the first of them is the one the offer's uses in all and
 * budget count, once (a projection takes one row of an event, so each member's count needs an event of its own).
 */
export const OfferUseRecorded = defineEvent({
  kind: 'offer use recorded',
  version: 1,
  intent: "An automatic offer took this much off one bill, whose payment was captured: the offer at the revision applied, the bill and its outlet, and one member diner's part of it (none when no diner was a member); the first event of the use is the one its uses in all and budget count.",
  payload: z.object({ offerId: RecordId, revision: z.number().int().min(1), billId: RecordId, outletId: OutletId, sen: z.number().int().min(1), member: MemberPart.nullable(), first: z.boolean() }),
  traits: GROUP_KIND,
});

/**
 * One offer a campaign gives, at the revision it was set with: its name and its terms, its weight
 * when the campaign gives one at random, and how many of it to issue. A campaign set before weights, or
 * without them, weighs each 1; an offer without a quantity is issued without a cap.
 */
export const CampaignOffer = z.object({ offer: OfferRef, name: OfferName, terms: OfferTerms, weight: VoucherWeight.optional(), quantity: OfferQuantity.optional() });
export type CampaignOffer = z.infer<typeof CampaignOffer>;

const CampaignSetV1 = z.object({ campaignId: RecordId, revision: z.number().int().min(1), campaign: Campaign, offer: OfferRef, terms: OfferTerms });

export const CampaignSet = defineEvent({
  kind: 'campaign set',
  version: 2,
  intent: 'A campaign at this revision, whole, with the offers it gives (each at its revision, with its name and terms) and its rule for them.',
  payload: z.object({ campaignId: RecordId, revision: z.number().int().min(1), campaign: Campaign, offers: z.array(CampaignOffer).min(1) }),
  traits: GROUP_KIND,
  upcast: {
    1: (older) => {
      const { campaignId, revision, campaign, offer, terms } = CampaignSetV1.parse(older);
      return { campaignId, revision, campaign, offers: [{ offer, name: campaign.name, terms }] };
    },
  },
});

export const VoucherStationSet = defineEvent({
  kind: 'voucher station set',
  version: 1,
  intent: "A voucher station draws from this campaign when its button is pressed.",
  payload: z.object({ stationId: StationId, campaignId: RecordId }),
  traits: GROUP_KIND,
});

export const DrawMade = defineEvent({
  kind: 'draw made',
  version: 1,
  intent: "A customer pressed a voucher station's button: the offers its campaign's rule drew, behind a single-use QR code, at the station's outlet.",
  payload: z.object({ drawId: RecordId, campaignId: RecordId, stationId: StationId, offerIds: z.array(RecordId).min(1) }),
  traits: OUTLET_KIND,
});

const CardHeldV1 = z.object({
  printRunId: RecordId,
  serial: z.number().int().min(0),
  /** The serial as printed on the card (`KM-CV-0042`), for the receipt. */
  serialText: SerialText,
  draftId: RecordId,
  stationId: StationId,
  orderType: OrderType,
  offer: OfferRef,
  offerName: OfferName,
  faceSen: z.number().int().min(0),
  minSpendSen: z.number().int().min(1).nullable(),
  foodOnly: z.boolean(),
  holdMinutes: z.number().int().min(1),
});

export const CardHeld = defineEvent({
  kind: 'card held',
  version: 2,
  intent: "An unattended station's draft holds a cash voucher card: until the draft redeems or releases it, or the hold lapses, every other order is refused it. Names the card by print run and serial, never its code, with the terms the order gets: the offer at the revision in force, its face value, and how long the hold stands after the station goes quiet, in seconds.",
  // v2: `holdSeconds` for `holdMinutes`, the unit of the group's `voucherHoldSeconds`, which the hold takes when it is taken.
  payload: CardHeldV1.omit({ holdMinutes: true }).extend({ holdSeconds: z.number().int().min(1) }),
  traits: OUTLET_KIND,
  upcast: {
    1: (older) => {
      const { holdMinutes, ...rest } = CardHeldV1.parse(older);
      return { ...rest, holdSeconds: holdMinutes * 60 };
    },
  },
});

export const CardReleased = defineEvent({
  kind: 'card released',
  version: 1,
  intent: 'The draft that held a cash voucher card let it go, with the reason: the card is unused again, at every station.',
  payload: z.object({ printRunId: RecordId, serial: z.number().int().min(0), draftId: RecordId, stationId: StationId, reason: CardReleaseReason }),
  traits: OUTLET_KIND,
});

export const UnrecognisedCardScanned = defineEvent({
  kind: 'unrecognised card scanned',
  version: 1,
  intent: 'An unattended station scanned a code no cash voucher card has: nothing is held. Recorded so the scans of unknown codes can be counted per station (the guard against guessing): `count` is how many this station has sent in the window in force, this one included. It holds no code and no key of one.',
  payload: z.object({ stationId: StationId, draftId: RecordId, count: z.number().int().min(1) }),
  traits: GROUP_KIND,
});

export const CardHoldLapsed = defineEvent({
  kind: 'card hold lapsed',
  version: 1,
  intent: "A draft's hold on a cash voucher card stood past its time with no word from the station (one that died mid-order): the card is unused again. A redeem from that draft that arrives later still counts.",
  payload: z.object({ printRunId: RecordId, serial: z.number().int().min(0), draftId: RecordId, stationId: StationId }),
  traits: GROUP_KIND,
});

const CardRedeemedV1 = z.object({
  printRunId: RecordId,
  serial: z.number().int().min(0),
  draftId: RecordId,
  stationId: StationId,
  receiptNumber: ReceiptNumber,
  offer: OfferRef,
  faceSen: z.number().int().min(0),
  discountSen: z.number().int().min(0),
  again: z.boolean(),
});

export const CardRedeemed = defineEvent({
  kind: 'card redeemed',
  version: 2,
  intent: "A cash voucher card was used up by a confirmed order, once and for good, at the station, outlet and business day of the order: the receipt, the offer and face value the hold fixed, the discount the card took off the bill, and the run's campaign and the range of serials the card sits in. It names no member. `again` marks a second redemption of a card another order had already used, recorded because the customer was given the discount, for a manager to see.",
  payload: CardRedeemedV1.extend({
    campaignId: RecordId.nullable(),
    range: z.object({ from: z.number().int(), to: z.number().int() }).nullable(),
  }),
  traits: OUTLET_KIND,
  upcast: { 1: (older) => ({ ...CardRedeemedV1.parse(older), campaignId: null, range: null }) },
});

const CardsPrintedV1 = z.object({
  printRunId: RecordId,
  campaignId: RecordId,
  prefix: SerialPrefix,
  digits: z.number().int().min(1),
  ranges: z.array(z.object({ from: z.number().int(), to: z.number().int(), offerId: RecordId, label: CardLabel.nullable() })).min(1),
  cards: z.array(z.object({ serial: z.number().int(), code: CardCode })).min(1),
});

/** While a cash voucher run had one term, dine in only, in place of the order types its cards work for. */
const CardsPrintedV2 = CardsPrintedV1.extend({
  kind: PrintRunKind,
  firstDay: CalendarDate.nullable(),
  lastDay: CalendarDate.nullable(),
  dineInOnly: z.boolean(),
  keyId: z.number().int().nullable(),
  cards: z.array(z.object({ serial: z.number().int(), code: CardCode })),
  cashCards: z.array(z.object({ serial: z.number().int(), codeKey: BearerCodeKey })),
});

export const CardsPrinted = defineEvent({
  kind: 'cards printed',
  version: 3,
  intent:
    "A print run of cards for a campaign: its kind, its serial format and the ranges with the offer each gives and its label. A claim card run lists every card with its single-use code. A cash voucher run lists every card with the keyed hash of its code, never the code, with the key that made the hashes, the first and last day the cards work and the order types they work for (dine in, takeaway or both).",
  payload: CardsPrintedV2.omit({ dineInOnly: true }).extend({
    /** A cash voucher run's days, both inclusive; null on a claim card run. */
    firstDay: CalendarDate.nullable(),
    lastDay: CalendarDate.nullable(),
    /** The order types a cash voucher run's cards work for, in ORDER_TYPES' order; null on a claim card run. */
    orderTypes: OrderTypes.nullable(),
    /** Which secret keyed `cashCards` (the store's bearer code keys); null on a claim card run. */
    keyId: z.number().int().nullable(),
    /** A claim card run's cards, by code; none on a cash voucher run. */
    cards: z.array(z.object({ serial: z.number().int(), code: CardCode })),
    /** A cash voucher run's cards, each with the keyed hash of its code; none on a claim card run. */
    cashCards: z.array(z.object({ serial: z.number().int(), codeKey: BearerCodeKey })),
  }),
  traits: GROUP_KIND,
  upcast: {
    1: (older) => ({ ...CardsPrintedV1.parse(older), kind: 'claim card' as const, firstDay: null, lastDay: null, orderTypes: null, keyId: null, cashCards: [] }),
    // Dine in only meant takeaway orders were refused; without it the cards worked on any order.
    2: (older) => {
      const { dineInOnly, ...run } = CardsPrintedV2.parse(older);
      return { ...run, orderTypes: run.kind === 'claim card' ? null : dineInOnly ? ['dine in' as const] : ['dine in' as const, 'takeaway' as const] };
    },
  },
});

export const CardsVoided = defineEvent({
  kind: 'cards voided',
  version: 1,
  intent: 'The cards of a print run from one serial to another are no longer valid (lost or stolen stock).',
  payload: z.object({ printRunId: RecordId, firstSerial: z.number().int(), lastSerial: z.number().int() }),
  traits: GROUP_KIND,
});

export const CardScanned = defineEvent({
  kind: 'card scanned',
  version: 1,
  intent: "The join page was opened with a printed card's code (R-018): which card, never its reward; at most once per card per minute. The diner is a customer, unknown until they type a phone.",
  payload: z.object({ printRunId: RecordId, campaignId: RecordId, serial: z.number().int().min(0) }),
  traits: GROUP_KIND,
});

export const CardClaimed = defineEvent({
  kind: 'card claimed',
  version: 1,
  intent: 'A member claimed a printed card by scanning its QR code: once, with the reward its range gives.',
  payload: z.object({ printRunId: RecordId, campaignId: RecordId, memberId: RecordId, serial: z.number().int() }),
  traits: GROUP_KIND,
});

export const DrawClaimed = defineEvent({
  kind: 'draw claimed',
  version: 1,
  intent: "A member claimed a draw by scanning its QR code: the claim is at the outlet of the voucher station that made it.",
  payload: z.object({ drawId: RecordId, campaignId: RecordId, memberId: RecordId }),
  traits: OUTLET_KIND,
});

export const CampaignEnded = defineEvent({
  kind: 'campaign ended',
  version: 1,
  intent: 'The campaign gives no more vouchers; those it gave stay usable.',
  payload: z.object({ campaignId: RecordId }),
  traits: GROUP_KIND,
});

export const MemberPassIssued = defineEvent({
  kind: 'member pass issued',
  version: 1,
  intent: "A member's browser holds a new member pass; any earlier one no longer opens the member page or identifies the member.",
  payload: z.object({ memberId: RecordId }),
  traits: GROUP_KIND,
});

export const VoucherViewed = defineEvent({
  kind: 'voucher viewed',
  version: 1,
  intent: 'The member page showed the voucher to its member for the first time.',
  payload: z.object({ voucherId: RecordId, memberId: RecordId, campaignId: RecordId }),
  traits: GROUP_KIND,
});

const VoucherRedeemedPayload = z.object({ voucherId: RecordId, memberId: RecordId, campaignId: RecordId, identificationId: RecordId, issuedAt: Instant, faceSen: z.number().int().min(0) });

const MemberIdentifiedV3 = z.object({ identificationId: RecordId, memberId: RecordId, memberNumber: MemberNumber.nullable(), stationId: StationId.nullable() });

export const MemberIdentified = defineEvent({
  kind: 'member identified',
  version: 4,
  intent: "A member QR was scanned, by staff at a cashier station or by a kiosk itself: the member and their member number (the one the member sees, the kiosk's member chip), at that station and its outlet, on that business day, and the kiosk's draft it was scanned for, if any; the staff or the kiosk are the actor.",
  /** `draftId`: the kiosk's draft the scan is for, which binds the identification to that kiosk and draft for the draft's life; null at a cashier station. */
  payload: MemberIdentifiedV3.extend({ draftId: RecordId.nullable() }),
  traits: OUTLET_KIND,
  upcast: {
    1: (older) => ({ ...z.object({ identificationId: RecordId, memberId: RecordId }).parse(older), memberNumber: null, stationId: null, draftId: null }),
    2: (older) => ({ ...z.object({ identificationId: RecordId, memberId: RecordId, stationId: StationId.nullable() }).parse(older), memberNumber: null, draftId: null }),
    3: (older) => ({ ...MemberIdentifiedV3.parse(older), draftId: null }),
  },
});

const VoucherRedeemedV4 = VoucherRedeemedPayload.extend({ stationId: StationId.nullable(), card: CardRef.nullable(), offer: OfferRef.nullable(), source: SourceTag.optional() });

/**
 * A voucher used on a bill a kiosk issued (`redeem voucher at payment`): the draft, the receipt's full number, the
 * discount the voucher took off it, and `again`, which marks a second use of a voucher another bill had used already,
 * recorded because the diner was given the discount, for a manager to see. A reader that counts uses skips `again`.
 */
export const RedeemedAtPayment = z.object({ draftId: RecordId, receiptNumber: ReceiptNumber, discountSen: z.number().int().min(0), again: z.boolean() });
export type RedeemedAtPayment = z.infer<typeof RedeemedAtPayment>;

export const VoucherRedeemed = defineEvent({
  kind: 'voucher redeemed',
  version: 5,
  intent: "A voucher was used, once, at the station, outlet and business day of the identification it follows, naming its offer, the printed card it came from and the source tag of the link it was taken through, if any: at a cashier station, the staff are the actor; on a bill a kiosk issued, the kiosk is, and the event names the draft, the receipt, the discount and whether another bill had used the voucher already (`again`).",
  /** `source`: optional, so a use recorded before it was kept reads as is. `atPayment`: null at a cashier station. */
  payload: VoucherRedeemedV4.extend({ atPayment: RedeemedAtPayment.nullable() }),
  traits: OUTLET_KIND,
  upcast: {
    1: (older) => ({ ...VoucherRedeemedPayload.parse(older), stationId: null, card: null, offer: null, atPayment: null }),
    2: (older) => ({ ...VoucherRedeemedPayload.extend({ stationId: StationId.nullable() }).parse(older), card: null, offer: null, atPayment: null }),
    3: (older) => ({ ...VoucherRedeemedPayload.extend({ stationId: StationId.nullable(), card: CardRef.nullable() }).parse(older), offer: null, atPayment: null }),
    4: (older) => ({ ...VoucherRedeemedV4.parse(older), atPayment: null }),
  },
});

/** The terms a kiosk's hold fixed for its draft: what the kiosk prices with, and the bound `redeem voucher at payment` checks the discount against. */
export const HeldVoucherTerms = z.object({
  offer: OfferRef,
  /** The voucher's name as the member sees it. */
  name: OfferName,
  benefit: Benefit,
  /** The most the discount may be: an amount off's amount, a capped percent off's cap; null when it depends on prices CRM does not hold (a percent off with no cap, a free item, free grams), which the nightly voucher check verifies. */
  faceSen: z.number().int().min(1).nullable(),
  minSpendSen: z.number().int().min(1).nullable(),
  minSpendGrams: z.number().int().min(1).nullable(),
  foodOnly: z.boolean(),
  /** The order types the offer names; both for an offer published before offers named them. */
  orderTypes: OrderTypes,
});
export type HeldVoucherTerms = z.infer<typeof HeldVoucherTerms>;

export const VoucherHeld = defineEvent({
  kind: 'voucher held',
  version: 1,
  intent: "A kiosk's draft holds a member's voucher: until the draft's bill redeems it, the draft releases it, or the hold lapses, every other order is refused it. Names the member scan it was held under, the order type, the terms the hold fixed for the draft (the offer revision in force, the benefit and its face value, the minimum spend, food only, the order types) and how long the hold stands after the kiosk goes quiet, in seconds: the group's window when it was taken, counted from the hold or its last keep.",
  payload: z.object({
    voucherId: RecordId,
    memberId: RecordId,
    draftId: RecordId,
    stationId: StationId,
    identificationId: RecordId,
    orderType: OrderType,
    terms: HeldVoucherTerms,
    holdSeconds: z.number().int().min(1),
  }),
  traits: OUTLET_KIND,
});

export const VoucherReleased = defineEvent({
  kind: 'voucher released',
  version: 1,
  intent: "The kiosk draft that held a member's voucher let it go, with the reason: the voucher is usable again, at every kiosk.",
  payload: z.object({ voucherId: RecordId, memberId: RecordId, draftId: RecordId, stationId: StationId, reason: VoucherReleaseReason }),
  traits: OUTLET_KIND,
});

export const VoucherHoldLapsed = defineEvent({
  kind: 'voucher hold lapsed',
  version: 1,
  intent: "A kiosk draft's hold on a member's voucher lapsed: its kiosk was quiet past the hold's window since it was taken or last kept (one that died mid-order), the business day it was taken on ended, pinned or not, a late redeem of an earlier draft took the voucher from under it, or the voucher was revoked: no draft holds it now, so it is usable again unless revoked. A redeem from that draft that arrives later is still recorded.",
  payload: z.object({ voucherId: RecordId, memberId: RecordId, draftId: RecordId, stationId: StationId }),
  traits: GROUP_KIND,
});

/** What a draft's keep-alive kept: the one thing that takes money off its bill, a member's voucher or a cash voucher card. */
export const KeptHold = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('voucher'), voucherId: RecordId, memberId: RecordId }),
  z.object({ kind: z.literal('card'), printRunId: RecordId, serial: z.number().int().min(0) }),
]);
export type KeptHold = z.infer<typeof KeptHold>;

export const DraftHoldsKept = defineEvent({
  kind: 'draft holds kept',
  version: 1,
  intent: "A kiosk said its diner is still at the order: the member's voucher or cash voucher card its draft holds (`kept`) stands for another hold window from now. `paying`: a payment attempt opened, and the hold is pinned until the bill uses it, the draft lets it go or its business day ends.",
  payload: z.object({ draftId: RecordId, stationId: StationId, kept: KeptHold, paying: z.boolean() }),
  traits: OUTLET_KIND,
});

export const VoucherRevoked = defineEvent({
  kind: 'voucher revoked',
  version: 1,
  intent: 'An unused voucher was taken back, with the reason.',
  payload: z.object({ voucherId: RecordId, memberId: RecordId, campaignId: RecordId, reason: RevokeReason }),
  traits: GROUP_KIND,
});

export const MemberReferred = defineEvent({
  kind: 'member referred',
  version: 1,
  intent: "A new member joined through another member's invite link.",
  payload: z.object({ memberId: RecordId, inviterId: RecordId }),
  traits: GROUP_KIND,
});

export const ReferralQualified = defineEvent({
  kind: 'referral qualified',
  version: 1,
  intent: 'A referred member redeemed a first voucher: the visit that earns the inviter a reward.',
  payload: z.object({ inviterId: RecordId, friendId: RecordId }),
  traits: GROUP_KIND,
});

export const VoucherLapsed = defineEvent({
  kind: 'voucher lapsed',
  version: 1,
  intent: 'A voucher passed its last day unused.',
  payload: z.object({ voucherId: RecordId, memberId: RecordId, campaignId: RecordId }),
  traits: GROUP_KIND,
});

export const SegmentDefined = defineEvent({
  kind: 'segment defined',
  version: 1,
  intent: 'A segment at this revision: its name and rule, whole.',
  payload: z.object({ segmentId: RecordId, revision: z.number().int().min(1), name: SegmentName, rule: SegmentRule }),
  traits: GROUP_KIND,
});

export const CampaignRunStarted = defineEvent({
  kind: 'campaign run started',
  version: 1,
  intent: "A campaign is being issued to its segment: the rule as it stood when the run began.",
  payload: z.object({ runId: RecordId, campaignId: RecordId, segmentId: RecordId, revision: z.number().int().min(1), rule: SegmentRule }),
  traits: GROUP_KIND,
});

export const CampaignRunAdvanced = defineEvent({
  kind: 'campaign run advanced',
  version: 1,
  intent: 'The run proposed every member up to this one; the next page starts after it.',
  payload: z.object({ runId: RecordId, after: RecordId }),
  traits: GROUP_KIND,
});

export const CampaignRunFinished = defineEvent({
  kind: 'campaign run finished',
  version: 1,
  intent: 'The run proposed every member of the group.',
  payload: z.object({ runId: RecordId }),
  traits: GROUP_KIND,
});

export const VisitAttributed = defineEvent({
  kind: 'visit attributed',
  version: 1,
  intent: "A member's first visit after a campaign issued them a voucher or held them back: what lift is measured by.",
  payload: z.object({ campaignId: RecordId, memberId: RecordId, arm: z.enum(['treated', 'holdout']) }),
  traits: GROUP_KIND,
});

export const MemberNumbered = defineEvent({
  kind: 'member numbered',
  version: 1,
  intent: 'A member who joined before member numbers were given got one: the next after every number given so far.',
  payload: z.object({ memberId: RecordId, memberNumber: MemberNumber }),
  traits: GROUP_KIND,
});

export const OfferImageSet = defineEvent({
  kind: 'offer image set',
  version: 1,
  intent: "The picture every voucher of the offer shows from now on, those already given too, or none: a medium of crm's offer-image slot, read by anyone.",
  payload: z.object({ offerId: RecordId, image: MediaId.nullable() }),
  traits: GROUP_KIND,
});

export const MemberErased = defineEvent({
  kind: 'member erased',
  version: 1,
  intent: "The member's phone, name and birthday were deleted from the member record; the keyed hash of the phone stays (ruling 8). The member id only.",
  payload: z.object({ memberId: RecordId }),
  traits: GROUP_KIND,
});

/**
 * Strict, and with no filter: a filter beside the ids it served ({ gender:
 * 'female' } and these members) would say each named member's gender in the
 * log, which backups and the nightly export copy. So the event says why,
 * how many and which members, and never what they were matched on; a field
 * a decider adds by mistake fails the parse instead of reaching the log.
 */
export const MemberDetailsRevealed = defineEvent({
  kind: 'member details revealed',
  version: 1,
  intent: "A manager was shown the gender, year of birth and birthday month of members: the PDPA trail of who saw whose. Why (the page on screen, a filter, an export), how many members it matched, and the ids of the members whose values the answer held (a page at most); the staff and the time are on the envelope. Never a value, nor the filter that matched them.",
  payload: z.strictObject({
    purpose: RevealPurpose,
    /** The members whose values the answer held: the ids on screen, or this page of a filter's or an export's matches (none when nothing matched). */
    memberIds: z.array(RecordId).max(MAX_REVEAL),
    /** Members the reveal matched: the ids named for a page, every match of the filter, or the matches among this page of an export. */
    count: z.number().int().min(0),
    /** A filter's or an export's pages share it. Absent on a page. */
    revealId: RecordId.optional(),
    /** With a reveal id: this page served the reveal's last match, so the reveal is complete (a member who joins or changes mid-reveal can change `count` between pages). Absent on a page. */
    last: z.boolean().optional(),
  }),
  traits: GROUP_KIND,
});

/**
 * Strict, like `member details revealed`, and with no filter for the same
 * reason. What an export shows: each named member's full phone, gender,
 * year of birth and birthday (day and month), on the answer only.
 */
export const MembersExported = defineEvent({
  kind: 'members exported',
  version: 1,
  intent: "A manager took members out in a file (Export to Excel) holding each one's full phone, gender, year of birth and birthday (day and month): the PDPA trail of who exported whom. The ids of the members whose values the answer held (a page at most) and how many; the staff and the time are on the envelope. Never a value, nor the filter that matched them.",
  payload: z.strictObject({
    /** The members whose values the answer held: this page of the export's matches (none when nothing matched). */
    memberIds: z.array(RecordId).max(MAX_REVEAL),
    /** The matches among this page of the export. */
    count: z.number().int().min(0),
    /** An export's pages share it. */
    exportId: RecordId,
    /** This page is the export's last, so the export is complete. */
    last: z.boolean(),
  }),
  traits: GROUP_KIND,
});

/** A manager exported the given vouchers list: how many rows; the staff and the time are on the envelope. */
export const VouchersExported = defineEvent({
  kind: 'vouchers exported',
  version: 1,
  intent: 'A manager took the given vouchers list out in a file: the export id and how many rows it held; the staff and the time are on the envelope. The rows carry member numbers and masked phones, never a full phone, and a cash card\'s serial, never its code.',
  payload: z.strictObject({ exportId: RecordId, count: z.number().int().min(0) }),
  traits: GROUP_KIND,
});

/** Strict, like `member details revealed`: the member's id and nothing else, so a phone a decider adds by mistake fails the parse instead of reaching the log. */
export const MemberPhoneRevealed = defineEvent({
  kind: 'member phone revealed',
  version: 1,
  intent: "A manager was shown one member's full phone: the PDPA trail of who saw whose. The member id only; the staff and the time are on the envelope. Never the phone.",
  payload: z.strictObject({ memberId: RecordId }),
  traits: GROUP_KIND,
});

export const CrmSettingsChanged = defineEvent({
  kind: 'crm settings changed',
  version: 1,
  intent: 'The whole settings document as it now stands (results, not diffs).',
  payload: z.object({ settings: CrmSettings }),
  traits: GROUP_KIND,
});

export const ProgrammePublished = defineEvent({
  kind: 'programme published',
  version: 1,
  intent: "The group's membership programme from now on, whole, with the revision before it (0 for the first) and where the members of each tier it removed went. Never edited: every past revision stays what it was.",
  payload: z.object({ programme: Programme, previous: z.number().int().min(0), moved: z.array(TierMove) }),
  traits: GROUP_KIND,
});

/** What a bill earns at one tier, frozen: the rate it was worked out at and the cashback. */
export const TierAmount = z.object({ tierId: RecordId, rateBp: z.number().int().min(0), cashbackSen: z.number().int().min(0) });

export const BillRewardsOffered = defineEvent({
  kind: 'bill rewards offered',
  version: 1,
  intent: "An unattended station's paid bill offers its diner what it earns, at the station's outlet: the money paid, the programme revision it was worked out by with its rounding and limit, every tier's amount (lowest first) and the lowest's, which the kiosk promises, until when it can be collected, whether the outlet is a test one (its bill adds nothing), and the keyed hash of its single-use code, never the code. Nothing published later changes it.",
  payload: z.object({
    billId: RecordId,
    receiptNumber: ReceiptNumber,
    stationId: StationId,
    paidSen: z.number().int().min(0),
    currency: CurrencyCode,
    programmeId: RecordId,
    revision: ProgrammeRevision,
    rounding: Rounding,
    capPerBillSen: z.number().int().min(1).nullable(),
    promisedSen: z.number().int().min(0),
    amounts: z.array(TierAmount).min(1),
    collectHours: z.number().int().min(1),
    collectUntil: Instant,
    test: z.boolean(),
    keyId: z.number().int().min(1).max(32767),
    codeKey: BearerCodeKey,
  }),
  traits: OUTLET_KIND,
});

export const BillRewardsCollected = defineEvent({
  kind: 'bill rewards collected',
  version: 1,
  intent: "A member collected a kiosk bill's rewards with its code, once: the outlet, brand and business day it was paid on, the money paid (which counts toward their tier, except a test outlet's), whether they joined to collect it, the tier it was paid at, and the tier they hold after it with the revision that tier was worked out under.",
  payload: z.object({
    billId: RecordId,
    memberId: RecordId,
    outletId: OutletId,
    brandId: RecordId,
    businessDate: CalendarDate,
    paidSen: z.number().int().min(0),
    currency: CurrencyCode,
    newMember: z.boolean(),
    test: z.boolean(),
    tierId: RecordId,
    tier: z.object({ tierId: RecordId, revision: ProgrammeRevision }),
  }),
  traits: GROUP_KIND,
});

export const CashbackEarned = defineEvent({
  kind: 'cashback earned',
  version: 1,
  intent: "A collected bill's cashback, added to the member: the tier it was earned at with its rate, the rounding, the limit, the money paid and the programme revision, so the amount recomputes from this event alone.",
  payload: z.object({
    memberId: RecordId,
    billId: RecordId,
    tierId: RecordId,
    rateBp: z.number().int().min(1),
    rounding: Rounding,
    capPerBillSen: z.number().int().min(1).nullable(),
    paidSen: z.number().int().min(0),
    currency: CurrencyCode,
    cashbackSen: z.number().int().min(1),
    programmeId: RecordId,
    revision: ProgrammeRevision,
  }),
  traits: GROUP_KIND,
});

export const MemberTierChanged = defineEvent({
  kind: 'member tier changed',
  version: 1,
  intent: "A member's recorded tier changed, seen as they collected a bill: their spend reached it, a newly published revision moved its spend, or their tier was removed and they went where the owner said.",
  payload: z.object({ memberId: RecordId, from: RecordId.nullable(), to: RecordId, reason: z.enum(['reached', 'revision', 'tier removed']), billId: RecordId, programmeId: RecordId, revision: ProgrammeRevision }),
  traits: GROUP_KIND,
});

/** One reward of the bowl weight game as set: its closeness, and the voucher it gives, with the offer's name and terms at the campaign's revision then, which the game page shows. */
export const GameReward = GameRewardTier.extend({ name: OfferName, terms: OfferTerms });
export type GameReward = z.infer<typeof GameReward>;

export const GameRewardsSet = defineEvent({
  kind: 'game rewards set',
  version: 1,
  intent: "The bowl weight game's rewards as now set: the game campaign, each tier's closeness and voucher, closest first, and the rewards a member may claim a day.",
  payload: z.object({ campaignId: RecordId, tiers: z.array(GameReward).min(1), rewardsADay: z.number().int().min(1) }),
  traits: GROUP_KIND,
});

export const events = [
  SignUpCodeRequested,
  SignUpPhoneUnlocked,
  SignUpCodeLimitsTightened,
  SignUpCodesPaused,
  SignUpCodeSent,
  SignUpCodeNotDelivered,
  SignUpCodeRejected,
  SignUpCodeVerified,
  MemberJoined,
  ConsentRecorded,
  ConsentWithdrawn,
  VoucherIssued,
  VoucherWithheld,
  GameRewardsSet,
  MemberErased,
  MemberDetailsRevealed,
  MemberPhoneRevealed,
  MembersExported,
  VouchersExported,
  CrmSettingsChanged,
  OfferPublished,
  OfferArchived,
  OfferRevised,
  VoucherRevised,
  OfferImageSet,
  AutomaticOfferPublished,
  OfferUseRecorded,
  MemberNumbered,
  CampaignSet,
  CampaignEnded,
  MemberPassIssued,
  VoucherViewed,
  MemberIdentified,
  VoucherRedeemed,
  VoucherRevoked,
  MemberReferred,
  ReferralQualified,
  VoucherLapsed,
  SegmentDefined,
  CampaignRunStarted,
  CampaignRunAdvanced,
  CampaignRunFinished,
  VisitAttributed,
  VoucherStationSet,
  DrawMade,
  DrawClaimed,
  CardsPrinted,
  CardsVoided,
  CardScanned,
  CardClaimed,
  CardHeld,
  CardReleased,
  CardRedeemed,
  CardHoldLapsed,
  UnrecognisedCardScanned,
  VoucherHeld,
  VoucherReleased,
  VoucherHoldLapsed,
  DraftHoldsKept,
  ProgrammePublished,
  BillRewardsOffered,
  BillRewardsCollected,
  CashbackEarned,
  MemberTierChanged,
] as const;
export type CrmEventKind = (typeof events)[number];
export type CrmEvent = EventOf<CrmEventKind>;
