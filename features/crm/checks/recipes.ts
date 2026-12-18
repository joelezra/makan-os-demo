import { cliName } from '@makan/contracts';
import { demoShopSteps, operationsManagerStep, outletManagerStep } from '../../organisation/checks/index.ts';
import { BindStation, SetOutlet, feature as organisation } from '../../organisation/domain/index.ts';
import { onClock, recipe } from '@makan/cli/kit';
import { KM_TEST_CASHIER, ORCHARD_CASHIER, TRX_CASHIER, kmTestAtSteps, kmTestCashierSteps, kmTestEntranceSteps, orchardAtSteps, orchardCashierSteps, trxAtSteps, trxCashierSteps, trxEntranceSteps, trxKioskSteps, trxSteps } from '../../organisation/checks/index.ts';
import { DEFAULT_CRM_SETTINGS, OFFER_NAMES_ORDER_TYPES } from '../domain/values.ts';

/** TRX's outlet manager, added by the owner after the TRX outlet ({outletId}): the counter's staff (staff-roles R1). */
const TRX_MANAGER = '01a20000-0000-7000-8000-00000000a0c1';
const asTrxManager = `--as staff:${TRX_MANAGER}`;
const OPS_MANAGER = '01a20000-0000-7000-8000-00000000a0c2';
const asOps = `--as staff:${OPS_MANAGER}`;

/**
 * How a person or an agent drives crm by hand: `pos` lines to paste, each
 * prefixed `pnpm pos` and suffixed `--emulator` in the feature map.
 * `pos crm verify` runs every line through the CLI's own argv parser on a
 * fresh emulator, so a recipe cannot describe something that stopped working.
 */
/** What a join gives besides the code: a name, a gender, a birthday, and a year of birth (all asked on the page), the language of the page, and consent. */
const profile = { name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'ms' } as const;
const consentFile = { 'consent.json': JSON.stringify({ ...profile, consent: { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: true, sms: false } } }) };

/** A campaign that gives a free 100 g bowl to everyone who joins, set as the owner would: no campaign is built in. */
/** The opening voucher's offer: 100 g free, food only, either order type, with this minimum spend. */
const openingBowlWith = (minSpendSen: number | null) => JSON.stringify({ name: 'Opening voucher', terms: { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } });
const onJoiningFiles = {
  'opening-bowl.json': openingBowlWith(null),
  'on-joining.json': JSON.stringify({ campaign: { name: 'Opening voucher', distribution: { kind: 'on join' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
};
const onJoiningSteps = [
  { line: 'crm publish-offer --from opening-bowl.json', expect: 'accepted', capture: { openingOffer: 'events.0.payload.offerId' } },
  { line: 'crm set-campaign --offer-ids {openingOffer} --from on-joining.json', expect: 'accepted', capture: { openingCampaign: 'events.0.payload.campaignId' } },
] as const;

export const signUpByHand = recipe('sign up a member from the terminal', {
  journey: 'crm.sign-up-with-voucher',
  intent: 'The owner sets a campaign that gives a free 100 g bowl to everyone who joins. Ask for a code for a phone, read the code the emulator sent, join with it, their details and consent from a page in Bahasa Melayu, then list the members: the new member holds that voucher, and their language is Malay.',
  files: { ...consentFile, ...onJoiningFiles },
  steps: [
    ...onJoiningSteps,
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm show members', expect: 'rows', row: { memberId: '{memberId}', vouchers: 1, language: 'ms' } },
    { line: 'crm show vouchers --member-id {memberId}', expect: 'rows', row: { campaignId: '{openingCampaign}', why: { kind: 'joined' }, terms: { benefit: { kind: 'free grams', grams: 100 } } } },
  ],
});

export const signUpCodePage = recipe('sign up with the code on a page of its own', {
  journey: 'crm.sign-up-code-page',
  intent: 'Ask for a code, type a wrong one on the code page (counted), then the right one with the browser pass: the challenge is verified for that pass. The details page joins with that pass and no code; the same challenge cannot join twice. The same number on a new phone is told it is a member after the right code and signs in with that code.',
  files: consentFile,
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm verify-sign-up-code --challenge-id {challengeId} --code 000000 --pass codepagecodepagecodepagecodepagecodepage', expect: 'accepted', events: ['sign-up code rejected'] },
    { line: 'crm verify-sign-up-code --challenge-id {challengeId} --code {code} --pass codepagecodepagecodepagecodepagecodepage', expect: 'accepted', events: ['sign-up code verified'] },
    { line: 'crm join --challenge-id {challengeId} --pass codepagecodepagecodepagecodepagecodepage --from consent.json', expect: 'accepted', events: ['member joined', 'member pass issued'], capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm join --challenge-id {challengeId} --pass codepagecodepagecodepagecodepagecodepage --from consent.json', expect: { refused: 'challenge used' } },
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm verify-sign-up-code --challenge-id {challengeId} --code {code} --pass newphonenewphonenewphonenewphonenewphone', expect: 'accepted', events: ['sign-up code verified'] },
    { line: 'crm sign-in-member --challenge-id {challengeId} --code {code} --pass newphonenewphonenewphonenewphonenewphone --as customer', expect: 'accepted', events: ['member pass issued'] },
    { line: 'crm show vouchers --as member:newphonenewphonenewphonenewphonenewphone', expect: 'rows' },
  ],
});

export const memberSignsUpAgain = recipe('a member signs up again', {
  journey: 'crm.one-voucher-per-phone',
  intent: 'Join, then ask for a code for the same phone: it answers as for a stranger, a wrong code is counted, and only the right code says "already a member" (exit 1).',
  files: consentFile,
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted' },
    { line: 'crm start-sign-up --phone {phone} --source poster-b', expect: 'accepted' },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code 000000 --from consent.json', expect: 'accepted' },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: { refused: 'already a member' } },
  ],
});

export const memberLanguage = recipe('a member who joins on a page in Chinese gets their messages in Chinese', {
  journey: 'crm.member-language',
  intent: 'Join from the page in Chinese (the page sends its language; the person is asked nothing), then list the members: the join records the language, and the member row the messages are sent by holds it.',
  files: { 'joined-in-chinese.json': JSON.stringify({ ...profile, language: 'zh', consent: { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: true, sms: false } } }) },
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from joined-in-chinese.json', expect: 'accepted', events: ['member joined', 'consent recorded'], capture: { memberId: 'events.0.payload.memberId', joinedIn: 'events.0.payload.language' } },
    { line: 'crm show members --member-id {memberId}', expect: 'rows', row: { memberId: '{memberId}', language: 'zh' } },
  ],
});

export const withdrawOneChannel = recipe('a member withdraws consent on one channel', {
  journey: 'crm.consent-per-channel',
  intent: 'Join with consent to WhatsApp and SMS, withdraw WhatsApp, then list the members: SMS stays agreed.',
  files: { 'consent.json': JSON.stringify({ ...profile, consent: { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: true, sms: true } } }) },
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm withdraw-consent --member-id {memberId} --channel whatsapp', expect: 'accepted', events: ['consent withdrawn'] },
    { line: 'crm show members', expect: 'rows', row: { memberId: '{memberId}', consent: { channels: { whatsapp: false, sms: true } } } },
  ],
});

/** A group id no one opened: a public link can carry any UUID. */
const MADE_UP_GROUP = '0192a1b2-0000-7000-8000-0000000000ee';

export const signUpForMadeUpGroup = recipe('a sign-up link with a made-up group id creates nothing', {
  intent: 'Ask for a code through a sign-up link whose group id no one opened: the cloud answers "unknown group" (exit 2) and decides nothing, so no group, challenge or outcome row is made. The request is only counted, per route and hour, in the rejection counts an owner reads.',
  steps: [
    { line: `crm start-sign-up --phone {phone} --source poster-a --as customer --group ${MADE_UP_GROUP}`, expect: 'unknown group' },
    { line: 'outcomes rejections', expect: 'rows', row: { reason: 'unknown group', route: 'crm/start-sign-up', count: 1 } },
  ],
});

export const signUpFromHoarding = recipe('a sign-up from the hoarding QR keeps its source', {
  journey: 'crm.sign-up-source',
  intent: 'Sign up with the source tag the hoarding QR link carries, then list the members: the member shows the hoarding as its source.',
  files: consentFile,
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source hoarding', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', events: ['member joined'], capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm show members', expect: 'rows', row: { memberId: '{memberId}', source: 'hoarding' } },
  ],
});

export const groupCountsItsMembers = recipe('the group sees its member count and members', {
  journey: 'crm.member-count',
  intent: 'Sign up two people from two links, then read the member count and list the members: the count is two, one per source, and both members are listed newest first: a page of one is the second member, and the page after it is the first.',
  files: consentFile,
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source hoarding', expect: 'accepted', capture: { firstChallenge: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {firstChallenge} --code {code} --from consent.json', expect: 'accepted', capture: { firstMember: 'events.0.payload.memberId' } },
    { line: 'crm start-sign-up --phone {phone2} --source poster-a', expect: 'accepted', capture: { secondChallenge: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {secondChallenge} --code {code} --from consent.json', expect: 'accepted', capture: { secondMember: 'events.0.payload.memberId' } },
    { line: 'crm show member-count', expect: 'rows', row: { total: 2, erased: 0, bySource: { hoarding: 1, 'poster-a': 1 } } },
    { line: 'crm show members', expect: 'rows', row: { memberId: '{firstMember}', source: 'hoarding' } },
    { line: 'crm show members', expect: 'rows', row: { memberId: '{secondMember}', source: 'poster-a' } },
    { line: 'crm show members --limit 1', expect: 'rows', row: { memberId: '{secondMember}' } },
    { line: 'crm show members --limit 1 --after {secondMember}', expect: 'rows', row: { memberId: '{firstMember}' } },
  ],
});

export const eraseMember = recipe('staff erase a member', {
  journey: 'crm.erase-member',
  intent: 'Join, then erase the member as staff: the log says `member erased` with the member id only, the member row is marked erased and the member count says one of one is erased. The same phone signs up again and, after the right code, is refused "member erased" (exit 1): the kept one-way key of the phone stops a second opening voucher.',
  files: consentFile,
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm erase-member --member-id {memberId}', expect: 'accepted', events: ['member erased'], capture: { erasedAt: 'events.0.eventTime' } },
    { line: 'crm show members --member-id {memberId}', expect: 'rows', row: { memberId: '{memberId}', erasedAt: '{erasedAt}' } },
    { line: 'crm show member-count', expect: 'rows', row: { total: 1, erased: 1 } },
    { line: 'crm start-sign-up --phone {phone} --source poster-b', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: { refused: 'member erased' } },
  ],
});

export const cashbackTerms = recipe("the owner sets the cashback terms a member reads behind the cashback (i), and takes them off", {
  journey: 'crm.cashback-terms',
  intent: "Kampong Mala gives a flat 0.5% cashback. The owner sets its terms in English: a short summary for the bubble the cashback (i) opens on the member card, and the full numbered terms with a closing line and the date they were last updated, for their own public page. Malay and Chinese readers get the English until the owner sets theirs. Setting them again with no terms takes them off, and the member card shows no (i).",
  files: {
    'cashback-terms.json': JSON.stringify({
      terms: {
        updatedOn: '2026-11-11',
        en: {
          title: 'Cashback Programme - Terms & Conditions',
          summary: ['**0.5%** back on what you spend.', 'Added once you have paid.', 'Use it on your next visit.', 'Lasts **365 days**.'],
          points: ['Members will receive cashback equivalent to **0.5% of the eligible spending amount** on qualifying purchases.', 'Cashback is valid for **365 days from the date of issuance**.'],
          closing: 'By participating in the Cashback Programme, members agree to the above Terms & Conditions.',
        },
      },
    }),
  },
  steps: [
    { line: 'crm set-cashback-terms --from cashback-terms.json', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show cashback-terms', expect: 'rows', row: { terms: { updatedOn: '2026-11-11', en: { title: 'Cashback Programme - Terms & Conditions' } } } },
    { line: 'crm set-cashback-terms', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show cashback-terms', expect: 'rows', row: { terms: null } },
  ],
});

export const countStart = recipe("the owner sets the date the staff's Members dashboard counts from, launch day", {
  intent: "Kampong Mala opens on 10 Nov 2026 after weeks of trial sign-ups. The owner sets the dashboard to count from that date: the members who joined and the sign-ups started before it drop out of its figures, the funnel, and the members by source and by date, while every member stays listed and their data stays as it is. Setting it again with no date counts from the first again.",
  steps: [
    { line: 'crm set-count-start --count-from 2026-11-10', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show crm-settings', expect: 'rows', row: { settings: { countFrom: '2026-11-10' } } },
    { line: 'crm set-count-start', expect: 'accepted', events: ['crm settings changed'] },
  ],
});

const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '12:00', until: '14:00' } }, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
const offerFiles = {
  'rm5.json': JSON.stringify({ name: 'RM5 off weekday lunch', terms: rm5 }),
  'rm6.json': JSON.stringify({ name: 'RM6 off weekday lunch', terms: { ...rm5, benefit: { kind: 'amount off', sen: 600 } } }),
  'opening-week.json': JSON.stringify({ campaign: { name: 'Kampong Mala opening week', distribution: { kind: 'by link', source: 'km-opening' }, entry: { from: '2026-01-01', until: null, window: null }, cap: 1, budgetSen: null } }),
};

export const signUpThroughQrUtm = recipe('a sign-up through a QR records its utm source, medium and campaign with its source tag', {
  journey: 'crm.sign-up-source',
  intent: "The opening week's event QR carries `?s=km-opening` and its utm triple (source hoarding, medium qr, campaign km-opening). Sign up through it: the join's event says so, the member keeps km-opening as its source with the utm triple beside it, and the campaign's results count its voucher as given through a QR.",
  files: { ...offerFiles, ...consentFile, 'utm.json': JSON.stringify({ utm: { source: 'hoarding', medium: 'qr', campaign: 'km-opening' } }) },
  steps: [
    { line: 'crm publish-offer --from rm5.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from opening-week.json', expect: 'accepted', capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm start-sign-up --phone {phone} --source km-opening --from utm.json', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { memberId: 'events.0.payload.memberId', medium: 'events.0.payload.utm.medium' } },
    { line: 'crm show members --member-id {memberId}', expect: 'rows', row: { memberId: '{memberId}', source: 'km-opening', utm: { source: 'hoarding', medium: 'qr', campaign: 'km-opening' } } },
    { line: 'crm show campaign-results --campaign-id {campaignId}', expect: 'rows', row: { campaignId: '{campaignId}', issued: 1, issuedByMedium: { qr: 1 } } },
  ],
});

const rm10 = { ...rm5, benefit: { kind: 'amount off', sen: 1000 }, validity: { kind: 'days', days: 90 }, orderTypes: ['dine in'] };

export const catalogueRevision = recipe('the owner revises an offer: its campaign and the unused voucher already given follow, unless kept for new pick-ups only', {
  journey: 'crm.voucher-catalogue',
  intent: "Publish an RM5 offer for dine in and takeaway, give it through a campaign, sign a customer up through the campaign's QR, then publish the offer again at RM10 for 90 days, dine in only. Its terms must name the orders it works for: left out, or none ticked, the offer is turned away. Then the catalogue holds revision 2, dine in only, the campaign gives it, and the member's unused voucher follows it, dine in only, its 90 days counted from the day it was given. Publish it once more at RM6 with --vouchers-given keep: the campaign gives revision 3 to new pick-ups, and the member's voucher stays at revision 2, its RM10 and dine in only.",
  files: {
    ...offerFiles,
    ...consentFile,
    'rm10.json': JSON.stringify({ name: 'RM10 cash voucher', terms: rm10 }),
    'rm10-no-order-types.json': JSON.stringify({ name: 'RM10 cash voucher', terms: Object.fromEntries(Object.entries(rm10).filter(([field]) => field !== 'orderTypes')) }),
    'rm10-none-ticked.json': JSON.stringify({ name: 'RM10 cash voucher', terms: { ...rm10, orderTypes: [] } }),
  },
  steps: [
    { line: 'crm publish-offer --from rm5.json', expect: 'accepted', events: ['offer published'], capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from opening-week.json', expect: 'accepted', events: ['campaign set'], capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm start-sign-up --phone {phone} --source km-opening', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm publish-offer --offer-id {offerId} --from rm10-no-order-types.json', expect: { invalid: OFFER_NAMES_ORDER_TYPES } },
    { line: 'crm publish-offer --offer-id {offerId} --from rm10-none-ticked.json', expect: { invalid: OFFER_NAMES_ORDER_TYPES } },
    { line: 'crm show offers --offer-id {offerId}', expect: 'rows', row: { offerId: '{offerId}', revision: 1, terms: { orderTypes: ['dine in', 'takeaway'] } } },
    { line: 'crm publish-offer --offer-id {offerId} --from rm10.json', expect: 'accepted', events: ['offer published', 'campaign set', 'voucher revised', 'offer revised'] },
    { line: 'crm show offers --offer-id {offerId}', expect: 'rows', row: { offerId: '{offerId}', revision: 2, terms: { benefit: { sen: 1000 }, orderTypes: ['dine in'] } } },
    { line: 'crm show campaigns --campaign-id {campaignId}', expect: 'rows', row: { campaignId: '{campaignId}', revision: 2, offers: [{ offer: { revision: 2 }, terms: { benefit: { sen: 1000 }, orderTypes: ['dine in'] } }] } },
    { line: 'crm show vouchers --member-id {memberId} --campaign-id {campaignId}', expect: 'rows', row: { offer: { offerId: '{offerId}', revision: 2 }, status: 'usable', terms: { benefit: { sen: 1000 }, validity: { kind: 'days', days: 90 }, orderTypes: ['dine in'] } } },
    { line: 'crm publish-offer --offer-id {offerId} --from rm6.json --vouchers-given keep', expect: 'accepted', events: ['offer published', 'campaign set', 'offer revised'] },
    { line: 'crm show campaigns --campaign-id {campaignId}', expect: 'rows', row: { campaignId: '{campaignId}', revision: 3, offers: [{ offer: { revision: 3 }, terms: { benefit: { sen: 600 }, orderTypes: ['dine in', 'takeaway'] } }] } },
    { line: 'crm show vouchers --member-id {memberId} --campaign-id {campaignId}', expect: 'rows', row: { offer: { offerId: '{offerId}', revision: 2 }, terms: { benefit: { sen: 1000 }, orderTypes: ['dine in'] } } },
  ],
});

export const eventQrCampaign = recipe('a sign-up through the event QR holds the event voucher; past the cap the next gets none', {
  journey: 'crm.event-qr-campaign',
  intent: 'Publish an offer and set a campaign that gives it through the km-opening QR to one customer at most. The first customer who signs up through the QR holds the event voucher; the second gets none, withheld: campaign full.',
  files: { ...offerFiles, ...consentFile },
  steps: [
    { line: 'crm publish-offer --from rm5.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from opening-week.json', expect: 'accepted', capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm start-sign-up --phone {phone} --source km-opening', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm show vouchers --member-id {memberId} --campaign-id {campaignId}', expect: 'rows', row: { campaignId: '{campaignId}', status: 'usable', why: { kind: 'entered', source: 'km-opening' }, terms: { benefit: { kind: 'amount off', sen: 500 } } } },
    { line: 'crm start-sign-up --phone {phone2} --source km-opening', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', events: ['member joined', 'voucher withheld'] },
  ],
});

export const memberPassByHand = recipe('a member reads their vouchers with their member pass, and a sign-in on a new phone replaces it', {
  journey: 'crm.member-pass',
  intent: 'Join with a member pass, then read the vouchers as the member holding it. On a new phone the same number asks for a code: join answers "already a member", and sign-in-member with the same code gives that phone its own pass, which reads the same vouchers.',
  files: { ...consentFile, ...onJoiningFiles },
  steps: [
    ...onJoiningSteps,
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --pass pass-aina-first-phone-00000000000000 --from consent.json', expect: 'accepted', events: ['member pass issued'], capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm show vouchers --as member:pass-aina-first-phone-00000000000000', expect: 'rows', row: { memberId: '{memberId}', status: 'usable' } },
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: { refused: 'already a member' } },
    { line: 'crm sign-in-member --challenge-id {challengeId} --code {code} --pass pass-aina-second-phone-0000000000000 --as customer', expect: 'accepted', events: ['member pass issued'] },
    { line: 'crm show vouchers --as member:pass-aina-second-phone-0000000000000', expect: 'rows', row: { memberId: '{memberId}' } },
  ],
});

export const memberEntersCampaign = recipe('a member scans the event QR and takes its voucher, once', {
  journey: 'crm.member-enters-campaign',
  intent: 'A member who joined from a poster scans the km-opening QR on the phone that holds their pass: enter-campaign gives the event voucher with no code; a second scan is refused "already entered".',
  files: { ...offerFiles, ...consentFile },
  steps: [
    { line: 'crm publish-offer --from rm5.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from opening-week.json', expect: 'accepted', capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --pass pass-regular-phone-000000000000000000 --from consent.json', expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm enter-campaign --source km-opening --as member:pass-regular-phone-000000000000000000', expect: 'accepted', events: ['voucher issued'] },
    { line: 'crm enter-campaign --source km-opening --as member:pass-regular-phone-000000000000000000', expect: { refused: 'already entered' } },
    { line: 'crm show vouchers --campaign-id {campaignId} --as member:pass-regular-phone-000000000000000000', expect: 'rows', row: { memberId: '{memberId}', campaignId: '{campaignId}', why: { kind: 'entered', source: 'km-opening' } } },
  ],
});

/**
 * The campaign QR of a campaign that gives one voucher at random, weighted 3 to 1. The pick is the hash of
 * the command id and the campaign id, mapped onto the cumulative weights, so fixed command ids land in
 * known bands: ...0010 falls at 1 of 4 (the RM5's band, 0 to 2; with equal weights it would give the RM6),
 * ...0001 at 3 of 4 (the RM6's).
 */
export const weightedCampaignQr = recipe('a campaign QR that gives one voucher at random by weight, 3 to 1, lands each scan in its band', {
  intent: 'Publish RM5 and RM6 off, and set the table-draw campaign to give one of them at random, weighted 3 to 1, two per member. A member scans its QR twice: a scan whose pick falls in the first three quarters takes the RM5, one in the last quarter the RM6.',
  files: {
    ...offerFiles,
    ...consentFile,
    'table-draw.json': JSON.stringify({ campaign: { name: 'Lucky table draw', distribution: { kind: 'by link', source: 'km-table-draw' }, rule: 'random one', limitPerMember: 2, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null }, weights: [3, 1] }),
  },
  steps: [
    { line: 'crm publish-offer --from rm5.json', expect: 'accepted', capture: { rm5: 'events.0.payload.offerId' } },
    { line: 'crm publish-offer --from rm6.json', expect: 'accepted', capture: { rm6: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {rm5},{rm6} --from table-draw.json --command-id 01a20000-0000-7000-8000-00000000d300', expect: 'accepted', capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --pass pass-table-draw-phone-0000000000000 --from consent.json', expect: 'accepted' },
    { line: 'crm enter-campaign --source km-table-draw --command-id 01a20000-0000-7000-8000-000000000010 --as member:pass-table-draw-phone-0000000000000', expect: 'accepted', events: ['voucher issued'] },
    { line: 'crm show vouchers --campaign-id {campaignId} --as member:pass-table-draw-phone-0000000000000', expect: 'rows', row: { offer: { offerId: '{rm5}' } } },
    { line: 'crm enter-campaign --source km-table-draw --command-id 01a20000-0000-7000-8000-000000000001 --as member:pass-table-draw-phone-0000000000000', expect: 'accepted', events: ['voucher issued'] },
    { line: 'crm show vouchers --campaign-id {campaignId} --as member:pass-table-draw-phone-0000000000000', expect: 'rows', row: { offer: { offerId: '{rm6}' } } },
  ],
});

const memberAtTrx = (pass: string) => [
  ...trxCashierSteps,
  ...onJoiningSteps,
  { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
  { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
  { line: `crm join --challenge-id {challengeId} --code {code} --pass ${pass} --from consent.json`, expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
] as const;

/**
 * A member holding the opening voucher, joined with `pass`, for another
 * feature's counter recipe: the files its steps read and the steps, which
 * capture {memberId} and {voucherId}. Sets up no outlet. `minSpendSen` gives
 * the voucher a minimum spend (none by default).
 */
export const memberWithOpeningVoucher = (pass: string, { minSpendSen = null }: { readonly minSpendSen?: number | null } = {}) => ({
  files: { ...consentFile, ...onJoiningFiles, ...(minSpendSen !== null && { 'opening-bowl.json': openingBowlWith(minSpendSen) }) },
  steps: [
    ...onJoiningSteps,
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${pass} --from consent.json`, expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
    { line: `crm show vouchers --as member:${pass}`, expect: 'rows', capture: { voucherId: 'rows.0.voucherId' } },
  ] as const,
});

/** A demo shop kiosk's station token: a `crm` line run as that kiosk, as its own cloud link sends it. */
const asKioskOf = (kiosk: 'u1' | 'u2') => `--at-station demo-shop-recipe-station-token-${kiosk} --as customer`;

/**
 * The lines another feature's recipe drives a member's voucher at a kiosk
 * with (kiosk-vouchers.md section 4): the member QR scanned for a draft, the
 * voucher held for it, the hold kept or lapsed, and the voucher's hold shown.
 * `{voucherId}` is the voucher memberWithOpeningVoucher captures; each draft
 * and scan is a captured name.
 */
export const kioskVoucherLines = {
  /** The member QR scanned at `kiosk` for `{draft}`, its identification captured as `{scan}`. */
  scan: (pass: string, draft: string, kiosk: 'u1' | 'u2', scan: string) => ({ line: `crm identify-member --pass ${pass} --draft-id {${draft}} ${asKioskOf(kiosk)}`, expect: 'accepted', events: ['member identified'], capture: { [scan]: 'events.0.payload.identificationId' } }) as const,
  /** The voucher held for `{draft}` by that scan, as a dine-in order. */
  hold: (draft: string, scan: string, kiosk: 'u1' | 'u2') => ({ line: `crm hold-voucher --voucher-id {voucherId} --draft-id {${draft}} --identification-id {${scan}} --order-type "dine in" ${asKioskOf(kiosk)}`, expect: 'accepted', events: ['voucher held'] }) as const,
  /** The same hold, refused with `refusal`. */
  holdRefused: (draft: string, scan: string, kiosk: 'u1' | 'u2', refusal: 'held on another order' | 'used') => ({ line: `crm hold-voucher --voucher-id {voucherId} --draft-id {${draft}} --identification-id {${scan}} --order-type "dine in" ${asKioskOf(kiosk)}`, expect: { refused: refusal } }) as const,
  /** The kiosk opens a payment for `{draft}` at `instant`: its hold is pinned. */
  keepPaying: (draft: string, kiosk: 'u1' | 'u2', instant: string) => ({ line: `crm keep-draft-holds --draft-id {${draft}} --paying ${asKioskOf(kiosk)} --at ${instant}`, expect: 'accepted', events: ['draft holds kept'] }) as const,
  /** The cloud's sweep at `instant` lapses a hold whose kiosk went quiet past the group's window. */
  lapse: (instant: string) => ({ line: `crm lapse-voucher-holds --as system:lapse-voucher-holds --at ${instant}`, expect: 'accepted', events: ['voucher hold lapsed'] }) as const,
  /** The voucher's hold as CRM shows it holds every field of `row` (`hold: null`: no order holds it). */
  shown: (row: Readonly<Record<string, unknown>>) => ({ line: 'crm show voucher-holds --voucher-id {voucherId}', expect: 'rows', row: { voucherId: '{voucherId}', ...row } }) as const,
};

export const identifyAtOutlet = recipe('staff at an outlet identify a member by their member QR', {
  journey: 'crm.identify-at-station',
  intent: 'Set up the Kampong Mala TRX outlet, join with a member pass, then scan the pass at TRX: the identification names the member at that outlet, on its business day.',
  files: { ...consentFile, ...onJoiningFiles },
  steps: [
    ...memberAtTrx('pass-aina-phone-000000000000000000'),
    { line: `crm identify-member --pass pass-aina-phone-000000000000000000 --at-station ${TRX_CASHIER}`, expect: 'accepted', events: ['member identified'], capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: 'crm show identifications --identification-id {identificationId}', expect: 'rows', row: { memberId: '{memberId}', outletId: '{outletId}', stationId: 'trx-front', voucherId: null } },
  ],
});

export const outletAbroad = recipe("a member is identified at a Singapore outlet of a Malaysian group, on Singapore's business day", {
  intent: "A group that trades as Malaysia opens Orchard, an outlet in Singapore. A member scanned at Orchard is identified on Orchard's business day, in Singapore's time zone; scanned at TRX, on TRX's, in Malaysia's.",
  files: { ...consentFile, ...onJoiningFiles },
  steps: [
    ...memberAtTrx('pass-sg-visitor-00000000000000000000'),
    ...orchardCashierSteps,
    { line: `crm identify-member --pass pass-sg-visitor-00000000000000000000 --at-station ${ORCHARD_CASHIER}`, events: ['member identified'], capture: { orchardVisit: 'events.0.payload.identificationId' } },
    { line: 'crm show identifications --identification-id {orchardVisit}', expect: 'rows', row: { outletId: '{orchardId}', businessDay: { timezone: 'Asia/Singapore', reportingHour: 4 } } },
    { line: `crm identify-member --pass pass-sg-visitor-00000000000000000000 --at-station ${TRX_CASHIER}`, events: ['member identified'], capture: { trxVisit: 'events.0.payload.identificationId' } },
    { line: 'crm show identifications --identification-id {trxVisit}', expect: 'rows', row: { outletId: '{outletId}', businessDay: { timezone: 'Asia/Kuala_Lumpur' } } },
  ],
});

export const testOutletScan = recipe("a member scanned at a test outlet is identified at the counter, but never counts as a visit", {
  intent:
    "Kampong Mala has TRX and KM Test, a test outlet. A member scanned at KM Test's front cashier is identified there, so the counter carries on as at any outlet, but the scan is test trading: the member's activity, which segments, campaigns and rewards read, shows no visit. The same member scanned at TRX, a live outlet, is identified and counts as a visit at TRX, and still none at KM Test.",
  files: { ...consentFile, ...onJoiningFiles },
  steps: [
    ...memberAtTrx('pass-test-visit-00000000000000000000'),
    ...kmTestCashierSteps,
    { line: `crm identify-member --pass pass-test-visit-00000000000000000000 --at-station ${KM_TEST_CASHIER}`, expect: 'accepted', events: ['member identified'], capture: { testVisit: 'events.0.payload.identificationId' } },
    { line: 'crm show identifications --identification-id {testVisit}', expect: 'rows', row: { memberId: '{memberId}', outletId: '{testOutletId}', stationId: 'km-test-front' } },
    { line: 'crm show member-activity --member-id {memberId}', expect: 'rows', row: { memberId: '{memberId}', visitDays: [], lastVisitAt: null, visitsByOutlet: {} } },
    { line: `crm identify-member --pass pass-test-visit-00000000000000000000 --at-station ${TRX_CASHIER}`, expect: 'accepted', events: ['member identified'], capture: { trxVisit: 'events.0.payload.identificationId' } },
    { line: 'crm show identifications --identification-id {trxVisit}', expect: 'rows', row: { memberId: '{memberId}', outletId: '{outletId}', stationId: 'trx-front' } },
    { line: 'crm show member-activity --member-id {memberId}', expect: 'rows', row: { memberId: '{memberId}', visitsByOutlet: { '{outletId}': 1 } }, noRow: { visitsByOutlet: { '{testOutletId}': 1 } } },
  ],
});

/** When the second redemption is tried: a fixed instant, so the outcome log's decided time can be read back. */
const SECOND_TRY = '2026-12-01T12:00:00+08:00';

export const redeemOnce = recipe('staff redeem a member\'s voucher once at the outlet', {
  journey: 'crm.redeem-voucher',
  intent: 'A member holds the voucher of the campaign that gives on joining. Scan the member QR at the TRX front cashier and redeem it: it is redeemed at TRX, at that station. On 1 December, scan again and redeem it again: refused "already redeemed" (exit 1), and the command outcome log keeps the refusal with the staff, the station, the voucher and when it was decided.',
  files: { ...consentFile, ...onJoiningFiles },
  steps: onClock('2026-11-01T12:00:00+08:00', [
    ...memberAtTrx('pass-ben-phone-0000000000000000000'),
    { line: 'crm show vouchers --as member:pass-ben-phone-0000000000000000000', expect: 'rows', capture: { voucherId: 'rows.0.voucherId' } },
    { line: `crm identify-member --pass pass-ben-phone-0000000000000000000 --at-station ${TRX_CASHIER}`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {voucherId} --at-station ${TRX_CASHIER}`, expect: 'accepted', events: ['voucher redeemed'] },
    { line: 'crm show vouchers --voucher-id {voucherId}', expect: 'rows', row: { voucherId: '{voucherId}', status: 'redeemed', redeemed: { outletId: '{outletId}', stationId: 'trx-front' } } },
    { line: `crm identify-member --pass pass-ben-phone-0000000000000000000 --at-station ${TRX_CASHIER} --at ${SECOND_TRY}`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {voucherId} --at-station ${TRX_CASHIER} --at ${SECOND_TRY}`, expect: { refused: 'already redeemed' } },
    {
      line: 'outcomes --kind redeem-voucher --outcome refused',
      expect: 'rows',
      row: { kind: 'redeem voucher', outcome: 'refused', refusal: 'already redeemed', actor: { kind: 'staff', role: 'owner' }, stationId: 'trx-front', refs: { voucherId: '{voucherId}', identificationId: '{identificationId}' }, decidedAt: SECOND_TRY },
    },
  ]),
});

export const inviteAFriend = recipe('a friend joins through a member\'s invite link, and their first redemption earns the member a free bowl', {
  journey: 'crm.invite-a-friend',
  intent: 'Give a free 100 g bowl to each member whose invited friend redeems a first voucher. The open invite campaign, which the invite on the member page reads, rewards the inviter at the first redemption of the friend. Aina joins and reads her invite code; Ben joins with it (the link /join/<group>?r=<code>) and is linked to her; Ben redeems his opening voucher at TRX, which qualifies the referral and gives Aina the bowl; her invites show one friend joined, one qualified, one reward.',
  files: { ...consentFile, ...onJoiningFiles, 'bowl.json': JSON.stringify({ name: 'A free 100 g bowl', terms: { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 30 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } }), 'referral.json': JSON.stringify({ campaign: { name: 'Invite a friend', distribution: { kind: 'referral', rewardsPerInviter: 10 }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }) },
  steps: [
    { line: 'crm publish-offer --from bowl.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from referral.json', expect: 'accepted', capture: { referralId: 'events.0.payload.campaignId' } },
    { line: 'crm show open-referral', expect: 'rows', row: { referral: { to: 'inviter', trigger: 'on first redemption', from: '2026-01-01' } } },
    ...memberAtTrx('pass-aina-inviter-0000000000000000000'),
    { line: 'crm show invites --as member:pass-aina-inviter-0000000000000000000', expect: 'rows', capture: { inviteCode: 'rows.0.inviteCode' } },
    { line: 'crm start-sign-up --phone {phone2} --source invite', expect: 'accepted', capture: { friendChallenge: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {friendChallenge} --code {code} --pass pass-ben-friend-00000000000000000000 --invite {inviteCode} --from consent.json', expect: 'accepted', events: ['member referred'] },
    { line: 'crm show vouchers --as member:pass-ben-friend-00000000000000000000', expect: 'rows', capture: { friendVoucher: 'rows.0.voucherId' } },
    { line: `crm identify-member --pass pass-ben-friend-00000000000000000000 --at-station ${TRX_CASHIER}`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {friendVoucher} --at-station ${TRX_CASHIER}`, expect: 'accepted', events: ['voucher redeemed', 'referral qualified', 'voucher issued'] },
    { line: 'crm show invites --as member:pass-aina-inviter-0000000000000000000', expect: 'rows', row: { friendsJoined: 1, friendsQualified: 1, rewards: 1 } },
    { line: 'crm show vouchers --campaign-id {referralId} --as member:pass-aina-inviter-0000000000000000000', expect: 'rows', row: { why: { kind: 'referral' }, terms: { benefit: { kind: 'free grams', grams: 100 } } } },
  ],
});

const at = (instant: string) => `--at ${instant}`;
const lunchFiles = {
  ...consentFile,
  'lunch.json': JSON.stringify({ name: 'RM5 off weekday lunch', terms: rm5 }),
  'lunch-week.json': JSON.stringify({ campaign: { name: 'Kampong Mala opening week', distribution: { kind: 'by link', source: 'km-opening' }, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null } }),
};
const memberThroughQr = (pass: string, phone: string, when: string) => [
  { line: `crm start-sign-up --phone {${phone}} --source km-opening ${at(when)}`, expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
  { line: `seam one-time-code inbox --key {${phone}}`, capture: { code: 'code' } },
  { line: `crm join --challenge-id {challengeId} --code {code} --pass ${pass} --from consent.json ${at(when)}`, expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
] as const;

export const lunchOnly = recipe('a weekday lunch voucher is refused on Saturday, saying when it can be used', {
  journey: 'crm.redeem-voucher',
  intent: 'A member holds the RM5 weekday lunch voucher (Mon to Fri, 12:00 to 14:00). Scanned at TRX on Saturday 24 October at 12:30 it is refused "outside its days and hours" with the window; on Monday 26 October at 12:30 it is redeemed.',
  files: lunchFiles,
  steps: onClock('2026-10-23T11:00:00+08:00', [
    ...trxCashierSteps,
    { line: 'crm publish-offer --from lunch.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from lunch-week.json', expect: 'accepted', capture: { campaignId: 'events.0.payload.campaignId' } },
    ...memberThroughQr('pass-lunch-member-000000000000000000', 'phone', '2026-10-23T12:00:00+08:00'),
    { line: 'crm show vouchers --campaign-id {campaignId} --as member:pass-lunch-member-000000000000000000', expect: 'rows', capture: { voucherId: 'rows.0.voucherId' } },
    { line: `crm identify-member --pass pass-lunch-member-000000000000000000 --at-station ${TRX_CASHIER} ${at('2026-10-24T12:30:00+08:00')}`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {voucherId} ${at('2026-10-24T12:31:00+08:00')} --at-station ${TRX_CASHIER}`, expect: { refused: 'outside its days and hours' } },
    { line: `crm identify-member --pass pass-lunch-member-000000000000000000 --at-station ${TRX_CASHIER} ${at('2026-10-26T12:30:00+08:00')}`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {voucherId} ${at('2026-10-26T12:31:00+08:00')} --at-station ${TRX_CASHIER}`, expect: 'accepted', events: ['voucher redeemed'] },
  ]),
});

export const voucherLapses = recipe('a voucher not used by its last day lapses, and its campaign counts it', {
  journey: 'crm.voucher-lapses',
  intent: 'A member gets the 7-day lunch voucher on Friday 23 October, good to the end of Thursday 29 October. On Friday 30 October the lapse schedule (here by hand, as the system) records it lapsed; the campaign counts one issued, one lapsed unused.',
  files: lunchFiles,
  steps: onClock('2026-10-23T11:00:00+08:00', [
    { line: 'crm publish-offer --from lunch.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from lunch-week.json', expect: 'accepted', capture: { campaignId: 'events.0.payload.campaignId' } },
    ...memberThroughQr('pass-lapse-member-000000000000000000', 'phone', '2026-10-23T12:00:00+08:00'),
    { line: `crm lapse-vouchers --date 2026-10-29 --as system:lapse-vouchers ${at('2026-10-29T23:00:00+08:00')}`, expect: 'accepted' },
    { line: 'crm show vouchers --campaign-id {campaignId} --as member:pass-lapse-member-000000000000000000', expect: 'rows', row: { status: 'usable' } },
    { line: `crm lapse-vouchers --date 2026-10-29 --as system:lapse-vouchers ${at('2026-10-30T01:00:00+08:00')}`, expect: 'accepted', events: ['voucher lapsed'] },
    { line: 'crm show vouchers --campaign-id {campaignId} --as member:pass-lapse-member-000000000000000000', expect: 'rows', row: { status: 'lapsed', expiresAt: '2026-10-29T23:59:59.999+08:00' } },
    { line: 'crm show campaign-results --campaign-id {campaignId}', expect: 'rows', row: { issued: 1, lapsedUnused: 1, redeemed: 0 } },
  ]),
});

export const campaignResultsByHand = recipe('the owner reads how a campaign did: issued, viewed, redeemed, revoked, face value, time to redeem', {
  journey: 'crm.campaign-results',
  intent: 'Three members get the opening-week voucher. One opens it on the member page and redeems it at TRX 90 minutes after it was issued; staff revoke another one issued in error. The campaign reads 3 issued, 1 viewed, 1 redeemed, 1 revoked, RM15 issued and RM5 redeemed in face value, the same for its one voucher, 90 minutes to redeem, counted in the within-two-hours bucket of the median.',
  files: lunchFiles,
  steps: onClock('2026-10-26T10:00:00+08:00', [
    ...trxCashierSteps,
    { line: 'crm publish-offer --from lunch.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from lunch-week.json', expect: 'accepted', capture: { campaignId: 'events.0.payload.campaignId' } },
    ...memberThroughQr('pass-results-one-0000000000000000000', 'phone', '2026-10-26T11:00:00+08:00'),
    ...memberThroughQr('pass-results-two-0000000000000000000', 'phone2', '2026-10-26T11:00:00+08:00'),
    ...memberThroughQr('pass-results-three-00000000000000000', 'phone3', '2026-10-26T11:00:00+08:00'),
    { line: 'crm show vouchers --campaign-id {campaignId} --as member:pass-results-one-0000000000000000000', expect: 'rows', capture: { firstVoucher: 'rows.0.voucherId' } },
    { line: `crm view-voucher --voucher-id {firstVoucher} --as member:pass-results-one-0000000000000000000 ${at('2026-10-26T12:00:00+08:00')}`, expect: 'accepted', events: ['voucher viewed'] },
    { line: `crm identify-member --pass pass-results-one-0000000000000000000 --at-station ${TRX_CASHIER} ${at('2026-10-26T12:29:00+08:00')}`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {firstVoucher} ${at('2026-10-26T12:30:00+08:00')} --at-station ${TRX_CASHIER}`, expect: 'accepted', events: ['voucher redeemed'] },
    { line: 'crm show vouchers --campaign-id {campaignId} --as member:pass-results-two-0000000000000000000', expect: 'rows', capture: { secondVoucher: 'rows.0.voucherId' } },
    { line: 'crm revoke-voucher --voucher-id {secondVoucher} --reason "issued in error"', expect: 'accepted', events: ['voucher revoked'] },
    { line: 'crm show campaign-results --campaign-id {campaignId}', expect: 'rows', row: { issued: 3, viewed: 1, redeemed: 1, revoked: 1, faceSenIssued: 1500, faceSenRedeemed: 500, minutesToRedeem: 90, faceSenIssuedByOffer: { '{offerId}': 1500 }, faceSenRedeemedByOffer: { '{offerId}': 500 }, redeemedWithinMinutes: { '120': 1 } } },
  ]),
});

export const memberLookup = recipe('staff find a member by phone, in any country code, with their vouchers', {
  journey: 'crm.member-lookup',
  intent: 'A student with a Singapore number joins. Staff type the number with its country code: the member row comes back with the phone masked, and the member id finds their vouchers.',
  files: { ...consentFile, ...onJoiningFiles },
  steps: [
    ...onJoiningSteps,
    { line: 'crm start-sign-up --phone +6591234567 --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key +6591234567', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm show members --phone +6591234567', expect: 'rows', row: { memberId: '{memberId}', source: 'poster-a' } },
    { line: 'crm show vouchers --member-id {memberId}', expect: 'rows', row: { memberId: '{memberId}', status: 'usable' } },
  ],
});

/** Two passes a recipe's members hold, as a member page makes one: 32 or more URL-safe characters. */
const AINA_PASS = 'aina-pass-0000000000000000000000000001';
const BEN_PASS = 'ben-pass-00000000000000000000000000002';
const CHONG_PASS = 'chong-pass-000000000000000000000000003';
const DEVI_PASS = 'devi-pass-0000000000000000000000000004';

const MINI = '01a10000-0000-7000-8000-00000000e001';
const BABY = '01a10000-0000-7000-8000-00000000e002';
const KAKI = '01a10000-0000-7000-8000-00000000e003';
const OG = '01a10000-0000-7000-8000-00000000e004';
const BOSS = '01a10000-0000-7000-8000-00000000e005';
type TierFile = { readonly tierId: string; readonly name: { readonly en: string; readonly ms?: string; readonly zh?: string }; readonly badge?: string; readonly fromSpendSen: number; readonly gives: readonly { readonly kind: 'cashback'; readonly rateBp: number }[] };
const tierFile = (tierId: string, en: string, fromSpendSen: number, rateBp: number, extra: Partial<TierFile> = {}): TierFile => ({ tierId, name: { en }, fromSpendSen, gives: rateBp === 0 ? [] : [{ kind: 'cashback', rateBp }], ...extra });
const malaTiers: readonly TierFile[] = [tierFile(MINI, 'Mala Mini', 0, 50), tierFile(BABY, 'Mala Baby', 10_000, 100), tierFile(KAKI, 'Mala Kaki', 50_000, 150), tierFile(OG, 'Mala OG', 150_000, 200)];
const rulesFile = (tiers: readonly TierFile[], rounding: 'up' | 'half up' | 'down' = 'up', capPerBillSen: number | null = null) => ({ rounding, collectHours: 24, capPerBillSen, tiers });
const programmeFile = (expected: number, tiers: readonly TierFile[], more: { readonly rounding?: 'up' | 'half up' | 'down'; readonly capPerBillSen?: number; readonly moves?: readonly { readonly from: string; readonly to: string }[] } = {}) => JSON.stringify({ expected, programme: rulesFile(tiers, more.rounding, more.capPerBillSen ?? null), moves: more.moves ?? [] });

/** Kampong Mala's four tiers, Mala Mini earning 0.5% from RM0, as the first programme (`--from cashback-programme.json`): for a kiosk recipe whose bill earns cashback. */
export const cashbackProgrammeFiles = { 'cashback-programme.json': programmeFile(0, malaTiers) };

/** The owner publishes cashbackProgrammeFiles' programme: revision 1. */
export const publishCashbackProgrammeStep = { line: 'crm publish-programme --from cashback-programme.json', expect: 'accepted', events: ['programme published'] } as const;

export const memberTierAndCashback = recipe("a new member's standing reads the first tier, and RM0.00", {
  journey: 'crm.member-tier',
  intent: "The owner publishes Kampong Mala's programme: Mala Mini from joining, Mala Baby from RM100, Mala Kaki from RM500 and Mala OG from RM1,500 spent. Aina joins with a member pass and reads her own standing as the membership projection holds it: no cashback held, nothing spent and no tier recorded yet, so Mala Mini, RM100 to Mala Baby, and RM0.00 of cashback.",
  files: { ...consentFile, 'programme.json': programmeFile(0, malaTiers) },
  steps: [
    { line: 'crm publish-programme --from programme.json', expect: 'accepted', events: ['programme published'] },
    { line: 'crm show programme', expect: 'rows', row: { live: { revision: 1, currency: 'MYR', ...rulesFile(malaTiers) } } },
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${AINA_PASS} --from consent.json`, expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
    { line: `crm show membership --as member:${AINA_PASS}`, expect: 'rows', row: { memberId: '{memberId}', cashbackSen: 0, spendSen: 0, tier: null } },
  ],
});

export const memberNumberLookup = recipe('each member gets the next member number as they join, and staff find a member by it', {
  journey: 'crm.member-number',
  intent: 'Aina joins first and gets member number 100001; Ben joins after and gets 100002. Each reads their own number with their pass, the one their page shows under the member QR. Staff type 100002 at the counter: the member row that comes back is Ben\'s.',
  files: consentFile,
  steps: [
    { line: 'crm start-sign-up --phone +60123000001 --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key +60123000001', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${AINA_PASS} --from consent.json`, expect: 'accepted', events: ['member joined'], capture: { ainaId: 'events.0.payload.memberId' } },
    { line: `crm show membership --as member:${AINA_PASS}`, expect: 'rows', row: { memberId: '{ainaId}', memberNumber: 100001 } },
    { line: 'crm start-sign-up --phone +60123000002 --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key +60123000002', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${BEN_PASS} --from consent.json`, expect: 'accepted', capture: { benId: 'events.0.payload.memberId' } },
    { line: `crm show membership --as member:${BEN_PASS}`, expect: 'rows', row: { memberId: '{benId}', memberNumber: 100002 } },
    { line: 'crm show members --member-number 100002', expect: 'rows', row: { memberId: '{benId}', memberNumber: 100002 } },
    { line: 'crm number-member --member-id {benId}', expect: { refused: 'already numbered' } },
  ],
});

/** Badges as the cloud names uploads to crm's tier-badge slot: a UUIDv7 and its extension. */
const MINI_BADGE = '01a10000-0000-7000-8000-00000000ba01.png';
const BABY_BADGE = '01a10000-0000-7000-8000-00000000ba02.png';
const KAKI_BADGE = '01a10000-0000-7000-8000-00000000ba03.png';
const OG_BADGE = '01a10000-0000-7000-8000-00000000ba04.png';
const CASHBACK_ICON = '01a10000-0000-7000-8000-00000000ba05.png';
const INFO_ICON = '01a10000-0000-7000-8000-00000000ba06.png';
const MASCOT = '01a10000-0000-7000-8000-00000000ba07.png';
const STORE_ICON = '01a10000-0000-7000-8000-00000000ba08.png';

export const tierBadges = recipe("the owner gives each tier its bear badge, and the cashback and info button their icons; a tier keeps its badge through a rename, and a picture left out stays", {
  intent: "Kampong Mala's owner uploads a badge for each tier, the cashback icon and the info icon to the public tier-badge slot. The badges are part of the programme: published with it, and kept by a tier that is renamed. The icons are the member page's own pictures: set apart, so a new look makes no new version of the programme. A picture left out keeps the one in force; null takes it off.",
  files: {
    'badges.json': programmeFile(0, [
      { ...tierFile(MINI, 'Mala Mini', 0, 50), badge: MINI_BADGE },
      { ...tierFile(BABY, 'Mala Baby', 10_000, 100), badge: BABY_BADGE },
      { ...tierFile(KAKI, 'Mala Kaki', 50_000, 150), badge: KAKI_BADGE },
      { ...tierFile(OG, 'Mala OG', 150_000, 200), badge: OG_BADGE },
    ]),
    'icons.json': JSON.stringify({ pictures: { cashbackIcon: CASHBACK_ICON, infoIcon: INFO_ICON } }),
    'no-info-icon.json': JSON.stringify({ pictures: { infoIcon: null } }),
  },
  steps: [
    { line: 'crm publish-programme --from badges.json', expect: 'accepted', events: ['programme published'] },
    { line: 'crm show programme', expect: 'rows', row: { live: { revision: 1, tiers: [{ tierId: MINI, badge: MINI_BADGE }, { tierId: BABY, badge: BABY_BADGE }, { tierId: KAKI, badge: KAKI_BADGE }, { tierId: OG, badge: OG_BADGE }] } } },
    { line: 'crm set-membership-pictures --from icons.json', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show membership-pictures', expect: 'rows', row: { pictures: { cashbackIcon: CASHBACK_ICON, infoIcon: INFO_ICON } } },
    { line: 'crm set-membership-pictures --from no-info-icon.json', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show membership-pictures', expect: 'rows', row: { pictures: { cashbackIcon: CASHBACK_ICON } } },
    { line: 'crm show programme', expect: 'rows', row: { live: { revision: 1 } } },
  ],
});

export const cardMascot = recipe("the owner puts the mascot bear on every member's card, in the tier badge's place", {
  intent: "Kampong Mala's owner uploads the mascot (the Bear IP) to the public tier-badge slot and sets it on the member page: every member's card shows it where the tier badge was, the tier's name under it. Setting the pictures again without it keeps it; null takes it off, and the card shows the tier badge again.",
  files: {
    'mascot.json': JSON.stringify({ pictures: { mascot: MASCOT } }),
    'other.json': JSON.stringify({ pictures: { cashbackIcon: CASHBACK_ICON } }),
    'no-mascot.json': JSON.stringify({ pictures: { mascot: null } }),
  },
  steps: [
    { line: 'crm set-membership-pictures --from mascot.json', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show membership-pictures', expect: 'rows', row: { pictures: { mascot: MASCOT } } },
    { line: 'crm set-membership-pictures --from other.json', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show membership-pictures', expect: 'rows', row: { pictures: { mascot: MASCOT, cashbackIcon: CASHBACK_ICON } } },
    { line: 'crm set-membership-pictures --from no-mascot.json', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show membership-pictures', expect: 'rows', row: { pictures: { cashbackIcon: CASHBACK_ICON } } },
  ],
});

export const storeIcon = recipe("the owner puts the medal on the member page's Rewards store row, in place of the bag", {
  intent: "Kampong Mala's owner uploads the medal to the public tier-badge slot and sets it on the member page as the store icon: the Rewards store row on every member page shows it where the bag was. Setting the pictures again without it keeps it; null takes it off, and the row shows the bag again.",
  files: {
    'store-icon.json': JSON.stringify({ pictures: { storeIcon: STORE_ICON } }),
    'other.json': JSON.stringify({ pictures: { cashbackIcon: CASHBACK_ICON } }),
    'no-store-icon.json': JSON.stringify({ pictures: { storeIcon: null } }),
  },
  steps: [
    { line: 'crm set-membership-pictures --from store-icon.json', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm set-membership-pictures --from other.json', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show membership-pictures', expect: 'rows', row: { pictures: { storeIcon: STORE_ICON, cashbackIcon: CASHBACK_ICON } } },
    { line: 'crm set-membership-pictures --from no-store-icon.json', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show membership-pictures', expect: 'rows', row: { pictures: { cashbackIcon: CASHBACK_ICON } } },
  ],
});

/** A picture as the cloud names an upload to crm's offer-image slot: a UUIDv7 and its extension. */
const BOWL_PICTURE = '01a10000-0000-7000-8000-00000000b0b1.png';

export const voucherImage = recipe("the owner puts a picture on an offer, and a voucher given before it shows it", {
  journey: 'crm.voucher-image',
  intent: 'Aina holds the opening voucher (free 100 g). The owner then uploads a picture of the bowl to the offer-image slot and sets it on the offer: the offer keeps its revision, and the offer images every member page reads show the picture for the offer of the voucher she already holds.',
  files: { ...consentFile, ...onJoiningFiles },
  steps: [
    ...onJoiningSteps,
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${AINA_PASS} --from consent.json`, expect: 'accepted', events: ['voucher issued'] },
    { line: `crm set-offer-image --offer-id {openingOffer} --image ${BOWL_PICTURE}`, expect: 'accepted', events: ['offer image set'] },
    { line: 'crm show offers --offer-id {openingOffer}', expect: 'rows', row: { offerId: '{openingOffer}', revision: 1, image: BOWL_PICTURE } },
    { line: `crm show vouchers --as member:${AINA_PASS}`, expect: 'rows', row: { offer: { offerId: '{openingOffer}', revision: 1 } } },
    { line: 'crm show offer-images', expect: 'rows', row: { offerId: '{openingOffer}', image: BOWL_PICTURE } },
  ],
});

const REGULARS = '01a10000-0000-7000-8000-00000000c0de';

export const audienceCampaign = recipe('the owner issues a campaign to the regulars of the last 30 days; each voucher says why and how it was personalised; a visit after counts', {
  journey: 'crm.audience-campaign',
  intent: 'Two members visit TRX. The owner names the segment "visited in the last 30 days" and runs a campaign to it with personalisation up to RM10: each member gets a voucher that records the run, the rule and the policy with its inputs and reason. When one comes back, the visit is attributed to the campaign for lift.',
  files: {
    ...consentFile,
    ...onJoiningFiles,
    'lunch.json': JSON.stringify({ name: 'RM5 off weekday lunch', terms: rm5 }),
    'regulars.json': JSON.stringify({ name: 'Visited in the last 30 days', rule: { kind: 'regular', visits: 1, withinDays: 30 } }),
    'audience.json': JSON.stringify({ campaign: { name: 'Come back for lunch', distribution: { kind: 'to audience', segmentId: REGULARS, holdoutPercent: 0, personalise: { maxSen: 1000 }, send: null }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
  },
  steps: [
    ...memberAtTrx('pass-regular-one-000000000000000000'),
    { line: `crm identify-member --pass pass-regular-one-000000000000000000 --at-station ${TRX_CASHIER}`, expect: 'accepted' },
    { line: `crm define-segment --from regulars.json --command-id ${REGULARS}`, expect: 'accepted', events: ['segment defined'] },
    { line: 'crm publish-offer --from lunch.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from audience.json', expect: 'accepted', capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm start-campaign-run --campaign-id {campaignId}', expect: 'accepted', events: ['campaign run started'], capture: { runId: 'events.0.payload.runId' } },
    { line: 'crm show campaign-runs --run-id {runId}', expect: 'rows', row: { runId: '{runId}', campaignId: '{campaignId}' } },
    { line: 'crm show vouchers --campaign-id {campaignId} --as member:pass-regular-one-000000000000000000', expect: 'rows', row: { why: { kind: 'audience', runId: '{runId}', rule: { kind: 'regular' } }, personalisation: { policy: { name: 'rules' }, reasons: ['default offer'] } } },
    { line: `crm identify-member --pass pass-regular-one-000000000000000000 --at-station ${TRX_CASHIER}`, expect: 'accepted', events: ['visit attributed'] },
    { line: 'crm show campaign-results --campaign-id {campaignId}', expect: 'rows', row: { treated: 1, holdout: 0, treatedVisited: 1 } },
  ],
});

/** The TRX entrance voucher station, its five lucky-draw offers and the draw campaign it draws from. */
const VOUCHER_STATION = 'trx-entrance-token-00000000000000000000';
const KM_TEST_VOUCHER_STATION = 'km-test-entrance-token-0000000000000000';
const luckyDrawFiles = {
  ...consentFile,
  ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`reward-${String(n)}.json`, JSON.stringify({ name: `RM${String(n)} off`, terms: { ...rm5, window: null, benefit: { kind: 'amount off', sen: n * 100 } } })])),
  'lucky-draw.json': JSON.stringify({ campaign: { name: 'Opening lucky draw', distribution: { kind: 'by draw' }, rule: 'random one', entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
};
const luckyDrawSteps = [
  ...trxEntranceSteps(VOUCHER_STATION),
  ...[1, 2, 3, 4, 5].map((n) => ({ line: `crm publish-offer --from reward-${String(n)}.json`, expect: 'accepted', capture: { [`reward${String(n)}`]: 'events.0.payload.offerId' } }) as const),
  { line: 'crm set-campaign --offer-ids {reward1},{reward2},{reward3},{reward4},{reward5} --from lucky-draw.json', expect: 'accepted', events: ['campaign set'], capture: { campaignId: 'events.0.payload.campaignId' } },
  { line: 'crm set-voucher-station --station-id trx-entrance --campaign-id {campaignId}', expect: 'accepted', events: ['voucher station set'] },
] as const;
const press = (draw: string) => ({ line: `crm make-draw --as customer --at-station ${VOUCHER_STATION}`, expect: 'accepted', events: ['draw made'], capture: { [draw]: 'events.0.payload.drawId', [`${draw}Offer`]: 'events.0.payload.offerIds.0' } }) as const;

export const luckyDraw = recipe('a press on the voucher station draws one of five rewards; scanning its QR issues exactly that one, at the station\'s outlet', {
  journey: 'crm.lucky-draw',
  intent: 'The owner sets the opening lucky draw: five offers, one at random, given at the TRX entrance voucher station. A customer presses its button: the draw holds one of the five. They scan its QR and join with it: they hold exactly that offer, and the claim is recorded at TRX. The campaign counts one draw, one claimed, one issued.',
  files: luckyDrawFiles,
  steps: [
    ...luckyDrawSteps,
    press('draw'),
    { line: 'crm show draws --draw-id {draw}', expect: 'rows', row: { drawId: '{draw}', campaignId: '{campaignId}', stationId: 'trx-entrance', outletId: '{outletId}', claimedBy: null } },
    { line: 'crm start-sign-up --phone {phone} --source trx-entrance', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --draw {draw} --from consent.json', expect: 'accepted', events: ['member joined', 'voucher issued', 'draw claimed'], capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm show vouchers --member-id {memberId}', expect: 'rows', row: { campaignId: '{campaignId}', offer: { offerId: '{drawOffer}' }, drawId: '{draw}', why: { kind: 'drawn', stationId: 'trx-entrance' } } },
    { line: 'crm show draws --draw-id {draw}', expect: 'rows', row: { claimedBy: '{memberId}', outletId: '{outletId}' } },
    { line: 'crm show campaign-results --campaign-id {campaignId}', expect: 'rows', row: { drawn: 1, claimed: 1, issued: 1 } },
  ],
});

export const testOutletDraw = recipe("a press on a test outlet's voucher station draws, and its QR is claimed as at any outlet", {
  intent:
    "Kampong Mala has TRX and KM Test, a test outlet, where staff rehearse. The owner binds a voucher station at KM Test and sets it to the opening lucky draw. A customer presses its button: the draw is shown at KM Test. They scan its QR and join with it: the draw is claimed, as at a live outlet, so the voucher station can be rehearsed before an outlet goes live.",
  files: luckyDrawFiles,
  steps: [
    ...trxSteps,
    ...kmTestCashierSteps,
    ...kmTestEntranceSteps(KM_TEST_VOUCHER_STATION),
    ...[1, 2, 3, 4, 5].map((n) => ({ line: `crm publish-offer --from reward-${String(n)}.json`, expect: 'accepted', capture: { [`reward${String(n)}`]: 'events.0.payload.offerId' } }) as const),
    { line: 'crm set-campaign --offer-ids {reward1},{reward2},{reward3},{reward4},{reward5} --from lucky-draw.json', expect: 'accepted', events: ['campaign set'], capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm set-voucher-station --station-id km-test-entrance --campaign-id {campaignId}', expect: 'accepted', events: ['voucher station set'] },
    { line: `crm make-draw --as customer --at-station ${KM_TEST_VOUCHER_STATION}`, expect: 'accepted', events: ['draw made'], capture: { draw: 'events.0.payload.drawId' } },
    { line: 'crm show draws --draw-id {draw}', expect: 'rows', row: { drawId: '{draw}', campaignId: '{campaignId}', stationId: 'km-test-entrance', outletId: '{testOutletId}', claimedBy: null } },
    { line: 'crm start-sign-up --phone {phone} --source km-test-entrance', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --draw {draw} --from consent.json', expect: 'accepted', events: ['member joined', 'draw claimed'], capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm show draws --draw-id {draw}', expect: 'rows', row: { claimedBy: '{memberId}', outletId: '{testOutletId}' } },
  ],
});

export const oneRewardPerCampaign = recipe('a member gets one reward per campaign: another QR of the same draw campaign is refused, and a used draw cannot be claimed again', {
  journey: 'crm.one-reward-per-campaign',
  intent: 'A customer joins with a draw from the TRX entrance and holds its reward. They press again and scan the new QR on the phone that holds their pass: refused "already entered". A second customer scans the first, used QR and joins: the reward is withheld, "draw used". The second draw stays unclaimed.',
  files: luckyDrawFiles,
  steps: [
    ...luckyDrawSteps,
    press('first'),
    { line: 'crm start-sign-up --phone {phone} --source trx-entrance', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --draw {first} --pass pass-lucky-member-0000000000000000000 --from consent.json', expect: 'accepted', events: ['voucher issued', 'draw claimed'] },
    press('second'),
    { line: 'crm enter-campaign --draw {second} --as member:pass-lucky-member-0000000000000000000', expect: { refused: 'already entered' } },
    { line: 'crm start-sign-up --phone {phone2} --source trx-entrance', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --draw {first} --from consent.json', expect: 'accepted', events: ['member joined', 'voucher withheld'] },
    { line: 'crm show draws --draw-id {second}', expect: 'rows', row: { drawId: '{second}', claimedBy: null } },
    { line: 'crm show campaign-results --campaign-id {campaignId}', expect: 'rows', row: { drawn: 2, claimed: 1, issued: 1, withheld: { 'draw used': 1 } } },
  ],
});

/** The hoarding campaign by voucher QR: one RM10 voucher behind each of four printed QR codes, one voucher per member whichever they scan. */
const hoardingQrFiles = {
  ...consentFile,
  ...Object.fromEntries(['a', 'b'].map((qr) => [`rm10-${qr}.json`, JSON.stringify({ name: `RM10 off, hoarding ${qr.toUpperCase()}`, terms: { ...rm5, window: null, benefit: { kind: 'amount off', sen: 1000 } } })])),
  'hoarding-qrs.json': JSON.stringify({ campaign: { name: 'TRX hoarding QRs', distribution: { kind: 'by link', source: 'trx-hoarding' }, onePerMember: true, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
};

export const oneRewardPerCampaignByVoucherQr = recipe("a campaign set to one voucher per member: the member who took voucher A by its own QR is refused at voucher B's QR", {
  journey: 'crm.one-reward-per-campaign',
  intent: 'The owner sets the TRX hoarding campaign: an RM10 voucher behind each of its printed QR codes, A and B, and ticks one voucher per member, whichever QR. A customer scans hoarding QR A and joins: they hold voucher A. They scan hoarding QR B on the phone that holds their pass: refused "already entered", and they still hold A alone. The campaign counts one issued.',
  files: hoardingQrFiles,
  steps: [
    { line: 'crm publish-offer --from rm10-a.json', expect: 'accepted', capture: { a: 'events.0.payload.offerId' } },
    { line: 'crm publish-offer --from rm10-b.json', expect: 'accepted', capture: { b: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {a},{b} --from hoarding-qrs.json', expect: 'accepted', events: ['campaign set'], capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm start-sign-up --phone {phone} --source trx-hoarding --offer {a}', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --pass pass-hoarding-qr-a-0000000000000000000 --from consent.json', expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm show vouchers --campaign-id {campaignId} --as member:pass-hoarding-qr-a-0000000000000000000', expect: 'rows', row: { memberId: '{memberId}', offer: { offerId: '{a}' }, why: { kind: 'entered', source: 'trx-hoarding' } } },
    { line: 'crm enter-campaign --source trx-hoarding --offer {b} --as member:pass-hoarding-qr-a-0000000000000000000', expect: { refused: 'already entered' } },
    { line: 'crm show campaign-results --campaign-id {campaignId}', expect: 'rows', row: { campaignId: '{campaignId}', issued: 1 } },
  ],
});

/** The hoarding campaign by placement: two posters, each with its own tag and QR; B gives its own voucher. Offer ids fixed by --command-id so the campaign file can name B's. */
const HOARDING_OFFER = '01a20000-0000-7000-8000-00000000e00a';
const HOARDING_B_OFFER = '01a20000-0000-7000-8000-00000000e00b';
const placementFiles = {
  ...consentFile,
  'rm10.json': JSON.stringify({ name: 'RM10 off, hoarding', terms: { ...rm5, window: null, benefit: { kind: 'amount off', sen: 1000 } } }),
  'rm15-b.json': JSON.stringify({ name: 'RM15 off, hoarding B', terms: { ...rm5, window: null, benefit: { kind: 'amount off', sen: 1500 } } }),
  'hoarding-placements.json': JSON.stringify({
    campaign: {
      name: 'TRX hoarding',
      distribution: { kind: 'by link', source: 'trx-hoarding', placements: [{ name: 'Hoarding A, by the lift', source: 'trx-hoarding-a', offer: HOARDING_OFFER }, { name: 'Hoarding B, by the escalator', source: 'trx-hoarding-b', offer: HOARDING_B_OFFER }] },
      // Each poster gives its own voucher, and a member takes one of the campaign in all: without this a placement's own voucher counts per voucher, as a voucher's own QR does.
      onePerMember: true,
      entry: { from: '2026-01-01', until: null, window: null },
      cap: null,
      budgetSen: null,
    },
  }),
};

export const campaignPlacements = recipe("one campaign on two posters: each joiner's source is the placement they scanned, a placement can give its own voucher, and the member who took the voucher at one is refused at the other", {
  journey: 'crm.campaign-placements',
  intent: 'The owner sets the TRX hoarding campaign, one voucher per member, with two placements that each give their own voucher: hoarding A (tag trx-hoarding-a) gives RM10 off and hoarding B (tag trx-hoarding-b) gives RM15 off. A customer scans the QR of A and joins: their source is trx-hoarding-a and they hold the RM10 voucher. They scan the QR of B on the phone that holds their pass: refused "already entered". Another customer scans B and joins: their source is trx-hoarding-b and they hold the RM15 voucher. The first customer redeems theirs at the TRX front cashier. The group counts one member per tag, and the campaign per tag one sign-up and one voucher given, and one used at A.',
  files: placementFiles,
  steps: [
    ...trxCashierSteps,
    { line: `crm publish-offer --from rm10.json --command-id ${HOARDING_OFFER}`, expect: 'accepted' },
    { line: `crm publish-offer --from rm15-b.json --command-id ${HOARDING_B_OFFER}`, expect: 'accepted' },
    { line: `crm set-campaign --offer-ids ${HOARDING_OFFER},${HOARDING_B_OFFER} --from hoarding-placements.json`, expect: 'accepted', events: ['campaign set'], capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm start-sign-up --phone {phone} --source trx-hoarding-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${AINA_PASS} --from consent.json`, expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { memberId: 'events.0.payload.memberId' } },
    { line: `crm show vouchers --campaign-id {campaignId} --as member:${AINA_PASS}`, expect: 'rows', row: { memberId: '{memberId}', offer: { offerId: HOARDING_OFFER }, why: { kind: 'entered', source: 'trx-hoarding-a' } }, capture: { voucherId: 'rows.0.voucherId' } },
    { line: `crm enter-campaign --source trx-hoarding-b --as member:${AINA_PASS}`, expect: { refused: 'already entered' } },
    { line: 'crm start-sign-up --phone {phone2} --source trx-hoarding-b', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${BEN_PASS} --from consent.json`, expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { benId: 'events.0.payload.memberId' } },
    { line: `crm show vouchers --campaign-id {campaignId} --as member:${BEN_PASS}`, expect: 'rows', row: { memberId: '{benId}', offer: { offerId: HOARDING_B_OFFER }, why: { kind: 'entered', source: 'trx-hoarding-b' } } },
    { line: `crm identify-member --pass ${AINA_PASS} --at-station ${TRX_CASHIER}`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {voucherId} --at-station ${TRX_CASHIER}`, expect: 'accepted', events: ['voucher redeemed'] },
    { line: 'crm show member-count', expect: 'rows', row: { total: 2, bySource: { 'trx-hoarding-a': 1, 'trx-hoarding-b': 1 } } },
    { line: 'crm show campaign-results --campaign-id {campaignId}', expect: 'rows', row: { campaignId: '{campaignId}', issued: 2, redeemed: 1, joinedBySource: { 'trx-hoarding-a': 1, 'trx-hoarding-b': 1 }, issuedBySource: { 'trx-hoarding-a': 1, 'trx-hoarding-b': 1 }, redeemedBySource: { 'trx-hoarding-a': 1 } } },
  ],
});

/** Fixed outlet ids, so the placements file can name the outlet each poster stands at. */
const TRX_OUTLET = '01a20000-0000-7000-8000-0000000071a0';
const ORCHARD_OUTLET = '01a20000-0000-7000-8000-0000000071b0';
const recruitmentFiles = {
  ...placementFiles,
  'two-outlet-placements.json': JSON.stringify({
    campaign: {
      name: 'Two-outlet posters',
      distribution: { kind: 'by link', source: 'posters', outletId: ORCHARD_OUTLET, placements: [{ name: 'TRX poster', source: 'poster-trx', offer: HOARDING_OFFER, outletId: TRX_OUTLET }, { name: 'Orchard poster', source: 'poster-orchard', offer: HOARDING_OFFER, outletId: ORCHARD_OUTLET }, { name: 'Roadside banner', source: 'banner-roadside', offer: HOARDING_OFFER }] },
      entry: { from: '2026-01-01', until: null, window: null },
      cap: null,
      budgetSen: null,
    },
  }),
  'elsewhere-placement.json': JSON.stringify({
    campaign: {
      name: 'Bangsar poster',
      distribution: { kind: 'by link', source: 'bangsar', placements: [{ name: 'Bangsar poster', source: 'poster-bangsar', offer: HOARDING_OFFER, outletId: '01a20000-0000-7000-8000-0000000071c0' }] },
      entry: { from: '2026-01-01', until: null, window: null },
      cap: null,
      budgetSen: null,
    },
  }),
};

export const recruitmentOutlet = recipe("each member records the outlet that recruited them: the outlet of the poster or the campaign's own QR they scanned, and none for a plain link", {
  journey: 'crm.recruitment-outlet',
  intent: "KampongMala has two outlets, TRX and Orchard, and the owner puts a poster at each, each placement naming its outlet, and the campaign's own QR at Orchard's counter. A customer who scans the TRX poster is recruited at TRX, one who scans the Orchard poster at Orchard, one who scans the counter QR at Orchard, one who scans a roadside banner the owner set at no outlet is recruited at none, and so is one who joins by a plain link: the link names no outlet. A poster set at an outlet the group does not have is refused 'unknown outlet'.",
  files: recruitmentFiles,
  steps: [
    ...trxAtSteps(TRX_OUTLET),
    ...orchardAtSteps(ORCHARD_OUTLET),
    { line: `crm publish-offer --from rm10.json --command-id ${HOARDING_OFFER}`, expect: 'accepted' },
    { line: 'crm set-campaign --offer-ids ' + HOARDING_OFFER + ' --from two-outlet-placements.json', expect: 'accepted', events: ['campaign set'] },
    { line: 'crm start-sign-up --phone {phone2} --source poster-orchard', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${BEN_PASS} --from consent.json`, expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { benId: 'events.0.payload.memberId' } },
    { line: 'crm show members --member-id {benId}', expect: 'rows', row: { memberId: '{benId}', source: 'poster-orchard', recruitedAt: ORCHARD_OUTLET } },
    { line: 'crm start-sign-up --phone {phone3} --source poster-trx', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone3}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${CHONG_PASS} --from consent.json`, expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { chongId: 'events.0.payload.memberId' } },
    { line: 'crm show members --member-id {chongId}', expect: 'rows', row: { memberId: '{chongId}', source: 'poster-trx', recruitedAt: TRX_OUTLET } },
    { line: 'crm start-sign-up --phone {phone4} --source walk-in', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone4}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${DEVI_PASS} --from consent.json`, expect: 'accepted', events: ['member joined'], capture: { deviId: 'events.0.payload.memberId' } },
    { line: 'crm show members --member-id {deviId}', expect: 'rows', row: { memberId: '{deviId}', source: 'walk-in', recruitedAt: null } },
    { line: 'crm start-sign-up --phone {phone} --source posters', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${AINA_PASS} --from consent.json`, expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { ainaId: 'events.0.payload.memberId' } },
    { line: 'crm show members --member-id {ainaId}', expect: 'rows', row: { memberId: '{ainaId}', source: 'posters', recruitedAt: ORCHARD_OUTLET } },
    { line: 'crm start-sign-up --phone {phone5} --source banner-roadside', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone5}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { emilId: 'events.0.payload.memberId' } },
    { line: 'crm show members --member-id {emilId}', expect: 'rows', row: { memberId: '{emilId}', source: 'banner-roadside', recruitedAt: null } },
    { line: 'crm set-campaign --offer-ids ' + HOARDING_OFFER + ' --from elsewhere-placement.json', expect: { refused: 'unknown outlet' } },
  ],
});

const KM_TEST_OUTLET = '01a20000-0000-7000-8000-0000000071d0';
const EVERYONE = '01a10000-0000-7000-8000-00000000c0df';

export const testOutletJoin = recipe('a person who joins by a test outlet\'s QR is a real member: counted, given the joining voucher and in campaign audiences', {
  intent:
    "KampongMala has TRX and KM Test, a test outlet, with a poster of one campaign at each. Chong joins by the TRX poster and Ben by the KM Test one during a rehearsal, with Chong's invite code. Ben is a real member, recruited at KM Test (Joel, 2026-12-12): he gets the poster's voucher, Chong's invites count him, and the campaign counts both joins. The members count holds both, by their sources. The owner runs a campaign to everyone and both get its voucher; Ben's erasure counts as any member's.",
  files: {
    ...placementFiles,
    'test-outlet-posters.json': JSON.stringify({
      campaign: {
        name: 'Outlet posters',
        distribution: { kind: 'by link', source: 'posters', placements: [{ name: 'TRX poster', source: 'poster-trx', offer: HOARDING_OFFER, outletId: TRX_OUTLET }, { name: 'KM Test poster', source: 'poster-km-test', offer: HOARDING_OFFER, outletId: KM_TEST_OUTLET }] },
        entry: { from: '2026-01-01', until: null, window: null },
        cap: null,
        budgetSen: null,
      },
    }),
    'lunch.json': JSON.stringify({ name: 'RM5 off weekday lunch', terms: rm5 }),
    'everyone.json': JSON.stringify({ name: 'Everyone', rule: { kind: 'everyone' } }),
    'audience.json': JSON.stringify({ campaign: { name: 'Lunch for everyone', distribution: { kind: 'to audience', segmentId: EVERYONE, holdoutPercent: 0, personalise: null, send: null }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
  },
  steps: [
    ...trxAtSteps(TRX_OUTLET),
    ...kmTestAtSteps(KM_TEST_OUTLET),
    { line: `crm publish-offer --from rm10.json --command-id ${HOARDING_OFFER}`, expect: 'accepted' },
    { line: 'crm set-campaign --offer-ids ' + HOARDING_OFFER + ' --from test-outlet-posters.json', expect: 'accepted', events: ['campaign set'], capture: { postersId: 'events.0.payload.campaignId' } },
    { line: 'crm start-sign-up --phone {phone2} --source poster-trx', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${CHONG_PASS} --from consent.json`, expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { chongId: 'events.0.payload.memberId' } },
    { line: `crm show invites --as member:${CHONG_PASS}`, expect: 'rows', capture: { inviteCode: 'rows.0.inviteCode' } },
    { line: 'crm start-sign-up --phone {phone3} --source poster-km-test', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone3}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --pass ${BEN_PASS} --invite {inviteCode} --from consent.json`, expect: 'accepted', events: ['member joined', 'voucher issued', 'member referred'], capture: { benId: 'events.0.payload.memberId' } },
    { line: `crm show invites --as member:${CHONG_PASS}`, expect: 'rows', row: { friendsJoined: 1 } },
    { line: 'crm show members --member-id {benId}', expect: 'rows', row: { memberId: '{benId}', source: 'poster-km-test', recruitedAt: KM_TEST_OUTLET } },
    { line: `crm show vouchers --as member:${BEN_PASS}`, expect: 'rows', row: { memberId: '{benId}', campaignId: '{postersId}' } },
    { line: 'crm show campaign-results --campaign-id {postersId}', expect: 'rows', row: { issued: 2, joinedBySource: { 'poster-trx': 1, 'poster-km-test': 1 } } },
    { line: 'crm show member-count', expect: 'rows', row: { total: 2, erased: 0, bySource: { 'poster-trx': 1, 'poster-km-test': 1 } } },
    { line: `crm define-segment --from everyone.json --command-id ${EVERYONE}`, expect: 'accepted', events: ['segment defined'] },
    { line: 'crm publish-offer --from lunch.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from audience.json', expect: 'accepted', capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm start-campaign-run --campaign-id {campaignId}', expect: 'accepted', events: ['campaign run started'] },
    { line: 'crm show vouchers --campaign-id {campaignId}', expect: 'rows', row: { memberId: '{chongId}', why: { kind: 'audience' } } },
    { line: 'crm show vouchers --campaign-id {campaignId}', expect: 'rows', row: { memberId: '{benId}', why: { kind: 'audience' } } },
    { line: 'crm erase-member --member-id {benId}', expect: 'accepted', events: ['member erased'] },
    { line: 'crm show member-count', expect: 'rows', row: { total: 2, erased: 1 } },
  ],
});

export const testOutletLift = recipe("a member a campaign treats, scanned at a test outlet, is no visit the campaign's lift counts", {
  intent:
    "KampongMala has TRX and KM Test, a test outlet. The owner runs a campaign to every member, with no holdout. Aina, treated, is scanned at KM Test's counter during a rehearsal: the scan is test trading, so the campaign counts no treated visit. Scanned at TRX after, she is the treated visit it counts.",
  files: {
    ...consentFile,
    ...onJoiningFiles,
    'lunch.json': JSON.stringify({ name: 'RM5 off weekday lunch', terms: rm5 }),
    'everyone.json': JSON.stringify({ name: 'Everyone', rule: { kind: 'everyone' } }),
    'audience.json': JSON.stringify({ campaign: { name: 'Lunch for everyone', distribution: { kind: 'to audience', segmentId: EVERYONE, holdoutPercent: 0, personalise: null, send: null }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
  },
  steps: [
    ...memberAtTrx('pass-aina-treated-0000000000000000000'),
    ...kmTestCashierSteps,
    { line: `crm define-segment --from everyone.json --command-id ${EVERYONE}`, expect: 'accepted', events: ['segment defined'] },
    { line: 'crm publish-offer --from lunch.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from audience.json', expect: 'accepted', capture: { campaignId: 'events.0.payload.campaignId' } },
    { line: 'crm start-campaign-run --campaign-id {campaignId}', expect: 'accepted', events: ['campaign run started'] },
    { line: `crm identify-member --pass pass-aina-treated-0000000000000000000 --at-station ${KM_TEST_CASHIER}`, expect: 'accepted', events: ['member identified'] },
    { line: 'crm show campaign-results --campaign-id {campaignId}', expect: 'rows', row: { treated: 1, treatedVisited: 0 } },
    { line: `crm identify-member --pass pass-aina-treated-0000000000000000000 --at-station ${TRX_CASHIER}`, expect: 'accepted', events: ['member identified', 'visit attributed'] },
    { line: 'crm show campaign-results --campaign-id {campaignId}', expect: 'rows', row: { treated: 1, treatedVisited: 1 } },
  ],
});

export const testOutletReferral = recipe("a friend's first redemption at a test outlet qualifies no referral", {
  intent:
    "KampongMala has TRX and KM Test, a test outlet, and an invite campaign that rewards the inviter at the friend's first redemption. Ben joins with Aina's invite code and redeems his opening voucher at KM Test's counter during a rehearsal: the redemption is test trading, so it qualifies no referral and Aina gets no reward.",
  files: { ...consentFile, ...onJoiningFiles, 'bowl.json': JSON.stringify({ name: 'A free 100 g bowl', terms: { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 30 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } }), 'referral.json': JSON.stringify({ campaign: { name: 'Invite a friend', distribution: { kind: 'referral', rewardsPerInviter: 10 }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }) },
  steps: [
    { line: 'crm publish-offer --from bowl.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from referral.json', expect: 'accepted' },
    ...memberAtTrx('pass-aina-test-inviter-00000000000000'),
    ...kmTestCashierSteps,
    { line: 'crm show invites --as member:pass-aina-test-inviter-00000000000000', expect: 'rows', capture: { inviteCode: 'rows.0.inviteCode' } },
    { line: 'crm start-sign-up --phone {phone2} --source invite', expect: 'accepted', capture: { friendChallenge: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {friendChallenge} --code {code} --pass pass-ben-test-friend-000000000000000 --invite {inviteCode} --from consent.json', expect: 'accepted', events: ['member referred'] },
    { line: 'crm show vouchers --as member:pass-ben-test-friend-000000000000000', expect: 'rows', capture: { friendVoucher: 'rows.0.voucherId' } },
    { line: `crm identify-member --pass pass-ben-test-friend-000000000000000 --at-station ${KM_TEST_CASHIER}`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {friendVoucher} --at-station ${KM_TEST_CASHIER}`, expect: 'accepted', events: ['voucher redeemed'] },
    { line: 'crm show invites --as member:pass-aina-test-inviter-00000000000000', expect: 'rows', row: { friendsJoined: 1, friendsQualified: 0, rewards: 0 } },
  ],
});

/** The hoarding campaign by card: four rewards, a print run of 20 cards in four ranges of 5, one per machine. Ids fixed by --command-id so the print run file can name them. */
const CARD_OFFERS = [1, 2, 3, 4].map((n) => `01a20000-0000-7000-8000-00000000c00${String(n)}`);
const CARD_CAMPAIGN = '01a20000-0000-7000-8000-00000000c0c0';
const PRINT_RUN = '01a20000-0000-7000-8000-00000000c0b0';
/** A well-formed card code that no card of the print run holds. */
const UNKNOWN_CARD = '0000000000';
const cardFiles = {
  ...consentFile,
  ...onJoiningFiles,
  ...Object.fromEntries(
    [['Free 100 g', { kind: 'free grams', grams: 100 }], ['Free 150 g', { kind: 'free grams', grams: 150 }], ['Free water', { kind: 'free item', item: 'Water' }], ['Free fried item', { kind: 'free item', item: 'Fried item' }]].map(([name, benefit], n) => [
      `card-reward-${String(n + 1)}.json`,
      JSON.stringify({ name, terms: { benefit, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'days', days: 30 }, startsOn: '2026-11-01', orderTypes: ['dine in', 'takeaway'] } }),
    ]),
  ),
  'hoarding.json': JSON.stringify({ campaign: { name: 'TRX hoarding cards', distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
  'print-run.json': JSON.stringify({
    campaignId: CARD_CAMPAIGN,
    prefix: 'KM-TRX-',
    digits: 4,
    ranges: CARD_OFFERS.map((offerId, n) => ({ count: 5, offerId, label: ['Mala', 'Tomato', 'Herbal', 'Spicy'][n] })),
    secret: 'recipe-hoarding-print-secret-00000000000',
  }),
};
const printRunSteps = [
  ...CARD_OFFERS.map((offerId, n) => ({ line: `crm publish-offer --from card-reward-${String(n + 1)}.json --command-id ${offerId}`, expect: 'accepted' }) as const),
  { line: `crm set-campaign --offer-ids ${CARD_OFFERS.join(',')} --from hoarding.json --command-id ${CARD_CAMPAIGN}`, expect: 'accepted' },
  { line: `crm print-cards --from print-run.json --command-id ${PRINT_RUN}`, expect: 'accepted', events: ['cards printed'], capture: { mala: 'events.0.payload.cards.0.code', tomato: 'events.0.payload.cards.5.code', seventh: 'events.0.payload.cards.6.code', herbal: 'events.0.payload.cards.10.code', spicy: 'events.0.payload.cards.19.code' } },
] as const;

export const printRun = recipe('the owner makes a print run of 20 printed cards in four ranges, one reward per range, each card with its own code', {
  journey: 'crm.print-run',
  intent: 'Four rewards, a campaign that gives them by printed card, and a print run of 20 cards numbered KM-TRX-0001 to KM-TRX-0020 in four ranges of 5 (Mala, Tomato, Herbal, Spicy machines). The print run lists every card with its serial and its code, which the printer gets with the join link (/join/<group>?b=<print run>&c=<code>).',
  files: cardFiles,
  steps: [
    ...printRunSteps,
    // Every card's link carries its print run's id, which is the id the owner's print-cards command was sent under: a customer replaying it gets no card codes.
    { line: `crm start-sign-up --phone {phone} --source km-trx --command-id ${PRINT_RUN} --as customer`, expect: { invalid: 'this command id names another command' } },
    { line: `crm show print-runs --print-run-id ${PRINT_RUN}`, expect: 'rows', row: { printRunId: PRINT_RUN, prefix: 'KM-TRX-', digits: 4, ranges: [{ from: 1, to: 5, label: 'Mala', claimed: 0 }, { from: 6, to: 10, label: 'Tomato' }, { from: 11, to: 15, label: 'Herbal' }, { from: 16, to: 20, label: 'Spicy' }] } },
  ],
});

export const claimCard = recipe('a new person and a member each scan a card and hold its reward; a used card and a voided card are refused', {
  journey: 'crm.claim-card',
  intent: 'A new person scans Mala card 1 and joins with it: they hold its free 100 g. A member who joined from a poster scans Tomato card 6 on the phone that holds their pass: they hold its free 150 g, with no code. The member then scans the used Mala card: refused "card used"; a code no card of the print run holds is refused too, and the command outcome log keeps that attempt (the print run, never the code). The owner voids Spicy card 20 (lost); a third person who joins with it gets nothing, withheld "card void".',
  files: cardFiles,
  steps: [
    ...printRunSteps,
    { line: 'crm start-sign-up --phone {phone} --source km-trx', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --print-run ${PRINT_RUN} --card {mala} --from consent.json`, expect: 'accepted', events: ['member joined', 'voucher issued', 'card claimed'], capture: { newcomer: 'events.0.payload.memberId' } },
    { line: 'crm show vouchers --member-id {newcomer}', expect: 'rows', row: { campaignId: CARD_CAMPAIGN, why: { kind: 'card', printRunId: PRINT_RUN }, card: { serial: 1 }, terms: { benefit: { kind: 'free grams', grams: 100 } } } },
    { line: 'crm start-sign-up --phone {phone2} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --pass pass-card-member-00000000000000000000 --from consent.json', expect: 'accepted' },
    { line: `crm enter-campaign --print-run ${PRINT_RUN} --card {tomato} --as member:pass-card-member-00000000000000000000`, expect: 'accepted', events: ['voucher issued', 'card claimed'] },
    { line: `crm enter-campaign --print-run ${PRINT_RUN} --card {mala} --as member:pass-card-member-00000000000000000000`, expect: { refused: 'card used' } },
    { line: `crm enter-campaign --print-run ${PRINT_RUN} --card ${UNKNOWN_CARD} --as member:pass-card-member-00000000000000000000`, expect: { refused: 'unknown campaign' } },
    { line: 'outcomes --kind enter-campaign --outcome refused', expect: 'rows', row: { kind: 'enter campaign', refusal: 'unknown campaign', actor: { kind: 'member' }, refs: { printRun: PRINT_RUN }, fields: ['printRun', 'card'] } },
    { line: `crm void-cards --print-run-id ${PRINT_RUN} --first-serial 20 --last-serial 20`, expect: 'accepted', events: ['cards voided'] },
    { line: 'crm start-sign-up --phone {phone3} --source km-trx', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone3}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --print-run ${PRINT_RUN} --card {spicy} --from consent.json`, expect: 'accepted', events: ['member joined', 'voucher withheld'] },
  ],
});

/** Launch night at TRX: the card is scanned at 7 pm, scanned again a few seconds later, then again at 9.30 pm, when the diner joins. */
const SCANNED = '2026-10-26T19:00:00+08:00';
const SCANNED_AGAIN = '2026-10-26T19:00:20+08:00';
const BACK_LATER = '2026-10-26T21:30:00+08:00';
const CODE_ASKED = '2026-10-26T21:31:00+08:00';
const JOINED = '2026-10-26T21:32:00+08:00';

export const cardScanned = recipe('a card is scanned, left, scanned again later and joined: the print run shows it scanned and claimed, and the card its scan, code asked for and claim', {
  intent: 'A diner scans card KM-TRX-0007 at 7 pm and leaves: the card is scanned, once however often the page reloads within a minute. At 9.30 pm they scan it again and join with it. The print run counts it scanned and claimed in the Tomato range, and the card keeps its first and last scan, the code asked for and the claim, so scan to code to join can be timed. A code no card holds and a shared link add no event: both land in the command outcome log only.',
  files: cardFiles,
  steps: onClock('2026-10-26T18:00:00+08:00', [
    ...printRunSteps,
    { line: `crm open-join-page --source km-trx --print-run ${PRINT_RUN} --card {seventh} --as customer --at ${SCANNED}`, expect: 'accepted' },
    { line: `crm open-join-page --source km-trx --print-run ${PRINT_RUN} --card {seventh} --as customer --at ${SCANNED_AGAIN}`, expect: 'accepted' },
    { line: `crm open-join-page --source km-trx --print-run ${PRINT_RUN} --card {seventh} --as customer --at ${BACK_LATER}`, expect: 'accepted' },
    { line: `crm start-sign-up --phone {phone} --source km-trx --print-run ${PRINT_RUN} --card {seventh} --as customer --at ${CODE_ASKED}`, expect: 'accepted', events: ['sign-up code requested'], capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --print-run ${PRINT_RUN} --card {seventh} --from consent.json --as customer --at ${JOINED}`, expect: 'accepted', events: ['member joined', 'card claimed'] },
    {
      line: `crm show print-runs --print-run-id ${PRINT_RUN}`,
      expect: 'rows',
      row: { ranges: [{ label: 'Mala', scanned: 0 }, { label: 'Tomato', scanned: 1, claimed: 1, redeemed: 0 }, { label: 'Herbal', scanned: 0 }, { label: 'Spicy', scanned: 0 }] },
    },
    { line: `crm open-join-page --source km-trx --print-run ${PRINT_RUN} --card ${UNKNOWN_CARD} --as customer`, expect: { refused: 'unknown card' } },
    { line: 'crm open-join-page --source km-hoarding --as customer', expect: 'accepted' },
    { line: 'outcomes --kind open-join-page --outcome refused', expect: 'rows', row: { refusal: 'unknown card', actor: { kind: 'customer' }, refs: { printRun: PRINT_RUN, source: 'km-trx' }, fields: ['source', 'printRun', 'card'] } },
    { line: 'outcomes --kind open-join-page --outcome accepted', expect: 'rows', row: { refs: { source: 'km-hoarding' }, eventIds: [] } },
  ]),
});

const CASH_OFFER = '01a20000-0000-7000-8000-00000000cc01';
const CASH_SOUP = '01a20000-0000-7000-8000-00000000cc02';
const CASH_CAMPAIGN = '01a20000-0000-7000-8000-00000000ccc0';
const CASH_RUN = '01a20000-0000-7000-8000-00000000ccb0';
const cashRun = { campaignId: CASH_CAMPAIGN, prefix: 'KM-CV-', digits: 4, ranges: [{ count: 5, offerId: CASH_OFFER }], kind: 'cash voucher card', lastDay: '2027-03-31', orderTypes: ['dine in'] };
const cashTerms = (benefit: object) => ({ benefit, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] });

export const cashVoucherRun = recipe('the owner makes a print run of cash voucher cards: the system makes the codes and gives them once, in a file for the printer', {
  journey: 'crm.print-run-kind',
  intent:
    'Kampong Mala gives away RM50 cash voucher cards: whoever holds one scans it at the kiosk, with no sign-up. On 13 November the owner makes a run of 5, KM-CV-0001 to KM-CV-0005, for dine in only, good until 31 March 2027. The system makes each card\'s code and writes them once to cards.csv for the printer; the run itself keeps only a keyed hash of each code, its days and the order types its cards work for. A run for a voucher that is not a sum of money, or with a last day already past, is refused. Cards 4 and 5 are lost in the post and voided.',
  files: {
    'rm50.json': JSON.stringify({ name: 'RM50 Cash Voucher', terms: cashTerms({ kind: 'amount off', sen: 5000 }) }),
    'soup.json': JSON.stringify({ name: 'Free soup', terms: cashTerms({ kind: 'free item', item: 'Soup' }) }),
    'cash-campaign.json': JSON.stringify({ campaign: { name: 'Pre-opening cash voucher', distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
    'cash-run.json': JSON.stringify(cashRun),
    'soup-run.json': JSON.stringify({ ...cashRun, ranges: [{ count: 5, offerId: CASH_SOUP }] }),
    'late-run.json': JSON.stringify({ ...cashRun, lastDay: '2026-11-12' }),
  },
  writes: ['cards.csv', 'soup-cards.csv', 'late-cards.csv'],
  steps: onClock('2026-11-13T10:00:00+08:00', [
    { line: `crm publish-offer --from rm50.json --command-id ${CASH_OFFER}`, expect: 'accepted' },
    { line: `crm publish-offer --from soup.json --command-id ${CASH_SOUP}`, expect: 'accepted' },
    { line: `crm set-campaign --offer-ids ${CASH_OFFER},${CASH_SOUP} --from cash-campaign.json --command-id ${CASH_CAMPAIGN}`, expect: 'accepted' },
    { line: `crm print-cards --from cash-run.json --codes-to cards.csv --command-id ${CASH_RUN}`, expect: 'accepted', events: ['cards printed'] },
    {
      line: `crm show print-runs --print-run-id ${CASH_RUN}`,
      expect: 'rows',
      row: { printRunId: CASH_RUN, kind: 'cash voucher card', prefix: 'KM-CV-', digits: 4, firstDay: '2026-11-13', lastDay: '2027-03-31', orderTypes: ['dine in'], cards: {}, ranges: [{ from: 1, to: 5, voided: 0 }], cashCards: [1, 2, 3, 4, 5].map((serial) => ({ serial, voidedAt: null })) },
    },
    { line: 'crm print-cards --from soup-run.json --codes-to soup-cards.csv', expect: { refused: 'not a fixed amount' } },
    { line: 'crm print-cards --from late-run.json --codes-to late-cards.csv', expect: { refused: 'last day passed' } },
    { line: `crm void-cards --print-run-id ${CASH_RUN} --first-serial 4 --last-serial 5`, expect: 'accepted', events: ['cards voided'] },
    { line: `crm show print-runs --print-run-id ${CASH_RUN}`, expect: 'rows', row: { printRunId: CASH_RUN, ranges: [{ from: 1, to: 5, voided: 2 }] } },
  ]),
});

export const cardResults = recipe('the owner reads a print run: cards claimed, redeemed and voided per range, so the machines\' flavours can be counted', {
  journey: 'crm.card-results',
  intent: 'Two cards of the print run are claimed, Mala 1 and Herbal 11; the Mala reward is redeemed at the TRX front cashier on the opening day; Spicy 16 to 20 are voided. The print run reads per range: Mala 1 claimed 1 redeemed, Tomato nothing, Herbal 1 claimed, Spicy 5 voided.',
  files: cardFiles,
  steps: onClock('2026-11-01T11:00:00+08:00', [
    ...trxCashierSteps,
    ...printRunSteps,
    { line: 'crm start-sign-up --phone {phone} --source km-trx', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --print-run ${PRINT_RUN} --card {mala} --pass pass-card-redeemer-0000000000000000000 --from consent.json`, expect: 'accepted', capture: { voucherId: 'events.2.payload.voucherId' } },
    { line: 'crm start-sign-up --phone {phone2} --source km-trx', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --print-run ${PRINT_RUN} --card {herbal} --from consent.json`, expect: 'accepted' },
    { line: `crm identify-member --pass pass-card-redeemer-0000000000000000000 --at-station ${TRX_CASHIER} --at 2026-11-01T12:00:00+08:00`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {voucherId} --at-station ${TRX_CASHIER} --at 2026-11-01T12:01:00+08:00`, expect: 'accepted', events: ['voucher redeemed'] },
    { line: `crm void-cards --print-run-id ${PRINT_RUN} --first-serial 16 --last-serial 20`, expect: 'accepted' },
    {
      line: `crm show print-runs --print-run-id ${PRINT_RUN}`,
      expect: 'rows',
      row: { ranges: [{ label: 'Mala', claimed: 1, redeemed: 1, voided: 0 }, { label: 'Tomato', claimed: 0, redeemed: 0, voided: 0 }, { label: 'Herbal', claimed: 1, redeemed: 0, voided: 0 }, { label: 'Spicy', claimed: 0, redeemed: 0, voided: 5 }] },
    },
  ]),
});

export const referralOnSignUp = recipe('a friend types a member\'s invite code as they join; the referral pays on sign-up, both sides', {
  journey: 'crm.referral-on-sign-up',
  intent: 'A referral campaign that pays as the friend joins, to both: 10% off the bill, food only. Aina joins and reads her invite code from her profile; Ben types it as he joins (no link): he gets his own 10% off and Aina gets hers in the same answer; her invites show one friend joined and one reward.',
  files: {
    ...consentFile,
    ...onJoiningFiles,
    'ten-off.json': JSON.stringify({ name: '10% off the bill', terms: { benefit: { kind: 'percent off', percent: 10, capSen: null }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 30 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } }),
    'refer.json': JSON.stringify({ campaign: { name: 'Bring a friend', distribution: { kind: 'referral', rewardsPerInviter: 10, trigger: 'on sign-up', to: 'both' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
  },
  steps: [
    { line: 'crm publish-offer --from ten-off.json', expect: 'accepted', capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {offerId} --from refer.json', expect: 'accepted' },
    ...memberAtTrx('pass-aina-refers-00000000000000000000'),
    { line: 'crm show invites --as member:pass-aina-refers-00000000000000000000', expect: 'rows', capture: { inviteCode: 'rows.0.inviteCode' } },
    { line: 'crm start-sign-up --phone {phone2} --source direct', expect: 'accepted', capture: { friendChallenge: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone2}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {friendChallenge} --code {code} --pass pass-ben-typed-code-00000000000000000 --invite {inviteCode} --from consent.json', expect: 'accepted', events: ['member referred', 'referral qualified', 'voucher issued'] },
    { line: 'crm show vouchers --as member:pass-ben-typed-code-00000000000000000', expect: 'rows', row: { campaignName: 'Bring a friend', why: { kind: 'referred' } } },
    { line: 'crm show invites --as member:pass-aina-refers-00000000000000000000', expect: 'rows', row: { friendsJoined: 1, friendsQualified: 1, rewards: 1 } },
  ],
});

export const cashierCounter = recipe("TRX's outlet manager serves at their counter: identifies a member and redeems; setting a campaign up is not theirs", {
  journey: 'crm.cashier-counter',
  intent: "The owner sets up TRX and its front cashier station (as at the opening) and makes an outlet manager of TRX. The outlet manager, signed in for the shift on that station, scans Aina's member QR and redeems her opening voucher. The same outlet manager ending a campaign is not allowed: that is the owner's.",
  files: { ...consentFile, ...onJoiningFiles },
  steps: [
    ...memberAtTrx('pass-aina-at-counter-00000000000000000'),
    outletManagerStep(TRX_MANAGER),
    { line: 'crm show vouchers --as member:pass-aina-at-counter-00000000000000000', expect: 'rows', capture: { voucherId: 'rows.0.voucherId', campaignId: 'rows.0.campaignId' } },
    { line: `crm identify-member --pass pass-aina-at-counter-00000000000000000 --at-station ${TRX_CASHIER} ${asTrxManager}`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {voucherId} --at-station ${TRX_CASHIER} ${asTrxManager}`, expect: 'accepted', events: ['voucher redeemed'] },
    { line: `crm end-campaign --campaign-id {campaignId} ${asTrxManager}`, expect: 'not allowed' },
  ],
});

const joiningOn = (alsoOn: readonly string[]) => JSON.stringify({ campaign: { name: 'Welcome 100 g', distribution: { kind: 'on join', alsoOn }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } });

export const cardAndJoining = recipe('a hoarding card\'s joiner holds the card\'s reward and the joining voucher, which the joining campaign also gives on printed cards', {
  intent: 'The joining voucher (free 100 g) is set to give also to people who join through a printed card, an event QR, a draw or an invite, as the form ticks by default. A new person scans Mala card 1 and joins: they hold the card\'s 100 g and the joining voucher, whose why says they joined via a printed card.',
  files: { ...cardFiles, 'joining-all.json': joiningOn(['event QR', 'draw', 'printed card', 'referral']) },
  steps: [
    { line: 'crm publish-offer --from opening-bowl.json', expect: 'accepted', capture: { openingOffer: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {openingOffer} --from joining-all.json', expect: 'accepted' },
    ...printRunSteps,
    { line: 'crm start-sign-up --phone {phone} --source km-trx', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --print-run ${PRINT_RUN} --card {mala} --pass pass-card-and-joining-000000000000000 --from consent.json`, expect: 'accepted', events: ['card claimed', 'voucher issued'] },
    { line: 'crm show vouchers --as member:pass-card-and-joining-000000000000000', expect: 'rows', row: { campaignName: 'Welcome 100 g', why: { kind: 'joined', via: 'printed card' } } },
    { line: 'crm show vouchers --as member:pass-card-and-joining-000000000000000', expect: 'rows', row: { campaignId: CARD_CAMPAIGN, card: { serial: 1 } } },
  ],
});

export const cardOnly = recipe('with printed cards unticked on the joining campaign, a card\'s joiner holds the card\'s reward only', {
  intent: 'The joining voucher gives to plain sign-ups and invites only. A new person joins with Tomato card 6: they hold the card\'s 150 g, and the joining campaign gives them nothing.',
  files: { ...cardFiles, 'joining-plain.json': joiningOn(['referral']) },
  steps: [
    { line: 'crm publish-offer --from opening-bowl.json', expect: 'accepted', capture: { openingOffer: 'events.0.payload.offerId' } },
    { line: 'crm set-campaign --offer-ids {openingOffer} --from joining-plain.json', expect: 'accepted' },
    ...printRunSteps,
    { line: 'crm start-sign-up --phone {phone} --source km-trx', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --print-run ${PRINT_RUN} --card {tomato} --pass pass-card-only-000000000000000000000 --from consent.json`, expect: 'accepted', events: ['card claimed'] },
    { line: 'crm show vouchers --as member:pass-card-only-000000000000000000000', expect: 'rows', row: { campaignId: CARD_CAMPAIGN, card: { serial: 6 } } },
  ],
});

export const sendFails = recipe('a code that could not be sent: the staff see it in the count of the day, and the customer asks again at once and gets one', {
  intent: "Arm the gateway-down scenario of the one-time code emulator, ask for a code, read the failure on the sign-up and in the day's code-budget the staff see, then ask again at once and get the code; the sign-up still names its failed attempt, which the staff's list of the day's undelivered codes shows as got a code later.",
  steps: onClock('2026-11-02T18:59:00+08:00', [
    { line: 'crm drill send-sign-up-code --scenario gateway-down' },
    { line: 'crm start-sign-up --phone {phone} --source poster-a --as customer --at 2026-11-02T19:00:00+08:00', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'crm show sign-ups --challenge-id {challengeId}', expect: 'rows', row: { codesSent: 0, lastDeliveryFailure: 'gateway down', lastFailure: { reason: 'gateway down', at: '2026-11-02T11:00:00.000Z' } } },
    { line: 'crm show code-budget', expect: 'rows', row: { day: '2026-11-02', codes: 1, notDelivered: 1 } },
    { line: 'crm drill send-sign-up-code --scenario delivered' },
    { line: 'crm start-sign-up --phone {phone} --source poster-a --as customer --at 2026-11-02T19:00:05+08:00', expect: 'accepted', events: ['sign-up code requested'] },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm show code-budget', expect: 'rows', row: { day: '2026-11-02', codes: 2, notDelivered: 1 } },
    { line: 'crm show sign-ups --challenge-id {challengeId}', expect: 'rows', row: { codesSent: 1, lastDeliveryFailure: null, lastFailure: { reason: 'gateway down', at: '2026-11-02T11:00:00.000Z' } } },
  ]),
});

const budgetFile = {
  'budget.json': JSON.stringify({ settings: { channel: DEFAULT_CRM_SETTINGS.channel, codeTtlMinutes: DEFAULT_CRM_SETTINGS.codeTtlMinutes, maxAttempts: DEFAULT_CRM_SETTINGS.maxAttempts, maxCodesPerDay: 7, noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion } }),
};

export const dailyCodeBudget = recipe('the owner sets seven sign-up codes a day: one phone waits 30 s between codes and stops at three in an hour, told the real wait; the seventh code asked for alerts the staff, the eighth is refused, and the next day codes are sent again', {
  journey: 'crm.daily-code-budget',
  intent: 'The owner sets the group to send at most 7 sign-up codes a day; each phone waits 30 s between codes and gets at most 3 in any hour. On the launch day one person presses again after 10 s and is refused "resend too soon" with the seconds left; they ask twice more 40 s apart, then a fourth is refused "too many codes" with the minutes until their first code is an hour old, never a flat lockout. Four more people get one code each; the seventh code of the day, counted when it is asked for, also tells the staff that codes are paused, and the count of the day shows all seven against the budget of seven. Another person, on another phone, is refused "code budget spent", which the command outcome log keeps. The next day one more person gets a code.',
  files: budgetFile,
  steps: onClock('2026-11-02T09:00:00+08:00', [
    { line: 'crm change-crm-settings --from budget.json --at 2026-11-02T09:00:00+08:00', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm start-sign-up --phone {phone} --source km-trx --as customer --at 2026-11-02T19:00:00+08:00', expect: 'accepted', events: ['sign-up code requested'] },
    { line: 'crm start-sign-up --phone {phone} --source km-trx --as customer --at 2026-11-02T19:00:10+08:00', expect: { refused: 'resend too soon' } },
    { line: 'crm start-sign-up --phone {phone} --source km-trx --as customer --at 2026-11-02T19:00:40+08:00', expect: 'accepted', events: ['sign-up code requested'] },
    { line: 'crm start-sign-up --phone {phone} --source km-trx --as customer --at 2026-11-02T19:01:20+08:00', expect: 'accepted', events: ['sign-up code requested'] },
    { line: 'crm start-sign-up --phone {phone} --source km-trx --as customer --at 2026-11-02T19:02:00+08:00', expect: { refused: 'too many codes' } },
    { line: 'outcomes --kind start-sign-up --outcome refused', expect: 'rows', row: { kind: 'start sign-up', refusal: 'too many codes' } },
    { line: 'crm start-sign-up --phone {phone2} --source km-trx --as customer --at 2026-11-02T19:03:00+08:00', expect: 'accepted', events: ['sign-up code requested'] },
    { line: 'crm start-sign-up --phone {phone3} --source km-trx --as customer --at 2026-11-02T19:04:00+08:00', expect: 'accepted', events: ['sign-up code requested'] },
    { line: 'crm start-sign-up --phone {phone4} --source km-trx --as customer --at 2026-11-02T19:05:00+08:00', expect: 'accepted', events: ['sign-up code requested'] },
    { line: 'crm start-sign-up --phone {phone5} --source km-trx --as customer --at 2026-11-02T19:06:00+08:00', expect: 'accepted', events: ['sign-up code requested'] },
    { line: 'crm show code-budget', expect: 'rows', row: { day: '2026-11-02', codes: 7, budget: 7, pausedOn: '2026-11-02' } },
    { line: 'crm start-sign-up --phone {phone6} --source km-trx --as customer --at 2026-11-02T19:07:00+08:00', expect: { refused: 'code budget spent' } },
    { line: 'outcomes --kind start-sign-up --outcome refused', expect: 'rows', row: { kind: 'start sign-up', refusal: 'code budget spent' } },
    { line: 'crm start-sign-up --phone {phone7} --source km-trx --as customer --at 2026-11-03T10:00:00+08:00', expect: 'accepted', events: ['sign-up code requested'] },
  ]),
});

export const unlockLockedPhone = recipe("a phone out of wrong codes for the day is refused a new code until tomorrow; an outlet manager unlocks it from the command centre, recorded under their name, and it gets a code at once", {
  journey: 'crm.daily-code-budget',
  intent: "Aina asks for a sign-up code and types a wrong code five times: the fifth is the day's last try, so asking again is refused \"too many codes\" until the next day, and a stranger cannot unlock her from the public page. TRX's outlet manager unlocks her phone from the command centre: 'sign-up phone unlocked' names her challenge, never the phone, and the log keeps the manager as its actor. She asks again at once and is sent a new code. Unlocking a phone that is not locked is refused \"phone not locked\".",
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source poster-a --as customer', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    ...[1, 2, 3, 4, 5].map(() => ({ line: 'crm verify-sign-up-code --challenge-id {challengeId} --code 000000 --pass lockedoutlockedoutlockedoutlockedout0000 --as customer', expect: 'accepted' as const, events: ['sign-up code rejected'] })),
    { line: 'crm start-sign-up --phone {phone} --source poster-a --as customer', expect: { refused: 'too many codes' } },
    { line: 'crm unlock-sign-up-phone --phone {phone} --as customer', expect: 'not allowed' },
    ...trxSteps,
    outletManagerStep(TRX_MANAGER),
    { line: `crm unlock-sign-up-phone --phone {phone} ${asTrxManager}`, expect: 'accepted', events: ['sign-up phone unlocked'] },
    { line: 'outcomes --kind unlock-sign-up-phone --outcome accepted', expect: 'rows', row: { kind: 'unlock sign-up phone', actor: { kind: 'staff', staffId: TRX_MANAGER } } },
    { line: 'crm start-sign-up --phone {phone} --source poster-a --as customer', expect: 'accepted', events: ['sign-up code requested'] },
    { line: `crm unlock-sign-up-phone --phone {phone} ${asTrxManager}`, expect: { refused: 'phone not locked' } },
  ],
});

export const phoneLockedUntilTomorrow = recipe("a phone out of wrong codes for the day stays locked until the market's midnight, and the next day it gets a code again", {
  journey: 'crm.daily-code-budget',
  intent: "At 22:00 one evening Aina asks for a sign-up code and types a wrong code five times, so her phone is out of tries for the day: asking again a minute before midnight is still refused \"too many codes\". Just after midnight, a new market date, she asks again and is sent a code, with no one unlocking it.",
  steps: onClock('2026-11-02T22:00:00+08:00', [
    { line: 'crm start-sign-up --phone {phone} --source poster-a --as customer', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    ...[1, 2, 3, 4, 5].map(() => ({ line: 'crm verify-sign-up-code --challenge-id {challengeId} --code 000000 --pass lockeduntiltomorrowlockeduntiltomorrow00 --as customer', expect: 'accepted' as const, events: ['sign-up code rejected'] })),
    { line: 'crm start-sign-up --phone {phone} --source poster-a --as customer --at 2026-11-02T23:59:00+08:00', expect: { refused: 'too many codes' } },
    { line: 'crm start-sign-up --phone {phone} --source poster-a --as customer --at 2026-11-03T00:00:30+08:00', expect: 'accepted', events: ['sign-up code requested'] },
  ]),
});

export const revealMemberPhone = recipe("an owner or an operations manager sees one member's full phone, recorded with who saw whose; an outlet manager is refused, and an erased member has no phone to show", {
  journey: 'crm.member-phone-reveal',
  intent: "Aina joins. An owner shows her full phone from her row of the Members page: accepted, and the log records 'member phone revealed' with her member id and the owner as the actor, never the phone. TRX's outlet manager asking the same is not allowed (exit 4); the group's operations manager asking it is accepted and recorded with them as the actor, and an id that names no member is refused \"not a member\". Aina is then erased: her phone is gone, so an owner's reveal is refused \"member erased\" and nothing more is recorded as shown.",
  files: consentFile,
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm reveal-member-phone --member-id {memberId}', expect: 'accepted', events: ['member phone revealed'] },
    ...trxSteps,
    outletManagerStep(TRX_MANAGER),
    { line: `crm reveal-member-phone --member-id {memberId} ${asTrxManager}`, expect: 'not allowed' },
    operationsManagerStep(OPS_MANAGER),
    { line: `crm reveal-member-phone --member-id {memberId} ${asOps}`, expect: 'accepted', events: ['member phone revealed'] },
    { line: 'outcomes --kind reveal-member-phone --outcome accepted', expect: 'rows', row: { actor: { kind: 'staff', staffId: OPS_MANAGER } } },
    { line: 'crm reveal-member-phone --member-id 0192a1b2-0000-7000-8000-00000000dead', expect: { refused: 'not a member' } },
    { line: 'crm erase-member --member-id {memberId}', expect: 'accepted', events: ['member erased'] },
    { line: 'crm reveal-member-phone --member-id {memberId}', expect: { refused: 'member erased' } },
  ],
});

export const exportMembers = recipe('an owner or an operations manager exports the members with full phone and birthday, recorded with who exported whom; an outlet manager is refused, and an erased member is left out', {
  journey: 'crm.member-phone-export',
  intent: "Aina joins. An owner exports the members to Excel: accepted, and the log records 'members exported' with her member id, the count, the export's id and that it is complete, with the owner as the actor, never her phone, birthday, gender or year of birth, which only the answer holds. TRX's outlet manager asking the same is not allowed (exit 4); the group's operations manager asking it is accepted and recorded with them as the actor. Aina is then erased: the next export names nobody, so her row of the file stays blank.",
  files: consentFile,
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm export-members --member-ids {memberId} --export-id 0192a1b2-0000-7000-8000-0000000e4b01', expect: 'accepted', events: ['members exported'] },
    ...trxSteps,
    outletManagerStep(TRX_MANAGER),
    { line: `crm export-members --member-ids {memberId} --export-id 0192a1b2-0000-7000-8000-0000000e4b02 ${asTrxManager}`, expect: 'not allowed' },
    operationsManagerStep(OPS_MANAGER),
    { line: `crm export-members --member-ids {memberId} --export-id 0192a1b2-0000-7000-8000-0000000e4b04 ${asOps}`, expect: 'accepted', events: ['members exported'] },
    { line: 'outcomes --kind export-members --outcome accepted', expect: 'rows', row: { actor: { kind: 'staff', staffId: OPS_MANAGER } } },
    { line: 'crm erase-member --member-id {memberId}', expect: 'accepted', events: ['member erased'] },
    { line: 'crm export-members --member-ids {memberId} --export-id 0192a1b2-0000-7000-8000-0000000e4b03', expect: 'accepted', events: ['members exported'] },
  ],
});

export const revealMemberDetails = recipe("an owner or an operations manager sees a member's gender and age, recorded with who saw it; an outlet manager is refused", {
  journey: 'crm.member-details-reveal',
  intent: "Aina joins, giving her gender and year of birth. An owner reveals the details of the members on screen: accepted, and the log records 'member details revealed' naming her, the purpose and the count, with the owner as the actor, never the values. A filter for women born from 1990 is matched on the server: its event says a filter matched, how many and which members it served, never the filter itself, which beside the ids would say each one's gender. TRX's outlet manager asking the same is not allowed (exit 4); the group's operations manager asking it is accepted and recorded with them as the actor, and an id that names no member is refused \"not a member\".",
  files: { ...consentFile, 'women-from-1990.json': JSON.stringify({ purpose: 'filter', filter: { gender: 'female', bornFrom: 1990 }, revealId: '0192a1b2-0000-7000-8000-0000000f17e1' }) },
  steps: [
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --from consent.json', expect: 'accepted', capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm reveal-member-details --purpose page --member-ids {memberId}', expect: 'accepted', events: ['member details revealed'] },
    { line: 'crm reveal-member-details --from women-from-1990.json', expect: 'accepted', events: ['member details revealed'] },
    ...trxSteps,
    outletManagerStep(TRX_MANAGER),
    { line: `crm reveal-member-details --purpose page --member-ids {memberId} ${asTrxManager}`, expect: 'not allowed' },
    operationsManagerStep(OPS_MANAGER),
    { line: `crm reveal-member-details --purpose page --member-ids {memberId} ${asOps}`, expect: 'accepted', events: ['member details revealed'] },
    { line: 'outcomes --kind reveal-member-details --outcome accepted', expect: 'rows', row: { actor: { kind: 'staff', staffId: OPS_MANAGER } } },
    { line: 'crm reveal-member-details --purpose page --member-ids 0192a1b2-0000-7000-8000-00000000dead', expect: { refused: 'not a member' } },
  ],
});

// --- Cash voucher cards at the kiosk: hold, give back, redeem, lapse (fnb-pos docs/spec/cash-voucher-cards.md, section 4) ---
// CRM's half of the `voucher-card.*` journeys. Those journeys are the kiosk feature's to prove (F09: a recipe proves a
// journey of its own feature), so these name none: each says in its intent which journey it stands under.

/** The binding tokens of the two TRX kiosks the recipes stand at. Test data only. */
const KIOSK_1 = 'trx-kiosk-1-token-0000000000000000000';
const KIOSK_2 = 'trx-kiosk-2-token-0000000000000000000';
const DRAFT_A = '01a20000-0000-7000-8000-0000000d0a01';
const DRAFT_B = '01a20000-0000-7000-8000-0000000d0b02';
const DRAFT_C = '01a20000-0000-7000-8000-0000000d0c03';
const cardOf = (serial: number) => ({ printRunId: CASH_RUN, serial });
/** A kiosk's own call: the station itself, bound by its token, with no staff. */
const asKiosk = (token: string) => `--as customer --at-station ${token}`;
/** A kiosk scans a card: the code is read from the printer's file by the card's serial, never typed. */
const scan = (serial: number, token: string, draft: string, orderType = 'dine in') => `crm hold-card --draft-id ${draft} --order-type "${orderType}" --code-from cards.csv --serial KM-CV-000${String(serial)} ${asKiosk(token)}`;
const sweep = (instant: string) => `crm lapse-card-holds --as system:lapse-card-holds --at ${instant}`;
const kioskFiles = {
  'rm50.json': JSON.stringify({ name: 'RM50 Cash Voucher', terms: cashTerms({ kind: 'amount off', sen: 5000 }) }),
  'cash-campaign.json': JSON.stringify({ campaign: { name: 'Pre-opening cash voucher', distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
  'cash-run.json': JSON.stringify(cashRun),
  // A draft lets its card go, and a confirmed order uses it up: the card by print run and serial, never by code.
  'release-a.json': JSON.stringify({ card: cardOf(1), draftId: DRAFT_A, reason: 'started over' }),
  'redeem-a.json': JSON.stringify({ card: cardOf(2), draftId: DRAFT_A, receiptNumber: 'U1-20261113-0123', discountSen: 1610 }),
  'redeem-a-other-receipt.json': JSON.stringify({ card: cardOf(2), draftId: DRAFT_A, receiptNumber: 'U1-20261113-0124', discountSen: 1610 }),
  'release-a-2.json': JSON.stringify({ card: cardOf(2), draftId: DRAFT_A, reason: 'payment not completed' }),
  'release-c-3.json': JSON.stringify({ card: cardOf(3), draftId: DRAFT_C, reason: 'idle' }),
  'redeem-a-3.json': JSON.stringify({ card: cardOf(3), draftId: DRAFT_A, receiptNumber: 'U1-20261113-0125', discountSen: 5000 }),
  // A code no card has, spelled as a card's: made up for this recipe.
  'strange.csv': 'serial,qr_text,last_day\nX-0001,KMV-ZZZZZZZZZZ,2027-03-31\n',
} as const;
/** Kampong Mala's run as its first one: 5 cards, RM50, dine in only, to 31 March 2027, with the two TRX kiosks bound. */
const kioskSteps = [
  ...trxKioskSteps([KIOSK_1, KIOSK_2]),
  { line: `crm publish-offer --from rm50.json --command-id ${CASH_OFFER}`, expect: 'accepted' },
  { line: `crm set-campaign --offer-ids ${CASH_OFFER} --from cash-campaign.json --command-id ${CASH_CAMPAIGN}`, expect: 'accepted' },
  { line: `crm print-cards --from cash-run.json --codes-to cards.csv --command-id ${CASH_RUN}`, expect: 'accepted', events: ['cards printed'] },
] as const;

export const cashCardRedeemed = recipe('a kiosk holds a cash voucher card for its order and a confirmed order uses it up, naming the receipt and the discount, and no member', {
  intent:
    'CRM\'s half of the journey (the bill, the receipt and the RM 0.00 path are the kiosk\'s). A customer with no membership scans card KM-CV-0002 at TRX kiosk 1 on a dine in order: CRM holds it for the draft and answers its terms, RM50 off. The order is confirmed with receipt U1-20261113-0123 and RM 16.10 taken off: the card is used up, at TRX, on that business day. The run shows it used, and the next scan of the same card, at the other kiosk, is refused "used".',
  files: kioskFiles,
  writes: ['cards.csv'],
  steps: onClock('2026-11-13T10:00:00+08:00', [
    ...kioskSteps,
    { line: `${scan(2, KIOSK_1, DRAFT_A)} --at 2026-11-13T12:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm show print-runs --print-run-id ${CASH_RUN}`, expect: 'rows', row: { printRunId: CASH_RUN, heldSerials: [2], ranges: [{ from: 1, to: 5, redeemed: 0 }] } },
    { line: `crm redeem-card-at-payment --from redeem-a.json ${asKiosk(KIOSK_1)} --at 2026-11-13T12:10:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    { line: `crm show card-states --print-run-id ${CASH_RUN}`, expect: 'rows', row: { printRunId: CASH_RUN, serial: 2, hold: null, redeemed: { stationId: 'trx-kiosk-1', businessDay: '2026-11-13', receiptNumber: 'U1-20261113-0123', discountSen: 1610 } } },
    { line: `crm show print-runs --print-run-id ${CASH_RUN}`, expect: 'rows', row: { printRunId: CASH_RUN, heldSerials: [], redeemedAgain: 0, ranges: [{ from: 1, to: 5, redeemed: 1 }] } },
    { line: scan(2, KIOSK_2, DRAFT_B), expect: { refused: 'used' } },
  ]),
});


export const voucherHistoryAtCounter = recipe("a manager finds a member's voucher by its reference, opens its history (given, seen, used at the counter) and exports the given vouchers list; an outlet manager cannot export", {
  journey: 'crm.voucher-history',
  intent: "Ben joins and holds the opening voucher, which carries an eight-character reference he can read out. He opens it on his page, then uses it at the TRX front cashier. The group's operations manager finds the voucher by that reference: Ben's row is used, at TRX. Its history reads given, seen, used at TRX on that station, with no receipt (a counter redeem). The operations manager exports the list (one row), recorded with them as the actor; TRX's outlet manager asking the same is not allowed (exit 4).",
  files: { ...consentFile, ...onJoiningFiles },
  steps: onClock('2026-11-01T12:00:00+08:00', [
    ...memberAtTrx('pass-ben-phone-0000000000000000000'),
    { line: 'crm show vouchers --as member:pass-ben-phone-0000000000000000000', expect: 'rows', capture: { voucherId: 'rows.0.voucherId', reference: 'rows.0.reference' } },
    { line: 'crm view-voucher --voucher-id {voucherId} --as member:pass-ben-phone-0000000000000000000', expect: 'accepted', events: ['voucher viewed'] },
    { line: `crm identify-member --pass pass-ben-phone-0000000000000000000 --at-station ${TRX_CASHIER}`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {voucherId} --at-station ${TRX_CASHIER}`, expect: 'accepted', events: ['voucher redeemed'] },
    outletManagerStep(TRX_MANAGER),
    operationsManagerStep(OPS_MANAGER),
    { line: `crm show vouchers --reference {reference} ${asOps}`, expect: 'rows', row: { voucherId: '{voucherId}', reference: '{reference}', status: 'redeemed', redeemed: { outletId: '{outletId}', stationId: 'trx-front' } } },
    { line: `crm show voucher-history --voucher-id {voucherId} ${asOps}`, expect: 'rows', row: { voucherId: '{voucherId}', steps: [{ kind: 'issued' }, { kind: 'viewed' }, { kind: 'redeemed', outletId: '{outletId}', stationId: 'trx-front', receiptNumber: null, again: false }] } },
    { line: `crm export-vouchers --export-id 0192a1b2-0000-7000-8000-0000000e5b01 --count 1 ${asOps}`, expect: 'accepted', events: ['vouchers exported'] },
    { line: 'outcomes --kind export-vouchers --outcome accepted', expect: 'rows', row: { actor: { kind: 'staff', staffId: OPS_MANAGER } } },
    { line: `crm export-vouchers --export-id 0192a1b2-0000-7000-8000-0000000e5b02 --count 1 ${asTrxManager}`, expect: 'not allowed' },
  ]),
});

export const cardHistoryAtKiosk = recipe("a manager opens a cash voucher card's history by its serial: held by one kiosk's order and let go, then held by another and used, with the receipt and the discount", {
  journey: 'crm.voucher-history',
  intent: "Card KM-CV-0002 is scanned at TRX kiosk 1 on order A, which starts over and lets it go; then at kiosk 1 again on the same order, which is paid with receipt U1-20261113-0123 and RM 16.10 off. The card's history reads held, released (started over), held, used with that receipt and discount, by print run and serial, never its code.",
  files: { ...kioskFiles, 'release-a-2-over.json': JSON.stringify({ card: cardOf(2), draftId: DRAFT_A, reason: 'started over' }) },
  writes: ['cards.csv'],
  steps: onClock('2026-11-13T10:00:00+08:00', [
    ...kioskSteps,
    { line: `${scan(2, KIOSK_1, DRAFT_A)} --at 2026-11-13T12:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm give-card-back --from release-a-2-over.json ${asKiosk(KIOSK_1)} --at 2026-11-13T12:01:00+08:00`, expect: 'accepted', events: ['card released'] },
    { line: `${scan(2, KIOSK_1, DRAFT_A)} --at 2026-11-13T12:02:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-a.json ${asKiosk(KIOSK_1)} --at 2026-11-13T12:10:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    {
      line: `crm show card-history --print-run-id ${CASH_RUN} --serial 2`,
      expect: 'rows',
      row: { printRunId: CASH_RUN, serial: 2, steps: [{ kind: 'held', stationId: 'trx-kiosk-1', draftId: DRAFT_A }, { kind: 'released', reason: 'started over' }, { kind: 'held' }, { kind: 'redeemed', receiptNumber: 'U1-20261113-0123', discountSen: 1610, again: false }] },
    },
  ]),
});


const RM20_OFFER = '01a20000-0000-7000-8000-00000000cc03';
const PAVILION_KIOSK = 'pav-kiosk-1-token-0000000000000000000';
const TEST_KIOSK = 'kmt-kiosk-1-token-0000000000000000000';
const resultsDraft = (serial: number, again = false) => `01a20000-0000-7000-8000-00000c5d${again ? '1' : '0'}0${String(serial).padStart(2, '0')}`;
const bindStation = `${organisation.name} ${cliName(BindStation.kind)}`;
const setOutlet = `${organisation.name} ${cliName(SetOutlet.kind)}`;
const redeemFile = (serial: number, receiptNumber: string, discountSen: number, again = false) => ({ card: cardOf(serial), draftId: resultsDraft(serial, again), receiptNumber, discountSen });
const resultsFiles = {
  ...cardFiles,
  ...kioskFiles,
  'rm20.json': JSON.stringify({ name: 'RM20 Cash Voucher', terms: cashTerms({ kind: 'amount off', sen: 2000 }) }),
  'three-range-run.json': JSON.stringify({ ...cashRun, ranges: [{ count: 4, offerId: CASH_OFFER, label: 'RM50' }, { count: 3, offerId: RM20_OFFER, label: 'RM20' }, { count: 2, offerId: CASH_OFFER, label: 'RM50 partner' }] }),
  'redeem-1.json': JSON.stringify(redeemFile(1, 'U1-20261113-0001', 5000)),
  'redeem-5.json': JSON.stringify(redeemFile(5, 'U1-20261113-0002', 2000)),
  'redeem-8.json': JSON.stringify(redeemFile(8, 'U1-20261113-0003', 5000)),
  'redeem-2.json': JSON.stringify(redeemFile(2, 'P1-20261114-0001', 3250)),
  'redeem-6.json': JSON.stringify(redeemFile(6, 'U1-20261114-0001', 2000)),
  'redeem-7.json': JSON.stringify(redeemFile(7, 'T1-20261114-0001', 2000)),
  'redeem-3.json': JSON.stringify(redeemFile(3, 'P1-20261114-0002', 5000)),
  'redeem-4.json': JSON.stringify(redeemFile(4, 'P1-20261115-0001', 5000)),
  'redeem-4-again.json': JSON.stringify(redeemFile(4, 'U1-20261115-0001', 4500, true)),
} as const;
const rm50 = (redeemed: number, discountSen: number, redeemedAgain = 0, discountSenAgain = 0) => ({ from: 1, to: 4, offerId: CASH_OFFER, redeemed, discountSen, redeemedAgain, discountSenAgain });
const rm20 = (redeemed: number, discountSen: number) => ({ from: 5, to: 7, offerId: RM20_OFFER, redeemed, discountSen, redeemedAgain: 0, discountSenAgain: 0 });
const rm50Partner = (redeemed: number, discountSen: number) => ({ from: 8, to: 9, offerId: CASH_OFFER, redeemed, discountSen, redeemedAgain: 0, discountSenAgain: 0 });
const results = `crm show cash-card-results --print-run-id ${CASH_RUN}`;
const dayRow = (outletId: string, businessDay: string, ranges: readonly object[]) => ({ printRunId: CASH_RUN, outletId, businessDay, ranges });

export const cashCardResults = recipe('the owner reads a cash voucher run per outlet and business day: per range and reward, the cards used and the discount they took off, a second use apart, test outlets and claim cards left out', {
  journey: 'crm.cash-card-results',
  intent:
    "A run of 9 cash voucher cards in three ranges: KM-CV-0001 to 0004 give RM50 off, 0005 to 0007 RM20 off, and 0008 to 0009, a second partner's, RM50 off too. TRX, Pavilion and KM Test (a test outlet) each have a kiosk; each closes its business day at 4 am. On 13 November TRX uses card 1 (RM 50.00 off), card 5 (RM 20.00) and card 8 (RM 50.00). On 14 November Pavilion uses card 2 on a smaller bill (RM 32.50), TRX card 6 (RM 20.00) and KM Test card 7; at 1.30 am on the 15th Pavilion uses card 3 (RM 50.00), which counts to the 14th. On the 15th TRX's kiosk holds card 4 and goes quiet, the hold lapses, Pavilion uses the card (RM 50.00), then TRX's order pays with it too (RM 45.00): a second use, at TRX on the 15th. The owner reads one row per outlet and day: TRX on the 13th, cards 1 to 4 1 for RM 50.00, cards 5 to 7 1 for RM 20.00 and cards 8 to 9 1 for RM 50.00, apart from the first range though both give RM50 off; Pavilion on the 14th, RM50 2 for RM 82.50; TRX on the 14th, RM20 1 for RM 20.00; Pavilion on the 15th, RM50 1 for RM 50.00; TRX on the 15th, RM50 none, used again once for RM 45.00. KM Test has no row, which holds only once #200 (PR 427) stamps `card redeemed` with its outlet's mode; a claim card used at the TRX counter is no cash voucher run's: its print run has no row.",
  files: resultsFiles,
  writes: ['cards.csv'],
  steps: onClock('2026-11-13T10:00:00+08:00', [
    ...trxKioskSteps([KIOSK_1]),
    { line: `${bindStation} --station-id trx-front --outlet-id {outletId} --name "Front cashier" --role cashier --token ${TRX_CASHIER}`, expect: 'accepted' },
    { line: `${setOutlet} --brand-id {brandId} --name Pavilion --reporting-hour 4`, expect: 'accepted', capture: { pavilionId: 'events.0.payload.outletId' } },
    { line: `${bindStation} --station-id pav-kiosk-1 --outlet-id {pavilionId} --name "Kiosk 1" --role unattended --token ${PAVILION_KIOSK}`, expect: 'accepted' },
    { line: `${setOutlet} --brand-id {brandId} --name "KM Test" --reporting-hour 4 --trading test`, expect: 'accepted', capture: { testId: 'events.0.payload.outletId' } },
    { line: `${bindStation} --station-id kmt-kiosk-1 --outlet-id {testId} --name "Kiosk 1" --role unattended --token ${TEST_KIOSK}`, expect: 'accepted' },
    { line: `crm publish-offer --from rm50.json --command-id ${CASH_OFFER}`, expect: 'accepted' },
    { line: `crm publish-offer --from rm20.json --command-id ${RM20_OFFER}`, expect: 'accepted' },
    { line: `crm set-campaign --offer-ids ${CASH_OFFER},${RM20_OFFER} --from cash-campaign.json --command-id ${CASH_CAMPAIGN}`, expect: 'accepted' },
    { line: `crm print-cards --from three-range-run.json --codes-to cards.csv --command-id ${CASH_RUN}`, expect: 'accepted', events: ['cards printed'] },
    { line: `${scan(1, KIOSK_1, resultsDraft(1))} --at 2026-11-13T12:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-1.json ${asKiosk(KIOSK_1)} --at 2026-11-13T12:10:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    { line: `${scan(5, KIOSK_1, resultsDraft(5))} --at 2026-11-13T13:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-5.json ${asKiosk(KIOSK_1)} --at 2026-11-13T13:10:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    { line: `${scan(8, KIOSK_1, resultsDraft(8))} --at 2026-11-13T14:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-8.json ${asKiosk(KIOSK_1)} --at 2026-11-13T14:10:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    { line: `${scan(2, PAVILION_KIOSK, resultsDraft(2))} --at 2026-11-14T12:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-2.json ${asKiosk(PAVILION_KIOSK)} --at 2026-11-14T12:10:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    { line: `${scan(6, KIOSK_1, resultsDraft(6))} --at 2026-11-14T14:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-6.json ${asKiosk(KIOSK_1)} --at 2026-11-14T14:10:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    { line: `${scan(7, TEST_KIOSK, resultsDraft(7))} --at 2026-11-14T15:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-7.json ${asKiosk(TEST_KIOSK)} --at 2026-11-14T15:10:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    { line: `${scan(3, PAVILION_KIOSK, resultsDraft(3))} --at 2026-11-15T01:25:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-3.json ${asKiosk(PAVILION_KIOSK)} --at 2026-11-15T01:30:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    { line: `${scan(4, KIOSK_1, resultsDraft(4, true))} --at 2026-11-15T12:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: sweep('2026-11-15T12:06:00+08:00'), expect: 'accepted', events: ['card hold lapsed'] },
    { line: `${scan(4, PAVILION_KIOSK, resultsDraft(4))} --at 2026-11-15T12:07:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-4.json ${asKiosk(PAVILION_KIOSK)} --at 2026-11-15T12:10:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    { line: `crm redeem-card-at-payment --from redeem-4-again.json ${asKiosk(KIOSK_1)} --at 2026-11-15T12:20:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    ...printRunSteps,
    { line: 'crm start-sign-up --phone {phone} --source km-trx', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: `crm join --challenge-id {challengeId} --code {code} --print-run ${PRINT_RUN} --card {mala} --pass pass-cash-results-000000000000000000 --from consent.json`, expect: 'accepted', capture: { voucherId: 'events.2.payload.voucherId' } },
    { line: `crm identify-member --pass pass-cash-results-000000000000000000 --at-station ${TRX_CASHIER} --at 2026-11-15T13:00:00+08:00`, expect: 'accepted', capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: `crm redeem-voucher --identification-id {identificationId} --voucher-id {voucherId} --at-station ${TRX_CASHIER} --at 2026-11-15T13:01:00+08:00`, expect: 'accepted', events: ['voucher redeemed'] },
    { line: `crm show card-states --print-run-id ${CASH_RUN}`, expect: 'rows', row: { serial: 3, redeemed: { outletId: '{pavilionId}', businessDay: '2026-11-14', discountSen: 5000 } } },
    { line: `crm show card-states --print-run-id ${CASH_RUN}`, expect: 'rows', row: { serial: 2, redeemed: { outletId: '{pavilionId}', businessDay: '2026-11-14', discountSen: 3250 } } },
    { line: `${results} --outlet-id {outletId} --business-day 2026-11-13`, expect: 'rows', row: dayRow('{outletId}', '2026-11-13', [rm50(1, 5000), rm20(1, 2000), rm50Partner(1, 5000)]) },
    { line: `${results} --outlet-id {pavilionId} --business-day 2026-11-14`, expect: 'rows', row: dayRow('{pavilionId}', '2026-11-14', [rm50(2, 8250)]) },
    { line: `${results} --outlet-id {outletId} --business-day 2026-11-14`, expect: 'rows', row: dayRow('{outletId}', '2026-11-14', [rm20(1, 2000)]) },
    { line: `${results} --outlet-id {pavilionId} --business-day 2026-11-15`, expect: 'rows', row: dayRow('{pavilionId}', '2026-11-15', [rm50(1, 5000)]) },
    { line: `${results} --outlet-id {outletId} --business-day 2026-11-15`, expect: 'rows', row: dayRow('{outletId}', '2026-11-15', [rm50(0, 0, 1, 4500)]) },
    { line: results, expect: 'rows', noRow: { outletId: '{testId}' } },
    { line: 'crm show cash-card-results', expect: 'rows', noRow: { printRunId: PRINT_RUN } },
  ]),
});

export const cashCardRefused = recipe('a cash voucher card that cannot be used on this order is refused with its reason and holds nothing: the wrong order type, a second card, voided, expired, used, and a code no card has', {
  intent:
    'CRM\'s half of the journey (the words on screen are the kiosk\'s). A dine in only card scanned on a takeaway order is refused "another dining mode" and takes no hold: the same card is then held on a dine in order. A second card scanned on the order that holds the first is refused "second card", and the first stays. A voided card is refused "voided". On 1 April 2027 a card is refused "expired"; on 31 March it still works. A used card is refused "used". A code no card has holds nothing and is counted for the kiosk.',
  files: kioskFiles,
  writes: ['cards.csv'],
  steps: onClock('2026-11-13T10:00:00+08:00', [
    ...kioskSteps,
    { line: `${scan(1, KIOSK_1, DRAFT_A, 'takeaway')} --at 2026-11-13T12:00:00+08:00`, expect: { refused: 'another dining mode' } },
    { line: `crm show print-runs --print-run-id ${CASH_RUN}`, expect: 'rows', row: { printRunId: CASH_RUN, heldSerials: [] } },
    { line: scan(1, KIOSK_2, DRAFT_B), expect: 'accepted', events: ['card held'] },
    { line: scan(3, KIOSK_2, DRAFT_B), expect: { refused: 'second card' } },
    { line: `crm show draft-vouchers --draft-id ${DRAFT_B}`, expect: 'rows', row: { draftId: DRAFT_B, card: { held: { printRunId: CASH_RUN, serial: 1 }, redeemed: null } } },
    { line: `crm void-cards --print-run-id ${CASH_RUN} --first-serial 4 --last-serial 5`, expect: 'accepted', events: ['cards voided'] },
    { line: scan(4, KIOSK_1, DRAFT_A), expect: { refused: 'voided' } },
    { line: scan(2, KIOSK_1, DRAFT_A), expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-a.json ${asKiosk(KIOSK_1)}`, expect: 'accepted', events: ['card redeemed'] },
    { line: scan(2, KIOSK_1, DRAFT_C), expect: { refused: 'used' } },
    { line: `crm hold-card --draft-id ${DRAFT_C} --order-type "dine in" --code-from strange.csv --serial X-0001 ${asKiosk(KIOSK_1)}`, expect: 'accepted', events: ['unrecognised card scanned'] },
    { line: 'crm show card-scan-guard --station-id trx-kiosk-1', expect: 'rows', row: { stationId: 'trx-kiosk-1', count: 1 } },
    { line: `${scan(3, KIOSK_1, DRAFT_C)} --at 2027-03-31T12:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm give-card-back --from release-c-3.json ${asKiosk(KIOSK_1)}`, expect: 'accepted', events: ['card released'] },
    { line: `${scan(3, KIOSK_1, DRAFT_C)} --at 2027-04-01T12:00:00+08:00`, expect: { refused: 'expired' } },
  ]),
});

export const cashCardHeldElsewhere = recipe('a cash voucher card held by one kiosk is refused at the other until the first order lets it go, and a dead kiosk\'s hold lapses once it has been quiet for the group\'s 330 seconds', {
  intent:
    'Kiosk 1 holds card KM-CV-0001 for its order: kiosk 2 is refused it, "held on another order". Kiosk 1\'s customer starts over and the card is let go: kiosk 2 holds it. Then kiosk 1 holds card KM-CV-0003 at 13:00 and is never heard from again: at 13:05 the hold still stands (5 minutes, inside 5.5), and the sweep at 13:06 lapses it, so kiosk 2 can hold the card.',
  files: kioskFiles,
  writes: ['cards.csv'],
  steps: onClock('2026-11-13T10:00:00+08:00', [
    ...kioskSteps,
    { line: `${scan(1, KIOSK_1, DRAFT_A)} --at 2026-11-13T12:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: scan(1, KIOSK_2, DRAFT_B), expect: { refused: 'held on another order' } },
    { line: `crm show open-card-holds`, expect: 'rows', row: { holds: { [`${CASH_RUN}:1`]: { serial: 1, draftId: DRAFT_A, stationId: 'trx-kiosk-1' } } } },
    { line: `crm give-card-back --from release-a.json ${asKiosk(KIOSK_1)}`, expect: 'accepted', events: ['card released'] },
    { line: scan(1, KIOSK_2, DRAFT_B), expect: 'accepted', events: ['card held'] },
    { line: `${scan(3, KIOSK_1, DRAFT_A)} --at 2026-11-13T13:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: sweep('2026-11-13T13:05:00+08:00'), expect: 'accepted' },
    { line: scan(3, KIOSK_2, DRAFT_C), expect: { refused: 'held on another order' } },
    { line: sweep('2026-11-13T13:06:00+08:00'), expect: 'accepted', events: ['card hold lapsed'] },
    { line: scan(3, KIOSK_2, DRAFT_C), expect: 'accepted', events: ['card held'] },
  ]),
});

export const cashCardStaysUsed = recipe('a redeemed cash voucher card stays used whatever happens to its bill: no command gives it back', {
  intent:
    'CRM\'s half of the journey (the money that goes back is the kiosk\'s refund). Card KM-CV-0002 is redeemed on receipt U1-20261113-0123. The bill is then refunded or voided at the outlet: CRM has no command for that, and nothing gives the card back. A release of it changes nothing, another receipt for it is refused "used", and so is every later scan, at either kiosk.',
  files: kioskFiles,
  writes: ['cards.csv'],
  steps: onClock('2026-11-13T10:00:00+08:00', [
    ...kioskSteps,
    { line: `${scan(2, KIOSK_1, DRAFT_A)} --at 2026-11-13T12:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm redeem-card-at-payment --from redeem-a.json ${asKiosk(KIOSK_1)}`, expect: 'accepted', events: ['card redeemed'] },
    { line: `crm give-card-back --from release-a-2.json ${asKiosk(KIOSK_1)} --at 2026-11-13T12:30:00+08:00`, expect: 'accepted' },
    { line: `crm redeem-card-at-payment --from redeem-a-other-receipt.json ${asKiosk(KIOSK_1)}`, expect: { refused: 'used' } },
    { line: scan(2, KIOSK_1, DRAFT_B), expect: { refused: 'used' } },
    { line: `${scan(2, KIOSK_2, DRAFT_C)} --at 2026-11-20T12:00:00+08:00`, expect: { refused: 'used' } },
    { line: `crm show card-states --print-run-id ${CASH_RUN}`, expect: 'rows', row: { serial: 2, hold: null, redeemed: { receiptNumber: 'U1-20261113-0123' } } },
  ]),
});

export const cashCardAfterAnOutage = recipe('a kiosk that was out of reach sends its release and its redeem late, or twice: nothing is lost and nothing counts twice', {
  intent:
    'CRM\'s half of the journey (with no internet the kiosk refuses a scan itself and CRM hears nothing). What CRM owes a kiosk that comes back: a release or a redeem sent again from its outbox changes nothing, and a redeem that arrives after the hold lapsed still uses the card up, because the customer paid with it. Kiosk 1 holds card KM-CV-0003 at 12:00, its customer pays at 12:05 while the link is down, the hold lapses at 14:01, and the redeem arrives at 16:00.',
  files: kioskFiles,
  writes: ['cards.csv'],
  steps: onClock('2026-11-13T10:00:00+08:00', [
    ...kioskSteps,
    { line: `${scan(1, KIOSK_1, DRAFT_A)} --at 2026-11-13T11:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: `crm give-card-back --from release-a.json ${asKiosk(KIOSK_1)}`, expect: 'accepted', events: ['card released'] },
    { line: `crm give-card-back --from release-a.json ${asKiosk(KIOSK_1)}`, expect: 'accepted' },
    { line: `crm show print-runs --print-run-id ${CASH_RUN}`, expect: 'rows', row: { printRunId: CASH_RUN, heldSerials: [] } },
    { line: `${scan(3, KIOSK_1, DRAFT_A)} --at 2026-11-13T12:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: sweep('2026-11-13T14:01:00+08:00'), expect: 'accepted', events: ['card hold lapsed'] },
    { line: `crm redeem-card-at-payment --from redeem-a-3.json ${asKiosk(KIOSK_1)} --at 2026-11-13T16:00:00+08:00`, expect: 'accepted', events: ['card redeemed'] },
    { line: `crm redeem-card-at-payment --from redeem-a-3.json ${asKiosk(KIOSK_1)}`, expect: 'accepted' },
    { line: `crm show print-runs --print-run-id ${CASH_RUN}`, expect: 'rows', row: { printRunId: CASH_RUN, redeemedAgain: 0, ranges: [{ from: 1, to: 5, redeemed: 1 }] } },
    { line: scan(3, KIOSK_2, DRAFT_B), expect: { refused: 'used' } },
  ]),
});

export const memberAtKiosk = recipe('a kiosk scans a member QR and learns the member number from the cloud', {
  journey: 'crm.member-at-kiosk',
  intent: "Station u1 of the demo shop, through its own station login (the kiosk itself, online), identifies a member by their QR: the cloud answers the member and their number for the kiosk's chip. A pass nobody holds is told apart. With the cloud unreachable the kiosk goes on as a guest (identifyAtKiosk, features/crm/domain/tests/kiosk-identify.test.ts). A member QR scanned on the kiosk's order page runs it: its chip shows the member number, and its line says when the cloud does not answer (the kiosk member-cloud test).",
  files: { ...consentFile, ...onJoiningFiles },
  steps: [
    ...demoShopSteps('2026-11-18T09:00:00+08:00').map((step) => ({ ...step, line: step.line.replace(/ --at \S+/, '') })),
    ...onJoiningSteps,
    { line: 'crm start-sign-up --phone {phone} --source poster-a', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
    { line: 'crm join --challenge-id {challengeId} --code {code} --pass pass-kiosk-scan-member-000000000000 --from consent.json', expect: 'accepted', events: ['member joined'], capture: { memberId: 'events.0.payload.memberId' } },
    { line: 'crm identify-member --pass pass-kiosk-scan-member-000000000000 --at-station demo-shop-recipe-station-token-u1 --as customer', expect: 'accepted', events: ['member identified'] },
    { line: 'crm identify-member --pass pass-nobody-holds-this-at-the-kiosk00 --at-station demo-shop-recipe-station-token-u1 --as customer', expect: { refused: 'unknown member pass' } },
  ],
});

// --- A member's voucher at the kiosk: hold, release, redeem at payment, lapse (fnb-pos docs/spec/kiosk-vouchers.md, section 4) ---
// CRM's half of the kiosk's voucher journeys (bill-and-receipt.pick-voucher,
// voucher-released, voucher-held-elsewhere, voucher-offline are the kiosk's to prove), under CRM's own crm.voucher-hold.

/** The demo shop's two kiosks, each the station itself, bound by its token, with no staff. */
const atU1 = '--at-station demo-shop-recipe-station-token-u1 --as customer';
const atU2 = '--at-station demo-shop-recipe-station-token-u2 --as customer';
const PASS_AINA = 'pass-kiosk-voucher-aina-00000000000000';
/** Kiosk drafts: test ids, as a kiosk mints them. */
const VDRAFT_A = '01a20000-0000-7000-8000-0000000e0a01';
const VDRAFT_B = '01a20000-0000-7000-8000-0000000e0b02';
const VDRAFT_C = '01a20000-0000-7000-8000-0000000e0c03';
const RECEIPT_U1 = 'U1-20261118-0001';
const RECEIPT_U2 = 'U2-20261118-0001';
const amountOff = (sen: number) => ({ benefit: { kind: 'amount off', sen }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'days', days: 90 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] });
const onJoin = (name: string) => JSON.stringify({ campaign: { name, distribution: { kind: 'on join' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } });
const kioskVoucherFiles = {
  ...consentFile,
  'rm10.json': JSON.stringify({ name: 'RM 10 Cash Voucher', terms: amountOff(1000) }),
  'rm10-on-joining.json': onJoin('Kampong Mala - RM 10 Cash Voucher'),
  'rm5.json': JSON.stringify({ name: 'RM 5 off', terms: amountOff(500) }),
  'rm5-on-joining.json': onJoin('RM 5 off on joining'),
  // The group's hold window raised to 10 minutes, its other settings as they were: a hold taken before keeps its 330 seconds.
  'hold-600.json': JSON.stringify({ settings: { channel: DEFAULT_CRM_SETTINGS.channel, codeTtlMinutes: DEFAULT_CRM_SETTINGS.codeTtlMinutes, maxAttempts: DEFAULT_CRM_SETTINGS.maxAttempts, noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, voucherHoldSeconds: 600 } }),
};

/** The demo shop (kiosks u1 and u2), two on-joining campaigns (RM 10 off, RM 5 off), and Aina, who joins and holds one voucher of each. */
const kioskVoucherSteps = (at: string) => [
  ...demoShopSteps(at),
  { line: 'crm publish-offer --from rm10.json', expect: 'accepted', capture: { rm10Offer: 'events.0.payload.offerId' } },
  { line: 'crm set-campaign --offer-ids {rm10Offer} --from rm10-on-joining.json', expect: 'accepted', capture: { rm10Campaign: 'events.0.payload.campaignId' } },
  { line: 'crm publish-offer --from rm5.json', expect: 'accepted', capture: { rm5Offer: 'events.0.payload.offerId' } },
  { line: 'crm set-campaign --offer-ids {rm5Offer} --from rm5-on-joining.json', expect: 'accepted', capture: { rm5Campaign: 'events.0.payload.campaignId' } },
  { line: 'crm start-sign-up --phone {phone} --source poster-a --as customer', expect: 'accepted', capture: { challengeId: 'events.0.payload.challengeId' } },
  { line: 'seam one-time-code inbox --key {phone}', capture: { code: 'code' } },
  { line: `crm join --challenge-id {challengeId} --code {code} --pass ${PASS_AINA} --from consent.json --as customer`, expect: 'accepted', events: ['member joined', 'voucher issued'], capture: { memberId: 'events.0.payload.memberId' } },
  { line: 'crm show vouchers --campaign-id {rm10Campaign}', expect: 'rows', capture: { rm10: 'rows.0.voucherId' } },
  { line: 'crm show vouchers --campaign-id {rm5Campaign}', expect: 'rows', capture: { rm5: 'rows.0.voucherId' } },
] as const;
/** Aina's member QR scanned at a kiosk for a draft: the identification is that kiosk's and that draft's. */
const scanFor = (draft: string, kiosk: string, as: string) => ({ line: `crm identify-member --pass ${PASS_AINA} --draft-id ${draft} ${kiosk}`, expect: 'accepted' as const, events: ['member identified'], capture: { [as]: 'events.0.payload.identificationId' } });
const holdLine = (voucher: string, draft: string, identification: string, kiosk: string, orderType = 'dine in') => `crm hold-voucher --voucher-id {${voucher}} --draft-id ${draft} --identification-id {${identification}} --order-type "${orderType}" ${kiosk}`;
const redeemLine = (voucher: string, draft: string, receipt: string, discountSen: number, kiosk: string) => `crm redeem-voucher-at-payment --voucher-id {${voucher}} --draft-id ${draft} --receipt-number ${receipt} --discount-sen ${String(discountSen)} ${kiosk}`;
const voucherSweep = (instant: string) => `crm lapse-voucher-holds --as system:lapse-voucher-holds --at ${instant}`;
/** The kiosk's keep-alive for whatever its draft holds, at an instant: on the diner's taps, or `paying` when a payment attempt opens. */
const keepLine = (draft: string, kiosk: string, instant: string, paying = false) => `crm keep-draft-holds --draft-id ${draft}${paying ? ' --paying' : ''} ${kiosk} --at ${instant}`;

export const kioskVoucherHeldElsewhere = recipe("a member's voucher held by one kiosk's order is refused at the other kiosk until the first order lets it go", {
  journey: 'crm.voucher-hold',
  intent:
    "Aina scans her member QR at kiosk 1 and picks her RM 10 Cash Voucher: CRM holds it for kiosk 1's order and answers the terms it prices with, RM 10 off, no minimum, for 330 seconds after the kiosk goes quiet (the group's window). Kiosk 2 reads her vouchers and sees the RM 10 one in use on another order; picking it there is refused \"held on another order\". Kiosk 1's diner taps Start over: the voucher is released, a second release changes nothing, and kiosk 2 holds it. Kiosk 1's order is then refused it in turn.",
  files: kioskVoucherFiles,
  steps: onClock('2026-11-18T11:00:00+08:00', [
    ...kioskVoucherSteps('2026-11-18T11:00:00+08:00'),
    { ...scanFor(VDRAFT_A, atU1, 'scanA'), line: `${scanFor(VDRAFT_A, atU1, 'scanA').line} --at 2026-11-18T12:00:00+08:00` },
    { line: holdLine('rm10', VDRAFT_A, 'scanA', atU1), expect: 'accepted', events: ['voucher held'] },
    { line: holdLine('rm10', VDRAFT_A, 'scanA', atU1), expect: 'accepted' },
    { line: 'crm show voucher-holds --voucher-id {rm10}', expect: 'rows', row: { voucherId: '{rm10}', hold: { draftId: VDRAFT_A, stationId: 'u1', holdSeconds: 330, keptAt: null, pinnedAt: null, terms: { benefit: { kind: 'amount off', sen: 1000 }, faceSen: 1000, minSpendSen: null, foodOnly: false } } } },
    scanFor(VDRAFT_B, atU2, 'scanB'),
    { line: `crm show member-vouchers --identification-id {scanB} ${atU2}`, expect: 'rows', row: { memberId: '{memberId}', stationId: 'u2', draftId: VDRAFT_B } },
    { line: holdLine('rm10', VDRAFT_B, 'scanB', atU2), expect: { refused: 'held on another order' } },
    { line: `crm give-voucher-back --voucher-id {rm10} --draft-id ${VDRAFT_A} --reason "started over" ${atU1}`, expect: 'accepted', events: ['voucher released'] },
    { line: `crm give-voucher-back --voucher-id {rm10} --draft-id ${VDRAFT_A} --reason "started over" ${atU1}`, expect: 'accepted' },
    { line: holdLine('rm10', VDRAFT_B, 'scanB', atU2), expect: 'accepted', events: ['voucher held'] },
    { line: 'crm show open-voucher-holds', expect: 'rows', row: { holds: { '{rm10}': { draftId: VDRAFT_B, stationId: 'u2', holdSeconds: 330 } } } },
    { line: holdLine('rm10', VDRAFT_A, 'scanA', atU1), expect: { refused: 'held on another order' } },
  ]),
});

export const kioskVoucherRedeemedAtPayment = recipe("a kiosk's issued bill uses up the member's held voucher, naming the full receipt number and the discount; one voucher per bill, and a used voucher is refused", {
  journey: 'crm.voucher-hold',
  intent:
    "Aina holds her RM 10 voucher on kiosk 1's order and swaps it for her RM 5 one and back: each swap releases the first and holds the second in one decision. Holding the second without naming the first is refused \"second voucher\". The bill is issued as receipt U1-20261118-0001 with RM 10.00 off: the kiosk's reaction to the issued bill redeems the voucher, naming the draft, the receipt and the discount; sent again it changes nothing. The same receipt naming another voucher is refused \"second voucher\", a discount above the RM 5 voucher's face is refused \"discount over face value\", a draft that redeems a voucher another order holds is refused \"held on another order\", one no order holds is refused \"not held\", and the used RM 10 voucher is refused \"used\" at kiosk 2.",
  files: kioskVoucherFiles,
  steps: onClock('2026-11-18T11:00:00+08:00', [
    ...kioskVoucherSteps('2026-11-18T11:00:00+08:00'),
    scanFor(VDRAFT_A, atU1, 'scanA'),
    { line: holdLine('rm10', VDRAFT_A, 'scanA', atU1), expect: 'accepted', events: ['voucher held'] },
    { line: `${holdLine('rm5', VDRAFT_A, 'scanA', atU1)} --replacing {rm10}`, expect: 'accepted', events: ['voucher released', 'voucher held'] },
    { line: `${holdLine('rm10', VDRAFT_A, 'scanA', atU1)} --replacing {rm5}`, expect: 'accepted', events: ['voucher released', 'voucher held'] },
    { line: holdLine('rm5', VDRAFT_A, 'scanA', atU1), expect: { refused: 'second voucher' } },
    { line: `crm show draft-vouchers --draft-id ${VDRAFT_A}`, expect: 'rows', row: { draftId: VDRAFT_A, voucher: { held: '{rm10}', redeemed: null } } },
    { line: redeemLine('rm10', VDRAFT_A, RECEIPT_U1, 1000, atU1), expect: 'accepted', events: ['voucher redeemed'] },
    { line: redeemLine('rm10', VDRAFT_A, RECEIPT_U1, 1000, atU1), expect: 'accepted' },
    { line: 'crm show vouchers --campaign-id {rm10Campaign}', expect: 'rows', row: { voucherId: '{rm10}', status: 'redeemed' } },
    { line: 'crm show receipt-vouchers', expect: 'rows', row: { receiptNumber: RECEIPT_U1, voucherId: '{rm10}' } },
    scanFor(VDRAFT_C, atU1, 'scanC'),
    { line: holdLine('rm5', VDRAFT_C, 'scanC', atU1), expect: 'accepted', events: ['voucher held'] },
    { line: redeemLine('rm5', VDRAFT_C, RECEIPT_U1, 500, atU1), expect: { refused: 'second voucher' } },
    { line: redeemLine('rm5', VDRAFT_C, 'U1-20261118-0002', 600, atU1), expect: { refused: 'discount over face value' } },
    { line: redeemLine('rm5', VDRAFT_B, 'U2-20261118-0009', 500, atU2), expect: { refused: 'held on another order' } },
    { line: `crm give-voucher-back --voucher-id {rm5} --draft-id ${VDRAFT_C} --reason "started over" ${atU1}`, expect: 'accepted', events: ['voucher released'] },
    { line: redeemLine('rm5', VDRAFT_B, 'U2-20261118-0010', 500, atU2), expect: { refused: 'not held' } },
    scanFor(VDRAFT_B, atU2, 'scanB'),
    { line: holdLine('rm10', VDRAFT_B, 'scanB', atU2), expect: { refused: 'used' } },
  ]),
});

export const kioskVoucherRefused = recipe("a member's voucher the kiosk's order cannot take is refused with its reason and holds nothing", {
  journey: 'crm.voucher-hold',
  intent:
    "Aina's scan at kiosk 1 for one order holds nothing for another order or at kiosk 2: \"scan the member QR again\". Her RM 5 voucher revoked by an owner is refused \"revoked\". Her RM 10 voucher, 90 days long, still holds on its last day, 15 February 2027, and is refused \"expired\" on 16 February. A voucher whose offer names other order types is refused \"another dining mode\" (unit tests).",
  files: kioskVoucherFiles,
  steps: onClock('2026-11-18T11:00:00+08:00', [
    ...kioskVoucherSteps('2026-11-18T11:00:00+08:00'),
    scanFor(VDRAFT_A, atU1, 'scanA'),
    { line: holdLine('rm10', VDRAFT_B, 'scanA', atU1), expect: { refused: 'scan the member QR again' } },
    { line: holdLine('rm10', VDRAFT_A, 'scanA', atU2), expect: { refused: 'scan the member QR again' } },
    { line: 'crm revoke-voucher --voucher-id {rm5} --reason "issued in error"', expect: 'accepted', events: ['voucher revoked'] },
    { line: holdLine('rm5', VDRAFT_A, 'scanA', atU1), expect: { refused: 'revoked' } },
    { ...scanFor(VDRAFT_B, atU1, 'scanLate'), line: `${scanFor(VDRAFT_B, atU1, 'scanLate').line} --at 2027-02-15T12:00:00+08:00` },
    { line: holdLine('rm10', VDRAFT_B, 'scanLate', atU1), expect: 'accepted', events: ['voucher held'] },
    { line: `crm give-voucher-back --voucher-id {rm10} --draft-id ${VDRAFT_B} --reason idle ${atU1}`, expect: 'accepted', events: ['voucher released'] },
    { ...scanFor(VDRAFT_C, atU1, 'scanLater'), line: `${scanFor(VDRAFT_C, atU1, 'scanLater').line} --at 2027-02-16T12:00:00+08:00` },
    { line: holdLine('rm10', VDRAFT_C, 'scanLater', atU1), expect: { refused: 'expired' } },
  ]),
});

export const kioskVoucherHoldLapses = recipe("a kiosk's voucher hold lapses once the kiosk has been quiet for the window the hold was taken under, counted from its last keep-alive, and its late redeem is still recorded, marked again when another bill used the voucher", {
  journey: 'crm.voucher-hold',
  intent:
    "Kiosk 1 holds Aina's RM 10 voucher at 12:00 under the group's 330-second window (5.5 minutes). The diner keeps tapping: the kiosk keeps the hold at 12:04 and 12:08 (a resend of the 12:08 keep, and a late one stamped 12:06, change nothing). At 12:09 the owner raises the window to 10 minutes, but this hold keeps its 330 seconds. Then kiosk 1 goes quiet: the 12:13 sweep leaves the hold (5 minutes since the last keep) and the 12:14 sweep lapses it (6 minutes, past 5.5); kiosk 1's next keep is refused \"hold lapsed\", so it drops the discount. Kiosk 2 holds the voucher at 12:20 under the new 10 minutes. Kiosk 1's bill had been issued while its link was down; its redeem lands at 13:00 and is recorded (not again), and kiosk 2's hold ends with it. Kiosk 2 had issued its bill offline too: its redeem lands at 13:05 and is recorded, marked again, for the manager.",
  files: kioskVoucherFiles,
  steps: onClock('2026-11-18T11:00:00+08:00', [
    ...kioskVoucherSteps('2026-11-18T11:00:00+08:00'),
    { ...scanFor(VDRAFT_A, atU1, 'scanA'), line: `${scanFor(VDRAFT_A, atU1, 'scanA').line} --at 2026-11-18T12:00:00+08:00` },
    { line: holdLine('rm10', VDRAFT_A, 'scanA', atU1), expect: 'accepted', events: ['voucher held'] },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-18T12:04:00+08:00'), expect: 'accepted', events: ['draft holds kept'] },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-18T12:08:00+08:00'), expect: 'accepted', events: ['draft holds kept'] },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-18T12:08:00+08:00'), expect: 'accepted' },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-18T12:06:00+08:00'), expect: 'accepted' },
    { line: 'crm show open-voucher-holds --at 2026-11-18T12:08:00+08:00', expect: 'rows', row: { holds: { '{rm10}': { draftId: VDRAFT_A, holdSeconds: 330, keptAt: '2026-11-18T04:08:00.000Z', pinnedAt: null } } } },
    { line: 'crm change-crm-settings --from hold-600.json --at 2026-11-18T12:09:00+08:00', expect: 'accepted', events: ['crm settings changed'] },
    { line: voucherSweep('2026-11-18T12:13:00+08:00'), expect: 'accepted' },
    { line: 'crm show open-voucher-holds', expect: 'rows', row: { holds: { '{rm10}': { draftId: VDRAFT_A, holdSeconds: 330 } } } },
    { line: voucherSweep('2026-11-18T12:14:00+08:00'), expect: 'accepted', events: ['voucher hold lapsed'] },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-18T12:15:00+08:00'), expect: { refused: 'hold lapsed' } },
    { ...scanFor(VDRAFT_B, atU2, 'scanB'), line: `${scanFor(VDRAFT_B, atU2, 'scanB').line} --at 2026-11-18T12:20:00+08:00` },
    { line: holdLine('rm10', VDRAFT_B, 'scanB', atU2), expect: 'accepted', events: ['voucher held'] },
    { line: 'crm show voucher-holds --voucher-id {rm10}', expect: 'rows', row: { hold: { draftId: VDRAFT_B, holdSeconds: 600, keptAt: null } } },
    { line: `${redeemLine('rm10', VDRAFT_A, RECEIPT_U1, 1000, atU1)} --at 2026-11-18T13:00:00+08:00`, expect: 'accepted', events: ['voucher hold lapsed', 'voucher redeemed'] },
    { line: 'crm show voucher-holds --voucher-id {rm10}', expect: 'rows', row: { hold: null, redeemed: { draftId: VDRAFT_A, receiptNumber: RECEIPT_U1, discountSen: 1000 }, again: [] } },
    { line: `${redeemLine('rm10', VDRAFT_B, RECEIPT_U2, 1000, atU2)} --at 2026-11-18T13:05:00+08:00`, expect: 'accepted', events: ['voucher redeemed'] },
    { line: 'crm show voucher-holds --voucher-id {rm10}', expect: 'rows', row: { again: [{ draftId: VDRAFT_B, receiptNumber: RECEIPT_U2 }] } },
  ]),
});

const revoke = (instant: string) => `crm revoke-voucher --voucher-id {rm10} --reason "issued in error" --at ${instant}`;

export const revokeEndsHold = recipe("revoking a voucher a kiosk's order holds is accepted and ends the hold with the revoke: that order's next keep and its checkout drop the voucher (kiosk-vouchers.md :413)", {
  journey: 'crm.voucher-hold',
  intent:
    "Kiosk 1 holds Aina's RM 10 voucher for its order at 12:00. The owner withdraws it at 12:03, given in error: accepted, and the hold ends in the same decision, so no order holds the voucher, the sweep's list no longer has it and kiosk 1's order holds nothing. Kiosk 1's keep at 12:04 is refused \"hold lapsed\", so it drops the discount; when its checkout opens and holds the voucher again for the order, that is refused \"revoked\" (\"This voucher is no longer valid\").",
  files: kioskVoucherFiles,
  steps: onClock('2026-11-18T11:00:00+08:00', [
    ...kioskVoucherSteps('2026-11-18T11:00:00+08:00'),
    { ...scanFor(VDRAFT_A, atU1, 'scanA'), line: `${scanFor(VDRAFT_A, atU1, 'scanA').line} --at 2026-11-18T12:00:00+08:00` },
    { line: holdLine('rm10', VDRAFT_A, 'scanA', atU1), expect: 'accepted', events: ['voucher held'] },
    { line: revoke('2026-11-18T12:03:00+08:00'), expect: 'accepted', events: ['voucher revoked', 'voucher hold lapsed'] },
    { line: 'crm show voucher-holds --voucher-id {rm10}', expect: 'rows', row: { voucherId: '{rm10}', hold: null, lapsed: [{ draftId: VDRAFT_A }], redeemed: null } },
    { line: 'crm show open-voucher-holds', expect: 'rows', noRow: { holds: { '{rm10}': { draftId: VDRAFT_A } } } },
    { line: `crm show draft-vouchers --draft-id ${VDRAFT_A}`, expect: 'rows', row: { draftId: VDRAFT_A, voucher: { held: null, redeemed: null, lapsed: '{rm10}' } } },
    { line: 'crm show vouchers --campaign-id {rm10Campaign}', expect: 'rows', row: { voucherId: '{rm10}', status: 'revoked' } },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-18T12:04:00+08:00'), expect: { refused: 'hold lapsed' } },
    { line: `${holdLine('rm10', VDRAFT_A, 'scanA', atU1)} --at 2026-11-18T12:05:00+08:00`, expect: { refused: 'revoked' } },
  ]),
});

export const revokeDuringPayment = recipe("a revoke while a kiosk's payment with the voucher is under way does not stop that bill: its redeem is recorded after the revoke, for the nightly voucher check to list (kiosk-vouchers.md :654-660)", {
  journey: 'crm.voucher-hold',
  intent:
    "Kiosk 1 holds Aina's RM 10 voucher at 12:00 and opens a payment attempt at 12:02, so its hold is pinned. The owner withdraws the voucher at 12:03: accepted, and the pinned hold ends with it. The kiosk's paying keep at 12:04 is refused \"hold lapsed\" (the pay screen does not act on that answer: the bill is already priced). The payment goes through and the bill is issued as U1-20261118-0001 with RM 10.00 off: its redeem lands at 12:05 and is recorded, since the diner had the discount. Aina's voucher then reads redeemed at 12:05 with its withdrawal at 12:03 still on it: a redeem after a revoke, which the nightly voucher check lists as redeemed again (kiosk-vouchers.md :453).",
  files: kioskVoucherFiles,
  steps: onClock('2026-11-18T11:00:00+08:00', [
    ...kioskVoucherSteps('2026-11-18T11:00:00+08:00'),
    { ...scanFor(VDRAFT_A, atU1, 'scanA'), line: `${scanFor(VDRAFT_A, atU1, 'scanA').line} --at 2026-11-18T12:00:00+08:00` },
    { line: holdLine('rm10', VDRAFT_A, 'scanA', atU1), expect: 'accepted', events: ['voucher held'] },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-18T12:02:00+08:00', true), expect: 'accepted', events: ['draft holds kept'] },
    { line: revoke('2026-11-18T12:03:00+08:00'), expect: 'accepted', events: ['voucher revoked', 'voucher hold lapsed'] },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-18T12:04:00+08:00', true), expect: { refused: 'hold lapsed' } },
    { line: `${redeemLine('rm10', VDRAFT_A, RECEIPT_U1, 1000, atU1)} --at 2026-11-18T12:05:00+08:00`, expect: 'accepted', events: ['voucher redeemed'] },
    { line: 'crm show voucher-holds --voucher-id {rm10}', expect: 'rows', row: { hold: null, lapsed: [], redeemed: { draftId: VDRAFT_A, receiptNumber: RECEIPT_U1, discountSen: 1000 }, again: [] } },
    { line: 'crm show vouchers --member-id {memberId} --voucher-id {rm10}', expect: 'rows', row: { voucherId: '{rm10}', status: 'redeemed', redeemed: { at: '2026-11-18T04:05:00.000Z' }, revoked: { at: '2026-11-18T04:03:00.000Z', reason: 'issued in error' } } },
  ]),
});

export const revokedHeldVoucherRefusedElsewhere = recipe("a voucher kiosk 1 holds is refused at kiosk 2 \"held on another order\"; once revoked, no order holds it and kiosk 2's later hold on it is refused \"revoked\" (kiosk-vouchers.md :432, :816)", {
  journey: 'crm.voucher-hold',
  intent:
    "Kiosk 1 holds Aina's RM 10 voucher at 12:00. Aina scans her QR at kiosk 2 at 12:01, and kiosk 2 picking the RM 10 one is refused \"held on another order\". The owner withdraws it at 12:03. At 12:05 her vouchers at kiosk 2 list only the RM 5 one, and at 12:06 kiosk 2 picking the RM 10 one is refused \"revoked\", the voucher's state, since no order holds it any more.",
  files: kioskVoucherFiles,
  steps: onClock('2026-11-18T11:00:00+08:00', [
    ...kioskVoucherSteps('2026-11-18T11:00:00+08:00'),
    { ...scanFor(VDRAFT_A, atU1, 'scanA'), line: `${scanFor(VDRAFT_A, atU1, 'scanA').line} --at 2026-11-18T12:00:00+08:00` },
    { line: holdLine('rm10', VDRAFT_A, 'scanA', atU1), expect: 'accepted', events: ['voucher held'] },
    { ...scanFor(VDRAFT_B, atU2, 'scanB'), line: `${scanFor(VDRAFT_B, atU2, 'scanB').line} --at 2026-11-18T12:01:00+08:00` },
    { line: holdLine('rm10', VDRAFT_B, 'scanB', atU2), expect: { refused: 'held on another order' } },
    { line: revoke('2026-11-18T12:03:00+08:00'), expect: 'accepted', events: ['voucher revoked', 'voucher hold lapsed'] },
    { line: `crm show member-vouchers --identification-id {scanB} ${atU2} --at 2026-11-18T12:05:00+08:00`, expect: 'rows', row: { memberId: '{memberId}', stationId: 'u2', draftId: VDRAFT_B, vouchers: [{ voucherId: '{rm5}', hold: null }] } },
    { line: `${holdLine('rm10', VDRAFT_B, 'scanB', atU2)} --at 2026-11-18T12:06:00+08:00`, expect: { refused: 'revoked' } },
    { line: 'crm show voucher-holds --voucher-id {rm10}', expect: 'rows', row: { hold: null } },
  ]),
});

export const cashCardKeptAlive = recipe("a cash voucher card's hold takes the group's window and the same keep-alive as a member's voucher: it lapses once the kiosk is quiet for 330 seconds, unless a payment attempt pinned it", {
  journey: 'crm.voucher-hold',
  intent:
    "A card's hold takes the group's `voucherHoldSeconds` when it is taken, as a member's voucher's does. Kiosk 1 holds card KM-CV-0001 at 12:00 (330 seconds) and keeps it at 12:04, then goes quiet: the 12:09 sweep leaves it and the 12:10 sweep lapses it. Kiosk 2 holds card KM-CV-0002 at 12:00 and opens a payment attempt at 12:02: the 12:10 sweep leaves it, pinned.",
  files: kioskFiles,
  writes: ['cards.csv'],
  steps: onClock('2026-11-13T10:00:00+08:00', [
    ...kioskSteps,
    { line: `${scan(1, KIOSK_1, DRAFT_A)} --at 2026-11-13T12:00:00+08:00`, expect: 'accepted', events: ['card held'] },
    { line: scan(2, KIOSK_2, DRAFT_B), expect: 'accepted', events: ['card held'] },
    { line: `crm show open-card-holds`, expect: 'rows', row: { holds: { [`${CASH_RUN}:1`]: { draftId: DRAFT_A, holdSeconds: 330, businessDay: '2026-11-13', keptAt: null, pinnedAt: null } } } },
    { line: `crm keep-draft-holds --draft-id ${DRAFT_B} --paying ${asKiosk(KIOSK_2)} --at 2026-11-13T12:02:00+08:00`, expect: 'accepted', events: ['draft holds kept'] },
    { line: `crm keep-draft-holds --draft-id ${DRAFT_A} ${asKiosk(KIOSK_1)} --at 2026-11-13T12:04:00+08:00`, expect: 'accepted', events: ['draft holds kept'] },
    { line: sweep('2026-11-13T12:09:00+08:00'), expect: 'accepted' },
    { line: `crm show card-states --print-run-id ${CASH_RUN}`, expect: 'rows', row: { serial: 1, hold: { draftId: DRAFT_A, keptAt: '2026-11-13T04:04:00.000Z' } } },
    { line: sweep('2026-11-13T12:10:00+08:00'), expect: 'accepted', events: ['card hold lapsed'] },
    { line: `crm show card-states --print-run-id ${CASH_RUN}`, expect: 'rows', row: { serial: 2, hold: { draftId: DRAFT_B, pinnedAt: '2026-11-13T04:02:00.000Z' } } },
    { line: `crm keep-draft-holds --draft-id ${DRAFT_A} ${asKiosk(KIOSK_1)} --at 2026-11-13T12:11:00+08:00`, expect: { refused: 'hold lapsed' } },
  ]),
});

export const kioskVoucherPinnedWhilePaying = recipe("a voucher hold whose kiosk opened a payment attempt stands until the bill uses it, the draft lets it go, or its business day ends, never past that; a keep with nothing to keep is refused", {
  journey: 'crm.voucher-hold',
  intent:
    "Kiosk 1 holds Aina's RM 10 voucher at 12:00 and opens a payment attempt at 12:05: its keep says paying, and the hold is pinned. Then kiosk 1 dies mid-payment. The 12:20 sweep and the 23:55 sweep leave the hold (pinned, though far past 330 seconds), and another order taking the voucher is refused \"held on another order\" all evening. KM Test's business day ends at midnight (reporting hour 0): a keep from kiosk 1 at 00:02 is refused \"day closed\", and the 00:05 sweep lapses the hold, so a dead kiosk cannot lock the voucher forever. Kiosk 2 then holds it on the new day. Kiosk 1's keep is refused \"hold lapsed\"; a draft that holds nothing is refused \"nothing held\" (and so is one that gave its voucher back), and a call from the kitchen display \"not at an unattended station\".",
  files: kioskVoucherFiles,
  steps: onClock('2026-11-18T11:00:00+08:00', [
    ...kioskVoucherSteps('2026-11-18T11:00:00+08:00'),
    { ...scanFor(VDRAFT_A, atU1, 'scanA'), line: `${scanFor(VDRAFT_A, atU1, 'scanA').line} --at 2026-11-18T12:00:00+08:00` },
    { line: holdLine('rm10', VDRAFT_A, 'scanA', atU1), expect: 'accepted', events: ['voucher held'] },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-18T12:05:00+08:00', true), expect: 'accepted', events: ['draft holds kept'] },
    { line: 'crm show voucher-holds --voucher-id {rm10}', expect: 'rows', row: { hold: { draftId: VDRAFT_A, businessDay: '2026-11-18', keptAt: '2026-11-18T04:05:00.000Z', pinnedAt: '2026-11-18T04:05:00.000Z' } } },
    { line: voucherSweep('2026-11-18T12:20:00+08:00'), expect: 'accepted' },
    { line: voucherSweep('2026-11-18T23:55:00+08:00'), expect: 'accepted' },
    { line: 'crm show open-voucher-holds', expect: 'rows', row: { holds: { '{rm10}': { draftId: VDRAFT_A, pinnedAt: '2026-11-18T04:05:00.000Z' } } } },
    scanFor(VDRAFT_B, atU2, 'scanB'),
    { line: holdLine('rm10', VDRAFT_B, 'scanB', atU2), expect: { refused: 'held on another order' } },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-19T00:02:00+08:00', true), expect: { refused: 'day closed' } },
    { line: voucherSweep('2026-11-19T00:05:00+08:00'), expect: 'accepted', events: ['voucher hold lapsed'] },
    { ...scanFor(VDRAFT_C, atU2, 'scanC'), line: `${scanFor(VDRAFT_C, atU2, 'scanC').line} --at 2026-11-19T00:10:00+08:00` },
    { line: holdLine('rm10', VDRAFT_C, 'scanC', atU2), expect: 'accepted', events: ['voucher held'] },
    { line: keepLine(VDRAFT_A, atU1, '2026-11-19T00:11:00+08:00'), expect: { refused: 'hold lapsed' } },
    { line: keepLine(VDRAFT_B, atU2, '2026-11-19T00:11:00+08:00'), expect: { refused: 'nothing held' } },
    { line: `crm give-voucher-back --voucher-id {rm10} --draft-id ${VDRAFT_C} --reason removed ${atU2} --at 2026-11-19T00:12:00+08:00`, expect: 'accepted', events: ['voucher released'] },
    { line: keepLine(VDRAFT_C, atU2, '2026-11-19T00:13:00+08:00'), expect: { refused: 'nothing held' } },
    { line: keepLine(VDRAFT_C, '--at-station demo-shop-recipe-station-token-kds-1 --as customer', '2026-11-19T00:13:00+08:00'), expect: { refused: 'not at an unattended station' } },
  ]),
});

/** The owner's automatic offer, as the catalogue editor's "Give automatically" sends it: data of this recipe, never product (design 3.13). */
const lunchPickupOffer = {
  name: 'Lunch pickup 12%',
  given: {
    kind: 'automatically',
    terms: {
      conditions: [
        { kind: 'dining modes', modes: ['pickup'] },
        { kind: 'window', window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '11:00', until: '14:00' } } },
        { kind: 'minimum spend', sen: 2000 },
      ],
      reward: { kind: 'flat', benefit: { kind: 'percent off', percent: 12, capSen: null } },
      limits: { usesPerMember: null, usesInAll: null, budgetSen: null },
      priority: 10,
      stackable: false,
      validity: { from: '2026-12-01', until: null },
      control: null,
    },
  },
};

const smallPickupOffer = { name: 'Pickup 5%', given: { ...lunchPickupOffer.given, terms: { ...lunchPickupOffer.given.terms, reward: { kind: 'flat', benefit: { kind: 'percent off', percent: 5, capSen: null } } } } };

/** The files and the step another feature's recipe publishes "Lunch pickup 12%" with, its id captured as offerId (F04: the line stays here). */
export const lunchPickupOfferFiles = { 'lunch-pickup.json': JSON.stringify(lunchPickupOffer), 'pickup-5.json': JSON.stringify(smallPickupOffer) };
export const publishLunchPickupStep = { line: 'crm publish-offer --from lunch-pickup.json', expect: 'accepted', events: ['automatic offer published'], capture: { offerId: 'events.0.payload.offerId' } } as const;
/** Publishes "Pickup 5%", its id captured as smallOfferId. */
export const publishSmallPickupStep = { line: 'crm publish-offer --from pickup-5.json', expect: 'accepted', events: ['automatic offer published'], capture: { smallOfferId: 'events.0.payload.offerId' } } as const;

/** A paid group bill's use of it, as the capture process sends it from the order's offer decision: two member diners' parts, the rest a guest's. */
const LUNCH_MEMBER_A = '0192a1b2-0000-7000-8000-00000000d0a1';
const LUNCH_MEMBER_B = '0192a1b2-0000-7000-8000-00000000d0b1';
const lunchPickupUse = { billId: '0192a1b2-0000-7000-8000-00000000bb41', sen: 642, members: [{ memberId: LUNCH_MEMBER_A, sen: 321 }, { memberId: LUNCH_MEMBER_B, sen: 214 }] };
const asCapture = '--as system:capture-paid-orders';

export const automaticOfferByHand = recipe("the owner gives an offer automatically, chooses how offers combine, and each paid bill's use of it is counted; an outlet manager changes neither", {
  intent: "The owner publishes \"Lunch pickup 12%\" to give automatically: pickup orders on weekdays 11:00-14:00 spending RM20.00 or more, no voucher. It sits with the automatic offers, not in the voucher catalogue. A customer may not read its whole terms; the public copy shows them its conditions and reward with no limits, budget or control group. The owner switches the combining rule to added; the public rule follows. TRX's outlet manager is not allowed to change the combining rule, publish an offer or stop one: offers and how they combine are the owner's. A group pickup bill at TRX is paid with the offer's 6.42 off, 3.21 of it a member's and 2.14 another member's: the capture process records the use, and the offer counts one use and 642 sen, and each member one use of their own; told the same use again, it counts it once. Archived, the offer applies to no new order.",
  files: {
    'lunch-pickup.json': JSON.stringify(lunchPickupOffer),
    'lunch-pickup-use.json': JSON.stringify(lunchPickupUse),
  },
  steps: [
    ...trxSteps,
    { line: 'crm publish-offer --from lunch-pickup.json', expect: 'accepted', events: ['automatic offer published'], capture: { offerId: 'events.0.payload.offerId' } },
    { line: 'crm show automatic-offers --offer-id {offerId}', expect: 'rows', row: { offerId: '{offerId}', revision: 1, archivedAt: null, terms: { priority: 10, reward: { kind: 'flat' } } } },
    { line: 'crm show offers --offer-id {offerId}', expect: 'rows', noRow: { offerId: '{offerId}' } },
    { line: 'crm show automatic-offers --offer-id {offerId} --as customer', expect: 'not allowed' },
    { line: 'crm show automatic-offers-public --offer-id {offerId} --as customer', expect: 'rows', row: { offerId: '{offerId}', revision: 1, archivedAt: null, terms: { priority: 10, reward: { kind: 'flat' } } } },
    { line: 'crm show automatic-offers-public --offer-id {offerId} --as customer', expect: 'rows', noRow: { terms: { limits: { budgetSen: null } } } },
    { line: 'crm show automatic-offers-public --offer-id {offerId} --as customer', expect: 'rows', noRow: { terms: { control: null } } },
    { line: 'crm set-combining-rule --rule added', expect: 'accepted', events: ['crm settings changed'] },
    { line: 'crm show combining-rule', expect: 'rows', row: { rule: 'added' } },
    outletManagerStep(TRX_MANAGER),
    { line: `crm set-combining-rule --rule compounded ${asTrxManager}`, expect: 'not allowed' },
    { line: `crm publish-offer --from lunch-pickup.json ${asTrxManager}`, expect: 'not allowed' },
    { line: `crm archive-offer --offer-id {offerId} ${asTrxManager}`, expect: 'not allowed' },
    { line: 'crm show combining-rule', expect: 'rows', row: { rule: 'added' } },
    { line: `crm record-offer-use --offer-id {offerId} --revision 1 --from lunch-pickup-use.json --outlet-id {outletId} ${asCapture}`, expect: 'accepted', events: ['offer use recorded'] },
    { line: 'crm show offer-use --offer-id {offerId}', expect: 'rows', row: { offerId: '{offerId}', uses: 1, sen: 642 } },
    { line: 'crm show offer-use-by-member --offer-id {offerId}', expect: 'rows', row: { memberId: LUNCH_MEMBER_A, uses: 1, sen: 321 } },
    { line: 'crm show offer-use-by-member --offer-id {offerId}', expect: 'rows', row: { memberId: LUNCH_MEMBER_B, uses: 1, sen: 214 } },
    { line: `crm record-offer-use --offer-id {offerId} --revision 1 --from lunch-pickup-use.json --outlet-id {outletId} ${asCapture}`, expect: 'accepted' },
    { line: 'crm show offer-use --offer-id {offerId}', expect: 'rows', row: { offerId: '{offerId}', uses: 1, sen: 642 } },
    { line: 'crm archive-offer --offer-id {offerId}', expect: 'accepted', events: ['offer archived'] },
    { line: 'crm show automatic-offers --offer-id {offerId}', expect: 'rows', noRow: { archivedAt: null } },
  ],
});


const CASHBACK_BILL_A = '01a20000-0000-7000-8000-0000000cb0a1';
const CASHBACK_BILL_B = '01a20000-0000-7000-8000-0000000cb0b2';
const CASHBACK_BILL_C = '01a20000-0000-7000-8000-0000000cb0c3';
const CASHBACK_BILL_D = '01a20000-0000-7000-8000-0000000cb0d4';
const AINA_PHONE_PASS = 'aina-cashback-pass-000000000000000001';
const BEN_PHONE_PASS = 'ben-cashback-pass-0000000000000000002';
const strangeCashbackFile = { 'strange-cashback.csv': 'cashback,ZZZZZZZZZZ\n' };
const offerLine = (billId: string, receipt: string, paidSen: number, codes: string, more = '', at = '2026-11-29T12:00:00+08:00') => `crm offer-bill-rewards --bill-id ${billId} --receipt-number ${receipt} --paid-sen ${String(paidSen)}${more} --codes-to ${codes} ${asKiosk(KIOSK_1)} --at ${at}`;
const collectLine = (codes: string, pass: string, at: string) => `crm collect-bill-rewards --code-from ${codes} --serial cashback --as member:${pass} --at ${at}`;
const joinSteps = (phone: string, pass: string, as: string) => [
  { line: `crm start-sign-up --phone ${phone} --source kiosk-cashback`, expect: 'accepted' as const, capture: { challengeId: 'events.0.payload.challengeId' } },
  { line: `seam one-time-code inbox --key ${phone}`, capture: { code: 'code' } },
  { line: `crm join --challenge-id {challengeId} --code {code} --pass ${pass} --from consent.json`, expect: 'accepted' as const, events: ['member joined'], capture: { [as]: 'events.0.payload.memberId' } },
];

export const cashbackClaimedAfterPayment = recipe("a paid kiosk bill offers its cashback behind a single-use code; the member who claims it first gets it once, and another member, an unknown code or a code past its 24 hours adds nothing", {
  journey: 'crm.cashback-claim',
  intent:
    "With no programme published a paid bill offers nothing. The owner publishes Kampong Mala's, then at TRX kiosk 1 bill U1-20261129-0001 is paid RM40.00 at 12:00: the kiosk promises the lowest tier's RM0.20, claimable until 12:00 the next day, behind one code the cloud makes and keeps only as a keyed hash. Offering the same bill again is refused. Aina scans the QR, joins with her phone and claims it: RM0.20 is hers and RM40.00 counts toward a tier. Her claim again adds nothing. Ben claims the same code: refused, already claimed. A code no bill has is refused. Bill U1-20261129-0002, paid at 12:10, is claimed at 12:11 the next day: past its window, refused, and Ben's cashback stays RM0.00.",
  files: { ...consentFile, ...strangeCashbackFile, 'programme.json': programmeFile(0, malaTiers) },
  writes: ['cashback-none.csv', 'cashback-a.csv', 'cashback-a-again.csv', 'cashback-b.csv'],
  steps: onClock('2026-11-29T11:00:00+08:00', [
    ...trxKioskSteps([KIOSK_1]),
    { line: offerLine(CASHBACK_BILL_A, 'U1-20261129-0001', 4000, 'cashback-none.csv', '', '2026-11-29T11:30:00+08:00'), expect: { refused: 'nothing to earn' } },
    { line: 'crm publish-programme --from programme.json --at 2026-11-29T11:40:00+08:00', expect: 'accepted', events: ['programme published'] },
    { line: offerLine(CASHBACK_BILL_A, 'U1-20261129-0001', 4000, 'cashback-a.csv'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: `crm show bill-reward-offers --bill-id ${CASHBACK_BILL_A}`, expect: 'rows', row: { billId: CASHBACK_BILL_A, receiptNumber: 'U1-20261129-0001', stationId: 'trx-kiosk-1', paidSen: 4000, currency: 'MYR', revision: 1, promisedSen: 20, collectUntil: '2026-11-30T12:00:00.000+08:00', test: false, collected: null } },
    { line: offerLine(CASHBACK_BILL_A, 'U1-20261129-0001', 4000, 'cashback-a-again.csv'), expect: { refused: 'already offered' } },
    ...joinSteps('+60123000001', AINA_PHONE_PASS, 'ainaId'),
    { line: collectLine('cashback-a.csv', AINA_PHONE_PASS, '2026-11-29T12:20:00+08:00'), expect: 'accepted', events: ['bill rewards collected', 'cashback earned'] },
    { line: `crm show membership --as member:${AINA_PHONE_PASS}`, expect: 'rows', row: { memberId: '{ainaId}', cashbackSen: 20, spendSen: 4000, tier: { tierId: MINI, revision: 1 } } },
    { line: `crm show bill-reward-offers --bill-id ${CASHBACK_BILL_A}`, expect: 'rows', row: { billId: CASHBACK_BILL_A, collected: { memberId: '{ainaId}', tierId: MINI, cashbackSen: 20 } } },
    { line: `crm collect-bill-rewards --code-from cashback-a.csv --serial cashback --as member:${AINA_PHONE_PASS}`, expect: 'accepted' },
    { line: `crm show membership --as member:${AINA_PHONE_PASS}`, expect: 'rows', row: { memberId: '{ainaId}', cashbackSen: 20, spendSen: 4000 } },
    ...joinSteps('+60123000002', BEN_PHONE_PASS, 'benId'),
    { line: `crm collect-bill-rewards --code-from cashback-a.csv --serial cashback --as member:${BEN_PHONE_PASS}`, expect: { refused: 'already collected' } },
    { line: `crm collect-bill-rewards --code-from strange-cashback.csv --serial cashback --as member:${BEN_PHONE_PASS}`, expect: { refused: 'unknown reward code' } },
    { line: offerLine(CASHBACK_BILL_B, 'U1-20261129-0002', 2800, 'cashback-b.csv', '', '2026-11-29T12:10:00+08:00'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: collectLine('cashback-b.csv', BEN_PHONE_PASS, '2026-11-30T12:11:00+08:00'), expect: { refused: 'collect window closed' } },
    { line: `crm show membership --as member:${BEN_PHONE_PASS}`, expect: 'rows', row: { memberId: '{benId}', cashbackSen: 0, spendSen: 0 } },
  ]),
});

export const tierCashback = recipe("a bill earns each tier's rate on the money paid, in whole sen by the programme's rounding: RM40 is RM0.20 at 0.5% and RM0.60 at 1.5%, RM34.30 is 18 sen rounded up and 17 half up", {
  journey: 'crm.tier-cashback',
  intent:
    "Kampong Mala's programme rounds up. A bill of RM500.00 earns Aina RM2.50 at Mala Mini, and its spend takes her to Mala Kaki for the next one. A bill of RM40.00 promises RM0.20 at the kiosk and earns her RM0.60 at 1.5%, with the tier, rate, rounding and revision on the claim. A bill of RM34.30 offers 18 sen at 0.5%; once the owner publishes half up, the same amount offers 17, and the limit of RM0.50 for one bill holds Mala OG's 69 to 50.",
  files: { ...consentFile, 'programme.json': programmeFile(0, malaTiers), 'half-up.json': programmeFile(1, malaTiers, { rounding: 'half up', capPerBillSen: 50 }) },
  writes: ['bill-a.csv', 'bill-b.csv', 'bill-c.csv', 'bill-d.csv'],
  steps: onClock('2026-11-29T11:00:00+08:00', [
    ...trxKioskSteps([KIOSK_1]),
    { line: 'crm publish-programme --from programme.json', expect: 'accepted', events: ['programme published'] },
    ...joinSteps('+60123000001', AINA_PHONE_PASS, 'ainaId'),
    { line: offerLine(CASHBACK_BILL_A, 'U1-20261129-0001', 50_000, 'bill-a.csv'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: collectLine('bill-a.csv', AINA_PHONE_PASS, '2026-11-29T12:20:00+08:00'), expect: 'accepted', events: ['bill rewards collected', 'cashback earned', 'member tier changed'] },
    { line: `crm show membership --as member:${AINA_PHONE_PASS}`, expect: 'rows', row: { memberId: '{ainaId}', cashbackSen: 250, spendSen: 50_000, tier: { tierId: KAKI, revision: 1 } } },
    { line: offerLine(CASHBACK_BILL_B, 'U1-20261129-0002', 4000, 'bill-b.csv', ' --revision 1', '2026-11-29T13:00:00+08:00'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: `crm show bill-reward-offers --bill-id ${CASHBACK_BILL_B}`, expect: 'rows', row: { promisedSen: 20, amounts: [{ tierId: MINI, rateBp: 50, cashbackSen: 20 }, { tierId: BABY, rateBp: 100, cashbackSen: 40 }, { tierId: KAKI, rateBp: 150, cashbackSen: 60 }, { tierId: OG, rateBp: 200, cashbackSen: 80 }] } },
    { line: collectLine('bill-b.csv', AINA_PHONE_PASS, '2026-11-29T13:10:00+08:00'), expect: 'accepted', events: ['bill rewards collected', 'cashback earned'] },
    { line: `crm show bill-reward-offers --bill-id ${CASHBACK_BILL_B}`, expect: 'rows', row: { rounding: 'up', revision: 1, collected: { memberId: '{ainaId}', tierId: KAKI, cashbackSen: 60 } } },
    { line: `crm show membership --as member:${AINA_PHONE_PASS}`, expect: 'rows', row: { memberId: '{ainaId}', cashbackSen: 310, spendSen: 54_000 } },
    { line: offerLine(CASHBACK_BILL_C, 'U1-20261129-0003', 3430, 'bill-c.csv', '', '2026-11-29T13:20:00+08:00'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: `crm show bill-reward-offers --bill-id ${CASHBACK_BILL_C}`, expect: 'rows', row: { promisedSen: 18 } },
    { line: 'crm publish-programme --from half-up.json --at 2026-11-29T13:30:00+08:00', expect: 'accepted', events: ['programme published'] },
    { line: offerLine(CASHBACK_BILL_D, 'U1-20261129-0004', 3430, 'bill-d.csv', '', '2026-11-29T13:40:00+08:00'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: `crm show bill-reward-offers --bill-id ${CASHBACK_BILL_D}`, expect: 'rows', row: { revision: 2, rounding: 'half up', promisedSen: 17, amounts: [{ tierId: MINI, cashbackSen: 17 }, { tierId: BABY, cashbackSen: 34 }, { tierId: KAKI, cashbackSen: 50 }, { tierId: OG, rateBp: 200, cashbackSen: 50 }] } },
  ]),
});

export const rewardPromiseKept = recipe("a published rate takes effect on the next bill, an open QR still pays what it offered, and a kiosk that lost its link is held to the version it quoted for 24 hours", {
  journey: 'crm.reward-promise-kept',
  intent:
    "Under version 1, Mala Mini at 0.5%, bill A of RM40.00 offers RM0.20. The owner publishes 1% for Mala Mini. Bill B, quoting version 2, offers RM0.40 at once. Aina then collects bill A: RM0.20, as its QR said. A kiosk that had no link quotes version 1 two hours after it was replaced: bill C offers RM0.20, under version 1. A quote of version 1 a day and an hour after is not honoured: bill D offers RM0.40, under version 2. Every version stays readable as it was.",
  files: { ...consentFile, 'programme.json': programmeFile(0, malaTiers), 'one-percent.json': programmeFile(1, [tierFile(MINI, 'Mala Mini', 0, 100), ...malaTiers.slice(1)]) },
  writes: ['bill-a.csv', 'bill-b.csv', 'bill-c.csv', 'bill-d.csv'],
  steps: onClock('2026-11-29T11:00:00+08:00', [
    ...trxKioskSteps([KIOSK_1]),
    { line: 'crm publish-programme --from programme.json', expect: 'accepted', events: ['programme published'] },
    { line: offerLine(CASHBACK_BILL_A, 'U1-20261129-0001', 4000, 'bill-a.csv', ' --revision 1'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: 'crm publish-programme --from one-percent.json --at 2026-11-29T12:05:00+08:00', expect: 'accepted', events: ['programme published'] },
    { line: offerLine(CASHBACK_BILL_B, 'U1-20261129-0002', 4000, 'bill-b.csv', ' --revision 2', '2026-11-29T12:06:00+08:00'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: `crm show bill-reward-offers --bill-id ${CASHBACK_BILL_B}`, expect: 'rows', row: { revision: 2, promisedSen: 40 } },
    ...joinSteps('+60123000001', AINA_PHONE_PASS, 'ainaId'),
    { line: collectLine('bill-a.csv', AINA_PHONE_PASS, '2026-11-29T12:20:00+08:00'), expect: 'accepted', events: ['bill rewards collected', 'cashback earned'] },
    { line: `crm show membership --as member:${AINA_PHONE_PASS}`, expect: 'rows', row: { memberId: '{ainaId}', cashbackSen: 20, spendSen: 4000 } },
    { line: offerLine(CASHBACK_BILL_C, 'U1-20261129-0003', 4000, 'bill-c.csv', ' --revision 1', '2026-11-29T14:05:00+08:00'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: `crm show bill-reward-offers --bill-id ${CASHBACK_BILL_C}`, expect: 'rows', row: { revision: 1, promisedSen: 20 } },
    { line: offerLine(CASHBACK_BILL_D, 'U1-20261130-0001', 4000, 'bill-d.csv', ' --revision 1', '2026-11-30T13:05:00+08:00'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: `crm show bill-reward-offers --bill-id ${CASHBACK_BILL_D}`, expect: 'rows', row: { revision: 2, promisedSen: 40 } },
    { line: 'crm show programme-revisions', expect: 'rows', row: { revision: 2, programme: { tiers: [{ tierId: MINI, gives: [{ kind: 'cashback', rateBp: 100 }] }, { tierId: BABY }, { tierId: KAKI }, { tierId: OG }] } } },
    { line: 'crm show programme-revisions', expect: 'rows', row: { revision: 1, programme: { tiers: [{ tierId: MINI, gives: [{ kind: 'cashback', rateBp: 50 }] }, { tierId: BABY }, { tierId: KAKI }, { tierId: OG }] } } },
  ]),
});

export const programmeTiers = recipe("the owner adds, renames and removes tiers: a tier keeps its id through a rename, a removed tier's members go where the owner says, and no removed tier's id is used again", {
  journey: 'crm.programme-tiers',
  intent:
    "Aina's RM500.00 takes her to Mala Kaki. The owner renames it Kaki Mala and adds Mala Boss from RM3,000: Aina's recorded tier is the same one, by its id. A publish from the version before is refused, as is a higher tier paying less than the one below it. Removing Kaki Mala without saying where its members go is refused; with Mala Baby named, it is published, and Aina's next bill of RM10.00 earns Mala Baby's 1%, RM0.10, with her tier recorded as changed. A tier with Kaki Mala's id again is refused.",
  files: {
    ...consentFile,
    'programme.json': programmeFile(0, malaTiers),
    'renamed.json': programmeFile(1, [...malaTiers.slice(0, 2), tierFile(KAKI, 'Kaki Mala', 50_000, 150), malaTiers[3] as TierFile, tierFile(BOSS, 'Mala Boss', 300_000, 250)]),
    'stale.json': programmeFile(1, malaTiers),
    'falls.json': programmeFile(2, [tierFile(MINI, 'Mala Mini', 0, 200), tierFile(BABY, 'Mala Baby', 10_000, 100)], { moves: [{ from: KAKI, to: BABY }, { from: OG, to: BABY }, { from: BOSS, to: BABY }] }),
    'removed-nowhere.json': programmeFile(2, [...malaTiers.slice(0, 2), malaTiers[3] as TierFile, tierFile(BOSS, 'Mala Boss', 300_000, 250)]),
    'removed.json': programmeFile(2, [...malaTiers.slice(0, 2), malaTiers[3] as TierFile, tierFile(BOSS, 'Mala Boss', 300_000, 250)], { moves: [{ from: KAKI, to: BABY }] }),
    'used-before.json': programmeFile(3, [...malaTiers, tierFile(BOSS, 'Mala Boss', 300_000, 250)]),
  },
  writes: ['bill-a.csv', 'bill-b.csv'],
  steps: onClock('2026-11-29T11:00:00+08:00', [
    ...trxKioskSteps([KIOSK_1]),
    { line: 'crm publish-programme --from programme.json', expect: 'accepted', events: ['programme published'] },
    ...joinSteps('+60123000001', AINA_PHONE_PASS, 'ainaId'),
    { line: offerLine(CASHBACK_BILL_A, 'U1-20261129-0001', 50_000, 'bill-a.csv'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: collectLine('bill-a.csv', AINA_PHONE_PASS, '2026-11-29T12:20:00+08:00'), expect: 'accepted', events: ['bill rewards collected', 'cashback earned', 'member tier changed'] },
    { line: 'crm publish-programme --from renamed.json --at 2026-11-29T12:30:00+08:00', expect: 'accepted', events: ['programme published'] },
    { line: 'crm show programme', expect: 'rows', row: { live: { revision: 2, tiers: [{ tierId: MINI }, { tierId: BABY }, { tierId: KAKI, name: { en: 'Kaki Mala' } }, { tierId: OG }, { tierId: BOSS, name: { en: 'Mala Boss' } }] } } },
    { line: `crm show membership --as member:${AINA_PHONE_PASS}`, expect: 'rows', row: { memberId: '{ainaId}', tier: { tierId: KAKI, revision: 1 } } },
    { line: 'crm publish-programme --from stale.json', expect: { refused: 'newer revision published' } },
    { line: 'crm publish-programme --from falls.json', expect: { refused: 'rate falls at a higher tier' } },
    { line: 'crm publish-programme --from removed-nowhere.json', expect: { refused: "no tier for the removed tier's members" } },
    { line: 'crm publish-programme --from removed.json --at 2026-11-29T12:40:00+08:00', expect: 'accepted', events: ['programme published'] },
    { line: offerLine(CASHBACK_BILL_B, 'U1-20261129-0002', 1000, 'bill-b.csv', '', '2026-11-29T12:50:00+08:00'), expect: 'accepted', events: ['bill rewards offered'] },
    { line: collectLine('bill-b.csv', AINA_PHONE_PASS, '2026-11-29T12:55:00+08:00'), expect: 'accepted', events: ['bill rewards collected', 'cashback earned', 'member tier changed'] },
    { line: `crm show membership --as member:${AINA_PHONE_PASS}`, expect: 'rows', row: { memberId: '{ainaId}', cashbackSen: 260, spendSen: 51_000, tier: { tierId: BABY, revision: 3 } } },
    { line: 'crm publish-programme --from used-before.json', expect: { refused: 'tier id taken' } },
  ]),
});
