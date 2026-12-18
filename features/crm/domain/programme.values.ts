
/** How a tier's cashback becomes whole sen. */
export const ROUNDINGS = ['up', 'half up', 'down'] as const;
export type RoundingMode = (typeof ROUNDINGS)[number];

/** The most tiers a group sets. */
export const MAX_TIERS = 10;

/** The bounds the programme's own numbers keep. */
export const PROGRAMME_BOUNDS = { collectHours: { min: 1, max: 168 }, rateBp: { min: 1, max: 10_000 }, spendSen: { max: 100_000_000 }, capPerBillSen: { min: 1, max: 1_000_000 }, tierName: 20 } as const;

/** The programme's languages: a tier's name in each, English always. */
export interface TierNames {
  readonly en: string;
  readonly ms?: string | undefined;
  readonly zh?: string | undefined;
}

/** One thing a tier gives. A kind is one variant here: cashback at a rate in hundredths of a percent (50 is 0.5%). */
export type RewardRuleView = { readonly kind: 'cashback'; readonly rateBp: number };

export interface TierView {
  readonly tierId: string;
  readonly name: TierNames;
  readonly badge?: string | undefined;
  readonly fromSpendSen: number;
  readonly gives: readonly RewardRuleView[];
}

export interface ProgrammeRulesView {
  readonly rounding: RoundingMode;
  readonly collectHours: number;
  readonly capPerBillSen: number | null;
  readonly tiers: readonly TierView[];
}

export interface ProgrammeView extends ProgrammeRulesView {
  readonly programmeId: string;
  readonly revision: number;
  readonly currency: string;
}

/** A revision that changed the tiers: the spend that reaches each, lowest first, and where the members of each tier it removed went. */
export interface Ladder<At extends string = string> {
  readonly revision: number;
  readonly at: At;
  readonly tiers: readonly { readonly tierId: string; readonly fromSpendSen: number }[];
  readonly moved: readonly { readonly from: string; readonly to: string }[];
}

/** What a member's tier is worked out from: what they spent, the tier last recorded and the revision it was recorded under, and when they joined. */
export interface HeldStanding<At extends string = string> {
  readonly joinedAt: At;
  readonly spendSen: number;
  readonly tier: { readonly tierId: string; readonly revision: number } | null;
}

/** `paidSen` at a rate in hundredths of a percent, in whole sen: integers only, rounded once. */
export function cashbackSen(paidSen: number, rateBp: number, rounding: RoundingMode): number {
  const product = paidSen * rateBp;
  switch (rounding) {
    case 'up':
      return Math.floor((product + 9_999) / 10_000);
    case 'half up':
      return Math.floor((2 * product + 10_000) / 20_000);
    case 'down':
      return Math.floor(product / 10_000);
  }
}

const CASHBACK_RATE: { readonly [K in RewardRuleView['kind']]: (rule: Extract<RewardRuleView, { readonly kind: K }>) => number } = { cashback: (rule) => rule.rateBp };

/** A tier's cashback rate, 0 when it gives none. */
export const rateOf = (tier: { readonly gives: readonly RewardRuleView[] }): number => tier.gives.map((rule) => CASHBACK_RATE[rule.kind](rule)).find((rateBp) => rateBp > 0) ?? 0;

/** What a bill of `paidSen` earns at each tier, lowest first, at most the programme's limit for one bill. */
export function amountsOn(rules: ProgrammeRulesView, paidSen: number): readonly { readonly tierId: string; readonly rateBp: number; readonly cashbackSen: number }[] {
  return rules.tiers.map((tier) => {
    const rateBp = rateOf(tier);
    const earned = cashbackSen(paidSen, rateBp, rules.rounding);
    return { tierId: tier.tierId, rateBp, cashbackSen: rules.capPerBillSen === null ? earned : Math.min(earned, rules.capPerBillSen) };
  });
}

/** Whether no tier pays less than the one below it: the kiosk promises the lowest tier's amount, so a higher one must never pay less. */
export const ratesHold = (tiers: readonly { readonly gives: readonly RewardRuleView[] }[]): boolean => tiers.every((tier, i) => i === 0 || rateOf(tier) >= rateOf(tiers[i - 1] ?? tier));

const reachedBy = (ladder: Pick<Ladder, 'tiers'>, spendSen: number): number => Math.max(0, ladder.tiers.findLastIndex((tier) => tier.fromSpendSen <= spendSen));

function heldUnder(ladder: Ladder, tierId: string | null, spendSen: number): string | null {
  const now = ladder.moved.find((move) => move.from === tierId)?.to ?? tierId;
  const held = ladder.tiers.findIndex((tier) => tier.tierId === now);
  return ladder.tiers[Math.max(held, reachedBy(ladder, spendSen))]?.tierId ?? null;
}

/**
 * The tier a member holds under the programme as it stood at revision
 * `through`: from the tier last recorded (or the first tier, when they
 * joined), through each change of the tiers since. A publish moves members by
 * this alone, so it takes effect at once for everyone. Null with no ladder yet.
 */
export function heldTierId<At extends string>(ladders: readonly Ladder<At>[], held: HeldStanding<At>, through: number, isBefore: (a: At, b: At) => boolean): string | null {
  const known = ladders.filter((ladder) => ladder.revision <= through);
  const last = known.at(-1);
  if (last === undefined) return null;
  const from = held.tier === null ? Math.max(0, known.findLastIndex((ladder) => !isBefore(held.joinedAt, ladder.at))) : known.findIndex((ladder) => ladder.revision > (held.tier?.revision ?? 0));
  const since = from < 0 ? [] : known.slice(from);
  const carried = since.reduce<string | null>((tierId, ladder) => heldUnder(ladder, tierId, held.spendSen), held.tier?.tierId ?? null);
  return heldUnder({ ...last, moved: [] }, carried, held.spendSen);
}

/** The tier a member holds once their spend is `spendSen`, under the tiers now in force. */
export function tierAfterSpend(ladder: Ladder, tierId: string | null, spendSen: number): string | null {
  return heldUnder({ ...ladder, moved: [] }, tierId, spendSen);
}

/** The programme as a page shows it: the one in force, or the tiers the group had before its first publish, which pay nothing. */
export interface ProgrammeShown {
  readonly live: ProgrammeView | null;
  readonly ladders: readonly Ladder[];
  readonly former: readonly TierView[];
}

export interface Standing {
  readonly tier: TierView | null;
  /** Where the tier sits in the group's order, from 0 for the first. */
  readonly rank: number;
  /** The next tier up and the spend still to go for it, in sen; null at the last tier. */
  readonly next: { readonly tier: TierView; readonly toGoSen: number } | null;
  readonly cashbackSen: number;
}

/** A member's standing: their tier, the next one and how far, and the cashback they hold. */
export function standingOf(programme: ProgrammeShown, held: HeldStanding & { readonly cashbackSen: number }, isBefore: (a: string, b: string) => boolean): Standing {
  const tiers = programme.live?.tiers ?? programme.former;
  const tierId = programme.live === null ? null : heldTierId(programme.ladders, held, programme.live.revision, isBefore);
  const rank = Math.max(0, tierId === null ? tiers.findLastIndex((tier) => tier.fromSpendSen <= held.spendSen) : tiers.findIndex((tier) => tier.tierId === tierId));
  const next = tiers[rank + 1];
  return {
    tier: tiers[rank] ?? null,
    rank,
    next: next === undefined ? null : { tier: next, toGoSen: Math.max(0, next.fromSpendSen - held.spendSen) },
    cashbackSen: held.cashbackSen,
  };
}

/** A tier's name in a language, English when the owner gave it none there. */
export const tierNameIn = (name: TierNames, language: 'en' | 'ms' | 'zh'): string => name[language] ?? name.en;

/** A rate in hundredths of a percent as it prints before its % sign, with no trailing zeros: 150 is "1.5", 100 is "1". */
export function ratePercent(basisPoints: number): string {
  const whole = Math.floor(basisPoints / 100);
  const hundredths = basisPoints % 100;
  return hundredths === 0 ? String(whole) : `${String(whole)}.${String(hundredths).padStart(2, '0').replace(/0$/, '')}`;
}

/** A typed percent as hundredths of a percent, or null when it is not one: "0.5" is 50. Digits only, so no float is ever in between. */
export function basisPointsOf(typed: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(typed.trim());
  if (match === null) return null;
  const points = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return points <= PROGRAMME_BOUNDS.rateBp.max ? points : null;
}
