import { useState } from 'react';
import { useBinding, useRows, useRun } from '@makan/station/kit';
import { menuItems } from '../../menu-catalogue/domain/index.ts';
import { billOfDraft, draftPayments, taxRegistrations, tenderAttempts, voidOwed } from '../domain/index.ts';
import type { Rail } from '../domain/values.ts';
import type { DraftRow } from './order-state.ts';
import { payView, type AttemptSeen, type PayView } from './pay-view.ts';

type AttemptRow = NonNullable<ReturnType<typeof tenderAttempts.apply>>;

/** Why the kiosk could not start a payment, in the diner's words (copy.ts); the refusal itself goes to the log only. */
export type StartProblem = 'terminal not live' | 'try again';

/**
 * The draft's bill as its payment will freeze it (`billOfDraft`): its due is
 * the one amount the kiosk shows, the terminal is asked for and the bill
 * holds. Undefined until the rows load, and on a live outlet with no tax
 * setting (it takes no payment).
 */
export function useBill(draftId: string | undefined, draft: DraftRow | undefined) {
  const { outletId, trading } = useBinding();
  const tax = useRows(taxRegistrations);
  const menu = useRows(menuItems);
  if (draftId === undefined || draft === undefined) return undefined;
  return billOfDraft(draftId, draft, { set: tax?.get(outletId), trading }, (itemId) => menu?.get(itemId)?.price?.section === 'drink');
}

const seen = (row: AttemptRow): AttemptSeen => ({ attemptId: row.attemptId, rail: row.rail, state: row.state, declined: row.declined, parked: row.parked?.why ?? null, presented: row.presented?.kind ?? null, endedAfter: row.orderEndedAfter, limit: row.failedPaymentLimit });

/**
 * The pay step of one locked draft, read from the payment rows this station
 * holds: the whole bill as its payment will freeze it (`billOfDraft`), what
 * the screen shows (`payView`), `start` for the diner's Card or QR tap, and
 * `confirm` for Confirm order on an RM 0.00 bill. The terminal's answer comes
 * back as rows (the card charge records it), so a restart or a second look
 * shows the same screen.
 */
export function usePayment(draftId: string, draft: DraftRow, service: { readonly buzzer: number; readonly clips: readonly number[]; readonly dining: 'dine in' | 'takeaway' } | undefined) {
  const run = useRun();
  const payments = useRows(draftPayments);
  const attempts = useRows(tenderAttempts);
  const tax = useRows(taxRegistrations);
  const menu = useRows(menuItems);
  const [problem, setProblem] = useState<StartProblem>();
  const row = payments?.get(draftId);
  const latest = row?.latest == null ? undefined : attempts?.get(row.latest);
  const voidNotDone = voidOwed(row?.unkept == null ? undefined : attempts?.get(row.unkept));
  const view: PayView = payView(row === undefined ? undefined : { holding: row.holding, failedPayments: row.failedPayments, attempts: row.attempts, bill: row.bill, voidNotDone }, latest === undefined ? undefined : seen(latest));
  const bill = useBill(draftId, draft);
  return {
    ready: payments !== undefined && attempts !== undefined && tax !== undefined && menu !== undefined,
    view,
    /** The bill as the payment will freeze it; undefined on a live outlet with no tax setting (it takes no payment). */
    bill,
    /**
     * The attempt holding the draft, in flight or parked: the due frozen on it
     * (what the terminal was asked for, whatever the bill prices at since), how
     * long the terminal may take to answer, and when its current wait began.
     */
    holding: row?.holding != null && latest?.attemptId === row.holding.attemptId ? { due: latest.bill.due, railTimeoutMs: latest.railTimeoutMs, since: row.holding.state === 'parked' ? latest.parked?.at : latest.startedAt } : undefined,
    problem,
    start: async (rail: Rail) => {
      setProblem(undefined);
      if (service === undefined) return;
      const answer = await run('start tender attempt', { draftId, rail, service });
      // Refused as 'attempt open', the tap came while an attempt already holds the draft (a double tap); as 'void owed', while an approval it did not keep is voided: the rows show its wait.
      if (answer.outcome === 'accepted' || answer.refusal === 'attempt open' || answer.refusal === 'void owed') return;
      // The cause is for staff and the backend, never the diner's screen.
      console.warn('[pay] start tender attempt refused', { draftId, rail, refusal: answer.refusal });
      setProblem(answer.refusal === 'terminal not live' ? 'terminal not live' : 'try again');
    },
    confirm: async () => {
      setProblem(undefined);
      if (service === undefined) return;
      const answer = await run('confirm zero bill', { draftId, service });
      if (answer.outcome === 'accepted') return;
      console.warn('[pay] confirm zero bill refused', { draftId, refusal: answer.refusal });
      setProblem('try again');
    },
  };
}
