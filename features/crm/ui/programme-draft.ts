import { PROGRAMME_BOUNDS, basisPointsOf, cashbackSen, rateOf, ratePercent, ratesHold, type Ladder, type ProgrammeShown, type ProgrammeRulesView, type ProgrammeView, type RoundingMode, type TierView } from '../domain/values.ts';
import { standingNow } from './standing-of.ts';

/** The programme as the owner is changing it: the rules, and where each removed tier's members go. */
export interface Draft extends ProgrammeRulesView {
  /** The revision it was written from, 0 for the first. */
  readonly from: number;
  readonly moves: readonly { readonly from: string; readonly to: string }[];
}

/** The programme in force; before the first publish, the tiers the group showed until now with the rates they showed, or one tier that gives nothing, with no limit. */
export function draftOf(programme: ProgrammeShown, newId: () => string, firstTier: string): Draft {
  const { live, former } = programme;
  if (live !== null) return { from: live.revision, rounding: live.rounding, collectHours: live.collectHours, capPerBillSen: live.capPerBillSen, tiers: live.tiers, moves: [] };
  const tiers = former.length > 0 ? former.map((tier) => ({ ...tier, tierId: newId() })) : [{ tierId: newId(), name: { en: firstTier }, fromSpendSen: 0, gives: [] }];
  return { from: 0, rounding: 'up', collectHours: 24, capPerBillSen: null, tiers, moves: [] };
}

/** A tier as its form holds it. */
export interface TierForm {
  readonly en: string;
  readonly ms: string;
  readonly zh: string;
  readonly badge: string | null;
  readonly spend: string;
  readonly rate: string;
}

export const emptyTier: TierForm = { en: '', ms: '', zh: '', badge: null, spend: '', rate: '' };

/** An amount as the form shows it: minor units in the currency, without a trailing ".00". */
export function typedMoney(sen: number, minorUnits: number): string {
  const scale = 10 ** minorUnits;
  const cents = sen % scale;
  return cents === 0 ? String(sen / scale) : `${String(Math.floor(sen / scale))}.${String(cents).padStart(minorUnits, '0')}`;
}

/** A typed amount in minor units, 0 allowed; null when it is none. */
export function moneyOf(typed: string, minorUnits: number): number | null {
  const match = new RegExp(`^(\\d{1,9})(?:\\.(\\d{1,${String(minorUnits)}}))?$`).exec(typed.trim().replaceAll(',', ''));
  return match === null ? null : Number(match[1]) * 10 ** minorUnits + Number((match[2] ?? '').padEnd(minorUnits, '0'));
}

export function formOf(tier: TierView, minorUnits: number): TierForm {
  return { en: tier.name.en, ms: tier.name.ms ?? '', zh: tier.name.zh ?? '', badge: tier.badge ?? null, spend: typedMoney(tier.fromSpendSen, minorUnits), rate: rateOf(tier) === 0 ? '' : ratePercent(rateOf(tier)) };
}

export type TierProblem = 'name needed' | 'name too long' | 'name taken' | 'spend not an amount' | 'spend taken' | 'rate not a percent';
export type TierProblems = Partial<Record<'en' | 'ms' | 'zh' | 'spend' | 'rate', TierProblem>>;

/** The tier a form makes, or what is wrong with it beside the other tiers. */
export function tierOf(form: TierForm, tierId: string, others: readonly TierView[], minorUnits: number): { readonly tier: TierView } | { readonly problems: TierProblems } {
  const problems: TierProblems = {};
  const [en, ms, zh] = [form.en.trim(), form.ms.trim(), form.zh.trim()];
  if (en === '') problems.en = 'name needed';
  else if (others.some((other) => other.name.en.toLowerCase() === en.toLowerCase())) problems.en = 'name taken';
  for (const [key, name] of [['en', en], ['ms', ms], ['zh', zh]] as const) if (name.length > PROGRAMME_BOUNDS.tierName) problems[key] = 'name too long';
  const spend = moneyOf(form.spend, minorUnits);
  if (spend === null || spend > PROGRAMME_BOUNDS.spendSen.max) problems.spend = 'spend not an amount';
  else if (others.some((other) => other.fromSpendSen === spend)) problems.spend = 'spend taken';
  const rate = form.rate.trim() === '' ? 0 : basisPointsOf(form.rate);
  if (rate === null) problems.rate = 'rate not a percent';
  if (Object.keys(problems).length > 0 || spend === null || rate === null) return { problems };
  return {
    tier: {
      tierId,
      name: { en, ...(ms !== '' && { ms }), ...(zh !== '' && { zh }) },
      ...(form.badge !== null && { badge: form.badge }),
      fromSpendSen: spend,
      gives: rate === 0 ? [] : [{ kind: 'cashback', rateBp: rate }],
    },
  };
}

const bySpend = (tiers: readonly TierView[]): readonly TierView[] => [...tiers].sort((a, b) => a.fromSpendSen - b.fromSpendSen);

/** The draft with a tier added or changed; tiers stay in the order of the spend that reaches them. */
export function withTier(draft: Draft, tier: TierView): Draft {
  return { ...draft, tiers: bySpend([...draft.tiers.filter((other) => other.tierId !== tier.tierId), tier]) };
}

/** The draft without a tier: its members, and those another removed tier sent to it, go to `to`. */
export function withoutTier(draft: Draft, tierId: string, to: string, live: ProgrammeView | null): Draft {
  const held = live?.tiers.some((tier) => tier.tierId === tierId) === true;
  const moves = [...draft.moves.map((move) => (move.to === tierId ? { ...move, to } : move)), ...(held ? [{ from: tierId, to }] : [])];
  return { ...draft, tiers: draft.tiers.filter((tier) => tier.tierId !== tierId), moves };
}

export type DraftProblem = 'no tier at 0' | 'rate falls' | 'spend too high';

/** What still stops the draft being published. */
export function draftProblem(draft: Draft): DraftProblem | null {
  if (draft.tiers[0]?.fromSpendSen !== 0) return 'no tier at 0';
  if (draft.tiers.some((tier) => tier.fromSpendSen > PROGRAMME_BOUNDS.spendSen.max)) return 'spend too high';
  return ratesHold(draft.tiers) ? null : 'rate falls';
}

/** What `paidSen` earns at a tier, as the programme would round it. */
export function earnsOn(paidSen: number, tier: TierView, rules: { readonly rounding: RoundingMode; readonly capPerBillSen: number | null }): number {
  const earned = cashbackSen(paidSen, rateOf(tier), rules.rounding);
  return rules.capPerBillSen === null ? earned : Math.min(earned, rules.capPerBillSen);
}

interface Held {
  readonly memberId: string;
  readonly joinedAt: string;
  readonly spendSen: number;
  readonly cashbackSen: number;
  readonly tier: { readonly tierId: string; readonly revision: number } | null;
}

/** How many members hold each tier now, by tier id. */
export function membersByTier(programme: ProgrammeShown, members: readonly Held[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const member of members) {
    const tierId = standingNow(programme, member).tier?.tierId;
    if (tierId !== undefined) counts.set(tierId, (counts.get(tierId) ?? 0) + 1);
  }
  return counts;
}

/** Where a tier's members will be once the draft is published: how many move from each tier to each other one. */
export function movesOf(programme: ProgrammeShown, draft: Draft, members: readonly Held[], now: string): readonly { readonly from: TierView; readonly to: TierView; readonly members: number }[] {
  if (programme.live === null) return [];
  const revision = programme.live.revision + 1;
  const ladder: Ladder = { revision, at: now, tiers: draft.tiers, moved: draft.moves };
  const after: ProgrammeShown = { ...programme, live: { ...programme.live, ...draft, revision }, ladders: [...programme.ladders, ladder] };
  const moves = new Map<string, { readonly from: TierView; readonly to: TierView; readonly members: number }>();
  for (const member of members) {
    const from = standingNow(programme, member).tier;
    const to = standingNow(after, member).tier;
    if (from === null || to === null || from.tierId === to.tierId) continue;
    const key = `${from.tierId}:${to.tierId}`;
    moves.set(key, { from, to, members: (moves.get(key)?.members ?? 0) + 1 });
  }
  return [...moves.values()];
}

/** The body of `publish programme` for a draft. */
export function publishBody(draft: Draft) {
  const { from, moves, rounding, collectHours, capPerBillSen, tiers } = draft;
  return { expected: from, programme: { rounding, collectHours, capPerBillSen, tiers }, moves };
}
