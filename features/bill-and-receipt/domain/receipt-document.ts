import type { z } from 'zod';
import type { EventOf, TaxIdentitySnapshot, TradingMode } from '@makan/contracts';
import type { PrintDocument, PrintLine } from '../../../seams/printer/port/index.ts';
import type { Payer as PayerSchema } from './tender-commands.ts';
import type { BillIssued } from './tender-events.ts';
import { STATED_PER_GRAMS, statedTariff } from './values.ts';

type Bill = EventOf<typeof BillIssued>['payload'];
type Payer = z.infer<typeof PayerSchema>;

/** What a receipt prints from: the bill as issued, the tax identity it was issued under, who paid it (card type and last 4, or the wallet), and which print this is. */
export interface ReceiptPrint {
  readonly bill: Bill;
  /** The legal entity's name, SSM number, TIN and SST number as the bill's envelope holds them: never the legal entity's details as they stand now. */
  readonly snapshot: TaxIdentitySnapshot;
  /** The approval's payer; null for a bill no rail paid (cashback only, or RM 0.00). */
  readonly payer: Payer | null;
  /** A staff reprint: marked COPY. */
  readonly copy: boolean;
  /**
   * The station stopped mid-print and this is the retry: the first may have
   * come out. Station effects deliver at least once (contracts kit
   * station-effect.ts, Delivery): an event started and not settled when the
   * station stopped runs again at boot with `afterCrash`, and a printer that
   * cannot dedupe may print a second copy, so the document says so.
   */
  readonly possibleDuplicate: boolean;
  readonly trading: TradingMode;
  /** The first print only: the bill's cashback to collect, its QR opening the member page with the bill's single-use code; null on a copy or a bill with none. */
  readonly collect?: CashbackToCollect | null;
}

/** A bill's cashback as the first receipt prints it: the link the QR holds, what the lowest tier earns (0 when only a higher tier earns), whether higher tiers earn more, and the hours it can be collected in. */
export interface CashbackToCollect {
  readonly link: string;
  readonly promisedSen: number;
  readonly higherEarnMore: boolean;
  readonly collectHours: number;
}

/** Sen as `RM12.34` (or `-RM0.02`), by integer math: no float, no locale. */
export function ringgit(sen: number): string {
  const size = Math.abs(sen);
  return `${sen < 0 ? '-' : ''}RM${String(Math.floor(size / 100))}.${String(size % 100).padStart(2, '0')}`;
}

const text = (words: string, size: 'normal' | 'large' | 'huge' = 'normal'): PrintLine => ({ kind: 'text', text: words, size });
const pair = (left: string, right: string): PrintLine => ({ kind: 'pair', left, right });
const RULE: PrintLine = { kind: 'rule' };

function lineOf(line: Bill['lines'][number]): PrintLine[] {
  const { quantity } = line;
  if (quantity.kind === 'count') return [pair(`${line.name} x${String(quantity.count)}`, ringgit(line.menuAmount))];
  return [pair(line.name, ringgit(line.menuAmount)), text(`${String(quantity.netGrams)} g at ${ringgit(statedTariff(quantity.senPer100g))}/${String(STATED_PER_GRAMS)}g`)];
}

/** How the bill was paid: the card by its type and last 4 only (never more, T17), the wallet by its name, and any cashback. */
function paidBy(bill: Bill, payer: Payer | null): PrintLine[] {
  const { cashback, rail } = bill.tenders;
  const paid: PrintLine[] = [];
  if (cashback !== null) paid.push(pair('Cashback', ringgit(cashback.amount)));
  if (rail !== null) {
    const how = payer === null ? rail.paidBy : payer.kind === 'card' ? `${payer.schemeName} **** ${payer.last4}` : payer.walletName;
    paid.push(pair(how, ringgit(rail.amount)));
  }
  return paid;
}

function collectLines(collect: CashbackToCollect): PrintLine[] {
  const { link, promisedSen, higherEarnMore, collectHours } = collect;
  return [
    RULE,
    text(promisedSen > 0 ? `Earn ${ringgit(promisedSen)} cashback on this order` : 'Scan to collect your member rewards', 'large'),
    { kind: 'qr', data: link },
    text(`Scan with your phone camera, then sign up or log in within ${String(collectHours)} hours to add it.`),
    ...(promisedSen > 0 && higherEarnMore ? [text('Higher member tiers earn more.')] : []),
  ];
}

function issuerLines(snapshot: TaxIdentitySnapshot): PrintLine[] {
  const { legalEntityName, ssmNumber, oldSsmNumber, tin, sstRegistration } = snapshot;
  return [
    text(legalEntityName),
    pair('SSM No.', oldSsmNumber === null ? ssmNumber : `${ssmNumber} (${oldSsmNumber})`),
    pair('TIN', tin),
    ...(sstRegistration === null ? [] : [pair('SST No.', sstRegistration)]),
  ];
}

/**
 * A bill's receipt as the printer port takes it: the buzzer big on top, the
 * number the shop calls, who issued it as the bill's own copy holds it (the
 * legal entity's name, its SSM number with the older form beside it when held,
 * its TIN, and its SST number when registered on the bill's day), then the
 * receipt number as "Receipt no.", each line (a weighed one with its grams
 * and its tariff per 50 g under it, "486 g at RM3.50/50g", as the kiosk's bill
 * shows it), the discount, the totals with tax, and how it was paid. Those
 * are its only two numbers: no order number, no "Invoice no." and no clip
 * (Joel 2026-11-13, "two numbers, Receipt no."). A copy and the first print
 * differ by the COPY line, and the first print alone carries the cashback
 * QR when the bill earns some (journey crm.cashback-claim); the adapter adds "TEST - NOT A RECEIPT" on a
 * test outlet. Pure.
 */
export function receiptDocument({ bill, snapshot, payer, copy, possibleDuplicate, trading, collect = null }: ReceiptPrint): PrintDocument {
  const { totals, service, receipt } = bill;
  const lines: PrintLine[] = [
    text(`Buzzer ${String(service.buzzer)}`, 'huge'),
    ...(copy ? [text('COPY', 'large')] : []),
    ...(possibleDuplicate ? [text('POSSIBLE DUPLICATE', 'large')] : []),
    ...issuerLines(snapshot),
    pair('Receipt no.', receipt.number),
    pair('Date', receipt.businessDate),
    text(service.dining === 'dine in' ? 'Dine in' : 'Takeaway'),
    RULE,
    ...bill.lines.flatMap(lineOf),
    RULE,
    pair('Subtotal', ringgit(totals.menuAmount)),
    ...(totals.discounts > 0 ? [pair('Discount', ringgit(-totals.discounts))] : []),
    pair('Tax', ringgit(totals.tax)),
    ...(totals.rounding !== 0 ? [pair('Rounding', ringgit(totals.rounding))] : []),
    pair('Total', ringgit(totals.collected)),
    RULE,
    ...paidBy(bill, payer),
    ...(copy || collect === null ? [] : collectLines(collect)),
  ];
  return { kind: 'receipt', trading, lines };
}
