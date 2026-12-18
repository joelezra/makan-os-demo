import type { tenderAttempts } from './tender-projections.ts';
import { IN_FLIGHT_GRACE_MS, ORDER_ENDED_ALERT_MS, STUCK } from './tender.values.ts';

type AttemptRow = NonNullable<ReturnType<typeof tenderAttempts.apply>>;

/**
 * What needs the manager about a card payment (payments 11.8, 11.16, T8a,
 * Q2, T7a), on the kiosk and in the command centre alike: `answer not
 * recorded`, a terminal answer the kiosk could not record (its command was
 * refused, or off the kiosk an attempt still in flight IN_FLIGHT_GRACE_MS past
 * its rail timeout), so the money may have moved and the attempt still owes a
 * bill or a void; `parked`, a sale the terminal has not answered, which the
 * kiosk keeps asking about until its park window ends; `check the terminal`,
 * an attempt the system abandoned with nothing to void (the terminal's own
 * slip or history says whether it took money); `charged, no order`, one a
 * manager found charged on the terminal after its abandon, owed to the diner
 * until staff void it there; `void at the terminal`, a void waiting there for
 * staff (host menu, then OK); `void not done`, one nobody finished, still
 * owed; `check the void`, a void the terminal made of a sale whose payer or
 * amount is not the one meant (invoices repeat over time); `order ended`, an
 * order the kiosk ended at its last failed payment (T4), nothing charged and
 * no bill: it clears by itself ORDER_ENDED_ALERT_MS after the order ended.
 * A manager clears the ones in STUCK by recording what the terminal shows
 * (`record terminal check`): see `checkFindingsFor`.
 */
export type PaymentAlertWhat = 'answer not recorded' | 'parked' | 'check the terminal' | 'charged, no order' | 'void at the terminal' | 'void not done' | 'check the void' | 'order ended';

export interface PaymentAlert {
  readonly attemptId: string;
  readonly what: PaymentAlertWhat;
  /** The outlet the payment was made at: where a terminal check of it goes. */
  readonly outletId: string;
  /** The kiosk the payment was made on. */
  readonly stationId: string;
  readonly buzzer: number;
  /** In sen: what the diner was asked for, or for a void the amount the terminal approved. */
  readonly amount: number;
  /** When the payment started (the diner tapped Pay). */
  readonly startedAt: string;
  /** The approval's terminal invoice, which a void names; null when none was heard. */
  readonly terminalInvoice: string | null;
  /** `order ended` only: how many failed payments the order took. */
  readonly tries: number | null;
}

function whatOf(row: AttemptRow, ago: (instant: string) => number): PaymentAlertWhat | undefined {
  if (row.answerRefused !== null) return 'answer not recorded';
  // Still in flight well past the longest the card charge takes: the kiosk holds an answer it could not record, or has gone quiet.
  if (row.state === 'in flight' && ago(row.startedAt) > row.railTimeoutMs + IN_FLIGHT_GRACE_MS) return 'answer not recorded';
  if (row.state === 'parked') return 'parked';
  if (row.void === 'sent') return 'void at the terminal';
  if (row.void === 'not done') return 'void not done';
  if (row.void === 'voided unmatched') return 'check the void';
  if (row.state === 'abandoned' && row.void === 'none' && row.terminalCheck?.finding === 'approved') return 'charged, no order';
  if (row.state === 'abandoned' && row.void === 'none' && row.terminalInvoice === null && row.terminalCheck === null) return 'check the terminal';
  if (row.orderEndedAt !== null && ago(row.orderEndedAt) < ORDER_ENDED_ALERT_MS) return 'order ended';
  return undefined;
}

/**
 * The kiosk's card payments that need the manager, newest first.
 * `chargeUnrecorded`: the card charge's loop holds an answer nothing could
 * record yet (station.effects(), a full disk): every attempt still in flight
 * then waits on it, and owes a bill or a void. `ago`: the caller's clock, the
 * milliseconds since an instant; an order ended ORDER_ENDED_ALERT_MS or longer
 * ago needs nobody.
 */
export function managerAlerts(rows: ReadonlyMap<string, AttemptRow> | undefined, { chargeUnrecorded = false, ago }: { readonly chargeUnrecorded?: boolean; readonly ago: (instant: string) => number }): readonly PaymentAlert[] {
  const alerts: PaymentAlert[] = [];
  for (const row of rows?.values() ?? []) {
    const what = chargeUnrecorded && row.state === 'in flight' ? 'answer not recorded' : whatOf(row, ago);
    if (what === undefined) continue;
    const amount = what === 'check the terminal' || what === 'answer not recorded' || what === 'order ended' || what === 'parked' ? row.bill.due : (row.approvedGross ?? row.bill.due);
    alerts.push({ attemptId: row.attemptId, what, outletId: row.outletId, stationId: row.stationId, buzzer: row.buzzer, amount, startedAt: row.startedAt, terminalInvoice: row.terminalInvoice, tries: what === 'order ended' ? (row.orderEndedAfter ?? row.failedPaymentLimit) : null });
  }
  return alerts.sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
}

/** What a manager may find on the terminal for an alert a terminal check clears (`record terminal check`): the sale approved or not charged while nothing is known of it, or a void done by hand where an approval the kiosk did not keep is still owed. None for the rest. */
export function checkFindingsFor(what: PaymentAlertWhat): readonly ('approved' | 'not charged' | 'voided by hand')[] {
  if (!(STUCK as readonly string[]).includes(what)) return [];
  return what === 'parked' || what === 'check the terminal' ? ['approved', 'not charged'] : ['voided by hand'];
}
