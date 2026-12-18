import { describe, expect, it } from 'vitest';
import { deriveCommandId } from '@makan/contracts';
import { feature, giveBackAtKiosk, holdAtKiosk, keepAtKiosk, redeemAtKiosk, redeemAtPaymentCommandId, vouchersAtKiosk, type CloudCommandRun, type CloudShowRun } from '../index.ts';

/**
 * A member's voucher and a cash voucher card at the kiosk (fnb-pos
 * docs/spec/kiosk-vouchers.md section 4): what the kiosk sends CRM through
 * its cloud link, and how it reads the answers. Ids are test data.
 */
const commandId = '0192a1b2-0000-7000-8000-00000000c0de';
const draftId = '0192a1b2-0000-7000-8000-00000000d001';
const voucherId = '0192a1b2-0000-7000-8000-00000000e001';
const card = { printRunId: '0192a1b2-0000-7000-8000-00000000f001', serial: 42 };
const terms = { offer: { offerId: '0192a1b2-0000-7000-8000-00000000f010', revision: 1 }, name: 'Opening voucher', benefit: { kind: 'free grams', grams: 100 }, faceSen: null, minSpendSen: null, minSpendGrams: null, foodOnly: true, orderTypes: ['dine in', 'takeaway'] };

function asked(answer: Awaited<ReturnType<CloudCommandRun>>) {
  const sent: Parameters<CloudCommandRun>[0][] = [];
  const run: CloudCommandRun = (request) => (sent.push(request), Promise.resolve(answer));
  return { sent, run };
}

describe('a voucher at the kiosk, as CRM is told', () => {
  it("gives a voucher back by its id and a card back by its print run and serial, with CRM's reason, under the kiosk's command id", async () => {
    const { sent, run } = asked({ outcome: 'accepted', events: [] });
    expect(await giveBackAtKiosk(run, draftId, { kind: 'voucher', voucherId, reason: 'started over' }, commandId)).toEqual({ outcome: 'accepted' });
    await giveBackAtKiosk(run, draftId, { kind: 'card', card, reason: 'removed' }, commandId);
    expect(sent).toEqual([
      { feature: feature.name, kind: 'give voucher back', body: { voucherId, draftId, reason: 'started over' }, commandId },
      { feature: feature.name, kind: 'give card back', body: { card, draftId, reason: 'removed' }, commandId },
    ]);
  });

  it("redeems what the bill used, naming the receipt and what it took off, under CRM's own id for the kind, draft and receipt", async () => {
    const { sent, run } = asked({ outcome: 'refused', refusal: 'used' });
    const bill = { receiptNumber: 'U2-20261118-0001', discountSen: 700 };
    expect(await redeemAtKiosk(run, draftId, { kind: 'voucher', voucherId }, bill)).toEqual({ outcome: 'refused', refusal: 'used' });
    await redeemAtKiosk(run, draftId, { kind: 'card', card }, bill);
    expect(sent.map((request) => [request.kind, request.body, request.commandId])).toEqual([
      ['redeem voucher at payment', { voucherId, draftId, ...bill }, redeemAtPaymentCommandId('redeem voucher at payment', draftId, bill.receiptNumber)],
      ['redeem card at payment', { card, draftId, ...bill }, redeemAtPaymentCommandId('redeem card at payment', draftId, bill.receiptNumber)],
    ]);
  });

  it('the redeem id is derived from the kind, the draft and the receipt only, the one the cloud backstop sends under too', () => {
    expect(redeemAtPaymentCommandId('redeem voucher at payment', draftId, 'U2-20261118-0001')).toBe(deriveCommandId('redeem voucher at payment', `${draftId}\nU2-20261118-0001`));
    expect(redeemAtPaymentCommandId('redeem voucher at payment', draftId, 'U2-20261118-0001')).not.toBe(redeemAtPaymentCommandId('redeem card at payment', draftId, 'U2-20261118-0001'));
    expect(redeemAtPaymentCommandId('redeem voucher at payment', draftId, 'U2-20261118-0001')).not.toBe(redeemAtPaymentCommandId('redeem voucher at payment', draftId, 'U2-20261118-0002'));
  });

  it('no answer from the cloud is no answer, never a refusal', async () => {
    const { run } = asked({ outcome: 'failed', cause: 'no answer in 4000 ms' });
    expect(await giveBackAtKiosk(run, draftId, { kind: 'voucher', voucherId, reason: 'idle' }, commandId)).toEqual({ outcome: 'no answer' });
    expect(await keepAtKiosk(run, draftId, false, commandId)).toBe('no answer');
    expect(await holdAtKiosk(run, { voucherId, draftId, identificationId: commandId, orderType: 'dine in' }, commandId)).toEqual({ outcome: 'no answer' });
  });

  it("a hold reads back the terms CRM fixed; a resend the draft already holds has none to read", async () => {
    const payload = { voucherId, memberId: '0192a1b2-0000-7000-8000-00000000a001', draftId, stationId: 'u1', identificationId: commandId, orderType: 'dine in', terms, holdSeconds: 330 };
    const { run } = asked({ outcome: 'accepted', events: [{ kind: 'voucher held', kindVersion: 1, payload }] as never });
    expect(await holdAtKiosk(run, { voucherId, draftId, identificationId: commandId, orderType: 'dine in' }, commandId)).toEqual({ outcome: 'held', terms: { voucherId, ...terms } });
    expect(await holdAtKiosk(asked({ outcome: 'accepted', events: [] }).run, { voucherId, draftId, identificationId: commandId, orderType: 'dine in' }, commandId)).toEqual({ outcome: 'held', terms: null });
  });

  it('a keep CRM refuses means the draft holds nothing now', async () => {
    expect(await keepAtKiosk(asked({ outcome: 'refused', refusal: 'hold lapsed' }).run, draftId, true, commandId)).toBe('gone');
    expect(await keepAtKiosk(asked({ outcome: 'accepted', events: [] }).run, draftId, true, commandId)).toBe('kept');
  });

  it("lists the scanned member's vouchers by the scan, telling apart one another order holds", async () => {
    const otherDraft = '0192a1b2-0000-7000-8000-00000000d002';
    const entry = (id: string, hold: { draftId: string; stationId: string } | null) => ({ voucherId: id, offer: terms.offer, name: 'Opening voucher', terms: { benefit: terms.benefit, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in'] }, validFrom: null, expiresAt: null, hold });
    const queries: Parameters<CloudShowRun>[0][] = [];
    const second = '0192a1b2-0000-7000-8000-00000000e002';
    const show: CloudShowRun = (request) => (queries.push(request), Promise.resolve({ outcome: 'rows', rows: [{ memberId: '0192a1b2-0000-7000-8000-00000000a001', stationId: 'u1', identificationId: commandId, draftId, vouchers: [entry(voucherId, { draftId, stationId: 'u1' }), entry(second, { draftId: otherDraft, stationId: 'u2' })] }] }));
    const listed = await vouchersAtKiosk(show, commandId, draftId);
    expect(queries).toEqual([{ feature: feature.name, projection: 'member-vouchers', query: { identificationId: commandId } }]);
    expect(listed).toEqual([
      { terms: { voucherId, offer: terms.offer, name: 'Opening voucher', benefit: terms.benefit, faceSen: null, minSpendSen: null, minSpendGrams: null, foodOnly: true, orderTypes: ['dine in'] }, heldElsewhere: false },
      expect.objectContaining({ heldElsewhere: true }),
    ]);
    expect(await vouchersAtKiosk(() => Promise.resolve({ outcome: 'failed', cause: 'offline' }), commandId, draftId)).toBe('no answer');
    expect(await vouchersAtKiosk(() => Promise.resolve({ outcome: 'rows', rows: [] }), commandId, draftId)).toEqual([]);
  });
});
