import { z } from 'zod';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { BusinessDay, DEFAULT_MARKET, GROUP_ROW, Instant, LanguageCode, MarketCode, MediaId, OutletId, RecordId, StaffId, StationId, calendarDateAt, defineProjection, marketOf, marketOfTimezone, minutesBetween, wallClockAt, writtenDateOf, type EventOf } from '@makan/contracts';
import { MarketSet } from '../../organisation/domain/index.ts';
import { AutomaticTerms, PublicTerms, OfferCombining, CalendarDate, ReceiptNumber, Campaign, CashbackTerms, ReferralDistribution, CardCode, CardLabel, OrderTypes, PrintRunKind, CrmSettings, DeliveryFailure, InviteCode, VoucherReference, VoucherReleaseReason, CardReleaseReason, MarketingChannel, MemberNumber, OfferName, OfferRef, OfferTerms, Personalisation, PhoneInput, CurrencyCode, MembershipPictures, Programme, ProgrammeRevision, ProgrammeTier, RevokeReason, RewardRule, Rounding, TierMove, SegmentName, SegmentRule, SerialPrefix, SourceTag, Utm, UtmMedium, Why, WithheldReason } from './commands.ts';
import { phoneChallenge } from './records.ts';
import {
  SignUpCodesPaused,
  ConsentRecorded,
  ConsentWithdrawn,
  CrmSettingsChanged,
  MemberErased,
  MemberJoined,
  SignUpCodeNotDelivered,
  SignUpCodeRejected,
  SignUpCodeRequested,
  SignUpCodeSent,
  VoucherIssued,
  GameRewardsSet,
  VoucherWithheld,
  OfferPublished,
  OfferArchived,
  VoucherRevised,
  OfferImageSet,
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
  BillRewardsOffered,
  BillRewardsCollected,
  CashbackEarned,
  ProgrammePublished,
  TierAmount,
  VoucherStationSet,
  DrawMade,
  DrawClaimed,
  CampaignOffer,
  CardsPrinted,
  CardsVoided,
  CardScanned,
  CardClaimed,
  CardHeld,
  CardReleased,
  CardRedeemed,
  CardHoldLapsed,
  UnrecognisedCardScanned,
  CardRef,
  HeldVoucherTerms,
  VoucherHeld,
  VoucherReleased,
  VoucherHoldLapsed,
  DraftHoldsKept,
  AutomaticOfferPublished,
  OfferUseRecorded,
} from './events.ts';
import { redeemBucketOf } from './results.values.ts';
import { DEFAULT_CRM_SETTINGS, OFFER_COMBINING } from './values.ts';

/**
 * Four projections. `members` (keyed by member id) and `crm-settings` (one
 * row per group) are decider state; `sign-ups` (keyed by challenge id) and
 * `member-count` are for the command center and the CLI. The sign-up state
 * the decider needs (code hash, attempts, expiry) is in the `phone challenge`
 * record, not here, because it is secret or personal. Every projection is
 * rebuildable from the group stream and has the kit's equality test
 * (tests/projections.test.ts). None holds personal data.
 */

/** A kiosk bill's second use of a voucher another bill had used (`voucher redeemed`.atPayment.again): kept for the manager, never counted as a use. */
const againAtPayment = (payload: { readonly atPayment: { readonly again: boolean } | null }): boolean => payload.atPayment?.again === true;

// --- settings -------------------------------------------------------------

export const crmSettings = defineProjection({
  name: 'crm-settings',
  staffReads: { 'operations-manager': 'all' },
  intent: 'The settings in force for the group; defaults until the first change.',
  consumes: [CrmSettingsChanged],
  row: z.object({ settings: CrmSettings, changedAt: Instant.nullable() }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ settings: event.payload.settings, changedAt: event.eventTime }),
});

/** The pictures a group's settings hold: its own, else those of the points rules it set before the programme. */
export function picturesOf(settings: CrmSettings | undefined): MembershipPictures {
  return settings?.pictures ?? (settings?.points === undefined ? {} : MembershipPictures.parse(settings.points));
}

/** Public: the member page's own pictures. No row until the first change of the settings: readers take none then. */
export const membershipPictures = defineProjection({
  name: 'membership-pictures',
  public: true,
  staffReads: { 'outlet-manager': 'all', 'operations-manager': 'all' },
  intent: "The member page's pictures: beside the cashback, on the info button, the mascot, on the Rewards store row and behind the invite card.",
  consumes: [CrmSettingsChanged],
  row: z.object({ pictures: MembershipPictures }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ pictures: picturesOf(event.payload.settings) }),
});


const LadderSchema = z.object({ revision: ProgrammeRevision, at: Instant, tiers: z.array(z.object({ tierId: RecordId, fromSpendSen: z.number().int().min(0) })), moved: z.array(TierMove) });

const FormerTier = z.object({ tierId: z.string(), name: ProgrammeTier.shape.name, badge: MediaId.optional(), fromSpendSen: z.number().int().min(0), gives: z.array(RewardRule) });

/** Public: the member page shows these until the first programme is published. */
export const formerTiers = defineProjection({
  name: 'former-tiers',
  public: true,
  staffReads: { 'outlet-manager': 'all' },
  intent: 'The tiers of the points rules the group set before its first programme, null when it set none. Nothing is earned by them.',
  consumes: [CrmSettingsChanged],
  row: z.object({ tiers: z.array(FormerTier).nullable() }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => {
    const { points } = event.payload.settings;
    return {
      tiers:
        points?.tiers.map(({ name, from, badge, cashbackBasisPoints }, i) => ({
          tierId: `former-${String(i)}`,
          name: { en: name },
          ...(badge !== undefined && { badge }),
          fromSpendSen: Math.ceil((from * 100) / points.pointsPerUnit),
          gives: cashbackBasisPoints === undefined || cashbackBasisPoints === 0 ? [] : [{ kind: 'cashback' as const, rateBp: cashbackBasisPoints }],
        })) ?? null,
    };
  },
});

/**
 * Public: the member page and the kiosks read the programme in force, with
 * each change of its tiers (`ladders`, what a member's tier is worked out
 * through).
 */
export const programme = defineProjection({
  name: 'programme',
  public: true,
  staffReads: { 'outlet-manager': 'all' },
  intent: 'The membership programme in force, with each change of its tiers. No row before its first publish.',
  consumes: [ProgrammePublished],
  row: z.object({ live: Programme, publishedAt: Instant, ladders: z.array(LadderSchema) }),
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const { programme: live, moved } = event.payload;
    const ladders = row?.ladders ?? [];
    const tiers = live.tiers.map(({ tierId, fromSpendSen }) => ({ tierId, fromSpendSen }));
    const last = ladders.at(-1);
    const same = last?.tiers.length === tiers.length && last.tiers.every((tier, i) => tier.tierId === tiers[i]?.tierId && tier.fromSpendSen === tiers[i].fromSpendSen);
    return { live, publishedAt: event.eventTime, ladders: same ? ladders : [...ladders, { revision: live.revision, at: event.eventTime, tiers, moved }] };
  },
});

/** A revision's key: the programme's id and the revision, padded so the list reads in order. */
export const revisionKeyOf = (programmeId: string, revision: number): string => `${programmeId}:${String(revision).padStart(6, '0')}`;

export const ProgrammeRevisionRow = z.object({ programmeId: RecordId, revision: ProgrammeRevision, programme: Programme, moved: z.array(TierMove), publishedAt: Instant });
export type ProgrammeRevisionRow = z.infer<typeof ProgrammeRevisionRow>;

/** Every revision ever published: what `offer bill rewards` prices a quoted one by, and the owner's history. */
export const programmeRevisions = defineProjection({
  name: 'programme-revisions',
  staffReads: { 'outlet-manager': 'all' },
  intent: 'Every published revision of the membership programme, whole, newest first.',
  consumes: [ProgrammePublished],
  row: ProgrammeRevisionRow,
  query: z.object({ limit: z.number().int().min(1).max(500).default(100), after: z.string().min(1).max(80).optional() }),
  order: 'descending',
  keyOf: (event) => revisionKeyOf(event.payload.programme.programmeId, event.payload.programme.revision),
  apply: (_row, event) => ({ programmeId: event.payload.programme.programmeId, revision: event.payload.programme.revision, programme: event.payload.programme, moved: event.payload.moved, publishedAt: event.eventTime }),
});

/**
 * Public: the member card's cashback (i) and the full terms page read the
 * group's cashback terms with no sign-in. Null once the group took them off;
 * no row before its first change of the settings: readers take none then.
 */
export const cashbackTerms = defineProjection({
  name: 'cashback-terms',
  staffReads: { 'operations-manager': 'all' },
  public: true,
  intent: 'The cashback terms a member reads: the summary behind the cashback (i) and the full numbered terms, per language, with the date they were last updated; null when the group set none.',
  consumes: [CrmSettingsChanged],
  row: z.object({ terms: CashbackTerms.nullable() }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ terms: event.payload.settings.cashbackTerms ?? null }),
});

// --- sign-ups: the funnel, no secrets -----------------------------------------

export const SignUpRow = z.object({
  challengeId: RecordId,
  source: SourceTag,
  /** When the first code was asked for: the staff dashboard counts a sign-up from the date the group counts from. */
  startedAt: Instant,
  codesRequested: z.number().int().min(0),
  codesSent: z.number().int().min(0),
  lastDeliveryFailure: DeliveryFailure.nullable(),
  /** The latest attempt not delivered, kept after a later send (which clears `lastDeliveryFailure`): the staff's list of the day's undelivered codes. */
  lastFailure: z.object({ reason: DeliveryFailure, at: Instant }).nullable(),
  wrongCodes: z.number().int().min(0),
  joinedAs: RecordId.nullable(),
});
export type SignUpRow = z.infer<typeof SignUpRow>;

export const signUps = defineProjection({
  name: 'sign-ups',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Per challenge: codes asked for and sent, delivery failures and when the latest was, wrong codes, joined. The funnel and the gateway health NGJ sees, and the day\'s undelivered codes with the masked phone the cloud joins in for staff.',
  consumes: [SignUpCodeRequested, SignUpCodeSent, SignUpCodeNotDelivered, SignUpCodeRejected, MemberJoined],
  row: SignUpRow,
  identity: { record: phoneChallenge, rowField: 'challengeId' },
  query: z.object({
    challengeId: RecordId.optional(),
    limit: z.number().int().min(1).max(500).default(100),
    /** Challenge ids are UUIDv7 (the first request's command id), so paging by id is paging by first request. */
    after: RecordId.optional(),
  }),
  keyOf: (event) => event.payload.challengeId,
  apply: (row, event) => {
    if (event.kind === 'sign-up code requested') {
      const { challengeId, source } = event.payload;
      const base = row ?? { challengeId, source, startedAt: event.eventTime, codesRequested: 0, codesSent: 0, lastDeliveryFailure: null, lastFailure: null, wrongCodes: 0, joinedAs: null };
      return { ...base, source, codesRequested: base.codesRequested + 1 };
    }
    // Every other kind follows a request on the same challenge; a row missing here is a broken stream.
    if (row === undefined) throw new Error(`sign-ups: '${event.kind}' before any code was requested for ${event.payload.challengeId}`);
    switch (event.kind) {
      case 'sign-up code sent':
        return { ...row, codesSent: row.codesSent + 1, lastDeliveryFailure: null };
      case 'sign-up code not delivered':
        return { ...row, lastDeliveryFailure: event.payload.reason, lastFailure: { reason: event.payload.reason, at: event.eventTime } };
      case 'sign-up code rejected':
        return { ...row, wrongCodes: event.payload.attempt };
      case 'member joined':
        return { ...row, joinedAs: event.payload.memberId };
    }
  },
});

/**
 * Read by key: whether the latest code asked for on a challenge reached the
 * phone, for the page that asked for it, by the challenge id `start sign-up`
 * answered. It holds the state alone, never the reason or the phone: the
 * page counts down to its resend while `sending`, and on `not delivered`
 * says so and lets the customer ask again at once (the cloud holds no wait
 * after a failed send). Each request sets it back to `sending`; a late
 * outcome of an older request can still land after a newer request, which
 * the page reads as that outcome until the newer one's.
 */
export const CodeDelivery = z.enum(['sending', 'sent', 'not delivered']);

export const codeDelivery = defineProjection({
  name: 'code-delivery',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Per challenge: whether the latest sign-up code asked for is still being sent, was sent or was not delivered. Read by anyone naming the challenge id, one row at a time: what the code page counts down on.',
  consumes: [SignUpCodeRequested, SignUpCodeSent, SignUpCodeNotDelivered],
  row: z.object({ challengeId: RecordId, delivery: CodeDelivery }),
  query: z.object({ challengeId: RecordId }),
  // Polled every 2 s while a code is sent (at most 15 reads a code): sized for start sign-up's crowd behind one address.
  publicByKey: { field: 'challengeId', limit: { max: 15_000, windowMs: 10 * 60_000 } },
  keyOf: (event) => event.payload.challengeId,
  apply: (_row, event) => {
    const { challengeId } = event.payload;
    switch (event.kind) {
      case 'sign-up code requested':
        return { challengeId, delivery: 'sending' as const };
      case 'sign-up code sent':
        return { challengeId, delivery: 'sent' as const };
      case 'sign-up code not delivered':
        return { challengeId, delivery: 'not delivered' as const };
    }
  },
});

// --- member: joined members, the list the command center shows ---------------

export const MemberRow = z.object({
  memberId: RecordId,
  joinedAt: Instant,
  /** The number staff type or read out to find the member; null for a member who joined before member numbers were given. */
  memberNumber: MemberNumber.nullable().default(null),
  source: SourceTag,
  /** The utm triple of the link the member joined through; null for none, and for a row stored before utm was kept. */
  utm: Utm.nullable().default(null),
  /** The language of the page the member joined on, which their messages go out in; null for a member who joined before it was kept. */
  language: LanguageCode.nullable().default(null),
  /**
   * The outlet that recruited the member (`member joined`); null when the
   * campaign or placement they joined through names none. Left out for a
   * member who joined before it was kept: a reader takes the group's only
   * outlet at their join time, when it had just one.
   */
  recruitedAt: OutletId.nullable().optional(),
  nameGiven: z.boolean(),
  birthdayGiven: z.boolean(),
  /**
   * Null only between `member joined` and `consent recorded`, which a `join`
   * emits in one commit, so a committed row always has it.
   */
  consent: z
    .object({
      noticeVersion: z.string(),
      recordedAt: Instant,
      channels: z.object({ whatsapp: z.boolean(), sms: z.boolean() }),
      /** When `withdraw consent` turned a channel off, by channel; an erasure turns both off and is no withdrawal. A row folded before it was kept reads as none. */
      withdrawnAt: z.object({ whatsapp: Instant.optional(), sms: Instant.optional() }).default({}),
    })
    .nullable(),
  /** How many vouchers the member was given, of every campaign; `redeemed` counts the ones used. */
  vouchers: z.number().int().min(0).default(0),
  /**
   * When `erase member` deleted the member's phone, name and birthday; the row
   * stays, by id, as the log does (ruling 8). A row stored before this field
   * existed was never erased, so it reads as null.
   */
  erasedAt: Instant.nullable().default(null),
  /** True once erased: what `erased` in the query matches, so the staff dashboard reads the few erased members without paging every member. */
  erased: z.boolean().default(false),
  entered: z.array(RecordId).default([]),
  passIssuedAt: Instant.nullable().default(null),
  referredBy: RecordId.nullable().default(null),
  /** When the invite that brought the member qualified: it pays once, whatever the referral campaign's trigger is later. */
  referralQualifiedAt: Instant.nullable().default(null),
  redeemed: z.number().int().min(0).default(0),
  /**
   * Per campaign, how many times the member took its reward (the vouchers one
   * command issued count once), and per offer how many of its vouchers they
   * took, however they came: a voucher's own QR counts against its offer's.
   * `offers` is empty for a row folded before it was kept.
   */
  taken: z.record(RecordId, z.object({ times: z.number().int().min(1), lastCommandId: z.string(), offers: z.record(RecordId, z.number().int().min(1)).default({}) })).default({}),
  /**
   * Visits: a member identified at a station, once per business day, counted
   * as member-activity counts them (`withVisitDay`): `visitDays` are the days
   * seen, in its window, and `visits` the running count. `lastVisit` is the
   * latest identification, its business day and outlet; `visitsByOutlet`
   * counts each visit at the outlet where the day's first identification was.
   * An erasure clears them. A row folded before they were kept reads as none.
   */
  visitDays: z.array(CalendarDate).default([]),
  visits: z.number().int().min(0).default(0),
  lastVisit: z.object({ at: Instant, day: CalendarDate, outletId: OutletId }).nullable().default(null),
  visitsByOutlet: z.record(OutletId, z.number().int().min(1)).default({}),
});
export type MemberRow = z.infer<typeof MemberRow>;

const VISIT_DAYS_KEPT = 400;

/** The visit days with `day` added, sorted and the last VISIT_DAYS_KEPT kept, or null when `day` is already one: one visit per business day. */
const withVisitDay = (visitDays: readonly CalendarDate[], day: CalendarDate): CalendarDate[] | null =>
  visitDays.includes(day) ? null : [...visitDays, day].sort().slice(-VISIT_DAYS_KEPT);

export const MembersQuery = z.object({
  memberId: RecordId.optional(),
  phone: PhoneInput.optional(),
  memberNumber: MemberNumber.optional(),
  source: SourceTag.optional(),
  /** Only erased members (true): the staff dashboard takes them out of its counts by the date they joined and their source. */
  erased: z.boolean().optional(),
  limit: z.number().int().min(1).max(500).default(100),
  /** Member ids are UUIDv7 and the list is newest first (`order: 'descending'`), so `after` a member id reads the members who joined before it. */
  after: RecordId.optional(),
});

export const member = defineProjection({
  name: 'members',
  // A cashier finds the member at the counter, by phone or the identified member's id, never the list (PDPA: least access).
  /** An outlet manager finds one member at the counter, never the list (staff-roles R8). */
  // Never by member number: numbers are given one after the other, so anyone could count through them (G06). An owner reads by number.
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { oneOf: ['phone', 'memberId'] } },
  intent: 'One row per joined member: source, consent state, voucher, visits and where, erased. The command center list and `pos crm show members`.',
  consumes: [MemberJoined, MemberNumbered, ConsentRecorded, ConsentWithdrawn, VoucherIssued, MemberErased, MemberPassIssued, MemberReferred, ReferralQualified, VoucherRedeemed, MemberIdentified],
  row: MemberRow,
  query: MembersQuery,
  /** Newest first: a member who just joined is the first row, and `after` pages to older members. */
  order: 'descending',
  keyOf: (event) => (event.kind === 'referral qualified' ? event.payload.friendId : event.payload.memberId),
  apply: (row, event) => {
    if (event.kind === 'member joined') {
      // Consent and voucher are filled by the two events that follow in the same commit.
      const { memberId, memberNumber, source, utm, outletId, language, nameGiven, birthdayGiven } = event.payload;
      return { memberId, joinedAt: event.eventTime, memberNumber: memberNumber ?? null, source, utm: utm ?? null, ...(outletId !== undefined && { recruitedAt: outletId }), language: language ?? null, nameGiven, birthdayGiven, consent: null, vouchers: 0, erasedAt: null, erased: false, entered: [], passIssuedAt: null, referredBy: null, referralQualifiedAt: null, redeemed: 0, taken: {}, visitDays: [], visits: 0, lastVisit: null, visitsByOutlet: {} };
    }
    if (row === undefined) throw new Error(`members: '${event.kind}' for a member who never joined`);
    switch (event.kind) {
      case 'member numbered':
        return { ...row, memberNumber: event.payload.memberNumber };
      case 'consent recorded': {
        const { noticeVersion, channels } = event.payload;
        return { ...row, consent: { noticeVersion, recordedAt: event.eventTime, channels, withdrawnAt: {} } };
      }
      case 'consent withdrawn': {
        if (row.consent === null) throw new Error(`members: consent withdrawn for ${row.memberId} before any was recorded`);
        const { channel } = event.payload;
        return { ...row, consent: { ...row.consent, channels: { ...row.consent.channels, [channel]: false }, withdrawnAt: { ...row.consent.withdrawnAt, [channel]: event.eventTime } } };
      }
      case 'voucher issued': {
        const { campaignId, offer } = event.payload;
        const before = row.taken[campaignId];
        const times = before === undefined ? 1 : before.lastCommandId === event.commandId ? before.times : before.times + 1;
        const offers = before?.offers ?? {};
        return {
          ...row,
          vouchers: row.vouchers + 1,
          entered: row.entered.includes(campaignId) ? row.entered : [...row.entered, campaignId],
          taken: { ...row.taken, [campaignId]: { times, lastCommandId: event.commandId, offers: { ...offers, [offer.offerId]: (offers[offer.offerId] ?? 0) + 1 } } },
        };
      }
      case 'member pass issued':
        return { ...row, passIssuedAt: event.eventTime };
      case 'member referred':
        return { ...row, referredBy: event.payload.inviterId };
      case 'referral qualified':
        return { ...row, referralQualifiedAt: event.eventTime };
      case 'voucher redeemed':
        return againAtPayment(event.payload) ? row : { ...row, redeemed: row.redeemed + 1 };
      case 'member identified': {
        if (row.erasedAt !== null) return row;
        const lastVisit = { at: event.eventTime, day: CalendarDate.parse(event.businessDay.date), outletId: event.outletId };
        const visitDays = withVisitDay(row.visitDays, lastVisit.day);
        if (visitDays === null) return { ...row, lastVisit };
        return { ...row, visitDays, visits: row.visits + 1, lastVisit, visitsByOutlet: { ...row.visitsByOutlet, [event.outletId]: (row.visitsByOutlet[event.outletId] ?? 0) + 1 } };
      }
      case 'member erased':
        // Joel, 2026-10-12: an erased member counts as withdrawn for any campaign reader. The notice version and time stay; `consent recorded` in the log is the proof.
        return { ...row, erasedAt: event.eventTime, erased: true, consent: row.consent && { ...row.consent, channels: { whatsapp: false, sms: false } }, visitDays: [], visits: 0, lastVisit: null, visitsByOutlet: {} };
    }
  },
});

// --- member-count --------------------------------------------------------------


export const memberCount = defineProjection({
  name: 'member-count',
  staffReads: { 'operations-manager': 'all' },
  intent: "Total sign-ups and how many of those members were erased, members by source and by calendar date of joining (in the group's market) for the group, and members by date and source together, which the staff dashboard counts from. The numbers NGJ asked to see.",
  consumes: [MemberJoined, MemberNumbered, MemberErased, MarketSet],
  row: z.object({
    /** Every member who joined, erased ones included: the page's "Total members" is `total - erased`. */
    total: z.number().int().min(0),
    /** Members erased since (ruling 8). A row stored before this field existed counted no erasure. */
    erased: z.number().int().min(0).default(0),
    /** Sign-up history: an erasure does not change it. */
    bySource: z.record(SourceTag, z.number().int().min(0)),
    /** `YYYY-MM-DD` in the market's clock -> members who joined that date (ruling 7: members by day and by source). Sign-up history, like bySource. */
    byDate: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.number().int().min(0)),
    /**
     * The group's market, kept here because `member joined` is group-scoped and
     * carries no zone. Joins counted before `market set` keep their dates. A
     * row stored before this field existed counted in Malaysia.
     */
    market: MarketCode.default(DEFAULT_MARKET),
    /** The highest member number given, 0 before the first: the next member gets the one after it. */
    lastMemberNumber: z.number().int().min(0).default(0),
    /**
     * `YYYY-MM-DD` -> source -> members who joined that date from that source,
     * erased ones included (sign-up history). The staff dashboard counts from a
     * date by source with it, and takes out the erased members (the `members`
     * rows with `erased`). One entry a date and source, never one a member.
     */
    joined: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.record(SourceTag, z.number().int().min(0))).default({}),
  }),
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const base = row ?? { total: 0, erased: 0, bySource: {}, byDate: {}, market: DEFAULT_MARKET, lastMemberNumber: 0, joined: {} };
    switch (event.kind) {
      case MarketSet.kind:
        return { ...base, market: event.payload.market };
      case 'member numbered':
        return { ...base, lastMemberNumber: Math.max(base.lastMemberNumber, event.payload.memberNumber) };
      case 'member erased':
        return { ...base, erased: base.erased + 1 };
      case 'member joined': {
        const { source } = event.payload;
        const date = calendarDateAt(event.eventTime, marketOf(base.market).utcOffsetMinutes);
        return {
          ...base,
          total: base.total + 1,
          lastMemberNumber: Math.max(base.lastMemberNumber, event.payload.memberNumber ?? 0),
          bySource: { ...base.bySource, [source]: (base.bySource[source] ?? 0) + 1 },
          byDate: { ...base.byDate, [date]: (base.byDate[date] ?? 0) + 1 },
          joined: { ...base.joined, [date]: { ...base.joined[date], [source]: (base.joined[date]?.[source] ?? 0) + 1 } },
        };
      }
    }
  },
});

/**
 * The group's code-budget, for the daily budget (`maxCodesPerDay`): how many
 * codes were asked for on the market date it holds, counted when `start
 * sign-up` accepts the request (so sends still queued spend it, and a failing
 * gateway spends it too), how many attempts were not
 * delivered (the gateway's health the staff see, which a later send does not
 * clear, unlike the `sign-ups` funnel), the budget in force, and the
 * date the budget was reached (`sign-up codes paused`, the staff's alert). The
 * members page warns while `codes` is at or past `budget` today, so raising the
 * budget clears the warning and lowering it below the day's count shows it.
 * Kept with the group's market, like member-count, because the code events
 * carry no zone. An attempt on a new date starts the count again.
 */
export const CodeBudgetRow = z.object({
  market: MarketCode,
  day: CalendarDate.nullable(),
  codes: z.number().int().min(0),
  /** Of `codes`, the attempts not delivered; 0 for a row kept before it was counted. */
  notDelivered: z.number().int().min(0).default(0),
  budget: z.number().int().min(1),
  pausedOn: CalendarDate.nullable(),
});
export type CodeBudgetRow = z.infer<typeof CodeBudgetRow>;

export const signUpCodes = defineProjection({
  name: 'code-budget',
  staffReads: { 'operations-manager': 'all' },
  intent: "The group's sign-up codes asked for on the market date it holds, how many attempts were not delivered, the daily budget in force and the date it was reached: what start sign-up counts against maxCodesPerDay and what the staff see when codes fail or pause.",
  consumes: [SignUpCodeRequested, SignUpCodeNotDelivered, SignUpCodesPaused, CrmSettingsChanged, MarketSet],
  row: CodeBudgetRow,
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const base = row ?? { market: DEFAULT_MARKET, day: null, codes: 0, notDelivered: 0, budget: DEFAULT_CRM_SETTINGS.maxCodesPerDay, pausedOn: null };
    switch (event.kind) {
      case MarketSet.kind:
        return { ...base, market: event.payload.market };
      case 'crm settings changed':
        return { ...base, budget: event.payload.settings.maxCodesPerDay };
      case 'sign-up codes paused':
        return { ...base, pausedOn: event.payload.day };
      case 'sign-up code requested': {
        const day = CalendarDate.parse(calendarDateAt(event.eventTime, marketOf(base.market).utcOffsetMinutes));
        const sameDay = base.day === day;
        return { ...base, day, codes: sameDay ? base.codes + 1 : 1, notDelivered: sameDay ? base.notDelivered : 0 };
      }
      case 'sign-up code not delivered': {
        const day = CalendarDate.parse(calendarDateAt(event.eventTime, marketOf(base.market).utcOffsetMinutes));
        return base.day === day ? { ...base, notDelivered: base.notDelivered + 1 } : { ...base, day, codes: 0, notDelivered: 1 };
      }
    }
  },
});

// --- the catalogue and campaigns -------------------------------------------------

export const OfferRow = z.object({
  offerId: RecordId,
  name: OfferName,
  revision: z.number().int().min(1),
  terms: OfferTerms,
  publishedAt: Instant,
  archivedAt: Instant.nullable(),
  /** The picture its vouchers show (`set offer image`); null for none. */
  image: MediaId.nullable().default(null),
});
export type OfferRow = z.infer<typeof OfferRow>;

export const offers = defineProjection({
  name: 'offers',
  /** An outlet manager reads every offer, to recognise a voucher at the counter (staff-roles section 2). */
  staffReads: { 'outlet-manager': 'all' },
  intent: 'The voucher catalogue: each offer at its current revision, its terms, archived or not.',
  consumes: [OfferPublished, OfferArchived, OfferImageSet],
  row: OfferRow,
  query: z.object({ offerId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  /** An automatic offer is not in the voucher catalogue: its archive is the automatic offers' (automaticOffers). */
  keyOf: (event) => (event.kind === 'offer archived' && event.payload.automatic === true ? null : event.payload.offerId),
  apply: (row, event) => {
    switch (event.kind) {
      case 'offer published': {
        const { offerId, revision, name, terms } = event.payload;
        return { offerId, name, revision, terms, publishedAt: event.eventTime, archivedAt: null, image: row?.image ?? null };
      }
      case 'offer archived':
        if (row === undefined) throw new Error(`offers: '${event.kind}' for ${event.payload.offerId}, never published`);
        return { ...row, archivedAt: event.eventTime };
      case 'offer image set':
        if (row === undefined) throw new Error(`offers: '${event.kind}' for ${event.payload.offerId}, never published`);
        return { ...row, image: event.payload.image };
    }
  },
});

/**
 * The automatic offers (CONTEXT "Automatic offer"), each at its current revision with its whole terms, archived or
 * not: staff only, since its limits (uses and budget) and its control group are the owner's. The public reads
 * automatic-offers-public.
 */
export const AutomaticOfferRow = z.object({
  offerId: RecordId,
  name: OfferName,
  revision: z.number().int().min(1),
  terms: AutomaticTerms,
  publishedAt: Instant,
  archivedAt: Instant.nullable(),
});
export type AutomaticOfferRow = z.infer<typeof AutomaticOfferRow>;

const automaticOfferKeyOf = (event: EventOf<typeof AutomaticOfferPublished | typeof OfferArchived>) => (event.kind === 'offer archived' && event.payload.automatic !== true ? null : event.payload.offerId);

export const automaticOffers = defineProjection({
  name: 'automatic-offers',
  staffReads: { 'outlet-manager': 'all' },
  intent: 'The automatic offers: each at its current revision, with its conditions, reward, limits, priority, stackable, validity and control group, archived or not.',
  consumes: [AutomaticOfferPublished, OfferArchived],
  row: AutomaticOfferRow,
  query: z.object({ offerId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  keyOf: automaticOfferKeyOf,
  apply: (row, event) => {
    switch (event.kind) {
      case 'automatic offer published': {
        const { offerId, revision, name, terms } = event.payload;
        return { offerId, name, revision, terms, publishedAt: event.eventTime, archivedAt: null };
      }
      case 'offer archived':
        if (row === undefined) throw new Error(`automatic-offers: '${event.kind}' for ${event.payload.offerId}, never published`);
        return { ...row, archivedAt: event.eventTime };
    }
  },
});

/**
 * Public: what a customer may see of each automatic offer, at its current revision: its name, conditions, reward,
 * priority, stackable and validity, archived or not. The ordering site's page prices a bill with them; their limits
 * and control groups stay with staff (automatic-offers), and the lock decides on those.
 */
export const automaticOffersPublic = defineProjection({
  name: 'automatic-offers-public',
  staffReads: { 'operations-manager': 'all' },
  public: true,
  intent: 'What a customer may see of the automatic offers: each at its current revision, its conditions, reward, priority, stackable and validity, archived or not; never its limits, budget or control group.',
  consumes: [AutomaticOfferPublished, OfferArchived],
  row: z.object({ offerId: RecordId, name: OfferName, revision: z.number().int().min(1), terms: PublicTerms, archivedAt: Instant.nullable() }),
  query: z.object({ offerId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  keyOf: automaticOfferKeyOf,
  apply: (row, event) => {
    switch (event.kind) {
      case 'automatic offer published': {
        const { offerId, revision, name, terms } = event.payload;
        const { conditions, reward, priority, stackable, validity } = terms;
        return { offerId, name, revision, terms: { conditions, reward, priority, stackable, validity }, archivedAt: null };
      }
      case 'offer archived':
        if (row === undefined) throw new Error(`automatic-offers-public: '${event.kind}' for ${event.payload.offerId}, never published`);
        return { ...row, archivedAt: event.eventTime };
    }
  },
});

/** Public: the group's combining rule (CONTEXT "Combining rule"), which the ordering site's page prices with. No row before the first change of the settings: readers take the first of OFFER_COMBINING then. */
export const combiningRule = defineProjection({
  name: 'combining-rule',
  staffReads: { 'operations-manager': 'all' },
  public: true,
  intent: 'How automatic offers that all apply to one bill combine: best single offer, added or compounded.',
  consumes: [CrmSettingsChanged],
  row: z.object({ rule: OfferCombining }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ rule: event.payload.settings.combiningRule ?? OFFER_COMBINING[0] }),
});

/** What an automatic offer's limits count in all (CONTEXT "Offer use"): the bills it was applied to and the sen it took off, each use once. */
const OfferUseRow = z.object({ offerId: RecordId, uses: z.number().int().min(0), sen: z.number().int().min(0) });
export type OfferUseRow = z.infer<typeof OfferUseRow>;

export const offerUse = defineProjection({
  name: 'offer-use',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each automatic offer's uses so far: how many bills it was applied to and the sen it took off in all.",
  consumes: [OfferUseRecorded],
  row: OfferUseRow,
  query: z.object({ offerId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  keyOf: (event) => (event.payload.first ? event.payload.offerId : null),
  apply: (row, event) => ({ offerId: event.payload.offerId, uses: (row?.uses ?? 0) + 1, sen: (row?.sen ?? 0) + event.payload.sen }),
});

/** What an automatic offer's uses per member count: one row for each offer and member, the bills they used it on and their parts. */
export const offerUseByMember = defineProjection({
  name: 'offer-use-by-member',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each member's uses of each automatic offer so far: how many bills they used it on and their parts in sen.",
  consumes: [OfferUseRecorded],
  row: z.object({ offerId: RecordId, memberId: RecordId, uses: z.number().int().min(1), sen: z.number().int().min(0) }),
  query: z.object({ offerId: RecordId.optional(), memberId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => (event.payload.member === null ? null : `${event.payload.offerId} ${event.payload.member.memberId}`),
  apply: (row, event) => {
    const { offerId, member } = event.payload;
    if (member === null) throw new Error('offer-use-by-member: a use with no member');
    return { offerId, memberId: member.memberId, uses: (row?.uses ?? 0) + 1, sen: (row?.sen ?? 0) + member.sen };
  },
});

/** Each automatic offer's use on each bill, once: how `record offer use` knows a use told twice. */
export const offerUseByBill = defineProjection({
  name: 'offer-use-by-bill',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Each bill an automatic offer was applied to, and what it took off that bill: one row per offer and bill.',
  consumes: [OfferUseRecorded],
  row: z.object({ offerId: RecordId, billId: RecordId, sen: z.number().int().min(1) }),
  query: z.object({ offerId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => (event.payload.first ? `${event.payload.offerId} ${event.payload.billId}` : null),
  apply: (_row, event) => ({ offerId: event.payload.offerId, billId: event.payload.billId, sen: event.payload.sen }),
});

/**
 * Public: each offer's picture, which a voucher of it shows on the member
 * page, whatever revision it was given at. A business's face, like a brand's
 * logo: the picture and the offer id, nothing of a member.
 */
export const offerImages = defineProjection({
  name: 'offer-images',
  /** An outlet manager reads every offer's picture, to recognise a voucher at the counter (staff-roles section 2). */
  staffReads: { 'outlet-manager': 'all' },
  public: true,
  intent: "Each offer's picture, shown on every voucher of it.",
  consumes: [OfferImageSet],
  row: z.object({ offerId: RecordId, image: MediaId.nullable() }),
  query: z.object({ limit: z.number().int().min(1).max(500).default(500), after: RecordId.optional() }),
  keyOf: (event) => event.payload.offerId,
  apply: (_row, event) => ({ offerId: event.payload.offerId, image: event.payload.image }),
});

export const CampaignRow = z.object({
  campaignId: RecordId,
  revision: z.number().int().min(1),
  campaign: Campaign,
  offers: z.array(CampaignOffer).min(1),
  setAt: Instant,
  endedAt: Instant.nullable(),
});
export type CampaignRow = z.infer<typeof CampaignRow>;

export const campaigns = defineProjection({
  name: 'campaigns',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Every campaign at its current revision: how members get its vouchers, when, how many, its budget, the offers it gives and its rule for them; ended or not.',
  consumes: [CampaignSet, CampaignEnded],
  row: CampaignRow,
  query: z.object({ campaignId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  order: 'descending',
  keyOf: (event) => event.payload.campaignId,
  apply: (row, event) => {
    switch (event.kind) {
      case 'campaign set': {
        const { campaignId, revision, campaign, offers } = event.payload;
        return { campaignId, revision, campaign, offers, setAt: event.eventTime, endedAt: null };
      }
      case 'campaign ended':
        if (row === undefined) throw new Error(`campaigns: '${event.kind}' for ${event.payload.campaignId}, never set`);
        return { ...row, endedAt: event.eventTime };
    }
  },
});

export const OpenCampaign = z.object({
  campaign: Campaign,
  offers: z.array(CampaignOffer).min(1),
  issued: z.number().int().min(0),
  faceSenIssued: z.number().int().min(0),
  /** Vouchers issued per offer, what an offer's quantity is held to. */
  issuedByOffer: z.record(RecordId, z.number().int().min(0)),
});
export type OpenCampaign = z.infer<typeof OpenCampaign>;

export const CampaignIndexRow = z.object({
  open: z.record(RecordId, OpenCampaign),
  bySource: z.record(SourceTag, RecordId),
  referral: RecordId.nullable().default(null),
});
export type CampaignIndexRow = z.infer<typeof CampaignIndexRow>;

export function faceSenOf(terms: OfferTerms): number {
  switch (terms.benefit.kind) {
    case 'amount off':
      return terms.benefit.sen;
    case 'percent off':
      return terms.benefit.capSen ?? 0;
    case 'free item':
    case 'free grams':
      return 0;
  }
}

/** The tags of a campaign given by link that stand at an outlet, each with the outlet that recruits whoever joins by it: its own QR's and its placements'. */
export function recruitersOf(campaign: Campaign): Readonly<Record<SourceTag, OutletId>> {
  const { distribution } = campaign;
  if (distribution.kind !== 'by link') return {};
  const standing = [{ source: distribution.source, outletId: distribution.outletId }, ...(distribution.placements ?? [])];
  return Object.fromEntries(standing.flatMap(({ source, outletId }) => (outletId === undefined ? [] : [[source, outletId]])));
}

/** Every source tag a campaign holds while it is open: its own and its placements', for one given by link; none otherwise. */
export function sourcesOf(campaign: Campaign): readonly SourceTag[] {
  const { distribution } = campaign;
  return distribution.kind === 'by link' ? [distribution.source, ...(distribution.placements ?? []).map((placement) => placement.source)] : [];
}

export const campaignIndex = defineProjection({
  name: 'campaign-index',
  staffReads: { 'operations-manager': 'all' },
  intent: 'The campaigns giving vouchers now, by id and by source tag, with how many each gave, of each offer, and their face value: what join and the caps read.',
  consumes: [CampaignSet, CampaignEnded, VoucherIssued, VoucherRevised],
  row: CampaignIndexRow,
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const base = row ?? { open: {}, bySource: {}, referral: null };
    const withoutSource = (campaignId: string) => Object.fromEntries(Object.entries(base.bySource).filter(([, id]) => id !== campaignId));
    switch (event.kind) {
      case 'campaign set': {
        const { campaignId, campaign, offers } = event.payload;
        const before = base.open[campaignId];
        const bySource = withoutSource(campaignId);
        return {
          open: { ...base.open, [campaignId]: { campaign, offers, issued: before?.issued ?? 0, faceSenIssued: before?.faceSenIssued ?? 0, issuedByOffer: before?.issuedByOffer ?? {} } },
          bySource: { ...bySource, ...Object.fromEntries(sourcesOf(campaign).map((source) => [source, campaignId])) },
          referral: campaign.distribution.kind === 'referral' ? campaignId : base.referral === campaignId ? null : base.referral,
        };
      }
      case 'campaign ended': {
        const open = Object.fromEntries(Object.entries(base.open).filter(([id]) => id !== event.payload.campaignId));
        return { open, bySource: withoutSource(event.payload.campaignId), referral: base.referral === event.payload.campaignId ? null : base.referral };
      }
      case 'voucher issued': {
        const { campaignId, offer, terms } = event.payload;
        const open = base.open[campaignId];
        if (open === undefined) return base;
        const issuedByOffer = { ...open.issuedByOffer, [offer.offerId]: (open.issuedByOffer[offer.offerId] ?? 0) + 1 };
        return { ...base, open: { ...base.open, [campaignId]: { ...open, issued: open.issued + 1, faceSenIssued: open.faceSenIssued + faceSenOf(terms), issuedByOffer } } };
      }
      case 'voucher revised': {
        // A voucher that follows a new revision counts at its new face value against the budget.
        const { campaignId, terms, faceSenBefore } = event.payload;
        const open = base.open[campaignId];
        if (open === undefined) return base;
        return { ...base, open: { ...base.open, [campaignId]: { ...open, faceSenIssued: Math.max(0, open.faceSenIssued + faceSenOf(terms) - faceSenBefore) } } };
      }
    }
  },
});

export const OpenReferralRow = z.object({
  /** The invite campaign not ended, with who it rewards, when, and its entry dates; null when none is. Set campaign keeps it to one. */
  referral: ReferralDistribution.pick({ to: true, trigger: true })
    .extend({ campaignId: RecordId, from: CalendarDate, until: CalendarDate.nullable() })
    .nullable(),
});
export type OpenReferralRow = z.infer<typeof OpenReferralRow>;

export const openReferral = defineProjection({
  name: 'open-referral',
  staffReads: { 'operations-manager': 'all' },
  public: true,
  intent: "The invite campaign not ended: who it rewards, when it pays and its entry dates, what a member page's invite reads to show itself and word its reward.",
  consumes: [CampaignSet, CampaignEnded],
  row: OpenReferralRow,
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const open = row?.referral ?? null;
    switch (event.kind) {
      case 'campaign set': {
        const { campaignId, campaign } = event.payload;
        const { distribution, entry } = campaign;
        if (distribution.kind === 'referral') return { referral: { campaignId, to: distribution.to, trigger: distribution.trigger, from: entry.from, until: entry.until } };
        return { referral: open?.campaignId === campaignId ? null : open };
      }
      case 'campaign ended':
        return { referral: open?.campaignId === event.payload.campaignId ? null : open };
    }
  },
});

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * A member voucher's reference, from its id: eight Crockford characters of a hash, so it reads out over a counter and
 * names one voucher of the group's (a clash needs about a million vouchers). Shown under the voucher's name on the
 * member page and on the given vouchers list, which a manager searches by it (`vouchers` query `reference`).
 */
export function voucherReferenceOf(voucherId: string): VoucherReference {
  const bytes = sha256(utf8ToBytes(`voucher:${voucherId}`));
  return VoucherReference.parse(Array.from(bytes.slice(0, 8), (byte) => CROCKFORD.charAt(byte % 32)).join(''));
}

export const VoucherRow = z.object({
  voucherId: RecordId,
  reference: VoucherReference,
  memberId: RecordId,
  campaignId: RecordId,
  campaignName: OfferName,
  offer: OfferRef,
  terms: OfferTerms,
  why: Why,
  issuedAt: Instant,
  validFrom: Instant.nullable(),
  expiresAt: Instant.nullable(),
  status: z.enum(['usable', 'redeemed', 'revoked', 'lapsed']),
  viewedAt: Instant.nullable().default(null),
  lapsedAt: Instant.nullable().default(null),
  /** When it last followed its offer's new revision (`voucher revised`); null for a voucher on the terms it was given with. */
  revisedAt: Instant.nullable().default(null),
  personalisation: Personalisation.nullable().default(null),
  send: MarketingChannel.nullable().default(null),
  drawId: RecordId.nullable().default(null),
  card: CardRef.nullable().default(null),
  redeemed: z.object({ at: Instant, outletId: OutletId, stationId: StationId.nullable().default(null), staffId: StaffId.nullable().default(null), identificationId: RecordId }).nullable().default(null),
  revoked: z.object({ at: Instant, reason: RevokeReason }).nullable().default(null),
});
export type VoucherRow = z.infer<typeof VoucherRow>;

export const vouchers = defineProjection({
  name: 'vouchers',
  trading: 'all',
  /** An outlet manager reads one member's vouchers at the counter, never the list (staff-roles R8). */
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { oneOf: ['memberId'] } },
  intent: 'Every voucher issued: whose, from which campaign, its terms (as given, or as its offer was revised since), when it can be used, its status. A member\'s wallet and a campaign\'s vouchers.',
  consumes: [VoucherIssued, VoucherRevised, VoucherViewed, VoucherRedeemed, VoucherRevoked, VoucherLapsed],
  row: VoucherRow,
  query: z.object({
    voucherId: RecordId.optional(),
    reference: VoucherReference.optional(),
    memberId: RecordId.optional(),
    campaignId: RecordId.optional(),
    status: z.enum(['usable', 'redeemed', 'revoked', 'lapsed']).optional(),
    limit: z.number().int().min(1).max(500).default(100),
    after: RecordId.optional(),
  }),
  order: 'descending',
  memberField: 'memberId',
  keyOf: (event) => event.payload.voucherId,
  apply: (row, event) => {
    if (event.kind === 'voucher issued') {
      const { voucherId, memberId, campaignId, campaignName, offer, terms, why, validFrom, expiresAt, personalisation, send, drawId, card } = event.payload;
      return { voucherId, reference: voucherReferenceOf(voucherId), memberId, campaignId, campaignName, offer, terms, why, issuedAt: event.eventTime, validFrom, expiresAt, status: 'usable' as const, viewedAt: null, lapsedAt: null, revisedAt: null, personalisation, send, drawId, card, redeemed: null, revoked: null };
    }
    if (row === undefined) throw new Error(`vouchers: '${event.kind}' for ${event.payload.voucherId}, never issued`);
    switch (event.kind) {
      case 'voucher revised': {
        const { offer, terms, validFrom, expiresAt } = event.payload;
        return { ...row, offer, terms, validFrom, expiresAt, revisedAt: event.eventTime };
      }
      case 'voucher viewed':
        return { ...row, viewedAt: event.eventTime };
      case 'voucher redeemed':
        // A second use (`again`) leaves the first in place: voucher-holds keeps the second for the manager.
        if (againAtPayment(event.payload)) return row;
        return {
          ...row,
          status: 'redeemed' as const,
          redeemed: { at: event.eventTime, outletId: event.outletId, stationId: event.payload.stationId, staffId: event.actor.kind === 'staff' ? event.actor.staffId : null, identificationId: event.payload.identificationId },
        };
      case 'voucher revoked':
        return { ...row, status: 'revoked' as const, revoked: { at: event.eventTime, reason: event.payload.reason } };
      case 'voucher lapsed':
        return { ...row, status: 'lapsed' as const, lapsedAt: event.eventTime };
    }
  },
});

/**
 * One step of a member voucher's life, as the given vouchers list's history shows it: given, seen by the member, moved
 * to its offer's new revision, held by a kiosk's order and let go (with why) or its hold lapsed, used (where, and on a
 * kiosk bill the receipt and the discount; `again` when another bill had used it already), revoked (with why) or lapsed
 * unused.
 */
export const VoucherStep = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('issued'), at: Instant }),
  z.object({ kind: z.literal('viewed'), at: Instant }),
  z.object({ kind: z.literal('revised'), at: Instant }),
  z.object({ kind: z.literal('held'), at: Instant, outletId: OutletId, stationId: StationId, draftId: RecordId }),
  z.object({ kind: z.literal('released'), at: Instant, stationId: StationId, draftId: RecordId, reason: VoucherReleaseReason }),
  z.object({ kind: z.literal('hold lapsed'), at: Instant, stationId: StationId, draftId: RecordId }),
  z.object({ kind: z.literal('redeemed'), at: Instant, outletId: OutletId, stationId: StationId.nullable(), receiptNumber: ReceiptNumber.nullable(), discountSen: z.number().int().min(0).nullable(), again: z.boolean() }),
  z.object({ kind: z.literal('revoked'), at: Instant, reason: RevokeReason }),
  z.object({ kind: z.literal('lapsed'), at: Instant }),
]);
export type VoucherStep = z.infer<typeof VoucherStep>;

export const VoucherHistoryRow = z.object({ voucherId: RecordId, memberId: RecordId, steps: z.array(VoucherStep) });
export type VoucherHistoryRow = z.infer<typeof VoucherHistoryRow>;

/**
 * Each member voucher's life story, in the order it happened: what a manager opens from the given vouchers list to
 * answer "my voucher did not work". Staff only: a member reads their voucher, not its kiosk drafts.
 */
export const voucherHistory = defineProjection({
  name: 'voucher-history',
  trading: 'all',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each member voucher's life, step by step: given, seen, revised, held at a kiosk and let go or lapsed, used (where, the receipt and the discount), revoked or lapsed unused.",
  consumes: [VoucherIssued, VoucherViewed, VoucherRevised, VoucherHeld, VoucherReleased, VoucherHoldLapsed, VoucherRedeemed, VoucherRevoked, VoucherLapsed],
  row: VoucherHistoryRow,
  query: z.object({ voucherId: RecordId.optional(), memberId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  keyOf: (event) => event.payload.voucherId,
  apply: (row, event) => {
    const now = row ?? { voucherId: event.payload.voucherId, memberId: event.payload.memberId, steps: [] };
    const at = event.eventTime;
    const step = ((): VoucherStep => {
      switch (event.kind) {
        case 'voucher issued':
          return { kind: 'issued', at };
        case 'voucher viewed':
          return { kind: 'viewed', at };
        case 'voucher revised':
          return { kind: 'revised', at };
        case 'voucher held':
          return { kind: 'held', at, outletId: event.outletId, stationId: event.payload.stationId, draftId: event.payload.draftId };
        case 'voucher released':
          return { kind: 'released', at, stationId: event.payload.stationId, draftId: event.payload.draftId, reason: event.payload.reason };
        case 'voucher hold lapsed':
          return { kind: 'hold lapsed', at, stationId: event.payload.stationId, draftId: event.payload.draftId };
        case 'voucher redeemed': {
          const { atPayment } = event.payload;
          return { kind: 'redeemed', at, outletId: event.outletId, stationId: event.payload.stationId, receiptNumber: atPayment?.receiptNumber ?? null, discountSen: atPayment?.discountSen ?? null, again: atPayment?.again ?? false };
        }
        case 'voucher revoked':
          return { kind: 'revoked', at, reason: event.payload.reason };
        case 'voucher lapsed':
          return { kind: 'lapsed', at };
      }
    })();
    return { ...now, steps: [...now.steps, step] };
  },
});

/**
 * Every voucher ever given of each offer, by id, whatever its status: what a
 * republish reads to move the unused ones to the new revision.
 */
export const offerVouchers = defineProjection({
  name: 'offer-vouchers',
  staffReads: { 'operations-manager': 'all' },
  intent: "The vouchers given of each offer: what a republish moves to the offer's new revision.",
  consumes: [VoucherIssued],
  row: z.object({ offerId: RecordId, voucherIds: z.array(RecordId) }),
  query: z.object({ offerId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  keyOf: (event) => event.payload.offer.offerId,
  apply: (row, event) => ({ offerId: event.payload.offer.offerId, voucherIds: [...(row?.voucherIds ?? []), event.payload.voucherId] }),
});

export const IdentificationRow = z.object({
  identificationId: RecordId,
  memberId: RecordId,
  outletId: OutletId,
  stationId: StationId.nullable().default(null),
  staffId: StaffId.nullable().default(null),
  at: Instant,
  /** The outlet's business day it counts toward, in the outlet's market's zone; null on rows kept before it was shown. */
  businessDay: BusinessDay.nullable().default(null),
  /** The kiosk's draft the scan was for, which binds it to that kiosk and draft; null at a cashier station and on rows kept before it was shown. */
  draftId: RecordId.nullable().default(null),
  voucherId: RecordId.nullable(),
});
export type IdentificationRow = z.infer<typeof IdentificationRow>;

export const identifications = defineProjection({
  name: 'identifications',
  trading: 'all',
  /** An outlet manager reads the identifications of their outlets only (staff-roles R7). */
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "Each scan of a member QR at a cashier station, by whom, on which business day of the outlet, and the voucher redeemed after it, if any: one voucher per visit.",
  consumes: [MemberIdentified, VoucherRedeemed],
  row: IdentificationRow,
  query: z.object({ identificationId: RecordId.optional(), memberId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  order: 'descending',
  keyOf: (event) => event.payload.identificationId,
  apply: (row, event) => {
    switch (event.kind) {
      case 'member identified':
        return {
          identificationId: event.payload.identificationId,
          memberId: event.payload.memberId,
          outletId: event.outletId,
          stationId: event.payload.stationId,
          staffId: event.actor.kind === 'staff' ? event.actor.staffId : null,
          at: event.eventTime,
          businessDay: event.businessDay,
          draftId: event.payload.draftId,
          voucherId: null,
        };
      case 'voucher redeemed':
        if (row === undefined) throw new Error(`identifications: '${event.kind}' after ${event.payload.identificationId}, never identified`);
        return { ...row, voucherId: event.payload.voucherId };
    }
  },
});

export const lapseCalendar = defineProjection({
  name: 'lapse-calendar',
  staffReads: { 'operations-manager': 'all' },
  intent: "The vouchers whose last day is each date (as given, or as revised since), as the decider wrote it in the group's market: what lapse vouchers reads.",
  consumes: [VoucherIssued, VoucherRevised],
  row: z.object({ date: CalendarDate, voucherIds: z.array(RecordId) }),
  query: z.object({ date: CalendarDate.optional(), limit: z.number().int().min(1).max(500).default(100), after: CalendarDate.optional() }),
  // expiresAt is written at the market's offset (decider validityOf), so its
  // written date is the last day there: no market needed, and a replay keys it the same.
  keyOf: (event) => (event.payload.expiresAt === null ? null : writtenDateOf(event.payload.expiresAt)),
  apply: (row, event) => {
    // A revised voucher is listed at its new last day too; the old day's lapse reads its new last day and passes it by.
    const date = CalendarDate.parse(writtenDateOf(event.payload.expiresAt ?? event.eventTime));
    const voucherIds = row?.voucherIds ?? [];
    return { date, voucherIds: voucherIds.includes(event.payload.voucherId) ? voucherIds : [...voucherIds, event.payload.voucherId] };
  },
});

export const CampaignResultsRow = z.object({
  campaignId: RecordId,
  issued: z.number().int().min(0),
  withheld: z.partialRecord(WithheldReason, z.number().int().min(0)),
  viewed: z.number().int().min(0),
  redeemed: z.number().int().min(0),
  revoked: z.number().int().min(0),
  lapsedUnused: z.number().int().min(0),
  faceSenIssued: z.number().int().min(0),
  faceSenRedeemed: z.number().int().min(0),
  minutesToRedeem: z.number().min(0),
  treated: z.number().int().min(0).default(0),
  holdout: z.number().int().min(0).default(0),
  treatedVisited: z.number().int().min(0).default(0),
  holdoutVisited: z.number().int().min(0).default(0),
  /** Voucher station presses, and how many were claimed: a draw nobody scanned is a press that gave nothing. */
  drawn: z.number().int().min(0).default(0),
  claimed: z.number().int().min(0).default(0),
  /** Vouchers taken through a link that carried a utm medium (qr, link, print, station), per medium; empty for vouchers folded before it was kept. */
  issuedByMedium: z.partialRecord(UtmMedium, z.number().int().min(0)).default({}),
  /** Vouchers taken through a link, per source tag of the link: the campaign's own, or a placement's; empty for vouchers folded before it was kept. */
  issuedBySource: z.record(SourceTag, z.number().int().min(0)).default({}),
  /** Members who joined through a link of the campaign, per source tag of the link: the campaign's own, or a placement's; empty for joins folded before it was kept. */
  joinedBySource: z.record(SourceTag, z.number().int().min(0)).default({}),
  /** Vouchers used, per source tag of the link they were taken through; a use recorded before the tag was kept counts in `redeemed` only. */
  redeemedBySource: z.record(SourceTag, z.number().int().min(0)).default({}),
  /** Vouchers issued per offer: how a random-one campaign's draw fell. */
  issuedByOffer: z.record(RecordId, z.number().int().min(0)).default({}),
  /** Vouchers used per offer, so a gram or item voucher counts what it gave; uses recorded before the offer was named count in `redeemed` only. */
  redeemedByOffer: z.record(RecordId, z.number().int().min(0)).default({}),
  /** Face value issued per offer, in minor units as faceSenIssued (0 for a gram or item voucher); empty for vouchers folded before it was kept. */
  faceSenIssuedByOffer: z.record(RecordId, z.number().int().min(0)).default({}),
  /** Face value redeemed per offer, in minor units as faceSenRedeemed; a use recorded before the offer was named counts in faceSenRedeemed only. */
  faceSenRedeemedByOffer: z.record(RecordId, z.number().int().min(0)).default({}),
  /**
   * Uses counted by minutes from issue to use, in the fixed buckets of
   * REDEEM_MINUTE_BOUNDS (keyed by a bound, or REDEEMED_LATER): the median is
   * read from them (medianRedeemBound), so it is bucketed, never exact. Empty
   * for uses folded before it was kept.
   */
  redeemedWithinMinutes: z.record(z.string(), z.number().int().min(0)).default({}),
});
export type CampaignResultsRow = z.infer<typeof CampaignResultsRow>;

export const campaignResults = defineProjection({
  name: 'campaign-results',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Per campaign, from the voucher life events: issued, withheld by reason, viewed, redeemed, revoked, lapsed unused, face value issued and redeemed, and the minutes from issue to redemption summed.',
  consumes: [MemberJoined, VoucherIssued, VoucherRevised, VoucherWithheld, VoucherViewed, VoucherRedeemed, VoucherRevoked, VoucherLapsed, VisitAttributed, DrawMade, DrawClaimed],
  row: CampaignResultsRow,
  query: z.object({ campaignId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  order: 'descending',
  // A join that names no campaign (a plain poster, and every join before the campaign was kept) counts for none.
  keyOf: (event) => event.payload.campaignId ?? null,
  apply: (row, event) => {
    const base = row ?? {
      campaignId: RecordId.parse(event.payload.campaignId),
      issued: 0,
      withheld: {},
      viewed: 0,
      redeemed: 0,
      revoked: 0,
      lapsedUnused: 0,
      faceSenIssued: 0,
      faceSenRedeemed: 0,
      minutesToRedeem: 0,
      treated: 0,
      holdout: 0,
      treatedVisited: 0,
      holdoutVisited: 0,
      drawn: 0,
      claimed: 0,
      issuedByMedium: {},
      issuedBySource: {},
      joinedBySource: {},
      redeemedBySource: {},
      issuedByOffer: {},
      redeemedByOffer: {},
      faceSenIssuedByOffer: {},
      faceSenRedeemedByOffer: {},
      redeemedWithinMinutes: {},
    };
    const plusOne = (counts: Record<string, number>, tag: string) => ({ ...counts, [tag]: (counts[tag] ?? 0) + 1 });
    switch (event.kind) {
      case 'member joined':
        return { ...base, joinedBySource: plusOne(base.joinedBySource, event.payload.source) };
      case 'voucher issued': {
        const { offerId } = event.payload.offer;
        const faceSen = faceSenOf(event.payload.terms);
        const { why } = event.payload;
        const medium = why.kind === 'entered' ? why.utm?.medium : undefined;
        return {
          ...base,
          issued: base.issued + 1,
          issuedByMedium: medium === undefined ? base.issuedByMedium : { ...base.issuedByMedium, [medium]: (base.issuedByMedium[medium] ?? 0) + 1 },
          issuedBySource: why.kind === 'entered' ? plusOne(base.issuedBySource, why.source) : base.issuedBySource,
          faceSenIssued: base.faceSenIssued + faceSen,
          faceSenIssuedByOffer: { ...base.faceSenIssuedByOffer, [offerId]: (base.faceSenIssuedByOffer[offerId] ?? 0) + faceSen },
          treated: base.treated + (event.payload.why.kind === 'audience' ? 1 : 0),
          issuedByOffer: { ...base.issuedByOffer, [offerId]: (base.issuedByOffer[offerId] ?? 0) + 1 },
        };
      }
      case 'voucher revised': {
        // Face value issued is what the vouchers given are worth now: one that follows a new revision counts at its new face; one used counted at the face it was used at.
        const { offerId } = event.payload.offer;
        const change = faceSenOf(event.payload.terms) - event.payload.faceSenBefore;
        return {
          ...base,
          faceSenIssued: Math.max(0, base.faceSenIssued + change),
          faceSenIssuedByOffer: { ...base.faceSenIssuedByOffer, [offerId]: Math.max(0, (base.faceSenIssuedByOffer[offerId] ?? 0) + change) },
        };
      }
      case 'draw made':
        return { ...base, drawn: base.drawn + 1 };
      case 'draw claimed':
        return { ...base, claimed: base.claimed + 1 };
      case 'voucher withheld':
        return {
          ...base,
          withheld: { ...base.withheld, [event.payload.reason]: (base.withheld[event.payload.reason] ?? 0) + 1 },
          holdout: base.holdout + (event.payload.reason === 'holdout' ? 1 : 0),
        };
      case 'visit attributed':
        return event.payload.arm === 'treated' ? { ...base, treatedVisited: base.treatedVisited + 1 } : { ...base, holdoutVisited: base.holdoutVisited + 1 };
      case 'voucher viewed':
        return { ...base, viewed: base.viewed + 1 };
      case 'voucher redeemed': {
        if (againAtPayment(event.payload)) return base;
        const { offer, source } = event.payload;
        const redeemedByOffer = offer === null ? base.redeemedByOffer : { ...base.redeemedByOffer, [offer.offerId]: (base.redeemedByOffer[offer.offerId] ?? 0) + 1 };
        const faceSenRedeemedByOffer = offer === null ? base.faceSenRedeemedByOffer : { ...base.faceSenRedeemedByOffer, [offer.offerId]: (base.faceSenRedeemedByOffer[offer.offerId] ?? 0) + event.payload.faceSen };
        const minutes = minutesBetween(event.payload.issuedAt, event.eventTime);
        const bucket = redeemBucketOf(minutes);
        return {
          ...base,
          redeemed: base.redeemed + 1,
          redeemedByOffer,
          redeemedBySource: source === undefined ? base.redeemedBySource : plusOne(base.redeemedBySource, source),
          faceSenRedeemed: base.faceSenRedeemed + event.payload.faceSen,
          faceSenRedeemedByOffer,
          minutesToRedeem: base.minutesToRedeem + minutes,
          redeemedWithinMinutes: { ...base.redeemedWithinMinutes, [bucket]: (base.redeemedWithinMinutes[bucket] ?? 0) + 1 },
        };
      }
      case 'voucher revoked':
        return { ...base, revoked: base.revoked + 1 };
      case 'voucher lapsed':
        return { ...base, lapsedUnused: base.lapsedUnused + 1 };
    }
  },
});

export const SegmentRow = z.object({ segmentId: RecordId, name: SegmentName, revision: z.number().int().min(1), rule: SegmentRule, definedAt: Instant });
export type SegmentRow = z.infer<typeof SegmentRow>;

export const segments = defineProjection({
  name: 'segments',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Each segment at its current revision: its name and rule.',
  consumes: [SegmentDefined],
  row: SegmentRow,
  query: z.object({ segmentId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  keyOf: (event) => event.payload.segmentId,
  apply: (_row, event) => ({ ...event.payload, definedAt: event.eventTime }),
});

export const CampaignRunRow = z.object({
  runId: RecordId,
  campaignId: RecordId,
  segmentId: RecordId,
  revision: z.number().int().min(1),
  rule: SegmentRule,
  startedAt: Instant,
  after: RecordId.nullable(),
  finishedAt: Instant.nullable(),
});
export type CampaignRunRow = z.infer<typeof CampaignRunRow>;

export const campaignRuns = defineProjection({
  name: 'campaign-runs',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Each run of a campaign to its segment: the rule it used, how far it got, when it finished.',
  consumes: [CampaignRunStarted, CampaignRunAdvanced, CampaignRunFinished],
  row: CampaignRunRow,
  query: z.object({ runId: RecordId.optional(), campaignId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  order: 'descending',
  keyOf: (event) => event.payload.runId,
  apply: (row, event) => {
    if (event.kind === 'campaign run started') return { ...event.payload, startedAt: event.eventTime, after: null, finishedAt: null };
    if (row === undefined) throw new Error(`campaign-runs: '${event.kind}' for ${event.payload.runId}, never started`);
    switch (event.kind) {
      case 'campaign run advanced':
        return { ...row, after: event.payload.after };
      case 'campaign run finished':
        return { ...row, finishedAt: event.eventTime };
    }
  },
});

const Arm = z.object({ arm: z.enum(['treated', 'holdout']), at: Instant, visited: z.boolean() });

export const MemberActivityRow = z.object({
  memberId: RecordId,
  joinedAt: Instant,
  visitDays: z.array(CalendarDate),
  lastVisitAt: Instant.nullable(),
  visitsByOutlet: z.record(OutletId, z.number().int().min(0)),
  visitsByHour: z.array(z.number().int().min(0)).length(24),
  visitsByWeekday: z.array(z.number().int().min(0)).length(7),
  issued: z.number().int().min(0),
  redeemed: z.number().int().min(0),
  arms: z.record(RecordId, Arm),
  erased: z.boolean(),
});
export type MemberActivityRow = z.infer<typeof MemberActivityRow>;

const quiet = (memberId: RecordId, joinedAt: Instant): MemberActivityRow => ({
  memberId,
  joinedAt,
  visitDays: [],
  lastVisitAt: null,
  visitsByOutlet: {},
  visitsByHour: Array.from({ length: 24 }, () => 0),
  visitsByWeekday: Array.from({ length: 7 }, () => 0),
  issued: 0,
  redeemed: 0,
  arms: {},
  erased: false,
});

export const memberActivity = defineProjection({
  name: 'member-activity',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each member's visits (one per business day, at an outlet), when and where, vouchers issued and redeemed, and the campaign arms they are in: what segments and personalisation read. Bills join as another visit source. Erasure clears it.",
  consumes: [MemberJoined, MemberIdentified, VoucherIssued, VoucherWithheld, VoucherRedeemed, VisitAttributed, MemberErased],
  row: MemberActivityRow,
  query: z.object({ memberId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  keyOf: (event) => event.payload.memberId,
  apply: (row, event) => {
    if (event.kind === 'member joined') return quiet(event.payload.memberId, event.eventTime);
    if (row === undefined) throw new Error(`member-activity: '${event.kind}' for ${event.payload.memberId}, who never joined`);
    if (row.erased) return row;
    switch (event.kind) {
      case 'member identified': {
        const day = CalendarDate.parse(event.businessDay.date);
        const visitDays = withVisitDay(row.visitDays, day);
        if (visitDays === null) return { ...row, lastVisitAt: event.eventTime };
        // The business day stamps the market's zone: every existing event reads Asia/Kuala_Lumpur, so MY.
        const clock = wallClockAt(event.eventTime, marketOfTimezone(event.businessDay.timezone).utcOffsetMinutes);
        return {
          ...row,
          visitDays,
          lastVisitAt: event.eventTime,
          visitsByOutlet: { ...row.visitsByOutlet, [event.outletId]: (row.visitsByOutlet[event.outletId] ?? 0) + 1 },
          visitsByHour: row.visitsByHour.map((n, hour) => (hour === Math.floor(clock.minutes / 60) ? n + 1 : n)),
          visitsByWeekday: row.visitsByWeekday.map((n, day) => (day === clock.weekday - 1 ? n + 1 : n)),
        };
      }
      case 'voucher issued': {
        const { why, campaignId } = event.payload;
        const arms = why.kind === 'audience' ? { ...row.arms, [campaignId]: { arm: 'treated' as const, at: event.eventTime, visited: false } } : row.arms;
        return { ...row, issued: row.issued + 1, arms };
      }
      case 'voucher withheld':
        return event.payload.reason === 'holdout' ? { ...row, arms: { ...row.arms, [event.payload.campaignId]: { arm: 'holdout' as const, at: event.eventTime, visited: false } } } : row;
      case 'voucher redeemed':
        return againAtPayment(event.payload) ? row : { ...row, redeemed: row.redeemed + 1 };
      case 'visit attributed': {
        const arm = row.arms[event.payload.campaignId];
        return arm === undefined ? row : { ...row, arms: { ...row.arms, [event.payload.campaignId]: { ...arm, visited: true } } };
      }
      case 'member erased':
        return { ...quiet(row.memberId, row.joinedAt), erased: true };
    }
  },
});

export function inviteCodeOf(memberId: string): InviteCode {
  const bytes = sha256(utf8ToBytes(`invite:${memberId}`));
  return InviteCode.parse(Array.from(bytes.slice(0, 8), (byte) => CROCKFORD.charAt(byte % 32)).join(''));
}

export const InviteRow = z.object({
  memberId: RecordId,
  inviteCode: InviteCode,
  friendsJoined: z.number().int().min(0),
  friendsQualified: z.number().int().min(0),
  rewards: z.number().int().min(0),
});
export type InviteRow = z.infer<typeof InviteRow>;

export const invites = defineProjection({
  name: 'invites',
  staffReads: { 'operations-manager': 'all' },
  intent: "A member's invite code, the friends who joined through it, those who redeemed a first voucher, and the referral vouchers it earned.",
  consumes: [MemberJoined, MemberReferred, ReferralQualified, VoucherIssued],
  row: InviteRow,
  query: z.object({ memberId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  memberField: 'memberId',
  keyOf: (event) => {
    switch (event.kind) {
      case 'member joined':
        return event.payload.memberId;
      case 'member referred':
      case 'referral qualified':
        return event.payload.inviterId;
      case 'voucher issued':
        return event.payload.why.kind === 'referral' ? event.payload.memberId : null;
    }
  },
  apply: (row, event) => {
    if (event.kind === 'member joined') return { memberId: event.payload.memberId, inviteCode: inviteCodeOf(event.payload.memberId), friendsJoined: 0, friendsQualified: 0, rewards: 0 };
    if (row === undefined) throw new Error(`invites: '${event.kind}' for a member who never joined`);
    switch (event.kind) {
      case 'member referred':
        return { ...row, friendsJoined: row.friendsJoined + 1 };
      case 'referral qualified':
        return { ...row, friendsQualified: row.friendsQualified + 1 };
      case 'voucher issued':
        return { ...row, rewards: row.rewards + 1 };
    }
  },
});

export const inviteCodes = defineProjection({
  name: 'invite-codes',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Which member an invite code names: what join reads to link a friend to the inviter.',
  consumes: [MemberJoined],
  row: z.object({ inviteCode: InviteCode, memberId: RecordId }),
  query: z.object({ inviteCode: InviteCode.optional(), limit: z.number().int().min(1).max(500).default(100), after: InviteCode.optional() }),
  keyOf: (event) => inviteCodeOf(event.payload.memberId),
  apply: (row, event) => row ?? { inviteCode: inviteCodeOf(event.payload.memberId), memberId: event.payload.memberId },
});

export const VoucherStationRow = z.object({ stationId: StationId, campaignId: RecordId, setAt: Instant });
export type VoucherStationRow = z.infer<typeof VoucherStationRow>;

export const voucherStations = defineProjection({
  name: 'voucher-stations',
  staffReads: { 'operations-manager': 'all' },
  intent: 'The campaign each voucher station draws from. A voucher station reads its own row.',
  consumes: [VoucherStationSet],
  row: VoucherStationRow,
  query: z.object({ stationId: StationId.optional(), campaignId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: StationId.optional() }),
  stationField: 'stationId',
  keyOf: (event) => event.payload.stationId,
  apply: (_row, event) => ({ ...event.payload, setAt: event.eventTime }),
});

export const DrawRow = z.object({
  drawId: RecordId,
  campaignId: RecordId,
  stationId: StationId,
  outletId: OutletId,
  offerIds: z.array(RecordId).min(1),
  drawnAt: Instant,
  claimedBy: RecordId.nullable(),
  claimedAt: Instant.nullable(),
});
export type DrawRow = z.infer<typeof DrawRow>;

export const draws = defineProjection({
  name: 'draws',
  /** An outlet manager reads the draws of their outlets only (staff-roles R7). */
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  trading: 'all',
  intent: "Each press of a voucher station: the offers drawn, where, and the member who claimed it, if anyone has. A test outlet's draws too, since claiming one reads its row; campaign results count live draws only.",
  consumes: [DrawMade, DrawClaimed],
  row: DrawRow,
  query: z.object({ drawId: RecordId.optional(), campaignId: RecordId.optional(), stationId: StationId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  order: 'descending',
  keyOf: (event) => event.payload.drawId,
  apply: (row, event) => {
    switch (event.kind) {
      case 'draw made': {
        const { drawId, campaignId, stationId, offerIds } = event.payload;
        return { drawId, campaignId, stationId, outletId: event.outletId, offerIds, drawnAt: event.eventTime, claimedBy: null, claimedAt: null };
      }
      case 'draw claimed':
        if (row === undefined) throw new Error(`draws: '${event.kind}' for ${event.payload.drawId}, never drawn`);
        return { ...row, claimedBy: event.payload.memberId, claimedAt: event.eventTime };
    }
  },
});

/** `scanned` counts the range's cards scanned at least once (R-018): the top of the funnel, scanned then claimed then redeemed. */
export const CardRangeRow = z.object({
  from: z.number().int(),
  to: z.number().int(),
  offerId: RecordId,
  label: CardLabel.nullable(),
  scanned: z.number().int().min(0).default(0),
  claimed: z.number().int().min(0),
  redeemed: z.number().int().min(0),
  voided: z.number().int().min(0),
});

/**
 * A card's own timeline: first and last scan (scans a minute apart or more),
 * the first code asked for with it, the claim. Scan to code asked for is
 * where a diner gives up; many scans of one card show a photo of it shared.
 */
export const CardRow = z.object({
  serial: z.number().int(),
  scans: z.number().int().min(0).default(0),
  firstScannedAt: Instant.nullable().default(null),
  lastScannedAt: Instant.nullable().default(null),
  codeRequestedAt: Instant.nullable().default(null),
  claimedBy: RecordId.nullable(),
  claimedAt: Instant.nullable(),
  voidedAt: Instant.nullable(),
});
export type CardRow = z.infer<typeof CardRow>;

/** A cash voucher card, known by its serial only. */
export const CashCardRow = z.object({ serial: z.number().int(), voidedAt: Instant.nullable() });
export type CashCardRow = z.infer<typeof CashCardRow>;

export const PrintRunRow = z.object({
  printRunId: RecordId,
  campaignId: RecordId,
  prefix: SerialPrefix,
  digits: z.number().int(),
  ranges: z.array(CardRangeRow),
  /** Every claim card by its code: what a scan looks up. None on a cash voucher run. */
  cards: z.record(CardCode, CardRow),
  kind: PrintRunKind,
  /** A cash voucher run's first and last day its cards work, both inclusive; null on a claim card run. */
  firstDay: CalendarDate.nullable(),
  lastDay: CalendarDate.nullable(),
  /** The order types a cash voucher run's cards work for; null on a claim card run. */
  orderTypes: OrderTypes.nullable(),
  /** Every cash voucher card by its serial, in order. The row holds no code and no key of one: a card is found from its code through the store's index. */
  cashCards: z.array(CashCardRow),
  /** The cash voucher cards a station's draft holds now, by serial, in order. */
  heldSerials: z.array(z.number().int()).default([]),
  /** Redemptions of a cash voucher card after its first: a card spent more than once (both orders held it; see `card redeemed`), for a manager to look into. */
  redeemedAgain: z.number().int().min(0).default(0),
  madeAt: Instant,
});
export type PrintRunRow = z.infer<typeof PrintRunRow>;

/** The card of a serial, with its code. */
const cardOf = (row: PrintRunRow, serial: number) => Object.entries(row.cards).find(([, card]) => card.serial === serial);

const inRange = (serial: number) => (range: { readonly from: number; readonly to: number }) => serial >= range.from && serial <= range.to;

export const printRuns = defineProjection({
  name: 'print-runs',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Each print run of cards: its kind, its serial format, its ranges with how many cards were scanned, claimed, redeemed and voided; for claim cards, every card by its code with when it was scanned, when a code was asked for with it, and who claimed it; for cash voucher cards, the days they work, the order types they work for, and every card by its serial, with no code.',
  consumes: [CardsPrinted, CardsVoided, CardScanned, SignUpCodeRequested, CardClaimed, VoucherRedeemed, CardHeld, CardReleased, CardHoldLapsed, CardRedeemed],
  row: PrintRunRow,
  query: z.object({ printRunId: RecordId.optional(), campaignId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  order: 'descending',
  keyOf: (event) => (event.kind === 'voucher redeemed' || event.kind === 'sign-up code requested' ? (event.payload.card?.printRunId ?? null) : event.payload.printRunId),
  apply: (row, event) => {
    if (event.kind === 'cards printed') {
      const { printRunId, campaignId, prefix, digits, ranges, cards, kind, firstDay, lastDay, orderTypes, cashCards } = event.payload;
      return {
        printRunId,
        campaignId,
        prefix,
        digits,
        ranges: ranges.map((range) => ({ ...range, scanned: 0, claimed: 0, redeemed: 0, voided: 0 })),
        cards: Object.fromEntries(cards.map((card) => [card.code, { serial: card.serial, scans: 0, firstScannedAt: null, lastScannedAt: null, codeRequestedAt: null, claimedBy: null, claimedAt: null, voidedAt: null }])),
        kind,
        firstDay,
        lastDay,
        orderTypes,
        cashCards: cashCards.map((card) => ({ serial: card.serial, voidedAt: null })),
        heldSerials: [],
        redeemedAgain: 0,
        madeAt: event.eventTime,
      };
    }
    if (row === undefined) throw new Error(`print-runs: '${event.kind}' for a print run never made`);
    switch (event.kind) {
      case 'cards voided': {
        const { firstSerial, lastSerial } = event.payload;
        const voiding = Object.entries(row.cards).filter(([, card]) => card.voidedAt === null && card.claimedBy === null && card.serial >= firstSerial && card.serial <= lastSerial);
        const inVoid = (card: CashCardRow) => card.voidedAt === null && card.serial >= firstSerial && card.serial <= lastSerial;
        const voided = new Set([...voiding.map(([, card]) => card.serial), ...row.cashCards.filter(inVoid).map((card) => card.serial)]);
        return {
          ...row,
          cashCards: row.cashCards.map((card) => (inVoid(card) ? { ...card, voidedAt: event.eventTime } : card)),
          ranges: row.ranges.map((range) => ({ ...range, voided: range.voided + [...voided].filter((serial) => serial >= range.from && serial <= range.to).length })),
          cards: { ...row.cards, ...Object.fromEntries(voiding.map(([code, card]) => [code, { ...card, voidedAt: event.eventTime }])) },
        };
      }
      case 'card scanned': {
        const scanned = cardOf(row, event.payload.serial);
        if (scanned === undefined) return row;
        const [code, card] = scanned;
        return {
          ...row,
          ranges: card.scans > 0 ? row.ranges : row.ranges.map((range) => (inRange(card.serial)(range) ? { ...range, scanned: range.scanned + 1 } : range)),
          cards: { ...row.cards, [code]: { ...card, scans: card.scans + 1, firstScannedAt: card.firstScannedAt ?? event.eventTime, lastScannedAt: event.eventTime } },
        };
      }
      case 'sign-up code requested': {
        const asked = cardOf(row, event.payload.card?.serial ?? -1);
        if (asked === undefined || asked[1].codeRequestedAt !== null) return row;
        return { ...row, cards: { ...row.cards, [asked[0]]: { ...asked[1], codeRequestedAt: event.eventTime } } };
      }
      case 'card claimed': {
        const { serial, memberId } = event.payload;
        const claimed = cardOf(row, serial);
        return {
          ...row,
          ranges: row.ranges.map((range) => (inRange(serial)(range) ? { ...range, claimed: range.claimed + 1 } : range)),
          cards: claimed === undefined ? row.cards : { ...row.cards, [claimed[0]]: { ...claimed[1], claimedBy: memberId, claimedAt: event.eventTime } },
        };
      }
      case 'voucher redeemed': {
        // A claim card's voucher used a second time on a kiosk bill (`again`) was counted at its first use.
        if (againAtPayment(event.payload)) return row;
        const serial = event.payload.card?.serial ?? -1;
        return { ...row, ranges: row.ranges.map((range) => (inRange(serial)(range) ? { ...range, redeemed: range.redeemed + 1 } : range)) };
      }
      case 'card held':
        return { ...row, heldSerials: [...row.heldSerials.filter((serial) => serial !== event.payload.serial), event.payload.serial].sort((a, b) => a - b) };
      case 'card released':
      case 'card hold lapsed':
        // Only the draft that holds a card releases it or lapses, so the card is no longer held.
        return { ...row, heldSerials: row.heldSerials.filter((serial) => serial !== event.payload.serial) };
      case 'card redeemed': {
        const { serial, again } = event.payload;
        const heldSerials = row.heldSerials.filter((held) => held !== serial);
        if (again) return { ...row, heldSerials, redeemedAgain: row.redeemedAgain + 1 };
        return { ...row, heldSerials, ranges: row.ranges.map((range) => (inRange(serial)(range) ? { ...range, redeemed: range.redeemed + 1 } : range)) };
      }
    }
  },
});

export const MembershipRow = z.object({
  memberId: RecordId,
  /** Null for a member who joined before member numbers were given. */
  memberNumber: MemberNumber.nullable(),
  joinedAt: Instant,
  cashbackSen: z.number().int().min(0),
  spendSen: z.number().int().min(0),
  tier: z.object({ tierId: RecordId, revision: ProgrammeRevision }).nullable(),
});
export type MembershipRow = z.infer<typeof MembershipRow>;

/**
 * A member's own standing, which their page reads: the member number under
 * their QR, the cashback they hold and the spend toward their tier. A member
 * earns by collecting a kiosk bill's rewards with its code (journey
 * crm.cashback-claim). The held cap, lots and their lapse, and taking back a
 * refunded bill's cashback are the ledger's, not built yet.
 */
export const membership = defineProjection({
  name: 'membership',
  staffReads: { 'operations-manager': 'all' },
  intent: "A member's number, the cashback they hold, and the spend and tier last recorded.",
  consumes: [MemberJoined, MemberNumbered, BillRewardsCollected, CashbackEarned],
  row: MembershipRow,
  query: z.object({ memberId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  memberField: 'memberId',
  keyOf: (event) => event.payload.memberId,
  apply: (row, event) => {
    if (event.kind === 'member joined') return { memberId: event.payload.memberId, memberNumber: event.payload.memberNumber ?? null, joinedAt: event.eventTime, cashbackSen: 0, spendSen: 0, tier: null };
    if (row === undefined) throw new Error(`membership: '${event.kind}' for a member who never joined`);
    switch (event.kind) {
      case 'member numbered':
        return { ...row, memberNumber: event.payload.memberNumber };
      case 'bill rewards collected':
        return event.payload.test ? row : { ...row, spendSen: row.spendSen + event.payload.paidSen, tier: event.payload.tier };
      case 'cashback earned':
        return { ...row, cashbackSen: row.cashbackSen + event.payload.cashbackSen };
    }
  },
});

/** The key of a cash voucher card's row: its print run and its serial. */
export const cardKeyOf = (card: { readonly printRunId: string; readonly serial: number }): string => `${card.printRunId}:${String(card.serial)}`;

/** A use after the first of a card or a voucher, by a draft that had held it: the draft, its receipt, the discount and when. */
const UsedAgain = z.object({ draftId: RecordId, receiptNumber: ReceiptNumber, discountSen: z.number().int(), at: Instant });

/**
 * What the lapse rule reads off a standing hold, on a member's voucher and a cash voucher card alike: the window it was
 * taken under, its business day, the kiosk's last keep-alive and the payment that pinned it. The rule (`lapse voucher
 * holds`, and the takeover in `hold voucher` and `hold card`): the hold lapses once the time since `heldAt` or
 * `keptAt`, whichever is later, passes `holdSeconds`, unless `pinnedAt` is set; any hold, pinned or not, lapses
 * once its `businessDay` has ended (the decider's `holdEnded`).
 */
const HoldLife = {
  /** How long the hold stands after the kiosk goes quiet: the group's `voucherHoldSeconds` when it was taken. */
  holdSeconds: z.number().int().min(1),
  /** The business day the hold was taken on: the hold lapses once it has ended, pinned or not. */
  businessDay: CalendarDate,
  /** The kiosk's last `keep draft holds` for this hold; null until its first. */
  keptAt: Instant.nullable(),
  /** When a payment attempt opened (a keep with `paying`): pinned until redeem, give back or the end of its business day; null while not paying. */
  pinnedAt: Instant.nullable(),
};

/** A standing hold kept alive by `draft holds kept`: the newest keep, and the first paying one pins it for good. */
const keptBy = <H extends { readonly keptAt: Instant | null; readonly pinnedAt: Instant | null }>(hold: H, event: { readonly eventTime: Instant; readonly payload: { readonly paying: boolean } }): H => ({
  ...hold,
  keptAt: event.eventTime,
  pinnedAt: hold.pinnedAt ?? (event.payload.paying ? event.eventTime : null),
});

export const CardStateRow = z.object({
  printRunId: RecordId,
  serial: z.number().int(),
  /** The draft that holds the card now, where and since when, with the offer and face value the hold fixed for its order; null when no draft does. */
  hold: z.object({ draftId: RecordId, stationId: StationId, outletId: OutletId, heldAt: Instant, offer: OfferRef, faceSen: z.number().int(), ...HoldLife }).nullable(),
  /**
   * The drafts whose hold ended with no word from them, newest last: it lapsed, or a late redeem of an earlier draft
   * took the card from under it. Such a draft may still have given its customer the discount, so its redeem counts.
   */
  lapsed: z.array(z.object({ draftId: RecordId, offer: OfferRef, faceSen: z.number().int() })).default([]),
  /** Redemptions after the first, each by a draft that had held the card: the card was spent more than once, for a manager to see. */
  again: z.array(UsedAgain).default([]),
  /** The confirmed order that used the card up, for good; null while it is unused. */
  redeemed: z.object({ draftId: RecordId, stationId: StationId, outletId: OutletId, businessDay: CalendarDate, receiptNumber: ReceiptNumber, discountSen: z.number().int(), at: Instant }).nullable(),
});
export type CardStateRow = z.infer<typeof CardStateRow>;

/**
 * One step of a cash voucher card's life at the stations, as the given vouchers list's history shows it: held by an
 * order and let go (with why) or its hold lapsed, and used (the receipt and the discount; `again` for a second use).
 * Printing and voiding are its print run's (`print-runs`), by range.
 */
export const CardStep = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('held'), at: Instant, outletId: OutletId, stationId: StationId, draftId: RecordId }),
  z.object({ kind: z.literal('released'), at: Instant, stationId: StationId, draftId: RecordId, reason: CardReleaseReason }),
  z.object({ kind: z.literal('hold lapsed'), at: Instant, stationId: StationId, draftId: RecordId }),
  z.object({ kind: z.literal('redeemed'), at: Instant, outletId: OutletId, stationId: StationId, receiptNumber: ReceiptNumber, discountSen: z.number().int().min(0), again: z.boolean() }),
]);
export type CardStep = z.infer<typeof CardStep>;

export const CardHistoryRow = z.object({ printRunId: RecordId, serial: z.number().int(), steps: z.array(CardStep) });
export type CardHistoryRow = z.infer<typeof CardHistoryRow>;

/**
 * Each cash voucher card's life at the stations, step by step, by print run and serial: what a manager opens from the
 * given vouchers list. Never its code. A card no station has scanned has no row.
 */
export const cardHistory = defineProjection({
  name: 'card-history',
  trading: 'all',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each cash voucher card's life at the stations, step by step: held by an order and let go or lapsed, used (the receipt and the discount). By print run and serial, never its code.",
  consumes: [CardHeld, CardReleased, CardHoldLapsed, CardRedeemed],
  row: CardHistoryRow,
  query: z.object({ printRunId: RecordId.optional(), serial: z.number().int().optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => cardKeyOf(event.payload),
  apply: (row, event) => {
    const now = row ?? { printRunId: event.payload.printRunId, serial: event.payload.serial, steps: [] };
    const at = event.eventTime;
    const { stationId, draftId } = event.payload;
    const step = ((): CardStep => {
      switch (event.kind) {
        case 'card held':
          return { kind: 'held', at, outletId: event.outletId, stationId, draftId };
        case 'card released':
          return { kind: 'released', at, stationId, draftId, reason: event.payload.reason };
        case 'card hold lapsed':
          return { kind: 'hold lapsed', at, stationId, draftId };
        case 'card redeemed':
          return { kind: 'redeemed', at, outletId: event.outletId, stationId, receiptNumber: event.payload.receiptNumber, discountSen: event.payload.discountSen, again: event.payload.again };
      }
    })();
    return { ...now, steps: [...now.steps, step] };
  },
});

export const cardStates = defineProjection({
  name: 'card-states',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: 'Each cash voucher card a station ever held, by print run and serial: the draft that holds it now, if any, and the order that used it up, if one has. A card no station has scanned has no row, and is unused.',
  consumes: [CardHeld, CardReleased, CardRedeemed, CardHoldLapsed, DraftHoldsKept],
  row: CardStateRow,
  query: z.object({ printRunId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  // A keep of a draft that holds a member's voucher is no card's.
  keyOf: (event) => (event.kind === 'draft holds kept' ? (event.payload.kept.kind === 'card' ? cardKeyOf(event.payload.kept) : null) : cardKeyOf(event.payload)),
  apply: (row, event) => {
    if (event.kind === 'draft holds kept') {
      if (row === undefined) throw new Error(`card-states: '${event.kind}' for a card never held`);
      return row.hold?.draftId === event.payload.draftId ? { ...row, hold: keptBy(row.hold, event) } : row;
    }
    const { printRunId, serial, draftId } = event.payload;
    const lapsed = row?.lapsed ?? [];
    const again = row?.again ?? [];
    const others = lapsed.filter((one) => one.draftId !== draftId);
    /** A hold that ended with no word from its draft joins the few latest kept. */
    const gone = (hold: NonNullable<CardStateRow['hold']>) => [...lapsed.filter((one) => one.draftId !== hold.draftId), { draftId: hold.draftId, offer: hold.offer, faceSen: hold.faceSen }].slice(-LAPSED_HOLDS_KEPT);
    switch (event.kind) {
      case 'card held':
        return { printRunId, serial, hold: { draftId, stationId: event.payload.stationId, outletId: event.outletId, heldAt: event.eventTime, offer: event.payload.offer, faceSen: event.payload.faceSen, holdSeconds: event.payload.holdSeconds, businessDay: CalendarDate.parse(event.businessDay.date), keptAt: null, pinnedAt: null }, lapsed: others, again, redeemed: row?.redeemed ?? null };
      case 'card released':
        if (row === undefined) throw new Error(`card-states: '${event.kind}' for a card never held`);
        return row.hold?.draftId === draftId ? { ...row, hold: null } : row;
      case 'card hold lapsed':
        if (row === undefined) throw new Error(`card-states: '${event.kind}' for a card never held`);
        return row.hold?.draftId === draftId ? { ...row, hold: null, lapsed: gone(row.hold) } : row;
      case 'card redeemed': {
        if (row === undefined) throw new Error(`card-states: '${event.kind}' for a card never held`);
        const { receiptNumber, discountSen, stationId } = event.payload;
        const hold = row.hold?.draftId === draftId ? null : row.hold;
        // The first redemption is the card's; a later one is kept beside it.
        if (row.redeemed !== null) return { ...row, hold, lapsed: others, again: [...again, { draftId, receiptNumber, discountSen, at: event.eventTime }] };
        // A late redeem takes the card from under a draft that holds it now: that draft may still pay with it.
        return { ...row, hold: null, lapsed: hold === null ? others : gone(hold).filter((one) => one.draftId !== draftId), redeemed: { draftId, stationId, outletId: event.outletId, businessDay: CalendarDate.parse(event.businessDay.date), receiptNumber, discountSen, at: event.eventTime } };
      }
    }
  },
});

/** How many drafts whose hold ended with no word a card's or a voucher's row keeps (card-states, voucher-holds): more than ever wait on one. */
const LAPSED_HOLDS_KEPT = 5;

export const OpenCardHoldsRow = z.object({
  /** Every hold that stands, by its card's key, with what the lapse rule reads (HoldLife). */
  holds: z.record(z.string(), z.object({ printRunId: RecordId, serial: z.number().int(), draftId: RecordId, stationId: StationId, heldAt: Instant, ...HoldLife })),
});
export type OpenCardHoldsRow = z.infer<typeof OpenCardHoldsRow>;

export const openCardHolds = defineProjection({
  name: 'open-card-holds',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: 'Every hold on a cash voucher card that stands now, for the group: what the sweep for holds past their time reads. At most one per open order with a card.',
  consumes: [CardHeld, CardReleased, CardRedeemed, CardHoldLapsed, DraftHoldsKept],
  row: OpenCardHoldsRow,
  query: z.object({}),
  keyOf: (event) => (event.kind === 'draft holds kept' && event.payload.kept.kind !== 'card' ? null : GROUP_ROW),
  apply: (row, event) => {
    const holds = row?.holds ?? {};
    if (event.kind === 'draft holds kept') {
      const { kept, draftId } = event.payload;
      const standing = kept.kind === 'card' ? holds[cardKeyOf(kept)] : undefined;
      if (kept.kind !== 'card' || standing?.draftId !== draftId) return { holds };
      return { holds: { ...holds, [cardKeyOf(kept)]: keptBy(standing, event) } };
    }
    const key = cardKeyOf(event.payload);
    const { printRunId, serial, draftId } = event.payload;
    if (event.kind === 'card held') return { holds: { ...holds, [key]: { printRunId, serial, draftId, stationId: event.payload.stationId, heldAt: event.eventTime, holdSeconds: event.payload.holdSeconds, businessDay: CalendarDate.parse(event.businessDay.date), keptAt: null, pinnedAt: null } } };
    // A release or a lapse ends its own draft's hold; a redemption ends whatever hold stands on the card.
    if (holds[key] === undefined || (event.kind !== 'card redeemed' && holds[key].draftId !== draftId)) return { holds };
    return { holds: Object.fromEntries(Object.entries(holds).filter(([held]) => held !== key)) };
  },
});

// --- what a draft and a receipt used: a cash voucher card or a member's voucher, never both (cash-voucher-cards R6 and
// R7, kiosk-vouchers section 4) ---

const CardOfDraft = z.object({ printRunId: RecordId, serial: z.number().int() });

/**
 * What a draft holds now and what its order used up, of one kind: null when it holds or used none. `lapsed`: the hold
 * of this kind that lapsed last, by the sweep or another order's takeover, while the draft holds nothing new and used
 * nothing: what `keep draft holds` refuses `hold lapsed` for (a draft given its card or voucher back, or whose bill
 * used it, is refused `nothing held`).
 */
const heldAndRedeemed = <T extends z.ZodType>(of: T) => z.object({ held: of.nullable(), redeemed: of.nullable(), lapsed: of.nullable() });

export const DraftVouchersRow = z.object({
  draftId: RecordId,
  /** The cash voucher card the draft holds now (null once it gave it back, the hold lapsed, or the card was redeemed) and the one its order used up, for good. */
  card: heldAndRedeemed(CardOfDraft),
  /** The member's voucher the draft holds now (null once it let it go, the hold lapsed, or its bill used it) and the one its bill used, for good. */
  voucher: heldAndRedeemed(RecordId),
});
export type DraftVouchersRow = z.infer<typeof DraftVouchersRow>;

/**
 * Per unattended station's draft, the one thing that takes money off its bill: a cash voucher card or a member's
 * voucher. `hold card`, `redeem card at payment`, `hold voucher` and `redeem voucher at payment` all read it: a draft
 * that holds or used a card is refused a second card and a voucher (`not with a voucher card`), and one that holds or
 * used a voucher is refused a second voucher and a card (`not with an e-voucher`), whatever the station's draft says.
 */
export const draftVouchers = defineProjection({
  name: 'draft-vouchers',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: "Per unattended station's order (draft) that ever held a cash voucher card or a member's voucher: the one it holds now and the one it used up, of each kind. What keeps one order to one card or one voucher, never both: a draft that holds or used one is refused any other.",
  consumes: [CardHeld, CardReleased, CardHoldLapsed, CardRedeemed, VoucherHeld, VoucherReleased, VoucherHoldLapsed, VoucherRedeemed],
  row: DraftVouchersRow,
  query: z.object({ draftId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  // A counter redeem names no draft: `redeem voucher` is refused a held voucher, so it never meets one.
  keyOf: (event) => (event.kind === 'voucher redeemed' ? (event.payload.atPayment?.draftId ?? null) : event.payload.draftId),
  apply: (row, event) => {
    const draftId = event.kind === 'voucher redeemed' ? RecordId.parse(event.payload.atPayment?.draftId) : event.payload.draftId;
    const now = row ?? { draftId, card: { held: null, redeemed: null, lapsed: null }, voucher: { held: null, redeemed: null, lapsed: null } };
    switch (event.kind) {
      case 'card held':
      case 'card released':
      case 'card hold lapsed':
      case 'card redeemed': {
        const { printRunId, serial } = event.payload;
        const { held, redeemed } = now.card;
        const same = held !== null && held.printRunId === printRunId && held.serial === serial;
        if (event.kind === 'card held') return { ...now, card: { held: { printRunId, serial }, redeemed, lapsed: null } };
        if (event.kind === 'card redeemed') return { ...now, card: { held: same ? null : held, redeemed: redeemed ?? { printRunId, serial }, lapsed: null } };
        if (!same) return now;
        return { ...now, card: { held: null, redeemed, lapsed: event.kind === 'card hold lapsed' ? { printRunId, serial } : null } };
      }
      case 'voucher held':
      case 'voucher released':
      case 'voucher hold lapsed':
      case 'voucher redeemed': {
        const { voucherId } = event.payload;
        const { held, redeemed } = now.voucher;
        if (event.kind === 'voucher held') return { ...now, voucher: { held: voucherId, redeemed, lapsed: null } };
        if (event.kind === 'voucher redeemed') return { ...now, voucher: { held: held === voucherId ? null : held, redeemed: redeemed ?? voucherId, lapsed: null } };
        if (held !== voucherId) return now;
        return { ...now, voucher: { held: null, redeemed, lapsed: event.kind === 'voucher hold lapsed' ? voucherId : null } };
      }
    }
  },
});

export const ReceiptVouchersRow = z.object({
  outletId: OutletId,
  receiptNumber: ReceiptNumber,
  /** The cash voucher card the receipt used first, or null: a bill takes one card off, whatever draft the station names for it. */
  card: CardOfDraft.nullable(),
  /** The member's voucher the receipt used first, or null: a bill takes one voucher, whatever draft the station names for it. */
  voucherId: RecordId.nullable(),
});
export type ReceiptVouchersRow = z.infer<typeof ReceiptVouchersRow>;

/** The key of a receipt at an outlet: a receipt number is unique only within its outlet (fnb-pos ADR 0006). */
export const receiptKeyOf = (outletId: string, receiptNumber: string): string => `${outletId}:${receiptNumber}`;

export const receiptVouchers = defineProjection({
  name: 'receipt-vouchers',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: "Per receipt at an outlet that used a cash voucher card or a member's voucher: the one it used first, of each kind. What keeps one bill to one card or one voucher when a station names a fresh draft for it.",
  consumes: [CardRedeemed, VoucherRedeemed],
  row: ReceiptVouchersRow,
  query: z.object({ limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  // A counter redeem has no receipt CRM knows of.
  keyOf: (event) => {
    if (event.kind === 'card redeemed') return receiptKeyOf(event.outletId, event.payload.receiptNumber);
    return event.payload.atPayment === null ? null : receiptKeyOf(event.outletId, event.payload.atPayment.receiptNumber);
  },
  apply: (row, event) => {
    const receiptNumber = event.kind === 'card redeemed' ? event.payload.receiptNumber : ReceiptNumber.parse(event.payload.atPayment?.receiptNumber);
    const now = row ?? { outletId: event.outletId, receiptNumber, card: null, voucherId: null };
    if (event.kind === 'card redeemed') return now.card === null ? { ...now, card: { printRunId: event.payload.printRunId, serial: event.payload.serial } } : now;
    return now.voucherId === null ? { ...now, voucherId: event.payload.voucherId } : now;
  },
});

export const CardScanGuardRow = z.object({
  stationId: StationId,
  /** When the window in force opened: the station's first unknown code of it. */
  windowStartedAt: Instant,
  /** The unknown codes the station has sent in that window. */
  count: z.number().int().min(1),
});
export type CardScanGuardRow = z.infer<typeof CardScanGuardRow>;

export const cardScanGuard = defineProjection({
  name: 'card-scan-guard',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Per unattended station, the scans of codes no cash voucher card has in the window in force: what limits guessing at a station.',
  consumes: [UnrecognisedCardScanned],
  row: CardScanGuardRow,
  query: z.object({ stationId: StationId.optional(), limit: z.number().int().min(1).max(500).default(100), after: StationId.optional() }),
  keyOf: (event) => event.payload.stationId,
  // The event carries the count the decider reached: 1 opens a new window.
  apply: (row, event) => ({ stationId: event.payload.stationId, windowStartedAt: event.payload.count === 1 || row === undefined ? event.eventTime : row.windowStartedAt, count: event.payload.count }),
});

// --- a member's voucher at the kiosk (fnb-pos docs/spec/kiosk-vouchers.md section 4) ---

const VoucherHold = z.object({ draftId: RecordId, stationId: StationId, outletId: OutletId, identificationId: RecordId, heldAt: Instant, ...HoldLife, terms: HeldVoucherTerms });

export const VoucherHoldRow = z.object({
  voucherId: RecordId,
  memberId: RecordId,
  /** The kiosk draft that holds the voucher now, where, since when, what the lapse rule reads (HoldLife), and the terms it fixed; null when no draft does. */
  hold: VoucherHold.nullable(),
  /**
   * The drafts whose hold ended with no word from them, newest last: it lapsed, or a late redeem of an earlier draft
   * took the voucher from under it. Such a draft may still have given its diner the discount, so its redeem is recorded.
   */
  lapsed: z.array(z.object({ draftId: RecordId, identificationId: RecordId, terms: HeldVoucherTerms })),
  /** The bill a kiosk issued that used the voucher first; null while no kiosk bill has. */
  redeemed: z.object({ draftId: RecordId, stationId: StationId.nullable(), outletId: OutletId, receiptNumber: ReceiptNumber, discountSen: z.number().int(), at: Instant }).nullable(),
  /** Uses after the first, each by a draft that had held it: the voucher was spent more than once, for a manager to see. */
  again: z.array(UsedAgain),
});
export type VoucherHoldRow = z.infer<typeof VoucherHoldRow>;

export const voucherHolds = defineProjection({
  name: 'voucher-holds',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: "Each member's voucher a kiosk ever held, by voucher: the kiosk draft that holds it now, if any, with the terms and window its hold fixed, the drafts whose hold ended with no word, and the kiosk bill that used it. What `hold voucher` and `redeem voucher at payment` read.",
  consumes: [VoucherHeld, VoucherReleased, VoucherHoldLapsed, VoucherRedeemed, DraftHoldsKept],
  row: VoucherHoldRow,
  query: z.object({ voucherId: RecordId.optional(), memberId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  // A counter redeem is no kiosk's: `redeem voucher` is refused a held voucher, so it never meets a hold. A keep of a draft that holds a card is no voucher's.
  keyOf: (event) => {
    if (event.kind === 'draft holds kept') return event.payload.kept.kind === 'voucher' ? event.payload.kept.voucherId : null;
    return event.kind === 'voucher redeemed' && event.payload.atPayment === null ? null : event.payload.voucherId;
  },
  apply: (row, event) => {
    if (event.kind === 'draft holds kept') {
      if (row === undefined) throw new Error(`voucher-holds: '${event.kind}' for a voucher never held`);
      return row.hold?.draftId === event.payload.draftId ? { ...row, hold: keptBy(row.hold, event) } : row;
    }
    const { voucherId, memberId } = event.payload;
    const now = row ?? { voucherId, memberId, hold: null, lapsed: [], redeemed: null, again: [] };
    /** A hold that ended with no word from its draft joins the few latest kept. */
    const gone = (hold: NonNullable<VoucherHoldRow['hold']>) => [...now.lapsed.filter((one) => one.draftId !== hold.draftId), { draftId: hold.draftId, identificationId: hold.identificationId, terms: hold.terms }].slice(-LAPSED_HOLDS_KEPT);
    switch (event.kind) {
      case 'voucher held': {
        const { draftId, stationId, identificationId, holdSeconds, terms } = event.payload;
        const hold = { draftId, stationId, outletId: event.outletId, identificationId, heldAt: event.eventTime, holdSeconds, businessDay: CalendarDate.parse(event.businessDay.date), keptAt: null, pinnedAt: null, terms };
        return { ...now, hold, lapsed: now.lapsed.filter((one) => one.draftId !== draftId) };
      }
      case 'voucher released':
        return now.hold?.draftId === event.payload.draftId ? { ...now, hold: null } : now;
      case 'voucher hold lapsed':
        return now.hold?.draftId === event.payload.draftId ? { ...now, hold: null, lapsed: gone(now.hold) } : now;
      case 'voucher redeemed': {
        const paid = event.payload.atPayment;
        if (paid === null) return now;
        const { draftId, receiptNumber, discountSen } = paid;
        const ended = { ...now, hold: now.hold?.draftId === draftId ? null : now.hold, lapsed: now.lapsed.filter((one) => one.draftId !== draftId) };
        if (paid.again) return { ...ended, again: [...now.again, { draftId, receiptNumber, discountSen, at: event.eventTime }] };
        return { ...ended, redeemed: { draftId, stationId: event.payload.stationId, outletId: event.outletId, receiptNumber, discountSen, at: event.eventTime } };
      }
    }
  },
});

export const OpenVoucherHoldsRow = z.object({
  /** Every hold that stands, by voucher id, with what the lapse rule reads (HoldLife): its window, business day, last keep and pin. */
  holds: z.record(z.string(), z.object({ voucherId: RecordId, draftId: RecordId, stationId: StationId, heldAt: Instant, ...HoldLife })),
});
export type OpenVoucherHoldsRow = z.infer<typeof OpenVoucherHoldsRow>;

export const openVoucherHolds = defineProjection({
  name: 'open-voucher-holds',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: "Every hold on a member's voucher that stands now, for the group, with the window each was taken under: what the sweep for holds past their window reads. At most one per open kiosk order with a voucher.",
  consumes: [VoucherHeld, VoucherReleased, VoucherHoldLapsed, VoucherRedeemed, DraftHoldsKept],
  row: OpenVoucherHoldsRow,
  query: z.object({}),
  keyOf: (event) => {
    if (event.kind === 'draft holds kept') return event.payload.kept.kind === 'voucher' ? GROUP_ROW : null;
    return event.kind === 'voucher redeemed' && event.payload.atPayment === null ? null : GROUP_ROW;
  },
  apply: (row, event) => {
    const holds = row?.holds ?? {};
    if (event.kind === 'draft holds kept') {
      const { kept, draftId } = event.payload;
      const standing = kept.kind === 'voucher' ? holds[kept.voucherId] : undefined;
      if (kept.kind !== 'voucher' || standing?.draftId !== draftId) return { holds };
      return { holds: { ...holds, [kept.voucherId]: keptBy(standing, event) } };
    }
    const { voucherId } = event.payload;
    if (event.kind === 'voucher held') {
      const { draftId, stationId, holdSeconds } = event.payload;
      return { holds: { ...holds, [voucherId]: { voucherId, draftId, stationId, heldAt: event.eventTime, holdSeconds, businessDay: CalendarDate.parse(event.businessDay.date), keptAt: null, pinnedAt: null } } };
    }
    const standing = holds[voucherId];
    const draftId = event.kind === 'voucher redeemed' ? event.payload.atPayment?.draftId : event.payload.draftId;
    if (standing === undefined || standing.draftId !== draftId) return { holds };
    return { holds: Object.fromEntries(Object.entries(holds).filter(([held]) => held !== voucherId)) };
  },
});

export const MemberVoucherEntry = z.object({
  voucherId: RecordId,
  offer: OfferRef,
  /** The voucher's name as the member sees it. */
  name: OfferName,
  /** Its terms (as given, or as its offer was revised since): the kiosk greys one whose order types, days, hours, outlets or minimum do not fit this order, with the reason. */
  terms: OfferTerms,
  validFrom: Instant.nullable(),
  expiresAt: Instant.nullable(),
  /** The kiosk draft that holds it now: another draft's is "in use on another order". */
  hold: z.object({ draftId: RecordId, stationId: StationId }).nullable(),
});
export type MemberVoucherEntry = z.infer<typeof MemberVoucherEntry>;

export const MemberVouchersRow = z.object({
  memberId: RecordId,
  /** The kiosk that scanned the member's QR last, and that scan and its draft: only that kiosk reads the row, and only by that scan. Null until a kiosk scans it. */
  stationId: StationId.nullable(),
  identificationId: RecordId.nullable(),
  draftId: RecordId.nullable(),
  /** The member's vouchers not used, revoked or lapsed, oldest first. */
  vouchers: z.array(MemberVoucherEntry),
});
export type MemberVouchersRow = z.infer<typeof MemberVouchersRow>;

/**
 * The station read behind the kiosk's voucher screen (kiosk-vouchers section
 * 4, `member vouchers`): a kiosk names the identification its own member scan
 * got and reads that member's vouchers, each with its terms and the draft that
 * holds it. A kiosk reads only the row of the member it scanned last
 * (`stationField`); a scan at another station moves the row there. The cloud
 * never answers it offline, so an offline kiosk shows no vouchers.
 */
export const memberVouchers = defineProjection({
  name: 'member-vouchers',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: "A member's vouchers for the kiosk that scanned their QR last, by that scan: each one not used, revoked or lapsed, with its terms and the kiosk draft that holds it, if any. What the kiosk's voucher screen lists, greying the ones this order cannot use, with the reason.",
  consumes: [MemberIdentified, VoucherIssued, VoucherRevised, VoucherRedeemed, VoucherRevoked, VoucherLapsed, VoucherHeld, VoucherReleased, VoucherHoldLapsed, MemberErased],
  row: MemberVouchersRow,
  query: z.object({ identificationId: RecordId, limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  stationField: 'stationId',
  keyOf: (event) => event.payload.memberId,
  apply: (row, event) => {
    const now = row ?? { memberId: event.payload.memberId, stationId: null, identificationId: null, draftId: null, vouchers: [] };
    const change = (voucherId: string, to: (voucher: MemberVoucherEntry) => MemberVoucherEntry | null) => ({
      ...now,
      vouchers: now.vouchers.flatMap((voucher) => {
        if (voucher.voucherId !== voucherId) return [voucher];
        const changed = to(voucher);
        return changed === null ? [] : [changed];
      }),
    });
    switch (event.kind) {
      case 'member identified':
        // Only a kiosk's scan for a draft moves the row to it: a cashier's scan at the counter names no draft and leaves it.
        return event.payload.draftId !== null && event.payload.stationId !== null ? { ...now, stationId: event.payload.stationId, identificationId: event.payload.identificationId, draftId: event.payload.draftId } : now;
      case 'voucher issued': {
        const { voucherId, offer, campaignName, terms, validFrom, expiresAt } = event.payload;
        return { ...now, vouchers: [...now.vouchers.filter((voucher) => voucher.voucherId !== voucherId), { voucherId, offer, name: campaignName, terms, validFrom, expiresAt, hold: null }] };
      }
      case 'voucher revised': {
        const { offer, terms, validFrom, expiresAt } = event.payload;
        return change(event.payload.voucherId, (voucher) => ({ ...voucher, offer, terms, validFrom, expiresAt }));
      }
      case 'voucher redeemed':
      case 'voucher revoked':
      case 'voucher lapsed':
        return change(event.payload.voucherId, () => null);
      case 'voucher held':
        return change(event.payload.voucherId, (voucher) => ({ ...voucher, hold: { draftId: event.payload.draftId, stationId: event.payload.stationId } }));
      case 'voucher released':
      case 'voucher hold lapsed':
        return change(event.payload.voucherId, (voucher) => (voucher.hold?.draftId === event.payload.draftId ? { ...voucher, hold: null } : voucher));
      case 'member erased':
        return { ...now, stationId: null, identificationId: null, draftId: null, vouchers: [] };
    }
  },
});

const BillRewardOfferRow = z.object({
  billId: RecordId,
  receiptNumber: ReceiptNumber,
  stationId: StationId,
  outletId: OutletId,
  businessDate: CalendarDate,
  paidSen: z.number().int().min(0),
  currency: CurrencyCode,
  programmeId: RecordId,
  revision: ProgrammeRevision,
  rounding: Rounding,
  capPerBillSen: z.number().int().min(1).nullable(),
  collectHours: z.number().int().min(1),
  promisedSen: z.number().int().min(0),
  amounts: z.array(TierAmount),
  offeredAt: Instant,
  collectUntil: Instant,
  test: z.boolean(),
  collected: z.object({ memberId: RecordId, tierId: RecordId, cashbackSen: z.number().int().min(0), at: Instant }).nullable(),
});
type BillRewardOfferRow = z.infer<typeof BillRewardOfferRow>;

/**
 * Each kiosk bill that offered its rewards (journey crm.cashback-claim), with
 * every tier's amount frozen: what `offer bill rewards` reads for one offer
 * per bill, and `collect bill rewards` pays from, once.
 */
export const billRewardOffers = defineProjection({
  name: 'bill-reward-offers',
  trading: 'all',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "Each kiosk bill that offered its rewards: every tier's amount under the revision it was offered by, until when it can be collected, and the member who collected it, if anyone has.",
  consumes: [BillRewardsOffered, BillRewardsCollected, CashbackEarned],
  row: BillRewardOfferRow,
  query: z.object({ billId: RecordId.optional(), stationId: StationId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  order: 'descending',
  keyOf: (event) => event.payload.billId,
  apply: (row, event) => {
    if (event.kind === 'bill rewards offered') {
      const { billId, receiptNumber, stationId, paidSen, currency, programmeId, revision, rounding, capPerBillSen, collectHours, promisedSen, amounts, collectUntil, test } = event.payload;
      return { billId, receiptNumber, stationId, outletId: event.outletId, businessDate: CalendarDate.parse(event.businessDay.date), paidSen, currency, programmeId, revision, rounding, capPerBillSen, collectHours, promisedSen, amounts, offeredAt: event.eventTime, collectUntil, test, collected: null };
    }
    if (row === undefined) throw new Error(`bill-reward-offers: '${event.kind}' for ${event.payload.billId}, never offered`);
    if (event.kind === 'bill rewards collected') return { ...row, collected: { memberId: event.payload.memberId, tierId: event.payload.tierId, cashbackSen: 0, at: event.eventTime } };
    return row.collected === null ? row : { ...row, collected: { ...row.collected, cashbackSen: event.payload.cashbackSen } };
  },
});

/** The bowl weight game's rewards: public, since the game page shows what each tier wins with no sign-in. */
export const gameRewards = defineProjection({
  name: 'game-rewards',
  intent: "The bowl weight game's rewards: the game campaign, each tier's closeness and the voucher it gives, and the rewards a member may claim a day.",
  public: true,
  consumes: [GameRewardsSet],
  row: GameRewardsSet.payload,
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => event.payload,
});

const gameWhy = (why: Why) => (why.kind === 'game' ? why : null);

/** One row per guess of the bowl weight game whose reward was collected: the voucher it gave. A guess's reward is collected once. */
export const collectedGameRewards = defineProjection({
  name: 'collected-game-rewards',
  intent: 'Each bowl weight game guess whose reward was collected: the member and the voucher it gave.',
  consumes: [VoucherIssued],
  row: z.object({ guessId: RecordId, memberId: RecordId, voucherId: RecordId, campaignId: RecordId, collectedAt: Instant }),
  query: z.object({ guessId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  order: 'descending',
  keyOf: (event) => gameWhy(event.payload.why)?.guessId ?? null,
  apply: (_row, event) => {
    const why = gameWhy(event.payload.why);
    if (why === null) throw new Error('collected-game-rewards: a voucher not won in the game reached it');
    const { memberId, voucherId, campaignId } = event.payload;
    return { guessId: why.guessId, memberId, voucherId, campaignId, collectedAt: event.eventTime };
  },
});

/** One row per member who collected a game reward: how many on the last day they collected, which set game rewards' rewards a day holds to. */
export const gameRewardCollectors = defineProjection({
  name: 'game-reward-collectors',
  intent: 'Each member who collected a bowl weight game reward: the last day they collected one and how many that day.',
  consumes: [VoucherIssued],
  row: z.object({ memberId: RecordId, playedOn: CalendarDate, rewards: z.number().int().min(1) }),
  query: z.object({ memberId: RecordId }).partial(),
  keyOf: (event) => (gameWhy(event.payload.why) === null ? null : event.payload.memberId),
  apply: (row, event) => {
    const why = gameWhy(event.payload.why);
    if (why === null) throw new Error('game-reward-collectors: a voucher not won in the game reached it');
    return { memberId: event.payload.memberId, playedOn: why.playedOn, rewards: row?.playedOn === why.playedOn ? row.rewards + 1 : 1 };
  },
});

export const projections = [crmSettings, membershipPictures, formerTiers, programme, programmeRevisions, cashbackTerms, offerImages, automaticOffers, automaticOffersPublic, combiningRule, offerUse, offerUseByMember, offerUseByBill, membership, signUps, codeDelivery, signUpCodes, member, memberCount, offers, campaigns, campaignIndex, openReferral, vouchers, voucherHistory, offerVouchers, identifications, invites, inviteCodes, lapseCalendar, campaignResults, segments, campaignRuns, memberActivity, voucherStations, draws, printRuns, cardHistory, cardStates, openCardHolds, cardScanGuard, draftVouchers, receiptVouchers, voucherHolds, openVoucherHolds, memberVouchers, billRewardOffers, gameRewards, collectedGameRewards, gameRewardCollectors] as const;
