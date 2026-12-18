import type { z } from 'zod';
import { declareFeature, defineFeature, type EventOf } from '@makan/contracts';
import { mediaStore } from '../../../seams/media-store/port/index.ts';
import { oneTimeCode } from '../../../seams/one-time-code/port/index.ts';
import { personalise } from '../../../seams/personalise/port/index.ts';
import { OfferBillRewards, CollectBillRewards, HoldCard, GiveCardBack, RedeemCardAtPayment, LapseCardHolds, HoldVoucher, GiveVoucherBack, RedeemVoucherAtPayment, LapseVoucherHolds, KeepDraftHolds, ArchiveOffer, ChangeCrmSettings, SetVoucherConditions, PublishProgramme, SetMembershipPictures, SetCashbackTerms, SetCountStart, RevealMemberDetails, RevealMemberPhone, ExportMembers, ExportVouchers, SetOfferImage, SetCombiningRule, RecordOfferUse, NumberMember, EndCampaign, AdvanceCampaignRun, DefineSegment, EnterCampaign, OpenJoinPage, EraseMember, IdentifyMember, IssueCampaignVoucher, Join, LapseVouchers, StartCampaignRun, RedeemVoucher, RevokeVoucher, PublishOffer, RecordSignUpCodeDelivery, VerifySignUpCode, SetCampaign, SetVoucherStation, MakeDraw, PrintCards, VoidCards, SignInMember, StartSignUp, ViewVoucher, WithdrawConsent, commands, SetGameRewards, CollectGameReward, TightenSignUpCodeLimits, UnlockSignUpPhone } from './commands.ts';
import { decider } from './decider.ts';
import { MarketSet } from '../../organisation/domain/index.ts';
import {
  ConsentRecorded,
  ConsentWithdrawn,
  CrmSettingsChanged,
  MemberDetailsRevealed,
  MemberPhoneRevealed,
  MembersExported,
  VouchersExported,
  MemberErased,
  MemberJoined,
  SignUpCodeNotDelivered,
  SignUpCodeRejected,
  SignUpCodeVerified,
  SignUpCodeRequested,
  SignUpCodesPaused,
  SignUpCodeSent,
  SignUpPhoneUnlocked,
  SignUpCodeLimitsTightened,
  VoucherIssued,
  VoucherWithheld,
  GameRewardsSet,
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
  events,
} from './events.ts';
import { cardHoldSchedule, lapseSchedule, processes, tightenSignUpCodeLimitsSchedule, voucherHoldSchedule } from './process.ts';
import { projections } from './projections.ts';
import { cashCardResults } from './cash-card-results.ts';
import { MEDIA_SLOTS, cashCardSheet } from './values.ts';
import { memberPass, memberRecord, passIdentityOf, records } from './records.ts';

/**
 * The CRM declaration: every command with what it emits and what it refuses,
 * every event kind. Typed against this folder's `commands` and `events`
 * tuples (kit/feature.ts): omit a kind and this file fails to compile; add a
 * kind the folder does not define and it fails too. decider.ts is typed from
 * `typeof declared`, so a handler that emits or refuses something not listed
 * here fails there. Nothing here is for the CLI; the CLI derives
 * `pos crm start-sign-up --phone --source` from `StartSignUp.schema`.
 */
export const declared = declareFeature(commands, events)({
  name: 'crm',
  pillar: 'CRM',
  intent: 'Members and their vouchers: sign-up with a phone verified by one-time code, consent per marketing channel, a voucher catalogue and the campaigns that give its vouchers, one per member per campaign.',
  commands: {
    'start sign-up': {
      command: StartSignUp,
      emits: ['sign-up code requested'],
      // `resend too soon` and `too many codes` carry `retryAfterSeconds`, the real wait, in their detail.
      refuses: ['resend too soon', 'too many codes', 'code budget spent', 'offer not in campaign'],
      publicLimit: { max: 30, windowMs: 60 * 60_000, perDay: 300 },
    },
    'record sign-up code delivery': {
      command: RecordSignUpCodeDelivery,
      // `sign-up codes paused`: the attempt (sent or not delivered) that reaches the day's budget also tells the staff (the alert); `start sign-up` then refuses `code budget spent`.
      emits: ['sign-up code sent', 'sign-up code not delivered', 'sign-up codes paused'],
      refuses: ['unknown challenge'],
    },
    'unlock sign-up phone': {
      command: UnlockSignUpPhone,
      emits: ['sign-up phone unlocked'],
      refuses: ['phone not locked'],
    },
    'tighten sign-up code limits': {
      command: TightenSignUpCodeLimits,
      emits: ['sign-up code limits tightened', 'crm settings changed'],
      refuses: [],
    },
    'verify sign-up code': {
      command: VerifySignUpCode,
      // A wrong code is accepted as `sign-up code rejected`, so the attempt count persists; the refusals are join's, in the same order.
      emits: ['sign-up code verified', 'sign-up code rejected'],
      refuses: ['unknown challenge', 'challenge used', 'no code sent', 'code expired', 'too many attempts', 'member erased'],
      publicLimit: { max: 2_000, windowMs: 10 * 60_000 },
    },
    join: {
      command: Join,
      emits: ['member joined', 'consent recorded', 'voucher issued', 'voucher withheld', 'draw claimed', 'card claimed', 'member pass issued', 'member referred', 'referral qualified', 'sign-up code rejected'],
      // `code not verified`: no code, and the challenge was not verified for this pass.
      refuses: ['unknown challenge', 'notice outdated', 'challenge used', 'no code sent', 'code expired', 'too many attempts', 'code not verified', 'already a member', 'member erased', 'unknown invite code'],
      publicLimit: { max: 2_000, windowMs: 10 * 60_000 },
    },
    'withdraw consent': {
      command: WithdrawConsent,
      emits: ['consent withdrawn'],
      refuses: ['not a member', 'member erased', 'not opted in'],
    },
    'erase member': {
      command: EraseMember,
      emits: ['member erased'],
      refuses: ['not a member', 'member erased'],
    },
    'reveal member details': {
      command: RevealMemberDetails,
      emits: ['member details revealed'],
      // Only for an id that never joined; an erased member's id is accepted (the answer holds nothing for it, the event names it).
      refuses: ['not a member'],
    },
    'reveal member phone': {
      command: RevealMemberPhone,
      emits: ['member phone revealed'],
      // An erased member has no phone left: refused, so the trail records nothing shown.
      refuses: ['not a member', 'member erased'],
    },
    'export vouchers': {
      command: ExportVouchers,
      emits: ['vouchers exported'],
      refuses: [],
    },
    'export members': {
      command: ExportMembers,
      emits: ['members exported'],
      // Nothing to refuse: the ids are matched against the member records, and one that matches nothing (never joined, erased) is left out.
      refuses: [],
    },
    'change crm settings': {
      command: ChangeCrmSettings,
      emits: ['crm settings changed'],
      refuses: [],
    },
    'set voucher conditions': {
      command: SetVoucherConditions,
      emits: ['crm settings changed'],
      refuses: [],
    },
    'set membership pictures': {
      command: SetMembershipPictures,
      emits: ['crm settings changed'],
      refuses: [],
    },
    'publish programme': {
      command: PublishProgramme,
      emits: ['programme published'],
      refuses: ['newer revision published', 'rate falls at a higher tier', 'tier id taken', "no tier for the removed tier's members"],
    },
    'set count start': {
      command: SetCountStart,
      emits: ['crm settings changed'],
      refuses: [],
    },
    'set cashback terms': {
      command: SetCashbackTerms,
      emits: ['crm settings changed'],
      refuses: [],
    },
    'publish offer': {
      command: PublishOffer,
      // A republish also sets each open campaign giving it again at the new revision, moves its unused vouchers (unless vouchersGiven is keep), and says what it did.
      emits: ['offer published', 'campaign set', 'voucher revised', 'offer revised', 'automatic offer published'],
      refuses: ['unknown offer', 'offer archived', 'offer given by voucher', 'offer given automatically', 'unknown outlet', 'unknown segment', 'unknown item'],
    },
    'archive offer': {
      command: ArchiveOffer,
      emits: ['offer archived'],
      refuses: ['unknown offer', 'offer archived'],
    },
    'number member': {
      command: NumberMember,
      emits: ['member numbered'],
      refuses: ['not a member', 'already numbered'],
    },
    'set combining rule': {
      command: SetCombiningRule,
      emits: ['crm settings changed'],
      refuses: [],
    },
    'record offer use': {
      command: RecordOfferUse,
      emits: ['offer use recorded'],
      refuses: ['unknown offer'],
    },
    'set offer image': {
      command: SetOfferImage,
      emits: ['offer image set'],
      refuses: ['unknown offer', 'offer archived'],
    },
    'set campaign': {
      command: SetCampaign,
      emits: ['campaign set'],
      refuses: ['unknown campaign', 'campaign ended', 'offer listed twice', 'offer given automatically', 'unknown offer', 'offer archived', 'random one needs two offers', 'one offer only', 'ends before it starts', 'source in use', 'source listed twice', 'offer not in campaign', 'referral campaign open', 'unknown segment', 'unknown outlet'],
    },
    'set voucher station': {
      command: SetVoucherStation,
      emits: ['voucher station set'],
      refuses: ['not a voucher station', 'unknown campaign', 'campaign ended', 'not a draw campaign'],
    },
    'print cards': {
      command: PrintCards,
      emits: ['cards printed'],
      refuses: ['unknown campaign', 'campaign ended', 'not a card campaign', 'offer not in campaign', 'codes not made', 'last day passed', 'last day before first day', 'not a fixed amount'],
    },
    'void cards': {
      command: VoidCards,
      emits: ['cards voided'],
      refuses: ['unknown print run', 'outside the print run'],
    },
    'hold card': {
      command: HoldCard,
      // `card hold lapsed`: the hold this one takes over, when it stood past its time and the sweep had not come yet.
      // `unrecognised card scanned`: a code no card has is an accepted answer that holds nothing, so the count of them persists (as a wrong sign-up code does).
      emits: ['card hold lapsed', 'card held', 'unrecognised card scanned'],
      // One reason when several apply, in this order (the decider's): the card's own state, its terms, then who holds it.
      // `not with an e-voucher`: the draft holds or used a member's voucher (draft-vouchers; one discount per bill, Joel 2026-11-19).
      refuses: ['not at an unattended station', 'too many unknown codes', 'used', 'voided', 'not valid yet', 'expired', 'another outlet', 'another brand', 'another dining mode', 'outside its days and hours', 'held on another order', 'not with an e-voucher', 'second card'],
    },
    'give card back': {
      command: GiveCardBack,
      // Never refused for the card's state: a release of a card the draft does not hold changes nothing, so a resend or a late one is safe.
      emits: ['card released'],
      refuses: ['not at an unattended station'],
    },
    'redeem card at payment': {
      command: RedeemCardAtPayment,
      // `card hold lapsed`: a late redeem takes the card from under another order that holds it now, and that hold ends.
      emits: ['card hold lapsed', 'card redeemed'],
      // `second card`: the draft holds or used another card. One order takes one card, and the station's draft is not trusted for it.
      // `not with an e-voucher`: the draft or its receipt holds or used a member's voucher (one discount per bill, Joel 2026-11-19).
      refuses: ['not at an unattended station', 'not with an e-voucher', 'second card', 'used', 'held on another order', 'voided', 'expired', 'not held', 'discount over face value'],
    },
    'lapse card holds': {
      command: LapseCardHolds,
      // `lapse voucher holds`' rule: quiet past the hold's window since taken or last kept, unless pinned; any hold, once the business day it was taken on ended.
      emits: ['card hold lapsed'],
      refuses: [],
    },
    'make draw': {
      command: MakeDraw,
      emits: ['draw made'],
      refuses: ['not at a voucher station', 'campaign not open', 'campaign ended', 'campaign full', 'over budget'],
    },
    'end campaign': {
      command: EndCampaign,
      emits: ['campaign ended'],
      refuses: ['unknown campaign', 'campaign ended'],
    },
    'sign in member': {
      command: SignInMember,
      emits: ['member pass issued', 'voucher issued', 'voucher withheld', 'draw claimed', 'card claimed', 'sign-up code rejected'],
      refuses: ['unknown challenge', 'challenge used', 'no code sent', 'code expired', 'too many attempts', 'not a member', 'member erased'],
      publicLimit: { max: 2_000, windowMs: 10 * 60_000 },
    },
    'enter campaign': {
      command: EnterCampaign,
      emits: ['voucher issued', 'draw claimed', 'card claimed'],
      refuses: ['not a member', 'member erased', 'unknown campaign', 'offer not in campaign', 'already entered', 'draw used', 'card used', 'card void', 'campaign not open', 'campaign ended', 'campaign full', 'over budget'],
    },
    'set game rewards': {
      command: SetGameRewards,
      emits: ['game rewards set'],
      refuses: ['unknown campaign', 'campaign ended', 'not a game campaign', 'offer not in campaign'],
    },
    'collect game reward': {
      command: CollectGameReward,
      emits: ['voucher issued'],
      refuses: ['not a member', 'member erased', 'unknown guess', 'guess already collected', 'guess too old', 'no reward', 'no rewards left today', 'campaign ended', 'already entered', 'campaign not open', 'campaign full', 'over budget'],
    },
    'open join page': {
      command: OpenJoinPage,
      emits: ['card scanned'],
      refuses: ['unknown card', 'card void'],
      publicLimit: { max: 3_000, windowMs: 10 * 60_000 },
      // A flood of opens must not queue sign-ups and redeems behind the stream lock (R-022); the inbox keeps one scan per card per minute.
      deferred: true,
    },
    'identify member': {
      command: IdentifyMember,
      emits: ['member identified', 'visit attributed'],
      refuses: ['not at a cashier station', 'not at an unattended station', 'unknown member pass'],
    },
    'redeem voucher': {
      command: RedeemVoucher,
      emits: ['voucher redeemed', 'referral qualified', 'voucher issued', 'voucher withheld'],
      // `held on another order`: a kiosk's draft holds the voucher by the lapse rule (kiosk-vouchers section 4).
      refuses: ['not at a cashier station', 'scan the member QR again', 'one voucher per visit', "not this member's voucher", 'already redeemed', 'revoked', 'not valid yet', 'expired', 'outside its days and hours', 'another outlet', 'another brand', 'held on another order'],
    },
    'hold voucher': {
      command: HoldVoucher,
      // `voucher hold lapsed`: the hold this one takes over, past its time by `lapse voucher holds`' rule (quiet past its window since taken or last kept, not pinned; or its business day ended, pinned or not), checked here, never waiting for the sweep. `voucher released`: the voucher `replacing` names, let go in the same decision (`removed`).
      emits: ['voucher hold lapsed', 'voucher released', 'voucher held'],
      // One reason when several apply, in this order (kiosk-vouchers section 4, as `hold card`): where the call came from, whose voucher it is, what the voucher is for good, its terms, then what this draft and other drafts hold.
      refuses: ['not at an unattended station', 'scan the member QR again', 'earn only', "not this member's voucher", 'used', 'revoked', 'expired', 'not valid yet', 'another outlet', 'another brand', 'another dining mode', 'outside its days and hours', 'not with a voucher card', 'second voucher', 'held on another order'],
    },
    'give voucher back': {
      command: GiveVoucherBack,
      // Never refused for the voucher's state: a release of a voucher the draft does not hold changes nothing, so a resend or a late one is safe.
      emits: ['voucher released'],
      refuses: ['not at an unattended station'],
    },
    'redeem voucher at payment': {
      command: RedeemVoucherAtPayment,
      // `voucher hold lapsed`: a late redeem takes the voucher from under another draft that holds it now. A kiosk redemption is a redemption: a friend's first one pays the inviter's referral voucher, as at the counter.
      emits: ['voucher hold lapsed', 'voucher redeemed', 'referral qualified', 'voucher issued', 'voucher withheld'],
      // `second voucher`: the draft holds or used another voucher, or the outlet's receipt already used one. `not with a voucher card`: the draft holds or used a card. One discount per bill, whatever draft the kiosk names.
      refuses: ['not at an unattended station', 'second voucher', 'not with a voucher card', 'used', 'held on another order', 'revoked', 'expired', 'not held', 'discount over face value'],
    },
    'lapse voucher holds': {
      command: LapseVoucherHolds,
      // The lapse rule: a hold lapses once the time since it was taken or last kept passes its `holdSeconds`, unless a
      // paying keep pinned it; any hold lapses once the business day it was taken on has ended (the backstop for a kiosk
      // that died mid-payment, and a payment opened after the day turned). `hold voucher`'s takeover of another draft's hold "past its time" applies the same rule itself.
      emits: ['voucher hold lapsed'],
      refuses: [],
    },
    'keep draft holds': {
      command: KeepDraftHolds,
      // Whatever the draft holds, from draft-vouchers: a member's voucher or a cash voucher card. A keep at the same time
      // as, or older than, the newest one recorded is accepted with no event (a resend); `paying`, once given, stays until the hold ends.
      emits: ['draft holds kept'],
      refuses: ['not at an unattended station', 'nothing held', 'hold lapsed', 'day closed'],
    },
    'offer bill rewards': {
      command: OfferBillRewards,
      emits: ['bill rewards offered'],
      refuses: ['not at an unattended station', 'already offered', 'nothing to earn', 'another currency', 'codes not made'],
    },
    'collect bill rewards': {
      command: CollectBillRewards,
      emits: ['bill rewards collected', 'cashback earned', 'member tier changed'],
      refuses: ['not a member', 'member erased', 'unknown reward code', 'already collected', 'collect window closed'],
      publicLimit: { max: 2_000, windowMs: 10 * 60_000 },
    },
    'revoke voucher': {
      command: RevokeVoucher,
      emits: ['voucher revoked', 'voucher hold lapsed'],
      refuses: ['unknown voucher', 'already redeemed', 'revoked', 'expired'],
    },
    'define segment': {
      command: DefineSegment,
      emits: ['segment defined'],
      refuses: ['unknown segment'],
    },
    'start campaign run': {
      command: StartCampaignRun,
      emits: ['campaign run started'],
      refuses: ['unknown campaign', 'not an audience campaign', 'campaign ended', 'unknown segment'],
    },
    'issue campaign voucher': {
      command: IssueCampaignVoucher,
      emits: ['voucher issued', 'voucher withheld'],
      refuses: ['unknown run'],
    },
    'advance campaign run': {
      command: AdvanceCampaignRun,
      emits: ['campaign run advanced', 'campaign run finished'],
      refuses: ['unknown run'],
    },
    'lapse vouchers': {
      command: LapseVouchers,
      emits: ['voucher lapsed'],
      refuses: [],
    },
    'view voucher': {
      command: ViewVoucher,
      emits: ['voucher viewed'],
      refuses: ['unknown voucher'],
    },
  },
  events: {
    'sign-up code requested': SignUpCodeRequested,
    'sign-up codes paused': SignUpCodesPaused,
    'sign-up code sent': SignUpCodeSent,
    'sign-up phone unlocked': SignUpPhoneUnlocked,
    'sign-up code limits tightened': SignUpCodeLimitsTightened,
    'sign-up code not delivered': SignUpCodeNotDelivered,
    'sign-up code rejected': SignUpCodeRejected,
    'sign-up code verified': SignUpCodeVerified,
    'member joined': MemberJoined,
    'consent recorded': ConsentRecorded,
    'consent withdrawn': ConsentWithdrawn,
    'voucher issued': VoucherIssued,
    'voucher withheld': VoucherWithheld,
    'game rewards set': GameRewardsSet,
    'offer published': OfferPublished,
    'offer archived': OfferArchived,
    'offer revised': OfferRevised,
    'voucher revised': VoucherRevised,
    'offer image set': OfferImageSet,
    'automatic offer published': AutomaticOfferPublished,
    'offer use recorded': OfferUseRecorded,
    'member numbered': MemberNumbered,
    'campaign set': CampaignSet,
    'campaign ended': CampaignEnded,
    'member pass issued': MemberPassIssued,
    'voucher viewed': VoucherViewed,
    'member identified': MemberIdentified,
    'voucher redeemed': VoucherRedeemed,
    'voucher revoked': VoucherRevoked,
    'member referred': MemberReferred,
    'referral qualified': ReferralQualified,
    'voucher lapsed': VoucherLapsed,
    'segment defined': SegmentDefined,
    'campaign run started': CampaignRunStarted,
    'campaign run advanced': CampaignRunAdvanced,
    'campaign run finished': CampaignRunFinished,
    'visit attributed': VisitAttributed,
    'voucher station set': VoucherStationSet,
    'draw made': DrawMade,
    'draw claimed': DrawClaimed,
    'cards printed': CardsPrinted,
    'cards voided': CardsVoided,
    'card scanned': CardScanned,
    'card claimed': CardClaimed,
    'card held': CardHeld,
    'card released': CardReleased,
    'card redeemed': CardRedeemed,
    'card hold lapsed': CardHoldLapsed,
    'unrecognised card scanned': UnrecognisedCardScanned,
    'voucher held': VoucherHeld,
    'voucher released': VoucherReleased,
    'voucher hold lapsed': VoucherHoldLapsed,
    'draft holds kept': DraftHoldsKept,
    'programme published': ProgrammePublished,
    'bill rewards offered': BillRewardsOffered,
    'bill rewards collected': BillRewardsCollected,
    'cashback earned': CashbackEarned,
    'member tier changed': MemberTierChanged,
    'member erased': MemberErased,
    'member details revealed': MemberDetailsRevealed,
    'member phone revealed': MemberPhoneRevealed,
    'members exported': MembersExported,
    'vouchers exported': VouchersExported,
    'crm settings changed': CrmSettingsChanged,
  },
});

export const manifest = defineFeature(declared, {
  decider,
  records,
  projections: [...projections, cashCardResults],
  processes,
  seams: [oneTimeCode, personalise, mediaStore],
  media: { seam: mediaStore, slots: MEDIA_SLOTS },
  // Staff rows get the masked phone and name; gender, year of birth and birthday month, one member's full phone, and an export's full phones and birthdays, only on the answer of a reveal, for a manager. Race, which sign-up no longer asks, is never revealed.
  identity: {
    record: memberRecord,
    rowField: 'memberId',
    reveals: [
      { command: RevealMemberDetails, event: MemberDetailsRevealed, ids: 'memberIds', fields: { gender: ['gender'], yearOfBirth: ['yearOfBirth'], birthMonth: ['birthday', 'month'] } },
      // One member's full phone, on its own command and event, so the trail tells a phone seen from a gender or an age seen.
      { command: RevealMemberPhone, event: MemberPhoneRevealed, ids: 'memberId', fields: { phone: ['phone'] } },
      // An export's file: every personal column it holds, on its own command and event, so the trail tells members taken out in a file from members seen on screen.
      { command: ExportMembers, event: MembersExported, ids: 'memberIds', fields: { phone: ['phone'], gender: ['gender'], yearOfBirth: ['yearOfBirth'], birthMonth: ['birthday', 'month'], birthDay: ['birthday', 'day'] } },
    ],
  },
  memberPass: { record: memberPass, identityOf: passIdentityOf },
  bearerCodes: {
    mint: [
      {
        command: PrintCards,
        countOf: (body) => {
          const { kind, ranges } = body as z.infer<typeof PrintCards.schema>;
          return kind === 'cash voucher card' ? ranges.reduce((sum, range) => sum + range.count, 0) : 0;
        },
        into: 'codes',
        fileOf: (events, codes) => {
          const run = events.find((event) => event.kind === CardsPrinted.kind)?.payload as EventOf<typeof CardsPrinted>['payload'] | undefined;
          const first = run?.cashCards[0]?.serial;
          if (run === undefined || first === undefined || run.lastDay === null) throw new Error('no cash voucher run was printed for these codes');
          return cashCardSheet({ prefix: run.prefix, digits: run.digits, first, lastDay: run.lastDay }, codes);
        },
      },
      { command: OfferBillRewards, countOf: () => 1, into: 'codes', fileOf: (_events, codes) => codes.map((code) => `cashback,${code}\n`).join('') },
    ],
    // The station sends the ten characters with no prefix, spelled the one canonical way; anything else names no card.
    resolve: [
      { command: HoldCard, from: 'code', into: 'card' },
      { command: CollectBillRewards, from: 'code', into: 'bill' },
    ],
    index: [
      {
        event: CardsPrinted,
        entriesOf: (payload) => {
          const { printRunId, keyId, cashCards } = payload as EventOf<typeof CardsPrinted>['payload'];
          return keyId === null ? [] : cashCards.map((card) => ({ keyId, codeKey: card.codeKey, ref: { printRunId, serial: card.serial } }));
        },
      },
      {
        event: BillRewardsOffered,
        entriesOf: (payload) => {
          const { billId, keyId, codeKey } = payload as EventOf<typeof BillRewardsOffered>['payload'];
          return [{ keyId, codeKey, ref: { billId } }];
        },
      },
    ],
  },
  schedules: [lapseSchedule, cardHoldSchedule, voucherHoldSchedule, tightenSignUpCodeLimitsSchedule],
  // `market set` (organisation) for member-count's dates; weeks 5 to 6: `payment confirmed`, `receipt printed`, `ticket served` from POS and KDS features, for visits.
  consumes: [MarketSet],
});
