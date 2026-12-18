import type { MarketFacts } from '@makan/contracts/client';
import { byLocale, waitOf, type Locale, type Words } from '@makan/command-center/kit';
import type { MarketingChannel, OpenReferralRow, OrderType, RevokeReason, SignUpRow } from '../domain/index.ts';
import type { CashCardSheetProblem, GENDERS } from '../domain/values.ts';

/** A gender as the member picks it (the domain's value set). */
type Gender = (typeof GENDERS)[number];

/** The open invite campaign's terms the member page words its invite by: who it rewards, and when. */
type Referral = Pick<NonNullable<OpenReferralRow['referral']>, 'to' | 'trigger'>;

/** A market's phone examples: what a phone field's hint and its error show, so a market adds no string. */
type PhoneFacts = MarketFacts['phone'];
/** A count as the market writes it (the kit's MarketFormat `count`): copy with a number in it takes this. */
type Count = (value: number) => string;
/** The market's currency symbol, like RM: a label naming the currency takes it. */
type Currency = string;

/**
 * Every word crm's pages show, by locale (the kit holds the shell's and the
 * shared ones): one object per locale, each a `CrmStrings`, so the compiler
 * names every missing or extra string. Copy with a value in it is a
 * function, so word order can differ per language. The zh words are
 * Simplified Chinese as Malaysian diners and staff read it; money keeps the
 * market's symbol (RM5).
 *
 * The PDPA notice (`join.notice` in short, `privacy` in full) is a draft
 * for the group, the data controller, to approve; the pages show neither
 * that nor the notice version `join` records. The English version prevails.
 */
export interface CrmStrings {
  readonly join: {
    readonly brandSub: string;
    /** The sign-up page's heading. */
    readonly title: string;
    /** The browser tab's title on the sign-up page, naming the brand or group whose page it is; none while it is not known. */
    readonly tabTitle: (name: string | null) => string;
    readonly lead: string;
    /** The heading and lead when a kiosk's paid screen sent the diner here to add its cashback (journey crm.cashback-claim). */
    readonly cashbackTitle: string;
    readonly cashbackLead: string;
    readonly phoneLabel: string;
    /** `example`: a national number of the picked country when it is the market's, else null. */
    readonly phoneHint: (example: string | null) => string;
    readonly phoneInvalid: (example: string | null) => string;
    readonly sendCode: string;
    readonly sending: string;
    /** Too many codes for one phone: the real wait (as the kit's `waitOf` says it), when the answer names it in seconds. */
    readonly tooManyCodes: (seconds: number | null) => string;
    readonly codeBudgetSpent: string;
    /** A voucher's QR whose voucher its campaign no longer gives on its own. */
    readonly voucherGone: string;
    readonly codeTitle: string;
    readonly codeSentTo: (phone: string) => string;
    readonly changeNumber: string;
    /** The code boxes' label: the lead above them already names the phone. */
    readonly codeLabel: string;
    readonly codeInvalid: string;
    readonly codeWrong: (triesLeft: number) => string;
    /** The code page's button: checks the code, as the sixth digit does on its own. */
    readonly verify: string;
    readonly verifying: string;
    /** Back on the code page from the details: the challenge was not verified for this browser. */
    readonly codeNotVerified: string;
    /** The details page, once the code is right. */
    readonly detailsTitle: string;
    readonly detailsLead: (phone: string) => string;
    readonly resend: string;
    readonly resendIn: (seconds: number) => string;
    readonly resent: string;
    /** Under the code field when the gateway could not send the code (code-delivery `not delivered`): the resend button works at once. */
    readonly notDelivered: string;
    readonly codeExpired: string;
    readonly tooManyAttempts: string;
    readonly noCodeSent: string;
    readonly startAgain: string;
    readonly challengeGone: string;
    readonly noticeOutdated: string;
    readonly reload: string;
    readonly detailsHeading: string;
    readonly nameLabel: string;
    readonly nameRequired: string;
    readonly genderLabel: string;
    readonly genders: Readonly<Record<Gender, string>>;
    readonly genderRequired: string;
    readonly year: string;
    readonly birthdayLabel: string;
    readonly inviteLabel: string;
    readonly inviteHint: string;
    readonly inviteInvalid: string;
    readonly inviteUnknown: string;
    readonly day: string;
    readonly month: string;
    readonly months: readonly string[];
    /** The months as the birthday select shows them, short enough for three selects on a phone. */
    readonly monthsShort: readonly string[];
    readonly birthdayIncomplete: string;
    readonly birthdayNoSuchDate: string;
    /** Who keeps the data, when the group's name is not known yet. */
    readonly controllerUnknown: string;
    readonly noticeHeading: string;
    /** The notice in short, beside the questions it covers; the full notice is the privacy page. */
    readonly notice: (controller: string) => readonly string[];
    readonly noticeFull: string;
    readonly marketingHeading: string;
    readonly marketingLead: (controller: string) => string;
    /** Each channel is a question answered yes or no: neither is picked until the person picks one. */
    readonly marketingWhatsApp: string;
    readonly marketingSms: string;
    readonly marketingAnswers: Readonly<Record<'yes' | 'no', string>>;
    readonly marketingRequired: string;
    readonly agreement: string;
    readonly submit: string;
    readonly submitting: string;
    readonly erasedTitle: string;
    readonly erasedBody: string;
    /** The link's group was never opened: no form, nothing a retry could fix. */
    readonly linkInvalidTitle: string;
    readonly linkInvalidBody: string;
    /** The same, in one line: what a send answers when the page learns it only then. */
    readonly linkInvalid: string;
  };
  /** The full cashback terms page: the group's own words, with the date they were last updated. */
  readonly cashbackTerms: {
    readonly title: string;
    readonly updatedOn: (date: string) => string;
    readonly none: string;
    /** The terms could not be read: nothing says whether the group has any. */
    readonly failed: string;
  };
  /**
   * The full PDPA notice (s.7 of the Act), in the order Malaysian F&B
   * notices use. The group is the data controller: the notice names its
   * registered company and postal address once the group gives them, and
   * sends a member to the staff until then.
   */
  readonly privacy: {
    readonly title: string;
    readonly lead: (controller: string, registration: Registration | null) => string;
    readonly sections: (controller: string, registration: Registration | null) => readonly { readonly heading: string; readonly paragraphs: readonly string[] }[];
  };
  readonly members: {
    readonly title: string;
    /** The staff's alert when the day's sign-up codes are spent (sign-up codes paused). */
    readonly codesPaused: (budget: string) => string;
    /** The staff's early alert once the day's sign-up codes reach half the daily limit, stronger from 80%: a spike is seen before codes pause. */
    readonly codesNearing: (used: string, budget: string) => string;
    /** The staff's count of the day's sign-up codes not delivered (sign-up code not delivered), shown while it is above 0. */
    readonly codesNotDelivered: (failed: string, tried: string) => string;
    /** The list behind that count, for a manager: each sign-up whose latest failed attempt was today, its phone masked. */
    readonly undelivered: {
      readonly open: string;
      readonly title: string;
      readonly lead: string;
      readonly columns: { readonly phone: string; readonly time: string; readonly reason: string; readonly source: string; readonly since: string };
      readonly reasons: Readonly<Record<NonNullable<SignUpRow['lastDeliveryFailure']>, string>>;
      readonly since: { readonly joined: string; readonly gotCode: string; readonly noCode: string };
      /** The phone, once the sign-up's record of it is gone (kept a day, deleted by an erasure). */
      readonly noPhone: string;
      /** Under the list when more failed today than it shows (the latest 50). */
      readonly more: (count: string) => string;
    };
    readonly refresh: string;
    readonly refreshing: string;
    readonly totalMembers: string;
    readonly bySource: string;
    readonly byDate: string;
    readonly funnel: string;
    readonly funnelStarted: string;
    readonly funnelSent: string;
    readonly funnelJoined: string;
    readonly funnelNotDelivered: string;
    readonly funnelWrongCodes: string;
    readonly noMembers: string;
    readonly noData: string;
    readonly columns: { readonly member: string; readonly phone: string; readonly source: string; readonly joined: string; readonly whatsApp: string; readonly sms: string; readonly visits: string; readonly lastVisit: string; readonly since: string; readonly mostVisited: string; readonly gender: string; readonly age: string };
    /** A member with no visit yet, in the last visit column; `noValue` in the columns that need one. */
    readonly never: string;
    readonly noValue: string;
    /** Calendar days from the last visit's date to today, in the market's zone: "Today", "1 day", "12 days". */
    readonly sinceDays: (days: number, count: (value: number) => string) => string;
    /** An outlet the outlets list no longer names. */
    readonly unknownOutlet: string;
    /** The personal columns while the reveal is on its way, and when it failed. */
    readonly revealing: string;
    readonly revealFailed: string;
    /** The sentence under the title: the total and how many joined in the last 7 days, written by `count`. */
    readonly summary: (total: number, week: number, count: (value: number) => string) => Words;
    readonly kpiWeek: string;
    readonly kpiWeekNote: (from: string) => string;
    readonly kpiConversion: string;
    readonly kpiConversionNote: (joined: string, asked: string) => string;
    readonly kpiConsent: string;
    readonly kpiConsentNote: (shown: string) => string;
    readonly search: string;
    readonly sourceFilter: string;
    readonly allSources: string;
    /** The filters sheet: what narrows the members list besides the search. */
    readonly filters: {
      readonly label: string;
      readonly clear: string;
      readonly done: (shown: string) => string;
      readonly medium: string;
      readonly allMediums: string;
      readonly noMedium: string;
      readonly country: string;
      readonly allCountries: string;
      readonly gender: string;
      readonly allGenders: string;
      readonly age: string;
      readonly allAges: string;
      /** An age band: "18 to 24", "55 and over", "under 18". */
      readonly band: (from: number, to: number | null) => string;
      readonly birthMonth: string;
      readonly allMonths: string;
      readonly joinedFrom: string;
      readonly joinedUntil: string;
      readonly lastVisit: string;
      readonly lastOutlet: string;
      readonly spend: string;
      readonly soonLead: string;
    };
    readonly export: {
      readonly label: string;
      readonly busy: string;
      readonly failed: string;
      readonly fileName: (date: string) => string;
      readonly birthdayNoYear: (day: number, month: string) => string;
      readonly columns: {
        readonly memberNumber: string;
        readonly name: string;
        readonly phone: string;
        readonly gender: string;
        readonly yearOfBirth: string;
        readonly birthday: string;
        readonly country: string;
        readonly source: string;
        readonly medium: string;
        readonly level: string;
        /** The cashback a member holds, headed with the market's currency symbol: "Cashback (RM)". */
        readonly cashback: (symbol: string) => string;
        readonly utmCampaign: string;
        /** The outlet that recruited the member: the one the QR they joined through stands at. */
        readonly recruitmentStore: string;
        readonly joined: string;
        readonly whatsApp: string;
        readonly sms: string;
        readonly vouchers: string;
        readonly used: string;
        readonly visits: string;
        readonly lastVisit: string;
        readonly lastOutlet: string;
        readonly daysSince: string;
        readonly mostVisited: string;
      };
    };
    readonly showing: (shown: string, loaded: string) => string;
    readonly noMatch: string;
    readonly open: (name: string) => string;
    readonly erasedOn: (date: string) => string;
    /** A channel the member said yes to and later withdrew, with the date. */
    readonly withdrawnOn: (date: string) => string;
    /** The Withdraw an owner or an operations manager has under a member's offers: one channel at a time, asked first, and never turned on again (no command gives consent after joining). `name` is null when the member gave none. */
    readonly withdraw: {
      readonly button: (channel: string) => string;
      readonly ask: (channel: string, name: string | null) => string;
      readonly yes: (channel: string) => string;
      readonly keep: string;
      readonly busy: string;
      readonly stopped: (channel: string, name: string | null) => string;
      readonly already: (channel: string) => string;
      readonly erased: string;
      readonly notFound: string;
      readonly notAllowed: string;
      readonly failed: string;
    };
    /** The eye beside a masked phone, for a manager: each Show is one recorded reveal; Hide records nothing. */
    readonly showPhone: (name: string) => string;
    readonly hidePhone: (name: string) => string;
    readonly phoneFailed: string;
    readonly sheet: {
      readonly profile: string;
      readonly memberNumber: string;
      readonly phone: string;
      readonly gender: string;
      readonly yearOfBirth: string;
      readonly country: string;
      readonly medium: string;
      readonly campaign: string;
      readonly name: string;
      readonly source: string;
      readonly joined: string;
      readonly offers: string;
      readonly yes: string;
      readonly no: string;
      readonly vouchers: string;
      readonly vouchersCount: (given: number, used: number) => string;
      readonly vouchersLoading: string;
      readonly vouchersFailed: string;
      readonly noVouchers: string;
      readonly points: string;
      readonly pointsLead: string;
      readonly tier: string;
      readonly tierLead: string;
      readonly visits: string;
      /** The visits section's chip: "1 visit", "12 visits". */
      readonly visitsCount: (visits: number, count: (value: number) => string) => string;
      readonly lastVisit: string;
      readonly mostVisited: string;
      readonly noVisits: string;
    };
    readonly noName: string;
    readonly erased: string;
    readonly showMore: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly retry: string;
    readonly shareTitle: string;
    readonly shareLead: string;
    readonly shareTagLabel: string;
    readonly shareTagHint: string;
    readonly shareTagInvalid: string;
    readonly shareEmpty: string;
    readonly shareCopy: string;
    readonly shareCopied: string;
    readonly shareCopyFailed: string;
    readonly shareQrLabel: (link: string) => string;
    readonly shareQrHint: string;
  };
  readonly channels: {
    readonly whatsApp: string;
    readonly sms: string;
  };
  readonly member: {
    readonly title: string;
    readonly welcomeJoined: (name: string | null) => string;
    readonly welcomeBack: string;
    readonly qrTitle: string;
    readonly qrLabel: string;
    /** The member QR made big for the scanner, at the kiosk or the counter: the button's name, the hint under the card's code, the view's title and its line on brightness. */
    readonly qrScan: { readonly open: string; readonly hint: string; readonly title: string; readonly brightness: string };
    readonly vouchersTitle: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly noVouchers: string;
    readonly endedTitle: (count: number) => string;
    readonly entered: string;
    /** A card refused because the member already claimed as many cards of its campaign as one member may. */
    readonly cardLimit: string;
    /** A voucher's QR of a campaign that gives one voucher per member, scanned by a member who took another of its vouchers. */
    readonly campaignTaken: string;
    /** What adding a kiosk bill's cashback came to (journey crm.cashback-claim). */
    readonly cashback: {
      /** `amount`: the cashback, as the member card writes a balance (format.balance); `tier`: the tier whose rate it is, when the programme still has it. */
      readonly added: (amount: string, tier: string | null) => string;
      /** The member added this bill's cashback before (a second scan, a reload). */
      readonly yours: string;
      /** Their tier earned nothing on the bill. */
      readonly none: string;
      /** A test outlet's bill: collected, but it adds nothing. */
      readonly test: string;
      /** Past its window, `hours` after paying. */
      readonly expired: (hours: number) => string;
      readonly refused: Readonly<Record<'not a member' | 'member erased' | 'unknown reward code' | 'already collected', string>>;
    };
    /** A scanned QR the cloud turned away for too many tries in a short while. */
    readonly enterRateLimited: string;
    readonly enterRefused: Readonly<Record<'not a member' | 'member erased' | 'offer not in campaign' | 'already entered' | 'draw used' | 'card used' | 'card void' | 'campaign not open' | 'campaign ended' | 'campaign full' | 'over budget', string>>;
    readonly drawRefused: Readonly<Record<'not a member' | 'member erased' | 'already entered' | 'draw used' | 'card used' | 'card void' | 'campaign not open' | 'campaign ended' | 'campaign full' | 'over budget', string>>;
    readonly withheld: Readonly<Record<'campaign not open' | 'campaign ended' | 'campaign full' | 'over budget' | 'already entered' | 'draw used' | 'card used' | 'card void', string>>;
    readonly inviteTitle: string;
    readonly inviteCodeLabel: string;
    /** In the invite sheet: how to share, and, when the campaign rewards the member, where their rewards show up. */
    readonly inviteLead: (rewardsYou: boolean) => string;
    /** The friends who joined, and the rewards the member earned; null when the campaign rewards only the friend. */
    readonly inviteCount: (joined: number, rewards: number | null) => string;
    readonly inviteWhatsApp: string;
    readonly inviteCopy: string;
    readonly inviteCopyCode: string;
    readonly inviteCodeCopied: string;
    /** The WhatsApp message a member sends: their link, and their code for a friend who joins another way. */
    readonly inviteMessage: (link: string, code: string, name: string | null) => string;
    /** Before the sign-out link, in the same line. */
    readonly notYou: string;
    readonly signOut: string;
    readonly replaced: string;
    readonly signInTitle: string;
    readonly signInLead: string;
    readonly signIn: string;
    readonly signingIn: string;
    readonly notMemberTitle: string;
    readonly notMemberBody: string;
    readonly joinNow: string;
    /** The tier and cashback cards, as a screen reader names them. */
    readonly standingTitle: string;
    readonly tierLabel: string;
    /** The tiers sheet (`tiersSheet` in member.tsx; nothing opens it now): its title and the line under it. */
    readonly tiersTitle: string;
    readonly tiersLead: string;
    /** What reaches a tier: nothing for the first ("Free when you join"), else the spend in a year the group's programme sets. */
    readonly tierFree: string;
    readonly tierReach: (amount: string) => string;
    /** The mark on the member's own tier. */
    readonly tierYou: string;
    /** Under a tier's rate ("1.5%" over "cashback"). */
    readonly tierRateLabel: string;
    /** The sheet's "How it works" box: its title and its lines, in order. */
    readonly tiersHowTitle: string;
    readonly tiersHow: readonly string[];
    /** The example at the member's own tier: a meal's price, the tier, and the cashback it gives (display only). */
    readonly tiersExample: (meal: string, tier: string, cashback: string) => string;
    /** Over the member's name in the band, by the time of day where the group is. */
    readonly greeting: Readonly<Record<'morning' | 'afternoon' | 'evening', string>>;
    /** The invite card's line that sells it, and the line under it, worded from the open invite campaign's terms: `name` is the brand or group, null while it is not known. */
    readonly inviteHeadline: string;
    /** The invite card's headline on the group's art (the membership pictures' inviteArt): the boss's words, three short lines beside the art's subject. */
    readonly inviteArtHeadline: string;
    readonly inviteBlurb: (name: string | null, referral: Referral) => string;
    readonly cashbackLabel: string;
    /** The cashback card's info button, which opens the cashback terms summary, as a screen reader names it. */
    readonly cashbackInfoLabel: string;
    /** The title of the bubble the cashback (i) opens: the group's summary of its cashback terms. */
    readonly cashbackTermsTitle: string;
    /** The link under the summary to the full terms page. */
    readonly cashbackFullTerms: string;
    /** Under the member QR: the number staff type or read out. */
    readonly memberNumber: string;
    /** Under the member QR, beside the member's own invite code (the one the invite card shares). */
    readonly referralCode: string;
    readonly cardRow: string;
    readonly cardRowSub: string;
    readonly cardLarge: string;
    readonly vouchersRowSub: (usable: number) => string;
    readonly storeRow: string;
    readonly storeRowSub: string;
    readonly ready: (count: number, format: (value: number) => string) => string;
    readonly fromReferral: string;
    readonly fromReferred: string;
    /** On a voucher that followed its offer's new terms: the day it did. */
    readonly termsUpdated: (date: string) => string;
    readonly voucherReference: (reference: string) => string;
    readonly more: string;
  };
  readonly lookup: {
    readonly title: string;
    readonly phoneLabel: string;
    readonly phoneHint: (phone: PhoneFacts) => string;
    readonly phoneInvalid: (phone: PhoneFacts) => string;
    /** The field for an outlet manager, who finds a member by phone only (never by member number, G06). */
    readonly phoneOnlyLabel: string;
    readonly phoneOnlyHint: (phone: PhoneFacts) => string;
    readonly phoneOnlyInvalid: (phone: PhoneFacts) => string;
    /** An outlet manager typed a member number. */
    readonly numberByPhone: string;
    readonly find: string;
    readonly finding: string;
    readonly notFound: string;
    readonly erased: string;
    readonly joined: (date: string, source: string) => string;
    /** A found member's number, which they read out. */
    readonly memberNumber: (number: string) => string;
    readonly noName: string;
    readonly vouchers: string;
    readonly noVouchers: string;
    readonly clear: string;
    readonly failed: string;
  };
  /** A manager unlocks a phone out of sign-up codes for the day, from the Members page (unlock sign-up phone). */
  readonly unlock: {
    readonly open: string;
    readonly title: string;
    readonly lead: string;
    readonly phoneLabel: string;
    readonly phoneInvalid: (phone: PhoneFacts) => string;
    readonly submit: string;
    readonly busy: string;
    /** Said once the phone is unlocked: it is recorded under the manager's name, at the time shown. */
    readonly done: (phone: string, time: string) => string;
    readonly notLocked: string;
    readonly failed: string;
  };
  readonly redeem: {
    readonly title: string;
    readonly outletLabel: string;
    readonly outletPick: string;
    readonly outletMissing: string;
    readonly noOutlets: string;
    readonly setupTitle: string;
    readonly setupLead: string;
    readonly stationName: string;
    readonly stationNameHint: string;
    readonly stationNameMissing: string;
    readonly setupSubmit: string;
    readonly settingUp: string;
    readonly setupCancel: string;
    readonly setupFailed: string;
    readonly setupMoved: string;
    readonly stationAt: (outlet: string, station: string) => string;
    readonly change: string;
    readonly stationGone: string;
    readonly scanTitle: string;
    readonly scanLead: string;
    readonly startCamera: string;
    readonly stopCamera: string;
    readonly cameraUnavailable: string;
    readonly passLabel: string;
    readonly passHint: string;
    readonly find: string;
    readonly finding: string;
    readonly unknownPass: string;
    readonly memberTitle: (who: string) => string;
    readonly noName: string;
    readonly noVouchers: string;
    readonly choose: string;
    readonly redeem: (foodOnly: boolean | null) => string;
    readonly redeeming: string;
    readonly redeemed: string;
    readonly redeemedAt: (outlet: string, time: string) => string;
    readonly nextCustomer: string;
    readonly askManager: string;
    readonly loadFailed: string;
    readonly refused: Readonly<Record<'scan the member QR again' | 'one voucher per visit' | "not this member's voucher" | 'already redeemed' | 'revoked' | 'not valid yet' | 'expired' | 'outside its days and hours' | 'another outlet' | 'another brand', string>>;
  };
  readonly campaigns: {
    readonly title: string;
    /** The sentence under the title: open campaigns, the ended ones (counted in when `shown`, else said to be left out), and the vouchers the listed campaigns gave and saw used, written by `count`. */
    readonly summary: (open: number, ended: number, shown: boolean, given: number, used: number, count: (value: number) => string) => Words;
    /** The tick that lists the ended campaigns too, with how many there are. */
    readonly showEnded: (ended: number, count: Count) => string;
    /** Every campaign has ended and the ended ones are not shown. */
    readonly allEnded: string;
    readonly details: string;
    readonly live: (count: number, format: (value: number) => string) => string;
    readonly newCampaign: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly retry: string;
    readonly none: string;
    readonly noOnJoin: string;
    readonly managersOnly: string;
    readonly makeOnJoin: string;
    readonly open: string;
    readonly ended: string;
    readonly starts: (date: string) => string;
    readonly kind: Readonly<Record<'on join' | 'by link' | 'by draw' | 'by card' | 'referral' | 'to audience' | 'by game', string>>;
    readonly gives: (vouchers: readonly string[], rule: 'all' | 'random one') => string;
    /** A card campaign's rewards: each card gives the one of its print run's range. */
    readonly givesPerCard: (vouchers: readonly string[]) => string;
    readonly drawn: (pressed: number, claimed: number, count: Count) => string;
    readonly station: string;
    /** After the count taken, in the results sentence: "12 taken, 3 used, 25% of those taken." */
    readonly taken: string;
    /** Between the taken and the used figures in a campaign's results line. */
    readonly and: string;
    readonly used: (rate: string) => string;
    /** After the money used: "RM30 of face value used." */
    readonly valueUsed: string;
    readonly given: (given: readonly { readonly count: number; readonly what: string }[], count: Count) => string;
    readonly usedSplit: (used: readonly { readonly count: number; readonly what: string }[], count: Count) => string;
    readonly turnedAway: (count: number) => string;
    readonly cardsTurnedAway: (count: number) => string;
    readonly lift: (treated: string, holdout: string) => string;
    readonly showQr: string;
    readonly cards: string;
    readonly end: string;
    readonly endConfirm: string;
    readonly ending: string;
    readonly keep: string;
    readonly endFailed: string;
  };
  readonly eventQr: {
    readonly title: string;
    readonly lead: Readonly<Record<'by link' | 'by draw' | 'by card' | 'on join' | 'referral' | 'by game', string>>;
    readonly name: string;
    readonly nameHint: string;
    readonly gives: string;
    readonly givesBy: Readonly<Record<'by link' | 'by draw' | 'by card' | 'on join' | 'referral' | 'by game', string>>;
    readonly rewardN: (n: number) => string;
    readonly addReward: string;
    readonly remove: string;
    readonly removeReward: (title: string) => string;
    readonly rule: string;
    readonly rules: Readonly<Record<'all' | 'random one', string>>;
    /** The three ways a campaign of several vouchers can give them, in the owner's words. */
    readonly ruleHint: string;
    readonly weight: string;
    /** Under a weight: the voucher's chance from the weights typed so far ("9 of 10, 90%"), or how a weight works while one is not a whole number. */
    readonly weightHint: (chance: string | null) => string;
    /** How many of a voucher the campaign issues, left empty for no limit. */
    readonly quantity: string;
    readonly quantityHint: string;
    readonly benefit: string;
    readonly benefitKind: string;
    readonly benefits: (currency: Currency) => Readonly<Record<'amount off' | 'percent off' | 'free item' | 'free grams', string>>;
    readonly amount: (currency: Currency) => string;
    readonly percent: string;
    readonly percentCap: (currency: Currency) => string;
    readonly item: string;
    readonly grams: string;
    readonly days: string;
    readonly validDays: string;
    readonly validDaysHint: string;
    readonly foodOnly: string;
    /** The orders an offer's vouchers work on: the ticks' legend and hint (each type's name is printRuns.cash.orderType's). */
    readonly orderTypes: string;
    readonly orderTypesHint: string;
    readonly onePerMember: string;
    readonly more: string;
    readonly hours: string;
    readonly hoursFrom: string;
    readonly hoursUntil: string;
    readonly minSpend: (currency: Currency) => string;
    readonly minGrams: string;
    readonly startsOn: string;
    readonly startsOnHint: string;
    readonly outlets: string;
    readonly outletsHint: string;
    readonly brands: string;
    readonly brandsHint: string;
    readonly giveFrom: string;
    readonly giveUntil: string;
    readonly cap: string;
    readonly capHint: string;
    readonly budget: (currency: Currency) => string;
    readonly budgetHint: string;
    readonly source: string;
    readonly sourceHint: string;
    readonly alsoOn: string;
    readonly alsoOnHint: string;
    readonly routes: Readonly<Record<'event QR' | 'draw' | 'printed card' | 'referral', string>>;
    readonly referralWhen: string;
    readonly referralWhenBy: Readonly<Record<'on sign-up' | 'on first redemption', string>>;
    readonly referralTo: string;
    readonly referralToBy: Readonly<Record<'inviter' | 'invitee' | 'both', string>>;
    readonly perInviter: string;
    readonly perInviterHint: string;
    readonly cardCount: string;
    readonly cardLabel: string;
    readonly cardLabelHint: string;
    readonly serials: string;
    readonly serialsPreview: (total: number, first: string, last: string, count: Count) => string;
    readonly prefix: string;
    readonly prefixHint: string;
    readonly digits: string;
    readonly firstSerial: string;
    readonly perMember: string;
    readonly perMemberHint: string;
    readonly optional: string;
    readonly submit: Readonly<Record<'by link' | 'by draw' | 'by card' | 'on join' | 'referral' | 'by game', string>>;
    readonly submitting: Readonly<Record<'by link' | 'by draw' | 'by card' | 'on join' | 'referral' | 'by game', string>>;
    readonly cancel: string;
    readonly invalid: {
      readonly name: string;
      readonly amount: (currency: Currency) => string;
      readonly percent: string;
      readonly item: string;
      readonly grams: string;
      readonly days: string;
      readonly validDays: string;
      readonly hours: string;
      readonly whole: string;
      readonly until: string;
      readonly source: string;
      readonly cards: string;
      readonly perInviter: string;
      readonly tooMany: (max: number, count: Count) => string;
      readonly prefix: string;
      readonly digits: string;
      readonly moreDigits: string;
      readonly first: string;
      readonly weight: (max: number) => string;
      readonly quantity: (max: number, count: Count) => string;
      readonly orderTypes: string;
    };
    readonly refused: Readonly<Record<'source in use' | 'ends before it starts' | 'referral campaign open', string>>;
    readonly failed: Readonly<Record<'by link' | 'by draw' | 'by card' | 'on join' | 'referral' | 'by game', string>>;
    /** A make whose answer was lost and whose form changed since: the cloud kept the first send, so the list holds it. */
    readonly alreadySaved: string;
  };
  readonly voucherStation: {
    readonly title: string;
    readonly brandSub: string;
    readonly pressTitle: string;
    readonly pressLead: string;
    readonly press: string;
    readonly drawing: string;
    readonly scanTitle: string;
    readonly scanLead: string;
    readonly qrLabel: string;
    readonly left: (seconds: number) => string;
    readonly done: string;
    readonly askStaffTitle: string;
    readonly offline: string;
    readonly closed: string;
    readonly tryAgain: string;
    readonly unsetTitle: string;
    readonly unsetLead: string;
    readonly signIn: string;
    readonly signInAsManager: string;
    readonly setupTitle: string;
    readonly setupLead: string;
    readonly campaign: string;
    readonly campaignPick: string;
    readonly campaignMissing: string;
    readonly noDraws: string;
    readonly name: string;
    readonly nameHint: string;
    readonly nameMissing: string;
    readonly setupSubmit: string;
    readonly setupFailed: string;
  };
  readonly stationLink: {
    readonly lead: string;
  };
  /** The default terms a new voucher starts with, the group's and each brand's: the Vouchers page's Default terms sheet. */
  readonly defaultTerms: {
    readonly open: string;
    readonly title: string;
    readonly lead: string;
    readonly leadBrands: string;
    readonly scope: string;
    readonly everyBrand: string;
    readonly label: string;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
    readonly loadFailed: string;
    readonly failed: string;
  };
  /** One voucher's own terms and conditions, in the forms that make or edit it. */
  readonly terms: {
    readonly legend: string;
    readonly hintNew: string;
    readonly hintEdit: string;
    readonly line: (n: number) => string;
    readonly remove: (n: number) => string;
    readonly add: string;
  };
  readonly printRuns: {
    /** Under the page's title once a run with a sheet to print exists; `leadNone` while no cards are made. */
    readonly lead: string;
    readonly leadNone: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly none: string;
    readonly serials: (first: string, last: string) => string;
    readonly made: (date: string) => string;
    readonly cards: string;
    readonly reward: string;
    readonly scanned: string;
    readonly claimed: string;
    readonly used: string;
    readonly voided: string;
    readonly download: string;
    /** On a run of cash voucher cards, in place of the download and the sheet: its codes were given once, when it was made. */
    readonly cashCodesOnce: string;
    /** Under a cash voucher run, while a kiosk order holds any of its cards. */
    readonly cashHeldNow: (cards: number, count: string) => string;
    /** A warning under a cash voucher run: cards two orders both paid with (a kiosk was out of reach while one paid). */
    readonly cashUsedAgain: (cards: number, count: string) => string;
    /** Making a run of cash voucher cards on the cards view: the form, the file given once, and the run whose codes never arrived. */
    readonly cash: {
      readonly open: string;
      readonly title: string;
      /** Under the page's title while its cards are cash voucher cards: they have no sheet to print. */
      readonly page: string;
      /** In place of the way to make them, on a phone. */
      readonly phone: string;
      readonly lead: string;
      readonly noFixed: string;
      readonly voucher: string;
      readonly count: string;
      readonly prefixHint: string;
      readonly firstDay: string;
      readonly firstDayHint: string;
      readonly lastDay: string;
      readonly lastDayHint: string;
      /** The order types the cards work for: the group's legend and hint, each type's name beside its tick, and the choice in words (`where`). */
      readonly orderTypes: string;
      readonly orderTypesHint: string;
      readonly orderType: Readonly<Record<OrderType, string>>;
      readonly where: (types: readonly OrderType[]) => string;
      /** On a run already made: the order types and the last day its cards work. */
      readonly terms: (where: string, lastDay: string) => string;
      readonly check: string;
      readonly stat: { readonly cards: string; readonly each: string; readonly total: string; readonly first: string; readonly last: string; readonly where: string; readonly none: string };
      readonly onceLead: string;
      readonly once: string;
      readonly submit: (cards: number | null, count: Count) => string;
      readonly submitting: string;
      readonly cancel: string;
      readonly ended: string;
      readonly failed: string;
      readonly invalid: { readonly voucher: string; readonly count: string; readonly taken: (first: string, last: string) => string; readonly dayPassed: string; readonly lastDay: string; readonly lastBeforeFirst: string; readonly orderTypes: string };
      readonly given: {
        readonly title: string;
        readonly lead: string;
        readonly about: (cards: string, serials: string, lastDay: string, where: string) => string;
        readonly download: (file: string) => string;
        readonly lines: (cards: string) => string;
        readonly making: string;
        readonly failed: string;
        readonly sample: string;
        readonly notLink: string;
        readonly saved: string;
        readonly done: string;
        readonly leave: string;
        readonly leaveAsk: string;
      };
      /** A run's QR files made again from its codes file, on the run's section of the cards view: the button, what it says when done or refused, and what a phone shows in its place. */
      readonly files: {
        readonly pick: string;
        readonly hint: string;
        readonly making: string;
        readonly made: (files: number, voided: number, file: string, count: Count) => string;
        readonly phone: string;
        readonly failed: string;
        readonly problem: (problem: CashCardSheetProblem) => string;
      };
      readonly lost: { readonly title: string; readonly body: string; readonly void: (cards: number, count: Count) => string; readonly later: string; readonly askManager: string };
    };
    /** The address the cards' QR codes open: the one the manager's browser is on. */
    readonly linksTo: (host: string) => string;
    readonly notPublic: (host: string) => string;
    readonly csvHeader: readonly string[];
    readonly sheet: string;
    readonly void: string;
    readonly voidLead: string;
    readonly firstSerial: string;
    readonly lastSerial: string;
    readonly voidSubmit: (cards: number | null, count: Count) => string;
    readonly voiding: string;
    readonly keep: string;
    readonly invalidSerial: string;
    readonly outside: string;
    readonly voidFailed: string;
    readonly qrLabel: (serial: string) => string;
    readonly back: string;
  };
  /** A campaign's placements: the places it is shown, each with its own tag and QR. */
  readonly placements: {
    readonly title: string;
    readonly lead: string;
    readonly name: string;
    readonly tag: string;
    readonly placementN: (n: number) => string;
    readonly removeN: (title: string) => string;
    readonly voucher: string;
    readonly usual: string;
    readonly add: string;
    readonly addFirst: string;
    readonly edit: string;
    readonly remove: string;
    readonly save: string;
    readonly cancel: string;
    readonly failed: string;
    /** Saving placements on a campaign that has ended. */
    readonly ended: string;
    readonly ownLink: string;
    readonly total: string;
    readonly removeWarning: (names: readonly string[]) => string;
    readonly qrTitle: (name: string) => string;
    readonly qrGives: string;
    /** The picker of the outlet a placement stands at, and its choice of none. */
    readonly outlet: string;
    readonly noOutlet: string;
    /** The picker of the outlet the campaign's own QR stands at, and what the choice does. */
    readonly ownOutlet: string;
    readonly outletHint: string;
    readonly columns: { readonly placement: string; readonly tag: string; readonly voucher: string; readonly signUps: string; readonly given: string; readonly used: string; readonly rate: string; readonly qr: string };
    readonly invalid: { readonly name: string; readonly tag: string };
    readonly refused: Readonly<Record<'source in use' | 'source listed twice' | 'offer not in campaign' | 'unknown outlet', string>>;
  };
  readonly campaignQr: {
    readonly lead: string;
    readonly label: (link: string) => string;
    readonly copy: string;
    readonly copied: string;
    readonly copyFailed: string;
    readonly print: string;
    readonly saveSvg: string;
    readonly savePng: string;
    readonly back: string;
  };
  /** A campaign's own page: its figures, how its vouchers split, and each voucher's. */
  readonly campaign: {
    readonly crumb: string;
    readonly summary: (kind: string, vouchers: number, dates: string, given: number, used: number, count: (value: number) => string, top: string | null) => Words;
    readonly dates: (from: string, until: string | null) => string;
    readonly exportCsv: string;
    readonly addVoucher: string;
    readonly given: string;
    readonly givenNote: (heldBack: string, opened: string) => string;
    readonly used: string;
    readonly usedNote: (rate: string) => string;
    readonly valueGiven: string;
    readonly valueUsed: string;
    readonly valueNote: string;
    readonly timeToUse: string;
    /** Under the median time to use; with none used (`median` false), says so instead. */
    readonly timeNote: (cancelled: string, expired: string, median: boolean) => string;
    readonly noneUsed: string;
    readonly minutes: (minutes: string) => string;
    readonly hours: (hours: string) => string;
    readonly within: (time: string) => string;
    readonly beyond: string;
    readonly range: (from: string, to: string) => string;
    readonly totalOf: (vouchers: number, count: (value: number) => string) => string;
    readonly days: (days: string) => string;
    readonly split: string;
    readonly splitGiven: string;
    readonly splitUsed: string;
    readonly splitEmpty: string;
    readonly vouchersTitle: string;
    readonly columns: { readonly voucher: string; readonly cards: string; readonly chance: string; readonly given: string; readonly left: string; readonly used: string; readonly rate: string; readonly valueUsed: string };
    /** In the left column, for a voucher issued without a limit. */
    readonly noLimit: string;
    /** A voucher's chance in a campaign that gives one at random: its weight of the sum, and as a share. */
    readonly chance: (weight: string, total: string, percent: string) => string;
    readonly total: string;
    readonly csvName: (name: string) => string;
    /** How the campaign's vouchers were taken, by the medium of the link: QR, link, print, station, and a plain link that said none. */
    readonly byMedium: string;
    readonly byMediumEmpty: string;
    /** In how they came: vouchers taken by a link that said no medium. */
    readonly plainLink: string;
    readonly qr: string;
    readonly qrTitle: (voucher: string) => string;
    /** What a voucher's own QR gives: that voucher alone, of the campaign's `vouchers`. */
    readonly qrGives: (vouchers: number) => string;
    readonly campaignQr: string;
    /** What the campaign's QR gives: all its vouchers, or one at random (then no voucher has a QR of its own). */
    /** What the campaign's QR gives: all its vouchers, or one at random by weight. */
    readonly campaignQrGives: (vouchers: number, randomOne: boolean) => string;
  };
  /** How a link was reached, as utm_medium says. */
  readonly mediums: Readonly<Record<'qr' | 'link' | 'print' | 'station', string>>;
  /** The voucher catalogue: every offer, and a new one. */
  readonly catalogue: {
    readonly title: string;
    /** The sentence under the title: vouchers in the catalogue, the archived ones (counted in when `shown`, else said to be left out), and how many of the listed vouchers were given and used. */
    readonly summary: (offers: number, archived: number, shown: boolean, given: number, used: number, count: (value: number) => string) => Words;
    /** The tick that lists the archived vouchers too, with how many there are. */
    readonly showArchived: (archived: number, count: Count) => string;
    /** Every voucher is archived and the archived ones are not shown. */
    readonly allArchived: string;
    readonly newVoucher: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly none: string;
    readonly columns: { readonly voucher: string; readonly given: string; readonly used: string; readonly status: string };
    readonly active: string;
    readonly archived: string;
    readonly revision: (revision: number) => string;
    readonly name: string;
    readonly nameHint: string;
    readonly partOf: string;
    readonly campaign: string;
    readonly campaignPick: string;
    readonly noCampaigns: string;
    readonly severalTake: string;
    readonly makeQr: string;
    readonly makeQrHint: string;
    readonly save: string;
    readonly saving: string;
    readonly saved: (name: string) => string;
    readonly savedIn: (name: string, campaign: string) => string;
    readonly qrTitle: (name: string) => string;
    readonly failed: string;
    readonly refused: (campaign: string, reason: string) => string;
    readonly invalidName: string;
    readonly invalidDays: string;
    /** Editing a voucher: publishing its next revision. */
    readonly edit: (name: string) => string;
    readonly editTitle: string;
    readonly editLead: (revision: number) => string;
    readonly editTermsKept: string;
    readonly termsCount: (lines: number) => string;
    /** The edit sheet's choice: whether the unused vouchers already given follow the new terms (ticked) or only new pick-ups get them. */
    readonly editGiven: string;
    readonly editGivenHint: string;
    /** The edit sheet's picture: shown on every voucher of the offer, those already given too. */
    readonly picture: string;
    readonly pictureHint: string;
    readonly picturePick: string;
    readonly pictureChange: string;
    readonly pictureRemove: string;
    readonly pictureUploading: string;
    readonly pictureTooBig: string;
    readonly pictureWrongType: string;
    readonly pictureFailed: string;
    readonly editSave: string;
    readonly editSaved: (name: string, revision: number) => string;
    /** After a save that moved the vouchers given: how many follow the new terms, and how many kept theirs because their new last day had passed. */
    readonly editSavedGiven: (moved: number, pastLastDay: number, personalised: number) => string;
  };
  readonly voucher: {
    readonly off: string;
    /** An amount off as the voucher's title says it, in this language's order: "RM10 off", "Diskaun RM10", "立减 RM10". */
    readonly amountOff: (amount: string) => string;
    readonly offUpTo: (cap: string) => string;
    readonly free: string;
    /** A weight in grams, as a voucher's value shows it: "100 g". */
    readonly grams: (grams: number) => string;
    readonly everyDay: string;
    readonly anyTime: string;
    readonly day: Readonly<Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', string>>;
    readonly from: (date: string) => string;
    readonly until: (date: string) => string;
    readonly noEnd: string;
    readonly goodFor: (days: number) => string;
    readonly foodOnly: string;
    readonly minSpend: (amount: string) => string;
    readonly minGrams: (grams: number) => string;
    readonly conditions: string;
    readonly onePerBill: string;
    readonly onlyAt: (outlets: readonly string[]) => string;
    readonly brandOnly: (brands: readonly string[]) => string;
    /** A voucher good for one order type only says which; one good for both says nothing. */
    readonly orderTypeOnly: Readonly<Record<OrderType, string>>;
    readonly status: Readonly<Record<'usable' | 'redeemed' | 'revoked' | 'lapsed', string>>;
  };
  /** The Withdraw voucher an owner or an operations manager has on a usable voucher card of Find a member (`revoke voucher`): why, a plain-words confirm, and why it could not be withdrawn. */
  readonly revokeVoucher: {
    readonly button: string;
    readonly why: string;
    readonly reasons: Readonly<Record<RevokeReason, string>>;
    readonly pickReason: string;
    readonly ask: string;
    readonly yes: string;
    readonly busy: string;
    readonly keep: string;
    /** The voucher was used before the owner withdrew it, on this date. */
    readonly used: (date: string) => string;
    readonly revoked: string;
    readonly lapsed: string;
    readonly notFound: string;
    readonly notAllowed: string;
    readonly failed: string;
  };
  /** The sign-up settings page of an owner or an operations manager (routes.signUpSettings): the daily code budget, `maxCodesPerDay` of crm settings. */
  readonly signUpSettings: {
    readonly title: string;
    readonly lead: string;
    readonly limit: string;
    /** Today's count: every code tried, delivered or not (code-budget `codes`), since the market's midnight. */
    readonly usedToday: string;
    readonly usedTodayNote: (midnight: string) => string;
    readonly change: string;
    readonly field: string;
    /** The range, and what one code is on the channel the group sends codes on. */
    readonly hint: (least: string, most: string, channel: MarketingChannel) => string;
    readonly save: string;
    readonly saving: string;
    readonly saved: (limit: number, count: Count) => string;
    readonly empty: string;
    readonly outOfRange: (least: string, most: string) => string;
    readonly loadFailed: string;
    readonly failed: string;
    readonly ownerOnly: string;
  };
}

/** The company behind the group, as the privacy notice names it (organisation `name group`, `registration`). */
export interface Registration {
  readonly legalName: string;
  readonly number: string;
  readonly address: string;
}

/** A controller's name at the start of a sentence: "the business" when none is set. */
const capitalised = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);

const en: CrmStrings = {
  join: {
    brandSub: 'Members',
    title: 'Become a KM Member! 🔥',
    tabTitle: (name) => (name === null ? 'Join as a member' : `Join ${name} members`),
    lead: 'Sign up with your phone number and get your vouchers.',
    cashbackTitle: 'Get your cashback',
    cashbackLead: "Sign up or log in with your phone number to add this order's cashback to your account.",
    phoneLabel: 'Phone number',
    phoneHint: (example) => (example === null ? 'Pick your country, then type your mobile number.' : `Pick your country, then type your mobile number, like\u00a0${example}.`),
    phoneInvalid: (example) => (example === null ? 'Enter a mobile number of the country picked.' : `Enter a mobile number, like ${example}.`),
    sendCode: 'Send code',
    sending: 'Sending code',
    tooManyCodes: (seconds) => {
      if (seconds === null) return 'Too many codes for this number. Try again in a few minutes.';
      const wait = waitOf(seconds);
      const said = wait.hours === undefined ? `${String(wait.minutes)} minute${wait.minutes === 1 ? '' : 's'}` : `${String(wait.hours)} hour${wait.hours === 1 ? '' : 's'}`;
      return `Too many codes for this number. Try again in ${said}.`;
    },
    codeBudgetSpent: 'Sign-up codes are paused for today. Please ask the staff, or try again tomorrow.',
    voucherGone: 'The voucher of this QR is no longer given. Ask the staff for the current QR.',
    codeTitle: 'Check your phone',
    codeSentTo: (phone) => `We sent a 6-digit code by SMS to ${phone}.`,
    changeNumber: 'Change number',
    codeLabel: '6-digit code',
    codeInvalid: 'Enter the 6-digit code from the SMS.',
    codeWrong: (triesLeft) => (triesLeft > 0 ? `That code is not right. ${String(triesLeft)} ${triesLeft === 1 ? 'try' : 'tries'} left.` : 'That code is not right.'),
    verify: 'Continue',
    verifying: 'Checking code',
    codeNotVerified: 'Enter the code we sent first.',
    detailsTitle: 'Almost there',
    detailsLead: (phone) => `Your number ${phone} is checked. Tell us about you to join.`,
    resend: 'Send a new code',
    resendIn: (seconds) => `Send a new code in ${String(seconds)} s`,
    resent: 'A new code has been sent. The previous code is no longer valid.',
    notDelivered: 'We could not send the code. Please try again.',
    codeExpired: 'This code has expired. Please request a new code.',
    tooManyAttempts: 'Too many wrong codes for this number today. Please speak to a manager at the outlet to unlock it, or try again tomorrow.',
    noCodeSent: "Haven't received the code? If it does not arrive, please request a new code.",
    startAgain: 'Start again',
    challengeGone: 'This sign-up has been completed or has timed out. Please start again.',
    noticeOutdated: 'This page has been updated. Reload it to see the latest privacy notice.',
    reload: 'Reload page',
    detailsHeading: 'About you',
    nameLabel: 'Name',
    nameRequired: 'Enter your name.',
    genderLabel: 'Gender',
    genders: { female: 'Female', male: 'Male' },
    genderRequired: 'Choose one.',
    year: 'Year',
    birthdayLabel: 'Birthday',
    inviteLabel: 'Invite code',
    inviteHint: 'If a member gave you their code.',
    inviteInvalid: 'An invite code is 8 letters and digits, like 7KQ2M9XA.',
    inviteUnknown: 'No member has this code. Check it, or leave it empty.',
    day: 'Day',
    month: 'Month',
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    birthdayIncomplete: 'Choose the day, month and year you were born.',
    birthdayNoSuchDate: 'That month does not have that day.',
    controllerUnknown: 'the business',
    noticeHeading: 'Privacy notice',
    notice: (controller) => [
      `${capitalised(controller)} collects the details you give us, such as your mobile number, name and birthday.`,
      'We keep your data secure and only share it with our service providers.',
      `You can ask ${controller} to see, correct or delete your data at any time.`,
    ],
    noticeFull: 'Read the full privacy notice',
    marketingHeading: 'Offers and news',
    marketingLead: (controller) => `Choose how ${controller} may send you offers. You can change this later.`,
    marketingWhatsApp: 'Offers on WhatsApp',
    marketingSms: 'Offers by SMS',
    marketingAnswers: { yes: 'Yes', no: 'No' },
    marketingRequired: 'Choose yes or no.',
    agreement: 'By joining you confirm you have read the privacy notice.',
    submit: 'Join',
    submitting: 'Joining',
    erasedTitle: 'This number cannot join again',
    erasedBody: 'This number was a member before, and its details have since been erased. The welcome voucher is one per phone number, so this number cannot get it again.',
    linkInvalidTitle: 'This link is not valid',
    linkInvalidBody: 'Ask the outlet for a new one.',
    linkInvalid: 'This link is not valid. Ask the outlet for a new one.',
  },
  cashbackTerms: {
    title: 'Cashback terms',
    updatedOn: (date) => `Last updated ${date}`,
    none: 'There are no cashback terms yet.',
    failed: 'We could not load the cashback terms. Please try again.',
  },
  privacy: {
    title: 'Privacy notice',
    lead: (controller, registration) => `${capitalised(controller)}${registration === null ? '' : ` (${registration.legalName}, registration no.\u00a0${registration.number})`} gives you this notice under Malaysia's Personal Data Protection Act 2010. It says what we collect when you join as a member, why, and what you can do about it.`,
    sections: (controller, registration) => [
      {
        heading: 'What we collect',
        paragraphs: [
          'When you join: your mobile number, name, gender, and birthday with the year. We check your number with a one-time code sent to it by SMS.',
          'We also record the language of the page you joined on, the link or QR code you joined through, any invite code you typed, and your answer on offers by WhatsApp and by SMS.',
          'As you use your membership: the vouchers you get and use, each visit when staff find you at the counter, with the outlet and the time, and the friends who join with your invite link.',
          'We do not ask for your email, IC number, address or religion, and we collect no sensitive personal data, such as your health or your political or religious beliefs.',
        ],
      },
      {
        heading: 'Why we use it',
        paragraphs: [
          'To run your membership: to sign you in, give you your vouchers, check them at the counter, and make sure each mobile number gets the welcome voucher once.',
          'To understand our members as a whole, by age and gender, so we can plan our menu, our outlets and our offers.',
          'To choose offers that suit you, such as a birthday treat or an offer for regular visitors, from your visits and vouchers.',
          'To send you offers on WhatsApp or by SMS, only on the channels you said yes to, in the language you joined in.',
          'To keep the records the law asks of us, and to find and stop the misuse of vouchers.',
        ],
      },
      {
        heading: 'Who we share it with',
        paragraphs: [
          'We do not sell your data. We share it only with the companies that run the service for us, under contract, and each gets only what it needs: the provider of our membership system; Google Cloud, which hosts it in Singapore, so your data is stored outside Malaysia; the SMS provider that sends your one-time codes and SMS offers; and WhatsApp (Meta), only if you said yes to offers on WhatsApp.',
          'We give your data to the authorities only when the law requires it.',
        ],
      },
      {
        heading: 'How long we keep it',
        paragraphs: [
          'We keep your details while you are a member. When you ask us to delete them, we delete your mobile number, name, gender and birthday. We keep only a one-way code made from your number, which cannot be turned back into it, so the same number cannot get the welcome voucher again.',
          'Your visit and voucher history stays, linked to no name and no number, so we can count how our offers did. The log of each request made to our system holds no personal details and is deleted after 3 years.',
        ],
      },
      {
        heading: 'Your choices and rights',
        paragraphs: [
          'Every question on the form must be answered to join, except the invite code. If you leave one empty, you cannot join.',
          `Offers on WhatsApp and by SMS are your choice, each on its own, and saying no does not stop you joining. To stop either at any time, tell the staff at any outlet${registration === null ? '' : ' or write to us'}.`,
          `You can ask ${controller} to see your data, to correct it, to give you a copy of it, or to delete it, and you can withdraw your consent at any time. ${registration === null ? 'Ask the staff at any outlet' : 'Write to us at the address below'}; we answer within 21 days. Withdrawing your consent to keep your data ends your membership.`,
          'You can also complain to the Personal Data Protection Department (JPDP).',
        ],
      },
      {
        heading: 'How to reach us',
        paragraphs: [
          ...(registration === null ? [`Ask the staff at any outlet of ${controller}.`] : [`${registration.legalName} (registration no.\u00a0${registration.number})`, registration.address]),
          'We may update this notice; the version you agreed to is recorded when you join. This notice is in English, Malay and Chinese; if they differ, the English version prevails. Last updated 29 October 2026.',
        ],
      },
    ],
  },
  members: {
    title: 'Members',
    codesPaused: (budget) => `Today's limit of sign-up codes (${budget}) is used up. New sign-up codes are paused until tomorrow, or until you raise the limit.`,
    codesNearing: (used, budget) => `${used} of today's ${budget} sign-up codes are used. At the limit, new sign-up codes pause until tomorrow.`,
    codesNotDelivered: (failed, tried) => `${failed} of today's ${tried} login codes could not be sent. Customers can ask for a new code straight away. If this number keeps rising, the SMS service may be down.`,
    undelivered: {
      open: 'See which sign-ups',
      title: 'Codes not delivered today',
      lead: 'Each sign-up whose code could not be sent today, with its latest failed attempt. Phone numbers are partly hidden.',
      columns: { phone: 'Phone', time: 'Time', reason: 'Why', source: 'Source', since: 'Since then' },
      reasons: {
        'gateway down': 'SMS service down',
        'number rejected': 'Number refused by the SMS service',
        'channel not configured': 'SMS sending not set up',
        'timed out': 'SMS service did not answer',
        'no phone on record': 'No phone number on record',
      },
      since: { joined: 'Joined', gotCode: 'Got a code later', noCode: 'No code since' },
      noPhone: 'No longer kept',
      more: (count) => `and ${count} more`,
    },
    refresh: 'Refresh',
    refreshing: 'Refreshing',
    totalMembers: 'Total members',
    bySource: 'By source',
    byDate: 'By date joined',
    funnel: 'Sign-ups',
    funnelStarted: 'Asked for a code',
    funnelSent: 'Code sent',
    funnelJoined: 'Joined',
    funnelNotDelivered: 'Code not delivered',
    funnelWrongCodes: 'Wrong codes typed',
    noMembers: 'No members yet. They appear here as soon as someone joins.',
    noData: 'Nothing yet',
    columns: { member: 'Member', phone: 'Phone', source: 'Source', joined: 'Date joined', whatsApp: 'WhatsApp', sms: 'SMS', visits: 'Visits', lastVisit: 'Last visit', since: 'Since last visit', mostVisited: 'Most visited', gender: 'Gender', age: 'Age' },
    never: 'Never',
    noValue: '-',
    sinceDays: (days, count) => (days <= 0 ? 'Today' : days === 1 ? '1 day' : `${count(days)} days`),
    unknownOutlet: 'Unknown outlet',
    revealing: 'Loading',
    revealFailed: 'Could not load',
    summary: (total, week, count) => [{ figure: count(total) }, total === 1 ? ' member, ' : ' members, ', { figure: count(week) }, ' joined in the last 7 days.'],
    kpiWeek: 'Joined, last 7 days',
    kpiWeekNote: (from) => `Since ${from}`,
    kpiConversion: 'Sign-up conversion',
    kpiConversionNote: (joined, asked) => `${joined} joined of ${asked} who asked for a code`,
    kpiConsent: 'Agree to offers',
    kpiConsentNote: (shown) => `WhatsApp or SMS, of ${shown} shown`,
    search: 'Search name, phone or member no.',
    sourceFilter: 'Source',
    allSources: 'All sources',
    filters: {
      label: 'Filters',
      clear: 'Clear filters',
      done: (shown) => `Show ${shown}`,
      medium: 'Came by',
      allMediums: 'Any way',
      noMedium: 'No tag',
      country: 'Country',
      allCountries: 'All countries',
      gender: 'Gender',
      allGenders: 'All genders',
      age: 'Age',
      allAges: 'All ages',
      band: (from, to) => (from === 0 && to !== null ? `Under ${String(to + 1)}` : to === null ? `${String(from)} and over` : `${String(from)} to ${String(to)}`),
      birthMonth: 'Birthday month',
      allMonths: 'Any month',
      joinedFrom: 'Joined from',
      joinedUntil: 'Joined until',
      lastVisit: 'Last visit',
      lastOutlet: 'Last outlet',
      spend: 'Accumulated spend',
      soonLead: 'Needs kiosk bills',
    },
    export: {
      label: 'Export to Excel',
      busy: 'Exporting',
      failed: 'Could not export the members. Try again.',
      fileName: (date) => `Members ${date}`,
      birthdayNoYear: (day, month) => `${String(day)} ${month}`,
      columns: { memberNumber: 'Member no.', name: 'Name', phone: 'Phone', gender: 'Gender', yearOfBirth: 'Year of birth', birthday: 'Birthday', country: 'Country', level: 'Membership level', cashback: (symbol) => `Cashback (${symbol})`, source: 'Source', medium: 'Came by', utmCampaign: 'UTM campaign', recruitmentStore: 'Recruitment store', joined: 'Joined', whatsApp: 'Offers by WhatsApp', sms: 'Offers by SMS', vouchers: 'Vouchers', used: 'Used', visits: 'Visits', lastVisit: 'Last visit', lastOutlet: 'Last outlet', daysSince: 'Days since last visit', mostVisited: 'Most visited outlet' },
    },
    showing: (shown, loaded) => `${shown} of ${loaded} shown`,
    noMatch: 'No member shown matches. Change the search, or show more members.',
    open: (name) => `Open ${name}`,
    erasedOn: (date) => `Erased on ${date}`,
    withdrawnOn: (date) => `Withdrawn on ${date}`,
    withdraw: {
      button: (channel) => `Withdraw offers by ${channel}`,
      ask: (channel, name) => `Stop offers by ${channel} to ${name ?? 'this member'}? No more offers will go to ${name ?? 'them'} by ${channel}. This cannot be undone: offers by ${channel} cannot be turned on again for this member.`,
      yes: (channel) => `Stop offers by ${channel}`,
      keep: 'Keep',
      busy: 'Stopping',
      stopped: (channel, name) => `Offers by ${channel} are stopped for ${name ?? 'this member'}.`,
      already: (channel) => `Offers by ${channel} were already stopped for this member.`,
      erased: 'This member was erased, so no offers go to them.',
      notFound: 'This member could not be found. Search for them again.',
      notAllowed: "Only an owner or an operations manager can stop a member's offers.",
      failed: 'Could not stop the offers. Try again.',
    },
    showPhone: (name) => `Show the full phone of ${name}`,
    hidePhone: (name) => `Hide the full phone of ${name}`,
    phoneFailed: 'Could not show. Try again.',
    sheet: {
      profile: 'Profile',
      memberNumber: 'Member no.',
      phone: 'Phone',
      gender: 'Gender',
      yearOfBirth: 'Year of birth',
      country: 'Country',
      medium: 'Came by',
      campaign: 'UTM campaign',
      name: 'Name',
      source: 'Source',
      joined: 'Joined',
      offers: 'Offers by',
      yes: 'Yes',
      no: 'No',
      vouchers: 'Vouchers',
      vouchersCount: (given, used) => `${String(given)} held · ${String(used)} used`,
      vouchersLoading: 'Loading the vouchers',
      vouchersFailed: 'Could not load the vouchers.',
      noVouchers: 'No vouchers yet.',
      points: 'Points',
      pointsLead: 'Points earned on each visit, and the balance to spend.',
      tier: 'Tier',
      tierLead: 'The member\'s level and what it unlocks.',
      visits: 'Visits',
      visitsCount: (visits, count) => (visits === 1 ? '1 visit' : `${count(visits)} visits`),
      lastVisit: 'Last visit',
      mostVisited: 'Most visited',
      noVisits: 'No visits yet. A visit is the member QR scanned at a cashier station.',
    },
    noName: 'Not given',
    erased: 'Erased',
    showMore: 'Show more',
    loading: 'Loading',
    loadFailed: 'Could not load the members.',
    retry: 'Try again',
    shareTitle: 'Sign-up link',
    shareLead: 'Make the link for a poster, a QR code or a campaign. Everyone who joins through it is listed with its source tag.',
    shareTagLabel: 'Source tag',
    shareTagHint: 'Where the link goes, like hoarding or poster-a.',
    shareTagInvalid: 'Use lowercase letters, digits and dashes, up to 40, like poster-a.',
    shareEmpty: 'Type a source tag to get its link.',
    shareCopy: 'Copy link',
    shareCopied: 'Copied',
    shareCopyFailed: 'Could not copy. The link is selected: copy it yourself.',
    shareQrLabel: (link) => `QR code for ${link}`,
    shareQrHint: 'Scan with a phone camera to open the link.',
  },
  channels: {
    whatsApp: 'WhatsApp',
    sms: 'SMS',
  },
  member: {
    title: 'Your membership',
    welcomeJoined: (name) => (name === null ? "Welcome, you're a member" : `Welcome to ${name} members`),
    welcomeBack: 'Welcome back',
    qrTitle: 'Your member QR',
    qrLabel: 'Your member QR code',
    qrScan: { open: 'Show my member code bigger', hint: 'Tap the code to make it bigger', title: 'Your member code', brightness: 'Turn your screen brightness up, then hold the code still under the scanner.' },
    vouchersTitle: 'My vouchers',
    loading: 'Loading your vouchers',
    loadFailed: 'Could not load your vouchers.',
    noVouchers: 'No vouchers right now.',
    endedTitle: (count) => `Used and ended (${String(count)})`,
    entered: 'The voucher from the QR you scanned is now yours.',
    cardLimit: 'You already claimed as many cards of this campaign as one member can. This card stays unused.',
    campaignTaken: 'You already got a reward for this campaign.',
    cashback: {
      added: (amount, tier) => `${amount} cashback added to your account.${tier === null ? '' : ` ${tier} rate.`}`,
      none: 'Your order was added to your account. It earned no cashback.',
      yours: "This order's cashback is already in your account.",
      test: 'This was a test order, so it adds no cashback.',
      expired: (hours) => `This cashback has expired. Add it within ${String(hours)} hours of paying.`,
      refused: {
        'not a member': 'Log in again to add this cashback.',
        'member erased': 'This account was deleted, so it cannot take cashback.',
        'unknown reward code': "This QR doesn't hold any cashback.",
        'already collected': 'This cashback was already added to another account.',
      },
    },
    enterRateLimited: 'Too many tries just now. Please wait a minute and scan again.',
    enterRefused: {
      'not a member': 'This phone is not signed in to a membership.',
      'member erased': 'This membership was deleted.',
      'offer not in campaign': 'The voucher of this QR is no longer given.',
      'already entered': 'You already have the voucher from this QR.',
      'campaign not open': 'The voucher from this QR is not available right now.',
      'campaign ended': 'The voucher from this QR has ended.',
      'campaign full': 'The vouchers from this QR have all been given out.',
      'over budget': 'The vouchers from this QR have all been given out.',
      'draw used': 'This QR was already used.',
      'card used': 'This card was already used.',
      'card void': 'This card is no longer valid.',
    },
    drawRefused: {
      'not a member': 'This phone is not signed in to a membership.',
      'member erased': 'This membership was deleted.',
      'already entered': 'You already got your reward from this draw. One reward per person.',
      'draw used': 'This QR was already used. Press the button again for a new one.',
      'card used': 'This card was already used.',
      'card void': 'This card is no longer valid.',
      'campaign not open': 'The draw is not on right now.',
      'campaign ended': 'This draw has ended.',
      'campaign full': 'All the rewards of this draw have been given out.',
      'over budget': 'All the rewards of this draw have been given out.',
    },
    withheld: {
      'campaign not open': 'The voucher from the QR you scanned is not available right now.',
      'campaign ended': 'The voucher from the QR you scanned has ended.',
      'campaign full': 'The vouchers from the QR you scanned have all been given out.',
      'over budget': 'The vouchers from the QR you scanned have all been given out.',
      'already entered': 'You already got your reward from this draw. One reward per person.',
      'draw used': 'This QR was already used, so it gave no reward. Press the button again for a new one.',
      'card used': 'This card was already used, so it gave no reward.',
      'card void': 'This card is no longer valid, so it gave no reward.',
    },
    inviteTitle: 'Invite a friend',
    inviteCodeLabel: 'Your invite code',
    inviteLead: (rewardsYou) => `Share your link, or tell friends your code to type as they join.${rewardsYou ? ' Rewards for your invites show up in your vouchers.' : ''}`,
    inviteCount: (joined, rewards) => `${String(joined)} ${joined === 1 ? 'friend' : 'friends'} joined${rewards === null ? '' : ` · ${String(rewards)} ${rewards === 1 ? 'reward' : 'rewards'}`}`,
    inviteWhatsApp: 'Share on WhatsApp',
    inviteCopy: 'Copy my link',
    inviteCopyCode: 'Copy my code',
    inviteCodeCopied: 'Code copied',
    inviteMessage: (link, code, name) => `${name === null ? 'Join as a member' : `Join ${name} members`} with my link: ${link}\n\nOr type my invite code ${code} as you join.`,
    notYou: 'Not you?',
    signOut: 'Sign out of this phone',
    replaced: 'Your member QR moved to another phone. Sign in again to use it here.',
    signInTitle: 'Become a KM Member! 🔥',
    signInLead: 'Sign in with your phone number to see your member QR and your vouchers.',
    signIn: 'Sign in',
    signingIn: 'Signing in',
    notMemberTitle: 'This number is not a member yet',
    notMemberBody: 'Join with it to get your vouchers.',
    joinNow: 'Join now',
    standingTitle: 'My tier and cashback',
    tierLabel: 'Tier',
    tiersTitle: 'Member tiers',
    tiersLead: 'The more you spend in a year, the more cashback you get back on every visit.',
    tierFree: 'Free when you join',
    tierReach: (amount) => `Spend ${amount} in a year`,
    tierYou: 'You',
    tierRateLabel: 'cashback',
    tiersHowTitle: 'How it works',
    tiersHow: ['"A year" means your last 365 days of spending.', 'Reach the amount and you move up right away.', 'Cashback goes into your wallet to use on your next visit.'],
    tiersExample: (meal, tier, cashback) => `Example: a ${meal} meal at ${tier} gives ${cashback} cashback.`,
    greeting: { morning: 'Good morning,', afternoon: 'Good afternoon,', evening: 'Good evening,' },
    inviteHeadline: 'Good food is better with friends',
    inviteArtHeadline: 'Bring your Kaki, Share KM together! 🔥',
    inviteBlurb: (name, { to, trigger }) => {
      const when = trigger === 'on sign-up' ? 'when they join' : 'when they use their first voucher';
      const reward = to === 'both' ? 'You both get a reward.' : to === 'invitee' ? `Your friend gets a reward ${when}.` : `You get a reward when a friend ${trigger === 'on sign-up' ? 'joins' : 'uses their first voucher'}.`;
      return `Invite friends to join ${name ?? 'us'}. ${reward}`;
    },
    cashbackLabel: 'Cashback',
    cashbackInfoLabel: 'How cashback works',
    cashbackTermsTitle: 'Cashback',
    cashbackFullTerms: 'Read the full terms',
    memberNumber: 'Member no.',
    referralCode: 'Referral code',
    cardRow: 'My membership card',
    cardRowSub: 'Your member QR, larger for the counter',
    cardLarge: 'Your member QR code, large',
    vouchersRowSub: (usable) => (usable === 1 ? '1 to use' : `${String(usable)} to use`),
    storeRow: 'Rewards store',
    storeRowSub: 'Spend points on rewards',
    ready: (count, format) => `${format(count)} ready`,
    fromReferral: 'Thanks for inviting a friend',
    fromReferred: 'For joining with a friend\'s invite',
    termsUpdated: (date) => `Terms updated ${date}`,
    voucherReference: (reference) => `Ref. ${reference}`,
    more: 'More for members',
  },
  lookup: {
    title: 'Find a member',
    phoneLabel: 'Phone or member number',
    phoneHint: ({ example, abroadExample }) => `A phone like ${example} or ${abroadExample}, or a member number like 100023`,
    phoneInvalid: ({ example, abroadExample }) => `Enter a phone number, like ${example} or ${abroadExample}, or a member number, like 100023.`,
    phoneOnlyLabel: 'Phone number',
    phoneOnlyHint: ({ example, abroadExample }) => `A phone like ${example} or ${abroadExample}`,
    phoneOnlyInvalid: ({ example, abroadExample }) => `Enter a phone number, like ${example} or ${abroadExample}.`,
    numberByPhone: 'Find a member by their phone here. At the counter, scan their member QR.',
    find: 'Find',
    finding: 'Finding',
    notFound: 'No member has this number.',
    erased: 'This member was erased.',
    joined: (date, source) => `Joined ${date} through ${source}`,
    memberNumber: (number) => `Member no. ${number}`,
    noName: 'No name given',
    vouchers: 'Vouchers',
    noVouchers: 'No vouchers yet.',
    clear: 'Clear',
    failed: 'Could not find the member. Try again.',
  },
  unlock: {
    open: 'Unlock a phone',
    title: 'Unlock a phone',
    lead: 'A customer who typed too many wrong codes, or asked for too many, gets no new sign-up code for a while, or until tomorrow. Unlock their number so they can ask for a new code now. The unlock is recorded under your name.',
    phoneLabel: 'Phone number',
    phoneInvalid: ({ example, abroadExample }) => `Enter a phone number, like ${example} or ${abroadExample}.`,
    submit: 'Unlock',
    busy: 'Unlocking',
    done: (phone, time) => `${phone} is unlocked. They can ask for a new code now. Recorded under your name at ${time}.`,
    notLocked: 'This number is not locked. It can ask for a code now.',
    failed: 'Could not unlock the number. Try again.',
  },
  redeem: {
    title: 'Redeem',
    outletLabel: 'Outlet',
    outletPick: 'Pick the outlet',
    outletMissing: 'Pick the outlet this device is at.',
    noOutlets: 'This group has no outlets yet. A manager adds them first.',
    setupTitle: 'Set up this cashier station',
    setupLead: 'Choose the outlet this device is at, once. Staff then only scan and redeem here, and every redemption records this outlet.',
    stationName: 'Station name',
    stationNameHint: 'Like Front cashier.',
    stationNameMissing: 'Name this station, like Front cashier.',
    setupSubmit: 'Use this device here',
    settingUp: 'Setting up',
    setupCancel: 'Cancel',
    setupFailed: 'Could not set up this device. Try again.',
    setupMoved: 'This station is already set up at another outlet. Pick that outlet, or set up a new station.',
    stationAt: (outlet, station) => `${outlet} · ${station}`,
    change: 'Change',
    stationGone: 'This device is no longer a cashier station. Set it up again.',
    scanTitle: 'Scan the member QR',
    scanLead: 'The member opens their member page and shows the QR.',
    startCamera: 'Scan with camera',
    stopCamera: 'Stop camera',
    cameraUnavailable: 'The camera is not available. Use the scanner, or allow the camera for this page.',
    passLabel: 'Member QR',
    passHint: 'A QR scanner types it here.',
    find: 'Find member',
    finding: 'Finding member',
    unknownPass: 'This is not a member QR, or it moved to another phone. Ask the member to open their member page again.',
    memberTitle: (who) => `Member: ${who}`,
    noName: 'no name given',
    noVouchers: 'This member has no vouchers to use.',
    choose: 'Voucher to use',
    redeem: (foodOnly) => (foodOnly === null ? 'Redeem' : foodOnly ? 'Redeem · food only, one per bill' : 'Redeem · one per bill'),
    redeeming: 'Redeeming',
    redeemed: 'Redeemed',
    redeemedAt: (outlet, time) => `At ${outlet}, ${time}`,
    nextCustomer: 'Next customer',
    askManager: 'This device is not a cashier station yet. A manager signs in here once to set it up for its outlet.',
    loadFailed: 'Could not load the outlets.',
    refused: {
      'scan the member QR again': 'Scan the member QR again: the scan is more than 15 minutes old, or was made at another station.',
      'one voucher per visit': 'This visit already used a voucher. One voucher per visit.',
      "not this member's voucher": 'This voucher belongs to another member.',
      'already redeemed': 'This voucher was already used.',
      revoked: 'This voucher was withdrawn.',
      'not valid yet': 'This voucher cannot be used yet.',
      expired: 'This voucher has ended.',
      'outside its days and hours': 'This voucher cannot be used now. See its days and hours.',
      'another outlet': 'This voucher is for another outlet. See where it can be used.',
      'another brand': 'This voucher is for another brand\'s outlets.',
    },
  },
  campaigns: {
    title: 'Campaigns',
    summary: (open, ended, shown, given, used, count) => [
      { figure: count(open) },
      open === 1 ? ' campaign open' : ' campaigns open',
      ...(ended > 0 && shown ? [' and ', { figure: count(ended) }, ' ended'] : []),
      ', ',
      { figure: count(given) },
      ' vouchers given, ',
      { figure: count(used) },
      ' used.',
      ...(ended > 0 && !shown ? [' ', { figure: count(ended) }, ' ended not shown.'] : []),
    ],
    showEnded: (ended, count) => `Show ended (${count(ended)})`,
    allEnded: 'Every campaign has ended. Tick Show ended to see them.',
    details: 'Details',
    live: (count, format) => `${format(count)} live`,
    newCampaign: 'New campaign',
    loading: 'Loading',
    loadFailed: 'Could not load the campaigns.',
    retry: 'Try again',
    none: 'No campaigns yet.',
    noOnJoin: 'New members get no voucher: no open campaign gives one on joining.',
    managersOnly: 'Campaigns and their results are for managers.',
    makeOnJoin: 'Make a joining voucher',
    open: 'Open',
    ended: 'Ended',
    starts: (date) => `Starts ${date}`,
    kind: { 'on join': 'On joining', 'by link': 'Event QR', 'by draw': 'Voucher station draw', 'by card': 'Printed cards', referral: 'Invite a friend', 'to audience': 'To an audience', 'by game': 'Bowl weight game' },
    gives: (vouchers, rule) => (vouchers.length === 1 ? (vouchers[0] ?? '') : rule === 'random one' ? `one at random of ${vouchers.join(', ')}` : vouchers.join(' + ')),
    givesPerCard: (vouchers) => (vouchers.length === 1 ? (vouchers[0] ?? '') : `one per card: ${vouchers.join(', ')}`),
    drawn: (pressed, claimed, count) => `${count(pressed)} ${pressed === 1 ? 'press' : 'presses'} at the station, ${count(claimed)} claimed.`,
    station: 'Voucher station',
    taken: 'taken',
    and: ', ',
    used: (rate) => `used, ${rate} of those taken.`,
    valueUsed: 'of face value used.',
    given: (given, count) => `Given: ${given.map((one) => `${count(one.count)} × ${one.what}`).join(', ')}`,
    usedSplit: (used, count) => `Used: ${used.map((one) => `${count(one.count)} × ${one.what}`).join(', ')}`,
    turnedAway: (count) => `${String(count)} turned away: full, over budget or closed`,
    cardsTurnedAway: (count) => `${String(count)} turned away with a used or void card`,
    lift: (treated, holdout) => `Came back: ${treated} with the voucher, ${holdout} held out`,
    showQr: 'QR and link',
    cards: 'Cards and results',
    end: 'End',
    endConfirm: 'End now',
    ending: 'Ending',
    keep: 'Keep open',
    endFailed: 'Could not end the campaign. Try again.',
  },
  eventQr: {
    title: 'New campaign',
    lead: {
      'by link': 'Everyone who scans its QR joins or signs in, and gets its voucher once.',
      'by draw': 'A voucher station at the outlet shows a new QR at each press: whoever scans it joins or signs in and gets what the draw gave, one reward per person.',
      'by card': 'Print cards to hand out by hand, at random if you like. Each card has its own QR code that works once: whoever scans it joins or signs in and gets the voucher of its range.',
      'on join': 'Everyone who joins gets its voucher, unless they join through another campaign\'s QR.',
      referral: 'Members share their link or code. A friend who joins with it is linked to them, and the invite pays this voucher when and to whom you choose.',
      'by game': 'Players of the bowl weight game win these vouchers by how close their guess is. Set which voucher each closeness wins on the game\'s settings page.',
    },
    name: 'Name',
    nameHint: 'Members see it on the voucher, like Opening week at TRX.',
    gives: 'How members get it',
    givesBy: { 'by link': 'Scan an event QR', 'by draw': 'Press at a voucher station', 'by card': 'Printed cards', 'on join': 'Everyone who joins', referral: 'Invite a friend', 'by game': 'The bowl weight game' },
    rewardN: (n) => `Voucher ${String(n)}`,
    addReward: 'Add another voucher',
    remove: 'Remove',
    removeReward: (title) => `Remove ${title}`,
    rule: 'Each member gets',
    rules: { all: 'Every voucher', 'random one': 'One at random, by weight' },
    ruleHint: 'Every voucher: each person gets all of them. One at random: each scan gives one, and a voucher of weight 3 comes up three times as often as one of weight 1. To hand cards out at random by hand, choose Printed cards above.',
    weight: 'Weight',
    weightHint: (chance) => (chance === null ? 'Its chance is its weight out of all the weights.' : `Its chance: ${chance}.`),
    quantity: 'How many to issue',
    quantityHint: 'Once this many are given, the campaign stops giving this voucher. Leave it empty for no limit.',
    benefit: 'Voucher',
    benefitKind: 'What it gives',
    benefits: (currency) => ({ 'amount off': `${currency} off`, 'percent off': '% off', 'free item': 'Free item', 'free grams': 'Free grams' }),
    amount: (currency) => `Amount off (${currency})`,
    percent: 'Percent off',
    percentCap: (currency) => `Up to (${currency})`,
    item: 'Item given free',
    grams: 'Grams given free',
    days: 'Days it can be used',
    validDays: 'Good for (days)',
    validDaysHint: 'Counted from the day the member takes it, or from its first day if that is later.',
    foodOnly: 'Food only, not drinks',
    orderTypes: 'Orders the voucher works on',
    orderTypesHint: 'Tick dine in, takeaway or both. The voucher works only on the orders you tick.',
    onePerMember: 'One voucher per member, whichever QR',
    more: 'More terms',
    hours: 'Hours it can be used',
    hoursFrom: 'Usable from',
    hoursUntil: 'Usable until',
    minSpend: (currency) => `Minimum spend (${currency})`,
    minGrams: 'Minimum order (grams)',
    startsOn: 'First day it can be used',
    startsOnHint: 'Members can hold it before then, like from the hoarding to the opening.',
    outlets: 'Outlets it can be used at',
    outletsHint: 'Leave all unticked for every outlet.',
    brands: 'Brands it is for',
    brandsHint: 'Used at that brand\'s outlets, with its terms. Leave all unticked for every brand.',
    giveFrom: 'Give from',
    giveUntil: 'Give until',
    cap: 'Most vouchers to give',
    capHint: 'Scans after that are told it is full.',
    budget: (currency) => `Budget (${currency})`,
    budgetHint: 'The most face value to give, counted as vouchers are taken.',
    source: 'Link name',
    sourceHint: 'Members who join through the QR are listed with it.',
    alsoOn: 'Also for people who join through',
    alsoOnHint: 'Everyone who signs up on the poster or the page gets it. Untick a way you want to give only its own voucher.',
    routes: { 'event QR': 'An event QR', draw: 'A voucher station draw', 'printed card': 'A printed card', referral: 'A friend\'s invite' },
    referralWhen: 'Pays when',
    referralWhenBy: { 'on sign-up': 'The friend joins', 'on first redemption': 'The friend uses a first voucher' },
    referralTo: 'Who gets it',
    referralToBy: { both: 'Both', inviter: 'The member who invited', invitee: 'The friend' },
    perInviter: 'Most rewards per member',
    perInviterHint: 'Invites past this still link friends, but give the member nothing more.',
    cardCount: 'Cards',
    cardLabel: 'Label',
    cardLabelHint: 'Like the machine or flavour.',
    serials: 'Card numbers',
    serialsPreview: (total, first, last, count) => `${count(total)} cards, ${first} to ${last}`,
    prefix: 'Starts with',
    prefixHint: 'Like KM-TRX-',
    digits: 'Digits',
    firstSerial: 'First number',
    perMember: 'Cards one member can claim',
    perMemberHint: 'Leave empty for no limit.',
    optional: 'optional',
    submit: { 'by link': 'Make the QR', 'by draw': 'Make the draw', 'by card': 'Make the cards', 'on join': 'Start giving', referral: 'Start the invites', 'by game': 'Make the game campaign' },
    submitting: { 'by link': 'Making the QR', 'by draw': 'Making the draw', 'by card': 'Making the cards', 'on join': 'Starting', referral: 'Starting the invites', 'by game': 'Making the game campaign' },
    cancel: 'Cancel',
    invalid: {
      name: 'Give the campaign a name.',
      amount: (currency) => `Enter the amount off in ${currency}, like 5 or 2.50.`,
      percent: 'Enter a percent from 1 to 100.',
      item: 'Name the free item.',
      grams: 'Enter the free grams, like 100.',
      days: 'Pick at least one day.',
      validDays: 'Enter how many days, like 7.',
      hours: 'Give both times, the second after the first.',
      whole: 'Enter a number above zero.',
      until: 'The last day to give is before the first.',
      source: 'Use lowercase letters, digits and dashes, up to 40.',
      cards: 'Enter how many cards, like 250.',
      perInviter: 'Enter a number from 1 to 100.',
      tooMany: (max, count) => `One print run makes at most ${count(max)} cards.`,
      prefix: 'Use capitals, digits and dashes, like KM-TRX-.',
      digits: 'Enter 1 to 8 digits.',
      moreDigits: 'The last card number needs more digits.',
      first: 'Enter the first card number, like 1.',
      weight: (max) => `Enter a whole number from 1 to ${String(max)}.`,
      quantity: (max, count) => `Enter a whole number from 1 to ${count(max)}, or leave it empty.`,
      orderTypes: 'Tick dine in, takeaway or both.',
    },
    refused: {
      'source in use': 'Another campaign already uses this link name. Change it under More terms.',
      'ends before it starts': 'The last day to give is before the first.',
      'referral campaign open': 'Another invite campaign is open. End it first: one runs at a time.',
    },
    failed: { 'by link': 'Could not make the QR. Try again.', 'by draw': 'Could not make the draw. Try again.', 'by card': 'Could not make the cards. Try again.', 'on join': 'Could not start giving. Try again.', referral: 'Could not start the invites. Try again.', 'by game': 'Could not make the game campaign. Try again.' },
    alreadySaved: 'This was saved before your change. Close the form and find it in the list, then edit it there.',
  },
  voucherStation: {
    title: 'Get your voucher',
    brandSub: 'Vouchers',
    pressTitle: 'Get your voucher',
    pressLead: 'Press the button, then scan the QR with your phone camera.',
    press: 'Press for your voucher',
    drawing: 'Drawing',
    scanTitle: 'Scan with your phone',
    scanLead: 'Open your camera and point it at the code. It works once, for one person.',
    qrLabel: 'Your voucher QR code',
    left: (seconds) => `This code goes away in ${String(seconds)} s`,
    done: 'Done',
    askStaffTitle: 'Please ask staff',
    offline: 'This machine cannot reach the system right now. A staff member can help you.',
    closed: 'There are no vouchers from this machine right now. A staff member can help you.',
    tryAgain: 'Try again',
    unsetTitle: 'This device is not a voucher station yet',
    unsetLead: 'A manager signs in here to set it up for a draw.',
    signIn: 'Sign in to set up',
    signInAsManager: 'Sign in as a manager',
    setupTitle: 'Set up this voucher station',
    setupLead: 'Choose where this device stands and the draw it gives. You are signed out after, and the device runs on its own.',
    campaign: 'Draw',
    campaignPick: 'Pick the draw',
    campaignMissing: 'Pick the draw this station gives.',
    noDraws: 'No draw is open. Make one on the campaigns page first.',
    name: 'Station name',
    nameHint: 'Like Entrance.',
    nameMissing: 'Name this station, like Entrance.',
    setupSubmit: 'Make this a voucher station',
    setupFailed: 'Could not set up this device. Try again.',
  },
  stationLink: {
    lead: 'Open this link on the device at the outlet, signed in as a manager: it becomes a voucher station of this draw, with one button for customers.',
  },
  defaultTerms: {
    open: 'Default terms',
    title: 'Default terms for new vouchers',
    lead: 'A new voucher starts with these terms, and you can change them for that voucher. Saving here only fills in new vouchers: it never changes a voucher already made.',
    leadBrands: "A new voucher starts with these terms: a brand's own for a voucher of that brand, else the ones for every brand. You can change them for each voucher. Saving here only fills in new vouchers: it never changes a voucher already made.",
    scope: 'Defaults for',
    everyBrand: 'Every brand',
    label: 'Default terms',
    save: 'Save the defaults',
    saving: 'Saving',
    saved: 'Saved. New vouchers start with these terms.',
    loadFailed: 'Could not load the default terms.',
    failed: 'Could not save the defaults. Try again.',
  },
  terms: {
    legend: 'Terms and conditions',
    hintNew: 'Members read these with this voucher. They start as your default terms; change them for this voucher as you like.',
    hintEdit: 'Members read these with this voucher.',
    line: (n) => `Term ${String(n)}`,
    remove: (n) => `Remove term ${String(n)}`,
    add: 'Add a term',
  },
  printRuns: {
    lead: 'Each card has its own QR code that works once. Send the printer the file, or print the sheet here.',
    leadNone: 'Each card has its own QR code that works once.',
    loading: 'Loading',
    loadFailed: 'Could not load the cards.',
    none: 'No cards made yet.',
    serials: (first, last) => (first === last ? first : `${first} to ${last}`),
    made: (date) => `Made ${date}`,
    cards: 'Cards',
    reward: 'Voucher',
    scanned: 'Scanned',
    claimed: 'Claimed',
    used: 'Used',
    voided: 'Void',
    download: 'Download for the printer',
    cashCodesOnce: 'Cash voucher cards. Their codes were given once, when the run was made, and cannot be downloaded again. If the file is lost, void these cards and make a new run.',
    cashHeldNow: (cards, count) => (cards === 1 ? '1 card is on a kiosk order right now.' : `${count} cards are on kiosk orders right now.`),
    cashUsedAgain: (cards, count) => (cards === 1 ? '1 card was used on a second order. This happens when a kiosk loses its connection while a customer pays. Both orders got the discount.' : `${count} times a card was used on a second order. This happens when a kiosk loses its connection while a customer pays. Each order got the discount.`),
    cash: {
      open: 'New cash voucher cards',
      title: 'New cash voucher cards',
      page: 'Each card has its own QR code that works once. The file for the printer is given once, when the cards are made.',
      phone: 'Make cash voucher cards from a computer: the codes file is given once, and a phone may lose or sync it.',
      lead: 'The card is the voucher. Anyone holding it scans it at the kiosk, with no sign-up. Each card works once and gives no change. The cards stay cash voucher cards: the kind cannot be changed after they are made.',
      noFixed: 'This campaign has no voucher of a fixed amount, like RM50 off. Only such a voucher can go on cash voucher cards.',
      voucher: 'Voucher on the cards',
      count: 'How many cards',
      prefixHint: 'The start, like KM-CV-, and the number are printed on each card. They are not secret.',
      firstDay: 'First day the cards work',
      firstDayHint: 'Leave empty to start today.',
      lastDay: 'Last day the cards work',
      lastDayHint: 'The cards are refused from the next day.',
      orderTypes: 'Orders the cards work on',
      orderTypesHint: 'Tick dine in, takeaway or both. A card scanned on the other kind of order is refused. The days and this choice cannot be changed after the cards are made.',
      orderType: { 'dine in': 'Dine in', takeaway: 'Takeaway' },
      where: (types) => (types.length > 1 ? 'Dine in and takeaway' : types[0] === 'takeaway' ? 'Takeaway only' : 'Dine in only'),
      terms: (where, lastDay) => `${where}, until ${lastDay}.`,
      check: 'Check before you make them',
      stat: { cards: 'Cards', each: 'Each worth', total: 'Total face value', first: 'First day', last: 'Last day', where: 'For', none: '-' },
      onceLead: 'The card codes are given once.',
      once: 'After you make the cards you download one file for the printer. We do not keep the codes, so the file cannot be downloaded again. If you lose it before printing, void the cards and make new ones.',
      submit: (cards, count) => (cards === null ? 'Make the cards' : cards === 1 ? 'Make 1 card' : `Make ${count(cards)} cards`),
      submitting: 'Making the cards',
      cancel: 'Cancel',
      ended: 'This campaign has ended, so no cards can be made for it.',
      failed: 'Could not make the cards. Try again.',
      invalid: {
        voucher: 'Choose a voucher of a fixed amount, like RM50 off.',
        count: 'Enter how many cards, like 500.',
        taken: (first, last) => `Cards ${first} to ${last} are made already. Start from another number.`,
        dayPassed: 'That day has passed. Choose today or a later day.',
        lastDay: 'Choose the last day the cards work.',
        lastBeforeFirst: 'The last day is before the first day. Choose a later day.',
        orderTypes: 'Tick dine in, takeaway or both.',
      },
      given: {
        title: 'Download the file for the printer now',
        lead: 'This file is the only copy of the card codes. Treat it like cash: send it to the printer privately and delete it after printing.',
        about: (cards, serials, lastDay, where) => `${cards} cards made, ${serials}. They work until ${lastDay}. ${where}.`,
        download: (file) => `Download ${file}`,
        lines: (cards) => `A ZIP file: a QR picture for each of the ${cards} cards, named by its number with the number printed under it, and codes.csv, with one line per card: its number, the text of its QR code, its last day.`,
        making: 'Making the file',
        failed: 'Could not make the file. Press Download again.',
        sample: 'A line of codes.csv reads like this, with the card\'s own code in place of the Xs:',
        notLink: 'The QR code on a card carries qr_text exactly as written. It is not a link: a phone camera opens nothing.',
        saved: 'I saved the file and checked it opens',
        done: 'Done',
        leave: 'If you leave this page without the file, the codes are gone. Void the cards and make new ones.',
        leaveAsk: 'Leave without the file? Its codes are given once: once you leave, they are gone, and the cards must be voided.',
      },
      files: {
        pick: 'Make QR files from the codes file',
        hint: 'Have the codes file of these cards? Pick it to make their QR files again, one picture per card. They are made on this computer: the file is not sent to us or anywhere else.',
        making: 'Making the QR files',
        made: (files, voided, file, count) => `${files === 1 ? '1 QR file' : `${count(files)} QR files`} made, in ${file}.${voided === 0 ? '' : voided === 1 ? ' 1 voided card was left out.' : ` ${count(voided)} voided cards were left out.`}`,
        phone: 'Make QR files from a computer: the codes file is like cash, and a phone may lose or sync it.',
        failed: 'Could not make the QR files. Try again.',
        problem: (problem) =>
          problem.kind === 'size'
            ? 'This file is far too large to be a codes file. Pick the file downloaded when these cards were made. Nothing was made.'
            : problem.kind === 'header'
              ? 'This is not the codes file of cash voucher cards: its first line should read serial,qr_text,last_day. Pick the file downloaded when these cards were made. Nothing was made.'
              : problem.kind === 'count'
                ? `This file has ${String(problem.found)} cards and these cards are ${String(problem.expected)}. Pick the codes file of these cards. Nothing was made.`
                : `Line ${String(problem.line)} of the file ${{ shape: 'should hold a card number, the text of its QR code and a last day, with commas between', serial: 'has a card number that is not one of these cards', code: 'does not hold the text of a card\'s QR code', duplicate: 'repeats a card number or a code from a line above', 'last day': 'has another last day than these cards' }[problem.why]}. Nothing was made.`,
      },
      lost: {
        title: 'The cards were made, but their codes did not reach this page',
        body: 'The codes are given once and cannot be sent again. Void these cards and make new ones. Do the same whenever the file of codes was not saved whole, for example when the disk was full.',
        void: (cards, count) => (cards === 1 ? 'Void this card' : `Void these ${count(cards)} cards`),
        later: 'Not now',
        askManager: 'Ask a manager to void these cards.',
      },
    },
    linksTo: (host) => `The cards' QR codes open ${host}.`,
    notPublic: (host) => `The cards' QR codes would open ${host}, which customers' phones cannot reach. Download for the printer from the public address.`,
    csvHeader: ['serial', 'code', 'link', 'voucher', 'label'],
    sheet: 'Print QR sheet',
    void: 'Void lost cards',
    voidLead: 'A voided card is refused when scanned. Cards already claimed keep their voucher.',
    firstSerial: 'From card',
    lastSerial: 'To card',
    voidSubmit: (cards, count) => (cards === null ? 'Void' : cards === 1 ? 'Void 1 card' : `Void ${count(cards)} cards`),
    voiding: 'Voiding',
    keep: 'Cancel',
    invalidSerial: 'Enter the card numbers, like 0021, the second after the first.',
    outside: 'Those cards are not all in this print run.',
    voidFailed: 'Could not void the cards. Try again.',
    qrLabel: (serial) => `QR code of card ${serial}`,
    back: 'Back to campaigns',
  },
  placements: {
    title: 'Placements',
    lead: 'Where this campaign is shown. Each one gets its own QR, and people who join by it show its tag as their Source. A tag is small letters, numbers and dashes.',
    name: 'Name',
    tag: 'Tag',
    placementN: (n) => `Placement ${String(n)}`,
    removeN: (title) => `Remove ${title}`,
    voucher: 'Voucher',
    usual: "Campaign's usual reward",
    add: 'Add a placement',
    addFirst: 'Add placements',
    edit: 'Edit placements',
    remove: 'Remove',
    save: 'Save placements',
    cancel: 'Cancel',
    failed: 'We could not save the placements. Please try again.',
    ended: 'This campaign has ended, so its placements can no longer be changed. Make a new campaign to use them again.',
    ownLink: "Campaign's own link",
    total: 'Total',
    removeWarning: (names) => `${names.join(', ')}: people already came by ${names.length === 1 ? 'this placement' : 'these placements'}. ${names.length === 1 ? 'Its printed QR' : 'Their printed QRs'} will stop giving the voucher.`,
    qrTitle: (name) => `QR for ${name}`,
    qrGives: 'Scanning it opens the sign-up page and counts under this placement.',
    outlet: 'Stands at',
    noOutlet: 'No outlet',
    ownOutlet: "Campaign's own QR stands at",
    outletHint: 'People who join by a QR count as recruited at its outlet.',
    columns: { placement: 'Placement', tag: 'Tag', voucher: 'Voucher', signUps: 'Sign-ups', given: 'Given', used: 'Used', rate: 'Use rate', qr: 'QR' },
    invalid: { name: 'Give this placement a name.', tag: 'Use small letters, numbers and dashes.' },
    refused: {
      'source in use': 'Another campaign already uses this tag. Pick another one.',
      'source listed twice': 'Two placements here share this tag. Give each its own.',
      'offer not in campaign': "This placement's voucher is not in this campaign. Pick one of its vouchers.",
      'unknown outlet': 'One of these outlets is not in your group. Pick another.',
    },
  },
  campaignQr: {
    lead: 'Print it or show it on a screen. Scanning it opens the sign-up page with this voucher.',
    label: (link) => `QR code for ${link}`,
    copy: 'Copy link',
    copied: 'Copied',
    copyFailed: 'Could not copy. The link is selected: copy it yourself.',
    print: 'Print',
    saveSvg: 'Save as SVG',
    savePng: 'Save as PNG',
    back: 'Back to campaigns',
  },
  campaign: {
    crumb: 'Campaigns',
    summary: (kind, vouchers, dates, given, used, count, top) => [`${kind} · `, { figure: count(vouchers) }, vouchers === 1 ? ' voucher · ' : ' vouchers · ', `${dates}. `, { figure: `${count(given)} given` }, ', ', { figure: `${count(used)} used` }, '.', ...(top === null ? [] : [` ${top} does most of the work.`])],
    dates: (from, until) => (until === null ? `from ${from}` : `${from} to ${until}`),
    exportCsv: 'Export CSV',
    addVoucher: 'Add a voucher',
    given: 'Given',
    givenNote: (heldBack, opened) => `${heldBack} held back · ${opened} opened`,
    used: 'Used',
    usedNote: (rate) => `${rate} of given`,
    valueGiven: 'Value given',
    valueUsed: 'Value used',
    valueNote: 'at face value',
    timeToUse: 'Time to use',
    timeNote: (cancelled, expired, median) => `${median ? 'median, at most' : 'None used yet'} · ${cancelled} withdrawn · ${expired} expired`,
    noneUsed: 'None',
    minutes: (minutes) => `${minutes} min`,
    hours: (hours) => `${hours} h`,
    within: (time) => time,
    beyond: '> 30 days',
    range: (from, to) => `${from} to ${to}`,
    totalOf: (vouchers, count) => `Total · ${count(vouchers)} ${vouchers === 1 ? 'voucher' : 'vouchers'}`,
    days: (days) => `${days} days`,
    split: 'How the vouchers split',
    splitGiven: 'Given',
    splitUsed: 'Used',
    splitEmpty: 'None yet.',
    vouchersTitle: 'Each voucher',
    columns: { voucher: 'Voucher', cards: 'Cards', chance: 'Chance', given: 'Given', left: 'Left', used: 'Used', rate: 'Use rate', valueUsed: 'Value used' },
    noLimit: 'No limit',
    chance: (weight, total, percent) => `${weight} of ${total}, ${percent}`,
    total: 'Total',
    csvName: (name) => `${name} results`,
    byMedium: 'How they came',
    byMediumEmpty: 'No voucher taken through a link yet.',
    plainLink: 'Plain link',
    qr: 'QR',
    qrTitle: (voucher) => `QR for ${voucher}`,
    qrGives: (vouchers) => (vouchers === 1 ? 'Scanning it opens the sign-up page and gives this voucher.' : "Scanning it opens the sign-up page and gives this voucher alone, not the campaign's other vouchers."),
    campaignQr: 'Campaign QR',
    campaignQrGives: (vouchers, randomOne) => (vouchers === 1 ? "Scanning it opens the sign-up page and gives the campaign's voucher." : randomOne ? `Scanning it opens the sign-up page and gives one of the campaign's ${String(vouchers)} vouchers at random, by their weights. Each voucher also has a QR of its own, in its row, that gives that voucher.` : `Scanning it opens the sign-up page and gives all ${String(vouchers)} of the campaign's vouchers. Each voucher also has a QR of its own, in its row.`),
  },
  mediums: { qr: 'QR code', link: 'Link', print: 'Printed card', station: 'Voucher station' },
  catalogue: {
    title: 'Vouchers',
    summary: (offers, archived, shown, given, used, count) => [
      { figure: count(offers) },
      offers === 1 ? ' voucher in the catalogue' : ' vouchers in the catalogue',
      ...(archived > 0 && shown ? [' and ', { figure: count(archived) }, ' archived'] : []),
      ', ',
      { figure: count(given) },
      ' given, ',
      { figure: count(used) },
      ' used.',
      ...(archived > 0 && !shown ? [' ', { figure: count(archived) }, ' archived not shown.'] : []),
    ],
    showArchived: (archived, count) => `Show archived (${count(archived)})`,
    allArchived: 'Every voucher is archived. Tick Show archived to see them.',
    newVoucher: 'New voucher',
    loading: 'Loading',
    loadFailed: 'Could not load the vouchers.',
    none: 'No vouchers yet. A new voucher goes into a campaign, or gets a QR of its own.',
    columns: { voucher: 'Voucher', given: 'Given', used: 'Used', status: 'Status' },
    active: 'In the catalogue',
    archived: 'Archived',
    revision: (revision) => `rev ${String(revision)}`,
    name: 'Name',
    nameHint: 'Members see it on the voucher, like Free 100 g bowl.',
    partOf: 'Part of a campaign',
    campaign: 'Campaign',
    campaignPick: 'Pick a campaign',
    noCampaigns: 'No open campaign takes another voucher.',
    severalTake: 'Event QR, voucher station, printed card and joining campaigns give several vouchers; an invite or audience campaign gives one only.',
    makeQr: 'Make a QR for it',
    makeQrHint: 'A campaign of its own: everyone who scans the QR gets this voucher once.',
    save: 'Save the voucher',
    saving: 'Saving',
    saved: (name) => `${name} is in the catalogue.`,
    savedIn: (name, campaign) => `${name} is in the catalogue, and ${campaign} gives it now.`,
    qrTitle: (name) => `The QR for ${name}`,
    failed: 'Could not save the voucher. Try again.',
    refused: (campaign, reason) => `The voucher is in the catalogue, but ${campaign} did not take it: ${reason}`,
    invalidName: 'Give the voucher a name.',
    invalidDays: 'Enter a whole number of days, like 30.',
    edit: (name) => `Edit ${name}`,
    editTitle: 'Edit voucher',
    editLead: (revision) => `Saving makes revision ${String(revision + 1)} of this voucher. The campaigns that give it give the new terms from then on.`,
    editTermsKept: 'Its days, hours and outlets stay as they are.',
    termsCount: (lines) => (lines === 0 ? 'No terms and conditions' : lines === 1 ? '1 term and condition' : `${String(lines)} terms and conditions`),
    editGiven: 'Also update vouchers already given out',
    editGivenHint: 'Unused vouchers members hold take the new terms, their days valid counted from the day each was given. Used, taken back and lapsed vouchers never change. Untick to give the new terms to new pick-ups only.',
    picture: 'Picture',
    pictureHint: 'A PNG or JPEG up to 2 MB, square works best. Every voucher of this offer shows it on the member page, those already given too. It saves at once, with no new revision.',
    picturePick: 'Add a picture',
    pictureChange: 'Change picture',
    pictureRemove: 'Remove',
    pictureUploading: 'Uploading',
    pictureTooBig: 'That picture is over 2 MB. Pick a smaller one.',
    pictureWrongType: 'Pick a PNG or JPEG picture.',
    pictureFailed: 'The picture could not be saved. Try again.',
    editSave: 'Save new revision',
    editSaved: (name, revision) => `${name} is now at revision ${String(revision)}.`,
    editSavedGiven: (moved, pastLastDay, personalised) => `${moved === 1 ? '1 voucher already given now holds' : `${String(moved)} vouchers already given now hold`} the new terms.${pastLastDay === 0 ? '' : ` ${String(pastLastDay)} kept their terms: under the new ones their last day has already passed.`}${personalised === 0 ? '' : ` ${String(personalised)} kept their terms: their benefit was chosen for the member.`}`,
  },
  voucher: {
    off: 'off',
    amountOff: (amount) => `${amount} off`,
    offUpTo: (cap) => `off, up to ${cap}`,
    free: 'Free',
    grams: (grams) => `${String(grams)}\u00a0g`,
    everyDay: 'Every day',
    anyTime: 'Any day, any time',
    day: { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' },
    from: (date) => `From ${date}`,
    until: (date) => `Until ${date}`,
    noEnd: 'No end date',
    goodFor: (days) => (days === 1 ? 'Good for 1 day' : `Good for ${String(days)} days`),
    foodOnly: 'Food only, not drinks',
    minSpend: (amount) => `Spend at least ${amount}`,
    minGrams: (grams) => `Order at least ${String(grams)}\u00a0g`,
    conditions: 'Terms and conditions',
    onePerBill: 'One voucher per bill',
    onlyAt: (outlets) => `At ${outlets.join(', ')} only`,
    brandOnly: (brands) => `At ${brands.join(', ')} outlets only`,
    orderTypeOnly: { 'dine in': 'Dine in only', takeaway: 'Takeaway only' },
    status: { usable: 'Ready to use', redeemed: 'Used', revoked: 'Withdrawn', lapsed: 'Ended unused' },
  },
  revokeVoucher: {
    button: 'Withdraw voucher',
    why: 'Why',
    reasons: { 'issued in error': 'Given by mistake', abuse: 'Misused', 'goodwill replaced': 'Replaced by another voucher' },
    pickReason: 'Pick why you are withdrawing it.',
    ask: 'Withdraw this voucher? The member can no longer use it. This cannot be undone.',
    yes: 'Withdraw it',
    busy: 'Withdrawing',
    keep: 'Keep',
    used: (date) => `This voucher was already used on ${date}, so it cannot be withdrawn.`,
    revoked: 'This voucher was already withdrawn.',
    lapsed: 'This voucher already ended unused, so it cannot be withdrawn.',
    notFound: 'This voucher could not be found. Find the member again.',
    notAllowed: 'Only an owner or an operations manager can withdraw a voucher.',
    failed: 'Could not withdraw the voucher. Try again.',
  },
  signUpSettings: {
    title: 'Sign-up settings',
    lead: 'How many sign-up codes the group sends in one day, across every phone. Past the limit, a new sign-up is refused until the next day, and Members says so.',
    limit: 'Daily limit',
    usedToday: 'Used today',
    usedTodayNote: (midnight) => `Every code tried counts, delivered or not. Starts again at ${midnight}.`,
    change: 'Change the daily limit',
    field: 'Sign-up codes a day',
    hint: (least, most, channel) => `From ${least} to ${most}. Each code is one ${channel === 'whatsapp' ? 'WhatsApp message' : 'SMS'}, so the limit caps what a day of codes can cost.`,
    save: 'Save limit',
    saving: 'Saving',
    saved: (limit, count) => `Saved. The group now sends at most ${count(limit)} sign-up ${limit === 1 ? 'code' : 'codes'} a day.`,
    empty: 'Enter how many sign-up codes the group may send in a day.',
    outOfRange: (least, most) => `Enter a whole number from ${least} to ${most}.`,
    loadFailed: 'Could not read the sign-up settings. Reload the page to try again.',
    failed: 'Could not save the limit. Please try again.',
    ownerOnly: 'Only an owner or an operations manager changes the daily limit.',
  },
};

const zh: CrmStrings = {
  join: {
    brandSub: '会员',
    title: '加入 KM 麻辣圈',
    tabTitle: (name) => (name === null ? '加入会员' : `加入 ${name} 会员`),
    lead: '请使用手机号码注册，领取您的优惠券。',
    cashbackTitle: '领取您的现金回馈',
    cashbackLead: '用手机号码注册或登录，把这笔订单的现金回馈存入您的账户。',
    phoneLabel: '手机号码',
    phoneHint: (example) => (example === null ? '请选择国家，再输入手机号码。' : `请选择国家，再输入手机号码，例如 ${example}。`),
    phoneInvalid: (example) => (example === null ? '请输入所选国家的手机号码。' : `请输入手机号码，例如 ${example}。`),
    sendCode: '发送验证码',
    sending: '发送中',
    tooManyCodes: (seconds) => {
      if (seconds === null) return '此号码请求的验证码过多，请几分钟后再试。';
      const wait = waitOf(seconds);
      return `此号码请求的验证码过多，请 ${wait.hours === undefined ? `${String(wait.minutes)} 分钟` : `${String(wait.hours)} 小时`}后再试。`;
    },
    codeBudgetSpent: '今日注册验证码已暂停发送。请联系店员，或明天再试。',
    voucherGone: '此二维码的优惠券已停止发放。请向店员索取最新的二维码。',
    codeTitle: '请查看您的短信',
    codeSentTo: (phone) => `6 位数验证码已通过短信发送至 ${phone}。`,
    changeNumber: '修改手机号码',
    codeLabel: '6 位数验证码',
    codeInvalid: '请输入短信中的 6 位数验证码。',
    codeWrong: (triesLeft) => (triesLeft > 0 ? `验证码不正确，还可尝试 ${String(triesLeft)} 次。` : '验证码不正确。'),
    verify: '继续',
    verifying: '正在验证',
    codeNotVerified: '请先输入我们发送的验证码。',
    detailsTitle: '最后一步',
    detailsLead: (phone) => `号码 ${phone} 已验证。请填写以下资料以完成注册。`,
    resend: '重新发送',
    resendIn: (seconds) => `${String(seconds)} 秒后可重新发送`,
    resent: '新验证码已发送，之前的验证码已失效。',
    notDelivered: '验证码发送失败，请重试。',
    codeExpired: '验证码已过期，请重新发送。',
    tooManyAttempts: '今天验证码输错次数过多，您的号码已锁定。请找店内经理帮您解锁，或明天再试。',
    noCodeSent: '尚未收到验证码？如仍未收到，请重新发送。',
    startAgain: '重新开始',
    challengeGone: '本次注册已完成或已超时，请重新开始。',
    noticeOutdated: '此页面已更新，请重新载入以查看最新的隐私声明。',
    reload: '重新载入',
    detailsHeading: '您的资料',
    nameLabel: '名字',
    nameRequired: '请输入您的名字。',
    genderLabel: '性别',
    genders: { female: '女', male: '男' },
    genderRequired: '请选择一项。',
    year: '年',
    birthdayLabel: '生日',
    inviteLabel: '邀请码',
    inviteHint: '如有会员给您邀请码，请在此填写。',
    inviteInvalid: '邀请码由 8 个英文字母和数字组成，例如 7KQ2M9XA。',
    inviteUnknown: '此邀请码不属于任何会员。请检查，或留空。',
    day: '日',
    month: '月',
    months: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
    monthsShort: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
    birthdayIncomplete: '请选择您出生的日、月和年份。',
    birthdayNoSuchDate: '该月份没有这一天。',
    controllerUnknown: '本商家',
    noticeHeading: '隐私声明',
    notice: (controller) => [
      `${controller} 会收集你提供给我们的资料，例如你的手机号码、名字和生日。`,
      '我们会妥善保护你的资料，只与我们的服务供应商分享。',
      `你可以随时要求 ${controller} 查看、更正或删除你的资料。`,
    ],
    noticeFull: '阅读完整的隐私声明',
    marketingHeading: '优惠与资讯',
    marketingLead: (controller) => `请选择 ${controller} 向您发送优惠的方式，之后可随时更改。`,
    marketingWhatsApp: 'WhatsApp 优惠通知',
    marketingSms: 'SMS 优惠通知',
    marketingAnswers: { yes: '接收', no: '不接收' },
    marketingRequired: '请选择接收或不接收。',
    agreement: '加入即表示您已阅读隐私声明。',
    submit: '加入',
    submitting: '正在加入',
    erasedTitle: '此号码无法再次加入',
    erasedBody: '此号码曾用于注册会员，相关资料已删除。每个手机号码限领一张迎新优惠券，此号码无法再次领取。',
    linkInvalidTitle: '此链接无效',
    linkInvalidBody: '请向店员索取新链接。',
    linkInvalid: '此链接无效，请向店员索取新链接。',
  },
  cashbackTerms: {
    title: '现金回馈条款',
    updatedOn: (date) => `最后更新：${date}`,
    none: '暂无现金回馈条款。',
    failed: '无法载入现金回馈条款，请再试一次。',
  },
  privacy: {
    title: '隐私声明',
    lead: (controller, registration) => `${controller}${registration === null ? '' : `（${registration.legalName}，注册编号\u00a0${registration.number}）`}根据马来西亚《2010年个人资料保护法令》向你发出本声明，说明你加入会员时我们收集什么、为什么收集，以及你可以怎么做。`,
    sections: (controller, registration) => [
      {
        heading: '我们收集什么',
        paragraphs: [
          '加入时：你的手机号码、名字、性别和生日（含年份）。我们会发送 SMS 一次性验证码到你的号码，以核实号码。',
          '我们也会记录你加入时页面所用的语言、你通过哪个链接或二维码加入、你输入的邀请码，以及你是否同意通过 WhatsApp 和 SMS 接收优惠。',
          '使用会员期间：你获得和使用的优惠券、每次店员在柜台找到你的到店记录（含分店和时间），以及通过你的邀请链接加入的朋友。',
          '我们不会询问你的电邮、身份证号码、地址或宗教，也不收集任何敏感个人资料，例如健康状况、政治或宗教信仰。',
        ],
      },
      {
        heading: '我们为什么使用',
        paragraphs: [
          '管理你的会员资格：让你登录、发给你优惠券、在柜台核对优惠券，并确保每个手机号码只能领取一次迎新优惠券。',
          '按年龄和性别了解会员的整体情况，以便规划菜单、分店和优惠。',
          '根据你的到店和优惠券记录，挑选适合你的优惠，例如生日优惠或常客优惠。',
          '只在你同意的渠道（WhatsApp 或 SMS）发送优惠给你，并使用你加入时的语言。',
          '保存法律要求的记录，并发现和防止优惠券被滥用。',
        ],
      },
      {
        heading: '我们与谁分享',
        paragraphs: [
          '我们绝不出售你的资料。我们只与根据合约为我们提供服务的公司分享，每家公司只获得它需要的资料：我们会员系统的供应商；Google Cloud，在新加坡托管系统，因此你的资料存放在马来西亚境外；发送一次性验证码和 SMS 优惠的 SMS 供应商；以及 WhatsApp（Meta），仅在你同意通过 WhatsApp 接收优惠时。',
          '只有在法律要求时，我们才会把你的资料交给有关当局。',
        ],
      },
      {
        heading: '我们保存多久',
        paragraphs: [
          '你是会员期间，我们会保存你的资料。你要求删除时，我们会删除你的手机号码、名字、性别和生日，只保留由你的号码生成的单向代码。这个代码无法还原成号码，只用来确保同一个号码不能再领取迎新优惠券。',
          '你的到店和优惠券记录会保留，但不再与任何名字或号码相连，用来统计优惠的成效。系统中每个请求的日志不含个人资料，3 年后删除。',
        ],
      },
      {
        heading: '你的选择和权利',
        paragraphs: [
          '除了邀请码，表格上每个问题都必须回答才能加入。如果留空，就无法加入。',
          `WhatsApp 和 SMS 优惠由你分别选择，选择不要也不影响加入。你可以随时告诉任何分店的店员${registration === null ? '' : '或写信给我们'}，停止接收任一渠道的优惠。`,
          `你可以要求 ${controller} 让你查看、更正、提供副本或删除你的资料，也可以随时撤回你的同意。${registration === null ? '请告诉任何分店的店员' : '请按以下地址联系我们'}，我们会在 21 天内回复。撤回保存资料的同意，即表示结束你的会员资格。`,
          '你也可以向个人资料保护局（JPDP）投诉。',
        ],
      },
      {
        heading: '如何联系我们',
        paragraphs: [
          ...(registration === null ? [`请联系 ${controller} 任何分店的店员。`] : [`${registration.legalName}（注册编号\u00a0${registration.number}）`, registration.address]),
          '我们可能会更新本声明；你加入时同意的版本会被记录下来。本声明有英文、马来文和中文版本；如有不同，以英文版本为准。最后更新：2026年10月29日。',
        ],
      },
    ],
  },
  members: {
    title: '会员',
    codesPaused: (budget) => `今日注册验证码的上限（${budget}）已用完。新的注册验证码将暂停至明天，或直到您提高上限。`,
    codesNearing: (used, budget) => `今日注册验证码已用 ${used} 条（上限 ${budget}）。达到上限后，新的注册验证码将暂停至明天。`,
    codesNotDelivered: (failed, tried) => `今日 ${tried} 条登录验证码中有 ${failed} 条未能发送。顾客可立即重新索取验证码。如此数字持续上升，短信服务可能已中断。`,
    undelivered: {
      open: '查看相关注册',
      title: '今日未送达的验证码',
      lead: '今日验证码未能发送的每个注册，及其最近一次失败记录。电话号码已部分隐藏。',
      columns: { phone: '电话', time: '时间', reason: '原因', source: '来源', since: '此后' },
      reasons: {
        'gateway down': '短信服务中断',
        'number rejected': '短信服务拒绝了此号码',
        'channel not configured': '短信发送尚未设置',
        'timed out': '短信服务无响应',
        'no phone on record': '没有记录电话号码',
      },
      since: { joined: '已加入', gotCode: '之后收到了验证码', noCode: '此后未收到验证码' },
      noPhone: '已不再保留',
      more: (count) => `还有 ${count} 个`,
    },
    refresh: '刷新',
    refreshing: '刷新中',
    totalMembers: '会员总数',
    bySource: '按来源',
    byDate: '按加入日期',
    funnel: '注册情况',
    funnelStarted: '索取验证码',
    funnelSent: '验证码已发送',
    funnelJoined: '已加入',
    funnelNotDelivered: '验证码未送达',
    funnelWrongCodes: '输错验证码',
    noMembers: '暂无会员。有人加入后会显示在这里。',
    noData: '暂无资料',
    columns: { member: '会员', phone: '电话', source: '来源', joined: '加入日期', whatsApp: 'WhatsApp', sms: 'SMS', visits: '到店次数', lastVisit: '最近到店', since: '距上次到店', mostVisited: '最常到店', gender: '性别', age: '年龄' },
    never: '从未',
    noValue: '-',
    sinceDays: (days, count) => (days <= 0 ? '今天' : `${count(days)} 天`),
    unknownOutlet: '未知门店',
    revealing: '载入中',
    revealFailed: '无法载入',
    summary: (total, week, count) => ['共 ', { figure: count(total) }, ' 位会员，最近 7 天加入 ', { figure: count(week) }, ' 位。'],
    kpiWeek: '最近 7 天加入',
    kpiWeekNote: (from) => `自 ${from} 起`,
    kpiConversion: '注册转化率',
    kpiConversionNote: (joined, asked) => `${asked} 位索取验证码，${joined} 位已加入`,
    kpiConsent: '同意接收优惠',
    kpiConsentNote: (shown) => `WhatsApp 或 SMS，共显示 ${shown} 位`,
    search: '搜索名字、电话或会员号',
    sourceFilter: '来源',
    allSources: '所有来源',
    filters: {
      label: '筛选',
      clear: '清除筛选',
      done: (shown) => `显示 ${shown} 位`,
      medium: '来源方式',
      allMediums: '所有方式',
      noMedium: '无标记',
      country: '国家',
      allCountries: '所有国家',
      gender: '性别',
      allGenders: '所有性别',
      age: '年龄',
      allAges: '所有年龄',
      band: (from, to) => (from === 0 && to !== null ? `${String(to + 1)} 岁以下` : to === null ? `${String(from)} 岁以上` : `${String(from)} 至 ${String(to)} 岁`),
      birthMonth: '生日月份',
      allMonths: '所有月份',
      joinedFrom: '加入日期从',
      joinedUntil: '加入日期至',
      lastVisit: '最近到店',
      lastOutlet: '最近门店',
      spend: '累计消费',
      soonLead: '需要自助点餐机的账单',
    },
    export: {
      label: '导出 Excel',
      busy: '导出中',
      failed: '无法导出会员。请再试一次。',
      fileName: (date) => `会员 ${date}`,
      birthdayNoYear: (day, month) => `${month}${String(day)}日`,
      columns: { memberNumber: '会员号', name: '名字', phone: '电话', gender: '性别', yearOfBirth: '出生年份', birthday: '生日', country: '国家', level: '会员等级', cashback: (symbol) => `现金回馈 (${symbol})`, source: '来源', medium: '来源方式', utmCampaign: 'UTM 活动', recruitmentStore: '招募门店', joined: '加入日期', whatsApp: 'WhatsApp 优惠', sms: 'SMS 优惠', vouchers: '优惠券', used: '已使用', visits: '到店次数', lastVisit: '最近到店', lastOutlet: '最近到店门店', daysSince: '距上次到店天数', mostVisited: '最常到店门店' },
    },
    showing: (shown, loaded) => `显示 ${shown} / ${loaded} 位`,
    noMatch: '没有符合的会员。请更改搜索，或显示更多会员。',
    open: (name) => `打开 ${name}`,
    erasedOn: (date) => `${date} 已删除`,
    withdrawnOn: (date) => `${date} 已撤回`,
    withdraw: {
      button: (channel) => `撤回${channel}优惠通知`,
      ask: (channel, name) => `停止通过${channel}向${name ?? '这位会员'}发送优惠？之后不会再通过${channel}发送优惠给${name ?? '这位会员'}。此操作无法撤销：这位会员的${channel}优惠通知无法再次开启。`,
      yes: (channel) => `停止${channel}优惠`,
      keep: '保留',
      busy: '正在停止',
      stopped: (channel, name) => `已停止通过${channel}向${name ?? '这位会员'}发送优惠。`,
      already: (channel) => `这位会员的${channel}优惠已经停止。`,
      erased: '这位会员已被删除，不会再收到任何优惠。',
      notFound: '找不到这位会员，请重新搜索。',
      notAllowed: '只有店主或营运经理可以停止会员的优惠。',
      failed: '无法停止优惠，请重试。',
    },
    showPhone: (name) => `显示 ${name} 的完整电话`,
    hidePhone: (name) => `隐藏 ${name} 的完整电话`,
    phoneFailed: '无法显示，请再试一次。',
    sheet: {
      profile: '个人资料',
      memberNumber: '会员号',
      phone: '电话',
      gender: '性别',
      yearOfBirth: '出生年份',
      country: '国家',
      medium: '来源方式',
      campaign: 'UTM 活动',
      name: '名字',
      source: '来源',
      joined: '加入日期',
      offers: '优惠通知',
      yes: '是',
      no: '否',
      vouchers: '优惠券',
      vouchersCount: (given, used) => `持有 ${String(given)} 张 · 已使用 ${String(used)} 张`,
      vouchersLoading: '正在载入优惠券',
      vouchersFailed: '无法载入优惠券。',
      noVouchers: '暂无优惠券。',
      points: '积分',
      pointsLead: '每次消费赚取的积分，以及可用余额。',
      tier: '等级',
      tierLead: '会员的等级和可享有的福利。',
      visits: '到店记录',
      visitsCount: (visits, count) => `${count(visits)} 次到店`,
      lastVisit: '最近到店',
      mostVisited: '最常到店',
      noVisits: '暂无到店记录。在收银站扫描会员二维码即算一次到店。',
    },
    noName: '未提供',
    erased: '已删除',
    showMore: '显示更多',
    loading: '载入中',
    loadFailed: '无法载入会员。',
    retry: '再试一次',
    shareTitle: '注册链接',
    shareLead: '为海报、二维码或活动制作链接。通过这个链接加入的会员都会带上它的来源标签。',
    shareTagLabel: '来源标签',
    shareTagHint: '链接用在哪里，例如 hoarding 或 poster-a。',
    shareTagInvalid: '只能使用小写英文字母、数字和横线，最多 40 个字符，例如 poster-a。',
    shareEmpty: '请输入来源标签以获取链接。',
    shareCopy: '复制链接',
    shareCopied: '已复制',
    shareCopyFailed: '无法复制。链接已选取，请手动复制。',
    shareQrLabel: (link) => `${link} 的二维码`,
    shareQrHint: '用手机相机扫描即可打开链接。',
  },
  channels: {
    whatsApp: 'WhatsApp',
    sms: 'SMS',
  },
  member: {
    title: '我的 KM 会员',
    welcomeJoined: (name) => (name === null ? '欢迎，您已成为会员' : `欢迎加入 ${name} 会员`),
    welcomeBack: '欢迎回来',
    qrTitle: '我的会员二维码',
    qrLabel: '我的会员二维码',
    qrScan: { open: '放大我的会员码', hint: '点一下二维码即可放大', title: '我的会员码', brightness: '请调高屏幕亮度，然后把二维码对准扫描器拿稳。' },
    vouchersTitle: '我的优惠券',
    loading: '正在载入优惠券',
    loadFailed: '抱歉，无法载入您的优惠券。',
    noVouchers: '暂无优惠券。',
    endedTitle: (count) => `已使用和已失效（${String(count)}）`,
    entered: '您已获得所扫描二维码的优惠券。',
    cardLimit: '您在此活动中领取的卡片已达会员上限。此卡仍未使用。',
    campaignTaken: '您已领取过此活动的奖励。',
    cashback: {
      added: (amount, tier) => `${amount} 现金回馈已存入您的账户。${tier === null ? '' : `按${tier}等级计算。`}`,
      none: '订单已记入您的账户，本单没有现金回馈。',
      yours: '这笔订单的现金回馈已在您的账户里。',
      test: '这是测试订单，不会增加现金回馈。',
      expired: (hours) => `这笔现金回馈已过期。请在付款后${String(hours)}小时内领取。`,
      refused: {
        'not a member': '请重新登录以领取这笔现金回馈。',
        'member erased': '此账户已删除，无法领取现金回馈。',
        'unknown reward code': '这个二维码没有可领取的现金回馈。',
        'already collected': '这笔现金回馈已存入另一个账户。',
      },
    },
    enterRateLimited: '尝试次数过多，请等待一分钟后再扫描。',
    enterRefused: {
      'not a member': '此手机尚未登录会员账号。',
      'member erased': '此会员账号已删除。',
      'offer not in campaign': '此二维码的优惠券已停止发放。',
      'already entered': '您已领取过此二维码的优惠券。',
      'campaign not open': '此二维码的优惠券目前无法领取。',
      'campaign ended': '此二维码的领券活动已结束。',
      'campaign full': '此二维码的优惠券已全部送完。',
      'over budget': '此二维码的优惠券已全部送完。',
      'draw used': '此二维码已被使用。',
      'card used': '此卡已被使用。',
      'card void': '此卡已失效。',
    },
    drawRefused: {
      'not a member': '此手机尚未登录会员账号。',
      'member erased': '此会员账号已删除。',
      'already entered': '您已领取过此次抽奖的奖励。每人限领一份。',
      'draw used': '此二维码已被使用。请再点击一次按钮获取新的二维码。',
      'card used': '此卡已被使用。',
      'card void': '此卡已失效。',
      'campaign not open': '抽奖目前未开放。',
      'campaign ended': '此次抽奖已结束。',
      'campaign full': '此次抽奖的奖励已全部送完。',
      'over budget': '此次抽奖的奖励已全部送完。',
    },
    withheld: {
      'campaign not open': '目前无法通过您扫描的二维码领取优惠券。',
      'campaign ended': '您扫描的二维码所对应的领券活动已结束。',
      'campaign full': '您扫描的二维码所对应的优惠券已全部发完。',
      'over budget': '您扫描的二维码所对应的优惠券已全部发完。',
      'already entered': '您已领取过此次抽奖的奖励。每人限领一份。',
      'draw used': '此二维码已使用，本次未发放奖励。请再次点击按钮获取新二维码。',
      'card used': '此卡已使用，本次未发放奖励。',
      'card void': '此卡已失效，本次未发放奖励。',
    },
    inviteTitle: '邀请朋友',
    inviteCodeLabel: '我的邀请码',
    inviteLead: (rewardsYou) => `请分享您的链接，或请朋友在注册时输入您的邀请码。${rewardsYou ? '邀请奖励将显示在您的优惠券列表中。' : ''}`,
    inviteCount: (joined, rewards) => `${String(joined)} 位朋友已加入${rewards === null ? '' : ` · 获得 ${String(rewards)} 个奖励`}`,
    inviteWhatsApp: '分享到 WhatsApp',
    inviteCopy: '复制链接',
    inviteCopyCode: '复制邀请码',
    inviteCodeCopied: '邀请码已复制',
    inviteMessage: (link, code, name) => `${name === null ? '欢迎通过我的链接加入会员' : `欢迎通过我的链接加入 ${name} 会员`}：${link}\n\n或在注册时输入我的邀请码 ${code}。`,
    notYou: '不是您的账号？',
    signOut: '在此手机退出登录',
    replaced: '您的会员二维码已转移到另一部手机。请重新登录以在此使用。',
    signInTitle: '加入 KM 麻辣圈',
    signInLead: '请使用手机号码登录，查看您的会员二维码和优惠券。',
    signIn: '登录',
    signingIn: '登录中',
    notMemberTitle: '此号码尚未注册',
    notMemberBody: '请使用此号码注册会员，领取您的优惠券。',
    joinNow: '立即加入',
    standingTitle: '我的等级和现金回馈',
    tierLabel: '等级',
    tiersTitle: '会员等级',
    tiersLead: '一年内消费越高，每次消费获得的现金回馈越多。',
    tierFree: '注册即免费享有',
    tierReach: (amount) => `一年内消费 ${amount}`,
    tierYou: '当前',
    tierRateLabel: '现金回馈',
    tiersHowTitle: '规则说明',
    tiersHow: ['“一年”指您过去 365 天的消费。', '消费达到指定金额，即可立即升级。', '现金回馈将存入您的钱包，下次消费时即可使用。'],
    tiersExample: (meal, tier, cashback) => `例如：${tier} 会员消费 ${meal}，可获得 ${cashback} 现金回馈。`,
    greeting: { morning: '早安，', afternoon: '午安，', evening: '晚上好，' },
    inviteHeadline: '美食与好友分享，更添滋味',
    // Draft: waits on the client's native check.
    inviteArtHeadline: '约上朋友，一起分享 KM',
    inviteBlurb: (name, { to, trigger }) => {
      const when = trigger === 'on sign-up' ? '朋友加入后' : '朋友使用第一张优惠券后';
      const reward = to === 'both' ? '您和朋友都可获得奖励。' : to === 'invitee' ? `${when}，朋友即可获得奖励。` : `${when}，您即可获得奖励。`;
      return `邀请朋友加入${name === null ? '我们' : ` ${name}`}，${reward}`;
    },
    cashbackLabel: '现金回馈',
    cashbackInfoLabel: '现金回馈说明',
    cashbackTermsTitle: '现金回馈',
    cashbackFullTerms: '阅读完整条款',
    memberNumber: '会员号',
    referralCode: '邀请码',
    cardRow: '我的会员卡',
    cardRowSub: '放大会员二维码，方便店员扫描',
    cardLarge: '我的会员二维码（大）',
    vouchersRowSub: (usable) => `${String(usable)} 张可使用`,
    storeRow: '积分兑换',
    storeRowSub: '用积分兑换奖励',
    ready: (count, format) => `${format(count)} 张可使用`,
    fromReferral: '感谢您邀请朋友',
    fromReferred: '通过朋友邀请加入的奖励',
    termsUpdated: (date) => `条款已于 ${date} 更新`,
    voucherReference: (reference) => `参考号 ${reference}`,
    more: 'KM 麻辣圈福利',
  },
  lookup: {
    title: '查找会员',
    phoneLabel: '手机号码或会员号',
    phoneHint: ({ example, abroadExample }) => `手机号码如 ${example} 或 ${abroadExample}，或会员号如 100023`,
    phoneInvalid: ({ example, abroadExample }) => `请输入电话号码，例如 ${example} 或 ${abroadExample}，或会员号，例如 100023。`,
    phoneOnlyLabel: '手机号码',
    phoneOnlyHint: ({ example, abroadExample }) => `手机号码如 ${example} 或 ${abroadExample}`,
    phoneOnlyInvalid: ({ example, abroadExample }) => `请输入电话号码，例如 ${example} 或 ${abroadExample}。`,
    numberByPhone: '请在此用手机号码查找会员。在收银站请扫描会员二维码。',
    find: '查找',
    finding: '查找中',
    notFound: '没有会员使用此号码。',
    erased: '此会员已被删除。',
    joined: (date, source) => `${date} 通过 ${source} 加入`,
    memberNumber: (number) => `会员号 ${number}`,
    noName: '未提供名字',
    vouchers: '优惠券',
    noVouchers: '还没有优惠券。',
    clear: '清除',
    failed: '找不到会员。请再试一次。',
  },
  unlock: {
    open: '解锁号码',
    title: '解锁号码',
    lead: '输错太多次验证码或索取太多次的顾客，会有一段时间（或到明天前）无法收到新的注册验证码。为他们的号码解锁，他们现在就可以索取新验证码。解锁会记录在您的名下。',
    phoneLabel: '手机号码',
    phoneInvalid: ({ example, abroadExample }) => `请输入电话号码，例如 ${example} 或 ${abroadExample}。`,
    submit: '解锁',
    busy: '解锁中',
    done: (phone, time) => `${phone} 已解锁，现在可以索取新验证码。已于 ${time} 记录在您的名下。`,
    notLocked: '这个号码没有被锁定，现在就可以索取验证码。',
    failed: '无法解锁这个号码。请再试一次。',
  },
  redeem: {
    title: '兑换',
    outletLabel: '门店',
    outletPick: '选择门店',
    outletMissing: '请选择此设备所在的门店。',
    noOutlets: '此集团还没有门店。请经理先添加。',
    setupTitle: '设置此收银站',
    setupLead: '请选择此设备所在的门店，只需设置一次。之后店员只需在此扫描和兑换，每次兑换都会记录此门店。',
    stationName: '收银站名称',
    stationNameHint: '例如“前台收银”。',
    stationNameMissing: '请为此收银站命名，例如“前台收银”。',
    setupSubmit: '在这里使用这部设备',
    settingUp: '设置中',
    setupCancel: '取消',
    setupFailed: '无法设置这部设备。请再试一次。',
    setupMoved: '这个站点已在另一家门店设置。请选择那家门店，或设置一个新站点。',
    stationAt: (outlet, station) => `${outlet} · ${station}`,
    change: '更改',
    stationGone: '此设备已不是收银站。请重新设置。',
    scanTitle: '扫描会员二维码',
    scanLead: '会员打开会员页面，出示二维码。',
    startCamera: '用相机扫描',
    stopCamera: '关闭相机',
    cameraUnavailable: '相机无法使用。请用扫描器，或允许这个页面使用相机。',
    passLabel: '会员二维码',
    passHint: '二维码扫描器会在这里输入。',
    find: '查找会员',
    finding: '正在查找会员',
    unknownPass: '这不是会员二维码，或已转到另一部手机。请会员重新打开会员页面。',
    memberTitle: (who) => `会员：${who}`,
    noName: '未提供名字',
    noVouchers: '这位会员没有可用的优惠券。',
    choose: '要使用的优惠券',
    redeem: (foodOnly) => (foodOnly === null ? '兑换' : foodOnly ? '兑换 · 只限食物，每单一张' : '兑换 · 每单一张'),
    redeeming: '兑换中',
    redeemed: '已兑换',
    redeemedAt: (outlet, time) => `${outlet}，${time}`,
    nextCustomer: '下一位顾客',
    askManager: '此设备还不是收银站。请店内经理在此登录一次，为门店完成设置。',
    loadFailed: '无法载入门店。',
    refused: {
      'scan the member QR again': '请重新扫描会员二维码：扫描已超过 15 分钟，或是在另一个收银站扫描的。',
      'one voucher per visit': '本次消费已使用优惠券。每次消费限用一张。',
      "not this member's voucher": '此优惠券属于另一位会员。',
      'already redeemed': '此优惠券已被使用。',
      revoked: '此优惠券已被收回。',
      'not valid yet': '此优惠券尚不能使用。',
      expired: '此优惠券已结束。',
      'outside its days and hours': '此优惠券现在不能使用。请查看可使用的日子和时间。',
      'another outlet': '此优惠券适用于其他门店。请查看可使用的门店。',
      'another brand': '此优惠券只适用于其他品牌的门店。',
    },
  },
  campaigns: {
    title: '活动',
    summary: (open, ended, shown, given, used, count) => [
      { figure: count(open) },
      ' 个活动进行中',
      ...(ended > 0 && shown ? ['，', { figure: count(ended) }, ' 个已结束'] : []),
      '，已发出 ',
      { figure: count(given) },
      ' 张优惠券，已使用 ',
      { figure: count(used) },
      ' 张。',
      ...(ended > 0 && !shown ? ['未显示 ', { figure: count(ended) }, ' 个已结束的活动。'] : []),
    ],
    showEnded: (ended, count) => `显示已结束（${count(ended)}）`,
    allEnded: '所有活动都已结束。勾选“显示已结束”即可查看。',
    details: '详情',
    live: (count, format) => `${format(count)} 个进行中`,
    newCampaign: '新活动',
    loading: '载入中',
    loadFailed: '无法载入活动。',
    retry: '再试一次',
    none: '还没有活动。',
    noOnJoin: '新会员没有优惠券：目前没有进行中的活动送迎新优惠券。',
    managersOnly: '活动和成效只限经理查看。',
    makeOnJoin: '制作迎新优惠券',
    open: '进行中',
    ended: '已结束',
    starts: (date) => `${date} 开始`,
    kind: { 'on join': '加入即送', 'by link': '活动二维码', 'by draw': '领券机抽奖', 'by card': '印刷卡', referral: '推荐朋友', 'to audience': '指定客群', 'by game': '猜碗重游戏' },
    gives: (vouchers, rule) => (vouchers.length === 1 ? (vouchers[0] ?? '') : rule === 'random one' ? `从 ${vouchers.join('、')} 中随机送一张` : vouchers.join(' + ')),
    givesPerCard: (vouchers) => (vouchers.length === 1 ? (vouchers[0] ?? '') : `每张卡一种：${vouchers.join('、')}`),
    drawn: (pressed, claimed, count) => `领券机被按了 ${count(pressed)} 次，已领取 ${count(claimed)} 张。`,
    station: '领券机',
    taken: '张已领取',
    and: '，',
    used: (rate) => `张已使用，占已领取的 ${rate}。`,
    valueUsed: '面值已被使用。',
    given: (given, count) => `已发出：${given.map((one) => `${one.what} × ${count(one.count)}`).join('、')}`,
    usedSplit: (used, count) => `已使用：${used.map((one) => `${one.what} × ${count(one.count)}`).join('、')}`,
    turnedAway: (count) => `${String(count)} 次未能领取：已送完、超出预算或已关闭`,
    cardsTurnedAway: (count) => `${String(count)} 次因卡已用过或已作废而未能领取`,
    lift: (treated, holdout) => `回头率：收到优惠券的 ${treated}，对照组 ${holdout}`,
    showQr: '二维码和链接',
    cards: '卡片和成效',
    end: '结束',
    endConfirm: '马上结束',
    ending: '结束中',
    keep: '继续进行',
    endFailed: '无法结束活动。请再试一次。',
  },
  eventQr: {
    title: '新活动',
    lead: {
      'by link': '扫描这个二维码的人会加入或登录会员，并领取一次优惠券。',
      'by draw': '门店的领券机每按一次就显示新的二维码：扫描的人会加入或登录会员，领取抽到的奖励，每人限领一次。',
      'by card': '印刷卡片后亲手派发，也可以随机派发。每张卡都有自己的二维码，只能用一次：扫描的人会加入或登录会员，并领取这批卡的优惠券。',
      'on join': '每个加入的人都会收到这张优惠券，除非是通过其他活动的二维码加入的。',
      referral: '会员分享自己的链接或邀请码。朋友用它加入后就会和会员绑定，并按您设定的时间和对象送出这张优惠券。',
      'by game': '猜碗重游戏的玩家按猜得多准赢得这些优惠券。在游戏设置页设定每个准确度赢哪张优惠券。',
    },
    name: '名称',
    nameHint: '会员会在优惠券上看到，例如“TRX 开幕周”。',
    gives: '会员怎样领取',
    givesBy: { 'by link': '扫描活动二维码', 'by draw': '在领券机按一下', 'by card': '印刷卡', 'on join': '每个加入的人', referral: '推荐朋友', 'by game': '猜碗重游戏' },
    rewardN: (n) => `优惠券 ${String(n)}`,
    addReward: '再加一张优惠券',
    remove: '删除',
    removeReward: (title) => `删除 ${title}`,
    rule: '每位会员获得',
    rules: { all: '每一张', 'random one': '按权重随机一张' },
    ruleHint: '每一张：每个人领取全部优惠券。随机一张：每次扫描领取一张，权重 3 的优惠券出现的机会是权重 1 的三倍。如果要亲手随机派发卡片，请在上面选择印刷卡。',
    weight: '权重',
    weightHint: (chance) => (chance === null ? '它的机会是它的权重占全部权重的比例。' : `它的机会：${chance}。`),
    quantity: '发出数量',
    quantityHint: '发满这个数量后，活动就不再发这张优惠券。不填即不限。',
    benefit: '优惠券',
    benefitKind: '优惠内容',
    benefits: (currency) => ({ 'amount off': `减 ${currency}`, 'percent off': '打折 (%)', 'free item': '免费单品', 'free grams': '免费克数' }),
    amount: (currency) => `减免金额 (${currency})`,
    percent: '折扣 (%)',
    percentCap: (currency) => `最高减免 (${currency})`,
    item: '免费送的单品',
    grams: '免费送的克数',
    days: '可使用的日子',
    validDays: '有效天数',
    validDaysHint: '从会员领取当天算起；如果开始使用日期较晚，就从那天算起。',
    foodOnly: '只限食物，不包括饮料',
    orderTypes: '优惠券适用的订单类型',
    orderTypesHint: '选择堂食、打包或两者皆选。优惠券只适用于已选择的订单类型。',
    onePerMember: '每位会员只能领一张优惠券，不管扫哪个二维码',
    more: '更多条款',
    hours: '可使用的时间',
    hoursFrom: '开始时间',
    hoursUntil: '结束时间',
    minSpend: (currency) => `最低消费 (${currency})`,
    minGrams: '最低点餐 (克)',
    startsOn: '开始使用日期',
    startsOnHint: '会员可以提早领取，例如从围板宣传到开幕期间。',
    outlets: '可使用的门店',
    outletsHint: '全部不勾选即适用于所有门店。',
    brands: '适用品牌',
    brandsHint: '在该品牌的门店使用，按该品牌的条款。全部不勾选即适用于所有品牌。',
    giveFrom: '派送开始',
    giveUntil: '派送结束',
    cap: '最多派送张数',
    capHint: '派完后再扫描会显示已送完。',
    budget: (currency) => `预算 (${currency})`,
    budgetHint: '最多派送的面值总额，按优惠券被领取时计算。',
    source: '链接名称',
    sourceHint: '通过这个二维码加入的会员会带上这个名称。',
    alsoOn: '也送给通过以下方式加入的人',
    alsoOnHint: '在海报或页面注册的人都会收到。如果某个方式只想送它自己的优惠券，就取消勾选。',
    routes: { 'event QR': '活动二维码', draw: '领券机抽奖', 'printed card': '印刷卡', referral: '朋友推荐' },
    referralWhen: '何时送出',
    referralWhenBy: { 'on sign-up': '朋友加入时', 'on first redemption': '朋友第一次使用优惠券时' },
    referralTo: '谁获得',
    referralToBy: { both: '双方', inviter: '推荐的会员', invitee: '朋友' },
    perInviter: '每位会员最多奖励次数',
    perInviterHint: '超过次数后，朋友仍可通过推荐加入，但会员不会再获得奖励。',
    cardCount: '卡片数量',
    cardLabel: '标签',
    cardLabelHint: '例如机器或口味。',
    serials: '卡号',
    serialsPreview: (total, first, last, count) => `${count(total)} 张卡，${first} 至 ${last}`,
    prefix: '开头',
    prefixHint: '例如 KM-TRX-',
    digits: '位数',
    firstSerial: '起始号码',
    perMember: '每位会员可领卡数',
    perMemberHint: '留空即不限。',
    optional: '选填',
    submit: { 'by link': '制作二维码', 'by draw': '制作抽奖', 'by card': '制作卡片', 'on join': '开始派送', referral: '开始推荐活动', 'by game': '制作游戏活动' },
    submitting: { 'by link': '正在制作二维码', 'by draw': '正在制作抽奖', 'by card': '正在制作卡片', 'on join': '正在开始', referral: '正在开始推荐活动', 'by game': '正在制作游戏活动' },
    cancel: '取消',
    invalid: {
      name: '请为活动命名。',
      amount: (currency) => `请输入减免金额 (${currency})，例如 5 或 2.50。`,
      percent: '请输入 1 到 100 的百分比。',
      item: '请填写免费单品的名称。',
      grams: '请输入免费克数，例如 100。',
      days: '请至少选一天。',
      validDays: '请输入天数，例如 7。',
      hours: '请填写两个时间，结束时间要在开始时间之后。',
      whole: '请输入大于零的数字。',
      until: '派送结束日期早于开始日期。',
      source: '只能用小写英文字母、数字和横线，最多 40 个。',
      cards: '请输入卡片数量，例如 250。',
      perInviter: '请输入 1 到 100 的数字。',
      tooMany: (max, count) => `每批最多印 ${count(max)} 张卡。`,
      prefix: '只能用大写英文字母、数字和横线，例如 KM-TRX-。',
      digits: '请输入 1 到 8 位数。',
      moreDigits: '最后一张卡号需要更多位数。',
      first: '请输入起始卡号，例如 1。',
      weight: (max) => `请输入 1 到 ${String(max)} 的整数。`,
      quantity: (max, count) => `请输入 1 到 ${count(max)} 的整数，或留空。`,
      orderTypes: '请选择堂食、打包或两者皆选。',
    },
    refused: {
      'source in use': '另一个活动已在用这个链接名称。请在“更多条款”里更改。',
      'ends before it starts': '派送结束日期早于开始日期。',
      'referral campaign open': '另一个推荐活动正在进行。请先结束它：一次只能进行一个。',
    },
    failed: { 'by link': '无法制作二维码。请再试一次。', 'by draw': '无法制作抽奖。请再试一次。', 'by card': '无法制作卡片。请再试一次。', 'on join': '无法开始派送。请再试一次。', referral: '无法开始推荐活动。请再试一次。', 'by game': '无法制作游戏活动。请再试一次。' },
    alreadySaved: '此项在您修改之前已保存。请关闭表单，在列表中找到它后再编辑。',
  },
  voucherStation: {
    title: '领取优惠券',
    brandSub: '优惠券',
    pressTitle: '领取优惠券',
    pressLead: '请点击按钮，再用手机相机扫描二维码。',
    press: '点击领取优惠券',
    drawing: '抽奖中',
    scanTitle: '手机扫码',
    scanLead: '请打开相机扫描二维码。每个二维码仅限一人使用一次。',
    qrLabel: '优惠券二维码',
    left: (seconds) => `二维码将在 ${String(seconds)} 秒后失效`,
    done: '完成',
    askStaffTitle: '请向店员寻求协助',
    offline: '抱歉，本机暂时无法连接系统。店员可为您提供协助。',
    closed: '本机目前没有可领取的优惠券。店员可为您提供协助。',
    tryAgain: '再试一次',
    unsetTitle: '此设备尚未设为领券机',
    unsetLead: '请店内经理在此登录，为抽奖完成设置。',
    signIn: '登录以设置',
    signInAsManager: '以店内经理身份登录',
    setupTitle: '设置这台领券机',
    setupLead: '请选择设备摆放位置及要运行的抽奖活动。设置完成后，系统将自动退出登录，设备会自行运行。',
    campaign: '抽奖',
    campaignPick: '选择抽奖',
    campaignMissing: '请选择这台领券机运行的抽奖活动。',
    noDraws: '目前没有开放的抽奖活动。请先在活动页面创建一项抽奖活动。',
    name: '领券机名称',
    nameHint: '例如“入口”。',
    nameMissing: '请为这台领券机命名，例如“入口”。',
    setupSubmit: '设为领券机',
    setupFailed: '无法设置这部设备。请再试一次。',
  },
  stationLink: {
    lead: '在门店的设备上以店内经理身份登录，打开这个链接：它就会成为这个抽奖的领券机，顾客只需按一个按钮。',
  },
  defaultTerms: {
    open: '默认条款',
    title: '新优惠券的默认条款',
    lead: '新的优惠券会先带上这些条款，您可以为那张优惠券另行修改。在这里保存只会填入新的优惠券，不会改动已经制作的优惠券。',
    leadBrands: '新的优惠券会先带上这些条款：指定品牌的优惠券用该品牌的条款，否则用适用所有品牌的条款。您可以为每张优惠券另行修改。在这里保存只会填入新的优惠券，不会改动已经制作的优惠券。',
    scope: '默认条款适用于',
    everyBrand: '所有品牌',
    label: '默认条款',
    save: '保存默认条款',
    saving: '保存中',
    saved: '已保存。新的优惠券会先带上这些条款。',
    loadFailed: '无法载入默认条款。',
    failed: '无法保存默认条款。请再试一次。',
  },
  terms: {
    legend: '条款与条件',
    hintNew: '会员会在这张优惠券上看到这些条款。它们先填入您的默认条款，可以为这张优惠券随意修改。',
    hintEdit: '会员会在这张优惠券上看到这些条款。',
    line: (n) => `第 ${String(n)} 条`,
    remove: (n) => `删除第 ${String(n)} 条`,
    add: '添加一条',
  },
  printRuns: {
    lead: '每张卡都有自己的二维码，只能用一次。把文件发给印刷商，或在这里印出二维码页。',
    leadNone: '每张卡都有自己的二维码，只能用一次。',
    loading: '载入中',
    loadFailed: '无法载入卡片。',
    none: '还没有制作卡片。',
    serials: (first, last) => (first === last ? first : `${first} 至 ${last}`),
    made: (date) => `${date} 制作`,
    cards: '卡片',
    reward: '优惠券',
    scanned: '已扫描',
    claimed: '已领取',
    used: '已使用',
    voided: '已作废',
    download: '下载印刷文件',
    cashCodesOnce: '现金券卡。卡的代码只在建立这批卡时给过一次，不能再下载。如果文件遗失，请把这些卡作废，再建立新的一批。',
    cashHeldNow: (_cards, count) => `现在有 ${count} 张卡正在自助机的订单上使用。`,
    cashUsedAgain: (_cards, count) => `有 ${count} 次，同一张卡被用在第二张订单上。自助机在顾客付款时断线，就会这样。两张订单都已获得折扣。`,
    cash: {
      open: '建立现金券卡',
      title: '建立现金券卡',
      page: '每张卡都有自己的二维码，只能用一次。给印刷商的文件只给一次，就在建立卡的时候。',
      phone: '请用电脑建立现金券卡：代码文件只给一次，手机可能把它弄丢，或同步到别处。',
      lead: '这张卡就是礼券。拿着卡的人在自助机扫一下就能用，不用注册。每张卡只能用一次，不找零。建立后就是现金券卡，种类不能更改。',
      noFixed: '这个活动没有固定金额的礼券，例如减 RM50。只有固定金额的礼券才能做成现金券卡。',
      voucher: '卡上的礼券',
      count: '卡的数量',
      prefixHint: '开头（例如 KM-CV-）和号码会印在每张卡上，不是秘密。',
      firstDay: '卡可以使用的第一天',
      firstDayHint: '留空就从今天开始。',
      lastDay: '卡可以使用的最后一天',
      lastDayHint: '从第二天起，卡会被拒绝。',
      orderTypes: '卡可以用在哪种订单',
      orderTypesHint: '勾选堂食、打包，或两个都选。在另一种订单上扫卡会被拒绝。卡建立后，日期和这个选择都不能更改。',
      orderType: { 'dine in': '堂食', takeaway: '打包' },
      where: (types) => (types.length > 1 ? '堂食和打包' : types[0] === 'takeaway' ? '只限打包' : '只限堂食'),
      terms: (where, lastDay) => `${where}，可以使用到 ${lastDay}。`,
      check: '建立前请核对',
      stat: { cards: '卡', each: '每张面值', total: '总面值', first: '第一天', last: '最后一天', where: '适用', none: '-' },
      onceLead: '卡的代码只给一次。',
      once: '建立后，您会下载一个给印刷商的文件。我们不保存代码，所以文件不能再下载。如果在印刷前遗失文件，请把这些卡作废，再建立新的一批。',
      submit: (cards, count) => (cards === null ? '建立卡片' : `建立 ${count(cards)} 张卡`),
      submitting: '正在建立',
      cancel: '取消',
      ended: '这个活动已经结束，不能再为它建立卡片。',
      failed: '无法建立卡片，请再试一次。',
      invalid: {
        voucher: '请选择固定金额的礼券，例如减 RM50。',
        count: '请输入卡的数量，例如 500。',
        taken: (first, last) => `卡号 ${first} 到 ${last} 已建立。请从另一个号码开始。`,
        dayPassed: '这一天已过。请选择今天或之后的日期。',
        lastDay: '请选择卡可以使用的最后一天。',
        lastBeforeFirst: '最后一天早于第一天。请选择较晚的日期。',
        orderTypes: '请勾选堂食、打包，或两个都选。',
      },
      given: {
        title: '现在就下载给印刷商的文件',
        lead: '这个文件是卡片代码的唯一一份。请把它当作现金：私下发给印刷商，印好后就删除。',
        about: (cards, serials, lastDay, where) => `已建立 ${cards} 张卡，${serials}。可以使用到 ${lastDay}。${where}。`,
        download: (file) => `下载 ${file}`,
        lines: (cards) => `一个 ZIP 文件：${cards} 张卡每张一张二维码图片，以卡号命名，卡号印在二维码下面；还有 codes.csv，每张卡一行：卡号、二维码的文字、最后一天。`,
        making: '正在制作文件',
        failed: '无法制作文件。请再按一次下载。',
        sample: 'codes.csv 的每一行像这样，X 的位置是那张卡自己的代码：',
        notLink: '卡上的二维码就是 qr_text 的文字，一字不改。它不是链接：手机相机扫了不会打开任何东西。',
        saved: '我已经保存文件，并确认可以打开',
        done: '完成',
        leave: '如果未保存文件就离开此页，代码将无法找回。请把这些卡作废，再建立新的一批。',
        leaveAsk: '确定不保存文件就离开吗？代码只给一次：离开后将无法找回，这些卡必须作废。',
      },
      files: {
        pick: '用代码文件制作二维码文件',
        hint: '手上有这批卡的代码文件吗？选它就能再制作二维码文件，每张卡一张图片。文件在这台电脑上制作，不会发给我们，也不会发到别处。',
        making: '正在制作二维码文件',
        made: (files, voided, file, count) => `已制作 ${count(files)} 个二维码文件，在 ${file} 里。${voided === 0 ? '' : `${count(voided)} 张已作废的卡没有放进去。`}`,
        phone: '请用电脑制作二维码文件：代码文件等同现金，手机可能把它弄丢，或同步到别处。',
        failed: '无法制作二维码文件。请再试一次。',
        problem: (problem) =>
          problem.kind === 'size'
            ? '这个文件太大，不会是代码文件。请选建立这批卡时下载的文件。没有制作任何文件。'
            : problem.kind === 'header'
              ? '这不是现金券卡的代码文件：第一行应该是 serial,qr_text,last_day。请选建立这批卡时下载的文件。没有制作任何文件。'
              : problem.kind === 'count'
                ? `这个文件有 ${String(problem.found)} 张卡，这批卡有 ${String(problem.expected)} 张。请选这批卡的代码文件。没有制作任何文件。`
                : `文件的第 ${String(problem.line)} 行${{ shape: '应该有卡号、二维码的文字和最后一天，用逗号隔开', serial: '的卡号不属于这批卡', code: '没有卡片二维码的文字', duplicate: '的卡号或代码和前面的行重复', 'last day': '的最后一天和这批卡不同' }[problem.why]}。没有制作任何文件。`,
      },
      lost: {
        title: '卡已经建立，但代码没有送到这一页',
        body: '代码只给一次，不能再发。请把这些卡作废，再建立新的一批。如果代码文件没有完整保存，例如磁盘已满，也请这样做。',
        void: (cards, count) => `把这 ${count(cards)} 张卡作废`,
        later: '暂时不要',
        askManager: '请让店内经理把这些卡作废。',
      },
    },
    linksTo: (host) => `卡片的二维码会打开 ${host}。`,
    notPublic: (host) => `卡片的二维码会打开 ${host}，但顾客的手机无法连上这个地址。请在公开网址下载印刷文件。`,
    csvHeader: ['serial', 'code', 'link', 'voucher', 'label'],
    sheet: '印出二维码页',
    void: '作废遗失的卡',
    voidLead: '作废的卡扫描时会被拒绝。已领取的卡保留它的优惠券。',
    firstSerial: '从卡号',
    lastSerial: '到卡号',
    voidSubmit: (cards, count) => (cards === null ? '作废' : `作废 ${count(cards)} 张卡`),
    voiding: '作废中',
    keep: '取消',
    invalidSerial: '请输入卡号，例如 0021，第二个要在第一个之后。',
    outside: '这些卡不全在这批印刷里。',
    voidFailed: '无法作废卡片。请再试一次。',
    qrLabel: (serial) => `卡号 ${serial} 的二维码`,
    back: '返回活动',
  },
  placements: {
    title: '投放位置',
    lead: '这个活动展示的地方。每个位置都有自己的二维码，通过它加入的人，来源会显示它的标签。标签只能用小写字母、数字和连字符。',
    name: '名称',
    tag: '标签',
    placementN: (n) => `投放位置 ${String(n)}`,
    removeN: (title) => `移除${title}`,
    voucher: '优惠券',
    usual: '活动的常规奖励',
    add: '添加投放位置',
    addFirst: '添加投放位置',
    edit: '编辑投放位置',
    remove: '移除',
    save: '保存投放位置',
    cancel: '取消',
    failed: '无法保存投放位置，请再试一次。',
    ended: '此活动已结束，投放位置无法再更改。如需继续使用，请新建一个活动。',
    ownLink: '活动自己的链接',
    total: '合计',
    removeWarning: (names) => `${names.join('、')}：已经有人通过${names.length === 1 ? '这个位置' : '这些位置'}加入。${names.length === 1 ? '它' : '它们'}已印出的二维码将不再发放优惠券。`,
    qrTitle: (name) => `${name}的二维码`,
    qrGives: '扫描后打开注册页面，并计入这个投放位置。',
    outlet: '所在门店',
    noOutlet: '不在任何门店',
    ownOutlet: '活动自己的二维码所在门店',
    outletHint: '通过二维码加入的人，算作由它所在的门店招募。',
    columns: { placement: '投放位置', tag: '标签', voucher: '优惠券', signUps: '注册人数', given: '已发放', used: '已使用', rate: '使用率', qr: '二维码' },
    invalid: { name: '请给这个投放位置取个名称。', tag: '只能用小写字母、数字和连字符。' },
    refused: {
      'source in use': '此标签已被其他活动使用，请更换一个。',
      'source listed twice': '这里有两个投放位置用了同一个标签，请各用一个。',
      'offer not in campaign': '这个投放位置的优惠券不在这个活动里，请选活动里的优惠券。',
      'unknown outlet': '其中一个门店不在您的集团里，请另选一个。',
    },
  },
  campaignQr: {
    lead: '可以印出来，或在屏幕上显示。扫描后会打开带有这张优惠券的注册页面。',
    label: (link) => `${link} 的二维码`,
    copy: '复制链接',
    copied: '已复制',
    copyFailed: '无法复制。链接已选取，请自行复制。',
    print: '打印',
    saveSvg: '保存为 SVG',
    savePng: '保存为 PNG',
    back: '返回活动',
  },
  campaign: {
    crumb: '活动',
    summary: (kind, vouchers, dates, given, used, count, top) => [`${kind} · `, { figure: count(vouchers) }, ` 张优惠券 · ${dates}。`, { figure: `已发出 ${count(given)} 张` }, '，', { figure: `已使用 ${count(used)} 张` }, '。', ...(top === null ? [] : [`主要靠 ${top}。`])],
    dates: (from, until) => (until === null ? `${from} 起` : `${from} 至 ${until}`),
    exportCsv: '导出 CSV',
    addVoucher: '添加优惠券',
    given: '已发出',
    givenNote: (heldBack, opened) => `保留 ${heldBack} · 已打开 ${opened}`,
    used: '已使用',
    usedNote: (rate) => `占已发出的 ${rate}`,
    valueGiven: '发出面值',
    valueUsed: '使用面值',
    valueNote: '按面值',
    timeToUse: '使用前的时间',
    timeNote: (cancelled, expired, median) => `${median ? '中位数，最多' : '还没有人使用'} · 收回 ${cancelled} · 过期 ${expired}`,
    noneUsed: '无',
    minutes: (minutes) => `${minutes} 分钟`,
    hours: (hours) => `${hours} 小时`,
    within: (time) => time,
    beyond: '超过 30 天',
    range: (from, to) => `${from} 至 ${to}`,
    totalOf: (vouchers, count) => `总计 · ${count(vouchers)} 张优惠券`,
    days: (days) => `${days} 天`,
    split: '优惠券分布',
    splitGiven: '已发出',
    splitUsed: '已使用',
    splitEmpty: '暂时没有。',
    vouchersTitle: '每张优惠券',
    columns: { voucher: '优惠券', cards: '卡号', chance: '机会', given: '已发出', left: '剩余', used: '已使用', rate: '使用率', valueUsed: '使用面值' },
    noLimit: '不限',
    chance: (weight, total, percent) => `${weight} / ${total}，${percent}`,
    total: '总计',
    csvName: (name) => `${name} 成效`,
    byMedium: '来源方式',
    byMediumEmpty: '还没有通过链接领取的优惠券。',
    plainLink: '普通链接',
    qr: 'QR',
    qrTitle: (voucher) => `${voucher} 的 QR`,
    qrGives: (vouchers) => (vouchers === 1 ? '扫描后打开注册页面，并领取这张优惠券。' : '扫描后打开注册页面，只领取这张优惠券，不含活动的其他优惠券。'),
    campaignQr: '活动 QR',
    campaignQrGives: (vouchers, randomOne) => (vouchers === 1 ? '扫描后打开注册页面，并领取活动的优惠券。' : randomOne ? `扫描后打开注册页面，按权重随机领取活动 ${String(vouchers)} 张优惠券中的一张。每张优惠券在它的那一行也有自己的 QR，扫描后领取那一张。` : `扫描后打开注册页面，领取活动全部 ${String(vouchers)} 张优惠券。每张优惠券在它的那一行也有自己的 QR。`),
  },
  mediums: { qr: 'QR 码', link: '链接', print: '印刷卡', station: '优惠券机' },
  catalogue: {
    title: '优惠券',
    summary: (offers, archived, shown, given, used, count) => [
      '目录里有 ',
      { figure: count(offers) },
      ' 种优惠券',
      ...(archived > 0 && shown ? ['，另有 ', { figure: count(archived) }, ' 种已归档'] : []),
      '，已发出 ',
      { figure: count(given) },
      ' 张，已使用 ',
      { figure: count(used) },
      ' 张。',
      ...(archived > 0 && !shown ? ['未显示 ', { figure: count(archived) }, ' 种已归档的优惠券。'] : []),
    ],
    showArchived: (archived, count) => `显示已归档（${count(archived)}）`,
    allArchived: '所有优惠券都已归档。勾选“显示已归档”即可查看。',
    newVoucher: '新优惠券',
    loading: '载入中',
    loadFailed: '无法载入优惠券。',
    none: '还没有优惠券。新的优惠券可以放进活动，或有自己的二维码。',
    columns: { voucher: '优惠券', given: '已发出', used: '已使用', status: '状态' },
    active: '在目录中',
    archived: '已归档',
    revision: (revision) => `第 ${String(revision)} 版`,
    name: '名称',
    nameHint: '会员会在优惠券上看到，例如“免费 100 克”。',
    partOf: '属于一个活动',
    campaign: '活动',
    campaignPick: '选择活动',
    noCampaigns: '没有进行中的活动可以再加优惠券。',
    severalTake: '活动二维码、领券机、印刷卡和加入即送的活动可以送几种优惠券；推荐朋友或指定客群的活动只能送一种。',
    makeQr: '为它制作二维码',
    makeQrHint: '一个独立的活动：扫描二维码的人都可以领一次这张优惠券。',
    save: '保存优惠券',
    saving: '保存中',
    saved: (name) => `${name} 已加入目录。`,
    savedIn: (name, campaign) => `${name} 已加入目录，${campaign} 现在会送出它。`,
    qrTitle: (name) => `${name} 的二维码`,
    failed: '无法保存优惠券。请再试一次。',
    refused: (campaign, reason) => `优惠券已加入目录，但 ${campaign} 没有接受：${reason}`,
    invalidName: '请为优惠券命名。',
    invalidDays: '请输入整数天数，例如 30。',
    edit: (name) => `编辑 ${name}`,
    editTitle: '编辑优惠券',
    editLead: (revision) => `保存后会生成这张优惠券的第 ${String(revision + 1)} 版。发放它的活动从此发放新条款。`,
    editTermsKept: '可用的日子、时段和门店保持不变。',
    termsCount: (lines) => (lines === 0 ? '没有条款' : `${String(lines)} 条条款`),
    editGiven: '同时更新已发出的优惠券',
    editGivenHint: '会员手上未使用的优惠券改用新条款，有效天数从各自发出那天算起。已使用、已收回或已过期的优惠券不会改变。取消勾选则只有新领取的优惠券用新条款。',
    picture: '图片',
    pictureHint: 'PNG 或 JPEG，最大 2 MB，方形最好。这个优惠的每张优惠券都会在会员页面显示它，已发出的也一样。图片会立即保存，不会产生新版本。',
    picturePick: '添加图片',
    pictureChange: '更换图片',
    pictureRemove: '移除',
    pictureUploading: '上传中',
    pictureTooBig: '图片超过 2 MB，请选小一点的。',
    pictureWrongType: '请选 PNG 或 JPEG 图片。',
    pictureFailed: '图片没有保存成功，请再试一次。',
    editSave: '保存新版本',
    editSaved: (name, revision) => `${name} 现在是第 ${String(revision)} 版。`,
    editSavedGiven: (moved, pastLastDay, personalised) => `${String(moved)} 张已发出的优惠券改用新条款。${pastLastDay === 0 ? '' : `${String(pastLastDay)} 张保留原条款：按新条款它们的最后一天已过。`}${personalised === 0 ? '' : `${String(personalised)} 张保留原条款：它们的优惠是为会员个别设定的。`}`,
  },
  voucher: {
    off: '折扣',
    amountOff: (amount) => `立减 ${amount}`,
    offUpTo: (cap) => `折扣，最高 ${cap}`,
    free: '免费',
    grams: (grams) => `${String(grams)} 克`,
    everyDay: '每天',
    anyTime: '随时可用',
    day: { mon: '周一', tue: '周二', wed: '周三', thu: '周四', fri: '周五', sat: '周六', sun: '周日' },
    from: (date) => `${date} 起`,
    until: (date) => `有效至 ${date}`,
    noEnd: '没有截止日期',
    goodFor: (days) => `${String(days)} 天内有效`,
    foodOnly: '只限食物，不包括饮料',
    minSpend: (amount) => `最低消费 ${amount}`,
    minGrams: (grams) => `每单至少 ${String(grams)} 克`,
    conditions: '条款与条件',
    onePerBill: '每单限用一张',
    onlyAt: (outlets) => `只限 ${outlets.join('、')}`,
    brandOnly: (brands) => `只限 ${brands.join('、')} 的门店`,
    orderTypeOnly: { 'dine in': '仅限堂食', takeaway: '仅限打包' },
    status: { usable: '可使用', redeemed: '已使用', revoked: '已收回', lapsed: '已过期未使用' },
  },
  revokeVoucher: {
    button: '收回优惠券',
    why: '原因',
    reasons: { 'issued in error': '误发', abuse: '被滥用', 'goodwill replaced': '已换成另一张优惠券' },
    pickReason: '请选择收回的原因。',
    ask: '收回这张优惠券？会员将无法再使用它。此操作无法撤销。',
    yes: '确认收回',
    busy: '正在收回',
    keep: '保留',
    used: (date) => `这张优惠券已于 ${date} 使用，无法收回。`,
    revoked: '这张优惠券已经收回。',
    lapsed: '这张优惠券已过期未使用，无法收回。',
    notFound: '找不到这张优惠券。请重新查找会员。',
    notAllowed: '只有店主或营运经理可以收回优惠券。',
    failed: '无法收回优惠券，请重试。',
  },
  signUpSettings: {
    title: '注册设置',
    lead: '集团每天在所有手机号码上发送的注册验证码数量。超过上限后，新的注册会被拒绝直到第二天，会员页面也会显示提示。',
    limit: '每日上限',
    usedToday: '今日已用',
    usedTodayNote: (midnight) => `每次尝试发送都计入，无论是否送达。${midnight} 重新计算。`,
    change: '更改每日上限',
    field: '每日注册验证码数量',
    hint: (least, most, channel) => `从 ${least} 到 ${most}。每个验证码是一条${channel === 'whatsapp' ? ' WhatsApp 消息' : '短信'}，所以上限也控制了每天验证码的费用。`,
    save: '保存上限',
    saving: '正在保存',
    saved: (limit, count) => `已保存。集团现在每天最多发送 ${count(limit)} 条注册验证码。`,
    empty: '请输入集团每天可以发送的注册验证码数量。',
    outOfRange: (least, most) => `请输入 ${least} 到 ${most} 之间的整数。`,
    loadFailed: '无法读取注册设置。请重新加载页面再试。',
    failed: '无法保存上限。请再试一次。',
    ownerOnly: '只有东主或营运经理可以更改每日上限。',
  },
};

const ms: CrmStrings = {
  join: {
    brandSub: 'Ahli',
    title: 'Jadi Ahli KM',
    tabTitle: (name) => (name === null ? 'Sertai sebagai ahli' : `Sertai keahlian ${name}`),
    lead: 'Sila daftar dengan nombor telefon anda untuk mendapatkan baucar.',
    cashbackTitle: 'Dapatkan pulangan tunai anda',
    cashbackLead: 'Daftar atau log masuk dengan nombor telefon anda untuk menambah pulangan tunai pesanan ini ke akaun anda.',
    phoneLabel: 'Nombor telefon',
    phoneHint: (example) => (example === null ? 'Sila pilih negara, kemudian masukkan nombor telefon bimbit anda.' : `Sila pilih negara, kemudian masukkan nombor telefon bimbit anda, contohnya ${example}.`),
    phoneInvalid: (example) => (example === null ? 'Sila masukkan nombor telefon bimbit bagi negara yang dipilih.' : `Sila masukkan nombor telefon bimbit, contohnya ${example}.`),
    sendCode: 'Hantar kod',
    sending: 'Menghantar kod',
    tooManyCodes: (seconds) => {
      if (seconds === null) return 'Terlalu banyak kod telah diminta untuk nombor ini. Sila cuba lagi dalam beberapa minit.';
      const wait = waitOf(seconds);
      return `Terlalu banyak kod telah diminta untuk nombor ini. Sila cuba lagi dalam ${wait.hours === undefined ? `${String(wait.minutes)} minit` : `${String(wait.hours)} jam`}.`;
    },
    codeBudgetSpent: 'Kod pendaftaran dihentikan sementara untuk hari ini. Sila dapatkan bantuan kakitangan kami, atau cuba lagi esok.',
    voucherGone: 'Baucar bagi QR ini tidak lagi ditawarkan. Sila minta QR terkini daripada kakitangan kami.',
    codeTitle: 'Semak telefon anda',
    codeSentTo: (phone) => `Kod pengesahan 6 digit telah dihantar melalui SMS ke ${phone}.`,
    changeNumber: 'Tukar nombor',
    codeLabel: 'Kod 6 digit',
    codeInvalid: 'Sila masukkan kod 6 digit daripada SMS.',
    codeWrong: (triesLeft) => (triesLeft > 0 ? `Kod ini tidak betul. Anda mempunyai ${String(triesLeft)} cubaan lagi.` : 'Kod ini tidak betul.'),
    verify: 'Teruskan',
    verifying: 'Menyemak kod',
    codeNotVerified: 'Sila masukkan kod yang telah dihantar sebelum meneruskan.',
    detailsTitle: 'Hampir selesai',
    detailsLead: (phone) => `Nombor telefon ${phone} telah disahkan. Sila isi maklumat anda untuk melengkapkan pendaftaran.`,
    resend: 'Hantar Semula Kod',
    resendIn: (seconds) => `Hantar Semula Kod dalam ${String(seconds)} s`,
    resent: 'Kod pengesahan baharu telah dihantar. Kod sebelumnya tidak sah lagi.',
    notDelivered: 'Kod pengesahan tidak dapat dihantar. Sila cuba lagi.',
    codeExpired: 'Kod ini telah tamat tempoh. Sila minta kod baharu.',
    tooManyAttempts: 'Terlalu banyak percubaan dengan kod yang salah hari ini. Sila temui pengurus restoran untuk membuka sekatan nombor anda atau cuba lagi esok.',
    noCodeSent: 'Belum menerima kod? Jika kod masih tidak diterima, sila minta kod baharu.',
    startAgain: 'Mulakan semula',
    challengeGone: 'Pendaftaran ini telah selesai atau tamat masa. Sila mulakan semula.',
    noticeOutdated: 'Halaman ini telah dikemas kini. Sila muat semula untuk melihat notis privasi terkini.',
    reload: 'Muat semula halaman',
    detailsHeading: 'Maklumat anda',
    nameLabel: 'Nama',
    nameRequired: 'Sila masukkan nama anda.',
    genderLabel: 'Jantina',
    genders: { female: 'Perempuan', male: 'Lelaki' },
    genderRequired: 'Sila pilih satu.',
    year: 'Tahun',
    birthdayLabel: 'Tarikh lahir',
    inviteLabel: 'Kod jemputan',
    inviteHint: 'Sila masukkan kod jika anda menerimanya daripada ahli.',
    inviteInvalid: 'Kod jemputan terdiri daripada 8 huruf dan digit, contohnya 7KQ2M9XA.',
    inviteUnknown: 'Tiada ahli dengan kod ini. Sila semak semula, atau biarkan kosong.',
    day: 'Hari',
    month: 'Bulan',
    months: ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'],
    monthsShort: ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'],
    birthdayIncomplete: 'Sila pilih hari, bulan dan tahun lahir anda.',
    birthdayNoSuchDate: 'Tarikh ini tidak wujud dalam bulan tersebut.',
    controllerUnknown: 'perniagaan ini',
    noticeHeading: 'Notis privasi',
    notice: (controller) => [
      `${capitalised(controller)} mengumpul butiran yang anda berikan kepada kami, seperti nombor telefon bimbit, nama dan tarikh lahir anda.`,
      'Kami menyimpan data anda dengan selamat dan hanya berkongsinya dengan penyedia perkhidmatan kami.',
      `Anda boleh meminta ${controller} untuk melihat, membetulkan atau memadam data anda pada bila-bila masa.`,
    ],
    noticeFull: 'Baca notis privasi lengkap',
    marketingHeading: 'Tawaran dan berita',
    marketingLead: (controller) => `Sila pilih cara untuk menerima tawaran daripada ${controller}. Anda boleh mengubah pilihan ini kemudian.`,
    marketingWhatsApp: 'Tawaran melalui WhatsApp',
    marketingSms: 'Tawaran melalui SMS',
    marketingAnswers: { yes: 'Ya', no: 'Tidak' },
    marketingRequired: 'Sila pilih ya atau tidak.',
    agreement: 'Dengan mendaftar, anda mengesahkan bahawa anda telah membaca notis privasi.',
    submit: 'Sertai',
    submitting: 'Sedang mendaftar',
    erasedTitle: 'Nombor ini tidak boleh menyertai lagi',
    erasedBody: 'Keahlian pernah didaftarkan dengan nombor ini dan butirannya telah dipadam. Baucar alu-aluan terhad kepada satu bagi setiap nombor telefon, jadi nombor ini tidak boleh menerimanya lagi.',
    linkInvalidTitle: 'Pautan ini tidak sah',
    linkInvalidBody: 'Sila minta pautan baharu daripada pihak restoran.',
    linkInvalid: 'Pautan ini tidak sah. Sila minta pautan baharu daripada pihak restoran.',
  },
  cashbackTerms: {
    title: 'Terma pulangan tunai',
    updatedOn: (date) => `Kemas kini terakhir ${date}`,
    none: 'Belum ada terma pulangan tunai.',
    failed: 'Terma pulangan tunai tidak dapat dimuatkan. Sila cuba lagi.',
  },
  privacy: {
    title: 'Notis privasi',
    lead: (controller, registration) => `${capitalised(controller)}${registration === null ? '' : ` (${registration.legalName}, no. pendaftaran\u00a0${registration.number})`} memberikan notis ini kepada anda di bawah Akta Perlindungan Data Peribadi 2010 Malaysia. Notis ini menerangkan apa yang kami kumpul apabila anda menyertai sebagai ahli, sebabnya, dan apa yang boleh anda lakukan.`,
    sections: (controller, registration) => [
      {
        heading: 'Apa yang kami kumpul',
        paragraphs: [
          'Semasa menyertai: nombor telefon bimbit, nama, jantina dan tarikh lahir (termasuk tahun) anda. Kami mengesahkan nombor anda dengan kod sekali guna yang dihantar kepadanya melalui SMS.',
          'Kami juga merekodkan bahasa halaman tempat anda menyertai, pautan atau kod QR yang anda gunakan untuk menyertai, kod jemputan yang anda taip, dan jawapan anda tentang tawaran melalui WhatsApp dan SMS.',
          'Semasa anda menggunakan keahlian: baucar yang anda terima dan gunakan, setiap lawatan apabila kakitangan mencari anda di kaunter, bersama cawangan dan masanya, dan rakan yang menyertai melalui pautan jemputan anda.',
          'Kami tidak meminta e-mel, nombor kad pengenalan, alamat atau agama anda, dan kami tidak mengumpul data peribadi sensitif, seperti kesihatan atau kepercayaan politik atau agama anda.',
        ],
      },
      {
        heading: 'Mengapa kami menggunakannya',
        paragraphs: [
          'Untuk menguruskan keahlian anda: untuk log masuk, memberi baucar anda, menyemaknya di kaunter, dan memastikan setiap nombor telefon bimbit hanya mendapat baucar alu-aluan sekali.',
          'Untuk memahami ahli kami secara keseluruhan, mengikut umur dan jantina, supaya kami dapat merancang menu, cawangan dan tawaran kami.',
          'Untuk memilih tawaran yang sesuai dengan anda, seperti hadiah hari jadi atau tawaran untuk pelanggan tetap, berdasarkan lawatan dan baucar anda.',
          'Untuk menghantar tawaran melalui WhatsApp atau SMS, hanya melalui saluran yang anda setujui, dalam bahasa yang anda gunakan semasa menyertai.',
          'Untuk menyimpan rekod yang dikehendaki oleh undang-undang, dan untuk mengesan dan menghalang penyalahgunaan baucar.',
        ],
      },
      {
        heading: 'Dengan siapa kami berkongsi',
        paragraphs: [
          'Kami tidak menjual data anda. Kami hanya berkongsinya dengan syarikat yang mengendalikan perkhidmatan untuk kami, di bawah kontrak, dan setiap satu hanya mendapat apa yang diperlukannya: pembekal sistem keahlian kami; Google Cloud, yang menempatkannya di Singapura, jadi data anda disimpan di luar Malaysia; pembekal SMS yang menghantar kod sekali guna dan tawaran SMS anda; dan WhatsApp (Meta), hanya jika anda bersetuju menerima tawaran melalui WhatsApp.',
          'Kami memberikan data anda kepada pihak berkuasa hanya apabila dikehendaki oleh undang-undang.',
        ],
      },
      {
        heading: 'Berapa lama kami menyimpannya',
        paragraphs: [
          'Kami menyimpan butiran anda selagi anda menjadi ahli. Apabila anda meminta kami memadamnya, kami memadam nombor telefon bimbit, nama, jantina dan tarikh lahir anda. Kami hanya menyimpan kod sehala yang dibuat daripada nombor anda, yang tidak boleh ditukar semula kepada nombor itu, supaya nombor yang sama tidak boleh mendapat baucar alu-aluan sekali lagi.',
          'Sejarah lawatan dan baucar anda kekal, tanpa dikaitkan dengan sebarang nama atau nombor, supaya kami dapat mengira prestasi tawaran kami. Log setiap permintaan kepada sistem kami tidak mengandungi butiran peribadi dan dipadam selepas 3 tahun.',
        ],
      },
      {
        heading: 'Pilihan dan hak anda',
        paragraphs: [
          'Setiap soalan dalam borang mesti dijawab untuk menyertai, kecuali kod jemputan. Jika anda membiarkan satu kosong, anda tidak boleh menyertai.',
          `Tawaran melalui WhatsApp dan SMS adalah pilihan anda, setiap satu secara berasingan, dan menjawab tidak tidak menghalang anda daripada menyertai. Untuk menghentikan mana-mana satu pada bila-bila masa, beritahu kakitangan di mana-mana cawangan${registration === null ? '' : ' atau tulis kepada kami'}.`,
          `Anda boleh meminta ${controller} untuk melihat data anda, membetulkannya, memberi anda salinannya, atau memadamnya, dan anda boleh menarik balik persetujuan anda pada bila-bila masa. ${registration === null ? 'Beritahu kakitangan di mana-mana cawangan' : 'Tulis kepada kami di alamat di bawah'}; kami menjawab dalam masa 21 hari. Menarik balik persetujuan untuk menyimpan data anda menamatkan keahlian anda.`,
          'Anda juga boleh membuat aduan kepada Jabatan Perlindungan Data Peribadi (JPDP).',
        ],
      },
      {
        heading: 'Cara menghubungi kami',
        paragraphs: [
          ...(registration === null ? [`Hubungi kakitangan di mana-mana cawangan ${controller}.`] : [`${registration.legalName} (no. pendaftaran\u00a0${registration.number})`, registration.address]),
          'Kami mungkin mengemas kini notis ini; versi yang anda persetujui direkodkan semasa anda menyertai. Notis ini dalam bahasa Inggeris, Melayu dan Cina; jika terdapat perbezaan, versi bahasa Inggeris diguna pakai. Kemas kini terakhir 29 Oktober 2026.',
        ],
      },
    ],
  },
  members: {
    title: 'Ahli',
    codesPaused: (budget) => `Had kod pendaftaran hari ini (${budget}) telah habis digunakan. Kod pendaftaran baharu dihentikan sehingga esok, atau sehingga anda menaikkan had.`,
    codesNearing: (used, budget) => `${used} daripada ${budget} kod pendaftaran hari ini telah digunakan. Apabila had dicapai, kod pendaftaran baharu dihentikan sehingga esok.`,
    codesNotDelivered: (failed, tried) => `${failed} daripada ${tried} kod log masuk hari ini tidak dapat dihantar. Pelanggan boleh meminta kod baharu dengan segera. Jika jumlah ini terus meningkat, perkhidmatan SMS mungkin terganggu.`,
    undelivered: {
      open: 'Lihat pendaftaran berkenaan',
      title: 'Kod tidak dapat dihantar hari ini',
      lead: 'Setiap pendaftaran yang kodnya tidak dapat dihantar hari ini, dengan percubaan gagal terakhirnya. Nombor telefon disembunyikan sebahagiannya.',
      columns: { phone: 'Telefon', time: 'Masa', reason: 'Sebab', source: 'Sumber', since: 'Selepas itu' },
      reasons: {
        'gateway down': 'Perkhidmatan SMS terganggu',
        'number rejected': 'Nombor ditolak oleh perkhidmatan SMS',
        'channel not configured': 'Penghantaran SMS belum disediakan',
        'timed out': 'Perkhidmatan SMS tidak menjawab',
        'no phone on record': 'Tiada nombor telefon dalam rekod',
      },
      since: { joined: 'Telah menyertai', gotCode: 'Menerima kod kemudian', noCode: 'Tiada kod sejak itu' },
      noPhone: 'Tidak lagi disimpan',
      more: (count) => `dan ${count} lagi`,
    },
    refresh: 'Muat semula',
    refreshing: 'Memuat semula',
    totalMembers: 'Jumlah ahli',
    bySource: 'Mengikut sumber',
    byDate: 'Mengikut tarikh sertai',
    funnel: 'Pendaftaran',
    funnelStarted: 'Meminta kod',
    funnelSent: 'Kod dihantar',
    funnelJoined: 'Menyertai',
    funnelNotDelivered: 'Kod tidak dapat dihantar',
    funnelWrongCodes: 'Kod salah dimasukkan',
    noMembers: 'Belum ada ahli. Ahli akan dipaparkan di sini sebaik sahaja seseorang menyertai.',
    noData: 'Belum ada data',
    columns: { member: 'Ahli', phone: 'Telefon', source: 'Sumber', joined: 'Tarikh menyertai', whatsApp: 'WhatsApp', sms: 'SMS', visits: 'Lawatan', lastVisit: 'Lawatan terakhir', since: 'Sejak lawatan terakhir', mostVisited: 'Paling kerap dilawati', gender: 'Jantina', age: 'Umur' },
    never: 'Belum pernah',
    noValue: '-',
    sinceDays: (days, count) => (days <= 0 ? 'Hari ini' : `${count(days)} hari`),
    unknownOutlet: 'Cawangan tidak diketahui',
    revealing: 'Memuatkan',
    revealFailed: 'Tidak dapat dimuatkan',
    summary: (total, week, count) => [{ figure: count(total) }, ' ahli, ', { figure: count(week) }, ' menyertai dalam 7 hari lepas.'],
    kpiWeek: 'Menyertai, 7 hari lepas',
    kpiWeekNote: (from) => `Sejak ${from}`,
    kpiConversion: 'Kadar pendaftaran',
    kpiConversionNote: (joined, asked) => `${joined} menyertai daripada ${asked} yang meminta kod`,
    kpiConsent: 'Setuju menerima tawaran',
    kpiConsentNote: (shown) => `WhatsApp atau SMS, daripada ${shown} dipaparkan`,
    search: 'Cari nama, telefon atau no. ahli',
    sourceFilter: 'Sumber',
    allSources: 'Semua sumber',
    filters: {
      label: 'Penapis',
      clear: 'Kosongkan penapis',
      done: (shown) => `Papar ${shown}`,
      medium: 'Datang melalui',
      allMediums: 'Semua cara',
      noMedium: 'Tiada tag',
      country: 'Negara',
      allCountries: 'Semua negara',
      gender: 'Jantina',
      allGenders: 'Semua jantina',
      age: 'Umur',
      allAges: 'Semua umur',
      band: (from, to) => (from === 0 && to !== null ? `Bawah ${String(to + 1)}` : to === null ? `${String(from)} ke atas` : `${String(from)} hingga ${String(to)}`),
      birthMonth: 'Bulan lahir',
      allMonths: 'Semua bulan',
      joinedFrom: 'Menyertai dari',
      joinedUntil: 'Menyertai hingga',
      lastVisit: 'Lawatan terakhir',
      lastOutlet: 'Cawangan terakhir',
      spend: 'Jumlah perbelanjaan',
      soonLead: 'Memerlukan bil kiosk',
    },
    export: {
      label: 'Eksport ke Excel',
      busy: 'Mengeksport',
      failed: 'Senarai ahli tidak dapat dieksport. Sila cuba lagi.',
      fileName: (date) => `Ahli ${date}`,
      birthdayNoYear: (day, month) => `${String(day)} ${month}`,
      columns: { memberNumber: 'No. ahli', name: 'Nama', phone: 'Telefon', gender: 'Jantina', yearOfBirth: 'Tahun lahir', birthday: 'Tarikh lahir', country: 'Negara', level: 'Tahap keahlian', cashback: (symbol) => `Pulangan tunai (${symbol})`, source: 'Sumber', medium: 'Datang melalui', utmCampaign: 'Kempen UTM', recruitmentStore: 'Kedai perekrutan', joined: 'Menyertai', whatsApp: 'Tawaran melalui WhatsApp', sms: 'Tawaran melalui SMS', vouchers: 'Baucar', used: 'Digunakan', visits: 'Lawatan', lastVisit: 'Lawatan terakhir', lastOutlet: 'Cawangan terakhir', daysSince: 'Hari sejak lawatan terakhir', mostVisited: 'Cawangan paling kerap dilawati' },
    },
    showing: (shown, loaded) => `${shown} daripada ${loaded} dipaparkan`,
    noMatch: 'Tiada ahli yang dipaparkan sepadan. Tukar carian, atau papar lebih banyak ahli.',
    open: (name) => `Buka ${name}`,
    erasedOn: (date) => `Dipadam pada ${date}`,
    withdrawnOn: (date) => `Ditarik balik pada ${date}`,
    withdraw: {
      button: (channel) => `Tarik balik tawaran melalui ${channel}`,
      ask: (channel, name) => `Hentikan tawaran melalui ${channel} kepada ${name ?? 'ahli ini'}? Tiada lagi tawaran akan dihantar kepada ${name ?? 'ahli ini'} melalui ${channel}. Tindakan ini tidak boleh dibatalkan: tawaran melalui ${channel} tidak boleh dihidupkan semula untuk ahli ini.`,
      yes: (channel) => `Hentikan tawaran melalui ${channel}`,
      keep: 'Kekalkan',
      busy: 'Menghentikan',
      stopped: (channel, name) => `Tawaran melalui ${channel} telah dihentikan untuk ${name ?? 'ahli ini'}.`,
      already: (channel) => `Tawaran melalui ${channel} sudah dihentikan untuk ahli ini.`,
      erased: 'Ahli ini telah dipadam, jadi tiada tawaran dihantar kepadanya.',
      notFound: 'Ahli ini tidak dijumpai. Cari semula.',
      notAllowed: 'Hanya pemilik atau pengurus operasi boleh menghentikan tawaran ahli.',
      failed: 'Tidak dapat menghentikan tawaran. Cuba lagi.',
    },
    showPhone: (name) => `Tunjukkan nombor telefon penuh ${name}`,
    hidePhone: (name) => `Sembunyikan nombor telefon penuh ${name}`,
    phoneFailed: 'Nombor tidak dapat ditunjukkan. Sila cuba lagi.',
    sheet: {
      profile: 'Profil',
      memberNumber: 'No. ahli',
      phone: 'Telefon',
      gender: 'Jantina',
      yearOfBirth: 'Tahun lahir',
      country: 'Negara',
      medium: 'Datang melalui',
      campaign: 'Kempen UTM',
      name: 'Nama',
      source: 'Sumber',
      joined: 'Menyertai',
      offers: 'Tawaran melalui',
      yes: 'Ya',
      no: 'Tidak',
      vouchers: 'Baucar',
      vouchersCount: (given, used) => `${String(given)} dimiliki · ${String(used)} digunakan`,
      vouchersLoading: 'Memuatkan baucar',
      vouchersFailed: 'Tidak dapat memuatkan baucar.',
      noVouchers: 'Belum ada baucar.',
      points: 'Mata',
      pointsLead: 'Mata yang diperoleh setiap lawatan, dan baki untuk dibelanjakan.',
      tier: 'Tahap',
      tierLead: 'Tahap ahli dan keistimewaan yang diperoleh.',
      visits: 'Lawatan',
      visitsCount: (visits, count) => `${count(visits)} lawatan`,
      lastVisit: 'Lawatan terakhir',
      mostVisited: 'Paling kerap dilawati',
      noVisits: 'Belum ada lawatan. Satu lawatan ialah QR ahli diimbas di stesen juruwang.',
    },
    noName: 'Tidak diberi',
    erased: 'Dipadam',
    showMore: 'Papar lagi',
    loading: 'Memuatkan',
    loadFailed: 'Tidak dapat memuatkan ahli.',
    retry: 'Cuba lagi',
    shareTitle: 'Pautan pendaftaran',
    shareLead: 'Buat pautan untuk poster, kod QR atau kempen. Setiap orang yang menyertai melaluinya disenaraikan dengan tag sumbernya.',
    shareTagLabel: 'Tag sumber',
    shareTagHint: 'Tempat pautan diletakkan, contohnya hoarding atau poster-a.',
    shareTagInvalid: 'Gunakan huruf kecil, digit dan sengkang, sehingga 40 aksara, contohnya poster-a.',
    shareEmpty: 'Taip tag sumber untuk mendapatkan pautannya.',
    shareCopy: 'Salin pautan',
    shareCopied: 'Disalin',
    shareCopyFailed: 'Pautan tidak dapat disalin. Pautan telah dipilih: sila salin sendiri.',
    shareQrLabel: (link) => `Kod QR untuk ${link}`,
    shareQrHint: 'Imbas dengan kamera telefon untuk membuka pautan.',
  },
  channels: {
    whatsApp: 'WhatsApp',
    sms: 'SMS',
  },
  member: {
    title: 'Keahlian anda',
    welcomeJoined: (name) => (name === null ? 'Selamat datang, anda kini ahli kami' : `Selamat datang sebagai ahli ${name}`),
    welcomeBack: 'Selamat kembali',
    qrTitle: 'QR ahli anda',
    qrLabel: 'Kod QR ahli anda',
    qrScan: { open: 'Besarkan kod ahli saya', hint: 'Ketik kod untuk membesarkannya', title: 'Kod ahli anda', brightness: 'Naikkan kecerahan skrin anda, kemudian pegang kod dengan stabil di bawah pengimbas.' },
    vouchersTitle: 'Baucar saya',
    loading: 'Memuatkan baucar anda',
    loadFailed: 'Maaf, baucar anda tidak dapat dimuatkan.',
    noVouchers: 'Tiada baucar buat masa ini.',
    endedTitle: (count) => `Telah digunakan dan tamat (${String(count)})`,
    entered: 'Baucar daripada QR yang anda imbas kini milik anda.',
    cardLimit: 'Anda telah mencapai had tuntutan kad bagi kempen ini. Kad ini masih belum digunakan.',
    campaignTaken: 'Anda telah menerima ganjaran untuk kempen ini.',
    cashback: {
      added: (amount, tier) => `Pulangan tunai ${amount} telah ditambah ke akaun anda.${tier === null ? '' : ` Kadar ${tier}.`}`,
      none: 'Pesanan anda telah ditambah ke akaun anda. Tiada pulangan tunai diperoleh.',
      yours: 'Pulangan tunai pesanan ini sudah ada dalam akaun anda.',
      test: 'Ini pesanan ujian, jadi tiada pulangan tunai ditambah.',
      expired: (hours) => `Pulangan tunai ini telah tamat tempoh. Tambahkannya dalam masa ${String(hours)} jam selepas membayar.`,
      refused: {
        'not a member': 'Log masuk semula untuk menambah pulangan tunai ini.',
        'member erased': 'Akaun ini telah dipadam, jadi ia tidak boleh menerima pulangan tunai.',
        'unknown reward code': 'QR ini tidak mengandungi sebarang pulangan tunai.',
        'already collected': 'Pulangan tunai ini sudah ditambah ke akaun lain.',
      },
    },
    enterRateLimited: 'Terlalu banyak cubaan sebentar tadi. Sila tunggu seminit dan imbas semula.',
    enterRefused: {
      'not a member': 'Telefon ini belum log masuk ke akaun ahli.',
      'member erased': 'Akaun ahli ini telah dipadam.',
      'offer not in campaign': 'Baucar bagi QR ini tidak lagi ditawarkan.',
      'already entered': 'Anda sudah mempunyai baucar daripada QR ini.',
      'campaign not open': 'Baucar daripada QR ini tidak tersedia buat masa ini.',
      'campaign ended': 'Tempoh tuntutan baucar bagi QR ini telah tamat.',
      'campaign full': 'Semua baucar bagi QR ini telah diedarkan.',
      'over budget': 'Semua baucar bagi QR ini telah diedarkan.',
      'draw used': 'QR ini telah digunakan.',
      'card used': 'Kad ini telah digunakan.',
      'card void': 'Kad ini tidak sah lagi.',
    },
    drawRefused: {
      'not a member': 'Telefon ini belum log masuk ke akaun ahli.',
      'member erased': 'Akaun ahli ini telah dipadam.',
      'already entered': 'Anda telah menerima ganjaran daripada cabutan ini. Satu ganjaran bagi setiap orang.',
      'draw used': 'QR ini telah digunakan. Sila tekan butang semula untuk mendapatkan QR baharu.',
      'card used': 'Kad ini telah digunakan.',
      'card void': 'Kad ini tidak sah lagi.',
      'campaign not open': 'Cabutan tidak dijalankan buat masa ini.',
      'campaign ended': 'Cabutan ini telah tamat.',
      'campaign full': 'Semua ganjaran bagi cabutan ini telah diberikan.',
      'over budget': 'Semua ganjaran bagi cabutan ini telah diberikan.',
    },
    withheld: {
      'campaign not open': 'Baucar daripada QR yang anda imbas tidak tersedia buat masa ini.',
      'campaign ended': 'Tempoh tuntutan baucar bagi QR yang anda imbas telah tamat.',
      'campaign full': 'Semua baucar bagi QR yang anda imbas telah diedarkan.',
      'over budget': 'Semua baucar bagi QR yang anda imbas telah diedarkan.',
      'already entered': 'Anda telah menerima ganjaran daripada cabutan ini. Satu ganjaran bagi setiap orang.',
      'draw used': 'QR ini telah digunakan, jadi tiada ganjaran diberikan. Sila tekan butang semula untuk mendapatkan QR baharu.',
      'card used': 'Kad ini telah digunakan, jadi tiada ganjaran diberikan.',
      'card void': 'Kad ini tidak sah lagi, jadi tiada ganjaran diberikan.',
    },
    inviteTitle: 'Jemput rakan',
    inviteCodeLabel: 'Kod jemputan anda',
    inviteLead: (rewardsYou) => `Sila kongsi pautan anda atau berikan kod jemputan kepada rakan untuk digunakan semasa mendaftar.${rewardsYou ? ' Ganjaran jemputan akan dipaparkan dalam senarai baucar anda.' : ''}`,
    inviteCount: (joined, rewards) => `${String(joined)} rakan telah mendaftar${rewards === null ? '' : ` · ${String(rewards)} ganjaran`}`,
    inviteWhatsApp: 'Kongsi melalui WhatsApp',
    inviteCopy: 'Salin pautan saya',
    inviteCopyCode: 'Salin kod saya',
    inviteCodeCopied: 'Kod disalin',
    inviteMessage: (link, code, name) => `${name === null ? 'Sertai sebagai ahli' : `Sertai keahlian ${name}`} melalui pautan saya: ${link}\n\nAtau masukkan kod jemputan saya ${code} semasa mendaftar.`,
    notYou: 'Bukan anda?',
    signOut: 'Log keluar daripada telefon ini',
    replaced: 'QR ahli anda telah dipindahkan ke telefon lain. Sila log masuk semula untuk menggunakannya di sini.',
    signInTitle: 'Jadi Ahli KM',
    signInLead: 'Sila log masuk dengan nombor telefon anda untuk melihat QR ahli dan baucar anda.',
    signIn: 'Log masuk',
    signingIn: 'Sedang log masuk',
    notMemberTitle: 'Nombor ini belum menjadi ahli',
    notMemberBody: 'Sila daftar dengan nombor ini untuk mendapatkan baucar anda.',
    joinNow: 'Sertai sekarang',
    standingTitle: 'Tahap dan pulangan tunai saya',
    tierLabel: 'Tahap',
    tiersTitle: 'Tahap ahli',
    tiersLead: 'Lebih banyak anda berbelanja dalam setahun, lebih banyak pulangan tunai yang anda terima pada setiap kunjungan.',
    tierFree: 'Percuma apabila anda mendaftar',
    tierReach: (amount) => `Belanja ${amount} dalam setahun`,
    tierYou: 'Anda',
    tierRateLabel: 'pulangan tunai',
    tiersHowTitle: 'Cara ia berfungsi',
    tiersHow: ['"Setahun" bermaksud perbelanjaan anda dalam 365 hari terakhir.', 'Capai jumlah tersebut dan anda akan terus naik tahap.', 'Pulangan tunai dikreditkan ke dompet anda untuk digunakan pada kunjungan seterusnya.'],
    tiersExample: (meal, tier, cashback) => `Contohnya, ahli tahap ${tier} menerima pulangan tunai ${cashback} untuk hidangan berharga ${meal}.`,
    greeting: { morning: 'Selamat pagi,', afternoon: 'Selamat petang,', evening: 'Selamat malam,' },
    inviteHeadline: 'Makanan sedap lebih seronok bersama rakan',
    // Draft: waits on the client's native check.
    inviteArtHeadline: 'Bawa Kaki, Kongsi KM Bersama',
    inviteBlurb: (name, { to, trigger }) => {
      const when = trigger === 'on sign-up' ? 'apabila mereka menyertai' : 'apabila mereka menggunakan baucar pertama';
      const reward = to === 'both' ? 'Anda berdua akan menerima ganjaran.' : to === 'invitee' ? `Rakan anda akan menerima ganjaran ${when}.` : `Anda akan menerima ganjaran apabila rakan ${trigger === 'on sign-up' ? 'menyertai' : 'menggunakan baucar pertama mereka'}.`;
      return `Jemput rakan untuk menyertai ${name ?? 'kami'}. ${reward}`;
    },
    cashbackLabel: 'Pulangan tunai',
    cashbackInfoLabel: 'Cara pulangan tunai berfungsi',
    cashbackTermsTitle: 'Pulangan tunai',
    cashbackFullTerms: 'Baca terma lengkap',
    memberNumber: 'No. ahli',
    referralCode: 'Kod jemputan',
    cardRow: 'Kad ahli saya',
    cardRowSub: 'QR ahli anda dalam saiz lebih besar untuk diimbas',
    cardLarge: 'Kod QR ahli anda yang dibesarkan',
    vouchersRowSub: (usable) => `${String(usable)} boleh digunakan`,
    storeRow: 'Kedai Ganjaran',
    storeRowSub: 'Tebus ganjaran dengan mata',
    ready: (count, format) => `${format(count)} tersedia`,
    fromReferral: 'Terima kasih kerana menjemput rakan',
    fromReferred: 'Ganjaran pendaftaran melalui jemputan rakan',
    termsUpdated: (date) => `Terma dikemas kini pada ${date}`,
    voucherReference: (reference) => `Rujukan ${reference}`,
    more: 'Manfaat lain untuk ahli',
  },
  lookup: {
    title: 'Cari ahli',
    phoneLabel: 'Telefon atau nombor ahli',
    phoneHint: ({ example, abroadExample }) => `Telefon seperti ${example} atau ${abroadExample}, atau nombor ahli seperti 100023`,
    phoneInvalid: ({ example, abroadExample }) => `Masukkan nombor telefon, contohnya ${example} atau ${abroadExample}, atau nombor ahli, contohnya 100023.`,
    phoneOnlyLabel: 'Nombor telefon',
    phoneOnlyHint: ({ example, abroadExample }) => `Telefon seperti ${example} atau ${abroadExample}`,
    phoneOnlyInvalid: ({ example, abroadExample }) => `Masukkan nombor telefon, contohnya ${example} atau ${abroadExample}.`,
    numberByPhone: 'Cari ahli melalui nombor telefon di sini. Di stesen juruwang, imbas QR ahli.',
    find: 'Cari',
    finding: 'Mencari',
    notFound: 'Tiada ahli dengan nombor ini.',
    erased: 'Ahli ini telah dipadam.',
    joined: (date, source) => `Menyertai ${date} melalui ${source}`,
    memberNumber: (number) => `No. ahli ${number}`,
    noName: 'Tiada nama diberi',
    vouchers: 'Baucar',
    noVouchers: 'Belum ada baucar.',
    clear: 'Kosongkan',
    failed: 'Ahli tidak dapat dicari. Sila cuba lagi.',
  },
  unlock: {
    open: 'Buka kunci telefon',
    title: 'Buka kunci telefon',
    lead: 'Pelanggan yang memasukkan terlalu banyak kod salah, atau meminta terlalu banyak kod, tidak akan menerima kod daftar baharu untuk seketika, atau sehingga esok. Buka kunci nombor mereka supaya mereka boleh meminta kod baharu sekarang. Buka kunci ini direkodkan di bawah nama anda.',
    phoneLabel: 'Nombor telefon',
    phoneInvalid: ({ example, abroadExample }) => `Masukkan nombor telefon, contohnya ${example} atau ${abroadExample}.`,
    submit: 'Buka kunci',
    busy: 'Membuka kunci',
    done: (phone, time) => `${phone} telah dibuka kunci. Mereka boleh meminta kod baharu sekarang. Direkodkan di bawah nama anda pada ${time}.`,
    notLocked: 'Nombor ini tidak dikunci. Ia boleh meminta kod sekarang.',
    failed: 'Tidak dapat membuka kunci nombor ini. Cuba lagi.',
  },
  redeem: {
    title: 'Tebus',
    outletLabel: 'Cawangan',
    outletPick: 'Pilih cawangan',
    outletMissing: 'Pilih cawangan tempat peranti ini berada.',
    noOutlets: 'Kumpulan ini belum mempunyai cawangan. Pengurus perlu menambahnya dahulu.',
    setupTitle: 'Sediakan stesen juruwang ini',
    setupLead: 'Pilih cawangan tempat peranti ini berada, sekali sahaja. Selepas itu kakitangan hanya mengimbas dan menebus di sini, dan setiap penebusan merekodkan cawangan ini.',
    stationName: 'Nama stesen',
    stationNameHint: 'Contohnya Juruwang depan.',
    stationNameMissing: 'Namakan stesen ini, contohnya Juruwang depan.',
    setupSubmit: 'Guna peranti ini di sini',
    settingUp: 'Sedang menyediakan',
    setupCancel: 'Batal',
    setupFailed: 'Peranti ini tidak dapat disediakan. Sila cuba lagi.',
    setupMoved: 'Stesen ini sudah disediakan di cawangan lain. Pilih cawangan itu, atau sediakan stesen baharu.',
    stationAt: (outlet, station) => `${outlet} · ${station}`,
    change: 'Tukar',
    stationGone: 'Peranti ini bukan lagi stesen juruwang. Sila sediakannya semula.',
    scanTitle: 'Imbas QR ahli',
    scanLead: 'Ahli membuka halaman ahli mereka dan menunjukkan QR.',
    startCamera: 'Imbas dengan kamera',
    stopCamera: 'Hentikan kamera',
    cameraUnavailable: 'Kamera tidak tersedia. Guna pengimbas, atau benarkan kamera untuk halaman ini.',
    passLabel: 'QR ahli',
    passHint: 'Pengimbas QR akan menaipnya di sini.',
    find: 'Cari ahli',
    finding: 'Mencari ahli',
    unknownPass: 'Ini bukan QR ahli, atau QR telah dipindahkan ke telefon lain. Sila minta ahli membuka semula halaman ahli mereka.',
    memberTitle: (who) => `Ahli: ${who}`,
    noName: 'tiada nama diberi',
    noVouchers: 'Ahli ini tiada baucar untuk digunakan.',
    choose: 'Baucar untuk digunakan',
    redeem: (foodOnly) => (foodOnly === null ? 'Tebus' : foodOnly ? 'Tebus · makanan sahaja, satu setiap bil' : 'Tebus · satu setiap bil'),
    redeeming: 'Menebus',
    redeemed: 'Ditebus',
    redeemedAt: (outlet, time) => `Di ${outlet}, ${time}`,
    nextCustomer: 'Pelanggan seterusnya',
    askManager: 'Peranti ini belum menjadi stesen juruwang. Pengurus restoran perlu log masuk di sini sekali untuk menyediakannya bagi cawangannya.',
    loadFailed: 'Tidak dapat memuatkan cawangan.',
    refused: {
      'scan the member QR again': 'Sila imbas QR ahli semula: imbasan itu telah melebihi 15 minit, atau dibuat di stesen lain.',
      'one voucher per visit': 'Lawatan ini telah menggunakan baucar. Satu baucar bagi setiap lawatan.',
      "not this member's voucher": 'Baucar ini milik ahli lain.',
      'already redeemed': 'Baucar ini telah digunakan.',
      revoked: 'Baucar ini telah ditarik balik.',
      'not valid yet': 'Baucar ini belum boleh digunakan.',
      expired: 'Baucar ini telah tamat.',
      'outside its days and hours': 'Baucar ini tidak boleh digunakan sekarang. Sila semak hari dan waktunya.',
      'another outlet': 'Baucar ini untuk cawangan lain. Sila semak di mana baucar ini boleh digunakan.',
      'another brand': 'Baucar ini untuk cawangan jenama lain.',
    },
  },
  campaigns: {
    title: 'Kempen',
    summary: (open, ended, shown, given, used, count) => [
      { figure: count(open) },
      ' kempen dibuka',
      ...(ended > 0 && shown ? [' dan ', { figure: count(ended) }, ' tamat'] : []),
      ', ',
      { figure: count(given) },
      ' baucar diberikan, ',
      { figure: count(used) },
      ' digunakan.',
      ...(ended > 0 && !shown ? [' ', { figure: count(ended) }, ' kempen tamat tidak ditunjukkan.'] : []),
    ],
    showEnded: (ended, count) => `Tunjuk yang tamat (${count(ended)})`,
    allEnded: 'Semua kempen telah tamat. Tandakan Tunjuk yang tamat untuk melihatnya.',
    details: 'Butiran',
    live: (count, format) => `${format(count)} aktif`,
    newCampaign: 'Kempen baharu',
    loading: 'Memuatkan',
    loadFailed: 'Tidak dapat memuatkan kempen.',
    retry: 'Cuba lagi',
    none: 'Belum ada kempen.',
    noOnJoin: 'Ahli baharu tidak mendapat baucar: tiada kempen dibuka yang memberi baucar semasa menyertai.',
    managersOnly: 'Kempen dan keputusannya hanya untuk pengurus.',
    makeOnJoin: 'Buat baucar penyertaan',
    open: 'Dibuka',
    ended: 'Tamat',
    starts: (date) => `Bermula ${date}`,
    kind: { 'on join': 'Semasa menyertai', 'by link': 'QR acara', 'by draw': 'Cabutan stesen baucar', 'by card': 'Kad bercetak', referral: 'Jemput rakan', 'to audience': 'Kepada kumpulan sasaran', 'by game': 'Permainan teka berat mangkuk' },
    gives: (vouchers, rule) => (vouchers.length === 1 ? (vouchers[0] ?? '') : rule === 'random one' ? `satu secara rawak daripada ${vouchers.join(', ')}` : vouchers.join(' + ')),
    givesPerCard: (vouchers) => (vouchers.length === 1 ? (vouchers[0] ?? '') : `satu bagi setiap kad: ${vouchers.join(', ')}`),
    drawn: (pressed, claimed, count) => `${count(pressed)} tekanan di stesen, ${count(claimed)} dituntut.`,
    station: 'Stesen baucar',
    taken: 'diambil',
    and: ', ',
    used: (rate) => `digunakan, ${rate} daripada yang diambil.`,
    valueUsed: 'nilai muka digunakan.',
    given: (given, count) => `Diberikan: ${given.map((one) => `${count(one.count)} × ${one.what}`).join(', ')}`,
    usedSplit: (used, count) => `Digunakan: ${used.map((one) => `${count(one.count)} × ${one.what}`).join(', ')}`,
    turnedAway: (count) => `${String(count)} ditolak: penuh, melebihi bajet atau ditutup`,
    cardsTurnedAway: (count) => `${String(count)} ditolak kerana kad sudah digunakan atau tidak sah`,
    lift: (treated, holdout) => `Datang semula: ${treated} dengan baucar, ${holdout} tanpa baucar`,
    showQr: 'QR dan pautan',
    cards: 'Kad dan keputusan',
    end: 'Tamatkan',
    endConfirm: 'Tamatkan sekarang',
    ending: 'Menamatkan',
    keep: 'Kekalkan dibuka',
    endFailed: 'Kempen tidak dapat ditamatkan. Sila cuba lagi.',
  },
  eventQr: {
    title: 'Kempen baharu',
    lead: {
      'by link': 'Setiap orang yang mengimbas QR ini akan menyertai atau log masuk, dan mendapat baucarnya sekali.',
      'by draw': 'Stesen baucar di cawangan menunjukkan QR baharu setiap kali butang ditekan: sesiapa yang mengimbasnya akan menyertai atau log masuk dan mendapat apa yang diberi oleh cabutan, satu ganjaran setiap orang.',
      'by card': 'Cetak kad untuk diedarkan dengan tangan, secara rawak jika anda mahu. Setiap kad mempunyai kod QR sendiri yang boleh digunakan sekali: sesiapa yang mengimbasnya akan menyertai atau log masuk dan mendapat baucar julat kad itu.',
      'on join': 'Setiap orang yang menyertai mendapat baucarnya, kecuali jika mereka menyertai melalui QR kempen lain.',
      referral: 'Ahli berkongsi pautan atau kod mereka. Rakan yang menyertai dengannya dikaitkan dengan mereka, dan jemputan itu memberi baucar ini pada masa dan kepada orang yang anda pilih.',
      'by game': 'Pemain permainan teka berat mangkuk memenangi baucar ini mengikut betapa hampir tekaan mereka. Tetapkan baucar bagi setiap tahap ketepatan di halaman tetapan permainan.',
    },
    name: 'Nama',
    nameHint: 'Ahli melihatnya pada baucar, contohnya Minggu pembukaan di TRX.',
    gives: 'Cara ahli mendapatkannya',
    givesBy: { 'by link': 'Imbas QR acara', 'by draw': 'Tekan di stesen baucar', 'by card': 'Kad bercetak', 'on join': 'Setiap orang yang menyertai', referral: 'Jemput rakan', 'by game': 'Permainan teka berat mangkuk' },
    rewardN: (n) => `Baucar ${String(n)}`,
    addReward: 'Tambah baucar lain',
    remove: 'Buang',
    removeReward: (title) => `Buang ${title}`,
    rule: 'Setiap ahli mendapat',
    rules: { all: 'Setiap baucar', 'random one': 'Satu secara rawak, mengikut pemberat' },
    ruleHint: 'Setiap baucar: setiap orang mendapat semuanya. Satu secara rawak: setiap imbasan memberi satu, dan baucar dengan pemberat 3 keluar tiga kali lebih kerap daripada baucar dengan pemberat 1. Untuk mengedarkan kad secara rawak dengan tangan, pilih Kad bercetak di atas.',
    weight: 'Pemberat',
    weightHint: (chance) => (chance === null ? 'Peluangnya ialah pemberatnya daripada jumlah semua pemberat.' : `Peluangnya: ${chance}.`),
    quantity: 'Berapa banyak untuk dikeluarkan',
    quantityHint: 'Apabila jumlah ini sudah diberikan, kempen berhenti memberi baucar ini. Biarkan kosong untuk tiada had.',
    benefit: 'Baucar',
    benefitKind: 'Apa yang diberi',
    benefits: (currency) => ({ 'amount off': `Diskaun ${currency}`, 'percent off': 'Diskaun %', 'free item': 'Item percuma', 'free grams': 'Gram percuma' }),
    amount: (currency) => `Jumlah diskaun (${currency})`,
    percent: 'Peratus diskaun',
    percentCap: (currency) => `Sehingga (${currency})`,
    item: 'Item yang diberi percuma',
    grams: 'Gram yang diberi percuma',
    days: 'Hari boleh digunakan',
    validDays: 'Sah selama (hari)',
    validDaysHint: 'Dikira dari hari ahli mengambilnya, atau dari hari pertamanya jika itu lebih lewat.',
    foodOnly: 'Makanan sahaja, bukan minuman',
    orderTypes: 'Jenis pesanan yang boleh guna baucar',
    orderTypesHint: 'Pilih makan di sini, bungkus atau kedua-duanya. Baucar hanya boleh digunakan untuk jenis pesanan yang dipilih.',
    onePerMember: 'Satu baucar bagi setiap ahli, tanpa mengira QR',
    more: 'Lagi terma',
    hours: 'Waktu boleh digunakan',
    hoursFrom: 'Boleh digunakan dari',
    hoursUntil: 'Boleh digunakan hingga',
    minSpend: (currency) => `Perbelanjaan minimum (${currency})`,
    minGrams: 'Pesanan minimum (gram)',
    startsOn: 'Hari pertama boleh digunakan',
    startsOnHint: 'Ahli boleh memegangnya sebelum itu, contohnya dari hoarding hingga pembukaan.',
    outlets: 'Cawangan yang boleh digunakan',
    outletsHint: 'Biarkan semua tidak ditanda untuk semua cawangan.',
    brands: 'Jenama berkenaan',
    brandsHint: 'Digunakan di cawangan jenama itu, dengan termanya. Biarkan semua tidak ditanda untuk semua jenama.',
    giveFrom: 'Beri dari',
    giveUntil: 'Beri hingga',
    cap: 'Jumlah maksimum baucar diberi',
    capHint: 'Imbasan selepas itu akan dimaklumkan bahawa ia sudah penuh.',
    budget: (currency) => `Bajet (${currency})`,
    budgetHint: 'Nilai muka maksimum yang diberi, dikira semasa baucar diambil.',
    source: 'Nama pautan',
    sourceHint: 'Ahli yang menyertai melalui QR ini disenaraikan dengannya.',
    alsoOn: 'Juga untuk orang yang menyertai melalui',
    alsoOnHint: 'Setiap orang yang mendaftar melalui poster atau halaman mendapatnya. Nyahtanda cara yang anda mahu beri baucarnya sendiri sahaja.',
    routes: { 'event QR': 'QR acara', draw: 'Cabutan stesen baucar', 'printed card': 'Kad bercetak', referral: 'Jemputan rakan' },
    referralWhen: 'Diberi apabila',
    referralWhenBy: { 'on sign-up': 'Rakan menyertai', 'on first redemption': 'Rakan menggunakan baucar pertama' },
    referralTo: 'Siapa yang mendapat',
    referralToBy: { both: 'Kedua-duanya', inviter: 'Ahli yang menjemput', invitee: 'Rakan' },
    perInviter: 'Ganjaran maksimum setiap ahli',
    perInviterHint: 'Jemputan selepas had ini masih mengaitkan rakan, tetapi ahli tidak mendapat apa-apa lagi.',
    cardCount: 'Kad',
    cardLabel: 'Label',
    cardLabelHint: 'Contohnya mesin atau perisa.',
    serials: 'Nombor kad',
    serialsPreview: (total, first, last, count) => `${count(total)} kad, ${first} hingga ${last}`,
    prefix: 'Bermula dengan',
    prefixHint: 'Contohnya KM-TRX-',
    digits: 'Digit',
    firstSerial: 'Nombor pertama',
    perMember: 'Kad yang boleh dituntut seorang ahli',
    perMemberHint: 'Biarkan kosong untuk tiada had.',
    optional: 'pilihan',
    submit: { 'by link': 'Buat QR', 'by draw': 'Buat cabutan', 'by card': 'Buat kad', 'on join': 'Mula memberi', referral: 'Mulakan jemputan', 'by game': 'Buat kempen permainan' },
    submitting: { 'by link': 'Membuat QR', 'by draw': 'Membuat cabutan', 'by card': 'Membuat kad', 'on join': 'Memulakan', referral: 'Memulakan jemputan', 'by game': 'Membuat kempen permainan' },
    cancel: 'Batal',
    invalid: {
      name: 'Beri kempen ini nama.',
      amount: (currency) => `Masukkan jumlah diskaun dalam ${currency}, contohnya 5 atau 2.50.`,
      percent: 'Masukkan peratus dari 1 hingga 100.',
      item: 'Namakan item percuma.',
      grams: 'Masukkan gram percuma, contohnya 100.',
      days: 'Pilih sekurang-kurangnya satu hari.',
      validDays: 'Masukkan bilangan hari, contohnya 7.',
      hours: 'Beri kedua-dua waktu, yang kedua selepas yang pertama.',
      whole: 'Masukkan nombor lebih daripada sifar.',
      until: 'Hari terakhir memberi adalah sebelum hari pertama.',
      source: 'Guna huruf kecil, digit dan sengkang, sehingga 40.',
      cards: 'Masukkan bilangan kad, contohnya 250.',
      perInviter: 'Masukkan nombor dari 1 hingga 100.',
      tooMany: (max, count) => `Satu cetakan membuat paling banyak ${count(max)} kad.`,
      prefix: 'Guna huruf besar, digit dan sengkang, contohnya KM-TRX-.',
      digits: 'Masukkan 1 hingga 8 digit.',
      moreDigits: 'Nombor kad terakhir memerlukan lebih banyak digit.',
      first: 'Masukkan nombor kad pertama, contohnya 1.',
      weight: (max) => `Masukkan nombor bulat dari 1 hingga ${String(max)}.`,
      quantity: (max, count) => `Masukkan nombor bulat dari 1 hingga ${count(max)}, atau biarkan kosong.`,
      orderTypes: 'Pilih makan di sini, bungkus atau kedua-duanya.',
    },
    refused: {
      'source in use': 'Kempen lain sudah menggunakan nama pautan ini. Tukarnya di bawah Lagi terma.',
      'ends before it starts': 'Hari terakhir memberi adalah sebelum hari pertama.',
      'referral campaign open': 'Kempen jemputan lain sedang dibuka. Tamatkannya dahulu: hanya satu boleh berjalan pada satu masa.',
    },
    failed: { 'by link': 'QR tidak dapat dibuat. Sila cuba lagi.', 'by draw': 'Cabutan tidak dapat dibuat. Sila cuba lagi.', 'by card': 'Kad tidak dapat dibuat. Sila cuba lagi.', 'on join': 'Pemberian baucar tidak dapat dimulakan. Sila cuba lagi.', referral: 'Jemputan tidak dapat dimulakan. Sila cuba lagi.', 'by game': 'Tidak dapat membuat kempen permainan. Cuba lagi.' },
    alreadySaved: 'Item ini telah disimpan sebelum perubahan anda. Sila tutup borang dan cari item ini dalam senarai, kemudian suntingnya di sana.',
  },
  voucherStation: {
    title: 'Dapatkan baucar anda',
    brandSub: 'Baucar',
    pressTitle: 'Dapatkan baucar anda',
    pressLead: 'Sila tekan butang, kemudian imbas kod QR dengan kamera telefon anda.',
    press: 'Dapatkan baucar',
    drawing: 'Sedang membuat cabutan',
    scanTitle: 'Imbas dengan telefon anda',
    scanLead: 'Sila buka kamera anda dan halakan ke kod ini. Kod ini boleh digunakan sekali sahaja oleh seorang.',
    qrLabel: 'Kod QR baucar anda',
    left: (seconds) => `Kod ini tamat tempoh dalam ${String(seconds)} s`,
    done: 'Selesai',
    askStaffTitle: 'Sila dapatkan bantuan kakitangan kami',
    offline: 'Maaf, mesin ini tidak dapat berhubung dengan sistem buat masa ini. Kakitangan kami boleh membantu anda.',
    closed: 'Tiada baucar tersedia di mesin ini buat masa ini. Kakitangan kami boleh membantu anda.',
    tryAgain: 'Cuba lagi',
    unsetTitle: 'Peranti ini belum ditetapkan sebagai stesen baucar',
    unsetLead: 'Pengurus restoran perlu log masuk di sini untuk menetapkan cabutan bagi peranti ini.',
    signIn: 'Log masuk untuk menyediakan',
    signInAsManager: 'Log masuk sebagai pengurus restoran',
    setupTitle: 'Sediakan stesen baucar ini',
    setupLead: 'Sila pilih lokasi peranti dan cabutan untuk stesen ini. Apabila tetapan selesai, anda akan dilog keluar dan peranti akan beroperasi secara automatik.',
    campaign: 'Cabutan',
    campaignPick: 'Pilih cabutan',
    campaignMissing: 'Sila pilih cabutan untuk stesen ini.',
    noDraws: 'Tiada cabutan yang dibuka. Sila buat cabutan di halaman kempen dahulu.',
    name: 'Nama stesen',
    nameHint: 'Contohnya Pintu masuk.',
    nameMissing: 'Sila namakan stesen ini, contohnya Pintu masuk.',
    setupSubmit: 'Tetapkan sebagai stesen baucar',
    setupFailed: 'Peranti ini tidak dapat ditetapkan. Sila cuba lagi.',
  },
  stationLink: {
    lead: 'Sila buka pautan ini pada peranti di cawangan, dengan log masuk sebagai pengurus restoran: ia menjadi stesen baucar bagi cabutan ini, dengan satu butang untuk pelanggan.',
  },
  defaultTerms: {
    open: 'Terma lalai',
    title: 'Terma lalai untuk baucar baharu',
    lead: 'Baucar baharu bermula dengan terma ini, dan anda boleh menukarnya untuk baucar itu. Menyimpan di sini hanya mengisi baucar baharu: ia tidak menukar baucar yang sudah dibuat.',
    leadBrands: 'Baucar baharu bermula dengan terma ini: terma jenama itu sendiri untuk baucar jenama tersebut, atau terma untuk semua jenama. Anda boleh menukarnya untuk setiap baucar. Menyimpan di sini hanya mengisi baucar baharu: ia tidak menukar baucar yang sudah dibuat.',
    scope: 'Lalai untuk',
    everyBrand: 'Semua jenama',
    label: 'Terma lalai',
    save: 'Simpan terma lalai',
    saving: 'Menyimpan',
    saved: 'Disimpan. Baucar baharu bermula dengan terma ini.',
    loadFailed: 'Tidak dapat memuatkan terma lalai.',
    failed: 'Terma lalai tidak dapat disimpan. Sila cuba lagi.',
  },
  terms: {
    legend: 'Terma dan syarat',
    hintNew: 'Ahli membaca terma ini bersama baucar ini. Ia bermula sebagai terma lalai anda; tukar untuk baucar ini mengikut keperluan.',
    hintEdit: 'Ahli membaca terma ini bersama baucar ini.',
    line: (n) => `Terma ${String(n)}`,
    remove: (n) => `Buang terma ${String(n)}`,
    add: 'Tambah terma',
  },
  printRuns: {
    lead: 'Setiap kad mempunyai kod QR sendiri yang boleh digunakan sekali. Hantar fail kepada pencetak, atau cetak helaian di sini.',
    leadNone: 'Setiap kad mempunyai kod QR sendiri yang boleh digunakan sekali.',
    loading: 'Memuatkan',
    loadFailed: 'Tidak dapat memuatkan kad.',
    none: 'Belum ada kad dibuat.',
    serials: (first, last) => (first === last ? first : `${first} hingga ${last}`),
    made: (date) => `Dibuat ${date}`,
    cards: 'Kad',
    reward: 'Baucar',
    scanned: 'Diimbas',
    claimed: 'Dituntut',
    used: 'Digunakan',
    voided: 'Dibatalkan',
    download: 'Muat turun untuk pencetak',
    cashCodesOnce: 'Kad baucar tunai. Kodnya diberi sekali sahaja, semasa kumpulan ini dibuat, dan tidak boleh dimuat turun lagi. Jika fail hilang, batalkan kad ini dan buat kumpulan baharu.',
    cashHeldNow: (_cards, count) => `${count} kad sedang digunakan pada pesanan kiosk sekarang.`,
    cashUsedAgain: (_cards, count) => `${count} kali, kad yang sama digunakan pada pesanan kedua. Ini berlaku apabila kiosk terputus sambungan semasa pelanggan membayar. Kedua-dua pesanan mendapat diskaun.`,
    cash: {
      open: 'Kad baucar tunai baharu',
      title: 'Kad baucar tunai baharu',
      page: 'Setiap kad mempunyai kod QR sendiri yang boleh digunakan sekali. Fail untuk pencetak diberi sekali sahaja, semasa kad dibuat.',
      phone: 'Buat kad baucar tunai dari komputer: fail kod diberi sekali sahaja, dan telefon mungkin kehilangannya atau menyegerakkannya ke tempat lain.',
      lead: 'Kad ini ialah baucarnya. Sesiapa yang memegangnya boleh imbas di kiosk tanpa mendaftar. Setiap kad boleh digunakan sekali sahaja dan tiada baki dipulangkan. Jenis kad tidak boleh ditukar selepas kad dibuat.',
      noFixed: 'Kempen ini tiada baucar dengan jumlah tetap, seperti potongan RM50. Hanya baucar begitu boleh dijadikan kad baucar tunai.',
      voucher: 'Baucar pada kad',
      count: 'Bilangan kad',
      prefixHint: 'Permulaan, seperti KM-CV-, dan nombor dicetak pada setiap kad. Ia bukan rahsia.',
      firstDay: 'Hari pertama kad boleh digunakan',
      firstDayHint: 'Biarkan kosong untuk bermula hari ini.',
      lastDay: 'Hari terakhir kad boleh digunakan',
      lastDayHint: 'Kad ditolak mulai hari berikutnya.',
      orderTypes: 'Pesanan yang boleh guna kad',
      orderTypesHint: 'Tandakan makan di sini, bungkus atau kedua-duanya. Kad yang diimbas pada pesanan jenis yang satu lagi akan ditolak. Tarikh dan pilihan ini tidak boleh ditukar selepas kad dibuat.',
      orderType: { 'dine in': 'Makan di sini', takeaway: 'Bungkus' },
      where: (types) => (types.length > 1 ? 'Makan di sini dan bungkus' : types[0] === 'takeaway' ? 'Bungkus sahaja' : 'Makan di sini sahaja'),
      terms: (where, lastDay) => `${where}, hingga ${lastDay}.`,
      check: 'Semak sebelum kad dibuat',
      stat: { cards: 'Kad', each: 'Nilai setiap kad', total: 'Jumlah nilai', first: 'Hari pertama', last: 'Hari terakhir', where: 'Untuk', none: '-' },
      onceLead: 'Kod kad diberi sekali sahaja.',
      once: 'Selepas kad dibuat, anda memuat turun satu fail untuk pencetak. Kami tidak menyimpan kod, jadi fail itu tidak boleh dimuat turun lagi. Jika fail hilang sebelum dicetak, batalkan kad itu dan buat yang baharu.',
      submit: (cards, count) => (cards === null ? 'Buat kad' : `Buat ${count(cards)} kad`),
      submitting: 'Sedang membuat kad',
      cancel: 'Batal',
      ended: 'Kempen ini sudah tamat, jadi kad tidak boleh dibuat untuknya.',
      failed: 'Kad tidak dapat dibuat. Sila cuba lagi.',
      invalid: {
        voucher: 'Pilih baucar dengan jumlah tetap, seperti potongan RM50.',
        count: 'Masukkan bilangan kad, seperti 500.',
        taken: (first, last) => `Kad ${first} hingga ${last} sudah dibuat. Mulakan dari nombor lain.`,
        dayPassed: 'Hari itu sudah berlalu. Pilih hari ini atau hari selepasnya.',
        lastDay: 'Pilih hari terakhir kad boleh digunakan.',
        lastBeforeFirst: 'Hari terakhir lebih awal daripada hari pertama. Pilih hari yang lebih lewat.',
        orderTypes: 'Tandakan makan di sini, bungkus atau kedua-duanya.',
      },
      given: {
        title: 'Muat turun fail untuk pencetak sekarang',
        lead: 'Fail ini satu-satunya salinan kod kad. Jaga seperti wang tunai: hantar kepada pencetak secara tertutup dan padam selepas dicetak.',
        about: (cards, serials, lastDay, where) => `${cards} kad dibuat, ${serials}. Boleh digunakan hingga ${lastDay}. ${where}.`,
        download: (file) => `Muat turun ${file}`,
        lines: (cards) => `Satu fail ZIP: satu gambar QR bagi setiap ${cards} kad, dinamakan mengikut nombornya dengan nombor itu dicetak di bawahnya, dan codes.csv, satu baris bagi setiap kad: nombornya, teks kod QR, hari terakhirnya.`,
        making: 'Sedang membuat fail',
        failed: 'Fail tidak dapat dibuat. Sila tekan Muat turun semula.',
        sample: 'Satu baris codes.csv kelihatan begini, dengan kod kad itu sendiri di tempat X:',
        notLink: 'Kod QR pada kad membawa qr_text tepat seperti yang ditulis. Ia bukan pautan: kamera telefon tidak membuka apa-apa.',
        saved: 'Saya sudah simpan fail dan pastikan ia boleh dibuka',
        done: 'Selesai',
        leave: 'Jika anda tinggalkan halaman ini tanpa fail, kod itu hilang. Batalkan kad itu dan buat yang baharu.',
        leaveAsk: 'Tinggalkan halaman tanpa fail? Kod hanya diberi sekali: selepas anda keluar, kod itu hilang dan kad mesti dibatalkan.',
      },
      files: {
        pick: 'Buat fail QR daripada fail kod',
        hint: 'Ada fail kod kad ini? Pilih fail itu untuk membuat semula fail QR, satu gambar bagi setiap kad. Fail dibuat pada komputer ini: ia tidak dihantar kepada kami atau ke mana-mana.',
        making: 'Sedang membuat fail QR',
        made: (files, voided, file, count) => `${count(files)} fail QR dibuat, dalam ${file}.${voided === 0 ? '' : ` ${count(voided)} kad yang dibatalkan ditinggalkan.`}`,
        phone: 'Buat fail QR dari komputer: fail kod sama seperti wang tunai, dan telefon mungkin kehilangannya atau menyegerakkannya ke tempat lain.',
        failed: 'Fail QR tidak dapat dibuat. Sila cuba lagi.',
        problem: (problem) =>
          problem.kind === 'size'
            ? 'Fail ini terlalu besar untuk menjadi fail kod. Pilih fail yang dimuat turun semasa kad ini dibuat. Tiada apa-apa dibuat.'
            : problem.kind === 'header'
              ? 'Ini bukan fail kod kad baucar tunai: baris pertamanya sepatutnya serial,qr_text,last_day. Pilih fail yang dimuat turun semasa kad ini dibuat. Tiada apa-apa dibuat.'
              : problem.kind === 'count'
                ? `Fail ini ada ${String(problem.found)} kad dan kumpulan ini ada ${String(problem.expected)}. Pilih fail kod kad ini. Tiada apa-apa dibuat.`
                : `Baris ${String(problem.line)} dalam fail ${{ shape: 'sepatutnya ada nombor kad, teks kod QR dan hari terakhir, dipisahkan dengan koma', serial: 'ada nombor kad yang bukan daripada kad ini', code: 'tiada teks kod QR kad', duplicate: 'mengulang nombor kad atau kod daripada baris di atas', 'last day': 'ada hari terakhir yang lain daripada kad ini' }[problem.why]}. Tiada apa-apa dibuat.`,
      },
      lost: {
        title: 'Kad sudah dibuat, tetapi kodnya tidak sampai ke halaman ini',
        body: 'Kod diberi sekali sahaja dan tidak boleh dihantar lagi. Batalkan kad ini dan buat yang baharu. Lakukan perkara yang sama jika fail kod tidak disimpan sepenuhnya, contohnya apabila cakera penuh.',
        void: (cards, count) => `Batalkan ${count(cards)} kad ini`,
        later: 'Bukan sekarang',
        askManager: 'Minta pengurus restoran membatalkan kad ini.',
      },
    },
    linksTo: (host) => `Kod QR kad membuka ${host}.`,
    notPublic: (host) => `Kod QR kad akan membuka ${host}, yang tidak dapat dicapai oleh telefon pelanggan. Muat turun untuk pencetak dari alamat awam.`,
    csvHeader: ['serial', 'code', 'link', 'voucher', 'label'],
    sheet: 'Cetak helaian QR',
    void: 'Batalkan kad yang hilang',
    voidLead: 'Kad yang dibatalkan akan ditolak apabila diimbas. Kad yang sudah dituntut mengekalkan baucarnya.',
    firstSerial: 'Dari kad',
    lastSerial: 'Hingga kad',
    voidSubmit: (cards, count) => (cards === null ? 'Batalkan' : `Batalkan ${count(cards)} kad`),
    voiding: 'Membatalkan',
    keep: 'Batal',
    invalidSerial: 'Masukkan nombor kad, contohnya 0021, yang kedua selepas yang pertama.',
    outside: 'Kad tersebut bukan semuanya dalam cetakan ini.',
    voidFailed: 'Kad tidak dapat dibatalkan. Sila cuba lagi.',
    qrLabel: (serial) => `Kod QR kad ${serial}`,
    back: 'Kembali ke kempen',
  },
  placements: {
    title: 'Tempat paparan',
    lead: 'Tempat kempen ini dipaparkan. Setiap satu mempunyai QR sendiri, dan orang yang menyertai melaluinya akan menunjukkan tagnya sebagai Sumber. Tag terdiri daripada huruf kecil, nombor dan sengkang.',
    name: 'Nama',
    tag: 'Tag',
    placementN: (n) => `Tempat paparan ${String(n)}`,
    removeN: (title) => `Buang ${title}`,
    voucher: 'Baucar',
    usual: 'Ganjaran biasa kempen',
    add: 'Tambah tempat paparan',
    addFirst: 'Tambah tempat paparan',
    edit: 'Sunting tempat paparan',
    remove: 'Buang',
    save: 'Simpan tempat paparan',
    cancel: 'Batal',
    failed: 'Tempat paparan tidak dapat disimpan. Sila cuba lagi.',
    ended: 'Kempen ini telah tamat, jadi tempat paparannya tidak boleh diubah lagi. Sila buat kempen baharu untuk menggunakannya semula.',
    ownLink: 'Pautan kempen sendiri',
    total: 'Jumlah',
    removeWarning: (names) => `${names.join(', ')}: sudah ada orang yang datang melalui tempat paparan ini. QR bercetaknya tidak akan memberi baucar lagi.`,
    qrTitle: (name) => `QR untuk ${name}`,
    qrGives: 'Mengimbasnya membuka halaman pendaftaran dan dikira di bawah tempat paparan ini.',
    outlet: 'Diletakkan di',
    noOutlet: 'Tiada cawangan',
    ownOutlet: 'QR kempen sendiri diletakkan di',
    outletHint: 'Orang yang menyertai melalui QR dikira sebagai direkrut di cawangannya.',
    columns: { placement: 'Tempat paparan', tag: 'Tag', voucher: 'Baucar', signUps: 'Pendaftaran', given: 'Diberikan', used: 'Digunakan', rate: 'Kadar guna', qr: 'QR' },
    invalid: { name: 'Sila beri nama untuk tempat paparan ini.', tag: 'Gunakan huruf kecil, nombor dan sengkang.' },
    refused: {
      'source in use': 'Tag ini telah digunakan oleh kempen lain. Sila pilih tag lain.',
      'source listed twice': 'Dua tempat paparan di sini menggunakan tag yang sama. Sila beri setiap satu tag tersendiri.',
      'offer not in campaign': 'Baucar tempat paparan ini tiada dalam kempen ini. Sila pilih salah satu baucar kempen ini.',
      'unknown outlet': 'Salah satu cawangan ini tiada dalam kumpulan anda. Sila pilih yang lain.',
    },
  },
  campaignQr: {
    lead: 'Cetak atau paparkan pada skrin. Mengimbasnya membuka halaman pendaftaran dengan baucar ini.',
    label: (link) => `Kod QR untuk ${link}`,
    copy: 'Salin pautan',
    copied: 'Disalin',
    copyFailed: 'Pautan tidak dapat disalin. Pautan telah dipilih: sila salin sendiri.',
    print: 'Cetak',
    saveSvg: 'Simpan sebagai SVG',
    savePng: 'Simpan sebagai PNG',
    back: 'Kembali ke kempen',
  },
  campaign: {
    crumb: 'Kempen',
    summary: (kind, vouchers, dates, given, used, count, top) => [`${kind} · `, { figure: count(vouchers) }, ' baucar · ', `${dates}. `, { figure: `${count(given)} diberikan` }, ', ', { figure: `${count(used)} digunakan` }, '.', ...(top === null ? [] : [` ${top} paling berkesan.`])],
    dates: (from, until) => (until === null ? `dari ${from}` : `${from} hingga ${until}`),
    exportCsv: 'Eksport CSV',
    addVoucher: 'Tambah baucar',
    given: 'Diberikan',
    givenNote: (heldBack, opened) => `${heldBack} ditahan · ${opened} dibuka`,
    used: 'Digunakan',
    usedNote: (rate) => `${rate} daripada yang diberikan`,
    valueGiven: 'Nilai diberikan',
    valueUsed: 'Nilai digunakan',
    valueNote: 'pada nilai muka',
    timeToUse: 'Masa sehingga digunakan',
    timeNote: (cancelled, expired, median) => `${median ? 'median, paling lama' : 'Belum ada yang digunakan'} · ${cancelled} ditarik balik · ${expired} tamat tempoh`,
    noneUsed: 'Tiada',
    minutes: (minutes) => `${minutes} min`,
    hours: (hours) => `${hours} j`,
    within: (time) => time,
    beyond: '> 30 hari',
    range: (from, to) => `${from} hingga ${to}`,
    totalOf: (vouchers, count) => `Jumlah · ${count(vouchers)} baucar`,
    days: (days) => `${days} hari`,
    split: 'Pecahan baucar',
    splitGiven: 'Diberikan',
    splitUsed: 'Digunakan',
    splitEmpty: 'Belum ada.',
    vouchersTitle: 'Setiap baucar',
    columns: { voucher: 'Baucar', cards: 'Kad', chance: 'Peluang', given: 'Diberikan', left: 'Baki', used: 'Digunakan', rate: 'Kadar guna', valueUsed: 'Nilai digunakan' },
    noLimit: 'Tiada had',
    chance: (weight, total, percent) => `${weight} daripada ${total}, ${percent}`,
    total: 'Jumlah',
    csvName: (name) => `Keputusan ${name}`,
    byMedium: 'Cara mereka datang',
    byMediumEmpty: 'Belum ada baucar diambil melalui pautan.',
    plainLink: 'Pautan biasa',
    qr: 'QR',
    qrTitle: (voucher) => `QR untuk ${voucher}`,
    qrGives: (vouchers) => (vouchers === 1 ? 'Mengimbasnya membuka halaman pendaftaran dan memberi baucar ini.' : 'Mengimbasnya membuka halaman pendaftaran dan memberi baucar ini sahaja, bukan baucar lain dalam kempen.'),
    campaignQr: 'QR kempen',
    campaignQrGives: (vouchers, randomOne) => (vouchers === 1 ? 'Mengimbasnya membuka halaman pendaftaran dan memberi baucar kempen.' : randomOne ? `Mengimbasnya membuka halaman pendaftaran dan memberi satu daripada ${String(vouchers)} baucar kempen secara rawak, mengikut pemberatnya. Setiap baucar juga mempunyai QR sendiri, dalam barisnya, yang memberi baucar itu.` : `Mengimbasnya membuka halaman pendaftaran dan memberi kesemua ${String(vouchers)} baucar kempen. Setiap baucar juga mempunyai QR sendiri, dalam barisnya.`),
  },
  mediums: { qr: 'Kod QR', link: 'Pautan', print: 'Kad bercetak', station: 'Stesen baucar' },
  catalogue: {
    title: 'Baucar',
    summary: (offers, archived, shown, given, used, count) => [
      { figure: count(offers) },
      ' baucar dalam katalog',
      ...(archived > 0 && shown ? [' dan ', { figure: count(archived) }, ' diarkibkan'] : []),
      ', ',
      { figure: count(given) },
      ' diberikan, ',
      { figure: count(used) },
      ' digunakan.',
      ...(archived > 0 && !shown ? [' ', { figure: count(archived) }, ' diarkibkan tidak ditunjukkan.'] : []),
    ],
    showArchived: (archived, count) => `Tunjuk yang diarkibkan (${count(archived)})`,
    allArchived: 'Semua baucar telah diarkibkan. Tandakan Tunjuk yang diarkibkan untuk melihatnya.',
    newVoucher: 'Baucar baharu',
    loading: 'Memuatkan',
    loadFailed: 'Tidak dapat memuatkan baucar.',
    none: 'Belum ada baucar. Baucar baharu dimasukkan ke dalam kempen, atau mendapat QR sendiri.',
    columns: { voucher: 'Baucar', given: 'Diberikan', used: 'Digunakan', status: 'Status' },
    active: 'Dalam katalog',
    archived: 'Diarkibkan',
    revision: (revision) => `semakan ${String(revision)}`,
    name: 'Nama',
    nameHint: 'Ahli melihatnya pada baucar, contohnya Mangkuk 100 g percuma.',
    partOf: 'Sebahagian daripada kempen',
    campaign: 'Kempen',
    campaignPick: 'Pilih kempen',
    noCampaigns: 'Tiada kempen dibuka yang menerima baucar lain.',
    severalTake: 'Kempen QR acara, stesen baucar, kad bercetak dan penyertaan memberi beberapa baucar; kempen jemputan atau kumpulan sasaran memberi satu sahaja.',
    makeQr: 'Buat QR untuknya',
    makeQrHint: 'Kempen tersendiri: setiap orang yang mengimbas QR mendapat baucar ini sekali.',
    save: 'Simpan baucar',
    saving: 'Menyimpan',
    saved: (name) => `${name} kini dalam katalog.`,
    savedIn: (name, campaign) => `${name} kini dalam katalog, dan ${campaign} memberikannya sekarang.`,
    qrTitle: (name) => `QR untuk ${name}`,
    failed: 'Baucar tidak dapat disimpan. Sila cuba lagi.',
    refused: (campaign, reason) => `Baucar ini dalam katalog, tetapi ${campaign} tidak menerimanya: ${reason}`,
    invalidName: 'Beri baucar ini nama.',
    invalidDays: 'Masukkan bilangan hari dalam nombor bulat, contohnya 30.',
    edit: (name) => `Sunting ${name}`,
    editTitle: 'Sunting baucar',
    editLead: (revision) => `Menyimpan akan membuat semakan ${String(revision + 1)} baucar ini. Kempen yang memberikannya memberi terma baharu mulai itu.`,
    editTermsKept: 'Hari, waktu dan cawangannya kekal seperti sedia ada.',
    termsCount: (lines) => (lines === 0 ? 'Tiada terma dan syarat' : `${String(lines)} terma dan syarat`),
    editGiven: 'Kemas kini juga baucar yang sudah diberikan',
    editGivenHint: 'Baucar belum digunakan yang dipegang ahli mengambil terma baharu, hari sahnya dikira dari hari setiap satu diberikan. Baucar yang sudah digunakan, ditarik balik atau luput tidak berubah. Nyahtanda untuk memberi terma baharu kepada pengambilan baharu sahaja.',
    picture: 'Gambar',
    pictureHint: 'PNG atau JPEG sehingga 2 MB, bentuk segi empat sama paling sesuai. Setiap baucar tawaran ini memaparkannya di halaman ahli, termasuk yang sudah diberi. Ia disimpan serta-merta, tanpa semakan baharu.',
    picturePick: 'Tambah gambar',
    pictureChange: 'Tukar gambar',
    pictureRemove: 'Buang',
    pictureUploading: 'Memuat naik',
    pictureTooBig: 'Gambar itu melebihi 2 MB. Sila pilih gambar yang lebih kecil.',
    pictureWrongType: 'Sila pilih gambar PNG atau JPEG.',
    pictureFailed: 'Gambar tidak dapat disimpan. Sila cuba lagi.',
    editSave: 'Simpan semakan baharu',
    editSaved: (name, revision) => `${name} kini pada semakan ${String(revision)}.`,
    editSavedGiven: (moved, pastLastDay, personalised) => `${String(moved)} baucar yang sudah diberikan kini memegang terma baharu.${pastLastDay === 0 ? '' : ` ${String(pastLastDay)} mengekalkan terma asal: mengikut terma baharu, hari terakhirnya sudah berlalu.`}${personalised === 0 ? '' : ` ${String(personalised)} mengekalkan terma asal: manfaatnya dipilih khas untuk ahli.`}`,
  },
  voucher: {
    off: 'diskaun',
    amountOff: (amount) => `Diskaun ${amount}`,
    offUpTo: (cap) => `diskaun sehingga ${cap}`,
    free: 'Percuma',
    grams: (grams) => `${String(grams)} g`,
    everyDay: 'Setiap hari',
    anyTime: 'Sah setiap hari, bila-bila masa',
    day: { mon: 'Isn', tue: 'Sel', wed: 'Rab', thu: 'Kha', fri: 'Jum', sat: 'Sab', sun: 'Ahd' },
    from: (date) => `Mulai ${date}`,
    until: (date) => `Hingga ${date}`,
    noEnd: 'Tiada tarikh tamat',
    goodFor: (days) => `Sah selama ${String(days)} hari`,
    foodOnly: 'Makanan sahaja, bukan minuman',
    minSpend: (amount) => `Perbelanjaan minimum ${amount}`,
    minGrams: (grams) => `Pesanan minimum ${String(grams)} g`,
    conditions: 'Terma dan syarat',
    onePerBill: 'Satu baucar bagi setiap bil',
    onlyAt: (outlets) => `Di ${outlets.join(', ')} sahaja`,
    brandOnly: (brands) => `Di cawangan ${brands.join(', ')} sahaja`,
    orderTypeOnly: { 'dine in': 'Makan di sini sahaja', takeaway: 'Bungkus sahaja' },
    status: { usable: 'Sedia digunakan', redeemed: 'Digunakan', revoked: 'Ditarik balik', lapsed: 'Tamat tempoh tanpa digunakan' },
  },
  revokeVoucher: {
    button: 'Tarik balik baucar',
    why: 'Sebab',
    reasons: { 'issued in error': 'Diberi secara tersilap', abuse: 'Disalah guna', 'goodwill replaced': 'Diganti dengan baucar lain' },
    pickReason: 'Pilih sebab anda menarik baliknya.',
    ask: 'Tarik balik baucar ini? Ahli tidak lagi boleh menggunakannya. Tindakan ini tidak boleh dibatalkan.',
    yes: 'Tarik baliknya',
    busy: 'Menarik balik',
    keep: 'Kekalkan',
    used: (date) => `Baucar ini sudah digunakan pada ${date}, jadi ia tidak boleh ditarik balik.`,
    revoked: 'Baucar ini sudah ditarik balik.',
    lapsed: 'Baucar ini sudah tamat tempoh tanpa digunakan, jadi ia tidak boleh ditarik balik.',
    notFound: 'Baucar ini tidak dijumpai. Cari ahli sekali lagi.',
    notAllowed: 'Hanya pemilik atau pengurus operasi boleh menarik balik baucar.',
    failed: 'Tidak dapat menarik balik baucar. Cuba lagi.',
  },
  signUpSettings: {
    title: 'Tetapan pendaftaran',
    lead: 'Berapa banyak kod pendaftaran yang dihantar oleh kumpulan dalam sehari, bagi semua telefon. Selepas had dicapai, pendaftaran baharu ditolak sehingga esok, dan halaman Ahli memaklumkannya.',
    limit: 'Had harian',
    usedToday: 'Digunakan hari ini',
    usedTodayNote: (midnight) => `Setiap cubaan dikira, sampai atau tidak. Bermula semula pada ${midnight}.`,
    change: 'Tukar had harian',
    field: 'Kod pendaftaran sehari',
    hint: (least, most, channel) => `Dari ${least} hingga ${most}. Setiap kod ialah satu ${channel === 'whatsapp' ? 'mesej WhatsApp' : 'SMS'}, jadi had ini mengawal kos kod dalam sehari.`,
    save: 'Simpan had',
    saving: 'Menyimpan',
    saved: (limit, count) => `Disimpan. Kumpulan kini menghantar paling banyak ${count(limit)} kod pendaftaran sehari.`,
    empty: 'Masukkan bilangan kod pendaftaran yang boleh dihantar oleh kumpulan dalam sehari.',
    outOfRange: (least, most) => `Masukkan nombor bulat dari ${least} hingga ${most}.`,
    loadFailed: 'Tetapan pendaftaran tidak dapat dibaca. Muat semula halaman untuk cuba lagi.',
    failed: 'Had tidak dapat disimpan. Sila cuba lagi.',
    ownerOnly: 'Hanya pemilik atau pengurus operasi boleh menukar had harian.',
  },
};

/** Every locale's words, for the tests that read them all; a page reads `t`. */
export const CRM_STRINGS: Readonly<Record<Locale, CrmStrings>> = { en, zh, ms };

export const t: CrmStrings = byLocale(CRM_STRINGS);
