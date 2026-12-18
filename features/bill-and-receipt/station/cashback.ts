import { useSiteOrigin, useOneTimeValue, useRows } from '@makan/station/kit';
import type { KioskBill } from '../../crm/domain/index.ts';
import { cashbackToCollect, draftPayments, tenderAttempts, type CashbackToCollect } from '../domain/index.ts';

/** The paid bill's cashback as the paid screen shows it: still asking, the QR's link with the lowest tier's amount (0 when only a higher tier earns), whether higher tiers earn more and the hours it can be collected in, or none. */
export type CashbackShown = { readonly state: 'asking' } | ({ readonly state: 'shown' } & CashbackToCollect) | { readonly state: 'none' };

type PaymentRow = NonNullable<ReturnType<typeof draftPayments.apply>>;
type AttemptRow = NonNullable<ReturnType<typeof tenderAttempts.apply>>;

/**
 * The bill a draft's payment issued, as cashback is offered on it: its id,
 * receipt and the money its latest attempt asked for and was approved for
 * (Joel 2026-11-13: cashback is earned on the amount paid). Undefined before the bill is issued, and for a bill with nothing to
 * earn on: an RM 0.00 bill, confirmed with no attempt.
 */
export function cashbackBill(row: PaymentRow | undefined, attempts: ReadonlyMap<string, AttemptRow> | undefined): KioskBill | undefined {
  const bill = row?.bill;
  const latest = row?.latest == null ? undefined : attempts?.get(row.latest);
  const paidSen = latest?.bill.due ?? 0;
  if (bill == null || paidSen <= 0) return undefined;
  return { billId: bill.billId, receiptNumber: bill.receiptNumber, paidSen };
}

/**
 * The paid bill's cashback (journey crm.cashback-claim), as the station's
 * `look up cashback to collect` effect found it once the bill was issued: the QR
 * linking the group's join page with the bill's code after `#`, held in the
 * kiosk's memory only while this screen is up, the same link the first
 * receipt prints. Asking until the effect answers; none when the kiosk has no
 * public site or the bill earns nothing, and when the cloud made no code.
 */
export function useCashbackOffer(draftId: string | undefined): CashbackShown {
  const siteOrigin = useSiteOrigin();
  const payments = useRows(draftPayments);
  const attempts = useRows(tenderAttempts);
  const bill = cashbackBill(draftId === undefined ? undefined : payments?.get(draftId), attempts);
  const held = useOneTimeValue(cashbackToCollect, siteOrigin === undefined ? null : (bill?.billId ?? null));
  if (siteOrigin === undefined) return { state: 'none' };
  if (bill === undefined) return payments !== undefined && attempts !== undefined ? { state: 'none' } : { state: 'asking' };
  if (held === undefined) return { state: 'asking' };
  return held === null ? { state: 'none' } : { state: 'shown', ...held };
}
