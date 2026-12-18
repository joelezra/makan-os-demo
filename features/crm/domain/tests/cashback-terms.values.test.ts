import { describe, expect, it } from 'vitest';
import { boldRuns, cashbackTermsIn } from '../cashback-terms.values.ts';

describe('boldRuns', () => {
  it('splits a line at each ** into plain and bold runs, dropping empty runs', () => {
    expect(boldRuns('Members get **0.5% of the eligible spending amount** on purchases.')).toEqual([
      { text: 'Members get ', bold: false },
      { text: '0.5% of the eligible spending amount', bold: true },
      { text: ' on purchases.', bold: false },
    ]);
    expect(boldRuns('**365 days**')).toEqual([{ text: '365 days', bold: true }]);
    expect(boldRuns('No bold here.')).toEqual([{ text: 'No bold here.', bold: false }]);
  });
});

describe('cashbackTermsIn', () => {
  const en = { title: 'Terms', summary: ['Back on spend.'], points: ['One.'], closing: 'Agreed.' };
  const ms = { title: 'Terma', summary: ['Pulangan.'], points: ['Satu.'] };

  it('gives the language asked for when the group set it, else English', () => {
    const terms = { updatedOn: '2026-11-11', en, ms };
    expect(cashbackTermsIn(terms, 'ms')).toEqual({ updatedOn: '2026-11-11', ...ms });
    expect(cashbackTermsIn(terms, 'zh')).toEqual({ updatedOn: '2026-11-11', ...en });
    expect(cashbackTermsIn(terms, 'en')).toEqual({ updatedOn: '2026-11-11', ...en });
  });

  it('gives nothing when the group set no terms', () => {
    expect(cashbackTermsIn(undefined, 'en')).toBe(null);
    expect(cashbackTermsIn(null, 'zh')).toBe(null);
  });
});
