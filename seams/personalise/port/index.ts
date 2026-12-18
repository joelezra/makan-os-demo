import { defineSeam } from '@makan/contracts';

export const PERSONALISE_FEATURES = ['days since last visit', 'visits in 90 days', 'vouchers issued', 'vouchers redeemed', 'usual hour'] as const;
export type PersonaliseFeature = (typeof PERSONALISE_FEATURES)[number];

export const PERSONALISE_REASONS = ['lapsing regular', 'never redeemed', 'quiet hour', 'default offer', 'policy unavailable', 'over bounds'] as const;
export type PersonaliseReason = (typeof PERSONALISE_REASONS)[number];

export const PERSONALISE_POLICIES = ['rules'] as const;
export type PersonalisePolicy = (typeof PERSONALISE_POLICIES)[number];

export type PersonalBenefit =
  | { readonly kind: 'amount off'; readonly sen: number }
  | { readonly kind: 'percent off'; readonly percent: number; readonly capSen: number | null }
  | { readonly kind: 'free item'; readonly item: string }
  | { readonly kind: 'free grams'; readonly grams: number };

export interface PersonaliseRequest {
  readonly benefit: PersonalBenefit;
  readonly maxSen: number;
  readonly features: Readonly<Partial<Record<PersonaliseFeature, number>>>;
}

export interface PersonaliseChoice {
  readonly benefit: PersonalBenefit;
  readonly reasons: readonly PersonaliseReason[];
  readonly policy: { readonly name: PersonalisePolicy; readonly revision: number };
}

export interface PersonaliseAdapter {
  choose(request: PersonaliseRequest): Promise<PersonaliseChoice>;
}

export const PERSONALISE_SCENARIOS = ['rules', 'policy-down'] as const;

export const personalise = defineSeam<PersonaliseAdapter>()('personalise', PERSONALISE_SCENARIOS);
export type PersonaliseSeam = typeof personalise;

export const RULES_REVISION = 1;

export function chooseByRules(request: PersonaliseRequest): PersonaliseChoice {
  const policy = { name: 'rules', revision: RULES_REVISION } as const;
  const days = request.features['days since last visit'];
  const visits = request.features['visits in 90 days'] ?? 0;
  const issued = request.features['vouchers issued'] ?? 0;
  const redeemed = request.features['vouchers redeemed'] ?? 0;
  if (days !== undefined && days >= 30 && visits >= 3 && request.benefit.kind === 'amount off') {
    return { benefit: { kind: 'amount off', sen: Math.min(request.maxSen, request.benefit.sen * 2) }, reasons: ['lapsing regular'], policy };
  }
  if (issued >= 2 && redeemed === 0) return { benefit: request.benefit, reasons: ['never redeemed'], policy };
  return { benefit: request.benefit, reasons: ['default offer'], policy };
}
