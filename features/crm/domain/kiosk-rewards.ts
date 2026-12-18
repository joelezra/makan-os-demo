import { deriveCommandId } from '@makan/contracts';
import { OfferBillRewards } from './commands.ts';
import { BillRewardsOffered } from './events.ts';
import type { CloudCommandRun } from './kiosk-identify.ts';
import type { CloudShowRun } from './kiosk-vouchers.ts';
import { programme } from './projections.ts';
import { rateOf } from './programme.values.ts';

/** The paid bill a kiosk offers rewards on, with the money actually paid. */
export interface KioskBill {
  readonly billId: string;
  readonly receiptNumber: string;
  readonly paidSen: number;
}

/** What the paid screen shows: the bill's single-use code with what the lowest tier earns (0 when only a higher one does), whether higher tiers earn more and how long it can be collected; or nothing; `failed` when no answer came, which the kiosk may ask again under the same command id. */
export type KioskRewards =
  | { readonly outcome: 'offered'; readonly code: string; readonly promisedSen: number; readonly higherEarnMore: boolean; readonly collectHours: number }
  | { readonly outcome: 'none' }
  | { readonly outcome: 'failed' };

/** What a kiosk knows of the programme: no programme (nothing to offer), a revision to quote, or nothing at all (the cloud has not answered it yet). */
export type QuotedRevision = { readonly revision: number } | 'no programme' | 'unknown';

/** The programme revision in force as the cloud answers it; undefined with no answer. */
export async function programmeNow(show: CloudShowRun): Promise<Exclude<QuotedRevision, 'unknown'> | undefined> {
  const answer = await show({ feature: 'crm', projection: programme.name, query: {} });
  if (answer.outcome !== 'rows') return undefined;
  if (answer.rows.length === 0) return 'no programme';
  const row = programme.row.safeParse(answer.rows[0]);
  if (!row.success) return undefined;
  return row.data.live.tiers.every((tier) => rateOf(tier) === 0) ? 'no programme' : { revision: row.data.live.revision };
}

/**
 * A paid kiosk bill offers its rewards (journey crm.cashback-claim): the
 * kiosk asks the cloud under a command id of the bill's own, so a second ask
 * (the paid screen drawn again) replays, and the cloud makes the bill's code,
 * which comes back on the first answer only. With no cloud, no programme, a
 * refusal, or an answer that carries no code (a replay), the paid screen
 * shows none; with no answer (`failed`), the kiosk may ask again.
 * The code goes only onto the screen's QR, never into a log or the order.
 */
export async function offerRewardsAtKiosk(run: CloudCommandRun | undefined, bill: KioskBill, quoted: QuotedRevision): Promise<KioskRewards> {
  if (run === undefined || quoted === 'no programme') return { outcome: 'none' };
  const body = { ...bill, ...(quoted !== 'unknown' && { revision: quoted.revision }) };
  const answer = await run({ feature: 'crm', kind: OfferBillRewards.kind, body, commandId: offerRewardsCommandId(bill.billId) });
  if (answer.outcome === 'failed') return { outcome: 'failed' };
  if (answer.outcome !== 'accepted') return { outcome: 'none' };
  const code = answer.minted?.[0];
  const event = answer.events.find((held) => held.kind === BillRewardsOffered.kind && held.kindVersion === BillRewardsOffered.kindVersion);
  const read = BillRewardsOffered.payload.safeParse(event?.payload);
  if (code === undefined || !read.success) return { outcome: 'none' };
  const { promisedSen, amounts, collectHours } = read.data;
  return { outcome: 'offered', code, promisedSen, higherEarnMore: amounts.some((amount) => amount.cashbackSen !== promisedSen), collectHours };
}

/** The command id a bill offers its rewards under: the same for the bill wherever it is asked. */
export function offerRewardsCommandId(billId: string): string {
  return deriveCommandId(OfferBillRewards.kind, billId);
}
