import { z } from 'zod';
import { OPERATIONS_GATE, COUNTER_GATE, CommandId, DayMonth, LanguageCode, MARKETS, MARKET_CODES, MediaId, MintedKeys, OutletId, PersonName, Phone, RecordId, SHARED_GATE, StationId, defineCommand, personal, type CommandOf } from '@makan/contracts';
import { BrandName, OutletName } from '../../organisation/domain/index.ts';
import { CLOSENESS_SCALE as GAME_CLOSENESS_SCALE } from '../../bowl-weight-game/domain/values.ts';
import { PERSONALISE_FEATURES, PERSONALISE_POLICIES, PERSONALISE_REASONS } from '../../../seams/personalise/port/index.ts';
import { CASHBACK_TERMS, boldCloses } from './cashback-terms.values.ts';
import { MAX_PRINT_RUN_CARDS, ORDER_TYPES, PRINT_RUN_KINDS, PRINT_SECRET_PATTERN, CARD_CODE_PATTERN, INVITE_CODE_PATTERN, VOUCHER_REFERENCE_PATTERN, MAX_OFFER_QUANTITY, MAX_PLACEMENTS, MAX_VOUCHER_WEIGHT, MAX_REVEAL, MEMBER_PASS_PATTERN, SOURCE_TAG_PATTERN, DINING_MODES, OFFER_COMBINING, OFFER_WITHHELD_REASONS, AUTOMATIC_OFFER_BOUNDS, GENDERS, UTM_MEDIUMS, UTM_VALUE_PATTERN, YEAR_OF_BIRTH_BOUNDS, VOUCHER_TERMS, WEEKDAYS, parseInternationalPhone, VOUCHER_HOLD_SECONDS_BOUNDS, CODES_PER_DAY, VOUCHER_RELEASE_REASONS, CARD_RELEASE_REASONS, OFFER_NAMES_ORDER_TYPES, MAX_GAME_REWARD_TIERS, GAME_REWARDS_A_DAY_BOUNDS } from './values.ts';
import { MAX_TIERS, PROGRAMME_BOUNDS, ROUNDINGS } from './programme.values.ts';

/** A source tag from the sign-up link or QR: a campaign, a poster (ruling 4). The pattern is in values.ts, which the page reads too. */
export const SourceTag = z.string().regex(SOURCE_TAG_PATTERN).brand<'SourceTag'>();
export type SourceTag = z.infer<typeof SourceTag>;

/** A `utm_source` or `utm_campaign` value from a link: a bounded slug (values.ts), never free text from a URL. */
export const UtmValue = z.string().regex(UTM_VALUE_PATTERN).brand<'UtmValue'>();
export type UtmValue = z.infer<typeof UtmValue>;

export const UtmMedium = z.enum(UTM_MEDIUMS);
export type UtmMedium = z.infer<typeof UtmMedium>;

/** The utm triple a link or QR the command center made carries: where, how (qr, link, print, station) and for which campaign. */
export const Utm = z.object({ source: UtmValue, medium: UtmMedium, campaign: UtmValue });
export type Utm = z.infer<typeof Utm>;

export const CardCode = z.string().regex(CARD_CODE_PATTERN).brand<'CardCode'>();
export type CardCode = z.infer<typeof CardCode>;

/** A print run's serial prefix, as printed before the number: KM-TRX-. */
export const SerialPrefix = z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,15}$/).brand<'SerialPrefix'>();
export type SerialPrefix = z.infer<typeof SerialPrefix>;

/** A card's serial as printed on it: its run's prefix and its zero-padded number (`KM-CV-0042`). Not secret. */
export const SerialText = z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,15}[0-9]{1,8}$/).brand<'SerialText'>();
export type SerialText = z.infer<typeof SerialText>;

/** What a range of cards is: the machine, the flavour. */
export const CardLabel = z.string().trim().min(1).max(40).brand<'CardLabel'>();
export type CardLabel = z.infer<typeof CardLabel>;

export const PrintSecret = z.string().regex(PRINT_SECRET_PATTERN).brand<'PrintSecret'>();


/** A marketing channel (ruling 5). CONTEXT.md needs a "marketing channel" entry; see RATIONALE.md. */
export const MarketingChannel = z.enum(['whatsapp', 'sms']);
export type MarketingChannel = z.infer<typeof MarketingChannel>;

/**
 * A phone in international form, `+` and the country code, parsed to E.164
 * (values.ts). National input is refused here: which country it means is the
 * market of the page it was typed on, which parses it (parsePhoneInput) and
 * sends E.164. Personal.
 */
export const PhoneInput = personal(
  z.string().trim().min(7).max(40).transform((raw, ctx): Phone => {
    const e164 = parseInternationalPhone(raw);
    if (e164 !== null) return Phone.parse(e164);
    ctx.addIssue({ code: 'custom', message: 'not a phone number with its country code' });
    return z.NEVER;
  }),
);

/** A member's gender as they chose it at sign-up (values.ts GENDERS). Personal: the member record holds it, never an event. */
export const Gender = personal(z.enum(GENDERS));
export type Gender = z.output<typeof Gender>;

/** A member's year of birth, asked at sign-up with the birthday. Personal, like the birthday. */
export const YearOfBirth = personal(z.number().int().min(YEAR_OF_BIRTH_BOUNDS.min).max(YEAR_OF_BIRTH_BOUNDS.max));
export type YearOfBirth = z.output<typeof YearOfBirth>;

export const InviteCode = z.string().regex(INVITE_CODE_PATTERN).brand<'InviteCode'>();
export type InviteCode = z.infer<typeof InviteCode>;

/** A member voucher's reference: values.ts VOUCHER_REFERENCE_PATTERN, made from its id (projections.ts voucherReferenceOf). */
export const VoucherReference = z.string().regex(VOUCHER_REFERENCE_PATTERN).brand<'VoucherReference'>();
export type VoucherReference = z.infer<typeof VoucherReference>;

export const MemberPass = z.string().regex(MEMBER_PASS_PATTERN).brand<'MemberPass'>();

/** The six digits a person types from the message. */
export const SignUpCode = z.string().regex(/^\d{6}$/).brand<'SignUpCode'>();
export type SignUpCode = z.infer<typeof SignUpCode>;

/** sha256 of the code, hex: what the challenge record keeps instead of the code. */
export const CodeHash = z.string().length(64).brand<'CodeHash'>();
export type CodeHash = z.infer<typeof CodeHash>;

/** The PDPA notice version a person saw (ruling 5). Branded: an event payload holds no free text. */
export const NoticeVersion = z.string().min(1).brand<'NoticeVersion'>();
export type NoticeVersion = z.infer<typeof NoticeVersion>;
/** The longest notice version a sign-up may name; the group's own is far shorter. */
const NOTICE_VERSION_LENGTH = 80;

/** Consent as the page collects it (ruling 5). Both channels stated, so a missing key never reads as "no". */
export const ConsentInput = z.object({
  noticeVersion: NoticeVersion.refine((version) => version.length <= NOTICE_VERSION_LENGTH, `at most ${String(NOTICE_VERSION_LENGTH)} characters`),
  channels: z.object({ whatsapp: z.boolean(), sms: z.boolean() }),
});
export type ConsentInput = z.infer<typeof ConsentInput>;

/**
 * The group's CRM settings document, carried whole by `change crm settings`
 * and `crm settings changed` and held by the `crm-settings` projection. Here,
 * with the folder's other shared value schemas, because commands.ts imports
 * nothing else from the folder: events.ts and projections.ts import it, and a
 * schema in projections.ts would close an import cycle.
 */
/** One line of the terms and conditions printed with a voucher, like "Not valid with other promotions." */
export const TermLine = z.string().trim().min(1).max(VOUCHER_TERMS.length).brand<'TermLine'>();
export type TermLine = z.infer<typeof TermLine>;

const TERM_LINES = VOUCHER_TERMS.lines;
const BRANDS_WITH_TERMS = 50;

/** A tier's name as the client calls it. */
export const TierName = z.string().trim().min(1).max(PROGRAMME_BOUNDS.tierName).brand<'TierName'>();
export type TierName = z.infer<typeof TierName>;

const LegacyPointsRules = z.object({
  pointsPerUnit: z.number().int().min(1).max(100),
  senPerPoint: z.number().int().min(1).max(100),
  tiers: z.array(z.object({ name: TierName, from: z.number().int().min(0).max(10_000_000), badge: MediaId.optional(), cashbackBasisPoints: z.number().int().min(0).max(10_000).optional() })).min(1).max(MAX_TIERS),
  cashbackIcon: MediaId.optional(),
  infoIcon: MediaId.optional(),
  mascot: MediaId.optional(),
  storeIcon: MediaId.optional(),
  inviteArt: MediaId.optional(),
});

/** The member page's own pictures, each from crm's public tier-badge slot; left out, the page draws its own. Looks only: they are no part of the programme, so a new picture makes no new revision. */
export const MembershipPictures = z.object({
  cashbackIcon: MediaId.optional(),
  infoIcon: MediaId.optional(),
  mascot: MediaId.optional(),
  storeIcon: MediaId.optional(),
  inviteArt: MediaId.optional(),
});
export type MembershipPictures = z.infer<typeof MembershipPictures>;

/** The currency a programme's amounts are in: one of the markets' own. */
export const CurrencyCode = z.enum(MARKET_CODES.map((code) => MARKETS[code].currency.code));
export type CurrencyCode = z.infer<typeof CurrencyCode>;

/** How a tier's cashback becomes whole sen. */
export const Rounding = z.enum(ROUNDINGS);

const RateBp = z.number().int().min(PROGRAMME_BOUNDS.rateBp.min).max(PROGRAMME_BOUNDS.rateBp.max);

/** One thing a tier gives. A reward kind is one variant of this union. */
export const RewardRule = z.discriminatedUnion('kind', [z.object({ kind: z.literal('cashback'), rateBp: RateBp })]);
export type RewardRule = z.infer<typeof RewardRule>;

/** A tier: its id, which a rename or a move never changes, its name per language, its badge (a picture in crm's public tier-badge slot), the spend that reaches it in minor units, and what it gives (at most one rule of a kind). */
export const ProgrammeTier = z.object({
  tierId: RecordId,
  name: z.object({ en: TierName, ms: TierName.optional(), zh: TierName.optional() }),
  badge: MediaId.optional(),
  fromSpendSen: z.number().int().min(0).max(PROGRAMME_BOUNDS.spendSen.max),
  gives: z.array(RewardRule).max(10).refine((rules) => new Set(rules.map((rule) => rule.kind)).size === rules.length, 'one rule of a kind'),
});
export type ProgrammeTier = z.infer<typeof ProgrammeTier>;

const ProgrammeRules = z.object({
  rounding: Rounding,
  collectHours: z.number().int().min(PROGRAMME_BOUNDS.collectHours.min).max(PROGRAMME_BOUNDS.collectHours.max),
  capPerBillSen: z.number().int().min(PROGRAMME_BOUNDS.capPerBillSen.min).max(PROGRAMME_BOUNDS.capPerBillSen.max).nullable(),
  tiers: z
    .array(ProgrammeTier)
    .min(1)
    .max(MAX_TIERS)
    .refine((tiers) => tiers[0]?.fromSpendSen === 0, 'the first tier starts at 0')
    .refine((tiers) => tiers.every((tier, i) => i === 0 || tier.fromSpendSen > (tiers[i - 1]?.fromSpendSen ?? 0)), 'each tier needs more spend than the one before')
    .refine((tiers) => new Set(tiers.map((tier) => tier.tierId)).size === tiers.length, 'each tier has its own id'),
});
type ProgrammeRules = z.infer<typeof ProgrammeRules>;

/** A revision of the group's membership programme, whole. */
export const ProgrammeRevision = z.number().int().min(1);
export const Programme = ProgrammeRules.extend({ programmeId: RecordId, revision: ProgrammeRevision, currency: CurrencyCode });
export type Programme = z.infer<typeof Programme>;

/** Where a removed tier's members go. */
export const TierMove = z.object({ from: RecordId, to: RecordId });
export type TierMove = z.infer<typeof TierMove>;

const MaxCodesPerDay = z.number().int().min(CODES_PER_DAY.least).max(CODES_PER_DAY.most);
const VoucherConditions = z.array(TermLine).max(TERM_LINES);
const BrandConditions = z.array(z.object({ brandId: RecordId, conditions: z.array(TermLine).min(1).max(TERM_LINES) })).max(BRANDS_WITH_TERMS);

const ResendAfterSeconds = z.number().int().min(0).max(600);

/** How long a kiosk's hold stands after the kiosk goes quiet, in seconds; a hold keeps the window it was taken under. */
const VoucherHoldSeconds = z.number().int().min(VOUCHER_HOLD_SECONDS_BOUNDS.min).max(VOUCHER_HOLD_SECONDS_BOUNDS.max);
const MaxCodesPerWindow = z.number().int().min(1).max(20);
const CodeWindowMinutes = z.number().int().min(1).max(60);

/** A date on the group's market calendar, `YYYY-MM-DD`. */
export const CalendarDate = z.iso.date().brand<'CalendarDate'>();
export type CalendarDate = z.infer<typeof CalendarDate>;

/** A line of the cashback terms, like "Cashback is valid for **365 days from the date of issuance**.": plain text, with bold runs between `**` that must close. */
export const CashbackTermLine = z
  .string()
  .trim()
  .min(1)
  .max(CASHBACK_TERMS.lineLength)
  .refine(boldCloses, 'a bold run (**) must close')
  .brand<'CashbackTermLine'>();
export type CashbackTermLine = z.infer<typeof CashbackTermLine>;

/** One language's cashback terms: the title, the short summary the cashback (i) opens, the numbered points of the full terms and the line closing them. */
export const CashbackTermsText = z.object({
  title: z.string().trim().min(1).max(CASHBACK_TERMS.titleLength).brand<'CashbackTermsTitle'>(),
  summary: z.array(CashbackTermLine).min(1).max(CASHBACK_TERMS.summaryLines),
  points: z.array(CashbackTermLine).min(1).max(CASHBACK_TERMS.points),
  closing: CashbackTermLine.optional(),
});

/** The group's cashback terms (cashback-terms.values.ts): English required, Malay and Chinese optional (a page in either reads the English until set), and the date they were last updated, shown on the full terms. */
export const CashbackTerms = z.object({
  updatedOn: CalendarDate,
  en: CashbackTermsText,
  ms: CashbackTermsText.optional(),
  zh: CashbackTermsText.optional(),
});
export type CashbackTerms = z.infer<typeof CashbackTerms>;

/** How automatic offers that all apply to one bill combine (CONTEXT "Combining rule"). */
export const OfferCombining = z.enum(OFFER_COMBINING);
export type OfferCombining = z.infer<typeof OfferCombining>;

export const CrmSettings = z.object({
  /** Per-client configuration (spec, CRM at the pilot, item 3). SMS until Meta verification lands (Q11.3). */
  channel: MarketingChannel,
  codeTtlMinutes: z.number().int().min(1).max(60),
  maxAttempts: z.number().int().min(1).max(10),
  /** Seconds one phone waits between code requests; the page counts the button down ("Send again in 25 s"). Earlier, `start sign-up` refuses `resend too soon` with the seconds left. */
  resendAfterSeconds: ResendAfterSeconds.default(30),
  /** Codes one phone may ask for in any `codeWindowMinutes`; past it `too many codes` names the real wait, to the minute, never a flat lockout. */
  maxCodesPerWindow: MaxCodesPerWindow.default(5),
  codeWindowMinutes: CodeWindowMinutes.default(10),
  /** The group's codes per market day across every phone, a guard against SMS pumping: past it `start sign-up` refuses `code budget spent` until the next day. Settings stored before it existed hold the default (values.ts). */
  maxCodesPerDay: MaxCodesPerDay.default(2_000),
  /** The PDPA notice version the page shows; `join` must quote it (ruling 5). NGJ owns the wording. */
  noticeVersion: NoticeVersion,
  /** The group's default terms and conditions: a new voucher starts with them, and an offer published without its own is given them, so a voucher keeps the terms it was given under. */
  voucherConditions: VoucherConditions.default([]),
  /** A brand's own default terms, used instead of the group's for a voucher of that brand. */
  brandConditions: BrandConditions.default([]),
  points: LegacyPointsRules.optional(),
  pictures: MembershipPictures.optional(),
  /** The market date the staff's Members dashboard counts from (members who joined, sign-ups started): a launch day that leaves the trial weeks out. Left out, it counts from the first. */
  countFrom: CalendarDate.optional(),
  /** The cashback terms a member reads behind the cashback (i) and on their own page; left out, the (i) is not shown. */
  cashbackTerms: CashbackTerms.optional(),
  /**
   * How long a kiosk's hold on a member's voucher or a cash voucher card stands after the kiosk goes quiet (Joel
   * 2026-11-19: 330 s, 5.5 minutes): counted from the hold or the kiosk's last `keep draft holds`, which it sends on
   * the diner's taps at most once a minute. Past it the hold lapses (the sweep, or the next order that wants it) unless
   * a payment attempt pinned it. Each hold keeps the window it was taken under (`voucher held` carries it), so a change
   * moves no live hold. One setting for both kinds of hold, a member's voucher and a cash voucher card.
   * Settings stored before it existed hold the default (values.ts).
   */
  voucherHoldSeconds: VoucherHoldSeconds.default(330),
  /** How automatic offers that all apply to one bill combine (CONTEXT "Combining rule"): the owner's, for the whole business (`set combining rule`). Left out until the owner sets it: the first of OFFER_COMBINING is in force then. */
  combiningRule: OfferCombining.optional(),
});
export type CrmSettings = z.infer<typeof CrmSettings>;

/** Delivery outcomes the process reports. `no phone on record` covers a challenge swept before the send. */
export const DeliveryFailure = z.enum(['gateway down', 'number rejected', 'channel not configured', 'timed out', 'no phone on record']);
export type DeliveryFailure = z.infer<typeof DeliveryFailure>;

/** How a person joined: a plain sign-up (the poster or the page), an event QR, a voucher station's draw, a printed card or a member's invite. */
export const JoinRoute = z.enum(['sign-up', 'event QR', 'draw', 'printed card', 'referral']);
export type JoinRoute = z.infer<typeof JoinRoute>;

export const OfferName = z.string().trim().min(1).max(60).brand<'OfferName'>();
export type OfferName = z.infer<typeof OfferName>;

export const ItemName = z.string().trim().min(1).max(60).brand<'ItemName'>();
export type ItemName = z.infer<typeof ItemName>;


export const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).brand<'ClockTime'>();
export type ClockTime = z.infer<typeof ClockTime>;

export const Weekday = z.enum(WEEKDAYS);
export type Weekday = z.infer<typeof Weekday>;

export const Window = z.object({
  weekdays: z.array(Weekday).min(1).max(7),
  hours: z.object({ from: ClockTime, until: ClockTime }).refine((h) => h.from < h.until, 'hours end after they start').nullable(),
});
export type Window = z.infer<typeof Window>;

export const Benefit = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('amount off'), sen: z.number().int().min(1) }),
  z.object({ kind: z.literal('percent off'), percent: z.number().int().min(1).max(100), capSen: z.number().int().min(1).nullable() }),
  z.object({ kind: z.literal('free item'), item: ItemName }),
  z.object({ kind: z.literal('free grams'), grams: z.number().int().min(1) }),
]);
export type Benefit = z.infer<typeof Benefit>;

export const Validity = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('days'), days: z.number().int().min(1) }),
  z.object({ kind: z.literal('until'), date: CalendarDate }),
  z.object({ kind: z.literal('no end') }),
]);
export type Validity = z.infer<typeof Validity>;

export const OrderType = z.enum(ORDER_TYPES);
export type OrderType = z.infer<typeof OrderType>;

const namedOnce = (types: readonly OrderType[]) => new Set(types).size === types.length;

/** The order types a cash voucher run's cards, or an offer's vouchers, work for: dine in, takeaway or both, each named once, never none. */
export const OrderTypes = z.array(OrderType).min(1).max(ORDER_TYPES.length).refine(namedOnce, 'an order type is named once');
export type OrderTypes = z.infer<typeof OrderTypes>;

/** An offer's terms as published (the `publish offer` body takes OfferTermsSent). */
const OfferTermsShape = z.object({
  benefit: Benefit,
  window: Window.nullable(),
  minSpendSen: z.number().int().min(1).nullable(),
  /** The least weight the bill's bowl must reach, like 200 g for a free 100 g; left out for none. */
  minSpendGrams: z.number().int().min(1).optional(),
  foodOnly: z.boolean(),
  validity: Validity,
  startsOn: CalendarDate.nullable(),
  /** Its own terms and conditions as staff set them, none when empty; left out, the decider gives it its brands' (else the group's) default terms. */
  conditions: z.array(TermLine).max(TERM_LINES * BRANDS_WITH_TERMS).optional(),
  /** The brands whose outlets redeem it, named as when the offer was published; left out for every brand. */
  brands: z.array(z.object({ brandId: RecordId, name: BrandName })).min(1).max(20).optional(),
  /** The outlets it is redeemed at, named as when the offer was published; left out for every outlet. */
  outlets: z.array(z.object({ outletId: OutletId, name: OutletName })).min(1).max(50).optional(),
});

/**
 * An offer's terms as stored and read. `orderTypes`: the orders its vouchers work for, in ORDER_TYPES' order.
 * An offer published before the term names none and reads as both, as it always worked; one published since names them.
 */
export const OfferTerms = OfferTermsShape.extend({ orderTypes: OrderTypes.default(() => [...ORDER_TYPES]) });
export type OfferTerms = z.infer<typeof OfferTerms>;

/** An offer's terms as `publish offer` takes them: the order types ticked, at least one, none by default. */
export const OfferTermsSent = OfferTermsShape.extend({
  orderTypes: z
    .array(OrderType, { error: (issue) => (issue.input === undefined ? OFFER_NAMES_ORDER_TYPES : undefined) })
    .min(1, OFFER_NAMES_ORDER_TYPES)
    .max(ORDER_TYPES.length)
    .refine(namedOnce, 'an order type is named once')
    .readonly(),
});

export const OfferRef = z.object({ offerId: RecordId, revision: z.number().int().min(1) });
export type OfferRef = z.infer<typeof OfferRef>;

// --- Automatic offers (design 3.13; CONTEXT "Automatic offer") ------------------

export const DiningMode = z.enum(DINING_MODES);
export type DiningMode = z.infer<typeof DiningMode>;

/** Who an automatic offer is for (CONTEXT "Audience"): anyone, any member, or the members a segment matches when the offer is decided. */
export const Audience = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('anyone') }),
  z.object({ kind: z.literal('members') }),
  z.object({ kind: z.literal('segment'), segmentId: RecordId }),
]);
export type Audience = z.infer<typeof Audience>;

/** What an automatic offer gives: an amount off, a percent off with an optional cap, or one unit of a menu item free (by its id in the menu). */
export const AutomaticBenefit = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('amount off'), sen: z.number().int().min(1) }),
  z.object({ kind: z.literal('percent off'), percent: z.number().int().min(1).max(100), capSen: z.number().int().min(1).nullable() }),
  z.object({ kind: z.literal('free item'), itemId: RecordId }),
]);
export type AutomaticBenefit = z.infer<typeof AutomaticBenefit>;

/** A group step (CONTEXT "Group step"): from this many diners with lines, this reward. */
const GroupStep = z.object({ atLeast: z.number().int().min(AUTOMATIC_OFFER_BOUNDS.stepFrom).max(AUTOMATIC_OFFER_BOUNDS.stepUntil), reward: AutomaticBenefit });

/**
 * One condition of an automatic offer; every one must hold. Open for new kinds: a live condition (CONTEXT "Live
 * condition", deferred) would be one more kind here and one more field of the engine's context, nothing else.
 */
export const Condition = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('at outlets'), outletIds: z.array(OutletId).min(1).max(50) }),
  z.object({ kind: z.literal('dining modes'), modes: z.array(DiningMode).min(1).max(DINING_MODES.length) }),
  /** In the market's clock, at the outlet. */
  z.object({ kind: z.literal('window'), window: Window }),
  z.object({ kind: z.literal('audience'), audience: Audience }),
  /** On the menu lines the offer covers, before any offer. */
  z.object({ kind: z.literal('minimum spend'), sen: z.number().int().min(1) }),
]);
export type Condition = z.infer<typeof Condition>;

/** What an automatic offer gives: one reward, or a reward per group step. */
const AutomaticReward = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('flat'), benefit: AutomaticBenefit }),
  z.object({
    kind: z.literal('group steps'),
    steps: z
      .array(GroupStep)
      .min(1)
      .max(AUTOMATIC_OFFER_BOUNDS.steps)
      .refine((steps) => steps.every((step, i) => i === 0 || step.atLeast > (steps[i - 1]?.atLeast ?? 0)), 'each group step needs more diners than the one before'),
  }),
]);

/**
 * A control group (CONTEXT "Withheld", "Control day"): members, a stable share of the members the offer is for, or
 * days, a stable share of business days at each outlet on which an offer open to anyone is not live.
 */
const OfferControl = z.object({ kind: z.enum(['members', 'days']), percent: z.number().int().min(1).max(AUTOMATIC_OFFER_BOUNDS.controlPercent) });

export const OfferWithheldReason = z.enum(OFFER_WITHHELD_REASONS);
export type OfferWithheldReason = z.infer<typeof OfferWithheldReason>;

const audienceOf = (conditions: readonly Condition[]): Audience => conditions.find((c) => c.kind === 'audience')?.audience ?? { kind: 'anyone' };

/** An automatic offer's terms (CONTEXT "Automatic offer"): conditions, reward, limits, priority, stackable, the days it is valid and its control group. */
const AutomaticTermsShape = z.object({
    conditions: z.array(Condition).max(AUTOMATIC_OFFER_BOUNDS.conditions),
    reward: AutomaticReward,
    limits: z.object({
      /** Needs an audience of members or a segment: a guest is counted by no one. */
      usesPerMember: z.number().int().min(1).nullable(),
      usesInAll: z.number().int().min(1).nullable(),
      budgetSen: z.number().int().min(1).nullable(),
    }),
    /** Higher wins a tie and takes a place first under the four-discount limit; free items always come off first, then higher applies first, except that under best single the best one applies before the other bill discounts. */
    priority: z.number().int().min(0).max(AUTOMATIC_OFFER_BOUNDS.priority),
    stackable: z.boolean(),
    validity: z.object({ from: CalendarDate, until: CalendarDate.nullable() }),
    control: OfferControl.nullable(),
  });
export const AutomaticTerms = AutomaticTermsShape
  .refine((terms) => new Set(terms.conditions.map((c) => c.kind)).size === terms.conditions.length, 'a condition kind is named once')
  .refine((terms) => terms.validity.until === null || terms.validity.until >= terms.validity.from, 'the last day is on or after the first')
  .refine((terms) => terms.limits.usesPerMember === null || audienceOf(terms.conditions).kind !== 'anyone', 'uses per member needs an audience of members')
  .refine((terms) => terms.control?.kind !== 'members' || audienceOf(terms.conditions).kind !== 'anyone', 'a control group of members needs an audience of members')
  .refine((terms) => terms.control?.kind !== 'days' || audienceOf(terms.conditions).kind === 'anyone', 'control days are for an offer open to anyone');
export type AutomaticTerms = z.infer<typeof AutomaticTerms>;

/** What a customer may see of an automatic offer's terms: all but its limits (uses and budget) and its control group, which are the owner's. */
export const PublicTerms = AutomaticTermsShape.omit({ limits: true, control: true });

/** How `publish offer` gives an offer automatically (its alternative to voucher `terms`). */
const GivenAutomatically = z.object({ kind: z.literal('automatically'), terms: AutomaticTerms });

/**
 * Each member diner's part of what an offer took off one bill, a member once: what their uses of it count. A guest's
 * part is in the offer's amount and in no member's.
 */
export const MemberPart = z.object({ memberId: RecordId, sen: z.number().int().min(1) });
const MemberParts = z
  .array(MemberPart)
  .max(AUTOMATIC_OFFER_BOUNDS.diners)
  .refine((members) => new Set(members.map((m) => m.memberId)).size === members.length, 'a member is named once');

/**
 * What an online order records about offers when they are decided (CONTEXT "Offer decision"): the rule that combined
 * them, the ones applied with what each took off, every one the order qualified for with what it alone would have
 * saved, and each one withheld with its reason, for the whole order or for one diner's lines.
 */
export const OfferDecision = z.object({
  rule: OfferCombining,
  /** Each applied offer with what it took off, and each member diner's part of that. */
  applied: z.array(z.object({ offer: OfferRef, sen: z.number().int().min(0), members: MemberParts })),
  qualified: z.array(z.object({ offer: OfferRef, sen: z.number().int().min(0) })),
  withheld: z.array(z.object({ offer: OfferRef, reason: OfferWithheldReason, dinerId: RecordId.nullable() })),
});
export type OfferDecision = z.infer<typeof OfferDecision>;

/** On a republish, whether the unused vouchers already given follow the new revision (`follow`) or keep theirs, the new revision going to new pick-ups only (`keep`). */
export const VouchersGiven = z.enum(['follow', 'keep']);
export type VouchersGiven = z.infer<typeof VouchersGiven>;

export type SegmentRule =
  | { readonly kind: 'everyone' }
  | { readonly kind: 'joined within'; readonly days: number }
  | { readonly kind: 'sleeping'; readonly days: number }
  | { readonly kind: 'visited once only' }
  | { readonly kind: 'regular'; readonly visits: number; readonly withinDays: number }
  | { readonly kind: 'lapsing regular'; readonly visits: number; readonly withinDays: number }
  | { readonly kind: 'redeems vouchers'; readonly atLeast: number }
  | { readonly kind: 'never redeems'; readonly afterIssued: number }
  | { readonly kind: 'visits outlet'; readonly outletId: OutletId }
  | { readonly kind: 'usually visits'; readonly window: Window }
  | { readonly kind: 'consented'; readonly channel: MarketingChannel }
  | { readonly kind: 'all of'; readonly rules: readonly SegmentRule[] }
  | { readonly kind: 'any of'; readonly rules: readonly SegmentRule[] }
  | { readonly kind: 'not'; readonly rule: SegmentRule };

const Days = z.number().int().min(1).max(3650);
const Count = z.number().int().min(1).max(1000);

export const SegmentRule: z.ZodType<SegmentRule> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('everyone') }),
    z.object({ kind: z.literal('joined within'), days: Days }),
    z.object({ kind: z.literal('sleeping'), days: Days }),
    z.object({ kind: z.literal('visited once only') }),
    z.object({ kind: z.literal('regular'), visits: Count, withinDays: Days }),
    z.object({ kind: z.literal('lapsing regular'), visits: Count, withinDays: Days }),
    z.object({ kind: z.literal('redeems vouchers'), atLeast: Count }),
    z.object({ kind: z.literal('never redeems'), afterIssued: Count }),
    z.object({ kind: z.literal('visits outlet'), outletId: OutletId }),
    z.object({ kind: z.literal('usually visits'), window: Window }),
    z.object({ kind: z.literal('consented'), channel: MarketingChannel }),
    z.object({ kind: z.literal('all of'), rules: z.array(SegmentRule).min(1).max(10) }),
    z.object({ kind: z.literal('any of'), rules: z.array(SegmentRule).min(1).max(10) }),
    z.object({ kind: z.literal('not'), rule: SegmentRule }),
  ]),
);

export const ReferralDistribution = z.object({
  kind: z.literal('referral'),
  rewardsPerInviter: z.number().int().min(1).max(100),
  /** When the invite pays: as the friend joins, or at the friend's first voucher used. */
  trigger: z.enum(['on sign-up', 'on first redemption']).default('on first redemption'),
  /** Who it pays: the member who invited, the friend who joined, or both. */
  to: z.enum(['inviter', 'invitee', 'both']).default('inviter'),
});

export const PlacementName = z.string().trim().min(1).max(60).brand<'PlacementName'>();
export type PlacementName = z.infer<typeof PlacementName>;

/**
 * One place a campaign given by link is shown: a poster, a table tent, a post. It has a name the owner reads, its own
 * source tag (so its own link and QR), and optionally one offer of the campaign as its own voucher. A scan of its QR
 * gives its voucher, or the campaign's reward by its rule when it names none, and whoever joins through it carries
 * its tag as their source. The campaign's limit per member counts across its placements. `outletId`: the outlet the
 * placement stands at, which recruits whoever joins through it (`member joined`); left out for one that stands at none.
 */
export const Placement = z.object({ name: PlacementName, source: SourceTag, offer: RecordId.optional(), outletId: OutletId.optional() });
export type Placement = z.infer<typeof Placement>;

export const Distribution = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('on join'),
    /** The routes besides a plain sign-up whose joiners it also gives to. Campaigns set before routes existed gave to plain and invited joiners only. */
    alsoOn: z.array(JoinRoute.exclude(['sign-up'])).max(4).default(['referral']),
  }),
  z.object({
    kind: z.literal('by link'),
    source: SourceTag,
    /** The outlet the campaign's own QR stands at, which recruits whoever joins through it; left out for one that stands at none. */
    outletId: OutletId.optional(),
    /** Its placements, each with its own tag beside the campaign's own. A tag is held by one open campaign, as its own or as a placement's. A campaign set before placements has none. */
    placements: z.array(Placement).max(MAX_PLACEMENTS).optional(),
  }),
  z.object({ kind: z.literal('by draw') }),
  z.object({ kind: z.literal('by card') }),
  z.object({ kind: z.literal('by game') }),
  ReferralDistribution,
  z.object({
    kind: z.literal('to audience'),
    segmentId: RecordId,
    holdoutPercent: z.number().int().min(0).max(50),
    personalise: z.object({ maxSen: z.number().int().min(0) }).nullable(),
    send: MarketingChannel.nullable(),
  }),
]);
export type Distribution = z.infer<typeof Distribution>;

export const EntryWindow = z.object({ from: CalendarDate, until: CalendarDate.nullable(), window: Window.nullable() });
export type EntryWindow = z.infer<typeof EntryWindow>;

/** Which of a campaign's offers a member gets: every one, or one at random (a lucky draw). */
export const CampaignRule = z.enum(['all', 'random one']);
export type CampaignRule = z.infer<typeof CampaignRule>;

export const MAX_CAMPAIGN_OFFERS = 10;

/** A voucher's weight in a campaign that gives one at random: a scan gives it weight / sum of weights of the time. */
export const VoucherWeight = z.number().int().min(1).max(MAX_VOUCHER_WEIGHT);

/** How many vouchers of one offer a campaign issues: once it issued that many, it gives the offer no more. */
export const OfferQuantity = z.number().int().min(1).max(MAX_OFFER_QUANTITY);

export const Campaign = z.object({
  name: OfferName,
  distribution: Distribution,
  rule: CampaignRule.default('all'),
  /** How many times one member may take this campaign's reward: once by default; null for no limit (collectible cards). */
  limitPerMember: z.number().int().min(1).nullable().default(1),
  /**
   * Whether limitPerMember counts every take of the campaign, whichever of its QR codes it came by (a
   * voucher's own QR included): off by default, a voucher's own QR counts per voucher (voucher A's QR and
   * then B's give both). On, with the default limit of 1 a member gets one voucher of the campaign in all
   * and is refused 'already entered' at another of its QR codes; with a limit of N, N in all; with no
   * limit it changes nothing. It changes only a campaign given by link through its vouchers' own QRs: a
   * campaign's link, draw and card already count per campaign.
   */
  onePerMember: z.boolean().default(false),
  entry: EntryWindow,
  cap: z.number().int().min(1).nullable(),
  budgetSen: z.number().int().min(1).nullable(),
});
export type Campaign = z.infer<typeof Campaign>;

export const Why = z.discriminatedUnion('kind', [
  /** `via`: the route the member joined through, for a joining voucher. */
  z.object({ kind: z.literal('joined'), via: JoinRoute.optional() }),
  /** `utm`: the utm triple of the link it came by, when it had one. */
  z.object({ kind: z.literal('entered'), source: SourceTag, utm: Utm.optional() }),
  z.object({ kind: z.literal('drawn'), stationId: StationId }),
  z.object({ kind: z.literal('card'), printRunId: RecordId }),
  z.object({ kind: z.literal('referral'), friendId: RecordId }),
  /** The friend's own reward for joining through an invite. */
  z.object({ kind: z.literal('referred'), inviterId: RecordId }),
  z.object({ kind: z.literal('audience'), runId: RecordId, segmentId: RecordId, revision: z.number().int().min(1), rule: SegmentRule }),
  z.object({ kind: z.literal('game'), guessId: RecordId, playedOn: CalendarDate }),
]);
export type Why = z.infer<typeof Why>;

export const PersonaliseFeature = z.enum(PERSONALISE_FEATURES);
export const PersonaliseReason = z.enum(PERSONALISE_REASONS);
export const Personalisation = z.object({
  policy: z.object({ name: z.enum(PERSONALISE_POLICIES), revision: z.number().int().min(1) }),
  features: z.partialRecord(PersonaliseFeature, z.number()),
  reasons: z.array(PersonaliseReason).min(1).max(PERSONALISE_REASONS.length),
});
export type Personalisation = z.infer<typeof Personalisation>;

export const WithheldReason = z.enum(['campaign not open', 'campaign ended', 'campaign full', 'over budget', 'already entered', 'reward cap reached', 'holdout', 'no consent', 'draw used', 'card used', 'card void']);
export type WithheldReason = z.infer<typeof WithheldReason>;


// --- The commands ---------------------------------------------------------

/** The sign-up a caller names: in small letters, as the answer to `start sign-up` spelled it. RecordId also takes capitals, for what is stored with them. */
const ChallengeNamed = RecordId.refine((id) => id === id.toLowerCase(), 'a challenge id is written in small letters');

/**
 * Ask for a code. The phone goes to the `phone challenge` record, never to an
 * event; the challenge id is the record's id. The answer is the same whether
 * or not the phone is already a member, and the code is always sent: the
 * public page must not tell a stranger which numbers are members.
 */
export const StartSignUp = defineCommand({
  kind: 'start sign-up',
  intent: 'Ask for a one-time code for a phone number; the answer names a challenge id.',
  actorKinds: ['customer', 'staff'],
  /** An owner or an outlet manager signs a person up at the counter; it acts on no outlet (staff-roles section 2: shared). */
  staff: SHARED_GATE,
  logged: ['source'],
  /** `offer`: the voucher a voucher's own QR names, one of its campaign's (the `source`); the rest of its campaign's are not given. */
  schema: z
    .object({ phone: PhoneInput, source: SourceTag, utm: Utm.optional(), offer: RecordId.optional(), printRun: RecordId.optional(), card: CardCode.optional() })
    .refine((body) => (body.card === undefined) === (body.printRun === undefined), 'a card comes with its print run'),
});

/** Issued by the send-sign-up-code process with a system actor. The code hash rides here, into the record, never into an event. */
export const RecordSignUpCodeDelivery = defineCommand({
  kind: 'record sign-up code delivery',
  intent: 'The send-sign-up-code process reports what the one-time code adapter did.',
  actorKinds: ['system'],
  schema: z.object({
    challengeId: RecordId,
    /** The `start sign-up` whose code this delivery is (the command id on its `sign-up code requested`): only it clears the challenge's pending request. */
    request: CommandId,
    delivery: z.discriminatedUnion('status', [
      z.object({ status: z.literal('sent'), channel: MarketingChannel, codeHash: CodeHash }),
      z.object({ status: z.literal('not delivered'), channel: MarketingChannel, reason: DeliveryFailure }),
    ]),
  }),
});

/**
 * An outlet manager or the owner unlocks a phone from the command centre: its
 * wrong guesses and the codes it was sent today are forgotten and the code in
 * play is voided, so the phone asks for a new code at once (Joel, 2026-11-27:
 * there is no staffed counter, the command centre is the manager's tool). The
 * phone goes to the record lookup, never to the event, which names the
 * challenge; its envelope keeps who unlocked and when.
 */
export const UnlockSignUpPhone = defineCommand({
  kind: 'unlock sign-up phone',
  intent: 'Let a phone locked out of sign-up codes, by its wrong guesses or by the codes it was sent, ask for a new code at once.',
  actorKinds: ['staff'],
  staff: SHARED_GATE,
  schema: z.object({ phone: PhoneInput }),
});

/**
 * Issued once per group by the tighten-sign-up-code-limits schedule (Joel,
 * 2026-11-27): a group's stored settings keep the code limits they were saved
 * with, so this brings each one no looser than DEFAULT_CRM_SETTINGS.
 */
export const TightenSignUpCodeLimits = defineCommand({
  kind: 'tighten sign-up code limits',
  intent: "Bring the group's stored one-time code limits no looser than the defaults: the code's life, the wrong guesses, the codes per phone per window and the day's budget; a limit already tighter stays.",
  actorKinds: ['system'],
  schema: z.object({}),
});

/**
 * The code on its own, from the code page: a right code marks the challenge
 * verified for this browser's member pass (only its hash is kept), so the
 * details page can `join` with no code. It does not use the code up: a phone
 * that is already a member then signs in with the same code. A wrong code is
 * an accepted decision (`sign-up code rejected`), as in `join`.
 */
export const VerifySignUpCode = defineCommand({
  kind: 'verify sign-up code',
  intent: 'Check the one-time code of a challenge on its own and mark the challenge verified for the browser that typed it; the answer says whether the phone is already a member.',
  actorKinds: ['customer', 'staff'],
  /** An owner or an outlet manager signs a person up at the counter; it acts on no outlet (staff-roles section 2: shared). */
  staff: SHARED_GATE,
  schema: z.object({ challengeId: ChallengeNamed, code: SignUpCode, pass: MemberPass }),
});

/**
 * The sign-up itself: the code (or a challenge verified for this pass), the
 * details and the consent in one command. No phone field: the phone is the one the challenge holds, so
 * "verified phone" is true by construction, not by a check. A wrong code is an
 * accepted decision (`sign-up code rejected`), so the attempt count persists.
 */
export const Join = defineCommand({
  kind: 'join',
  intent: "Check the code and make the challenge phone a member: name, gender, birthday and year of birth, consent, the language of the page they joined on, and the vouchers of the campaign behind the link or draw it came by, else of the campaigns that give on joining.",
  actorKinds: ['customer', 'staff'],
  /** An owner or an outlet manager signs a person up at the counter; it acts on no outlet (staff-roles section 2: shared). */
  staff: SHARED_GATE,
  schema: z.object({
    challengeId: ChallengeNamed,
    /** Left out when the challenge was verified by `verify sign-up code` for `pass`; a page loaded before the code page sends it. */
    code: SignUpCode.optional(),
    name: PersonName,
    gender: Gender,
    birthday: DayMonth,
    yearOfBirth: YearOfBirth,
    consent: ConsentInput,
    /** The language of the page the person joined on, asked nothing: later messages go out in it. */
    language: LanguageCode,
    pass: MemberPass.optional(),
    invite: InviteCode.optional(),
    draw: RecordId.optional(),
    printRun: RecordId.optional(),
    card: CardCode.optional(),
  }),
});

export const WithdrawConsent = defineCommand({
  kind: 'withdraw consent',
  intent: 'Withdraw marketing consent for one marketing channel, each on its own (ruling 5).',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ memberId: RecordId, channel: MarketingChannel }),
});

/**
 * PDPA erasure of one member (ruling 8): the member record's phone, name and
 * birthday are deleted, a phone challenge holding the phone too, and the
 * keyed hash of the phone stays, so the phone cannot claim a second opening
 * voucher. The log stands; its events name the member by id only. Staff only:
 * the spec names no customer self-service, and an erasure cannot be undone.
 */
export const EraseMember = defineCommand({
  kind: 'erase member',
  intent: "Erase a member's phone, name and birthday; keep the keyed hash of the phone so it gets no second opening voucher (ruling 8).",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ memberId: RecordId }),
});

/**
 * Why a manager is shown members' details: the Members page's rows on
 * screen, a filter over them, or an export. `export` is kept for a page
 * opened before `export members` shipped, which still sends it (gender, year
 * of birth and birthday month only, the phone masked); the page now sends
 * `export members` instead. Drop it from the command once no such page can
 * be open; the event keeps it, for the log's older events.
 */
export const RevealPurpose = z.enum(['page', 'filter', 'export']);
export type RevealPurpose = z.infer<typeof RevealPurpose>;

/**
 * What a filter or an export matches on, for the cloud to match against the
 * member records: criteria, never a person's values, so plain literal unions
 * numbers and flags, not personal(). An empty filter matches every member.
 * Years of birth bound an age band at the page's business date. `noGender`,
 * `noYearOfBirth` and `noBirthMonth` match the members who did not give it;
 * the page no longer offers them (sign-up asks all three).
 */
export const MemberDetailsFilter = z
  .object({
    gender: z.enum(GENDERS).optional(),
    bornFrom: z.number().int().min(YEAR_OF_BIRTH_BOUNDS.min).max(YEAR_OF_BIRTH_BOUNDS.max).optional(),
    bornUntil: z.number().int().min(YEAR_OF_BIRTH_BOUNDS.min).max(YEAR_OF_BIRTH_BOUNDS.max).optional(),
    birthMonth: z.number().int().min(1).max(12).optional(),
    noGender: z.literal(true).optional(),
    noYearOfBirth: z.literal(true).optional(),
    noBirthMonth: z.literal(true).optional(),
  })
  .refine((filter) => filter.bornFrom === undefined || filter.bornUntil === undefined || filter.bornFrom <= filter.bornUntil, 'born from is not after born until');
export type MemberDetailsFilter = z.infer<typeof MemberDetailsFilter>;

/**
 * A manager reads the gender, year of birth and birthday month of
 * members: the Members page's personal columns (`page`, the ids on screen),
 * a filter on them (`filter`: the cloud matches the member records against
 * `filter` on the server, so the browser never holds every member's
 * details, and answers the matching ids a page at a time from `after`), or
 * an export (`export`: the ids the page's other filters let through, a page
 * at a time, narrowed on the server by `filter` when it names one, so only
 * the members exported are revealed; `last` on its final page). Each reveal is an event naming what was shown and, on its
 * envelope, who and when: the PDPA trail of who saw whose personal data. The
 * values never enter the log; the cloud reads them from the member record
 * onto the accepted answer. A manager only (the default staff role): a
 * cashier is not allowed, at the cloud, not just hidden on the page. An
 * erased member's id is accepted: erasure deleted the record's data, so the
 * answer holds nothing for it, and the event still names it, so the trail is
 * whole. `not a member` is only for an id that never joined.
 */
export const RevealMemberDetails = defineCommand({
  kind: 'reveal member details',
  intent: "Show a manager the gender, year of birth and birthday month of members on screen, or of those a filter or an export matches, recording who saw whose (the PDPA trail); a cashier is not allowed.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z
    .object({
      purpose: RevealPurpose,
      /** `page`: the rows on screen. `export`: this page of the members to export, before `filter` narrows them. */
      memberIds: z.array(RecordId).min(1).max(MAX_REVEAL).optional(),
      /** `filter` (required) and `export` (optional) only. */
      filter: MemberDetailsFilter.optional(),
      /** `filter` only: the page of matches after this member id (members newest first, as the list). */
      after: RecordId.optional(),
      /** `filter` and `export`: one id the page mints per filter applied or export, sent with each of its pages, so the trail groups them; the page's grouping, which the cloud records as sent and does not check. */
      revealId: RecordId.optional(),
      /** `export` only: this is the export's final page (absent: it is). */
      last: z.boolean().optional(),
    })
    .refine((body) => {
      switch (body.purpose) {
        case 'page':
          return body.memberIds !== undefined && body.filter === undefined && body.after === undefined && body.revealId === undefined && body.last === undefined;
        case 'filter':
          return body.filter !== undefined && body.memberIds === undefined && body.revealId !== undefined && body.last === undefined;
        case 'export':
          return body.memberIds !== undefined && body.revealId !== undefined && body.after === undefined;
      }
    }, 'a page names its member ids; a filter names its filter and its reveal id; an export names its member ids and its reveal id, and may name a filter'),
});

/**
 * A manager reads one member's full phone: the Show control on that
 * member's row of the Members page, or in their details. One member a
 * command, so the trail says exactly whose phone was seen: its event names
 * the member and, on its envelope, who and when. The phone never enters the
 * log; the cloud reads it from the member record onto the accepted answer. A
 * manager only (the default staff role): a cashier is not allowed, at the
 * cloud, not just hidden on the page. An erased member has no phone left to
 * show, so theirs is refused and nothing is recorded as shown.
 */
export const RevealMemberPhone = defineCommand({
  kind: 'reveal member phone',
  intent: "Show a manager one member's full phone, recording who saw whose (the PDPA trail); a cashier is not allowed.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ memberId: RecordId }),
});

/**
 * A manager takes the members out in a file: the Members page's Export to
 * Excel. The ids the page's other filters let through, a page at a time
 * under one `exportId`, narrowed on the server by `filter` when it names
 * one, so only the members exported are read; `last` on its final page.
 * Its event is the PDPA trail of who exported whom: the member ids and how
 * many, and on its envelope who and when. The values (the full phone,
 * gender, year of birth and the birthday's day and month) never enter the
 * log; the cloud reads them from the member record onto the accepted
 * answer. A manager only (the default staff role): a cashier is not
 * allowed, at the cloud, not just hidden on the page. An erased member
 * matches nothing (erasure deleted the record's data), so an export never
 * names one and their row of the file stays blank.
 */
export const ExportMembers = defineCommand({
  kind: 'export members',
  intent: "Give a manager the full phone, gender, year of birth and birthday of the members an export lists, recording who exported whom (the PDPA trail); a cashier is not allowed.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({
    /** This page of the members to export, before `filter` narrows them. */
    memberIds: z.array(RecordId).min(1).max(MAX_REVEAL),
    filter: MemberDetailsFilter.optional(),
    /** One id the page mints per export, sent with each of its pages, so the trail groups them; the page's grouping, which the cloud records as sent and does not check. */
    exportId: RecordId,
    /** This is the export's final page (absent: it is). */
    last: z.boolean().optional(),
  }),
});

/**
 * A manager took the given vouchers list out in a file (Export on the Given vouchers tab). The page holds the rows
 * already (member numbers and masked phones only, never a full phone, and a cash card's serial, never its code), so the
 * command only records the export: `count`, the rows the search and filters let through, under one `exportId` the page
 * mints, with who and when on the envelope. Nothing to refuse. A manager only: a cashier is not allowed, at the cloud,
 * not just hidden on the page.
 */
export const ExportVouchers = defineCommand({
  kind: 'export vouchers',
  intent: 'Record that a manager exported the given vouchers list to a file, and how many rows it held; a cashier is not allowed.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({
    exportId: RecordId,
    count: z.number().int().min(0),
  }),
});

export const ChangeCrmSettings = defineCommand({
  kind: 'change crm settings',
  intent: "Set the one-time code channel, limits, the current notice version and the default terms and conditions for new vouchers, for the group; the daily code budget, the per-phone code limits and terms it leaves out, the cashback terms and the member page's pictures stay as they are.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({
    settings: CrmSettings.omit({ countFrom: true, cashbackTerms: true, points: true, pictures: true, combiningRule: true }).extend({
      maxCodesPerDay: MaxCodesPerDay.optional(),
      resendAfterSeconds: ResendAfterSeconds.optional(),
      maxCodesPerWindow: MaxCodesPerWindow.optional(),
      codeWindowMinutes: CodeWindowMinutes.optional(),
      voucherHoldSeconds: VoucherHoldSeconds.optional(),
      voucherConditions: VoucherConditions.optional(),
      brandConditions: BrandConditions.optional(),
    }),
  }),
});

export const SetVoucherConditions = defineCommand({
  kind: 'set voucher conditions',
  intent: "Set the default terms and conditions for new vouchers, the group's and each brand's own, leaving the group's other CRM settings as they are in force.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: CrmSettings.pick({ voucherConditions: true, brandConditions: true }),
});

export const SetCountStart = defineCommand({
  kind: 'set count start',
  intent: "Set the market date the staff's Members dashboard counts from: members who joined and sign-ups started before it are left out of its figures, the funnel and the members by source and by date, so a launch day starts from nothing. Left out, the dashboard counts from the first again. The group's other CRM settings stay as they are.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ countFrom: CalendarDate.optional() }),
});

export const SetCashbackTerms = defineCommand({
  kind: 'set cashback terms',
  intent: "Set the cashback terms a member reads: the short summary behind the cashback (i) on the member card and the full numbered terms on their own public page, in English and, when given, Malay and Chinese, with the date they were last updated. Left out, the terms are taken off and the card shows no (i). The group's other CRM settings stay as they are.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ terms: CashbackTerms.optional() }),
});

export const SetMembershipPictures = defineCommand({
  kind: 'set membership pictures',
  intent: "Set the member page's pictures: beside the cashback, on the info button, the mascot the card shows in the tier badge's place, on the Rewards store row and behind the invite card. One left out keeps the picture in force; null takes it off. The group's other CRM settings stay as they are.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ pictures: z.object({ cashbackIcon: MediaId.nullable().optional(), infoIcon: MediaId.nullable().optional(), mascot: MediaId.nullable().optional(), storeIcon: MediaId.nullable().optional(), inviteArt: MediaId.nullable().optional() }) }),
});

export const PublishProgramme = defineCommand({
  kind: 'publish programme',
  intent: "Publish the group's membership programme, whole, as its next revision, in force at once: the rounding, how long a bill's reward can be collected, the most one bill earns, and the tiers in order, each with the spend that reaches it and what it gives. A tier id the programme does not hold adds a tier; one left out removes it, and `moves` says which tier its members go to. `expected` is the revision it was written from (0 for the first), so a change made meanwhile is never overwritten.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ expected: z.number().int().min(0), programme: ProgrammeRules, moves: z.array(TierMove).max(MAX_TIERS).default([]) }),
});

/** A member's number: short, in digits, given in the order members join, for staff to type or read out at the counter and on a support call. */
export const MemberNumber = z.number().int().min(1).max(9_999_999).brand<'MemberNumber'>();
export type MemberNumber = z.infer<typeof MemberNumber>;

export const NumberMember = defineCommand({
  kind: 'number member',
  intent: 'Give a member who joined before member numbers were given the next member number, once: a one-time backfill, run over the members in the order they joined.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ memberId: RecordId }),
});

export const PublishOffer = defineCommand({
  kind: 'publish offer',
  intent: 'Add an offer to the catalogue, or publish the next revision of one: what it gives and its terms. By voucher, its terms name the order types its vouchers work for (dine in, takeaway or both, at least one, with no default). Automatically, its terms are conditions (outlets, dining modes, a window, an audience, a minimum spend), a reward (flat or by group steps), limits, a priority, stackable, the days it is valid and a control group, and it applies with no voucher; an offer keeps the way it is given. The open campaigns that give it give the new revision from then on; its unused vouchers already given follow it too, unless vouchersGiven is keep (left out, they follow).',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  /** `terms` gives it by voucher; `given` (kind automatically) gives it to every order that meets its conditions, with no voucher. One of the two. */
  schema: z
    .object({ offerId: RecordId.optional(), name: OfferName, terms: OfferTermsSent.optional(), given: GivenAutomatically.optional(), vouchersGiven: VouchersGiven.optional() })
    .refine((body) => (body.terms === undefined) !== (body.given === undefined), 'an offer is given by voucher (terms) or automatically (given), one of the two')
    .refine((body) => body.given === undefined || body.vouchersGiven === undefined, 'an automatic offer gives no vouchers'),
});

export const SetCombiningRule = defineCommand({
  kind: 'set combining rule',
  intent: "Set how automatic offers that all apply to one bill combine, for the whole business: the best single offer (plus any stackable one), added (their rates add and apply once to the menu lines) or compounded (each on what the one before left). Orders whose offers were already decided keep theirs; the group's other CRM settings stay as they are.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ rule: OfferCombining }),
});

export const ArchiveOffer = defineCommand({
  kind: 'archive offer',
  intent: 'Take an offer out of the catalogue: no campaign may give it from now on; issued vouchers stand.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ offerId: RecordId }),
});

export const SetCampaign = defineCommand({
  kind: 'set campaign',
  intent: 'Create a campaign, or revise one: the offers it gives at their current revisions and its rule for them (a weight per offer when it gives one at random, and how many of each to issue), how members get them, when, how many, and its budget.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  /** `weights`: one per offer, in the order of `offerIds`; without them every offer weighs 1. `quantities` the same, null for no cap. */
  schema: z
    .object({ campaignId: RecordId.optional(), offerIds: z.array(RecordId).min(1).max(MAX_CAMPAIGN_OFFERS), weights: z.array(VoucherWeight).max(MAX_CAMPAIGN_OFFERS).optional(), quantities: z.array(OfferQuantity.nullable()).max(MAX_CAMPAIGN_OFFERS).optional(), campaign: Campaign })
    .refine((body) => body.weights === undefined || body.weights.length === body.offerIds.length, 'give one weight per offer, in the order of the offers')
    .refine((body) => body.quantities === undefined || body.quantities.length === body.offerIds.length, 'give one quantity per offer, in the order of the offers'),
});

export const EndCampaign = defineCommand({
  kind: 'end campaign',
  intent: 'Stop a campaign giving vouchers now; vouchers it gave stay usable.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ campaignId: RecordId }),
});

export const SignInMember = defineCommand({
  kind: 'sign in member',
  intent: "A member proves the phone with the code on a new device: the browser's member pass replaces the old one, and the campaign of the link or draw it came by gives its vouchers.",
  actorKinds: ['customer'],
  schema: z.object({ challengeId: ChallengeNamed, code: SignUpCode, pass: MemberPass, draw: RecordId.optional(), printRun: RecordId.optional(), card: CardCode.optional() }),
});

export const EnterCampaign = defineCommand({
  kind: 'enter campaign',
  intent: "A member whose pass is known takes the vouchers of the campaign behind a link (or the one voucher a voucher's own QR names), of a draw or of a printed card, with no code.",
  actorKinds: ['member'],
  logged: ['source'],
  schema: z
    .object({ source: SourceTag.optional(), utm: Utm.optional(), offer: RecordId.optional(), draw: RecordId.optional(), printRun: RecordId.optional(), card: CardCode.optional() })
    .refine((body) => [body.source, body.draw, body.card].filter((given) => given !== undefined).length === 1 && (body.card === undefined) === (body.printRun === undefined), 'give one of: the source of a link, a draw, or a card with its print run')
    .refine((body) => body.offer === undefined || body.source !== undefined, 'a voucher (offer) comes with the source of its link'),
});

/**
 * The public join page was opened (R-018): the first moment makan-os can know
 * a diner holds a card, before any phone is typed. A valid printed card's
 * code becomes `card scanned`, at most once per card per minute (the manifest
 * entry is `deferred`: decided without the stream lock, its event kept once
 * per card and minute until the dispatcher appends it); an unknown or voided code is
 * refused, and a shared link or a draw is answered with nothing, so either
 * lands in the command outcome log only. A `customer` always: no member, no phone.
 */
export const OpenJoinPage = defineCommand({
  kind: 'open join page',
  intent: 'The public join page was opened from a link, a draw or a printed card: a valid card is recorded as scanned, at most once a minute; anything else only in the command outcome log.',
  actorKinds: ['customer'],
  logged: ['source'],
  schema: z
    .object({ source: SourceTag, draw: RecordId.optional(), printRun: RecordId.optional(), card: CardCode.optional() })
    .refine((body) => (body.card === undefined) === (body.printRun === undefined), 'a card comes with its print run'),
});

export const ViewVoucher = defineCommand({
  kind: 'view voucher',
  intent: 'The member page showed a voucher to its member; the first time is recorded.',
  actorKinds: ['member'],
  schema: z.object({ voucherId: RecordId }),
});

export const RevokeReason = z.enum(['issued in error', 'abuse', 'goodwill replaced']);
export type RevokeReason = z.infer<typeof RevokeReason>;

export const IdentifyMember = defineCommand({
  kind: 'identify member',
  intent: 'Staff signed in at a cashier station, or a kiosk itself through its station login (station sync, online only), scan a member QR: the member it names and their member number, at that station and its outlet.',
  actorKinds: ['staff', 'device'],
  /** At the counter of the station the request comes through: an outlet manager only at their own outlets' (staff-roles Q3). */
  staff: COUNTER_GATE,
  schema: z.object({
    pass: MemberPass,
    /** A kiosk's draft the scan is for: its identification is then bound to this kiosk and this draft, and good for the draft's life (kiosk-vouchers section 4). Left out at a cashier station. */
    draftId: RecordId.optional(),
  }),
});

export const RedeemVoucher = defineCommand({
  kind: 'redeem voucher',
  intent: 'Use one voucher of the member just identified, after staff confirmed its terms: once, at the cashier station of the identification.',
  actorKinds: ['staff'],
  /** At the counter of the station the request comes through: an outlet manager only at their own outlets' (staff-roles Q3). */
  staff: COUNTER_GATE,
  schema: z.object({ identificationId: RecordId, voucherId: RecordId }),
});

export const RevokeVoucher = defineCommand({
  kind: 'revoke voucher',
  intent: 'Take back a voucher that was not used, with the reason. A kiosk order holding it loses its hold at once; a payment that order already started still redeems it.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ voucherId: RecordId, reason: RevokeReason }),
});

export const LapseVouchers = defineCommand({
  kind: 'lapse vouchers',
  intent: 'Record as lapsed every voucher whose last day was this date and that was neither redeemed nor revoked. The cloud issues it on a schedule.',
  actorKinds: ['system'],
  schema: z.object({ date: CalendarDate }),
});

export const SegmentName = z.string().trim().min(1).max(60).brand<'SegmentName'>();
export type SegmentName = z.infer<typeof SegmentName>;

export const DefineSegment = defineCommand({
  kind: 'define segment',
  intent: 'Name a rule over member activity, or revise one: who a campaign to an audience reaches.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ segmentId: RecordId.optional(), name: SegmentName, rule: SegmentRule }),
});

export const StartCampaignRun = defineCommand({
  kind: 'start campaign run',
  intent: "Issue a campaign to its segment's members now: the rule as it stands, a control group held back, each voucher personalised when the campaign says so.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ campaignId: RecordId }),
});

export const IssueCampaignVoucher = defineCommand({
  kind: 'issue campaign voucher',
  intent: 'The campaign run proposes one member; the decider checks the segment, the consent, the control group, the cap, the budget and the bounds, and issues or withholds.',
  actorKinds: ['system'],
  schema: z.object({
    runId: RecordId,
    memberId: RecordId,
    choice: z.object({ benefit: Benefit, personalisation: Personalisation }).nullable(),
  }),
});

export const AdvanceCampaignRun = defineCommand({
  kind: 'advance campaign run',
  intent: 'The campaign run moved past a page of members, or reached the last.',
  actorKinds: ['system'],
  schema: z.object({ runId: RecordId, after: RecordId.nullable(), last: z.boolean() }),
});


export const PrintRunKind = z.enum(PRINT_RUN_KINDS);
export type PrintRunKind = z.infer<typeof PrintRunKind>;

export const CardRange = z.object({ count: z.number().int().min(1).max(MAX_PRINT_RUN_CARDS), offerId: RecordId, label: CardLabel.optional() });

export const PrintCards = defineCommand({
  kind: 'print cards',
  intent: 'Make a print run of cards for a campaign that gives by card: serials of a prefix and a zero-padded number from `first`, ranges each with a count, the offer its cards give and a label. Claim cards (the default kind) take a secret, and each card a single-use code derived from it. Cash voucher cards take no secret: the cloud makes their codes and answers them once; the run names its last day, its first day (the print day unless given) and the order types its cards work for (dine in, takeaway or both, at least one, with no default), none of which changes afterwards.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z
    .object({
      campaignId: RecordId,
      prefix: SerialPrefix,
      digits: z.number().int().min(1).max(8),
      first: z.number().int().min(0).default(1),
      ranges: z.array(CardRange).min(1).max(20),
      kind: PrintRunKind.default('claim card'),
      /** A claim card run's: its cards' codes derive from it. A cash voucher run takes none. */
      secret: PrintSecret.optional(),
      /** A cash voucher run's first and last day its cards work, both inclusive, in the market's calendar; the first is the print day when left out. */
      firstDay: CalendarDate.optional(),
      lastDay: CalendarDate.optional(),
      /** A cash voucher run's: the order types its cards work for. A card scanned on an order of another type is refused. No default: the run names them. */
      orderTypes: OrderTypes.optional(),
      /** Filled by the cloud for a cash voucher run, never by the caller (kit/bearer-code.ts): the keyed hash of each card's code, in serial order. */
      codes: MintedKeys.optional(),
    })
    .refine((body) => (body.kind === 'claim card') === (body.secret !== undefined), 'a claim card run takes a secret, and a cash voucher run takes none')
    .refine((body) => body.kind === 'cash voucher card' || (body.firstDay === undefined && body.lastDay === undefined && body.orderTypes === undefined), 'only a cash voucher run has days and order types')
    .refine((body) => body.kind === 'claim card' || body.lastDay !== undefined, 'a cash voucher run names its last day')
    .refine((body) => body.kind === 'claim card' || body.orderTypes !== undefined, 'a cash voucher run names the order types its cards work for')
    .refine((body) => body.ranges.reduce((sum, range) => sum + range.count, 0) <= MAX_PRINT_RUN_CARDS, `a print run holds at most ${String(MAX_PRINT_RUN_CARDS)} cards`)
    .refine((body) => body.first + body.ranges.reduce((sum, range) => sum + range.count, 0) - 1 < 10 ** body.digits, 'the last serial needs more digits'),
});

export const VoidCards = defineCommand({
  kind: 'void cards',
  intent: 'Void the cards of a print run from one serial number to another (lost or stolen stock): a scan of one is refused as no longer valid.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ printRunId: RecordId, firstSerial: z.number().int().min(0), lastSerial: z.number().int().min(0) }),
});

/** A printed card as the cloud names it once it has swapped the scanned code for it: its print run and its serial. */
export const CardNamed = z.object({ printRunId: RecordId, serial: z.number().int().min(0) });
export type CardNamed = z.infer<typeof CardNamed>;

/**
 * An unattended station asks for a cash voucher card for its draft. The
 * station sends the card's code as scanned (`code`, ten characters, no
 * prefix); the cloud takes it out and fills `card` with the print run and
 * serial its index names, or null for a code it does not know, before the
 * body is parsed (kit/bearer-code.ts). So the code is in no stored command,
 * event, outcome or log, and no caller can name a card it did not scan:
 * whatever a caller puts in `card` is thrown away first.
 */
export const HoldCard = defineCommand({
  kind: 'hold card',
  intent: "An unattended station scanned a cash voucher card: hold it for the station's draft, so no other order can take it, and answer its terms; refused with the reason when the card cannot be used on this order.",
  actorKinds: ['device'],
  schema: z.object({
    draftId: RecordId,
    /** What the customer chose at the start of the order: a card is refused on an order of a type its run does not name. */
    orderType: OrderType,
    /** Filled by the cloud, never by the caller: the card the scanned code names, or null when it names none. */
    card: CardNamed.nullable().optional(),
  }),
});

export const CardReleaseReason = z.enum(CARD_RELEASE_REASONS);
export type CardReleaseReason = z.infer<typeof CardReleaseReason>;

/**
 * A receipt's number as an event or a row keeps it. Unique only with the outlet (fnb-pos ADR 0006), so CRM keys a
 * receipt by both. Loose, so a `card redeemed` stored before the full number was asked for still reads.
 */
export const ReceiptNumber = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9/-]{0,47}$/).brand<'ReceiptNumber'>();
export type ReceiptNumber = z.infer<typeof ReceiptNumber>;

/**
 * A receipt's full number as the bill prints it (`bill issued`.receipt.number): the station, the business date and the
 * counter, `U1-20261118-0001`. The prefix is the station as the bill prints it: payments prints it upper case, and either
 * case is accepted, so a paid bill never fails on it. What a card's and a member's voucher's redeem at payment name.
 */
export const FullReceiptNumber = ReceiptNumber.regex(/^[A-Za-z][A-Za-z0-9-]{0,31}-\d{8}-\d{4,6}$/);

export const RecordOfferUse = defineCommand({
  kind: 'record offer use',
  intent: "An automatic offer took this much off a bill whose payment was captured: record the use, the bill it belongs to and each member diner's part of it (none when no diner was a member), so the offer's limits count it: one use in all and one for each member. Issued by the process that captured the payment, once per offer and bill, as the order's offer decision applied it: the same use told twice records once.",
  actorKinds: ['system'],
  schema: z
    .object({ offerId: RecordId, revision: z.number().int().min(1), billId: RecordId, outletId: OutletId, sen: z.number().int().min(1), members: MemberParts })
    .refine((use) => use.members.reduce((sum, m) => sum + m.sen, 0) <= use.sen, "the members' parts come to more than the use"),
});

/**
 * The station lets a held card go: the order ended unpaid, or the customer
 * took the card off it. The card is named by its print run and serial, from
 * the `card held` answer, never by its code. Safe to send twice, and safe to
 * send late: for a card the draft does not hold it changes nothing.
 */
export const GiveCardBack = defineCommand({
  kind: 'give card back',
  intent: "An unattended station's draft lets go of the cash voucher card it holds, with the reason: the card can be used again, at any station. Changes nothing for a card the draft does not hold.",
  actorKinds: ['device'],
  schema: z.object({ card: CardNamed, draftId: RecordId, reason: CardReleaseReason }),
});

/**
 * The order was confirmed: the card the draft holds is used up, for good.
 * Named by print run and serial, never by code. `discountSen` is what the
 * money engine took off this bill for the card: before tax, never below
 * RM 0.00, in whole sen, so at most the card's face value. Safe to send
 * twice: the same draft and receipt again changes nothing.
 */
export const RedeemCardAtPayment = defineCommand({
  kind: 'redeem card at payment',
  intent: "An unattended station's order was confirmed: use up the cash voucher card its draft holds, once and for good, naming the receipt and the discount the card took off the bill. No member is involved.",
  actorKinds: ['device'],
  schema: z.object({ card: CardNamed, draftId: RecordId, receiptNumber: FullReceiptNumber, discountSen: z.number().int().min(0) }),
});

/**
 * The backstop for a station that died mid-order and never said what became
 * of its card: the cloud issues this on a schedule. Nothing depends on it
 * running on time: a hold past its time already gives way to the next scan.
 * The rule is `lapse voucher holds`': quiet for the hold's `holdSeconds`
 * since taken or last kept unless pinned, or any hold once its business day ended.
 */
export const LapseCardHolds = defineCommand({
  kind: 'lapse card holds',
  intent: 'Record as lapsed every hold on a cash voucher card that has stood longer than a hold lasts with no word from its station, so the card can be used again. The cloud issues it on a schedule.',
  actorKinds: ['system'],
  schema: z.object({}),
});

// --- A member's voucher at the kiosk (fnb-pos docs/spec/kiosk-vouchers.md section 4) ---
// Cloud-decided only: a kiosk sends these through its cloud link and never decides one itself. With no link there is
// no hold, no release decided on the kiosk and no voucher discount (section 6, Joel 2026-11-18): the release and a
// redeem for a bill whose link dropped while its payment was under way wait in the kiosk's outbox.

/**
 * A kiosk holds one of the identified member's vouchers for its draft, so no other order can take it, and is answered
 * the terms it prices with. `identificationId` is the member scan of this kiosk for this draft (`identify member` with
 * the draftId). `replacing` names the voucher the draft holds now, for a swap: the same decision releases it and holds
 * the new one, so a refusal leaves the first held. Safe to resend: the draft that holds it is answered with no new event.
 */
export const HoldVoucher = defineCommand({
  kind: 'hold voucher',
  intent: "A kiosk's draft holds one of the identified member's vouchers, so no other order can take it, and is answered the terms it prices with; refused with the reason when the voucher cannot be used on this order. Cloud only: an offline kiosk holds nothing.",
  actorKinds: ['device'],
  schema: z.object({
    voucherId: RecordId,
    draftId: RecordId,
    identificationId: RecordId,
    /** What the diner chose at the start of the order: a voucher whose offer names other order types is refused. */
    orderType: OrderType,
    /** The voucher this draft holds now, which the same decision releases (`removed`); left out when it holds none. */
    replacing: RecordId.optional(),
  }),
});

export const VoucherReleaseReason = z.enum(VOUCHER_RELEASE_REASONS);
export type VoucherReleaseReason = z.infer<typeof VoucherReleaseReason>;

/** The kiosk's draft lets a held voucher go, with the reason. Safe to resend and safe to send late: for a voucher the draft does not hold it changes nothing. */
export const GiveVoucherBack = defineCommand({
  kind: 'give voucher back',
  intent: "A kiosk's draft lets go of the member's voucher it holds, with the reason: the voucher is usable again at once, at any kiosk. Changes nothing for a voucher the draft does not hold.",
  actorKinds: ['device'],
  schema: z.object({ voucherId: RecordId, draftId: RecordId, reason: VoucherReleaseReason }),
});

/**
 * The bill was issued: the voucher the draft holds is used, for good. Sent by bill-and-receipt's reaction to `bill
 * issued`, keyed by the draft and the receipt's full number, from the outbox when the link was down. `discountSen` is
 * what the money engine took off the bill for the voucher, before tax, in whole sen. Safe to resend: the same draft
 * and receipt again changes nothing.
 */
export const RedeemVoucherAtPayment = defineCommand({
  kind: 'redeem voucher at payment',
  intent: "A kiosk issued a bill with a member's voucher on it: use the voucher up, once and for good, naming the receipt and the discount it took off the bill. Recorded even when the hold lapsed meanwhile, and marked again when another bill used the voucher since, because the diner was given the discount.",
  actorKinds: ['device'],
  schema: z.object({ voucherId: RecordId, draftId: RecordId, receiptNumber: FullReceiptNumber, discountSen: z.number().int().min(0) }),
});

/**
 * The backstop for a kiosk that died mid-order: the cloud issues this on a schedule. The lapse rule (the takeover in
 * `hold voucher` checks the same itself, never waiting for the sweep): a hold lapses once the time since it was taken
 * or last kept (`keep draft holds`) passes its `holdSeconds`, unless a paying keep pinned it; and any hold, pinned or
 * not, lapses once the business day it was taken on has ended, so a kiosk that died mid-payment cannot lock a voucher
 * forever and no payment opens on a hold of the day before.
 */
export const LapseVoucherHolds = defineCommand({
  kind: 'lapse voucher holds',
  intent: "Record as lapsed every hold on a member's voucher whose kiosk has been quiet for longer than the hold's window since it was taken or last kept, and every hold, pinned or not, whose business day has ended, so the voucher is usable again. The cloud issues it on a schedule.",
  actorKinds: ['system'],
  schema: z.object({}),
});

/**
 * The kiosk's keep-alive for what its draft holds, a member's voucher or a cash voucher card, whichever it is (read
 * from `draft-vouchers`, never named by the kiosk). The kiosk sends it on the diner's actions at most once every 60
 * seconds, and with `paying: true` when a payment attempt opens: a hold lapses once the kiosk has been quiet for the
 * hold's `holdSeconds`, counted from the hold or its last keep, and a paying keep pins it until it is redeemed, given
 * back, or its business day ends. Refused when there is nothing to keep, so the kiosk learns its discount is gone.
 * Safe to resend: a keep at the same time as, or older than, the newest one recorded changes nothing.
 */
export const KeepDraftHolds = defineCommand({
  kind: 'keep draft holds',
  intent: "A kiosk's diner is still at its order: keep the member's voucher or the cash voucher card its draft holds for another hold window, or, when a payment attempt opens (`paying`), until the bill uses it, the draft lets it go or the business day ends. Refused, checked in this order, when it does not come from an unattended station, when the draft holds nothing (it never did, gave it back, its bill used it, or the cloud never saw the draft), when its last hold lapsed (the sweep, another order's takeover or a revoke of the voucher) or when the hold's business day has ended; the kiosk then sends its hold again, and drops the discount only if that is refused.",
  actorKinds: ['device'],
  schema: z.object({
    draftId: RecordId,
    /** A payment attempt opened for this draft: the hold is pinned, and stays pinned until it ends, whatever later keeps say. */
    paying: z.boolean().default(false),
  }),
});

export const SetOfferImage = defineCommand({
  kind: 'set offer image',
  intent: "Show a picture, uploaded to crm's offer-image media slot, on every voucher of an offer, those already given too, or none (null); the offer's terms and revision stay as they are.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ offerId: RecordId, image: MediaId.nullable() }),
});

export const SetVoucherStation = defineCommand({
  kind: 'set voucher station',
  intent: "Bind a voucher station to the draw campaign its button draws from; setting it again moves it to another campaign.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ stationId: StationId, campaignId: RecordId }),
});

export const MakeDraw = defineCommand({
  kind: 'make draw',
  intent: "A customer presses a voucher station's button: one draw of its campaign by the campaign's rule, behind a single-use QR code, at the station's outlet.",
  actorKinds: ['device'],
  schema: z.object({}),
});

const MOST_PAID_SEN = 100_000_000;

/**
 * An unattended station's bill was issued, and its diner may collect the
 * rewards it earns after paying (journey crm.cashback-claim; Joel
 * 2026-11-29). The station sends the bill, its receipt and the money actually
 * paid, and the programme revision it quotes: the one the cloud last told it.
 * The cloud makes one single-use code for the bill (kit/bearer-code.ts) and
 * fills `codes` with its key, so no stored command or event holds the code;
 * the code goes back to the station once, for the QR on its paid screen.
 */
export const OfferBillRewards = defineCommand({
  kind: 'offer bill rewards',
  intent: "An unattended station's bill was paid: what it earns at each tier, by the programme revision the station quotes, is offered to the diner behind a single-use code the cloud makes, collected within the programme's collect hours, once per bill; answered with the code, once.",
  actorKinds: ['device'],
  schema: z.object({
    billId: RecordId,
    receiptNumber: ReceiptNumber,
    paidSen: z.number().int().min(0).max(MOST_PAID_SEN),
    revision: ProgrammeRevision.optional(),
    codes: MintedKeys.optional(),
  }),
});

const BillRewardNamed = z.object({ billId: RecordId });

/**
 * The diner scanned the QR, joined or signed in, and collects what the bill
 * gives their tier. The body's `code` never reaches the decider: the cloud
 * takes it out and fills `bill` with the bill it names (kit/bearer-code.ts).
 */
export const CollectBillRewards = defineCommand({
  kind: 'collect bill rewards',
  intent: "A member collects what a kiosk bill offered, with the single-use code of its QR: the cashback of their own tier, by the revision the bill was offered under, is added to theirs once, within the collect hours; a test outlet's bill adds none.",
  actorKinds: ['member'],
  schema: z.object({
    bill: BillRewardNamed.nullable().optional(),
  }),
});


/**
 * One reward of the bowl weight game: a guess within `withinBp` basis points
 * of the bowl's real weight (0 is exact) wins the voucher of `offerId`, an
 * offer of the game campaign. A guess wins the closest tier it reaches.
 */
export const GameRewardTier = z.object({ withinBp: z.number().int().min(0).max(GAME_CLOSENESS_SCALE), offerId: RecordId });
export type GameRewardTier = z.infer<typeof GameRewardTier>;

export const SetGameRewards = defineCommand({
  kind: 'set game rewards',
  intent: "Set the bowl weight game's rewards: the game campaign, each tier's closeness and voucher, closest first, and how many rewards a member may claim a day.",
  actorKinds: ['staff'],
  schema: z.object({
    campaignId: RecordId,
    tiers: z
      .array(GameRewardTier)
      .min(1)
      .max(MAX_GAME_REWARD_TIERS)
      .refine((tiers) => tiers.every((tier, at) => at === 0 || tier.withinBp > (tiers[at - 1]?.withinBp ?? -1)), 'list the tiers closest first, each wider than the one before'),
    rewardsADay: z.number().int().min(GAME_REWARDS_A_DAY_BOUNDS.min).max(GAME_REWARDS_A_DAY_BOUNDS.max),
  }),
});

export const CollectGameReward = defineCommand({
  kind: 'collect game reward',
  intent: "A member takes the voucher their real round of the bowl weight game won, on the day they played it, from the browser that played it: the closest reward tier the guess reached.",
  actorKinds: ['member'],
  schema: z.object({ guessId: RecordId, visitorId: RecordId }),
});

export const commands = [StartSignUp, RecordSignUpCodeDelivery, VerifySignUpCode, Join, WithdrawConsent, EraseMember, ChangeCrmSettings, SetVoucherConditions, PublishProgramme, SetMembershipPictures, SetCashbackTerms, SetCountStart, RevealMemberDetails, RevealMemberPhone, ExportMembers, ExportVouchers, NumberMember, PublishOffer, ArchiveOffer, SetOfferImage, SetCombiningRule, RecordOfferUse, SetCampaign, EndCampaign, SignInMember, EnterCampaign, OpenJoinPage, ViewVoucher, IdentifyMember, RedeemVoucher, RevokeVoucher, LapseVouchers, DefineSegment, StartCampaignRun, IssueCampaignVoucher, AdvanceCampaignRun, SetVoucherStation, MakeDraw, PrintCards, VoidCards, HoldCard, GiveCardBack, RedeemCardAtPayment, LapseCardHolds, HoldVoucher, GiveVoucherBack, RedeemVoucherAtPayment, LapseVoucherHolds, KeepDraftHolds, OfferBillRewards, CollectBillRewards, SetGameRewards, CollectGameReward, UnlockSignUpPhone, TightenSignUpCodeLimits] as const;
export type CrmCommandKind = (typeof commands)[number];
export type CrmCommand = CommandOf<CrmCommandKind>;
