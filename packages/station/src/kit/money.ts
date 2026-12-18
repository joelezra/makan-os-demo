import { marketOf, type Market } from '@makan/contracts';

/**
 * An amount in the market's minor units as the kiosk prints it: the currency
 * symbol and the amount with its two decimals, with nothing between them
 * ("RM18.47", and a weighed price "RM3.50/50g", Joel's rule), as the receipt
 * and the command center write it, so the two never split across lines.
 */
export function formatMoney(market: Market, minor: number): string {
  const { currency } = marketOf(market);
  const scale = 10 ** currency.minorUnits;
  const sign = minor < 0 ? '-' : '';
  const whole = Math.floor(Math.abs(minor) / scale);
  const part = String(Math.abs(minor) % scale).padStart(currency.minorUnits, '0');
  return `${sign}${currency.symbol}${String(whole)}.${part}`;
}
