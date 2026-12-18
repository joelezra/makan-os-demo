import { describe, expect, it } from 'vitest';
import { chooseByRules } from '../index.ts';

const rm5 = { kind: 'amount off', sen: 500 } as const;

describe('the rule-based personalise policy', () => {
  it('a lapsing regular (3 visits in 90 days, none in the last 30) gets double the amount off, within the bounds', () => {
    expect(chooseByRules({ benefit: rm5, maxSen: 800, features: { 'days since last visit': 45, 'visits in 90 days': 4 } })).toEqual({
      benefit: { kind: 'amount off', sen: 800 },
      reasons: ['lapsing regular'],
      policy: { name: 'rules', revision: 1 },
    });
    expect(chooseByRules({ benefit: rm5, maxSen: 2000, features: { 'days since last visit': 45, 'visits in 90 days': 4 } }).benefit).toEqual({ kind: 'amount off', sen: 1000 });
  });

  it('a member who never redeemed keeps the offer and is named so; anyone else gets the default offer', () => {
    expect(chooseByRules({ benefit: rm5, maxSen: 800, features: { 'vouchers issued': 3, 'vouchers redeemed': 0 } })).toMatchObject({ benefit: rm5, reasons: ['never redeemed'] });
    expect(chooseByRules({ benefit: rm5, maxSen: 800, features: { 'days since last visit': 2, 'visits in 90 days': 6 } })).toMatchObject({ benefit: rm5, reasons: ['default offer'] });
  });
});
