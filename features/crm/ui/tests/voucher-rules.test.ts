import { describe, expect, it } from 'vitest';
import { MARKETS } from '@makan/contracts/client';
import { marketFormat } from '@makan/command-center/kit';
import type { VoucherRow } from '../../domain/index.ts';
import { rulesOf } from '../vouchers.tsx';

/**
 * The rules a voucher shows under its value, on the member page and the
 * staff pages: one good for one order type only says which; one good for
 * dine in and takeaway says nothing of them.
 */
const format = marketFormat(MARKETS.MY);
const terms = (orderTypes: VoucherRow['terms']['orderTypes']): VoucherRow['terms'] => ({ benefit: { kind: 'amount off', sen: 1000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes });

describe('rulesOf: the order types a voucher works on', () => {
  it('says dine in only, or takeaway only, when the offer names one', () => {
    expect(rulesOf(terms(['dine in']), format)).toContain('Dine in only');
    expect(rulesOf(terms(['takeaway']), format)).toContain('Takeaway only');
  });

  it('says nothing of them when the offer names both', () => {
    const rules = rulesOf(terms(['dine in', 'takeaway']), format);
    expect(rules.some((rule) => /dine in|takeaway/i.test(rule))).toBe(false);
  });
});
