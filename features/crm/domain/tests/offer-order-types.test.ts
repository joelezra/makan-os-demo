import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { rebuild } from '@makan/contracts';
import { feature as crm } from '../index.ts';
import { CampaignSet, OfferPublished, VoucherIssued, VoucherRevised } from '../events.ts';
import { offers, vouchers } from '../projections.ts';
import { orderTypeAllowed } from '../values.ts';
import { groupId, t } from './fixtures.ts';

/**
 * An offer names the orders its vouchers work for: dine in, takeaway or both,
 * ticked by the owner, at least one, none by default (Joel, 14 Nov 2026 for
 * cash voucher runs, 18 Nov 2026 for offers). An offer published before the
 * term reads as both, as it always worked. The tests run on 19 October 2026
 * (fixtures' `t`).
 */
const o1 = '0192a1b2-0000-7000-8000-00000000e001';
const k1 = '0192a1b2-0000-7000-8000-00000000e101';
const m1 = '0192a1b2-0000-7000-8000-00000000d001';
const v1 = '0192a1b2-0000-7000-8000-00000000e201';
const staff = (hhmm: string) => ({ actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: t(hhmm) });
const BOTH = ['dine in', 'takeaway'];

/** Terms as an offer published before the term held them: no order types. */
const before = { benefit: { kind: 'amount off', sen: 1000 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 30 }, startsOn: null, conditions: ['Dine in only.'] };
const terms = (orderTypes: unknown) => ({ ...before, orderTypes });

const publishing = (sent: object, events: FixtureEvent[] = []) => given(crm, groupId).events(events).when({ kind: 'publish offer', body: { name: 'RM10 Cash Voucher', terms: sent }, commandId: o1 }, staff('09:00'));
const payloadOf = (d: { decision: { outcome: string; events?: readonly { payload: unknown }[] } }) => {
  if (d.decision.outcome !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(d.decision)}`);
  return d.decision.events?.[0]?.payload as { terms: Record<string, unknown> };
};

const campaign = { name: 'Hoarding', distribution: { kind: 'by link', source: 'km-rm10' }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null };
const oldOffer: FixtureEvent = { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM10 Cash Voucher', terms: before }, at: t('08:00') };
const oldCampaign: FixtureEvent = { kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign, offers: [{ offer: { offerId: o1, revision: 1 }, name: 'RM10 Cash Voucher', terms: before }] }, at: t('08:10') };
const oldVoucher: FixtureEvent = {
  kind: 'voucher issued',
  payload: { voucherId: v1, memberId: m1, campaignId: k1, campaignName: 'Hoarding', offer: { offerId: o1, revision: 1 }, terms: before, validFrom: null, expiresAt: null, why: { kind: 'entered', source: 'km-rm10' }, personalisation: null, send: null, drawId: null, card: null },
  at: t('08:20'),
};

describe('crm decider: an offer names the orders its vouchers work for', () => {
  it('is refused when it names no order type, none ticked, the same one twice or one that is neither: there is no default', () => {
    const sending = (sent: object) => () => publishing(sent);
    expect(sending(before)).toThrow(/an offer names the order types its vouchers work for/);
    expect(sending(terms([]))).toThrow(/an offer names the order types its vouchers work for/);
    expect(sending(terms(['dine in', 'dine in']))).toThrow();
    expect(sending(terms(['delivery']))).toThrow();
  });

  it('a republish is refused without them too, even of an offer published before the term', () => {
    expect(() => given(crm, groupId).events([oldOffer]).when({ kind: 'publish offer', body: { offerId: o1, name: 'RM10 Cash Voucher', terms: before } }, staff('09:00'))).toThrow(/an offer names the order types its vouchers work for/);
  });

  it('holds dine in, takeaway or both as ticked, in one order however they were sent', () => {
    expect(payloadOf(publishing(terms(['dine in']))).terms).toMatchObject({ orderTypes: ['dine in'] });
    expect(payloadOf(publishing(terms(['takeaway']))).terms).toMatchObject({ orderTypes: ['takeaway'] });
    expect(payloadOf(publishing(terms(['takeaway', 'dine in']))).terms).toMatchObject({ orderTypes: BOTH });
  });

  it('a republish naming dine in only reaches the open campaigns and the unused vouchers already given', () => {
    const d = given(crm, groupId).events([oldOffer, oldCampaign, oldVoucher]).when({ kind: 'publish offer', body: { offerId: o1, name: 'RM10 Cash Voucher', terms: terms(['dine in']) } }, staff('09:00'));
    if (d.decision.outcome !== 'accepted') throw new Error(JSON.stringify(d.decision));
    const byKind = (kind: string) => d.decision.outcome === 'accepted' ? d.decision.events.find((e) => e.kind === kind)?.payload : undefined;
    expect(byKind('offer published')).toMatchObject({ revision: 2, terms: { orderTypes: ['dine in'] } });
    expect(byKind('campaign set')).toMatchObject({ offers: [{ offer: { revision: 2 }, terms: { orderTypes: ['dine in'] } }] });
    expect(byKind('voucher revised')).toMatchObject({ voucherId: v1, terms: { orderTypes: ['dine in'] } });
  });
});

describe('crm: an offer published before the term reads as both order types', () => {
  it('in each stored event that carries offer terms', () => {
    expect(OfferPublished.payload.parse(oldOffer.payload).terms.orderTypes).toEqual(BOTH);
    expect(CampaignSet.payload.parse(oldCampaign.payload).offers[0]?.terms.orderTypes).toEqual(BOTH);
    expect(VoucherIssued.payload.parse(oldVoucher.payload).terms.orderTypes).toEqual(BOTH);
    expect(VoucherRevised.payload.parse({ voucherId: v1, memberId: m1, campaignId: k1, offer: { offerId: o1, revision: 2 }, fromRevision: 1, terms: before, validFrom: null, expiresAt: null, faceSenBefore: 1000 }).terms.orderTypes).toEqual(BOTH);
  });

  it('in the catalogue and in the member vouchers, which name them', () => {
    const stream = fixtureStream(crm, groupId, [oldOffer, oldCampaign, oldVoucher]);
    expect(rebuild(offers, stream).get(o1)?.terms.orderTypes).toEqual(BOTH);
    expect(rebuild(vouchers, stream).get(v1)?.terms.orderTypes).toEqual(BOTH);
  });

  it('keeps what an offer named once it names them', () => {
    expect(OfferPublished.payload.parse({ ...oldOffer.payload as object, terms: terms(['takeaway']) }).terms.orderTypes).toEqual(['takeaway']);
  });
});

describe('orderTypeAllowed: whether a voucher works on an order of a type', () => {
  it('works on every order type its terms name, and on no other', () => {
    expect(orderTypeAllowed({ orderTypes: ['dine in', 'takeaway'] }, 'dine in')).toBe(true);
    expect(orderTypeAllowed({ orderTypes: ['dine in', 'takeaway'] }, 'takeaway')).toBe(true);
    expect(orderTypeAllowed({ orderTypes: ['dine in'] }, 'dine in')).toBe(true);
    expect(orderTypeAllowed({ orderTypes: ['dine in'] }, 'takeaway')).toBe(false);
    expect(orderTypeAllowed({ orderTypes: ['takeaway'] }, 'dine in')).toBe(false);
    expect(orderTypeAllowed({ orderTypes: ['takeaway'] }, 'takeaway')).toBe(true);
  });

  it('reads the terms of an offer published before the term as both', () => {
    const read = OfferPublished.payload.parse(oldOffer.payload).terms;
    expect(orderTypeAllowed(read, 'dine in')).toBe(true);
    expect(orderTypeAllowed(read, 'takeaway')).toBe(true);
  });
});
