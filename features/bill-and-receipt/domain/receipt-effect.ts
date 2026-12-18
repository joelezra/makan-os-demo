import { z } from 'zod';
import { defineOneTimeValue, defineStationEffect, type EffectSettles, type EventOf } from '@makan/contracts';
import { cloudLink } from '../../../seams/cloud-link/port/index.ts';
import { printer } from '../../../seams/printer/port/index.ts';
import { offerRewardsAtKiosk, programmeNow } from '../../crm/domain/index.ts';
import { cashbackLink } from '../../crm/domain/values.ts';
import { SenAmount } from '../../menu-catalogue/domain/index.ts';
import { hosts } from '../../organisation/domain/index.ts';
import { linkHostOf } from '../../organisation/domain/values.ts';
import { RecordReceiptNotPrinted, RecordReceiptPrinted } from './receipt-commands.ts';
import { receiptDocument } from './receipt-document.ts';
import { ReceiptReprintAsked } from './receipt-events.ts';
import { DEFAULT_RECEIPT_PRINTING, type ReceiptNotPrintedWhy } from './receipt.values.ts';
import { issuedReceipts, receiptPrinting } from './receipt-projections.ts';
import { BillIssued } from './tender-events.ts';
import { tenderAttempts } from './tender-projections.ts';

type Asked = EventOf<typeof ReceiptReprintAsked> | EventOf<typeof BillIssued>;
type Settles = EffectSettles<typeof RecordReceiptPrinted | typeof RecordReceiptNotPrinted>;

/** How long the kiosk keeps trying a printer with no paper or no link before it records the receipt not printed: staff reprint it then. */
export const RECEIPT_GIVE_UP_MS = 2 * 60 * 1000;

/** How long the first print waits for the bill's cashback before it prints without the QR: a sale never waits on the cloud longer. */
export const CASHBACK_TO_COLLECT_WAIT_MS = 3_000;

/**
 * A paid bill's cashback to collect, as the cloud's CRM offered it: the link
 * the QR holds (the member page with the bill's single-use code after `#`),
 * what the lowest tier earns, whether higher tiers earn more and the hours it
 * can be collected in. Kept in the kiosk's memory only, by bill, for the first
 * receipt and the paid screen: the code never reaches an event, a row or a log.
 */
export const cashbackToCollect = defineOneTimeValue({
  name: 'cashback to collect',
  intent: "A paid bill's cashback to collect: the QR's link with the bill's single-use code, for its first receipt and its paid screen, and never written down.",
  value: z.object({ link: z.url(), promisedSen: SenAmount, higherEarnMore: z.boolean(), collectHours: z.number().int().positive() }),
  keepMs: 2 * 60 * 1000,
});

const asked = (event: Asked) => (event.kind === 'bill issued' ? { billId: event.payload.billId, receiptNumber: event.payload.receipt.number, copy: false } : { billId: event.payload.billId, receiptNumber: event.payload.receiptNumber, copy: true });

const notPrinted = (event: Asked, why: ReceiptNotPrintedWhy): Settles => {
  const { billId, receiptNumber, copy } = asked(event);
  return [{ kind: RecordReceiptNotPrinted.kind, body: { billId, receiptNumber, copy, why }, key: event.eventId }];
};

/**
 * The receipt effect: a paid bill (`bill issued`) prints its first receipt,
 * unless the outlet prints only when staff ask (`set receipt printing`), and
 * a staff reprint (`receipt reprint asked`) prints a copy marked COPY; each
 * from what the bill was issued with, and each recorded printed or not. The
 * first print waits up to CASHBACK_TO_COLLECT_WAIT_MS for the bill's cashback
 * (`look up cashback to collect`) and carries its QR when one comes; a copy
 * never does. It calls only the printer, so it prints with the card terminal
 * or the cloud down. Paper out or no printer holds the queue and retries; after 2 minutes
 * it records the receipt not printed and moves on. A bill this station holds
 * no receipt of records nothing: its `cannot build` is refused `unknown bill`
 * for the same missing receipt.
 */
export const printReceipt = defineStationEffect({
  name: 'print a receipt',
  intent: "Print a paid bill's receipt, with the cashback QR when it earns some, unless the outlet prints only when staff ask, and a copy marked COPY when a staff member asks for one; record whether it came out.",
  on: [ReceiptReprintAsked, BillIssued],
  seam: printer,
  kinds: ['unattended'],
  issues: [RecordReceiptPrinted, RecordReceiptNotPrinted],
  reads: [issuedReceipts, tenderAttempts, receiptPrinting],
  takes: [cashbackToCollect],
  delivery: 'at least once',
  timeoutMs: 8_000,
  giveUpAfterMs: RECEIPT_GIVE_UP_MS,
  async run(event: Asked, adapter, at) {
    const { billId, receiptNumber, copy } = asked(event);
    if (!copy && ((await at.rows(receiptPrinting)).get(at.context.outletId)?.printing ?? DEFAULT_RECEIPT_PRINTING) === 'when staff ask') return { settled: [] };
    const issued = (await at.rows(issuedReceipts)).get(billId);
    if (issued === undefined) return { settled: notPrinted(event, 'cannot build') };
    const rail = issued.bill.tenders.rail;
    const payer = rail === null ? null : ((await at.rows(tenderAttempts)).get(rail.attemptId)?.payer ?? null);
    const collect = copy || at.siteOrigin === null ? null : await at.take(cashbackToCollect, billId, CASHBACK_TO_COLLECT_WAIT_MS);
    const document = receiptDocument({ bill: issued.bill, snapshot: issued.snapshot, payer, copy, possibleDuplicate: at.afterCrash, trading: at.context.trading.mode, collect });
    const outcome = await adapter.print(document, event.eventId);
    switch (outcome) {
      case 'printed':
      case 'paper low':
        return { settled: [{ kind: RecordReceiptPrinted.kind, body: { billId, receiptNumber, copy, paperLow: outcome === 'paper low' }, key: event.eventId }] };
      case 'paper out':
      case 'offline':
        return { retry: outcome };
    }
  },
  fallback: (event: Asked, lastRetry) => notPrinted(event, lastRetry === 'paper out' || lastRetry === 'offline' ? lastRetry : 'gave up'),
  refused: () => [],
});

type Issued = EventOf<typeof BillIssued>;

/**
 * The paid bill's cashback (journey crm.cashback-claim): once a bill is
 * issued, the kiosk asks the cloud's CRM to offer it, on the money the rail
 * paid, by the programme revision the cloud answers now (`unknown` when it
 * does not), under a command id of the bill's own, so a second ask replays and
 * mints no second code. The answer's link (the group's join page, on its own
 * host when it holds one, with the code after `#`) is kept in memory only
 * (`cashback to collect`), for the first receipt and the paid screen: nothing
 * records it. An ask with no answer says none at once, so the receipt never
 * waits on a cloud that is down, and is asked again for a few seconds: a late
 * answer reaches the paid screen still up. A replay with no code (the first
 * answer was lost) is none: no second code is ever asked for.
 * None without asking when the kiosk has no public site or the rail paid
 * nothing (an RM 0.00 bill, or one paid by cashback alone).
 */
export const lookUpCashbackToCollect = defineStationEffect({
  name: 'look up cashback to collect',
  intent: "Ask the cloud's CRM for a paid bill's cashback and keep its QR link in memory, for the first receipt and the paid screen.",
  on: [BillIssued],
  seam: cloudLink,
  kinds: ['unattended'],
  issues: [],
  reads: [hosts],
  gives: [cashbackToCollect],
  delivery: 'at least once',
  timeoutMs: 9_000,
  giveUpAfterMs: 10_000,
  async run(event: Issued, link, at) {
    const { billId, receipt, tenders } = event.payload;
    const paidSen = tenders.rail?.amount ?? 0;
    const pages = at.siteOrigin;
    if (pages === null || paidSen <= 0) {
      at.give(cashbackToCollect, billId, null);
      return { settled: [] };
    }
    const quoted = (await programmeNow((request) => link.show(request))) ?? 'unknown';
    const answer = await offerRewardsAtKiosk((request) => link.command(request), { billId, receiptNumber: receipt.number, paidSen }, quoted);
    if (answer.outcome === 'failed') {
      at.give(cashbackToCollect, billId, null);
      return { retry: 'no answer from the cloud' };
    }
    if (answer.outcome === 'none') {
      at.give(cashbackToCollect, billId, null);
      return { settled: [] };
    }
    const host = linkHostOf((await at.rows(hosts)).values());
    const { code, promisedSen, higherEarnMore, collectHours } = answer;
    at.give(cashbackToCollect, billId, { link: cashbackLink({ ...pages, host }, code), promisedSen, higherEarnMore, collectHours });
    return { settled: [] };
  },
  fallback: () => [],
  refused: () => [],
});
