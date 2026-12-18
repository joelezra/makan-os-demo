import type { GrossTurnoverSelection } from './commands.ts';

/** The figures gross turnover is selected from (sen): a tender's share of its bills, an hour, a day. */
export interface TurnoverParts {
  readonly netSales: number;
  readonly tax: number;
  readonly serviceCharge: number;
  readonly rounding: number;
}

/**
 * Gross turnover as a landlord's selection reads it, never a second
 * calculation: the rung says whether tax counts (net sales is after
 * discounts and before tax; total sales and collected are after tax), the
 * switches whether service charge and the cash rounding count, whatever the
 * rung holds (TRX: net sales, service charge in, rounding out). Voids come
 * off always, and refunds by `refunds`, once bills carry them.
 */
export function grossTurnoverOf(parts: TurnoverParts, selection: GrossTurnoverSelection): number {
  const tax = selection.from === 'net sales' ? 0 : parts.tax;
  const serviceCharge = selection.serviceCharge === 'in' ? parts.serviceCharge : 0;
  const rounding = selection.rounding === 'in' ? parts.rounding : 0;
  return parts.netSales + tax + serviceCharge + rounding;
}
