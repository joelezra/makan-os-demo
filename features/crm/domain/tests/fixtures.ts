import type { StoredEvent } from '@makan/contracts';
import { fixtureStream } from '@makan/contracts/testing';
import { feature as crm } from '../index.ts';
import { MarketSet, OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { DEFAULT_CRM_SETTINGS } from '../values.ts';

export const groupId = '0192a1b2-0000-7000-8000-000000000001';
export const c1 = '0192a1b2-0000-7000-8000-00000000c001';
export const c2 = '0192a1b2-0000-7000-8000-00000000c002';
export const j1 = '0192a1b2-0000-7000-8000-00000000d001';
export const j2 = '0192a1b2-0000-7000-8000-00000000d002';
export const t = (hhmm: string) => `2026-10-19T${hhmm}:00+08:00`;
export const o1 = '0192a1b2-0000-7000-8000-00000000e001';
/** The picture the owner put on o1 (crm's offer-image slot). */
export const OFFER_PICTURE = '0192a1b2-0000-7000-8000-00000000f1c0.jpg';
export const k1 = '0192a1b2-0000-7000-8000-00000000e101';
export const v1 = '0192a1b2-0000-7000-8000-00000000e201';
export const v2 = '0192a1b2-0000-7000-8000-00000000e202';
export const v3 = '0192a1b2-0000-7000-8000-00000000e203';
export const v4 = '0192a1b2-0000-7000-8000-00000000e204';
export const k2 = '0192a1b2-0000-7000-8000-00000000e102';
export const s1 = '0192a1b2-0000-7000-8000-00000000e401';
export const r1 = '0192a1b2-0000-7000-8000-00000000e501';
export const k3 = '0192a1b2-0000-7000-8000-00000000e103';
export const sleepers = { kind: 'sleeping', days: 30 };
export const i1 = '0192a1b2-0000-7000-8000-00000000e301';
export const outlet1 = '0192a1b2-0000-7000-8000-00000000a001';
/** An automatic offer, and its terms: pickup on weekdays 11:00-14:00, 12% off. */
const a1 = '0192a1b2-0000-7000-8000-00000000ea01';
const lunchPickup = { conditions: [{ kind: 'dining modes', modes: ['pickup'] }, { kind: 'window', window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '11:00', until: '14:00' } } }], reward: { kind: 'flat', benefit: { kind: 'percent off', percent: 12, capSen: null } }, limits: { usesPerMember: null, usesInAll: null, budgetSen: null }, priority: 10, stackable: false, validity: { from: '2026-10-01', until: null }, control: null };
/** A test outlet (`trading: test`): whoever it recruits joins as test trading. */
export const testOutlet = '0192a1b2-0000-7000-8000-00000000a002';
export const trx = { outletId: outlet1, businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } };
/** Kiosk drafts holding a member's voucher, never the card drafts below, and the kiosk's member scan for the first (kiosk-vouchers). */
export const dA = '0192a1b2-0000-7000-8000-00000000e901';
export const dB = '0192a1b2-0000-7000-8000-00000000e902';
export const cashbackBill = '0192a1b2-0000-7000-8000-00000000eb01';
const programmeId = '0192a1b2-0000-7000-8000-00000000ea00';
export const tierMini = '0192a1b2-0000-7000-8000-00000000ea01';
export const tierBaby = '0192a1b2-0000-7000-8000-00000000ea02';
/** A programme of two tiers, 0.5% and 1% from RM15.00, rounded up. */
export const aProgramme = (revision: number) => ({
  programmeId,
  revision,
  currency: 'MYR',
  rounding: 'up',
  collectHours: 24,
  capPerBillSen: null,
  tiers: [
    { tierId: tierMini, name: { en: 'Mala Mini' }, fromSpendSen: 0, gives: [{ kind: 'cashback', rateBp: 50 }] },
    { tierId: tierBaby, name: { en: 'Mala Baby', zh: '麻辣宝贝' }, fromSpendSen: 1500, gives: [{ kind: 'cashback', rateBp: 100 }] },
  ],
});
export const i2 = '0192a1b2-0000-7000-8000-00000000e302';
/** Kiosk 2's own member scan, for dB. */
export const i3 = '0192a1b2-0000-7000-8000-00000000e303';
/** The opening voucher's campaign as it was built in: vouchers it issued before every campaign was data stay in the log. */
export const OPENING_CAMPAIGN_ID = '01920000-0000-7000-8000-000000000001';
const OPENING_TERMS = { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
const opening = { campaignId: OPENING_CAMPAIGN_ID, campaignName: 'Opening voucher', offer: { offerId: '01920000-0000-7000-8000-000000000002', revision: 1 }, terms: OPENING_TERMS, validFrom: null, why: { kind: 'joined' }, personalisation: null, send: null, drawId: null, card: null };
/** The opening voucher's terms as a kiosk's hold fixes them. */
const heldOpening = { offer: opening.offer, name: 'Opening voucher', benefit: OPENING_TERMS.benefit, faceSen: null, minSpendSen: null, minSpendGrams: null, foodOnly: true, orderTypes: ['dine in', 'takeaway'] };
export const d1 = '0192a1b2-0000-7000-8000-00000000e601';
export const b1 = '0192a1b2-0000-7000-8000-00000000e701';
/** A print run of cash voucher cards, and a station's draft that holds one of them. */
export const b2 = '0192a1b2-0000-7000-8000-00000000e702';
export const f1 = '0192a1b2-0000-7000-8000-00000000e801';
/** Another draft of that station: an order holds one card. */
export const f2 = '0192a1b2-0000-7000-8000-00000000e802';
export const rm10Terms = { benefit: { kind: 'amount off', sen: 1000 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 8 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
export const rm5Terms = { benefit: { kind: 'amount off', sen: 500 }, window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '12:00', until: '14:00' } }, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
export const eventCampaign = { name: 'Opening week', distribution: { kind: 'by link', source: 'km-opening' }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-01', until: '2026-10-31', window: null }, cap: 2, budgetSen: null };

/**
 * A fixture stream that touches every CRM kind in the order a real run
 * produces it: two members sign up (one with a wrong code first, one after a
 * not-delivered send and a repeat request), one withdraws WhatsApp consent,
 * the other is erased, settings change in between. Each `join`'s three events share its command
 * id, as one commit does. Shared by the projection contract and the CLI check
 * for `show members`.
 */
export function signUpFixtureStream(): readonly StoredEvent[] {
  return fixtureStream(crm, groupId, [
    { kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null }, at: t('10:00') },
    { kind: 'sign-up code sent', payload: { challengeId: c1, channel: 'sms' }, at: t('10:00') },
    { kind: 'sign-up code rejected', payload: { challengeId: c1, attempt: 1 }, at: t('10:02') },
    { kind: 'member joined', payload: { memberId: j1, challengeId: c1, memberNumber: 100001, source: 'poster-a', nameGiven: true, birthdayGiven: false }, at: t('10:03'), commandId: j1 },
    { kind: 'consent recorded', payload: { memberId: j1, noticeVersion: 'ngj-draft-2026-10', channels: { whatsapp: true, sms: true } }, at: t('10:03'), commandId: j1 },
    { kind: 'voucher issued', payload: { ...opening, voucherId: v1, memberId: j1, expiresAt: null }, at: t('10:03'), commandId: j1 },
    { kind: 'member pass issued', payload: { memberId: j1 }, at: t('10:03'), commandId: j1 },
    { kind: 'voucher viewed', payload: { voucherId: v1, memberId: j1, campaignId: OPENING_CAMPAIGN_ID }, at: t('10:30') },
    { kind: 'member identified', payload: { identificationId: i1, memberId: j1, memberNumber: null, stationId: 'trx-front', draftId: null }, at: t('10:40'), outlet: trx },
    { kind: 'voucher redeemed', payload: { voucherId: v1, memberId: j1, campaignId: OPENING_CAMPAIGN_ID, identificationId: i1, issuedAt: t('10:03'), faceSen: 0, stationId: 'trx-front', card: null, offer: { offerId: '01920000-0000-7000-8000-000000000002', revision: 1 }, atPayment: null }, at: t('10:41'), outlet: trx },
    { kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, noticeVersion: 'ngj-2026-11' } }, at: t('11:00') },
    { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM5 off lunch', terms: rm5Terms }, at: t('11:10') },
    { kind: 'offer published', payload: { offerId: o1, revision: 2, name: 'RM5 off lunch', terms: rm5Terms }, at: t('11:15') },
    { kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign: eventCampaign, offers: [{ offer: { offerId: o1, revision: 2 }, name: 'RM5 off lunch', terms: rm5Terms }] }, at: t('11:20') },
    { kind: 'voucher station set', payload: { stationId: 'trx-voucher', campaignId: k1 }, at: t('11:25') },
    { kind: 'draw made', payload: { drawId: d1, campaignId: k1, stationId: 'trx-voucher', offerIds: [o1] }, at: t('11:30'), outlet: trx },
    {
      kind: 'cards printed',
      payload: { printRunId: b1, campaignId: k1, prefix: 'KM-TRX-', digits: 4, ranges: [{ from: 1, to: 2, offerId: o1, label: 'Mala' }], cards: [{ serial: 1, code: 'ABCDEFGHJK' }, { serial: 2, code: 'BCDEFGHJKM' }], kind: 'claim card', firstDay: null, lastDay: null, orderTypes: null, keyId: null, cashCards: [] },
      at: t('11:35'),
    },
    { kind: 'card scanned', payload: { printRunId: b1, campaignId: k1, serial: 1 }, at: t('11:40') },
    { kind: 'card scanned', payload: { printRunId: b1, campaignId: k1, serial: 1 }, at: t('11:50') },
    { kind: 'sign-up code requested', payload: { challengeId: c2, source: 'poster-b', channel: 'sms', card: { printRunId: b1, serial: 1 } }, at: t('12:00') },
    { kind: 'card claimed', payload: { printRunId: b1, campaignId: k1, memberId: j2, serial: 1 }, at: t('12:20') },
    { kind: 'cards voided', payload: { printRunId: b1, firstSerial: 1, lastSerial: 2 }, at: t('12:25') },
    { kind: 'sign-up code not delivered', payload: { challengeId: c2, channel: 'sms', reason: 'gateway down' }, at: t('12:00') },
    { kind: 'sign-up code requested', payload: { challengeId: c2, source: 'poster-b', channel: 'sms', card: null }, at: t('12:05') },
    { kind: 'sign-up code sent', payload: { challengeId: c2, channel: 'sms' }, at: t('12:05') },
    { kind: 'member joined', payload: { memberId: j2, challengeId: c2, source: 'poster-b', utm: { source: 'mall-poster', medium: 'print', campaign: 'poster-b' }, nameGiven: false, birthdayGiven: true }, at: t('12:06'), commandId: j2 },
    { kind: 'consent recorded', payload: { memberId: j2, noticeVersion: 'ngj-2026-11', channels: { whatsapp: true, sms: false } }, at: t('12:06'), commandId: j2 },
    { kind: 'voucher issued', payload: { ...opening, voucherId: v2, memberId: j2, expiresAt: '2026-11-17T23:59:59.999+08:00' }, at: t('12:06'), commandId: j2 },
    { kind: 'voucher issued', payload: { voucherId: v3, memberId: j2, campaignId: k1, campaignName: 'Opening week', offer: { offerId: o1, revision: 2 }, terms: rm5Terms, validFrom: null, expiresAt: '2026-10-25T23:59:59.999+08:00', why: { kind: 'drawn', stationId: 'trx-voucher' }, personalisation: null, send: null, drawId: d1, card: null }, at: t('12:06'), commandId: j2 },
    { kind: 'draw claimed', payload: { drawId: d1, campaignId: k1, memberId: j2 }, at: t('12:06'), commandId: j2, outlet: trx },
    { kind: 'member referred', payload: { memberId: j2, inviterId: j1 }, at: t('12:06'), commandId: j2 },
    { kind: 'voucher withheld', payload: { campaignId: k1, memberId: j1, reason: 'already entered' }, at: t('12:30') },
    { kind: 'referral qualified', payload: { inviterId: j1, friendId: j2 }, at: t('12:40') },
    { kind: 'voucher issued', payload: { ...opening, voucherId: v4, memberId: j1, campaignId: k2, why: { kind: 'referral', friendId: j2 }, expiresAt: null }, at: t('12:40') },
    // The offer's revision 3 gives RM10: j2's unused draw voucher follows it, and its days count from the day it was given.
    { kind: 'offer published', payload: { offerId: o1, revision: 3, name: 'RM10 off lunch', terms: rm10Terms }, at: t('12:50') },
    { kind: 'voucher revised', payload: { voucherId: v3, memberId: j2, campaignId: k1, offer: { offerId: o1, revision: 3 }, fromRevision: 2, terms: rm10Terms, validFrom: null, expiresAt: '2026-10-26T23:59:59.999+08:00', faceSenBefore: 500 }, at: t('12:50') },
    { kind: 'offer revised', payload: { offerId: o1, fromRevision: 2, toRevision: 3, vouchersGiven: 'follow', moved: 1, keptPastLastDay: 0, keptPersonalised: 0, campaigns: 0 }, at: t('12:50') },
    { kind: 'consent withdrawn', payload: { memberId: j1, channel: 'whatsapp' }, at: t('13:00') },
    { kind: 'voucher revoked', payload: { voucherId: v3, memberId: j2, campaignId: k1, reason: 'issued in error' }, at: t('13:30') },
    { kind: 'voucher lapsed', payload: { voucherId: v2, memberId: j2, campaignId: OPENING_CAMPAIGN_ID }, at: '2026-11-18T05:00:00+08:00' },
    { kind: 'member erased', payload: { memberId: j2 }, at: t('14:00') },
    { kind: 'segment defined', payload: { segmentId: s1, revision: 1, name: 'Sleepers', rule: sleepers }, at: t('15:20') },
    { kind: 'campaign run started', payload: { runId: r1, campaignId: k3, segmentId: s1, revision: 1, rule: sleepers }, at: t('15:30') },
    { kind: 'campaign run advanced', payload: { runId: r1, after: j1 }, at: t('15:31') },
    { kind: 'campaign run finished', payload: { runId: r1 }, at: t('15:32') },
    { kind: 'visit attributed', payload: { campaignId: k3, memberId: j1, arm: 'treated' }, at: t('16:00') },
    { kind: 'campaign ended', payload: { campaignId: k1 }, at: t('15:00') },
    { kind: 'offer image set', payload: { offerId: o1, image: OFFER_PICTURE }, at: t('15:05') },
    // j2 joined with no number (as before numbers were given); the backfill gives the next.
    { kind: 'member numbered', payload: { memberId: j2, memberNumber: 100002 }, at: t('15:06') },
    { kind: 'offer archived', payload: { offerId: o1 }, at: t('15:10') },
    // An automatic offer (design 3.13): published, revised, used on two bills, then stopped.
    { kind: 'automatic offer published', payload: { offerId: a1, revision: 1, name: 'Lunch pickup 12%', terms: lunchPickup }, at: t('15:11') },
    { kind: 'automatic offer published', payload: { offerId: a1, revision: 2, name: 'Lunch pickup 15%', terms: lunchPickup }, at: t('15:12') },
    { kind: 'offer use recorded', payload: { offerId: a1, revision: 2, billId: '0192a1b2-0000-7000-8000-00000000bb01', outletId: outlet1, sen: 300, member: { memberId: j1, sen: 300 }, first: true }, at: t('15:13') },
    { kind: 'offer use recorded', payload: { offerId: a1, revision: 2, billId: '0192a1b2-0000-7000-8000-00000000bb02', outletId: outlet1, sen: 240, member: null, first: true }, at: t('15:14') },
    { kind: 'offer archived', payload: { offerId: a1, automatic: true }, at: t('15:15') },
    // organisation's, consumed by member-count: the market the group already counted in.
    { kind: MarketSet.kind, payload: { market: 'MY' }, at: t('16:30') },
    { kind: OutletSet.kind, payload: { outletId: testOutlet, brandId: '0192a1b2-0000-7000-8000-00000000a0b1', name: 'KM Test', reportingHour: 4, trading: 'test' }, at: t('16:31') },
    { kind: 'sign-up codes paused', payload: { day: '2026-10-19', budget: 3 }, at: t('16:40') },
    { kind: 'cards printed', payload: { printRunId: b2, campaignId: k1, prefix: 'KM-CV-', digits: 4, kind: 'cash voucher card', firstDay: '2026-10-19', lastDay: '2027-03-31', orderTypes: ['dine in'], keyId: 1, ranges: [{ from: 1, to: 3, offerId: o1, label: null }], cards: [], cashCards: ['c001','c002','c003'].map((seed, at) => ({ serial: at + 1, codeKey: seed.padEnd(64, '0') })) }, at: t('16:50') },
    // A cash voucher card at an unattended station: held for a draft, let go, held again and used up.
    { kind: 'card held', payload: { printRunId: b2, serial: 2, serialText: 'KM-CV-0002', draftId: f1, stationId: 'trx-kiosk-1', orderType: 'dine in', offer: { offerId: o1, revision: 3 }, offerName: 'RM50 Cash Voucher', faceSen: 5000, minSpendSen: null, foodOnly: false, holdSeconds: 330 }, at: t('17:00'), outlet: trx },
    { kind: 'card released', payload: { printRunId: b2, serial: 2, draftId: f1, stationId: 'trx-kiosk-1', reason: 'idle' }, at: t('17:05'), outlet: trx },
    { kind: 'card held', payload: { printRunId: b2, serial: 2, serialText: 'KM-CV-0002', draftId: f1, stationId: 'trx-kiosk-1', orderType: 'dine in', offer: { offerId: o1, revision: 3 }, offerName: 'RM50 Cash Voucher', faceSen: 5000, minSpendSen: null, foodOnly: false, holdSeconds: 330 }, at: t('17:10'), outlet: trx },
    // The kiosk keeps f1's card alive while its customer orders (`keep draft holds`).
    { kind: 'draft holds kept', payload: { draftId: f1, stationId: 'trx-kiosk-1', kept: { kind: 'card', printRunId: b2, serial: 2 }, paying: false }, at: t('17:11'), outlet: trx },
    { kind: 'card held', payload: { printRunId: b2, serial: 3, serialText: 'KM-CV-0003', draftId: f2, stationId: 'trx-kiosk-1', orderType: 'dine in', offer: { offerId: o1, revision: 3 }, offerName: 'RM50 Cash Voucher', faceSen: 5000, minSpendSen: null, foodOnly: false, holdSeconds: 330 }, at: t('17:12'), outlet: trx },
    { kind: 'unrecognised card scanned', payload: { stationId: 'trx-kiosk-1', draftId: f1, count: 1 }, at: t('17:14') },
    { kind: 'unrecognised card scanned', payload: { stationId: 'trx-kiosk-1', draftId: f1, count: 2 }, at: t('17:15') },
    { kind: 'card hold lapsed', payload: { printRunId: b2, serial: 3, draftId: f2, stationId: 'trx-kiosk-1' }, at: t('19:15') },
    { kind: 'card redeemed', payload: { printRunId: b2, serial: 2, draftId: f1, stationId: 'trx-kiosk-1', receiptNumber: 'U1-20261019-0123', offer: { offerId: o1, revision: 3 }, faceSen: 5000, discountSen: 1610, again: false, campaignId: k1, range: { from: 1, to: 3 } }, at: t('17:20'), outlet: trx },
    // A kiosk holds j1's referral voucher for draft dA, swaps it off and on, dies; its hold lapses, kiosk 2 scans j1 for
    // draft dB and holds it, dA's late redeem lapses dB's hold and uses it, and dB's own redeem is recorded again (kiosk-vouchers section 4).
    { kind: 'member identified', payload: { identificationId: i2, memberId: j1, memberNumber: 100001, stationId: 'trx-kiosk-1', draftId: dA }, at: t('17:00'), outlet: trx },
    { kind: 'voucher held', payload: { voucherId: v4, memberId: j1, draftId: dA, stationId: 'trx-kiosk-1', identificationId: i2, orderType: 'dine in', terms: heldOpening, holdSeconds: 330 }, at: t('17:01'), outlet: trx },
    { kind: 'voucher released', payload: { voucherId: v4, memberId: j1, draftId: dA, stationId: 'trx-kiosk-1', reason: 'removed' }, at: t('17:02'), outlet: trx },
    { kind: 'voucher held', payload: { voucherId: v4, memberId: j1, draftId: dA, stationId: 'trx-kiosk-1', identificationId: i2, orderType: 'dine in', terms: heldOpening, holdSeconds: 330 }, at: t('17:03'), outlet: trx },
    { kind: 'voucher hold lapsed', payload: { voucherId: v4, memberId: j1, draftId: dA, stationId: 'trx-kiosk-1' }, at: t('17:35') },
    { kind: 'member identified', payload: { identificationId: i3, memberId: j1, memberNumber: 100001, stationId: 'trx-kiosk-2', draftId: dB }, at: t('17:39'), outlet: trx },
    { kind: 'voucher held', payload: { voucherId: v4, memberId: j1, draftId: dB, stationId: 'trx-kiosk-2', identificationId: i3, orderType: 'dine in', terms: heldOpening, holdSeconds: 600 }, at: t('17:40'), outlet: trx },
    // Kiosk 2 keeps dB's hold alive, opens a payment attempt (pinned), and is kept again: the pin stays.
    ...(['17:41', '17:42', '17:43'] as const).map((minute) => ({ kind: 'draft holds kept', payload: { draftId: dB, stationId: 'trx-kiosk-2', kept: { kind: 'voucher', voucherId: v4, memberId: j1 }, paying: minute === '17:42' }, at: t(minute), outlet: trx })),
    { kind: 'voucher hold lapsed', payload: { voucherId: v4, memberId: j1, draftId: dB, stationId: 'trx-kiosk-2' }, at: t('18:00') },
    { kind: 'voucher redeemed', payload: { voucherId: v4, memberId: j1, campaignId: k2, identificationId: i2, issuedAt: t('12:40'), faceSen: 0, stationId: 'trx-kiosk-1', card: null, offer: opening.offer, atPayment: { draftId: dA, receiptNumber: 'U1-20261019-0001', discountSen: 700, again: false } }, at: t('18:00'), outlet: trx },
    { kind: 'voucher redeemed', payload: { voucherId: v4, memberId: j1, campaignId: k2, identificationId: i3, issuedAt: t('12:40'), faceSen: 0, stationId: 'trx-kiosk-2', card: null, offer: opening.offer, atPayment: { draftId: dB, receiptNumber: 'U2-20261019-0001', discountSen: 700, again: true } }, at: t('18:05'), outlet: trx },
    { kind: 'programme published', payload: { programme: aProgramme(1), previous: 0, moved: [] }, at: t('18:05') },
    { kind: 'bill rewards offered', payload: { billId: cashbackBill, receiptNumber: 'U1-20261019-0002', stationId: 'trx-kiosk-1', paidSen: 1540, currency: 'MYR', programmeId, revision: 1, rounding: 'up', capPerBillSen: null, promisedSen: 8, amounts: [{ tierId: tierMini, rateBp: 50, cashbackSen: 8 }, { tierId: tierBaby, rateBp: 100, cashbackSen: 16 }], collectHours: 24, collectUntil: '2026-10-20T18:10:00+08:00', test: false, keyId: 1, codeKey: 'c'.repeat(64) }, at: t('18:10'), outlet: trx },
    { kind: 'bill rewards collected', payload: { billId: cashbackBill, memberId: j1, outletId: outlet1, brandId: '0192a1b2-0000-7000-8000-00000000b001', businessDate: '2026-10-19', paidSen: 1540, currency: 'MYR', newMember: false, test: false, tierId: tierMini, tier: { tierId: tierBaby, revision: 1 } }, at: t('18:12') },
    { kind: 'cashback earned', payload: { memberId: j1, billId: cashbackBill, tierId: tierMini, rateBp: 50, rounding: 'up', capPerBillSen: null, paidSen: 1540, currency: 'MYR', cashbackSen: 8, programmeId, revision: 1 }, at: t('18:12') },
    { kind: 'member tier changed', payload: { memberId: j1, from: null, to: tierBaby, reason: 'reached', billId: cashbackBill, programmeId, revision: 1 }, at: t('18:12') },
    { kind: 'programme published', payload: { programme: { ...aProgramme(2), rounding: 'half up' }, previous: 1, moved: [] }, at: t('18:20') },
    { kind: 'game rewards set', payload: { campaignId: k2, tiers: [{ withinBp: 500, offerId: opening.offer.offerId, name: 'Opening voucher', terms: OPENING_TERMS }], rewardsADay: 1 }, at: t('18:05') },
  ], organisation);
}
