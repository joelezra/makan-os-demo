import { defineStationEffect, type EffectSettles, type EventOf } from '@makan/contracts';
import { cloudLink } from '../../../seams/cloud-link/port/index.ts';
import { giveBackAtKiosk, redeemAtKiosk, type CardReleaseReason, type KioskAnswer, type KioskRelease, type VoucherReleaseReason } from '../../crm/domain/index.ts';
import { CrmRefusal, RecordVoucherAnswer, voucherAnswerKey, type CrmTold, type DiscountRemovalReason } from './commands.ts';
import { CardRemoved, DraftEnded, VoucherRemoved } from './events.ts';
import { drafts } from './projections.ts';
import { BillIssued } from './tender-events.ts';

/**
 * What the kiosk tells CRM about the voucher or card its draft held
 * (fnb-pos docs/spec/kiosk-vouchers.md sections 4 and 5), each through the
 * cloud link, by itself, after the append that made it owed: the order ended
 * unpaid, the discount came off it, or the bill was issued without using it,
 * so CRM gives it back; the bill was issued using it, so CRM redeems it. CRM takes a resend of either as the first, so
 * both run at least once, and each records CRM's answer under a command id
 * derived from voucherAnswerKey: the same thing told twice records once.
 */
const VOUCHER_RUNTIME = { kind: 'system', process: 'voucher runtime' } as const;

/**
 * How long the kiosk keeps asking CRM to give a hold back: a day. A quiet hold
 * lapses within CRM's hold window (VOUCHER_HOLD_SECONDS_BOUNDS, an hour at
 * most), but one a paying keep pinned stands until its business day ends, so
 * the kiosk asks for as long as that can be.
 */
const GIVE_BACK_FOR_MS = 24 * 60 * 60 * 1000;

/** A cloud call's answer as `record voucher answer` takes it: CRM's refusal as lower-case words only. */
function answerOf(answer: Exclude<KioskAnswer, { outcome: 'no answer' }>) {
  if (answer.outcome === 'accepted') return { outcome: 'accepted' as const };
  const words = answer.refusal.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/ +/g, ' ').trim().slice(0, 60);
  return { outcome: 'refused' as const, refusal: CrmRefusal.parse(words === '' ? 'refused' : words) };
}

type GiveBackTold = Extract<CrmTold, { kind: 'given back' }>;
const recordGiveBack = (draftId: string, discount: GiveBackTold['discount'], answer: GiveBackTold['answer']): EffectSettles<typeof RecordVoucherAnswer> => {
  const told = { kind: 'given back' as const, discount, answer };
  return [{ kind: RecordVoucherAnswer.kind, body: { draftId, told }, key: voucherAnswerKey(draftId, told) }];
};

/** CRM's reason for a discount the diner took off: `removed`, or bill-and-receipt's own, which CRM's voucher reasons share. A card has only `removed`. */
const voucherReason = (reason: DiscountRemovalReason) => (reason === 'diner removed' ? 'removed' : reason);

type GiveBackOn = EventOf<typeof DraftEnded> | EventOf<typeof VoucherRemoved> | EventOf<typeof CardRemoved> | EventOf<typeof BillIssued>;

/**
 * Give back a voucher or card an order let go (kiosk-vouchers section 4,
 * Joel 2026-11-29: Start over and idle free a member's voucher and a cash
 * voucher card alike): the diner took it off, the order ended unpaid with it
 * on, or the order was paid and its bill took nothing off with it (a minimum
 * not reached), so the member can use it again that day. Nothing heard for a
 * day, CRM's hold has ended by itself, and the kiosk records that it got no
 * answer.
 */
export const giveBackVoucher = defineStationEffect({
  name: 'give back a voucher',
  intent: 'Tell CRM that a voucher or card held for an order is free again, once the diner takes it off, the order ends unpaid, or the bill is issued without using it, and record what CRM answered.',
  on: [DraftEnded, VoucherRemoved, CardRemoved, BillIssued],
  seam: cloudLink,
  kinds: ['unattended'],
  issues: [RecordVoucherAnswer],
  actor: VOUCHER_RUNTIME,
  reads: [drafts],
  delivery: 'at least once',
  settlesBy: 'key',
  timeoutMs: 10_000,
  giveUpAfterMs: GIVE_BACK_FOR_MS,
  async run(event: GiveBackOn, link, at) {
    const { draftId } = event.payload;
    const release = await releaseOf(event, at);
    if (release === null) return { settled: [] };
    const answer = await giveBackAtKiosk((request) => link.command(request), draftId, release, event.eventId);
    if (answer.outcome === 'no answer') return { retry: 'no answer from the cloud' };
    return { settled: recordGiveBack(draftId, namedOf(release), answerOf(answer)) };
  },
  fallback: (event: GiveBackOn) => {
    const named = namedFromEvent(event);
    return named === null ? [] : recordGiveBack(event.payload.draftId, named, { outcome: 'no answer' });
  },
  refused: () => [],
});

/** What the order let go, in CRM's words: what came off, or what the ended order still held and its bill did not use; null when it held nothing, or its bill used it (redeemVoucher tells CRM). */
async function releaseOf(event: GiveBackOn, at: { rows: (projection: typeof drafts) => Promise<ReadonlyMap<string, NonNullable<ReturnType<typeof drafts.apply>>>> }): Promise<KioskRelease | null> {
  switch (event.kind) {
    case 'voucher removed':
      return { kind: 'voucher', voucherId: event.payload.voucherId, reason: voucherReason(event.payload.reason) };
    case 'card removed':
      return { kind: 'card', card: { printRunId: event.payload.printRunId, serial: event.payload.serial }, reason: 'removed' };
    case 'draft ended':
      return heldRelease(await at.rows(drafts), event.payload.draftId, event.payload.reason);
    case 'bill issued':
      return event.payload.discounts.length > 0 ? null : heldRelease(await at.rows(drafts), event.payload.draftId, 'not used on the bill');
  }
}

function heldRelease(rows: ReadonlyMap<string, NonNullable<ReturnType<typeof drafts.apply>>>, draftId: string, reason: VoucherReleaseReason & CardReleaseReason): KioskRelease | null {
  const held = rows.get(draftId)?.discount ?? null;
  if (held === null) return null;
  return held.kind === 'voucher' ? { kind: 'voucher', voucherId: held.voucher.voucherId, reason } : { kind: 'card', card: { printRunId: held.card.printRunId, serial: held.card.serial }, reason };
}

const namedOf = (release: KioskRelease): GiveBackTold['discount'] => (release.kind === 'voucher' ? { kind: 'voucher', voucherId: release.voucherId as never } : { kind: 'card', printRunId: release.card.printRunId as never, serial: release.card.serial });

/** What the event itself names, for the record after no answer: an ended order or an issued bill names none, so it records nothing (the hold ended by itself). */
const namedFromEvent = (event: GiveBackOn): GiveBackTold['discount'] | null => {
  if (event.kind === 'voucher removed') return { kind: 'voucher', voucherId: event.payload.voucherId };
  if (event.kind === 'card removed') return { kind: 'card', printRunId: event.payload.printRunId, serial: event.payload.serial };
  return null;
};

type Issued = EventOf<typeof BillIssued>;

/**
 * Redeem the voucher or card an issued bill used (kiosk-vouchers section 5):
 * the diner was given the discount, so CRM is told, however late. It never
 * gives up: with no link it asks again on its backoff, across restarts and
 * days, as the sales upload does, since CRM takes a repeat as the first. It
 * sends under CRM's redeemAtPaymentCommandId for the kind, draft and receipt,
 * the id the cloud's backstop redeems the same bill under, so whichever
 * arrives second is a replay. A bill with no discount tells CRM nothing.
 */
export const redeemVoucher = defineStationEffect({
  name: 'redeem a voucher',
  intent: "Tell CRM that an issued bill used the order's voucher or card, naming the receipt and what it took off, until CRM answers, and record what CRM answered.",
  on: [BillIssued],
  seam: cloudLink,
  kinds: ['unattended'],
  issues: [RecordVoucherAnswer],
  actor: VOUCHER_RUNTIME,
  delivery: 'at least once',
  settlesBy: 'key',
  timeoutMs: 10_000,
  giveUpAfterMs: Number.POSITIVE_INFINITY,
  async run(event: Issued, link) {
    const { draftId, receipt, discounts } = event.payload;
    const [used] = discounts;
    if (used === undefined) return { settled: [] };
    const { source } = used;
    const held = source.kind === 'voucher' ? { kind: 'voucher' as const, voucherId: source.voucherId } : { kind: 'card' as const, card: { printRunId: source.printRunId, serial: source.serial } };
    const bill = { receiptNumber: receipt.number, discountSen: used.amount };
    const answer = await redeemAtKiosk((request) => link.command(request), draftId, held, bill);
    if (answer.outcome === 'no answer') return { retry: 'no answer from the cloud' };
    const told = { kind: 'redeemed' as const, discount: source, ...bill, answer: answerOf(answer) };
    return { settled: [{ kind: RecordVoucherAnswer.kind, body: { draftId, told }, key: voucherAnswerKey(draftId, told) }] };
  },
  // Only a bill it cannot make a call of (a defect) lands here: there is no answer to record.
  fallback: () => [],
  refused: () => [],
});
