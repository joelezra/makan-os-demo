import { describe, expect, it } from 'vitest';
import { GROUP_ROW, rebuild } from '@makan/contracts';
import { fixtureStream, projectionContract } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { DinerLinesSet } from '../events.ts';
import { dinerView, onlineDraftPayments, onlineReceiptCounters, openOnlineDrafts, paymentRailRefs, sharePayments } from '../projections.ts';
import { atTrx, checkoutOpened, draftId, draftStarted, groupId, held, host, lines, offers, outletId, paying, paymentId, railRef, totals } from './fixtures.ts';

const other = '01a20000-0000-7000-8000-00000000f101';
const otherPayment = '01a20000-0000-7000-8000-00000000f103';
const of = { paymentId, draftId, payer: host };
const bill = {
  kind: 'online bill issued',
  outlet: atTrx,
  at: '2026-12-08T12:11:00+08:00',
  payload: {
    billId: '01a20000-0000-7000-8000-00000000e999',
    draftId,
    host,
    receipt: { number: 'ONLINE-20261208-0001', businessDate: '2026-12-08', counter: 1 },
    callNumber: { kind: 'online', number: 1 },
    placedAt: '2026-12-08T12:11:00+08:00',
    fulfilment: 'pickup',
    when: { kind: 'asap' },
    due: null,
    lines,
    discounts: [],
    serviceCharge: { rateBp: 0, taxBase: 'outside' },
    totals,
    offers,
    tenders: [{ payer: host, memberId: null, tender: { kind: 'rail', rail: 'emulator', family: 'card', scheme: 'visa', paymentId, matchingKey: 'pay_emulated_1', amount: 1250 } }],
  },
};
const otherDraft = paying().map((event) => ({ ...event, payload: { ...event.payload, draftId: other, ...('paymentId' in event.payload && { paymentId: otherPayment }) } }));
const stream = fixtureStream(feature, groupId, [
  ...paying(),
  checkoutOpened,
  { kind: 'share payment declined', outlet: atTrx, payload: { ...of, reason: 'declined' } },
  held,
  bill,
  { kind: 'share payment captured', outlet: atTrx, payload: { ...of, matchingKey: 'pay_emulated_1' } },
  { kind: 'order collected', outlet: atTrx, payload: { orderId: draftId, draftId, host, source: 'ordering site' } },
  ...otherDraft,
  { kind: 'share payment released', outlet: atTrx, payload: { paymentId: otherPayment, draftId: other, payer: host } },
  { kind: 'online draft ended', outlet: atTrx, at: '2026-12-08T12:30:00+08:00', payload: { draftId: other, host, reason: 'unpaid' } },
] as Parameters<typeof fixtureStream>[2]);

describe('the payment projections', () => {
  it('fold incrementally as they rebuild', () => {
    for (const projection of [onlineDraftPayments, sharePayments, openOnlineDrafts, onlineReceiptCounters, paymentRailRefs]) projectionContract(projection, stream);
  });

  it("keep a draft's lock, diners and each payment with the tender it was held with", () => {
    const row = rebuild(onlineDraftPayments, stream).get(draftId);
    expect(row).toMatchObject({ state: 'paid', diners: [{ dinerId: host, lines: { bowls: [{}] } }], locked: { totals: { collected: 1250 }, moneyRulesVersion: 1 }, payments: [{ paymentId, state: 'captured', railRef, tender: { rail: 'emulator', scheme: 'visa', matchingKey: 'pay_emulated_1' } }] });
    expect(rebuild(onlineDraftPayments, stream).get(other)).toMatchObject({ state: 'ended', payments: [{ paymentId: otherPayment, state: 'released' }] });
    expect(rebuild(sharePayments, stream).get(otherPayment)).toEqual({ paymentId: otherPayment, draftId: other, outletId });
  });

  it('keep no paid or ended draft among the open online drafts', () => {
    const live = fixtureStream(feature, groupId, [draftStarted(), ...otherDraft.slice(0, 3)] as Parameters<typeof fixtureStream>[2]);
    expect(rebuild(openOnlineDrafts, live).get(GROUP_ROW)).toMatchObject({ drafts: [{ draftId, lockedAt: null }, { draftId: other, lockedAt: '2026-12-08T12:10:00+08:00', inFlight: [] }] });
    expect(rebuild(openOnlineDrafts, stream).get(GROUP_ROW)).toEqual({ drafts: [] });
  });

  it("read a diner's lines saved before the quote existed, and fold them as one with a quote: no total is ever taken from it, so a missing quote means price again", () => {
    const [started, linesSet] = paying();
    if (started === undefined || linesSet === undefined) throw new Error('paying() lost its first two events');
    const parsed = DinerLinesSet.payload.parse(linesSet.payload);
    expect(parsed.quote).toBeUndefined();
    expect(DinerLinesSet.payload.parse({ ...linesSet.payload, quote: null }).quote).toBeNull();
    const quoted = { ...linesSet, payload: { ...linesSet.payload, quote: { totals, discounts: [] } } };
    const before = fixtureStream(feature, groupId, [started, linesSet] as Parameters<typeof fixtureStream>[2]);
    const after = fixtureStream(feature, groupId, [started, quoted] as Parameters<typeof fixtureStream>[2]);
    for (const projection of [dinerView, onlineDraftPayments]) {
      const rows = [...rebuild(projection, before).values()];
      expect(rows.length).toBeGreaterThan(0);
      expect(rows).toEqual([...rebuild(projection, after).values()]);
      expect(JSON.stringify(rows)).not.toContain('"quote"');
    }
  });

  it("keep each outlet's last online number and the orders it has not handed over", () => {
    const paid = fixtureStream(feature, groupId, [...paying(), checkoutOpened, held, bill] as Parameters<typeof fixtureStream>[2]);
    expect(rebuild(onlineReceiptCounters, paid).get(outletId)).toEqual({ outletId, businessDate: '2026-12-08', last: 1, open: [draftId] });
    expect(rebuild(onlineReceiptCounters, stream).get(outletId)).toEqual({ outletId, businessDate: '2026-12-08', last: 1, open: [] });
  });
});
