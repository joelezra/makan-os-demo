import { describe, expect, it } from 'vitest';
import { formatMoney } from '../money.ts';

describe("formatMoney, the kiosk's amounts as a customer reads them: the symbol against the amount, so a weighed price reads RM3.50/50g (Joel's rule)", () => {
  it('writes the symbol with no space or non-breaking space before the amount', () => {
    expect(formatMoney('MY', 350)).toBe('RM3.50');
    expect(formatMoney('MY', 3402)).toBe('RM34.02');
    expect(formatMoney('MY', 8)).toBe('RM0.08');
    expect(formatMoney('MY', 100000)).toBe('RM1000.00');
    expect(formatMoney('MY', -2)).toBe('-RM0.02');
  });

  it("states a soup's rate as RM3.50/50g", () => {
    expect(`${formatMoney('MY', 350)}/50g`).toBe('RM3.50/50g');
  });
});
