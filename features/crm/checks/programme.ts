import { payloadOf, type CheckContext } from '@makan/cli/kit';
import { feature as crm } from '../domain/index.ts';

type T = CheckContext<typeof crm>;
/** The rules as a page sends them. */
export type RulesSent = (typeof crm)['commands']['publish programme']['command']['schema']['_zod']['input']['programme'];
export type TierSent = RulesSent['tiers'][number];

export interface ProgrammeInForce {
  /** 0 before the first publish. */
  readonly revision: number;
  readonly rules: RulesSent;
}

const tag = (t: T) => t.freshPhone().replace(/\D/g, '').slice(-8).padStart(8, '0');

/** A tier id no programme has used: ids are never used again, so a check makes its own. */
export const freshTierId = (t: T) => `01a10000-0000-7000-8000-0000${tag(t)}`;

/** The programme in force; before the first publish, the one tier a check can start from, which gives nothing. */
export async function programmeInForce(t: T): Promise<ProgrammeInForce> {
  const [row] = await t.show('programme');
  const live = row?.['live'] as (RulesSent & { readonly revision: number }) | null | undefined;
  if (live === undefined || live === null) return { revision: 0, rules: { rounding: 'down', collectHours: 24, capPerBillSen: null, tiers: [{ tierId: freshTierId(t), name: { en: 'Check base' }, fromSpendSen: 0, gives: [] }] } };
  const { rounding, collectHours, capPerBillSen, tiers } = live;
  return { revision: live.revision, rules: { rounding, collectHours, capPerBillSen, tiers } };
}

/** Publishes `rules` for the length of `body`, then the rules of before: a tier the check added sends its members to the first. */
export async function underProgramme(t: T, rulesOf: (base: TierSent) => RulesSent, body: (revision: number) => Promise<void>): Promise<void> {
  const before = await programmeInForce(t);
  const [base] = before.rules.tiers;
  if (base === undefined) throw new Error('the programme in force has no tier');
  const rules = rulesOf(base);
  const kept = new Set(rules.tiers.map((tier) => tier.tierId));
  const held = new Set(before.rules.tiers.map((tier) => tier.tierId));
  const dropped = before.rules.tiers.filter((tier) => !kept.has(tier.tierId));
  if (dropped.length > 0) throw new Error('a check only adds tiers');
  const revised = await t.run('publish programme', { expected: before.revision, programme: rules });
  const { programme } = payloadOf(revised, 'programme published') as unknown as { readonly programme: { readonly revision: number } };
  try {
    await body(programme.revision);
  } finally {
    const moves = rules.tiers.filter((tier) => !held.has(tier.tierId)).map((tier) => ({ from: tier.tierId, to: base.tierId }));
    await t.run('publish programme', { expected: programme.revision, programme: before.rules, moves });
  }
}
