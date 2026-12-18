import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import {
  BearerCodeKey,
  GROUP_ROW,
  addSeconds,
  accept,
  addDaysToDate,
  businessDayAt,
  deciderFor,
  endOfDateAt,
  erase,
  eraseByIdentity,
  identityHolder,
  isBefore,
  marketAt,
  calendarDateAt,
  marketOf,
  minutesBetween,
  record,
  recordByIdentity,
  recordsMatching,
  type RecordMatch,
  type RecordsMatched,
  recordIdOf,
  refuse,
  row,
  startOfDateAt,
  wallClockAt,
  write,
  type Actor,
  type CommandId,
  type CommandOf,
  type DataOf,
  type MediaId,
  type ProjectionRowEntry,
  type Instant,
  type Market,
  type MarketFacts,
  type OutletId,
  RecordId,
} from '@makan/contracts';
import {
  ConsentRecorded,
  ConsentWithdrawn,
  CrmSettingsChanged,
  MemberErased,
  MemberJoined,
  SignUpCodeNotDelivered,
  SignUpCodeRejected,
  SignUpCodeVerified,
  SignUpCodeRequested,
  SignUpCodesPaused,
  SignUpPhoneUnlocked,
  SignUpCodeLimitsTightened,
  SignUpCodeSent,
  VoucherIssued,
  VoucherWithheld,
  GameRewardsSet,
  type GameReward,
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
  OfferPublished,
  OfferArchived,
  AutomaticOfferPublished,
  OfferUseRecorded,
  OfferRevised,
  VoucherRevised,
  OfferImageSet,
  MemberNumbered,
  CampaignSet,
  CampaignEnded,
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
  type HeldVoucherTerms,
  type CampaignOffer,
  type CardRef,
  MemberDetailsRevealed,
  MemberPhoneRevealed,
  MembersExported,
  VouchersExported,
} from './events.ts';
import { market, outlets, stations, type OutletRow, type StationRow } from '../../organisation/domain/index.ts';
import { menuItems } from '../../menu-catalogue/domain/index.ts';
import { gameGuesses } from '../../bowl-weight-game/domain/index.ts';
import type { declared } from './manifest.ts';
import { inHoldout, inSegment } from './segments.ts';
import { CalendarDate, CardCode, CodeHash, CrmSettings, CurrencyCode, MemberNumber, SerialText, type MembershipPictures, type SetMembershipPictures, type Campaign, type AutomaticTerms, type CardLabel, type MemberDetailsFilter, type JoinRoute, type OfferRef, type OfferTerms, type SourceTag, type Utm, type WithheldReason, type Why } from './commands.ts';
import { billRewardOffers, membership, picturesOf, programme, programmeRevisions, revisionKeyOf, type ProgrammeRevisionRow, automaticOffers, offerUseByBill, campaignIndex, campaignRuns, campaigns, draftVouchers, cardKeyOf, receiptVouchers, receiptKeyOf, cardScanGuard, cardStates, openCardHolds, printRuns, crmSettings, draws, faceSenOf, sourcesOf, identifications, inviteCodes, invites, lapseCalendar, member, memberActivity, memberCount, offerVouchers, offers, openVoucherHolds, segments, signUpCodes, voucherHolds, voucherStations, vouchers, type CampaignIndexRow, type VoucherRow, type CodeBudgetRow, type PrintRunRow, type DrawRow, type MemberRow, type OpenCampaign, gameRewardCollectors, collectedGameRewards, gameRewards, recruitersOf } from './projections.ts';
import { memberPass, memberRecord, passIdentityOf, phoneChallenge, type CrmRecordKind } from './records.ts';
import { amountsOn, heldTierId, ratesHold, tierAfterSpend } from './programme.values.ts';
import { CODES_PER_PHONE_PER_DAY, UNKNOWN_CARD_LIMIT, DEFAULT_CRM_SETTINGS, FIRST_MEMBER_NUMBER, ORDER_TYPES, IDENTIFICATION_FRESH_MINUTES, MAX_REVEAL, WEEKDAYS, defaultTermsOf } from './values.ts';

/** sha256("<challengeId>:<code>") as hex. The process hashes on send; the decider hashes on `join`. */
export function hashSignUpCode(challengeId: RecordId, code: string): CodeHash {
  return CodeHash.parse(bytesToHex(sha256(utf8ToBytes(`${challengeId}:${code}`))));
}

/** Parsed once at load, so a default the schema refuses fails every test. */
const DEFAULT_SETTINGS = CrmSettings.parse(DEFAULT_CRM_SETTINGS);
const settingsRow = row(crmSettings, GROUP_ROW);
const programmeRow = row(programme, GROUP_ROW);

function picturesAfter(given: CommandOf<typeof SetMembershipPictures>['body']['pictures'], held: MembershipPictures): MembershipPictures {
  const kept = <K extends keyof MembershipPictures>(key: K): Partial<Record<K, MediaId>> => {
    const value: MediaId | null | undefined = given[key] === undefined ? held[key] : given[key];
    return (value == null ? {} : { [key]: value }) as Partial<Record<K, MediaId>>;
  };
  return { ...kept('cashbackIcon'), ...kept('infoIcon'), ...kept('mascot'), ...kept('storeIcon'), ...kept('inviteArt') };
}

function quotedStands(quoted: ProgrammeRevisionRow, next: ProgrammeRevisionRow | undefined, now: Instant): boolean {
  return next === undefined || !isBefore(addSeconds(next.publishedAt, quoted.programme.collectHours * 60 * 60), now);
}

const settingsOf = (loaded: { readonly settings: CrmSettings } | undefined): CrmSettings => loaded?.settings ?? DEFAULT_SETTINGS;
/** The market date of `at` in the group's market, which the code-budget row keeps (code events carry no zone). */
const marketDateOf = (today: CodeBudgetRow | undefined, at: Instant): CalendarDate => CalendarDate.parse(calendarDateAt(at, marketOf(today?.market).utcOffsetMinutes));
const askedToday = (today: CodeBudgetRow | undefined, at: Instant): number => (today?.day === marketDateOf(today, at) ? today.codes : 0);

const DAY_MINUTES = 24 * 60;
const sentWithinDay = (sentAt: readonly Instant[], now: Instant): readonly Instant[] => sentAt.filter((at) => minutesBetween(at, now) < DAY_MINUTES);
function freedAfter(sends: readonly Instant[], max: number, minutes: number, now: Instant): number {
  const freeing = sends[sends.length - max];
  return freeing === undefined ? 0 : Math.ceil((minutes - minutesBetween(freeing, now)) * 60);
}

type Challenge = DataOf<typeof phoneChallenge>;
function wrongGuessLock(challenge: Challenge | undefined, settings: CrmSettings, today: CodeBudgetRow | undefined, now: Instant): number | null {
  const day = marketDateOf(today, now);
  if (challenge === undefined || challenge.attempts < settings.maxAttempts || challenge.codeSentAt === null || marketDateOf(today, challenge.codeSentAt) !== day) return null;
  return Math.ceil(minutesBetween(now, startOfDateAt(addDaysToDate(day, 1), marketOf(today?.market).utcOffsetMinutes)) * 60);
}
function codeLimitWait(challenge: Challenge | undefined, settings: CrmSettings, now: Instant): number {
  const sentLastDay = sentWithinDay(challenge?.sentAt ?? [], now);
  return Math.max(
    freedAfter(sentLastDay.filter((at) => minutesBetween(at, now) < settings.codeWindowMinutes), settings.maxCodesPerWindow, settings.codeWindowMinutes, now),
    freedAfter(sentLastDay, CODES_PER_PHONE_PER_DAY, DAY_MINUTES, now),
  );
}

const indexRow = row(campaignIndex, GROUP_ROW);

const onSale = (item: NonNullable<ReturnType<typeof menuItems.apply>> | undefined) => item?.active === true && item.price !== null;

/** The member number after every one given so far, joined with or backfilled (`number member`), erased or not: a number is never given twice. */
const nextMemberNumber = (count: { readonly lastMemberNumber: number } | undefined) => MemberNumber.parse(Math.max(FIRST_MEMBER_NUMBER - 1, count?.lastMemberNumber ?? 0) + 1);

/**
 * The group's market (organisation `set market`), loaded by every handler that
 * reads a clock: issue, withhold, window, redeem, identify, draw. A group that
 * never set one reads as Malaysia (marketOf). What is decided at an outlet (an
 * identification, a redemption, a draw and its claim) reads that outlet's
 * market instead (marketAt): an outlet may trade in another than the group's.
 */
const marketRow = row(market, GROUP_ROW);
const localOf = (loaded: { readonly market: Market } | undefined): MarketFacts => marketOf(loaded?.market);
const localAt = (outlet: OutletRow, loaded: { readonly market: Market } | undefined): MarketFacts => marketAt(outlet, loaded?.market);

/** Whether a campaign can still issue the offer: it has no quantity, or issued fewer than it. */
function inStock(open: OpenCampaign, offer: CampaignOffer): boolean {
  return offer.quantity === undefined || (open.issuedByOffer[offer.offer.offerId] ?? 0) < offer.quantity;
}

/**
 * Which of a campaign's offers a member gets, among those it can still issue: every one, or the one
 * `pick` falls on. The pick, taken modulo the sum of the weights, lands in one offer's band of the
 * cumulative weights, so an offer is given weight / sum of weights of the time. With every weight 1 (a
 * campaign set before weights) and none issued out, it is the offer at `pick` modulo their count, as it
 * always was. None left is an empty reward: `campaign full`.
 */
function rewardOf(open: OpenCampaign, pick: number): readonly CampaignOffer[] {
  const givable = open.offers.filter((offer) => inStock(open, offer));
  if (open.campaign.rule === 'all' || givable.length === 0) return givable;
  const weightOf = (offer: CampaignOffer) => offer.weight ?? 1;
  let left = pick % givable.reduce((sum, offer) => sum + weightOf(offer), 0);
  for (const offer of givable) {
    left -= weightOf(offer);
    if (left < 0) return [offer];
  }
  return [];
}

/**
 * Where a random-one rule falls for this command and campaign: a number from
 * the hash of the two, spread evenly over its range. The command id is
 * random (UUIDv7), so the pick is too; a replay of the same command picks the
 * same, and a test that fixes the command id fixes the pick.
 */
export function pickOf(commandId: string, campaignId: string): number {
  const [a = 0, b = 0, c = 0, d = 0] = sha256(utf8ToBytes(`${commandId}:${campaignId}`));
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

function withheldReason(open: OpenCampaign, at: Instant, reward: readonly CampaignOffer[], local: MarketFacts): Extract<WithheldReason, 'campaign not open' | 'campaign ended' | 'campaign full' | 'over budget'> | null {
  const { entry, cap, budgetSen } = open.campaign;
  const now = wallClockAt(at, local.utcOffsetMinutes);
  if (now.date < entry.from) return 'campaign not open';
  if (entry.until !== null && now.date > entry.until) return 'campaign ended';
  if (entry.window !== null && !inWindow(entry.window, at, local)) return 'campaign not open';
  if (cap !== null && open.issued >= cap) return 'campaign full';
  if (reward.length === 0 || !reward.every((offer) => inStock(open, offer))) return 'campaign full';
  if (budgetSen !== null && open.faceSenIssued + reward.reduce((sum, offer) => sum + faceSenOf(offer.terms), 0) > budgetSen) return 'over budget';
  return null;
}

function inWindow(window: NonNullable<OfferTerms['window']>, at: Instant, local: MarketFacts): boolean {
  const now = wallClockAt(at, local.utcOffsetMinutes);
  const weekday = WEEKDAYS[now.weekday - 1];
  if (weekday === undefined || !window.weekdays.includes(weekday)) return false;
  if (window.hours === null) return true;
  const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  return now.minutes >= minutesOf(window.hours.from) && now.minutes < minutesOf(window.hours.until);
}

function validityOf(terms: OfferTerms, at: Instant, local: MarketFacts): { validFrom: Instant | null; expiresAt: Instant | null } {
  const issuedOn = wallClockAt(at, local.utcOffsetMinutes).date;
  const firstDay = terms.startsOn !== null && terms.startsOn > issuedOn ? terms.startsOn : issuedOn;
  const validFrom = terms.startsOn === null ? null : startOfDateAt(terms.startsOn, local.utcOffsetMinutes);
  switch (terms.validity.kind) {
    case 'days':
      // Written at the market's offset (`2026-10-29T23:59:59.999+08:00`): the
      // lapse calendar keys it by that written date, so no projection needs the market.
      return { validFrom, expiresAt: endOfDateAt(addDaysToDate(firstDay, terms.validity.days - 1), local.utcOffsetMinutes) };
    case 'until':
      return { validFrom, expiresAt: endOfDateAt(terms.validity.date, local.utcOffsetMinutes) };
    case 'no end':
      return { validFrom, expiresAt: null };
  }
}

const NO_CAMPAIGNS: CampaignIndexRow = { open: {}, bySource: {}, referral: null };

/** The open campaigns that give an offer, by id; none for a new offer. */
function campaignsGiving(index: CampaignIndexRow | undefined, offerId: RecordId | undefined): readonly string[] {
  if (index === undefined || offerId === undefined) return [];
  return Object.entries(index.open).flatMap(([id, open]) => (open.offers.some((one) => one.offer.offerId === offerId) ? [id] : []));
}

/** What a link gives: its campaign and the reward, with the voucher it names, if any. */
interface LinkReward {
  readonly campaignId: RecordId;
  readonly open: OpenCampaign;
  readonly reward: readonly CampaignOffer[];
  readonly offer: RecordId | null;
}

/**
 * The open campaign behind a link's source tag and what scanning it gives,
 * or null when no open campaign holds the tag. The campaign's link gives its
 * reward, by its rule: every voucher, or one at random by weight. A voucher's
 * own QR (`offer`) gives that one voucher, whatever the rule; an offer the
 * campaign does not give now is `offer not in campaign`. A placement's tag
 * gives as the campaign's link does, or its own voucher when it names one: a
 * link that names another voucher beside it is `offer not in campaign` too.
 */
function linkOf(index: CampaignIndexRow, source: SourceTag, offer: RecordId | null, commandId: CommandId): LinkReward | { readonly refusal: 'offer not in campaign'; readonly campaignId: RecordId } | null {
  const id = index.bySource[source];
  const open = id === undefined ? undefined : index.open[id];
  if (id === undefined || open === undefined) return null;
  const campaignId = RecordId.parse(id);
  const { distribution } = open.campaign;
  const own = (distribution.kind === 'by link' ? distribution.placements?.find((placement) => placement.source === source)?.offer : undefined) ?? null;
  if (own !== null && offer !== null && offer !== own) return { refusal: 'offer not in campaign', campaignId };
  const named = offer ?? own;
  if (named === null) return { campaignId, open, reward: rewardOf(open, pickOf(commandId, id)), offer: null };
  const reward = open.offers.filter((one) => one.offer.offerId === named);
  return reward.length === 0 ? { refusal: 'offer not in campaign', campaignId } : { campaignId, open, reward, offer: named };
}

/**
 * The outlet that recruits whoever joins by a tag: the one the placement
 * holding it stands at, or the campaign's own QR when the tag is the
 * campaign's; null when no open by-link campaign holds the tag, or the QR
 * names no outlet.
 */
function recruiterOf(index: CampaignIndexRow, source: SourceTag): OutletId | null {
  const id = index.bySource[source];
  const open = id === undefined ? undefined : index.open[id];
  return open === undefined ? null : (recruitersOf(open.campaign)[source] ?? null);
}

/**
 * The tag a scan counts under. A campaign's own link whose utm source spells
 * the tag of one of that campaign's placements counts as that placement (a
 * poster's QR printed as the campaign link with a utm source per poster,
 * before the campaign held placements); any other link counts under its own tag.
 */
function scannedSource(index: CampaignIndexRow, source: SourceTag, utm: Utm | undefined): SourceTag {
  const id = index.bySource[source];
  const distribution = id === undefined ? undefined : index.open[id]?.campaign.distribution;
  if (utm === undefined || distribution?.kind !== 'by link' || distribution.source !== source) return source;
  // Two brands of slug, one spelling: compared as the text they are.
  const named: string = utm.source;
  const sameText = (tag: string) => tag === named;
  return distribution.placements?.find((placement) => sameText(placement.source))?.source ?? source;
}

/** Record ids for the vouchers one command issues, in order: the first, the second... */
/**
 * A friend who joined through an invite qualifying it, at the open referral
 * campaign's trigger: the referral qualified, and its vouchers to the inviter
 * (up to their cap), to the friend, or both. At the other trigger, or with no
 * referral campaign open, only a first redemption qualifies it, paying nothing.
 */
function referralPaid(
  index: CampaignIndexRow,
  at: 'on sign-up' | 'on first redemption',
  invite: { readonly inviterId: RecordId; readonly rewards: number; readonly friendId: RecordId },
  commandId: CommandId,
  now: Instant,
  nextId: () => RecordId,
  local: MarketFacts,
): readonly (ReturnType<typeof ReferralQualified.emit> | ReturnType<typeof VoucherIssued.emit> | ReturnType<typeof VoucherWithheld.emit>)[] {
  const { inviterId, friendId } = invite;
  const referral = index.referral === null ? undefined : index.open[index.referral];
  const terms = referral?.campaign.distribution.kind === 'referral' ? referral.campaign.distribution : undefined;
  const qualified = ReferralQualified.emit({ inviterId, friendId }, {});
  if (index.referral === null || referral === undefined || terms === undefined) return at === 'on first redemption' ? [qualified] : [];
  if (terms.trigger !== at) return [];
  const campaignId = RecordId.parse(index.referral);
  const reward = rewardOf(referral, pickOf(commandId, index.referral));
  const toInviter = terms.to === 'invitee' ? [] : invite.rewards >= terms.rewardsPerInviter ? [VoucherWithheld.emit({ campaignId, memberId: inviterId, reason: 'reward cap reached' }, {})] : campaignVouchers(referral, reward, { campaignId, memberId: inviterId, nextId, at: now, why: { kind: 'referral', friendId }, drawId: null, card: null, local });
  const toFriend = terms.to === 'inviter' ? [] : campaignVouchers(referral, reward, { campaignId, memberId: friendId, nextId, at: now, why: { kind: 'referred', inviterId }, drawId: null, card: null, local });
  return [qualified, ...toInviter, ...toFriend];
}

/** An offer published without conditions of its own takes the default terms (defaultTermsOf). */
function withConditions(terms: OfferTerms, settings: CrmSettings): OfferTerms {
  const conditions = defaultTermsOf(settings, (terms.brands ?? []).map((brand) => brand.brandId));
  return conditions.length > 0 ? { ...terms, conditions: [...conditions] } : terms;
}

function voucherIds(commandId: CommandId): () => RecordId {
  let n = 0;
  return () => recordIdOf(commandId, ++n);
}

interface Giving {
  readonly campaignId: RecordId;
  readonly memberId: RecordId;
  readonly nextId: () => RecordId;
  readonly at: Instant;
  readonly why: Why;
  readonly drawId: RecordId | null;
  readonly card: CardRef | null;
  /** The market the vouchers are given in: the group's, or the outlet's for a draw. The clock its validity and windows are read in. */
  readonly local: MarketFacts;
}

/** What giving a campaign's vouchers emits: the vouchers, or why none, and the claim of a draw. */
type GivenEvent = ReturnType<typeof VoucherIssued.emit> | ReturnType<typeof VoucherWithheld.emit> | ReturnType<typeof DrawClaimed.emit> | ReturnType<typeof CardClaimed.emit>;

/** One voucher per offer of `reward`, from a campaign already found open for it. */
function issued(open: OpenCampaign, reward: readonly CampaignOffer[], given: Giving): readonly ReturnType<typeof VoucherIssued.emit>[] {
  const { campaignId, memberId, at, why, drawId, card, local } = given;
  return reward.map((offer) =>
    VoucherIssued.emit({ voucherId: given.nextId(), memberId, campaignId, campaignName: open.campaign.name, offer: offer.offer, terms: offer.terms, ...validityOf(offer.terms, at, local), why, personalisation: null, send: null, drawId, card }, {}),
  );
}

/** The vouchers of `reward` from an open campaign, one per offer, or the one withheld event saying why the campaign gives none now. */
function campaignVouchers(open: OpenCampaign, reward: readonly CampaignOffer[], given: Giving): readonly (ReturnType<typeof VoucherIssued.emit> | ReturnType<typeof VoucherWithheld.emit>)[] {
  const reason = withheldReason(open, given.at, reward, given.local);
  if (reason !== null) return [VoucherWithheld.emit({ campaignId: given.campaignId, memberId: given.memberId, reason }, {})];
  return issued(open, reward, given);
}

/**
 * Whether a member may take a campaign's reward once more, against its limit
 * per member. A campaign's own link, draw or card counts per campaign: the
 * times they took any of its reward. A voucher's own QR (`offer`) counts per
 * voucher: how many of that offer's vouchers they took from the campaign,
 * however they came. So voucher A's QR and then B's give both, and after
 * either the campaign's link counts that take. A campaign set to one voucher
 * per member (`onePerMember`) counts a voucher's own QR per campaign too, so
 * after A's QR, B's is refused. Every take of an offer is a
 * take of its campaign too, so no member holds one voucher of a campaign more
 * times than its limit.
 */
function hasRoom(holder: Pick<MemberRow, 'taken'>, campaignId: RecordId, open: OpenCampaign, offer: RecordId | null = null): boolean {
  const { limitPerMember, onePerMember } = open.campaign;
  const taken = holder.taken[campaignId];
  return limitPerMember === null || (offer === null || onePerMember ? (taken?.times ?? 0) : (taken?.offers[offer] ?? 0)) < limitPerMember;
}

type ClaimRefusal = Extract<WithheldReason, 'draw used' | 'card used' | 'card void' | 'already entered' | 'campaign not open' | 'campaign ended' | 'campaign full' | 'over budget'> | 'unknown campaign';

/**
 * A member claiming a draw by its QR: the offers it drew from its campaign,
 * once per draw and once per member per campaign, and the claim at the
 * outlet of the voucher station that made it, in that outlet's market. A draw
 * nobody made, or of a campaign since revised past its offers, is `unknown campaign`.
 */
function claimOf(
  draw: DrawRow | undefined,
  outlet: OutletRow | undefined,
  index: CampaignIndexRow,
  holder: Pick<MemberRow, 'memberId' | 'taken'>,
  at: Instant,
  nextId: () => RecordId,
  loaded: { readonly market: Market } | undefined,
): { readonly events: readonly (ReturnType<typeof VoucherIssued.emit> | ReturnType<typeof DrawClaimed.emit>)[] } | { readonly refusal: ClaimRefusal; readonly campaignId: RecordId | null } {
  const refused = (refusal: ClaimRefusal) => ({ refusal, campaignId: draw?.campaignId ?? null });
  if (draw === undefined || outlet === undefined) return refused('unknown campaign');
  const local = localAt(outlet, loaded);
  if (draw.claimedBy === holder.memberId) return refused('already entered');
  if (draw.claimedBy !== null) return refused('draw used');
  const open = index.open[draw.campaignId];
  const reward = open?.offers.filter((offer) => draw.offerIds.includes(offer.offer.offerId)) ?? [];
  if (open === undefined || reward.length === 0) return refused('campaign ended');
  if (!hasRoom(holder, draw.campaignId, open)) return refused('already entered');
  const reason = withheldReason(open, at, reward, local);
  if (reason !== null) return refused(reason);
  const { memberId } = holder;
  const why = { kind: 'drawn', stationId: draw.stationId } as const;
  return {
    events: [
      ...issued(open, reward, { campaignId: draw.campaignId, memberId, nextId, at, why, drawId: draw.drawId, card: null, local }),
      DrawClaimed.emit({ drawId: draw.drawId, campaignId: draw.campaignId, memberId }, atOutlet(outlet, at, local)),
    ],
  };
}

/** A printed card's code: ten Crockford base32 characters of the hash of the print run's secret and the card's serial. */
export function cardCodeOf(secret: string, serial: number): CardCode {
  const bytes = sha256(utf8ToBytes(`card:${secret}:${String(serial)}`));
  let bits = 0;
  let value = 0;
  let code = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5 && code.length < 10) {
      code += CROCKFORD.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
    if (code.length === 10) break;
  }
  return CardCode.parse(code);
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * A member claiming a printed card by its QR: the reward of its range, once
 * per card and within the campaign's limit per member. A card no print run holds
 * is `unknown campaign`; a voided one `card void`; one already claimed
 * `card used` (or `already entered`, when the member claimed it).
 */
function cardClaimOf(
  printRun: PrintRunRow | undefined,
  code: CardCode,
  index: CampaignIndexRow,
  holder: Pick<MemberRow, 'memberId' | 'taken'>,
  at: Instant,
  nextId: () => RecordId,
  local: MarketFacts,
): { readonly events: readonly (ReturnType<typeof VoucherIssued.emit> | ReturnType<typeof CardClaimed.emit>)[] } | { readonly refusal: ClaimRefusal; readonly campaignId: RecordId | null } {
  const refused = (refusal: ClaimRefusal) => ({ refusal, campaignId: printRun?.campaignId ?? null });
  const card = printRun?.cards[code];
  if (printRun === undefined || card === undefined) return refused('unknown campaign');
  if (card.claimedBy === holder.memberId) return refused('already entered');
  if (card.claimedBy !== null) return refused('card used');
  if (card.voidedAt !== null) return refused('card void');
  const open = index.open[printRun.campaignId];
  const range = printRun.ranges.find((candidate) => card.serial >= candidate.from && card.serial <= candidate.to);
  const reward = open?.offers.filter((offer) => offer.offer.offerId === range?.offerId) ?? [];
  if (open === undefined || reward.length === 0) return refused('campaign ended');
  if (!hasRoom(holder, printRun.campaignId, open)) return refused('already entered');
  const reason = withheldReason(open, at, reward, local);
  if (reason !== null) return refused(reason);
  const { memberId } = holder;
  const { printRunId, campaignId } = printRun;
  return {
    events: [
      ...issued(open, reward, { campaignId, memberId, nextId, at, why: { kind: 'card', printRunId }, drawId: null, card: { printRunId, serial: card.serial }, local }),
      CardClaimed.emit({ printRunId, campaignId, memberId, serial: card.serial }, {}),
    ],
  };
}

/**
 * What a join or a sign-in through a link gives: the vouchers of its reward,
 * or why none. A voucher's QR its campaign stopped giving after the code was
 * asked for is withheld as `campaign ended`, as a draw of a revised campaign is.
 */
function linkVouchers(link: ReturnType<typeof linkOf>, memberId: RecordId, challenge: Pick<DataOf<typeof phoneChallenge>, 'source' | 'utm'>, nextId: () => RecordId, at: Instant, local: MarketFacts): readonly GivenEvent[] {
  if (link === null) return [];
  if ('refusal' in link) return [VoucherWithheld.emit({ campaignId: link.campaignId, memberId, reason: 'campaign ended' }, {})];
  const why = { kind: 'entered', source: challenge.source, ...(challenge.utm !== null && { utm: challenge.utm }) } as const;
  return campaignVouchers(link.open, link.reward, { campaignId: link.campaignId, memberId, nextId, at, why, drawId: null, card: null, local });
}

/** A claim the member cannot make, as the withheld event a join or a sign-in records instead (a draw nobody made records nothing). */
function withheldClaim(claim: { readonly refusal: ClaimRefusal; readonly campaignId: RecordId | null }, memberId: RecordId): readonly GivenEvent[] {
  if (claim.refusal === 'unknown campaign' || claim.campaignId === null) return [];
  return [VoucherWithheld.emit({ campaignId: claim.campaignId, memberId, reason: claim.refusal }, {})];
}

function codeRefusal(challenge: DataOf<typeof phoneChallenge>, settings: CrmSettings, now: Instant): 'challenge used' | 'no code sent' | 'code expired' | 'too many attempts' | null {
  if (challenge.consumedBy !== null) return 'challenge used';
  if (challenge.codeHash === null || challenge.codeSentAt === null) return 'no code sent';
  if (minutesBetween(challenge.codeSentAt, now) > settings.codeTtlMinutes) return 'code expired';
  if (challenge.attempts >= settings.maxAttempts) return 'too many attempts';
  return null;
}

/** How long past the code's own expiry a challenge verified on the code page stays good for the details page (Joel's default, 2026-11-07). */
const VERIFIED_FOR_MINUTES = 30;

/**
 * Why a `join` with no code may not use the challenge, or null: it must be
 * verified for this very pass, and still inside the code's expiry plus
 * VERIFIED_FOR_MINUTES, counted on the code's own clock (`codeSentAt`). Wrong
 * tries before the right one do not matter here: the verify already passed them.
 */
function verifiedRefusal(challenge: DataOf<typeof phoneChallenge>, pass: string | undefined, settings: CrmSettings, now: Instant): 'challenge used' | 'code not verified' | 'code expired' | null {
  if (challenge.consumedBy !== null) return 'challenge used';
  if (challenge.verified === null || challenge.codeSentAt === null || pass === undefined || passIdentityOf(pass).passHash !== challenge.verified.passHash) return 'code not verified';
  if (minutesBetween(challenge.codeSentAt, now) > settings.codeTtlMinutes + VERIFIED_FOR_MINUTES) return 'code expired';
  return null;
}

const ATTRIBUTION_DAYS = 30;

/** An outlet-scoped event's outlet and business day; the day stamps the outlet's market's zone (`local`, from localAt), which member-activity reads its clock back from. */
function atOutlet(outlet: OutletRow, at: Instant, local: MarketFacts) {
  return { outletId: outlet.outletId, businessDay: businessDayAt(at, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: outlet.reportingHour }) };
}

/** The range of a cash voucher run that a serial sits in, with the offer its cards give. */
function rangeOf(printRun: PrintRunRow | undefined, serial: number | undefined) {
  if (printRun === undefined || serial === undefined || printRun.kind !== 'cash voucher card') return undefined;
  return printRun.ranges.find((range) => serial >= range.from && serial <= range.to);
}

/**
 * The first and last day a cash voucher card works, both inclusive, and whether the run or the offer set each: from
 * the later of the run's first day and the offer's start day, to the earlier of the run's last day and the offer's
 * end date. An offer good for a number of days from issue sets no end: a bearer card is issued to nobody.
 */
function cardDaysOf(printRun: PrintRunRow, terms: OfferTerms): { readonly first: { readonly day: string; readonly setBy: 'run' | 'offer' }; readonly last: { readonly day: string; readonly setBy: 'run' | 'offer' } } {
  const { firstDay, lastDay } = printRun;
  if (firstDay === null || lastDay === null) throw new Error('a cash voucher run with no days');
  const offerEnd = terms.validity.kind === 'until' ? terms.validity.date : null;
  return {
    first: terms.startsOn !== null && terms.startsOn > firstDay ? { day: terms.startsOn, setBy: 'offer' } : { day: firstDay, setBy: 'run' },
    last: offerEnd !== null && offerEnd < lastDay ? { day: offerEnd, setBy: 'offer' } : { day: lastDay, setBy: 'run' },
  };
}

type CardOf = { readonly printRunId: string; readonly serial: number };

/**
 * The other card an order already has, or null: the one its draft holds now, else the one its draft or its receipt
 * used up. One order takes one card (the spec's R6), and the station's draft is not trusted for it: a second card is refused here too.
 */
function otherCardOf(has: readonly (CardOf | null | undefined)[], card: CardOf): CardOf | null {
  const other = has.find((one) => one != null && (one.printRunId !== card.printRunId || one.serial !== card.serial));
  return other == null ? null : { printRunId: other.printRunId, serial: other.serial };
}

/** What the lapse rule reads off a standing hold on a member's voucher or a cash voucher card (projections' HoldLife). */
type HoldLifeOf = { readonly heldAt: Instant; readonly holdSeconds: number; readonly businessDay: string; readonly keptAt: Instant | null; readonly pinnedAt: Instant | null };

/**
 * The lapse rule, for `lapse voucher holds`, `lapse card holds`, the takeover in `hold voucher` and `hold card`, and
 * `keep draft holds`: why a standing hold has ended, or null while it stands. `day closed`: the business day the hold
 * was taken on has ended (`today` is the business day now at the hold's outlet), pinned or not, so a kiosk that died
 * mid-payment cannot lock it for good and a payment opened after the day turned is refused before the diner pays.
 * `quiet`: the time since it was taken or last kept passed its window, and no paying keep pinned it.
 */
function holdEnded(hold: HoldLifeOf, now: Instant, today: string | null): 'quiet' | 'day closed' | null {
  if (today !== null && today > hold.businessDay) return 'day closed';
  if (hold.pinnedAt !== null) return null;
  const since = hold.keptAt !== null && isBefore(hold.heldAt, hold.keptAt) ? hold.keptAt : hold.heldAt;
  return minutesBetween(since, now) * 60 > hold.holdSeconds ? 'quiet' : null;
}

/** The business day it is now at an outlet, in its market's zone. */
const todayAt = (outlet: OutletRow | undefined, now: Instant, loaded: Parameters<typeof localAt>[1]): string | null => (outlet === undefined ? null : atOutlet(outlet, now, localAt(outlet, loaded)).businessDay.date);

/** The outlet rows of the holds a sweep reads, by `outlet <id>`. */
const outletRowsOf = (ids: readonly (string | undefined)[]) => Object.fromEntries([...new Set(ids.filter((id) => id !== undefined))].map((id) => [`outlet ${id}`, row(outlets, id)])) as Record<`outlet ${string}`, ProjectionRowEntry<typeof outlets>>;

/** What an automatic offer's terms name that the group must have: the outlets of its condition, the segment of its audience, the free items of its rewards. */
const outletsNamedBy = (terms: AutomaticTerms | undefined): readonly OutletId[] => terms?.conditions.flatMap((c) => (c.kind === 'at outlets' ? c.outletIds : [])) ?? [];
const segmentNamedBy = (terms: AutomaticTerms | undefined): string | undefined => {
  const audience = terms?.conditions.find((c) => c.kind === 'audience')?.audience;
  return audience?.kind === 'segment' ? audience.segmentId : undefined;
};
const freeItemsNamedBy = (terms: AutomaticTerms | undefined): readonly string[] => {
  const rewards = terms === undefined ? [] : terms.reward.kind === 'flat' ? [terms.reward.benefit] : terms.reward.steps.map((step) => step.reward);
  return [...new Set(rewards.flatMap((reward) => (reward.kind === 'free item' ? [reward.itemId] : [])))];
};

/** The outlets a by-link campaign's QRs stand at: its own and its placements'. */
const outletsNamed = (campaign: Campaign): readonly OutletId[] =>
  campaign.distribution.kind === 'by link' ? [campaign.distribution.outletId, ...(campaign.distribution.placements ?? []).map((placement) => placement.outletId)].filter((id) => id !== undefined) : [];

/** The terms a kiosk's hold fixes for its draft, from the voucher as it stands (its offer's revision in force). */
function heldTermsOf(voucher: VoucherRow): HeldVoucherTerms {
  const face = faceSenOf(voucher.terms);
  const { benefit, minSpendSen, minSpendGrams, foodOnly, orderTypes } = voucher.terms;
  return { offer: voucher.offer, name: voucher.campaignName, benefit, faceSen: face > 0 ? face : null, minSpendSen, minSpendGrams: minSpendGrams ?? null, foodOnly, orderTypes };
}

/** A voucher past its last day, whether or not the nightly lapse has recorded it yet. */
const voucherExpired = (voucher: VoucherRow, now: Instant) => voucher.status === 'lapsed' || (voucher.expiresAt !== null && isBefore(voucher.expiresAt, now));

/** When a cash voucher card was voided, or null: lost or stolen stock, voided by its serial. */
const voidedAtOf = (printRun: PrintRunRow, serial: number) => printRun.cashCards.find((one) => one.serial === serial)?.voidedAt ?? null;

/** The station a command came through in this role, or undefined: a member is identified at a cashier station, and draws are made at a voucher station. */
function stationAs(station: StationRow | undefined, role: StationRow['role']): StationRow | undefined {
  return station?.role === role ? station : undefined;
}

const cashierStation = (station: StationRow | undefined) => stationAs(station, 'cashier');

/** Where a scan is taken: staff at a cashier station, or a kiosk (an unattended station) itself, as its device. */
const scanStation = (station: StationRow | undefined, actor: Actor) => (actor.kind === 'device' ? stationAs(station, 'unattended') : cashierStation(station));

function memberIdOf(actor: Actor): string {
  return actor.kind === 'member' ? actor.memberId : '';
}

const { on, define } = deciderFor<typeof declared, CrmRecordKind>();

/**
 * The CRM decider. Pure. One handler per command; each names its state in
 * `load` and is held by the compiler to the emits and refusals the manifest
 * declares for its command.
 *
 * Invariants it owns:
 *  - the plaintext code and the phone never reach an event: the code hash and
 *    the phone are written to the `phone challenge` record, events carry
 *    `challengeId`;
 *  - `start sign-up` answers the same for members and non-members, so the
 *    public page cannot enumerate members; "already a member" is revealed only
 *    by a `join` with the right code, that is, to the phone's owner;
 *  - a code is checked within `codeTtlMinutes`, and a phone's codes at most
 *    `maxAttempts` times a market date, every code of the day together: a new
 *    request leaves the code in play and its wrong tries as they are, and a
 *    new code sent the same date keeps them, so asking again resets no guess
 *    count. A wrong code is an accepted `sign-up code rejected`, so the count
 *    survives. A phone out of tries is refused `too many codes` until the next
 *    market date, unless an outlet manager or the owner unlocks it (`unlock
 *    sign-up phone`, which also forgets the day's sends);
 *  - per phone, `resendAfterSeconds` between code requests, at most
 *    `maxCodesPerWindow` in any `codeWindowMinutes` and CODES_PER_PHONE_PER_DAY
 *    in any 24 hours, each refusal naming the real wait (the limits count
 *    codes that reached the phone, never a failed send); for the group, at
 *    most `maxCodesPerDay` codes asked for a market date, counted when the
 *    request is accepted, so sends still queued can never overshoot it. The
 *    first delivery attempt once it is reached emits `sign-up codes paused`
 *    (the staff's alert), and `start sign-up` refuses past it;
 *  - exactly one `voucher issued` per member, and one member per phone
 *    (challenge identity, then the member record's identity index as backstop);
 *  - `join` quotes the notice version in force;
 *  - the member record is written only by the `join` that consumes the challenge;
 *  - `erase member` deletes the member record's data and any phone challenge
 *    holding the phone, and keeps the phone's identity key, so a re-sign-up
 *    with that phone is refused `member erased` after the right code, never
 *    a second voucher (ruling 8).
 */
export const decider = define({
  'start sign-up': on('start sign-up', {
    load: (command) => ({
      challenge: recordByIdentity(phoneChallenge, { phone: command.body.phone }),
      // The holder, erased or not: an erased member keeps the phone's identity key (ruling 8).
      member: identityHolder(memberRecord, { phone: command.body.phone }),
      settings: settingsRow,
      printRun: row(printRuns, command.body.printRun ?? ''),
      index: indexRow,
      today: row(signUpCodes, GROUP_ROW),
    }),
    decide(state, command) {
      const { phone, utm, offer } = command.body;
      const source = scannedSource(state.index ?? NO_CAMPAIGNS, command.body.source, utm);
      const settings = settingsOf(state.settings);
      const now = command.issuedAt;
      const kept = (state.challenge?.data.requestedAt ?? []).filter((at) => minutesBetween(at, now) * 60 < Math.max(settings.codeWindowMinutes * 60, settings.resendAfterSeconds));
      const last = kept.at(-1);
      const sinceLast = last === undefined ? Infinity : minutesBetween(last, now) * 60;
      const challenge = state.challenge?.data;
      const locked = wrongGuessLock(challenge, settings, state.today, now);
      if (locked !== null) return refuse('too many codes', { retryAfterSeconds: locked, wrongCodes: true });
      const resending = challenge !== undefined && (challenge.pendingRequest !== null || codeRefusal(challenge, settings, now) === null);
      if (resending && sinceLast < settings.resendAfterSeconds) return refuse('resend too soon', { retryAfterSeconds: Math.ceil(settings.resendAfterSeconds - sinceLast) });
      const wait = codeLimitWait(challenge, settings, now);
      if (wait > 0) return refuse('too many codes', { retryAfterSeconds: wait });
      // The group's codes sent today, every phone together: past the budget no code is sent until the next market date.
      if (askedToday(state.today, now) >= settings.maxCodesPerDay) return refuse('code budget spent');
      // A voucher's QR that gives nothing is said before the code is sent; one its campaign stops giving before the join is withheld there.
      if (offer !== undefined) {
        const link = linkOf(state.index ?? NO_CAMPAIGNS, source, offer, command.commandId);
        if (link === null) return refuse('offer not in campaign');
        if ('refusal' in link) return refuse(link.refusal);
      }
      const challengeId = state.challenge?.id ?? recordIdOf(command.commandId);
      const card = command.body.card === undefined ? undefined : state.printRun?.cards[command.body.card];
      const cardRef = state.printRun === undefined || card === undefined ? null : { printRunId: state.printRun.printRunId, serial: card.serial };
      return accept(
        [SignUpCodeRequested.emit({ challengeId, source, channel: settings.channel, card: cardRef }, {})],
        [
          write(phoneChallenge, challengeId, {
            phone,
            source,
            utm: utm ?? null,
            offer: offer ?? null,
            // An erased holder is never named: the challenge holds the plaintext phone, and its id would re-link the phone to the erased member.
            memberOfPhone: state.member?.erased === false ? state.member.id : null,
            memberOfPhoneErased: state.member?.erased ?? false,
            requestedAt: [...kept, now],
            pendingRequest: command.commandId,
            codeHash: challenge?.consumedBy === null ? challenge.codeHash : null,
            codeSentAt: challenge?.consumedBy === null ? challenge.codeSentAt : null,
            attempts: challenge?.consumedBy === null ? challenge.attempts : 0,
            consumedBy: null,
            verified: null,
          }),
        ],
      );
    },
  }),

  'record sign-up code delivery': on('record sign-up code delivery', {
    load: (command) => ({ challenge: record(phoneChallenge, command.body.challengeId), settings: settingsRow, today: row(signUpCodes, GROUP_ROW) }),
    decide(state, command) {
      const { challengeId, request, delivery } = command.body;
      const settings = settingsOf(state.settings);
      const now = command.issuedAt;
      const budget = settings.maxCodesPerDay;
      const day = marketDateOf(state.today, now);
      const paused = askedToday(state.today, now) >= budget && state.today?.pausedOn !== day ? [SignUpCodesPaused.emit({ day, budget }, {})] : [];
      // A failed send is logged whether or not the challenge still exists: a
      // challenge swept before the send is the `no phone on record` failure.
      // Only the delivery of the latest request clears the pending one: a late outcome of an older request is still counted, and leaves a newer request pending.
      const settled = state.challenge?.pendingRequest === request ? { pendingRequest: null } : {};
      if (delivery.status === 'not delivered') {
        return accept(
          [SignUpCodeNotDelivered.emit({ challengeId, channel: delivery.channel, reason: delivery.reason }, {}), ...paused],
          state.challenge && 'pendingRequest' in settled ? [write(phoneChallenge, challengeId, settled)] : [],
        );
      }
      if (!state.challenge) return refuse('unknown challenge');
      const sentAt = [...sentWithinDay(state.challenge.sentAt, now), now];
      const previous = state.challenge.codeSentAt;
      const attempts = previous !== null && marketDateOf(state.today, previous) === day ? state.challenge.attempts : 0;
      return accept(
        [SignUpCodeSent.emit({ challengeId, channel: delivery.channel }, {}), ...paused],
        [write(phoneChallenge, challengeId, { codeHash: delivery.codeHash, codeSentAt: now, sentAt, ...settled, attempts, verified: null })],
      );
    },
  }),

  'unlock sign-up phone': on('unlock sign-up phone', {
    load: (command) => ({ challenge: recordByIdentity(phoneChallenge, { phone: command.body.phone }), settings: settingsRow, today: row(signUpCodes, GROUP_ROW) }),
    decide(state, command) {
      const settings = settingsOf(state.settings);
      const now = command.issuedAt;
      const challenge = state.challenge;
      if (challenge === undefined || (wrongGuessLock(challenge.data, settings, state.today, now) === null && codeLimitWait(challenge.data, settings, now) === 0)) return refuse('phone not locked');
      return accept(
        [SignUpPhoneUnlocked.emit({ challengeId: challenge.id }, {})],
        [write(phoneChallenge, challenge.id, { attempts: 0, sentAt: [], requestedAt: [], codeHash: null, codeSentAt: null, verified: null })],
      );
    },
  }),

  'tighten sign-up code limits': on('tighten sign-up code limits', {
    load: () => ({ settings: settingsRow }),
    decide(state) {
      const done = SignUpCodeLimitsTightened.emit({}, {});
      if (state.settings === undefined) return accept([done]);
      const current = state.settings.settings;
      const floor = DEFAULT_SETTINGS;
      return accept([
        done,
        CrmSettingsChanged.emit(
          {
            settings: {
              ...current,
              codeTtlMinutes: Math.min(current.codeTtlMinutes, floor.codeTtlMinutes),
              maxAttempts: Math.min(current.maxAttempts, floor.maxAttempts),
              maxCodesPerWindow: Math.min(current.maxCodesPerWindow, floor.maxCodesPerWindow),
              codeWindowMinutes: Math.max(current.codeWindowMinutes, floor.codeWindowMinutes),
              maxCodesPerDay: Math.min(current.maxCodesPerDay, floor.maxCodesPerDay),
            },
          },
          {},
        ),
      ]);
    },
  }),

  'verify sign-up code': on('verify sign-up code', {
    load: (command) => ({ challenge: record(phoneChallenge, command.body.challengeId), settings: settingsRow }),
    decide(state, command) {
      const { challengeId, code, pass } = command.body;
      const settings = settingsOf(state.settings);
      const now = command.issuedAt;
      const challenge = state.challenge;
      if (!challenge) return refuse('unknown challenge');
      const refusal = codeRefusal(challenge, settings, now);
      if (refusal !== null) return refuse(refusal);
      if (hashSignUpCode(challengeId, code) !== challenge.codeHash) {
        const attempt = challenge.attempts + 1;
        return accept([SignUpCodeRejected.emit({ challengeId, attempt }, {})], [write(phoneChallenge, challengeId, { attempts: attempt })]);
      }
      if (challenge.memberOfPhoneErased) return refuse('member erased');
      return accept(
        [SignUpCodeVerified.emit({ challengeId, member: challenge.memberOfPhone !== null }, {})],
        [write(phoneChallenge, challengeId, { verified: { passHash: passIdentityOf(pass).passHash, at: now } })],
      );
    },
  }),

  join: on('join', {
    load: (command) => ({ market: marketRow, challenge: record(phoneChallenge, command.body.challengeId), settings: settingsRow, index: indexRow, count: row(memberCount, GROUP_ROW), invite: row(inviteCodes, command.body.invite ?? ''), draw: row(draws, command.body.draw ?? ''), printRun: row(printRuns, command.body.printRun ?? '') }),
    thenLoad: (state) => ({ inviter: row(member, state.invite?.memberId ?? ''), invites: row(invites, state.invite?.memberId ?? ''), outlet: row(outlets, state.draw?.outletId ?? '') }),
    decide(state, command) {
      const local = localOf(state.market);
      const { challengeId, code, name, gender, birthday, yearOfBirth, consent, language, pass } = command.body;
      const settings = settingsOf(state.settings);
      const now = command.issuedAt;
      const challenge = state.challenge;
      if (!challenge) return refuse('unknown challenge');
      if (consent.noticeVersion !== settings.noticeVersion) return refuse('notice outdated', { inForce: settings.noticeVersion });
      // With a code, the code is checked here as it always was; without one, the challenge must be verified for this pass.
      const refusal = code === undefined ? verifiedRefusal(challenge, pass, settings, now) : codeRefusal(challenge, settings, now);
      if (refusal !== null) return refuse(refusal);
      if (code !== undefined && hashSignUpCode(challengeId, code) !== challenge.codeHash) {
        const attempt = challenge.attempts + 1;
        return accept([SignUpCodeRejected.emit({ challengeId, attempt }, {})], [write(phoneChallenge, challengeId, { attempts: attempt })]);
      }
      if (challenge.memberOfPhoneErased) return refuse('member erased');
      if (challenge.memberOfPhone !== null) return refuse('already a member');
      if (command.body.invite !== undefined && state.invite === undefined) return refuse('unknown invite code');
      const memberId = recordIdOf(command.commandId);
      const memberNumber = nextMemberNumber(state.count);
      const index = state.index ?? NO_CAMPAIGNS;
      const nextId = voucherIds(command.commandId);
      const link = linkOf(index, challenge.source, challenge.offer, command.commandId);
      const { card } = command.body;
      const invited = state.inviter !== undefined && state.inviter.erasedAt === null;
      const via: JoinRoute = command.body.draw !== undefined ? 'draw' : card !== undefined ? 'printed card' : link !== null ? 'event QR' : invited ? 'referral' : 'sign-up';
      // A joining voucher gives to a plain sign-up, and to the other routes it names (Joel, 2026-10-14): a card's joiner can hold both the card's reward and the joining voucher.
      const onJoin = Object.entries(index.open).filter(([, open]) => open.campaign.distribution.kind === 'on join' && (via === 'sign-up' || open.campaign.distribution.alsoOn.includes(via)));
      const give = (id: string, open: OpenCampaign, why: Why) => campaignVouchers(open, rewardOf(open, pickOf(command.commandId, id)), { campaignId: RecordId.parse(id), memberId, nextId, at: now, why, drawId: null, card: null, local });
      const stranger = { memberId, taken: {} };
      const claim = command.body.draw !== undefined ? claimOf(state.draw, state.outlet, index, stranger, now, nextId, state.market) : card !== undefined ? cardClaimOf(state.printRun, card, index, stranger, now, nextId, local) : null;
      const routed: readonly GivenEvent[] = claim !== null ? ('events' in claim ? claim.events : withheldClaim(claim, memberId)) : linkVouchers(link, memberId, challenge, nextId, now, local);
      const vouchers: readonly GivenEvent[] = [...routed, ...onJoin.flatMap(([id, open]) => give(id, open, { kind: 'joined', via }))];
      return accept(
        [
          MemberJoined.emit({ memberId, challengeId, memberNumber, source: challenge.source, ...(link !== null && { campaignId: link.campaignId }), ...(challenge.utm !== null && { utm: challenge.utm }), outletId: recruiterOf(index, challenge.source), language, nameGiven: true, birthdayGiven: true }, {}),
          ConsentRecorded.emit({ memberId, noticeVersion: consent.noticeVersion, channels: consent.channels }, {}),
          ...vouchers,
          ...(pass === undefined ? [] : [MemberPassIssued.emit({ memberId }, {})]),
          ...(state.inviter === undefined || state.inviter.erasedAt !== null
            ? []
            : [MemberReferred.emit({ memberId, inviterId: state.inviter.memberId }, {}), ...referralPaid(index, 'on sign-up', { inviterId: state.inviter.memberId, rewards: state.invites?.rewards ?? 0, friendId: memberId }, command.commandId, now, nextId, local)]),
        ],
        [
          write(memberRecord, memberId, { phone: challenge.phone, name, gender, birthday, yearOfBirth }),
          write(phoneChallenge, challengeId, { consumedBy: command.commandId, memberOfPhone: memberId }),
          ...(pass === undefined ? [] : [write(memberPass, memberId, passIdentityOf(pass))]),
        ],
      );
    },
  }),

  'sign in member': on('sign in member', {
    load: (command) => ({ market: marketRow, challenge: record(phoneChallenge, command.body.challengeId), settings: settingsRow, index: indexRow, draw: row(draws, command.body.draw ?? ''), printRun: row(printRuns, command.body.printRun ?? '') }),
    thenLoad: (state) => ({ member: row(member, state.challenge?.memberOfPhone ?? ''), outlet: row(outlets, state.draw?.outletId ?? '') }),
    decide(state, command) {
      const local = localOf(state.market);
      const { challengeId, code, pass } = command.body;
      const settings = settingsOf(state.settings);
      const now = command.issuedAt;
      const challenge = state.challenge;
      if (!challenge) return refuse('unknown challenge');
      const refusal = codeRefusal(challenge, settings, now);
      if (refusal !== null) return refuse(refusal);
      if (hashSignUpCode(challengeId, code) !== challenge.codeHash) {
        const attempt = challenge.attempts + 1;
        return accept([SignUpCodeRejected.emit({ challengeId, attempt }, {})], [write(phoneChallenge, challengeId, { attempts: attempt })]);
      }
      if (challenge.memberOfPhoneErased) return refuse('member erased');
      if (challenge.memberOfPhone === null || state.member === undefined) return refuse('not a member');
      const memberId = challenge.memberOfPhone;
      const index = state.index ?? NO_CAMPAIGNS;
      const nextId = voucherIds(command.commandId);
      const link = linkOf(index, challenge.source, challenge.offer, command.commandId);
      const { card } = command.body;
      const claim = command.body.draw !== undefined ? claimOf(state.draw, state.outlet, index, state.member, now, nextId, state.market) : card !== undefined ? cardClaimOf(state.printRun, card, index, state.member, now, nextId, local) : null;
      const vouchers: readonly GivenEvent[] =
        claim !== null
          ? 'events' in claim
            ? claim.events
            : withheldClaim(claim, memberId)
          : link !== null && 'reward' in link && !hasRoom(state.member, link.campaignId, link.open, link.offer)
            ? link.open.campaign.onePerMember
              ? [VoucherWithheld.emit({ campaignId: link.campaignId, memberId, reason: 'already entered' }, {})]
              : []
            : linkVouchers(link, memberId, challenge, nextId, now, local);
      return accept(
        [MemberPassIssued.emit({ memberId }, {}), ...vouchers],
        [write(memberPass, memberId, passIdentityOf(pass)), write(phoneChallenge, challengeId, { consumedBy: command.commandId })],
      );
    },
  }),

  'enter campaign': on('enter campaign', {
    load: (command) => ({ market: marketRow, index: indexRow, member: row(member, memberIdOf(command.actor)), draw: row(draws, command.body.draw ?? ''), printRun: row(printRuns, command.body.printRun ?? '') }),
    thenLoad: (state) => ({ outlet: row(outlets, state.draw?.outletId ?? '') }),
    decide(state, command) {
      const local = localOf(state.market);
      if (state.member === undefined) return refuse('not a member');
      if (state.member.erasedAt !== null) return refuse('member erased');
      const index = state.index ?? NO_CAMPAIGNS;
      const nextId = voucherIds(command.commandId);
      const now = command.issuedAt;
      if (command.body.draw !== undefined) {
        const claim = claimOf(state.draw, state.outlet, index, state.member, now, nextId, state.market);
        return 'events' in claim ? accept(claim.events) : refuse(claim.refusal);
      }
      if (command.body.card !== undefined) {
        const claim = cardClaimOf(state.printRun, command.body.card, index, state.member, now, nextId, local);
        return 'events' in claim ? accept(claim.events) : refuse(claim.refusal);
      }
      const { utm, offer } = command.body;
      const source = command.body.source === undefined ? undefined : scannedSource(index, command.body.source, utm);
      const link = source === undefined ? null : linkOf(index, source, offer ?? null, command.commandId);
      if (source === undefined || link === null) return refuse('unknown campaign');
      if ('refusal' in link) return refuse(link.refusal);
      const { campaignId, open, reward } = link;
      if (!hasRoom(state.member, campaignId, open, link.offer)) return refuse('already entered');
      const reason = withheldReason(open, now, reward, local);
      if (reason !== null) return refuse(reason);
      return accept(issued(open, reward, { campaignId, memberId: state.member.memberId, nextId, at: now, why: { kind: 'entered', source, ...(utm !== undefined && { utm }) }, drawId: null, card: null, local }));
    },
  }),

  'set game rewards': on('set game rewards', {
    load: (command) => ({ campaign: row(campaigns, command.body.campaignId), index: indexRow }),
    decide(state, command) {
      const { campaignId, tiers, rewardsADay } = command.body;
      if (state.campaign === undefined) return refuse('unknown campaign');
      const open = state.index?.open[campaignId];
      if (state.campaign.endedAt !== null || open === undefined) return refuse('campaign ended');
      if (state.campaign.campaign.distribution.kind !== 'by game') return refuse('not a game campaign');
      const rewards: GameReward[] = [];
      for (const tier of tiers) {
        const offer = open.offers.find((each) => each.offer.offerId === tier.offerId);
        if (offer === undefined) return refuse('offer not in campaign');
        rewards.push({ ...tier, name: offer.name, terms: offer.terms });
      }
      return accept([GameRewardsSet.emit({ campaignId, tiers: rewards, rewardsADay }, {})]);
    },
  }),

  'collect game reward': on('collect game reward', {
    load: (command) => ({
      market: marketRow,
      index: indexRow,
      member: row(member, memberIdOf(command.actor)),
      rewards: row(gameRewards, GROUP_ROW),
      guess: row(gameGuesses, command.body.guessId),
      claim: row(collectedGameRewards, command.body.guessId),
      claimer: row(gameRewardCollectors, memberIdOf(command.actor)),
    }),
    decide(state, command) {
      const local = localOf(state.market);
      if (state.member === undefined) return refuse('not a member');
      if (state.member.erasedAt !== null) return refuse('member erased');
      const { memberId } = state.member;
      const { guess, rewards } = state;
      if (guess === undefined || guess.visitorId !== command.body.visitorId || (guess.memberId !== null && guess.memberId !== memberId)) return refuse('unknown guess');
      if (state.claim !== undefined) return refuse('guess already collected');
      const today = CalendarDate.parse(calendarDateAt(command.issuedAt, local.utcOffsetMinutes));
      if (guess.date !== today) return refuse('guess too old');
      const tier = guess.round === 'real' ? rewards?.tiers.find((each) => guess.closenessBp <= each.withinBp) : undefined;
      if (rewards === undefined || tier === undefined) return refuse('no reward');
      if (state.claimer?.playedOn === today && state.claimer.rewards >= rewards.rewardsADay) return refuse('no rewards left today');
      const { campaignId } = rewards;
      const open = state.index?.open[campaignId];
      if (open === undefined) return refuse('campaign ended');
      const reward = open.offers.filter((each) => each.offer.offerId === tier.offerId);
      if (reward.length === 0) return refuse('no reward');
      if (!hasRoom(state.member, campaignId, open)) return refuse('already entered');
      const reason = withheldReason(open, command.issuedAt, reward, local);
      if (reason !== null) return refuse(reason);
      const why = { kind: 'game', guessId: guess.guessId, playedOn: today } as const;
      return accept(issued(open, reward, { campaignId, memberId, nextId: voucherIds(command.commandId), at: command.issuedAt, why, drawId: null, card: null, local }));
    },
  }),

  'open join page': on('open join page', {
    load: (command) => ({ printRun: row(printRuns, command.body.printRun ?? '') }),
    decide(state, command) {
      if (command.body.card === undefined) return accept([]);
      const card = state.printRun?.cards[command.body.card];
      if (state.printRun === undefined || card === undefined) return refuse('unknown card');
      if (card.voidedAt !== null) return refuse('card void');
      const { printRunId, campaignId } = state.printRun;
      return accept([CardScanned.emit({ printRunId, campaignId, serial: card.serial }, {})]);
    },
  }),

  'identify member': on('identify member', {
    load: (command) => ({ market: marketRow, holder: recordByIdentity(memberPass, passIdentityOf(command.body.pass)), station: row(stations, command.station ?? '') }),
    thenLoad: (state) => ({ member: row(member, state.holder?.id ?? ''), activity: row(memberActivity, state.holder?.id ?? ''), outlet: row(outlets, state.station?.outletId ?? '') }),
    decide(state, command) {
      const station = scanStation(state.station, command.actor);
      if (station === undefined || state.outlet === undefined) return refuse(command.actor.kind === 'device' ? 'not at an unattended station' : 'not at a cashier station');
      const local = localAt(state.outlet, state.market);
      if (state.holder === undefined || state.member === undefined) return refuse('unknown member pass');
      const { memberId, memberNumber } = state.member;
      const identificationId = recordIdOf(command.commandId);
      const attributed = state.outlet.trading === 'test' ? [] : Object.entries(state.activity?.arms ?? {})
        .filter(([, arm]) => !arm.visited && minutesBetween(arm.at, command.issuedAt) <= ATTRIBUTION_DAYS * 1440)
        .map(([campaignId, arm]) => VisitAttributed.emit({ campaignId: RecordId.parse(campaignId), memberId, arm: arm.arm }, {}));
      return accept([MemberIdentified.emit({ identificationId, memberId, memberNumber: memberNumber ?? null, stationId: station.stationId, draftId: command.actor.kind === 'device' ? (command.body.draftId ?? null) : null }, atOutlet(state.outlet, command.issuedAt, local)), ...attributed]);
    },
  }),

  'redeem voucher': on('redeem voucher', {
    load: (command) => ({ market: marketRow, identification: row(identifications, command.body.identificationId), voucher: row(vouchers, command.body.voucherId), held: row(voucherHolds, command.body.voucherId), index: indexRow, station: row(stations, command.station ?? '') }),
    thenLoad: (state) => ({ outlet: row(outlets, state.identification?.outletId ?? ''), holdOutlet: row(outlets, state.held?.hold?.outletId ?? ''), friend: row(member, state.identification?.memberId ?? '') }),
    lastLoad: (state) => ({ inviter: row(member, state.friend?.referredBy ?? ''), invites: row(invites, state.friend?.referredBy ?? '') }),
    decide(state, command) {
      const local = localOf(state.market);
      const { identification, voucher, outlet } = state;
      const now = command.issuedAt;
      const station = cashierStation(state.station);
      if (station === undefined) return refuse('not at a cashier station');
      if (identification === undefined || identification.stationId !== station.stationId || outlet === undefined || minutesBetween(identification.at, now) > IDENTIFICATION_FRESH_MINUTES) return refuse('scan the member QR again');
      if (identification.voucherId !== null) return refuse('one voucher per visit');
      if (voucher === undefined || voucher.memberId !== identification.memberId) return refuse("not this member's voucher");
      if (voucher.redeemed !== null) return refuse('already redeemed', { redeemedAt: voucher.redeemed.at });
      if (voucher.revoked !== null) return refuse('revoked');
      if (voucher.validFrom !== null && isBefore(now, voucher.validFrom)) return refuse('not valid yet', { validFrom: voucher.validFrom });
      if (voucher.expiresAt !== null && isBefore(voucher.expiresAt, now)) return refuse('expired', { expiresAt: voucher.expiresAt });
      const here = localAt(outlet, state.market);
      if (voucher.terms.window !== null && !inWindow(voucher.terms.window, now, here)) {
        const { weekdays, hours } = voucher.terms.window;
        return refuse('outside its days and hours', { weekdays: weekdays.join(' '), ...(hours !== null && { from: hours.from, until: hours.until }) });
      }
      if (voucher.terms.outlets !== undefined && !voucher.terms.outlets.some((at) => at.outletId === outlet.outletId)) return refuse('another outlet', { outlets: voucher.terms.outlets.map((at) => at.name).join(', ') });
      if (voucher.terms.brands !== undefined && !voucher.terms.brands.some((at) => at.brandId === outlet.brandId)) return refuse('another brand', { brands: voucher.terms.brands.map((at) => at.name).join(', ') });
      // A kiosk's order holds it now (by the lapse rule, swept or not): the diner there may pay with it.
      const hold = state.held?.hold ?? null;
      if (hold !== null && holdEnded(hold, now, todayAt(state.holdOutlet ?? outlet, now, state.market)) === null) return refuse('held on another order', { stationId: hold.stationId });
      const { voucherId, memberId, campaignId } = voucher;
      const redeemed = VoucherRedeemed.emit({ voucherId, memberId, campaignId, identificationId: identification.identificationId, issuedAt: voucher.issuedAt, faceSen: faceSenOf(voucher.terms), stationId: station.stationId, card: voucher.card, offer: voucher.offer, ...(voucher.why.kind === 'entered' && { source: voucher.why.source }), atPayment: null }, atOutlet(outlet, now, here));
      const { friend, inviter } = state;
      if (outlet.trading === 'test' || friend === undefined || friend.redeemed > 0 || friend.referralQualifiedAt !== null || inviter === undefined || inviter.erasedAt !== null) return accept([redeemed]);
      return accept([redeemed, ...referralPaid(state.index ?? NO_CAMPAIGNS, 'on first redemption', { inviterId: inviter.memberId, rewards: state.invites?.rewards ?? 0, friendId: memberId }, command.commandId, now, voucherIds(command.commandId), local)]);
    },
  }),

  'revoke voucher': on('revoke voucher', {
    load: (command) => ({ voucher: row(vouchers, command.body.voucherId), held: row(voucherHolds, command.body.voucherId) }),
    decide(state, command) {
      const voucher = state.voucher;
      if (voucher === undefined) return refuse('unknown voucher');
      if (voucher.redeemed !== null) return refuse('already redeemed', { redeemedAt: voucher.redeemed.at });
      if (voucher.revoked !== null) return refuse('revoked');
      if (voucher.lapsedAt !== null) return refuse('expired');
      const { voucherId, memberId, campaignId } = voucher;
      const hold = state.held?.hold ?? null;
      const ended = hold === null ? [] : [VoucherHoldLapsed.emit({ voucherId, memberId, draftId: hold.draftId, stationId: hold.stationId }, {})];
      return accept([VoucherRevoked.emit({ voucherId, memberId, campaignId, reason: command.body.reason }, {}), ...ended]);
    },
  }),

  'lapse vouchers': on('lapse vouchers', {
    load: (command) => ({ calendar: row(lapseCalendar, command.body.date) }),
    thenLoad: (state) => Object.fromEntries((state.calendar?.voucherIds ?? []).map((id) => [`voucher ${id}`, row(vouchers, id)])) as Record<`voucher ${string}`, ProjectionRowEntry<typeof vouchers>>,
    decide(state, command) {
      const lapsed = (state.calendar?.voucherIds ?? []).flatMap((id) => {
        const voucher = state[`voucher ${id}`];
        if (voucher === undefined || voucher.status !== 'usable' || voucher.expiresAt === null || !isBefore(voucher.expiresAt, command.issuedAt)) return [];
        return [VoucherLapsed.emit({ voucherId: voucher.voucherId, memberId: voucher.memberId, campaignId: voucher.campaignId }, {})];
      });
      return accept(lapsed);
    },
  }),

  'define segment': on('define segment', {
    load: (command) => ({ segment: row(segments, command.body.segmentId ?? recordIdOf(command.commandId)) }),
    decide(state, command) {
      const { segmentId, name, rule } = command.body;
      if (segmentId !== undefined && state.segment === undefined) return refuse('unknown segment');
      return accept([SegmentDefined.emit({ segmentId: segmentId ?? recordIdOf(command.commandId), revision: (state.segment?.revision ?? 0) + 1, name, rule }, {})]);
    },
  }),

  'start campaign run': on('start campaign run', {
    load: (command) => ({ campaign: row(campaigns, command.body.campaignId), index: indexRow }),
    thenLoad: (state) => ({ segment: row(segments, state.campaign?.campaign.distribution.kind === 'to audience' ? state.campaign.campaign.distribution.segmentId : '') }),
    decide(state, command) {
      const { campaignId } = command.body;
      if (state.campaign === undefined) return refuse('unknown campaign');
      if (state.campaign.campaign.distribution.kind !== 'to audience') return refuse('not an audience campaign');
      if (state.index?.open[campaignId] === undefined) return refuse('campaign ended');
      if (state.segment === undefined) return refuse('unknown segment');
      const { segmentId, revision, rule } = state.segment;
      return accept([CampaignRunStarted.emit({ runId: recordIdOf(command.commandId), campaignId, segmentId, revision, rule }, {})]);
    },
  }),

  'issue campaign voucher': on('issue campaign voucher', {
    load: (command) => ({
      market: marketRow,
      run: row(campaignRuns, command.body.runId),
      index: indexRow,
      member: row(member, command.body.memberId),
      activity: row(memberActivity, command.body.memberId),
    }),
    decide(state, command) {
      const local = localOf(state.market);
      const { runId, memberId, choice } = command.body;
      const { run, member: candidate, activity } = state;
      if (run === undefined) return refuse('unknown run');
      const open = state.index?.open[run.campaignId];
      if (open === undefined || open.campaign.distribution.kind !== 'to audience') return accept([]);
      if (candidate === undefined || candidate.erasedAt !== null || candidate.entered.includes(run.campaignId) || activity?.arms[run.campaignId] !== undefined) return accept([]);
      const now = command.issuedAt;
      if (!inSegment(run.rule, { member: candidate, activity, at: now, local })) return accept([]);
      const campaignId = run.campaignId;
      const { send, holdoutPercent, personalise } = open.campaign.distribution;
      if (send !== null && candidate.consent?.channels[send] !== true) return accept([VoucherWithheld.emit({ campaignId, memberId, reason: 'no consent' }, {})]);
      if (inHoldout(campaignId, memberId, holdoutPercent)) return accept([VoucherWithheld.emit({ campaignId, memberId, reason: 'holdout' }, {})]);
      const [base] = open.offers;
      if (base === undefined) return accept([]);
      const chosen = personalise === null || choice === null ? null : choice;
      const withinBounds = chosen !== null && personalise !== null && faceSenOf({ ...base.terms, benefit: chosen.benefit }) <= personalise.maxSen;
      const terms: OfferTerms = withinBounds ? { ...base.terms, benefit: chosen.benefit } : base.terms;
      const personalisation = chosen === null ? null : withinBounds ? chosen.personalisation : { ...chosen.personalisation, reasons: ['over bounds' as const] };
      const why = { kind: 'audience', runId, segmentId: run.segmentId, revision: run.revision, rule: run.rule } as const;
      const reason = withheldReason(open, now, [{ ...base, terms }], local);
      if (reason !== null) return accept([VoucherWithheld.emit({ campaignId, memberId, reason }, {})]);
      return accept([
        VoucherIssued.emit({ voucherId: recordIdOf(command.commandId, 1), memberId, campaignId, campaignName: open.campaign.name, offer: base.offer, terms, ...validityOf(terms, now, local), why, personalisation, send, drawId: null, card: null }, {}),
      ]);
    },
  }),

  'advance campaign run': on('advance campaign run', {
    load: (command) => ({ run: row(campaignRuns, command.body.runId) }),
    decide(state, command) {
      const { runId, after, last } = command.body;
      if (state.run === undefined) return refuse('unknown run');
      if (state.run.finishedAt !== null) return accept([]);
      if (last || after === null) return accept([CampaignRunFinished.emit({ runId }, {})]);
      return accept([CampaignRunAdvanced.emit({ runId, after }, {})]);
    },
  }),

  'view voucher': on('view voucher', {
    load: (command) => ({ voucher: row(vouchers, command.body.voucherId) }),
    decide(state, command) {
      const voucher = state.voucher;
      if (voucher === undefined || voucher.memberId !== memberIdOf(command.actor)) return refuse('unknown voucher');
      if (voucher.viewedAt !== null) return accept([]);
      return accept([VoucherViewed.emit({ voucherId: voucher.voucherId, memberId: voucher.memberId, campaignId: voucher.campaignId }, {})]);
    },
  }),

  'withdraw consent': on('withdraw consent', {
    load: (command) => ({ member: row(member, command.body.memberId) }),
    decide(state, command) {
      const { memberId, channel } = command.body;
      if (!state.member) return refuse('not a member');
      if (state.member.erasedAt !== null) return refuse('member erased');
      if (state.member.consent?.channels[channel] !== true) return refuse('not opted in');
      return accept([ConsentWithdrawn.emit({ memberId, channel }, {})]);
    },
  }),

  /**
   * One member's full phone, for a manager (the command's default staff
   * role: a cashier is not allowed before this runs). The event names the
   * member only; the cloud reads the phone from the record onto the answer.
   * An erased member has no phone left, so nothing is recorded as shown.
   */
  'reveal member phone': on('reveal member phone', {
    load: (command) => ({ member: row(member, command.body.memberId) }),
    decide(state, command) {
      if (!state.member) return refuse('not a member');
      if (state.member.erasedAt !== null) return refuse('member erased');
      return accept([MemberPhoneRevealed.emit({ memberId: command.body.memberId }, {})]);
    },
  }),

  /**
   * A page names the ids on screen: each must be a member who joined (an
   * erased one included: the cloud finds no data to show for it). A filter is
   * matched by the store against the member records, erased ones never, a
   * page of ids at a time; an export is matched the same way among the ids
   * it names, so it reveals only the members it exports. The event says how
   * many matched and which were served, never the filter.
   */
  'reveal member details': on('reveal member details', {
    load: (command) => {
      const { purpose, memberIds, filter, after } = command.body;
      switch (purpose) {
        case 'page':
          return Object.fromEntries((memberIds ?? []).map((memberId, at) => [`m${String(at)}`, row(member, memberId)]));
        case 'filter':
          return { matched: recordsMatching(memberRecord, matchesOf(filter ?? {}), { ...(after !== undefined && { after }), limit: MAX_REVEAL }) };
        case 'export':
          return { matched: recordsMatching(memberRecord, matchesOf(filter ?? {}), { ids: memberIds ?? [], limit: MAX_REVEAL }) };
      }
    },
    decide(state, command) {
      const { purpose, revealId } = command.body;
      // The load's two shapes (rows by place, or the match) are one union to tsc; each branch reads the shape its purpose loaded.
      const loaded = state as Readonly<Record<string, unknown>>;
      if (purpose === 'page') {
        const memberIds = command.body.memberIds ?? [];
        if (memberIds.some((_, at) => loaded[`m${String(at)}`] === undefined)) return refuse('not a member');
        return accept([MemberDetailsRevealed.emit({ purpose, memberIds, count: memberIds.length }, {})]);
      }
      const matched = loaded['matched'] as RecordsMatched;
      // A filter's page short of the limit leaves no match after it; a full one may, and the next page (perhaps empty) says. An export's page says itself.
      const last = purpose === 'export' ? (command.body.last ?? true) : matched.ids.length < MAX_REVEAL;
      return accept([MemberDetailsRevealed.emit({ purpose, memberIds: [...matched.ids], count: matched.count, ...(revealId !== undefined && { revealId, last }) }, {})]);
    },
  }),

  'export vouchers': on('export vouchers', {
    load: () => ({}),
    decide(_, command) {
      return accept([VouchersExported.emit({ exportId: command.body.exportId, count: command.body.count }, {})]);
    },
  }),

  /**
   * An export names the ids it lists, a page at a time: the store matches
   * them against the member records (erased ones never), narrowed by the
   * filter when it names one, so the event names only the members whose
   * values the answer holds. It says how many and which, never the filter.
   */
  'export members': on('export members', {
    load: (command) => ({ matched: recordsMatching(memberRecord, matchesOf(command.body.filter ?? {}), { ids: command.body.memberIds, limit: MAX_REVEAL }) }),
    decide(state, command) {
      return accept([MembersExported.emit({ memberIds: [...state.matched.ids], count: state.matched.count, exportId: command.body.exportId, last: command.body.last ?? true }, {})]);
    },
  }),

  'erase member': on('erase member', {
    load: (command) => ({ member: row(member, command.body.memberId), record: record(memberRecord, command.body.memberId) }),
    decide(state, command) {
      const { memberId } = command.body;
      if (!state.member) return refuse('not a member');
      if (state.member.erasedAt !== null) return refuse('member erased');
      return accept(
        [MemberErased.emit({ memberId }, {})],
        [
          erase(memberRecord, memberId),
          erase(memberPass, memberId),
          // A challenge for the same phone (re-armed by a repeat sign-up, or not yet swept) holds the phone in plaintext too.
          ...(state.record ? [eraseByIdentity(phoneChallenge, { phone: state.record.phone })] : []),
        ],
      );
    },
  }),

  'publish offer': on('publish offer', {
    load: (command) => ({
      offer: row(offers, command.body.offerId ?? recordIdOf(command.commandId)),
      automatic: row(automaticOffers, command.body.offerId ?? recordIdOf(command.commandId)),
      settings: settingsRow,
      market: marketRow,
      index: indexRow,
      given: row(offerVouchers, command.body.offerId ?? ''),
      segment: row(segments, segmentNamedBy(command.body.given?.terms) ?? ''),
    }),
    thenLoad: (state, command): Record<`voucher ${string}`, ProjectionRowEntry<typeof vouchers>> & Record<`campaign ${string}`, ProjectionRowEntry<typeof campaigns>> & Record<`item ${string}`, ProjectionRowEntry<typeof menuItems>> & ReturnType<typeof outletRowsOf> => ({
      ...(Object.fromEntries([
        ...(state.given?.voucherIds ?? []).map((id) => [`voucher ${id}`, row(vouchers, id)] as const),
        ...campaignsGiving(state.index, command.body.offerId).map((id) => [`campaign ${id}`, row(campaigns, id)] as const),
        ...freeItemsNamedBy(command.body.given?.terms).map((id) => [`item ${id}`, row(menuItems, id)] as const),
      ]) as Record<`voucher ${string}`, ProjectionRowEntry<typeof vouchers>> & Record<`campaign ${string}`, ProjectionRowEntry<typeof campaigns>> & Record<`item ${string}`, ProjectionRowEntry<typeof menuItems>>),
      ...outletRowsOf(outletsNamedBy(command.body.given?.terms)),
    }),
    decide(state, command) {
      const { offerId, name, given: automatically, terms: byVoucher } = command.body;
      if (offerId !== undefined && state.offer === undefined && state.automatic === undefined) return refuse('unknown offer');
      if (state.offer?.archivedAt != null || state.automatic?.archivedAt != null) return refuse('offer archived');
      // An offer keeps the way it is given: its vouchers, or the orders it was decided on, read it as it was.
      if (automatically !== undefined) {
        if (state.offer !== undefined) return refuse('offer given by voucher');
        const { terms } = automatically;
        if (outletsNamedBy(terms).some((id) => state[`outlet ${id}`] === undefined)) return refuse('unknown outlet');
        if (segmentNamedBy(terms) !== undefined && state.segment === undefined) return refuse('unknown segment');
        if (freeItemsNamedBy(terms).some((id) => !onSale(state[`item ${id}`]))) return refuse('unknown item');
        return accept([AutomaticOfferPublished.emit({ offerId: offerId ?? recordIdOf(command.commandId), revision: (state.automatic?.revision ?? 0) + 1, name, terms: automatically.terms }, {})]);
      }
      if (state.automatic !== undefined) return refuse('offer given automatically');
      if (byVoucher === undefined) throw new Error('publish offer: the schema lets through neither terms nor given');
      // The order types in one order however they were ticked, as a print run keeps them.
      const sent = { ...byVoucher, orderTypes: ORDER_TYPES.filter((type) => byVoucher.orderTypes.includes(type)) };
      const terms = sent.conditions === undefined ? withConditions(sent, settingsOf(state.settings)) : sent;
      const published = OfferPublished.emit({ offerId: offerId ?? recordIdOf(command.commandId), revision: (state.offer?.revision ?? 0) + 1, name, terms }, {});
      if (offerId === undefined || state.offer === undefined) return accept([published]);
      const from = state.offer.revision;
      const to: OfferRef = { offerId, revision: from + 1 };
      const vouchersGiven = command.body.vouchersGiven ?? 'follow';
      // Every open campaign that gives the offer gives the new revision from now on, whichever the choice: new pick-ups always get it.
      const campaignsSet = campaignsGiving(state.index, offerId).flatMap((id) => {
        const campaign = state[`campaign ${id}`];
        if (campaign === undefined) return [];
        const offered = campaign.offers.map((one) => (one.offer.offerId === offerId ? { ...one, offer: to, name, terms } : one));
        return [CampaignSet.emit({ campaignId: campaign.campaignId, revision: campaign.revision + 1, campaign: campaign.campaign, offers: offered }, {})];
      });
      const unused = vouchersGiven === 'keep' ? [] : (state.given?.voucherIds ?? []).flatMap((id) => {
        const voucher = state[`voucher ${id}`];
        return voucher?.status === 'usable' && (voucher.expiresAt === null || !isBefore(voucher.expiresAt, command.issuedAt)) ? [voucher] : [];
      });
      const local = localOf(state.market);
      // A benefit chosen for the member (personalisation) is theirs: that voucher keeps its terms.
      const following = unused.filter((voucher) => voucher.personalisation === null);
      // Days count from the day each was given. One whose new last day has passed keeps its terms: an edit never ends a voucher already given.
      const revised = following.flatMap((voucher) => {
        const { validFrom, expiresAt } = validityOf(terms, voucher.issuedAt, local);
        if (expiresAt !== null && isBefore(expiresAt, command.issuedAt)) return [];
        const { voucherId, memberId, campaignId } = voucher;
        return [VoucherRevised.emit({ voucherId, memberId, campaignId, offer: to, fromRevision: voucher.offer.revision, terms, validFrom, expiresAt, faceSenBefore: faceSenOf(voucher.terms) }, {})];
      });
      const summary = OfferRevised.emit({ offerId, fromRevision: from, toRevision: to.revision, vouchersGiven, moved: revised.length, keptPastLastDay: following.length - revised.length, keptPersonalised: unused.length - following.length, campaigns: campaignsSet.length }, {});
      return accept([published, ...campaignsSet, ...revised, summary]);
    },
  }),

  'number member': on('number member', {
    load: (command) => ({ member: row(member, command.body.memberId), count: row(memberCount, GROUP_ROW) }),
    decide(state, command) {
      if (!state.member) return refuse('not a member');
      if (state.member.memberNumber !== null) return refuse('already numbered');
      return accept([MemberNumbered.emit({ memberId: command.body.memberId, memberNumber: nextMemberNumber(state.count) }, {})]);
    },
  }),

  'set offer image': on('set offer image', {
    load: (command) => ({ offer: row(offers, command.body.offerId) }),
    decide(state, command) {
      if (state.offer === undefined) return refuse('unknown offer');
      if (state.offer.archivedAt !== null) return refuse('offer archived');
      return accept([OfferImageSet.emit({ offerId: command.body.offerId, image: command.body.image }, {})]);
    },
  }),

  'archive offer': on('archive offer', {
    load: (command) => ({ offer: row(offers, command.body.offerId), automatic: row(automaticOffers, command.body.offerId) }),
    decide(state, command) {
      const archiving = state.offer ?? state.automatic;
      if (archiving === undefined) return refuse('unknown offer');
      if (archiving.archivedAt !== null) return refuse('offer archived');
      return accept([OfferArchived.emit({ offerId: command.body.offerId, ...(state.automatic !== undefined && { automatic: true }) }, {})]);
    },
  }),

  'set campaign': on('set campaign', {
    load: (command) => ({
      existing: row(campaigns, command.body.campaignId ?? recordIdOf(command.commandId)),
      index: indexRow,
      segment: row(segments, command.body.campaign.distribution.kind === 'to audience' ? command.body.campaign.distribution.segmentId : ''),
    }),
    thenLoad: (_state, command): Record<`offer ${string}`, ProjectionRowEntry<typeof offers>> & Record<`automatic ${string}`, ProjectionRowEntry<typeof automaticOffers>> & ReturnType<typeof outletRowsOf> => ({
      ...Object.fromEntries(command.body.offerIds.map((id) => [`offer ${id}`, row(offers, id)])),
      ...Object.fromEntries(command.body.offerIds.map((id) => [`automatic ${id}`, row(automaticOffers, id)])),
      ...outletRowsOf(outletsNamed(command.body.campaign)),
    }),
    decide(state, command) {
      const { offerIds, weights, quantities, campaign } = command.body;
      const campaignId = command.body.campaignId ?? recordIdOf(command.commandId);
      if (command.body.campaignId !== undefined && state.existing === undefined) return refuse('unknown campaign');
      if (state.existing?.endedAt != null) return refuse('campaign ended');
      if (new Set(offerIds).size !== offerIds.length) return refuse('offer listed twice');
      const given = offerIds.map((id) => state[`offer ${id}`]);
      if (offerIds.some((id) => state[`automatic ${id}`] !== undefined)) return refuse('offer given automatically');
      if (given.some((offer) => offer === undefined)) return refuse('unknown offer');
      if (given.some((offer) => offer?.archivedAt != null)) return refuse('offer archived');
      if (campaign.rule === 'random one' && offerIds.length < 2) return refuse('random one needs two offers');
      if ((campaign.distribution.kind === 'referral' || campaign.distribution.kind === 'to audience') && offerIds.length > 1) return refuse('one offer only');
      if (campaign.entry.until !== null && campaign.entry.until < campaign.entry.from) return refuse('ends before it starts');
      if (campaign.distribution.kind === 'to audience' && state.segment === undefined) return refuse('unknown segment');
      if (campaign.distribution.kind === 'referral' && state.index?.referral != null && state.index.referral !== campaignId) return refuse('referral campaign open', { campaignId: state.index.referral });
      if (campaign.distribution.kind === 'by link') {
        // A tag is held by one open campaign, as its own or as a placement's: every tag of this one is checked against the rest, and against each other.
        const placements = campaign.distribution.placements ?? [];
        const tags = sourcesOf(campaign);
        const twice = tags.find((tag, at) => tags.indexOf(tag) !== at);
        if (twice !== undefined) return refuse('source listed twice', { source: twice });
        for (const source of tags) {
          const holder = state.index?.bySource[source];
          if (holder !== undefined && holder !== campaignId) return refuse('source in use', { campaignId: holder, source });
        }
        if (placements.some((placement) => placement.offer !== undefined && !offerIds.includes(placement.offer))) return refuse('offer not in campaign');
        if (outletsNamed(campaign).some((id) => state[`outlet ${id}`] === undefined)) return refuse('unknown outlet');
      }
      const offered = given.flatMap((offer, at) => (offer === undefined ? [] : [{ offer: { offerId: offer.offerId, revision: offer.revision }, name: offer.name, terms: offer.terms, ...(weights?.[at] !== undefined && { weight: weights[at] }), ...(quantities?.[at] != null && { quantity: quantities[at] }) }]));
      return accept([CampaignSet.emit({ campaignId, revision: (state.existing?.revision ?? 0) + 1, campaign, offers: offered }, {})]);
    },
  }),

  'end campaign': on('end campaign', {
    load: (command) => ({ campaign: row(campaigns, command.body.campaignId) }),
    decide(state, command) {
      if (state.campaign === undefined) return refuse('unknown campaign');
      if (state.campaign.endedAt !== null) return refuse('campaign ended');
      return accept([CampaignEnded.emit({ campaignId: command.body.campaignId }, {})]);
    },
  }),

  'set voucher station': on('set voucher station', {
    load: (command) => ({ station: row(stations, command.body.stationId), campaign: row(campaigns, command.body.campaignId) }),
    decide(state, command) {
      const { stationId, campaignId } = command.body;
      if (stationAs(state.station, 'voucher') === undefined) return refuse('not a voucher station');
      if (state.campaign === undefined) return refuse('unknown campaign');
      if (state.campaign.endedAt !== null) return refuse('campaign ended');
      if (state.campaign.campaign.distribution.kind !== 'by draw') return refuse('not a draw campaign');
      return accept([VoucherStationSet.emit({ stationId, campaignId }, {})]);
    },
  }),

  'make draw': on('make draw', {
    load: (command) => ({ market: marketRow, station: row(stations, command.station ?? ''), drawsFrom: row(voucherStations, command.station ?? ''), index: indexRow }),
    thenLoad: (state) => ({ outlet: row(outlets, stationAs(state.station, 'voucher')?.outletId ?? '') }),
    decide(state, command) {
      const station = stationAs(state.station, 'voucher');
      if (station === undefined || state.outlet === undefined || state.drawsFrom === undefined) return refuse('not at a voucher station');
      const local = localAt(state.outlet, state.market);
      const { campaignId } = state.drawsFrom;
      const open = state.index?.open[campaignId];
      if (open === undefined) return refuse('campaign ended');
      const reward = rewardOf(open, pickOf(command.commandId, campaignId));
      const reason = withheldReason(open, command.issuedAt, reward, local);
      if (reason !== null) return refuse(reason);
      const offerIds = reward.map((offer) => offer.offer.offerId);
      return accept([DrawMade.emit({ drawId: recordIdOf(command.commandId), campaignId, stationId: station.stationId, offerIds }, atOutlet(state.outlet, command.issuedAt, local))]);
    },
  }),

  'print cards': on('print cards', {
    load: (command) => ({ market: marketRow, campaign: row(campaigns, command.body.campaignId) }),
    decide(state, command) {
      const { campaignId, prefix, digits, first, ranges, secret, kind, firstDay, lastDay, orderTypes, codes } = command.body;
      if (state.campaign === undefined) return refuse('unknown campaign');
      if (state.campaign.endedAt !== null) return refuse('campaign ended');
      if (state.campaign.campaign.distribution.kind !== 'by card') return refuse('not a card campaign');
      const offered = new Set(state.campaign.offers.map((offer) => offer.offer.offerId));
      if (ranges.some((range) => !offered.has(range.offerId))) return refuse('offer not in campaign');
      const spans: { from: number; to: number; offerId: RecordId; label: CardLabel | null }[] = [];
      for (const range of ranges) {
        const from = (spans.at(-1)?.to ?? first - 1) + 1;
        spans.push({ from, to: from + range.count - 1, offerId: range.offerId, label: range.label ?? null });
      }
      const serials = spans.flatMap((span) => Array.from({ length: span.to - span.from + 1 }, (_, n) => span.from + n));
      const printRunId = recordIdOf(command.commandId);
      if (kind === 'claim card') {
        // The schema holds a claim card run to a secret; a body that reached here without one is no run.
        if (secret === undefined) throw new Error("'print cards': a claim card run with no secret");
        const cards = serials.map((serial) => ({ serial, code: cardCodeOf(secret, serial) }));
        return accept([CardsPrinted.emit({ printRunId, campaignId, prefix, digits, kind, firstDay: null, lastDay: null, orderTypes: null, keyId: null, ranges: spans, cards, cashCards: [] }, {})]);
      }
      if (lastDay === undefined) throw new Error("'print cards': a cash voucher run with no last day");
      if (orderTypes === undefined) throw new Error("'print cards': a cash voucher run with no order types");
      // A cash voucher card is worth a sum of money off one bill: its voucher is a fixed amount, nothing else.
      const benefitOf = new Map(state.campaign.offers.map((offer) => [offer.offer.offerId, offer.terms.benefit.kind]));
      if (ranges.some((range) => benefitOf.get(range.offerId) !== 'amount off')) return refuse('not a fixed amount');
      const today = CalendarDate.parse(calendarDateAt(command.issuedAt, localOf(state.market).utcOffsetMinutes));
      const from = firstDay ?? today;
      if (lastDay < today) return refuse('last day passed');
      if (lastDay < from) return refuse('last day before first day');
      // The codes are the cloud's to make (kit/bearer-code.ts): the decider takes their keys, one per card, and never a code.
      if (codes?.keys.length !== serials.length) return refuse('codes not made');
      const cashCards = serials.map((serial, at) => ({ serial, codeKey: BearerCodeKey.parse(codes.keys[at]) }));
      return accept([CardsPrinted.emit({ printRunId, campaignId, prefix, digits, kind, firstDay: from, lastDay, orderTypes: ORDER_TYPES.filter((type) => orderTypes.includes(type)), keyId: codes.keyId, ranges: spans, cards: [], cashCards }, {})]);
    },
  }),

  'hold card': on('hold card', {
    load: (command) => ({ market: marketRow, settings: settingsRow, station: row(stations, command.station ?? ''), printRun: row(printRuns, command.body.card?.printRunId ?? ''), guard: row(cardScanGuard, command.station ?? ''), draft: row(draftVouchers, command.body.draftId), held: row(cardStates, command.body.card == null ? '' : cardKeyOf(command.body.card)) }),
    thenLoad: (state, command) => ({
      outlet: row(outlets, stationAs(state.station, 'unattended')?.outletId ?? ''),
      holdOutlet: row(outlets, state.held?.hold?.outletId ?? ''),
      offer: row(offers, rangeOf(state.printRun, command.body.card?.serial)?.offerId ?? ''),
    }),
    decide(state, command) {
      const station = stationAs(state.station, 'unattended');
      if (station === undefined || state.outlet === undefined) return refuse('not at an unattended station');
      const { draftId, orderType, card } = command.body;
      const { printRun, offer } = state;
      // The guard against guessing: the unknown codes this station sent in the window in force. At the limit every hold is refused, a real card's too.
      const sinceWindow = state.guard === undefined ? null : minutesBetween(state.guard.windowStartedAt, command.issuedAt);
      const unknownSoFar = state.guard !== undefined && sinceWindow !== null && sinceWindow < UNKNOWN_CARD_LIMIT.windowMinutes ? state.guard.count : 0;
      if (unknownSoFar >= UNKNOWN_CARD_LIMIT.max) return refuse('too many unknown codes', { retryAfterSeconds: Math.ceil((UNKNOWN_CARD_LIMIT.windowMinutes - (sinceWindow ?? 0)) * 60) });
      // A code the index does not hold (or no code at all): nothing is held, and the scan is counted.
      if (card === undefined || card === null) return accept([UnrecognisedCardScanned.emit({ stationId: station.stationId, draftId, count: unknownSoFar + 1 }, {})]);
      // A run's cards each sit in one of its ranges, and a range's offer is in the catalogue: a card without either was never printed.
      if (printRun === undefined || offer === undefined) throw new Error("'hold card': a card no cash voucher run holds");
      const hold = state.held?.hold ?? null;
      const here = localAt(state.outlet, state.market);
      const { outlet } = state;
      // One reason when several apply, in this order: what the card is for good, then its terms, then who holds it now.
      const used = state.held?.redeemed ?? null;
      if (used !== null) return refuse('used', { receiptNumber: used.receiptNumber, businessDay: used.businessDay });
      // A hold past its time has lapsed (the lapse rule), whether or not the sweep has recorded it yet: this scan records it and goes on as for a card nobody holds.
      const stale = hold !== null && holdEnded(hold, command.issuedAt, todayAt(state.holdOutlet ?? outlet, command.issuedAt, state.market)) !== null;
      // The draft that holds it asking again is a resend, whatever happened to the card since: its hold stands.
      if (hold !== null && !stale && hold.draftId === draftId) return accept([]);
      const voidedAt = voidedAtOf(printRun, card.serial);
      if (voidedAt !== null) return refuse('voided', { voidedAt });
      const today = atOutlet(outlet, command.issuedAt, here).businessDay.date;
      const days = cardDaysOf(printRun, offer.terms);
      if (today < days.first.day) return refuse('not valid yet', { firstDay: days.first.day, setBy: days.first.setBy });
      if (today > days.last.day) return refuse('expired', { lastDay: days.last.day, setBy: days.last.setBy });
      if (offer.terms.outlets !== undefined && !offer.terms.outlets.some((at) => at.outletId === outlet.outletId)) return refuse('another outlet', { outlets: offer.terms.outlets.map((at) => at.name).join(', ') });
      if (offer.terms.brands !== undefined && !offer.terms.brands.some((at) => at.brandId === outlet.brandId)) return refuse('another brand', { brands: offer.terms.brands.map((at) => at.name).join(', ') });
      if (printRun.orderTypes !== null && !printRun.orderTypes.includes(orderType)) return refuse('another dining mode', { orderTypes: printRun.orderTypes.join(', '), orderType });
      if (offer.terms.window !== null && !inWindow(offer.terms.window, command.issuedAt, here)) {
        const { weekdays, hours } = offer.terms.window;
        return refuse('outside its days and hours', { weekdays: weekdays.join(' '), ...(hours !== null && { from: hours.from, until: hours.until }) });
      }
      if (hold !== null && !stale) return refuse('held on another order', { stationId: hold.stationId, draftId: hold.draftId });
      // One discount per bill (Joel, 2026-11-19): a draft that holds or used a member's voucher takes no card.
      if (state.draft?.voucher.held != null || state.draft?.voucher.redeemed != null) return refuse('not with an e-voucher');
      const first = otherCardOf([state.draft?.card.held, state.draft?.card.redeemed], card);
      if (first !== null) return refuse('second card', first);
      return accept([
        ...(hold !== null ? [CardHoldLapsed.emit({ printRunId: printRun.printRunId, serial: card.serial, draftId: hold.draftId, stationId: hold.stationId }, {})] : []),
        CardHeld.emit(
          {
            printRunId: printRun.printRunId,
            serial: card.serial,
            serialText: SerialText.parse(`${printRun.prefix}${String(card.serial).padStart(printRun.digits, '0')}`),
            draftId,
            stationId: station.stationId,
            orderType,
            offer: { offerId: offer.offerId, revision: offer.revision },
            offerName: offer.name,
            faceSen: faceSenOf(offer.terms),
            minSpendSen: offer.terms.minSpendSen,
            foodOnly: offer.terms.foodOnly,
            // The group's window when the hold is taken: a change of the setting later leaves this hold's as it was.
            holdSeconds: settingsOf(state.settings).voucherHoldSeconds,
          },
          atOutlet(state.outlet, command.issuedAt, here),
        ),
      ]);
    },
  }),

  'give card back': on('give card back', {
    load: (command) => ({ market: marketRow, station: row(stations, command.station ?? ''), held: row(cardStates, cardKeyOf(command.body.card)) }),
    thenLoad: (state) => ({ outlet: row(outlets, stationAs(state.station, 'unattended')?.outletId ?? '') }),
    decide(state, command) {
      const station = stationAs(state.station, 'unattended');
      if (station === undefined || state.outlet === undefined) return refuse('not at an unattended station');
      const { card, draftId, reason } = command.body;
      // Only the draft that holds the card lets it go; for any other card or draft there is nothing to do, and nothing to refuse.
      if (state.held?.hold?.draftId !== draftId) return accept([]);
      return accept([CardReleased.emit({ printRunId: card.printRunId, serial: card.serial, draftId, stationId: station.stationId, reason }, atOutlet(state.outlet, command.issuedAt, localAt(state.outlet, state.market)))]);
    },
  }),

  'redeem card at payment': on('redeem card at payment', {
    load: (command) => ({ market: marketRow, station: row(stations, command.station ?? ''), draft: row(draftVouchers, command.body.draftId), held: row(cardStates, cardKeyOf(command.body.card)), printRun: row(printRuns, command.body.card.printRunId) }),
    thenLoad: (state, command) => ({
      outlet: row(outlets, stationAs(state.station, 'unattended')?.outletId ?? ''),
      offer: row(offers, rangeOf(state.printRun, command.body.card.serial)?.offerId ?? ''),
      receipt: row(receiptVouchers, receiptKeyOf(stationAs(state.station, 'unattended')?.outletId ?? '', command.body.receiptNumber)),
    }),
    decide(state, command) {
      const station = stationAs(state.station, 'unattended');
      if (station === undefined || state.outlet === undefined) return refuse('not at an unattended station');
      const { card, draftId, receiptNumber, discountSen } = command.body;
      const { outlet, printRun, offer } = state;
      const here = localAt(outlet, state.market);
      const hold = state.held?.hold ?? null;
      const range = rangeOf(printRun, card.serial);
      const redeemed = (terms: { readonly offer: OfferRef; readonly faceSen: number }, again: boolean) => {
        if (printRun === undefined || range === undefined) throw new Error("'redeem card at payment': a held card no cash voucher run's range holds");
        if (discountSen > terms.faceSen) return refuse('discount over face value', { faceSen: terms.faceSen });
        // A late redeem takes the card from under another order that holds it now: that hold ends as lapsed, so that order holds no card and may take another.
        const displaced = hold !== null && hold.draftId !== draftId ? [CardHoldLapsed.emit({ printRunId: card.printRunId, serial: card.serial, draftId: hold.draftId, stationId: hold.stationId }, {})] : [];
        return accept([...displaced, CardRedeemed.emit({ printRunId: card.printRunId, serial: card.serial, draftId, stationId: station.stationId, receiptNumber, offer: terms.offer, faceSen: terms.faceSen, discountSen, again, campaignId: printRun.campaignId, range: { from: range.from, to: range.to } }, atOutlet(outlet, command.issuedAt, here))]);
      };
      // A draft whose hold ended with no word from it (it lapsed, or a late redeem took the card from under it) may still have given its customer the discount.
      const gone = state.held?.lapsed.find((one) => one.draftId === draftId);
      const used = state.held?.redeemed ?? null;
      if (used !== null) {
        const sentBefore = (used.draftId === draftId && used.receiptNumber === receiptNumber) || (state.held?.again.some((one) => one.draftId === draftId && one.receiptNumber === receiptNumber) ?? false);
        if (sentBefore) return accept([]);
      }
      // One discount per bill (Joel, 2026-11-19): a draft or receipt that holds or used a member's voucher redeems no card.
      if (state.draft?.voucher.held != null || state.draft?.voucher.redeemed != null || (state.receipt?.voucherId ?? null) !== null) return refuse('not with an e-voucher');
      // One card per order: a draft that holds or used another card, or a receipt that used one, redeems no second one, whatever it sends.
      const first = otherCardOf([state.draft?.card.held, state.draft?.card.redeemed, state.receipt?.card], card);
      if (first !== null) return refuse('second card', first);
      if (used !== null) {
        // The card is spent, and this draft's customer was given its discount too: recorded, never dropped, for a manager to see.
        if (gone !== undefined) return redeemed(gone, true);
        return refuse('used', { receiptNumber: used.receiptNumber, businessDay: used.businessDay });
      }
      // The draft holds it (past its time or not): the customer has paid with the discount, so nothing about the card's days or a void since is checked again.
      if (hold !== null && hold.draftId === draftId) return redeemed(hold, false);
      if (gone !== undefined) return redeemed(gone, false);
      if (hold !== null) return refuse('held on another order', { stationId: hold.stationId, draftId: hold.draftId });
      // Nobody holds it: say why it cannot be used at all, when it cannot, else that this draft never took it.
      if (printRun !== undefined && voidedAtOf(printRun, card.serial) !== null) return refuse('voided');
      if (printRun !== undefined && offer !== undefined && atOutlet(outlet, command.issuedAt, here).businessDay.date > cardDaysOf(printRun, offer.terms).last.day) return refuse('expired');
      return refuse('not held');
    },
  }),

  'lapse card holds': on('lapse card holds', {
    load: () => ({ market: marketRow, open: row(openCardHolds, GROUP_ROW) }),
    thenLoad: (state) => Object.fromEntries(Object.keys(state.open?.holds ?? {}).map((key) => [`card ${key}`, row(cardStates, key)])) as Record<`card ${string}`, ProjectionRowEntry<typeof cardStates>>,
    lastLoad: (state) => outletRowsOf(Object.keys(state.open?.holds ?? {}).map((key) => state[`card ${key}`]?.hold?.outletId)),
    decide(state, command) {
      const now = command.issuedAt;
      const past = Object.entries(state.open?.holds ?? {}).filter(([key, hold]) => holdEnded(hold, now, todayAt(state[`outlet ${state[`card ${key}`]?.hold?.outletId ?? ''}`], now, state.market)) !== null);
      return accept(past.map(([, { printRunId, serial, draftId, stationId }]) => CardHoldLapsed.emit({ printRunId, serial, draftId, stationId }, {})));
    },
  }),

  'void cards': on('void cards', {
    load: (command) => ({ printRun: row(printRuns, command.body.printRunId) }),
    decide(state, command) {
      const { printRunId, firstSerial, lastSerial } = command.body;
      const { printRun } = state;
      if (printRun === undefined) return refuse('unknown print run');
      const first = printRun.ranges[0]?.from ?? 0;
      const last = printRun.ranges.at(-1)?.to ?? -1;
      if (firstSerial > lastSerial || firstSerial < first || lastSerial > last) return refuse('outside the print run');
      return accept([CardsVoided.emit({ printRunId, firstSerial, lastSerial }, {})]);
    },
  }),

  // A member's voucher at the kiosk (fnb-pos docs/spec/kiosk-vouchers.md section 4): the draft holds it while its diner
  // orders, and its issued bill uses it up. One discount per bill, a voucher or a cash voucher card (Joel, 2026-11-19),
  // read from draft-vouchers and receipt-vouchers as the card commands do, whatever draft the kiosk names.
  'hold voucher': on('hold voucher', {
    load: (command) => ({
      market: marketRow,
      settings: settingsRow,
      station: row(stations, command.station ?? ''),
      identification: row(identifications, command.body.identificationId),
      voucher: row(vouchers, command.body.voucherId),
      held: row(voucherHolds, command.body.voucherId),
      draft: row(draftVouchers, command.body.draftId),
    }),
    thenLoad: (state, command) => ({
      outlet: row(outlets, stationAs(state.station, 'unattended')?.outletId ?? ''),
      holdOutlet: row(outlets, state.held?.hold?.outletId ?? ''),
      replaced: row(voucherHolds, command.body.replacing ?? ''),
    }),
    decide(state, command) {
      const station = stationAs(state.station, 'unattended');
      if (station === undefined || state.outlet === undefined) return refuse('not at an unattended station');
      const { voucherId, draftId, orderType, replacing } = command.body;
      const { identification, voucher, outlet, draft } = state;
      const now = command.issuedAt;
      // The member scan this kiosk took for this draft: a scan at another kiosk, or for another order, holds nothing.
      if (identification === undefined || identification.stationId !== station.stationId || identification.draftId !== draftId) return refuse('scan the member QR again');
      // `earn only` (a member found by a typed phone earns but never spends) waits on a typed-phone identification,
      // which CRM does not record yet: every identification here is a member QR's.
      if (voucher === undefined || voucher.memberId !== identification.memberId) return refuse("not this member's voucher");
      // One reason when several apply, in the manifest's order: what the voucher is for good, its terms, then what this draft and other drafts hold.
      if (voucher.status === 'redeemed') return refuse('used');
      if (voucher.status === 'revoked') return refuse('revoked');
      const hold = state.held?.hold ?? null;
      const here = localAt(outlet, state.market);
      // A hold past its time has lapsed by the lapse rule, whether or not the sweep has recorded it yet.
      const stale = hold !== null && holdEnded(hold, now, todayAt(state.holdOutlet ?? outlet, now, state.market)) !== null;
      // The draft that holds it asking again is a resend: its hold stands.
      if (hold !== null && !stale && hold.draftId === draftId) return accept([]);
      if (voucherExpired(voucher, now)) return refuse('expired', { ...(voucher.expiresAt !== null && { expiresAt: voucher.expiresAt }) });
      if (voucher.validFrom !== null && isBefore(now, voucher.validFrom)) return refuse('not valid yet', { validFrom: voucher.validFrom });
      const { terms } = voucher;
      if (terms.outlets !== undefined && !terms.outlets.some((at) => at.outletId === outlet.outletId)) return refuse('another outlet', { outlets: terms.outlets.map((at) => at.name).join(', ') });
      if (terms.brands !== undefined && !terms.brands.some((at) => at.brandId === outlet.brandId)) return refuse('another brand', { brands: terms.brands.map((at) => at.name).join(', ') });
      if (!terms.orderTypes.includes(orderType)) return refuse('another dining mode', { orderTypes: terms.orderTypes.join(', '), orderType });
      if (terms.window !== null && !inWindow(terms.window, now, here)) {
        const { weekdays, hours } = terms.window;
        return refuse('outside its days and hours', { weekdays: weekdays.join(' '), ...(hours !== null && { from: hours.from, until: hours.until }) });
      }
      if (draft?.card.held != null || draft?.card.redeemed != null) return refuse('not with a voucher card');
      // A draft takes one voucher: another it holds is swapped only when the kiosk names it (`replacing`), and one its bill used is never swapped.
      const holding = draft?.voucher.held ?? null;
      if (draft?.voucher.redeemed != null || (holding !== null && holding !== voucherId && holding !== replacing)) return refuse('second voucher');
      if (hold !== null && !stale && hold.draftId !== draftId) return refuse('held on another order', { stationId: hold.stationId, draftId: hold.draftId });
      const at = atOutlet(outlet, now, here);
      const lapsed = hold !== null ? [VoucherHoldLapsed.emit({ voucherId, memberId: voucher.memberId, draftId: hold.draftId, stationId: hold.stationId }, {})] : [];
      const swapped = state.replaced?.hold?.draftId === draftId && holding === replacing && replacing !== voucherId ? [VoucherReleased.emit({ voucherId: state.replaced.voucherId, memberId: state.replaced.memberId, draftId, stationId: station.stationId, reason: 'removed' }, at)] : [];
      const held = VoucherHeld.emit({ voucherId, memberId: voucher.memberId, draftId, stationId: station.stationId, identificationId: identification.identificationId, orderType, terms: heldTermsOf(voucher), holdSeconds: settingsOf(state.settings).voucherHoldSeconds }, at);
      return accept([...lapsed, ...swapped, held]);
    },
  }),

  'give voucher back': on('give voucher back', {
    load: (command) => ({ market: marketRow, station: row(stations, command.station ?? ''), held: row(voucherHolds, command.body.voucherId) }),
    thenLoad: (state) => ({ outlet: row(outlets, stationAs(state.station, 'unattended')?.outletId ?? '') }),
    decide(state, command) {
      const station = stationAs(state.station, 'unattended');
      if (station === undefined || state.outlet === undefined) return refuse('not at an unattended station');
      const { voucherId, draftId, reason } = command.body;
      // Only the draft that holds the voucher lets it go; for any other voucher or draft there is nothing to do, and nothing to refuse.
      if (state.held === undefined || state.held.hold?.draftId !== draftId) return accept([]);
      return accept([VoucherReleased.emit({ voucherId, memberId: state.held.memberId, draftId, stationId: station.stationId, reason }, atOutlet(state.outlet, command.issuedAt, localAt(state.outlet, state.market)))]);
    },
  }),

  'redeem voucher at payment': on('redeem voucher at payment', {
    load: (command) => ({ market: marketRow, index: indexRow, station: row(stations, command.station ?? ''), voucher: row(vouchers, command.body.voucherId), held: row(voucherHolds, command.body.voucherId), draft: row(draftVouchers, command.body.draftId) }),
    thenLoad: (state, command) => ({
      outlet: row(outlets, stationAs(state.station, 'unattended')?.outletId ?? ''),
      receipt: row(receiptVouchers, receiptKeyOf(stationAs(state.station, 'unattended')?.outletId ?? '', command.body.receiptNumber)),
      friend: row(member, state.voucher?.memberId ?? ''),
    }),
    lastLoad: (state) => ({ inviter: row(member, state.friend?.referredBy ?? ''), invites: row(invites, state.friend?.referredBy ?? '') }),
    decide(state, command) {
      const station = stationAs(state.station, 'unattended');
      if (station === undefined || state.outlet === undefined) return refuse('not at an unattended station');
      const { voucherId, draftId, receiptNumber, discountSen } = command.body;
      const { outlet, voucher, draft, receipt } = state;
      const now = command.issuedAt;
      const hold = state.held?.hold ?? null;
      const used = state.held?.redeemed ?? null;
      // The same draft and receipt again is a resend.
      if ((used?.draftId === draftId && used.receiptNumber === receiptNumber) || (state.held?.again.some((one) => one.draftId === draftId && one.receiptNumber === receiptNumber) ?? false)) return accept([]);
      // One discount per bill: a draft or receipt that holds or used another voucher, or any card, redeems no voucher, whatever draft the kiosk names.
      if ([draft?.voucher.held, draft?.voucher.redeemed, receipt?.voucherId].some((one) => one != null && one !== voucherId)) return refuse('second voucher');
      if (draft?.card.held != null || draft?.card.redeemed != null || (receipt?.card ?? null) !== null) return refuse('not with a voucher card');
      if (voucher === undefined) return refuse('not held');
      const here = localAt(outlet, state.market);
      const redeemed = (taken: { readonly identificationId: RecordId; readonly terms: HeldVoucherTerms }, again: boolean) => {
        if (taken.terms.faceSen !== null && discountSen > taken.terms.faceSen) return refuse('discount over face value', { faceSen: taken.terms.faceSen });
        // A late redeem takes the voucher from under another draft that holds it now: that hold ends as lapsed.
        const displaced = hold !== null && hold.draftId !== draftId ? [VoucherHoldLapsed.emit({ voucherId, memberId: voucher.memberId, draftId: hold.draftId, stationId: hold.stationId }, {})] : [];
        const { memberId, campaignId } = voucher;
        const event = VoucherRedeemed.emit({ voucherId, memberId, campaignId, identificationId: taken.identificationId, issuedAt: voucher.issuedAt, faceSen: faceSenOf(voucher.terms), stationId: station.stationId, card: voucher.card, offer: taken.terms.offer, ...(voucher.why.kind === 'entered' && { source: voucher.why.source }), atPayment: { draftId, receiptNumber, discountSen, again } }, atOutlet(outlet, now, here));
        // A kiosk redemption is a redemption: a friend's first one pays the inviter's referral voucher, as at the counter. A second use counts for nothing.
        const { friend, inviter } = state;
        if (again || outlet.trading === 'test' || friend === undefined || friend.redeemed > 0 || friend.referralQualifiedAt !== null || inviter === undefined || inviter.erasedAt !== null) return accept([...displaced, event]);
        return accept([...displaced, event, ...referralPaid(state.index ?? NO_CAMPAIGNS, 'on first redemption', { inviterId: inviter.memberId, rewards: state.invites?.rewards ?? 0, friendId: memberId }, command.commandId, now, voucherIds(command.commandId), localOf(state.market))]);
      };
      // A draft whose hold ended with no word from it (it lapsed, or a late redeem took the voucher from under it) may still have given its diner the discount.
      const gone = state.held?.lapsed.find((one) => one.draftId === draftId);
      if (used !== null || voucher.status === 'redeemed') {
        // Spent already, and this draft's diner was given the discount too: recorded, marked again, for a manager to see.
        const mine = gone ?? (hold !== null && hold.draftId === draftId ? hold : undefined);
        if (mine !== undefined) return redeemed(mine, true);
        return refuse('used', { ...(used !== null && { receiptNumber: used.receiptNumber }) });
      }
      // The draft holds it (past its time or not): the diner has paid with the discount, so the voucher's days are not checked again.
      if (hold !== null && hold.draftId === draftId) return redeemed(hold, false);
      if (gone !== undefined) return redeemed(gone, false);
      if (hold !== null) return refuse('held on another order', { stationId: hold.stationId, draftId: hold.draftId });
      if (voucher.status === 'revoked') return refuse('revoked');
      if (voucherExpired(voucher, now)) return refuse('expired');
      return refuse('not held');
    },
  }),

  'lapse voucher holds': on('lapse voucher holds', {
    load: () => ({ market: marketRow, open: row(openVoucherHolds, GROUP_ROW) }),
    thenLoad: (state) => Object.fromEntries(Object.keys(state.open?.holds ?? {}).map((id) => [`voucher ${id}`, row(voucherHolds, id)])) as Record<`voucher ${string}`, ProjectionRowEntry<typeof voucherHolds>>,
    lastLoad: (state) => outletRowsOf(Object.keys(state.open?.holds ?? {}).map((id) => state[`voucher ${id}`]?.hold?.outletId)),
    decide(state, command) {
      const now = command.issuedAt;
      return accept(
        Object.values(state.open?.holds ?? {}).flatMap((hold) => {
          const held = state[`voucher ${hold.voucherId}`];
          if (held === undefined || holdEnded(hold, now, todayAt(state[`outlet ${held.hold?.outletId ?? ''}`], now, state.market)) === null) return [];
          return [VoucherHoldLapsed.emit({ voucherId: hold.voucherId, memberId: held.memberId, draftId: hold.draftId, stationId: hold.stationId }, {})];
        }),
      );
    },
  }),

  // Whatever the draft holds, from draft-vouchers: a member's voucher or a cash voucher card, never named by the kiosk.
  'keep draft holds': on('keep draft holds', {
    load: (command) => ({ market: marketRow, station: row(stations, command.station ?? ''), draft: row(draftVouchers, command.body.draftId) }),
    thenLoad: (state) => ({
      outlet: row(outlets, stationAs(state.station, 'unattended')?.outletId ?? ''),
      voucher: row(voucherHolds, state.draft?.voucher.held ?? ''),
      card: row(cardStates, state.draft?.card.held == null ? '' : cardKeyOf(state.draft.card.held)),
    }),
    decide(state, command) {
      const station = stationAs(state.station, 'unattended');
      if (station === undefined || state.outlet === undefined) return refuse('not at an unattended station');
      const { draftId, paying } = command.body;
      const { draft, voucher, card, outlet } = state;
      const now = command.issuedAt;
      const standing =
        voucher?.hold?.draftId === draftId ? { hold: voucher.hold, kept: { kind: 'voucher' as const, voucherId: voucher.voucherId, memberId: voucher.memberId } }
        : card?.hold?.draftId === draftId ? { hold: card.hold, kept: { kind: 'card' as const, printRunId: card.printRunId, serial: card.serial } }
        : undefined;
      // Another kiosk naming this draft keeps nothing.
      if (standing === undefined || standing.hold.stationId !== station.stationId) return refuse(draft?.voucher.lapsed != null || draft?.card.lapsed != null ? 'hold lapsed' : 'nothing held');
      const here = localAt(outlet, state.market);
      const ended = holdEnded(standing.hold, now, todayAt(outlet, now, state.market));
      if (ended !== null) return refuse(ended === 'day closed' ? 'day closed' : 'hold lapsed');
      // A keep at the same time as, or older than, the newest recorded is a resend or a late one.
      if (standing.hold.keptAt !== null && !isBefore(standing.hold.keptAt, now)) return accept([]);
      return accept([DraftHoldsKept.emit({ draftId, stationId: station.stationId, kept: standing.kept, paying }, atOutlet(outlet, now, here))]);
    },
  }),

  'change crm settings': on('change crm settings', {
    load: () => ({ settings: settingsRow }),
    decide(state, command) {
      const { maxCodesPerDay, resendAfterSeconds, maxCodesPerWindow, codeWindowMinutes, voucherHoldSeconds, voucherConditions, brandConditions, ...rest } = command.body.settings;
      const current = settingsOf(state.settings);
      return accept([
        CrmSettingsChanged.emit(
          {
            settings: {
              ...rest,
              maxCodesPerDay: maxCodesPerDay ?? current.maxCodesPerDay,
              resendAfterSeconds: resendAfterSeconds ?? current.resendAfterSeconds,
              maxCodesPerWindow: maxCodesPerWindow ?? current.maxCodesPerWindow,
              codeWindowMinutes: codeWindowMinutes ?? current.codeWindowMinutes,
              voucherHoldSeconds: voucherHoldSeconds ?? current.voucherHoldSeconds,
              voucherConditions: voucherConditions ?? current.voucherConditions,
              brandConditions: brandConditions ?? current.brandConditions,
              ...(current.points !== undefined && { points: current.points }),
              ...(current.pictures !== undefined && { pictures: current.pictures }),
              ...(current.countFrom !== undefined && { countFrom: current.countFrom }),
              ...(current.cashbackTerms !== undefined && { cashbackTerms: current.cashbackTerms }),
              ...(current.combiningRule !== undefined && { combiningRule: current.combiningRule }),
            },
          },
          {},
        ),
      ]);
    },
  }),

  'set membership pictures': on('set membership pictures', {
    load: () => ({ settings: settingsRow }),
    decide(state, command) {
      const current = settingsOf(state.settings);
      return accept([CrmSettingsChanged.emit({ settings: { ...current, pictures: picturesAfter(command.body.pictures, picturesOf(current)) } }, {})]);
    },
  }),

  'publish programme': on('publish programme', {
    load: () => ({ market: marketRow, held: programmeRow }),
    decide(state, command) {
      const { expected, programme: rules, moves } = command.body;
      const live = state.held?.live ?? null;
      const previous = live?.revision ?? 0;
      if (expected !== previous) return refuse('newer revision published', { revision: previous });
      if (!ratesHold(rules.tiers)) return refuse('rate falls at a higher tier');
      const given = new Set<string>(rules.tiers.map((tier) => tier.tierId));
      const held = new Set<string>(live?.tiers.map((tier) => tier.tierId));
      const ever = new Set<string>(state.held?.ladders.flatMap((ladder) => ladder.tiers.map((tier) => tier.tierId)));
      if ([...given].some((tierId) => ever.has(tierId) && !held.has(tierId))) return refuse('tier id taken');
      const removed = [...held].filter((tierId) => !given.has(tierId));
      const moved = removed.flatMap((tierId) => moves.filter((move) => move.from === tierId && given.has(move.to)).slice(0, 1));
      if (moved.length !== removed.length) return refuse("no tier for the removed tier's members");
      const programmeId = live?.programmeId ?? recordIdOf(command.commandId, 1);
      const currency = CurrencyCode.parse(marketOf(state.market?.market).currency.code);
      return accept([ProgrammePublished.emit({ programme: { ...rules, programmeId, revision: previous + 1, currency }, previous, moved }, {})]);
    },
  }),

  'set combining rule': on('set combining rule', {
    load: () => ({ settings: settingsRow }),
    decide(state, command) {
      return accept([CrmSettingsChanged.emit({ settings: { ...settingsOf(state.settings), combiningRule: command.body.rule } }, {})]);
    },
  }),

  'record offer use': on('record offer use', {
    load: (command) => ({ automatic: row(automaticOffers, command.body.offerId), recorded: row(offerUseByBill, `${command.body.offerId} ${command.body.billId}`) }),
    decide(state, command) {
      // An offer archived after the order was decided still counts the use: the diner was given it.
      if (state.automatic === undefined || command.body.revision > state.automatic.revision) return refuse('unknown offer');
      // The capture process may tell a use again (a retry, a replay): the bill's use is already counted.
      if (state.recorded !== undefined) return accept([]);
      const { members, ...use } = command.body;
      return accept((members.length === 0 ? [null] : members).map((member, i) => OfferUseRecorded.emit({ ...use, member, first: i === 0 }, {})));
    },
  }),


  'set count start': on('set count start', {
    load: () => ({ settings: settingsRow }),
    decide(state, command) {
      // Left out, the dashboard counts from the first again.
      return accept([CrmSettingsChanged.emit({ settings: { ...settingsOf(state.settings), countFrom: command.body.countFrom ?? undefined } }, {})]);
    },
  }),

  'set cashback terms': on('set cashback terms', {
    load: () => ({ settings: settingsRow }),
    decide(state, command) {
      // Left out, the terms are taken off: the member card shows no (i).
      return accept([CrmSettingsChanged.emit({ settings: { ...settingsOf(state.settings), cashbackTerms: command.body.terms ?? undefined } }, {})]);
    },
  }),

  'set voucher conditions': on('set voucher conditions', {
    load: () => ({ settings: settingsRow }),
    decide(state, command) {
      const { voucherConditions, brandConditions } = command.body;
      return accept([CrmSettingsChanged.emit({ settings: { ...settingsOf(state.settings), voucherConditions, brandConditions } }, {})]);
    },
  }),

  'offer bill rewards': on('offer bill rewards', {
    load: (command) => ({ market: marketRow, held: programmeRow, station: row(stations, command.station ?? ''), offered: row(billRewardOffers, command.body.billId) }),
    thenLoad(state, command) {
      const key = (revision: number | undefined) => (state.held === undefined || revision === undefined ? '' : revisionKeyOf(state.held.live.programmeId, revision));
      const { revision } = command.body;
      return { outlet: row(outlets, stationAs(state.station, 'unattended')?.outletId ?? ''), quoted: row(programmeRevisions, key(revision)), next: row(programmeRevisions, key(revision === undefined ? undefined : revision + 1)) };
    },
    decide(state, command) {
      const station = stationAs(state.station, 'unattended');
      if (station === undefined || state.outlet === undefined) return refuse('not at an unattended station');
      if (state.offered !== undefined) return refuse('already offered');
      const { billId, receiptNumber, paidSen, codes } = command.body;
      const now = command.issuedAt;
      const live = state.held?.live ?? null;
      const rules = state.quoted !== undefined && quotedStands(state.quoted, state.next, now) ? state.quoted.programme : live;
      if (rules === null) return refuse('nothing to earn');
      const here = localAt(state.outlet, state.market);
      if (here.currency.code !== rules.currency) return refuse('another currency');
      const amounts = amountsOn(rules, paidSen).map(({ tierId, ...amount }) => ({ tierId: RecordId.parse(tierId), ...amount }));
      if (amounts.every((amount) => amount.cashbackSen === 0)) return refuse('nothing to earn');
      const codeKey = codes?.keys.length === 1 ? codes.keys[0] : undefined;
      if (codes === undefined || codeKey === undefined) return refuse('codes not made');
      const { programmeId, revision, currency, rounding, capPerBillSen, collectHours } = rules;
      return accept([
        BillRewardsOffered.emit(
          { billId, receiptNumber, stationId: station.stationId, paidSen, currency, programmeId, revision, rounding, capPerBillSen, promisedSen: amounts[0]?.cashbackSen ?? 0, amounts, collectHours, collectUntil: addSeconds(now, collectHours * 60 * 60), test: state.outlet.trading === 'test', keyId: codes.keyId, codeKey: BearerCodeKey.parse(codeKey) },
          atOutlet(state.outlet, now, here),
        ),
      ]);
    },
  }),

  'collect bill rewards': on('collect bill rewards', {
    load: (command) => ({ member: row(member, memberIdOf(command.actor)), standing: row(membership, memberIdOf(command.actor)), held: programmeRow, offered: row(billRewardOffers, command.body.bill?.billId ?? '') }),
    thenLoad: (state) => ({ outlet: row(outlets, state.offered?.outletId ?? '') }),
    decide(state, command) {
      if (state.member === undefined || state.standing === undefined) return refuse('not a member');
      if (state.member.erasedAt !== null) return refuse('member erased');
      const { offered, standing, held } = state;
      if (command.body.bill == null || offered === undefined || state.outlet === undefined || held === undefined) return refuse('unknown reward code');
      const { memberId } = state.member;
      if (offered.collected !== null) return offered.collected.memberId === memberId ? accept([]) : refuse('already collected');
      if (isBefore(offered.collectUntil, command.issuedAt)) return refuse('collect window closed', { collectHours: offered.collectHours });
      const paidAt = heldTierId(held.ladders, standing, offered.revision, isBefore);
      const amount = offered.amounts.find((each) => each.tierId === paidAt) ?? offered.amounts[0];
      const ladder = held.ladders.at(-1);
      if (amount === undefined || ladder === undefined) return refuse('unknown reward code');
      const { billId, paidSen, currency, rounding, capPerBillSen, programmeId, revision, test } = offered;
      const { live } = held;
      const before = heldTierId(held.ladders, standing, live.revision, isBefore);
      const after = tierAfterSpend(ladder, before, standing.spendSen + (test ? 0 : paidSen));
      if (after === null) return refuse('unknown reward code');
      const to = RecordId.parse(after);
      const from = standing.tier?.tierId ?? null;
      const changed = !test && to !== from && !(from === null && to === ladder.tiers[0]?.tierId);
      const reason = after !== before ? ('reached' as const) : from !== null && live.tiers.every((tier) => tier.tierId !== from) ? ('tier removed' as const) : ('revision' as const);
      const collected = BillRewardsCollected.emit(
        { billId, memberId, outletId: offered.outletId, brandId: state.outlet.brandId, businessDate: offered.businessDate, paidSen, currency, newMember: !isBefore(standing.joinedAt, offered.offeredAt), test, tierId: amount.tierId, tier: { tierId: to, revision: live.revision } },
        {},
      );
      return accept([
        collected,
        ...(test || amount.cashbackSen === 0 ? [] : [CashbackEarned.emit({ memberId, billId, tierId: amount.tierId, rateBp: amount.rateBp, rounding, capPerBillSen, paidSen, currency, cashbackSen: amount.cashbackSen, programmeId, revision }, {})]),
        ...(changed ? [MemberTierChanged.emit({ memberId, from, to, reason, billId, programmeId: live.programmeId, revision: live.revision }, {})] : []),
      ]);
    },
  }),
});

/** A filter of members' details as conditions on the member record (records.ts): the store matches them, so no record's data reaches the decider. */
export function matchesOf(filter: MemberDetailsFilter): readonly RecordMatch[] {
  return [
    ...(filter.gender === undefined ? [] : [{ path: ['gender'], is: filter.gender }]),
    ...(filter.bornFrom === undefined && filter.bornUntil === undefined ? [] : [{ path: ['yearOfBirth'], ...(filter.bornFrom !== undefined && { from: filter.bornFrom }), ...(filter.bornUntil !== undefined && { until: filter.bornUntil }) }]),
    ...(filter.birthMonth === undefined ? [] : [{ path: ['birthday', 'month'], is: filter.birthMonth }]),
    ...(filter.noGender === true ? [{ path: ['gender'], missing: true } as const] : []),
    ...(filter.noYearOfBirth === true ? [{ path: ['yearOfBirth'], missing: true } as const] : []),
    ...(filter.noBirthMonth === true ? [{ path: ['birthday', 'month'], missing: true } as const] : []),
  ];
}
