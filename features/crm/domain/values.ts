import { defineRoutes, href, hrefOnHost, type MediaSlotSpec } from '@makan/contracts/client';
import type { z } from 'zod';
import type { CrmSettings } from './commands.ts';

/**
 * crm's values entry: the facts code outside the domain reads by value (the
 * join page, crm's checks), defined once. Bundle-safe: it and the values
 * modules it re-exports (*.values.ts) import only libphonenumber-js/min,
 * @makan/contracts/client and types (rule R20), so the public page pays
 * nothing for zod, and a page that does not parse a phone does not load the
 * parser's metadata. commands.ts builds its schemas on these, so the page
 * and the decider cannot disagree.
 */

/** crm's pages. The command center binds a page to each (features/crm/ui); the feature map and the dev banner read them. */
export const routes = defineRoutes({
  join: { path: '/join/:groupId', access: 'public', hostHome: true, intent: 'The poster QR lands here: phone, code, consent per marketing channel, the opening voucher.' },
  membership: { path: '/crm/membership', access: 'staff', intent: 'The membership programme: its tiers in order, what each gives, the rounding and the limits; the owner changes and publishes it, and every version before it.' },
  members: { path: '/crm/members', access: 'staff', intent: 'Staff list of members: masked phones, source, consent per channel, visits and outlets; the sign-up link for a source tag.' },
  redeem: { path: '/crm/redeem', access: 'staff', intent: 'The counter: pick the outlet once, scan the member QR, pick one of their vouchers, redeem it.' },
  campaigns: { path: '/crm/campaigns', access: 'staff', intent: 'The campaigns with their results; a new event QR: an offer and a campaign giving it by link, its QR to print.' },
  vouchers: { path: '/crm/vouchers', access: 'staff', intent: 'The voucher catalogue with what each gave and how much was used; a new voucher, into a campaign or with a QR of its own.' },
  givenVouchers: { path: '/crm/given-vouchers', access: 'staff', intent: 'Every voucher given, member vouchers and cash voucher cards: found by reference, member number or phone, filtered by type, status and dates, each with its history; a manager exports the list, each export recorded.' },
  voucherStation: { path: '/v/:groupId', access: 'public', intent: "A voucher station: one button that shows a customer a single-use QR for a draw of its campaign; a manager sets the device up here once." },
  privacy: { path: '/privacy/:groupId', access: 'public', intent: "The full PDPA privacy notice the join page sums up: what the group keeps, why, who it shares it with, how long, and how to see, correct or delete it." },
  cashbackTerms: { path: '/cashback/:groupId', access: 'public', intent: "The group's cashback terms in full, numbered, with the date they were last updated: the page the cashback (i) links to, and a link of its own for a receipt, a poster or a message." },
  signUpSettings: { path: '/crm/sign-up-settings', access: 'staff', intent: "The owner sets the daily code budget: how many sign-up codes the group sends in a day across every phone, beside how many it sent today." },
  member: { path: '/m/:groupId', access: 'public', intent: "A member's own page: the member QR to show at the counter, every voucher with its terms, the invite link." },
});

const CASHBACK_SOURCE = 'kiosk-cashback';

/**
 * The link a kiosk's cashback QR carries: the join page on the group's own
 * host when it holds one (the host its members' passes are kept on), else on
 * the product's `origin` with the group id, and the bill's code after `#`,
 * so no server log or Referer ever holds it. `origin` gives the scheme and
 * port either way, as the command center's links do (kit/host.ts).
 */
export function cashbackLink(at: { readonly origin: string; readonly groupId: string; readonly host: string | null }, code: string): string {
  const query = { s: CASHBACK_SOURCE };
  const origin = /^(https?:)\/\/[^/:]+(:\d+)?/.exec(at.origin);
  if (origin === null) throw new Error(`not a web origin: ${at.origin}`);
  if (at.host === null) return `${origin[0]}${href(routes.join, { groupId: at.groupId }, query)}#${code}`;
  return `${origin[1] ?? 'https:'}//${at.host}${origin[2] ?? ''}${hrefOnHost(routes.join, { groupId: at.groupId }, query)}#${code}`;
}

/** The first member's number; each member who joins after gets the next, so a number has six digits until the 900,000th member. */
export const FIRST_MEMBER_NUMBER = 100_001;

/** crm's media slots (the manifest's `media`), each read by anyone (`public`): an offer's picture, shown on its vouchers, and the membership programme's tier badges and the member page's pictures. */
export const MEDIA_SLOTS = {
  'offer-image': { types: ['image/png', 'image/jpeg'], maxBytes: 2 * 1024 * 1024, public: true, usedOn: ['Member page: vouchers', 'Vouchers page'] },
  'tier-badge': { types: ['image/png', 'image/webp'], maxBytes: 512 * 1024, public: true, usedOn: ['Member page: tier and cashback card', 'Member page: invite card'] },
  /** The ordering site's badge inviting a diner to join: one picture (`single`), set by `set media slot`. PNG or WebP: it sits over the pay button, so it needs transparency. */
  'sign-up-badge': { types: ['image/png', 'image/webp'], maxBytes: 512 * 1024, public: true, uploadBy: 'owner', single: true, size: { aspect: { width: 1, height: 1 }, minWidth: 240 }, title: 'Sign-up badge', usedOn: ['Ordering site: top-right of the pay button', 'Ordering site: order status page'] },
} as const satisfies Readonly<Record<string, MediaSlotSpec>>;

/** Codes one phone may have sent in any 24 hours, on top of `maxCodesPerWindow` (merged.md fix plan item 4, 2026-11-26). */
export const CODES_PER_PHONE_PER_DAY = 5;

/** What a group answers before its first `change crm settings` (the decider parses it with CrmSettings at load). */
export const DEFAULT_CRM_SETTINGS = {
  channel: 'sms',
  codeTtlMinutes: 10,
  maxAttempts: 5,
  maxCodesPerDay: 2_000,
  resendAfterSeconds: 30,
  maxCodesPerWindow: 3,
  codeWindowMinutes: 60,
  noticeVersion: 'ngj-draft-2026-10',
  voucherConditions: [],
  brandConditions: [],
  voucherHoldSeconds: 330,
} as const satisfies z.input<typeof CrmSettings>;

/** A voucher's terms and conditions: at most this many lines a person adds, each at most this long. */
export const VOUCHER_TERMS = { lines: 20, length: 300 } as const;

/**
 * The default terms a voucher of these brands starts with: the brands' own,
 * in order and once each, else the group's; none when neither has any. The
 * decider gives them to an offer published without terms of its own, and the
 * voucher forms pre-fill them, so both read the same rule.
 */
export function defaultTermsOf<L extends string>(settings: { readonly voucherConditions: readonly L[]; readonly brandConditions: readonly { readonly brandId: string; readonly conditions: readonly L[] }[] }, brandIds: readonly string[]): readonly L[] {
  const own = brandIds.flatMap((brandId) => settings.brandConditions.find((brand) => brand.brandId === brandId)?.conditions ?? []);
  return own.length > 0 ? [...new Set(own)] : settings.voucherConditions;
}

export const INVITE_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{8}$/;

/** A member voucher's reference (`voucherReferenceOf`): eight Crockford base-32 characters, what a diner reads out from under the voucher's name and staff search the given vouchers list by. */
export const VOUCHER_REFERENCE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{8}$/;

export const MEMBER_PASS_PATTERN = /^[A-Za-z0-9_-]{32,64}$/;

/** The feature's names another feature's page or check reads by (F04): the bowl weight game's pages read campaigns and game rewards, and collect a reward. */
export const CRM = { feature: 'crm', campaigns: 'campaigns', gameRewards: 'game-rewards', setGameRewards: 'set-game-rewards', collectGameReward: 'collect-game-reward', campaignEnded: 'campaign ended', memberErased: 'member erased' } as const;

/** A member's pass key in a browser's storage, per group: the member page writes it, the game page reads it. */
export const memberPassKey = (groupId: string): string => `makan.member-pass.${groupId}`;

/** A printed card's code, as its QR carries it (`?c=`): ten Crockford base32 characters. */
export const CARD_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{10}$/;

/** The secret a manager's browser or the CLI mints for a card print run: the codes derive from it and their serials. */
export const PRINT_SECRET_PATTERN = /^[A-Za-z0-9_-]{32,64}$/;

/** A record's id as a link carries it, a draw's (`?d=`) or a print run's (`?b=`): a UUIDv7. */
export const RECORD_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** How a member says their gender at sign-up (Joel, 2026-10-19; female or male only, 2026-10-22): a choice, never free text. Personal: it lives in the member record. */
export const GENDERS = ['female', 'male'] as const;

/** The years a year of birth may be: the page offers the last hundred. */
export const YEAR_OF_BIRTH_BOUNDS = { min: 1900, max: 2100 } as const;

/** The most members one `reveal member details` or `export members` names: a page of the members list at its largest, so the page and the export reveal a page at a time. */
export const MAX_REVEAL = 500;

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export const IDENTIFICATION_FRESH_MINUTES = 15;

/** A source tag from the sign-up link or QR: a campaign, a poster (ruling 4). */
/** The most cards one print run makes. */
export const MAX_PRINT_RUN_CARDS = 5000;

/**
 * What a print run's cards are. A claim card is scanned with a phone: it signs the customer up or in and
 * gives them a voucher. A cash voucher card is the voucher: whoever holds it scans it at the unattended
 * station, with no sign-up. The kind is set when the run is made and never changes.
 */
export const PRINT_RUN_KINDS = ['claim card', 'cash voucher card'] as const;

/** What a customer chooses at the start of an order, in the order a list of them is kept. A cash voucher run names the ones its cards work for, an offer the ones its vouchers work for. */
export const ORDER_TYPES = ['dine in', 'takeaway'] as const;

/** What `publish offer` answers when its terms name no order type, left out or none ticked: there is no default. */
export const OFFER_NAMES_ORDER_TYPES = 'an offer names the order types its vouchers work for';

/**
 * Whether a voucher works on an order of this type: its terms (an offer's, or a voucher's as given or revised) name it.
 * Terms read from an offer published before the term name both. For the cloud's hold of a voucher on an order whose type is known.
 */
export function orderTypeAllowed(terms: { readonly orderTypes: readonly (typeof ORDER_TYPES)[number][] }, orderType: (typeof ORDER_TYPES)[number]): boolean {
  return terms.orderTypes.includes(orderType);
}

/**
 * The guard against guessing card codes at a station: at most `max` scans of a code no card has, per station, in
 * `windowMinutes`. Past it every hold from that station is refused until the window ends, a real card's too, so the
 * answer tells a guesser nothing. A real card never scans as unknown, so a customer never meets this.
 */
export const UNKNOWN_CARD_LIMIT = { max: 10, windowMinutes: 10 } as const;

/**
 * Every way a draft ends unpaid, in the draft's own words (bill-and-receipt's DRAFT_END_REASONS, and `payment not
 * completed` from the payments spec): the first reasons a draft lets go of what it holds, a cash voucher card or a
 * member's voucher alike.
 */
const DRAFT_ENDED_UNPAID = ['started over', 'idle', 'day closed', 'payment not completed'] as const;

/** The draft was paid, but its bill took nothing off with what it held (a voucher's minimum not reached): the bill did not use it, so it is let go. */
const BILL_DID_NOT_USE = 'not used on the bill';

/**
 * Why a station lets a held cash voucher card go: its draft ended unpaid, or a live draft dropped its card: the
 * customer tapped Remove, or picked an e-voucher instead (never both on one bill); or the bill was issued without using it.
 */
export const CARD_RELEASE_REASONS = [...DRAFT_ENDED_UNPAID, 'removed', 'e-voucher picked', BILL_DID_NOT_USE] as const;

/** The daily code budget (crm settings `maxCodesPerDay`): the fewest and the most sign-up codes a group may set for one market day. */
export const CODES_PER_DAY = { least: 1, most: 1_000_000 } as const;

/**
 * The bounds of the group's hold window (`voucherHoldSeconds`, a CRM setting, default 330: 5.5 minutes, Joel
 * 2026-11-19): how long a kiosk's hold on a member's voucher or a cash voucher card stands after the kiosk goes quiet,
 * counted from the hold or its last `keep draft holds`. One setting for both kinds of hold. At least two of the kiosk's
 * keep-alives (one a minute at most), at most an hour.
 */
export const VOUCHER_HOLD_SECONDS_BOUNDS = { min: 120, max: 3600 } as const;

/**
 * Why a kiosk's draft lets a member's held voucher go (fnb-pos docs/spec/kiosk-vouchers.md section 4): its draft ended
 * unpaid, as a card's; `removed`: the diner took it off ("Pay without voucher", Remove) or swapped it for another
 * voucher; `card picked`: the diner picked a cash voucher card instead (never both on one bill). The last three are
 * bill-and-receipt's DISCOUNT_REMOVAL_REASONS but its `diner removed` (here `removed`): the kiosk had no cloud answer at
 * checkout or at Pay, the hold sent again was refused, or the diner changed the order type. `not used on the bill`: the
 * order was paid without reaching the voucher's minimum, so the bill took nothing off with it.
 */
export const VOUCHER_RELEASE_REASONS = [...DRAFT_ENDED_UNPAID, 'removed', 'card picked', 'no link at checkout', 'hold refused', 'order type changed', BILL_DID_NOT_USE] as const;

/** What a cash voucher card's QR code starts with, before its code: how a station tells it from a member pass. Not a link. */
export const CASH_CARD_QR_PREFIX = 'KMV-';

/**
 * The file for the printer of a cash voucher run: a line per card with its serial as printed, the text of
 * its QR code (the prefix and the code, never a link) and the run's last day. The nth code is the nth
 * card's, from the run's first serial. The codes exist nowhere else: this file is cash.
 */
export function cashCardSheet(run: { readonly prefix: string; readonly digits: number; readonly first: number; readonly lastDay: string }, codes: readonly string[]): string {
  const lines = codes.map((code, at) => `${run.prefix}${String(run.first + at).padStart(run.digits, '0')},${CASH_CARD_QR_PREFIX}${code},${run.lastDay}`);
  return `${[CASH_CARD_SHEET_HEADER, ...lines].join('\n')}\n`;
}

/** The first line of a cash voucher run's codes file, and of the sample of it a page shows. */
export const CASH_CARD_SHEET_HEADER = 'serial,qr_text,last_day';

/** What a codes file is checked against: the run's serial format and last day, and every card of it by its serial, voided or not. */
export interface CashRunCards {
  readonly prefix: string;
  readonly digits: number;
  readonly lastDay: string;
  readonly cards: readonly { readonly serial: number; readonly voided: boolean }[];
}

/** A card as its line of the codes file reads: its serial as printed and the text of its QR code. */
export interface CashCardLine {
  readonly serial: string;
  readonly qrText: string;
}

/**
 * Why a codes file is not its run's: it is far larger than a codes file, its first line is not the header,
 * it holds other cards than the run's, or a line is wrong. A line is named by its number in the file (the
 * header is line 1) and why, never by what it holds: a problem can be shown and logged, a code cannot.
 */
export type CashCardSheetProblem = { readonly kind: 'size' } | { readonly kind: 'header' } | { readonly kind: 'count'; readonly expected: number; readonly found: number } | { readonly kind: 'line'; readonly line: number; readonly why: 'shape' | 'serial' | 'code' | 'duplicate' | 'last day' };

/**
 * The cards of a codes file (cashCardSheet's), in the file's order, when every line is a card of this run:
 * the header, then a line for every card of the run that is not voided, each with a serial the run prints,
 * the text of a card's QR code, the run's last day, and no serial or code twice. A voided card's line may be
 * there or not (the file made again leaves it out); when there, it is checked like any other and its card
 * left out. `voided` is the number of the run's voided cards: nothing is printed for a card that is
 * refused. Otherwise the first thing wrong and no card: a file with one bad line makes nothing. A
 * spreadsheet's marks (a byte order mark, Windows line ends, blank lines at the end) are read past.
 */
export function readCashCardSheet(text: string, run: CashRunCards): { readonly ok: true; readonly cards: readonly CashCardLine[]; readonly voided: number } | { readonly ok: false; readonly problem: CashCardSheetProblem } {
  const [header, ...lines] = text
    .replace(/^\uFEFF/, '')
    .replace(/(\r?\n\s*)+$/, '')
    .split(/\r?\n/);
  if (header !== CASH_CARD_SHEET_HEADER) return { ok: false, problem: { kind: 'header' } };
  if (lines.length > run.cards.length) return { ok: false, problem: { kind: 'count', expected: run.cards.length, found: lines.length } };

  const voidedBySerial = new Map(run.cards.map((card) => [`${run.prefix}${String(card.serial).padStart(run.digits, '0')}`, card.voided]));
  const seen = new Set<string>();
  const cards: CashCardLine[] = [];
  for (const [at, line] of lines.entries()) {
    // The header is line 1 of the file, so the first card is line 2.
    const bad = (why: Extract<CashCardSheetProblem, { kind: 'line' }>['why']) => ({ ok: false, problem: { kind: 'line', line: at + 2, why } }) as const;
    const cells = line.split(',');
    const [serial, qrText, lastDay] = cells;
    if (cells.length !== 3 || serial === undefined || qrText === undefined || lastDay === undefined) return bad('shape');
    const voided = voidedBySerial.get(serial);
    if (voided === undefined) return bad('serial');
    if (!qrText.startsWith(CASH_CARD_QR_PREFIX) || !CARD_CODE_PATTERN.test(qrText.slice(CASH_CARD_QR_PREFIX.length))) return bad('code');
    if (seen.has(serial) || seen.has(qrText)) return bad('duplicate');
    if (lastDay !== run.lastDay) return bad('last day');
    seen.add(serial).add(qrText);
    if (!voided) cards.push({ serial, qrText });
  }
  const voided = run.cards.filter((card) => card.voided).length;
  const live = run.cards.length - voided;
  if (cards.length !== live) return { ok: false, problem: { kind: 'count', expected: live + lines.length - cards.length, found: lines.length } };
  return { ok: true, cards, voided };
}

export const SOURCE_TAG_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * How a link the system made reached the person (`utm_medium`): a QR code
 * scanned, a link opened, a printed card, a voucher station. Every link and
 * QR the command center makes for customers carries it with `utm_source` and
 * `utm_campaign`, beside the `?s=` source tag.
 */
export const UTM_MEDIUMS = ['qr', 'link', 'print', 'station'] as const;

/** A `utm_source` or `utm_campaign` value the page passes on: a slug, as a source tag is. A URL's other values are dropped, never recorded. */
export const UTM_VALUE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,59}$/;

/** The most a voucher of a random-one campaign may weigh: its chance is its weight over the sum of the campaign's weights. */
export const MAX_VOUCHER_WEIGHT = 1000;

/** The most placements one campaign given by link holds. */
export const MAX_PLACEMENTS = 20;

/** The most reward tiers the bowl weight game gives (`set game rewards`). */
export const MAX_GAME_REWARD_TIERS = 5;

/** How many bowl weight game rewards a member may claim on one day: the business sets it in this range, one by default (J02). */
export const GAME_REWARDS_A_DAY_BOUNDS = { min: 1, max: 5, byDefault: 1 } as const;

/** The most vouchers of one offer a campaign may be set to issue. */
export const MAX_OFFER_QUANTITY = 1_000_000;

export { countryOfPhone, dialCountries, parseInternationalPhone, parsePhoneInput, phoneMasked, phoneShown, type ParsedPhone } from './phone.values.ts';
export { REDEEM_MINUTE_BOUNDS, REDEEMED_LATER, medianRedeemBound, redeemBucketOf } from './results.values.ts';
export { memberNumberOf } from './member-number.values.ts';
export { PROGRAMME_BOUNDS, ROUNDINGS, amountsOn, basisPointsOf, cashbackSen, heldTierId, rateOf, ratePercent, ratesHold, standingOf, tierNameIn, type HeldStanding, type Ladder, type ProgrammeShown, type ProgrammeRulesView, type ProgrammeView, type RoundingMode, type Standing, type TierView } from './programme.values.ts';
export { boldRuns, cashbackTermsIn, type CashbackTermsSet } from './cashback-terms.values.ts';
export { AUTOMATIC_OFFER_BOUNDS, DINING_MODES, OFFER_COMBINING, OFFER_WITHHELD_REASONS, discountOfBenefit, pickOffers, type BasketLine, type LiveOffer, type OfferContext } from './offers.values.ts';
