import { describe, expect, it } from 'vitest';
import type { StationContext } from '@makan/contracts';
import type { CloudCommand, CloudCommandResult, CloudLinkAdapter } from '../../../../seams/cloud-link/port/index.ts';
import { RedeemCardAtPayment, RedeemVoucherAtPayment, giveBackAtKiosk, redeemAtKiosk, redeemAtPaymentCommandId, type CloudCommandRun, type KioskHeld, type KioskRelease } from '../../../crm/domain/index.ts';
import { voucherAnswerKey } from '../commands.ts';
import { giveBackVoucher, redeemVoucher } from '../tell-crm.ts';

/**
 * What the kiosk tells CRM by itself (kiosk-vouchers.md sections 4 and 5):
 * the station effects that give a held voucher or card back and redeem the
 * one a bill used, each over the cloud link (a give-back under the trigger
 * event's id, a redeem under CRM's redeemAtPaymentCommandId),
 * and record CRM's answer keyed by voucherAnswerKey. Ids are test data.
 */
const draftId = '0192a1b2-0000-7000-8000-00000000d0a1';
const eventId = '0192a1b2-0000-7000-8000-0000000e0001';
const voucherId = '0192a1b2-0000-7000-8000-0000000a0c10';
const offer = { offerId: '0192a1b2-0000-7000-8000-0000000a0f10', revision: 1 };
const card = { printRunId: '0192a1b2-0000-7000-8000-0000000c0001', serial: 42 };

function link(answer: CloudCommandResult) {
  const sent: CloudCommand[] = [];
  const adapter = { command: (request: CloudCommand) => (sent.push(request), Promise.resolve(answer)) } as unknown as CloudLinkAdapter;
  return { sent, adapter };
}

const heldOn = (discount: object | null) => ({ context: {} as StationContext, afterCrash: false, sent: () => undefined, rows: () => Promise.resolve(new Map([[draftId, { discount }]])) }) as never;
const ended = (reason: string) => ({ eventId, kind: 'draft ended', payload: { draftId, reason } }) as never;
const voucherOff = (reason: string) => ({ eventId, kind: 'voucher removed', payload: { draftId, voucherId, reason, subtotal: 3402 } }) as never;
const cardOff = { eventId, kind: 'card removed', payload: { draftId, ...card, reason: 'diner removed', subtotal: 3402 } } as never;
const issued = (discounts: object[]) => ({ eventId, kind: 'bill issued', payload: { draftId, receipt: { number: 'U2-20261118-0001' }, discounts } }) as never;

/** The request CRM's own kiosk call makes of `held`: what the effect must send, in CRM's words. */
async function crmRequest(call: (run: CloudCommandRun) => Promise<unknown>): Promise<CloudCommand> {
  const sent: CloudCommand[] = [];
  await call((request) => (sent.push(request), Promise.resolve({ outcome: 'accepted', events: [] })));
  if (sent[0] === undefined) throw new Error('the CRM call sent nothing');
  return sent[0];
}
const givenBack = (held: KioskRelease) => crmRequest((run) => giveBackAtKiosk(run, draftId, held, eventId));
const redeemed = (held: KioskHeld, discountSen: number) => crmRequest((run) => redeemAtKiosk(run, draftId, held, { receiptNumber: 'U2-20261118-0001', discountSen }));

const accepted: CloudCommandResult = { outcome: 'accepted', events: [] };
const told = (answer: object, discount: object = { kind: 'voucher', voucherId }) => {
  const record = { kind: 'given back', discount, answer };
  return [{ kind: 'record voucher answer', body: { draftId, told: record }, key: voucherAnswerKey(draftId, record as never) }];
};

describe('the kiosk gives a held voucher or card back to CRM', () => {
  it('an order ended unpaid gives back the voucher it held, with the reason, under the event id', async () => {
    const { sent, adapter } = link(accepted);
    const answer = await giveBackVoucher.run(ended('started over'), adapter, heldOn({ kind: 'voucher', voucher: { voucherId } }));
    expect(sent).toEqual([await givenBack({ kind: 'voucher', voucherId, reason: 'started over' })]);
    expect(answer).toEqual({ settled: told({ outcome: 'accepted' }) });
  });

  it('an idle order gives back the cash voucher card it held, by print run and serial', async () => {
    const { sent, adapter } = link(accepted);
    await giveBackVoucher.run(ended('idle'), adapter, heldOn({ kind: 'card', card: { ...card, serialText: 'KM-CV-0042' } }));
    expect(sent).toEqual([await givenBack({ kind: 'card', card, reason: 'idle' })]);
  });

  it('an order ended with nothing on it tells CRM nothing', async () => {
    const { sent, adapter } = link(accepted);
    expect(await giveBackVoucher.run(ended('idle'), adapter, heldOn(null))).toEqual({ settled: [] });
    expect(sent).toEqual([]);
  });

  it('a bill issued without using the held voucher or card gives it back as `not used on the bill`; one that used it gives nothing back', async () => {
    const { sent, adapter } = link(accepted);
    expect(await giveBackVoucher.run(issued([]), adapter, heldOn({ kind: 'voucher', voucher: { voucherId } }))).toEqual({ settled: told({ outcome: 'accepted' }) });
    await giveBackVoucher.run(issued([]), adapter, heldOn({ kind: 'card', card: { ...card, serialText: 'KM-CV-0042' } }));
    expect(await giveBackVoucher.run(issued([{ discountId: voucherId, source: { kind: 'voucher', voucherId, offer }, amount: 700 }]), adapter, heldOn({ kind: 'voucher', voucher: { voucherId } }))).toEqual({ settled: [] });
    expect(await giveBackVoucher.run(issued([]), adapter, heldOn(null))).toEqual({ settled: [] });
    expect(sent).toEqual([await givenBack({ kind: 'voucher', voucherId, reason: 'not used on the bill' }), await givenBack({ kind: 'card', card, reason: 'not used on the bill' })]);
  });

  it("a voucher or card the diner took off goes back as `removed`; the kiosk's own reasons CRM shares go as they are", async () => {
    const { sent, adapter } = link(accepted);
    await giveBackVoucher.run(voucherOff('diner removed'), adapter, heldOn(null));
    await giveBackVoucher.run(voucherOff('order type changed'), adapter, heldOn(null));
    await giveBackVoucher.run(cardOff, adapter, heldOn(null));
    expect(sent.map((request) => (request.body as { reason: string }).reason)).toEqual(['removed', 'order type changed', 'removed']);
  });

  it("no answer tries again; CRM's refusal is recorded in its own words", async () => {
    expect(await giveBackVoucher.run(voucherOff('diner removed'), link({ outcome: 'failed', cause: 'offline' }).adapter, heldOn(null))).toEqual({ retry: 'no answer from the cloud' });
    expect(await giveBackVoucher.run(voucherOff('diner removed'), link({ outcome: 'refused', refusal: 'not at an unattended station' }).adapter, heldOn(null))).toEqual({ settled: told({ outcome: 'refused', refusal: 'not at an unattended station' }) });
  });

  it('given up after a day, it records no answer for what came off; an ended order or an issued bill names nothing to record', () => {
    if (giveBackVoucher.delivery !== 'at least once') throw new Error('the give-back is at least once');
    expect(giveBackVoucher.giveUpAfterMs).toBe(24 * 60 * 60 * 1000);
    expect(giveBackVoucher.fallback(issued([]), null)).toEqual([]);
    expect(giveBackVoucher.fallback(cardOff, 'no answer from the cloud')).toEqual(told({ outcome: 'no answer' }, { kind: 'card', ...card }));
    expect(giveBackVoucher.fallback(ended('idle'), null)).toEqual([]);
  });
});

describe('the kiosk redeems the voucher or card an issued bill used', () => {
  const voucherSource = { kind: 'voucher', voucherId, offer };

  it('names the receipt and what the voucher took off, and records the answer keyed by the bill', async () => {
    const { sent, adapter } = link(accepted);
    const answer = await redeemVoucher.run(issued([{ discountId: voucherId, source: voucherSource, amount: 700 }]), adapter, heldOn(null));
    expect(sent).toEqual([await redeemed({ kind: 'voucher', voucherId }, 700)]);
    const record = { kind: 'redeemed', discount: voucherSource, receiptNumber: 'U2-20261118-0001', discountSen: 700, answer: { outcome: 'accepted' } };
    expect(answer).toEqual({ settled: [{ kind: 'record voucher answer', body: { draftId, told: record }, key: voucherAnswerKey(draftId, record as never) }] });
  });

  it('a card by print run and serial; a bill with no discount tells CRM nothing', async () => {
    const { sent, adapter } = link(accepted);
    await redeemVoucher.run(issued([{ discountId: voucherId, source: { kind: 'card', ...card, serialText: 'KM-CV-0042' }, amount: 1000 }]), adapter, heldOn(null));
    expect(await redeemVoucher.run(issued([]), adapter, heldOn(null))).toEqual({ settled: [] });
    expect(sent).toEqual([await redeemed({ kind: 'card', card }, 1000)]);
  });

  it("sends a bill's single voucher or card under CRM's redeem id for its kind, draft and receipt, never the event's id", async () => {
    const { sent, adapter } = link(accepted);
    await redeemVoucher.run(issued([{ discountId: voucherId, source: voucherSource, amount: 700 }]), adapter, heldOn(null));
    await redeemVoucher.run(issued([{ discountId: voucherId, source: { kind: 'card', ...card, serialText: 'KM-CV-0042' }, amount: 1000 }]), adapter, heldOn(null));
    expect(sent.map((request) => request.commandId)).toEqual([redeemAtPaymentCommandId(RedeemVoucherAtPayment.kind, draftId, 'U2-20261118-0001'), redeemAtPaymentCommandId(RedeemCardAtPayment.kind, draftId, 'U2-20261118-0001')]);
    expect(sent.map((request) => request.commandId)).not.toContain(eventId);
  });

  it('never gives up: no answer tries again, however late', async () => {
    if (redeemVoucher.delivery !== 'at least once') throw new Error('the redeem is at least once');
    expect(redeemVoucher.giveUpAfterMs).toBe(Number.POSITIVE_INFINITY);
    expect(await redeemVoucher.run(issued([{ discountId: voucherId, source: voucherSource, amount: 700 }]), link({ outcome: 'failed', cause: 'offline' }).adapter, heldOn(null))).toEqual({ retry: 'no answer from the cloud' });
  });
});
