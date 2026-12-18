import type { SlotLine, SlotProps } from '@makan/command-center/kit';
import { format, incentives } from './reads.ts';
import { t } from './strings.ts';

/**
 * The staff app's incentive lines for the crew member signed in on the
 * phone: what this month has earned so far, then each rule's result on
 * their last scored shift and what it added (A10). Throws when the wallet
 * cannot be read, so the slot says it could not be read.
 */
export async function staffAppLines({ groupId, as }: SlotProps<'staff app'>): Promise<readonly SlotLine<'staff app'>[]> {
  const words = t.wallet;
  const shown = await incentives.show(groupId, 'incentive-wallets', undefined, as);
  if (shown.outcome !== 'rows') throw new Error(`the incentive wallet answered ${shown.outcome}`);
  const month = format.today().slice(0, 7);
  const wallet = shown.rows.find((row) => row.month === month);
  const lastShift = wallet?.entries.filter((entry) => entry.source === 'duty').at(-1);
  const results = (lastShift?.results ?? []).map((result) => ({ label: result.name, value: result.met ? words.met(format.money(result.earnedSen)) : words.notMet(result.ratePercent) }));
  return [{ label: words.thisMonth, value: format.money(wallet?.earnedSen ?? 0) }, ...(lastShift === undefined ? [] : [{ label: words.lastShift, value: format.day(lastShift.businessDate) }, ...results])];
}
