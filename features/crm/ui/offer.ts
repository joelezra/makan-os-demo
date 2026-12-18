import { fieldProblem, type MarketFormat, type Problem } from '@makan/command-center/kit';
import { t } from './strings.ts';
import type { BenefitShape } from './vouchers.tsx';

/** What an offer gives, as a form holds it before it is read: the kind, the typed value, a cap for a percent off. The campaign form and the catalogue's both read it with benefitOf. */
export type BenefitKind = keyof ReturnType<typeof t.eventQr.benefits>;

export const BENEFITS = ['amount off', 'percent off', 'free item', 'free grams'] as const satisfies readonly BenefitKind[];

export const wholeOf = (text: string): number | null => {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value > 0 ? value : null;
};

export interface Reward {
  readonly key: number;
  readonly benefit: BenefitKind;
  readonly value: string;
  readonly cap: string;
  /** Printed cards only: how many cards give it, and what they are called (the machine or flavour). */
  readonly count: string;
  readonly label: string;
  /** A campaign that gives one at random only: its weight, as typed. */
  readonly weight: string;
  /** Not on printed cards: how many of it the campaign issues, as typed; empty for no limit. */
  readonly quantity: string;
  /** Its terms and conditions as staff changed them; null while they are the defaults for the campaign's brands. */
  readonly terms: readonly string[] | null;
}

export type RewardProblems = Partial<Record<'value' | 'cap' | 'count' | 'weight' | 'quantity', Problem>>;

export const emptyReward = (key: number): Reward => ({ key, benefit: 'amount off', value: '', cap: '', count: '', label: '', weight: '1', quantity: '', terms: null });

export function benefitOf(reward: Reward, format: MarketFormat): { readonly benefit: BenefitShape } | { readonly problems: RewardProblems } {
  const { benefit, value, cap } = reward;
  const amountInvalid = t.eventQr.invalid.amount(format.facts.currency.symbol);
  switch (benefit) {
    case 'amount off': {
      const sen = format.parseMoney(value);
      return sen === null ? { problems: { value: fieldProblem(amountInvalid) } } : { benefit: { kind: benefit, sen } };
    }
    case 'percent off': {
      const percent = wholeOf(value);
      const capSen = cap.trim() === '' ? null : format.parseMoney(cap);
      if (percent === null || percent > 100) return { problems: { value: fieldProblem(t.eventQr.invalid.percent) } };
      if (capSen === null && cap.trim() !== '') return { problems: { cap: fieldProblem(amountInvalid) } };
      return { benefit: { kind: benefit, percent, capSen } };
    }
    case 'free item':
      return value.trim() === '' ? { problems: { value: fieldProblem(t.eventQr.invalid.item) } } : { benefit: { kind: benefit, item: value.trim() } };
    case 'free grams': {
      const grams = wholeOf(value);
      return grams === null ? { problems: { value: fieldProblem(t.eventQr.invalid.grams) } } : { benefit: { kind: benefit, grams } };
    }
  }
}
