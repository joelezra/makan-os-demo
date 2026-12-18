import type { ReactNode } from 'react';
import { TicketCard, type MarketFormat } from '@makan/command-center/kit';
import type { VoucherRow } from '../domain/index.ts';
import { WEEKDAYS } from '../domain/values.ts';
import { t } from './strings.ts';

type Weekday = (typeof WEEKDAYS)[number];

export type VoucherView = Pick<VoucherRow, 'voucherId' | 'campaignName' | 'terms' | 'validFrom' | 'expiresAt' | 'status'>;
type VoucherTerms = VoucherRow['terms'];

/** What a voucher gives, as a page holds it: a row's terms, or the terms a form is about to publish. */
export type BenefitShape =
  | { readonly kind: 'amount off'; readonly sen: number }
  | {
      readonly kind: 'percent off';
      readonly percent: number;
      readonly capSen: number | null;
    }
  | { readonly kind: 'free item'; readonly item: string }
  | { readonly kind: 'free grams'; readonly grams: number };

export function valueOf(terms: { readonly benefit: BenefitShape }, format: MarketFormat): { readonly value: string; readonly unit: string } {
  const { benefit } = terms;
  switch (benefit.kind) {
    case 'amount off':
      return { value: format.money(benefit.sen), unit: t.voucher.off };
    case 'percent off':
      return {
        value: `${String(benefit.percent)}%`,
        unit: benefit.capSen === null ? t.voucher.off : t.voucher.offUpTo(format.money(benefit.capSen)),
      };
    case 'free item':
      return { value: t.voucher.free, unit: benefit.item };
    case 'free grams':
      return { value: t.voucher.grams(benefit.grams), unit: t.voucher.free };
  }
}

/** The voucher's value in one line of text, like "RM5 off" or "100 g free"; an amount off in each language's own order (amountOff: "Diskaun RM5", "立减 RM5"). */
export function summaryOf(terms: { readonly benefit: BenefitShape }, format: MarketFormat): string {
  if (terms.benefit.kind === 'amount off') return t.voucher.amountOff(format.money(terms.benefit.sen));
  const { value, unit } = valueOf(terms, format);
  return terms.benefit.kind === 'free grams' ? `${value} ${unit.toLowerCase()}` : `${value} ${unit}`;
}

/** Weekdays as one short run each: "Mon–Fri", "Mon, Wed", or every day. */
export function daysOf(weekdays: readonly Weekday[]): string {
  const days = WEEKDAYS.filter((day) => weekdays.includes(day));
  if (days.length === 7) return t.voucher.everyDay;
  const runs: Weekday[][] = [];
  for (const day of days) {
    const last = runs.at(-1);
    const before = last?.at(-1);
    if (last !== undefined && before !== undefined && WEEKDAYS.indexOf(day) === WEEKDAYS.indexOf(before) + 1) last.push(day);
    else runs.push([day]);
  }
  return runs.map((run) => (run.length > 2 ? `${t.voucher.day[run[0] ?? 'mon']}–${t.voucher.day[run.at(-1) ?? 'mon']}` : run.map((day) => t.voucher.day[day]).join(', '))).join(', ');
}

export function whenOf(voucher: Pick<VoucherView, 'terms' | 'validFrom' | 'expiresAt'>, format: MarketFormat, now = Date.now()): readonly string[] {
  const { window } = voucher.terms;
  const days = window === null ? t.voucher.anyTime : window.hours === null ? daysOf(window.weekdays) : `${daysOf(window.weekdays)} ${window.hours.from}–${window.hours.until}`;
  const from = voucher.validFrom !== null && Date.parse(voucher.validFrom) > now ? [t.voucher.from(format.date(voucher.validFrom))] : [];
  const until = voucher.expiresAt === null ? t.voucher.noEnd : t.voucher.until(format.date(voucher.expiresAt));
  return [days, ...from, until];
}

export function rulesOf(terms: VoucherTerms, format: MarketFormat): readonly string[] {
  return [
    ...(terms.outlets === undefined ? (terms.brands === undefined ? [] : [t.voucher.brandOnly(terms.brands.map((at) => at.name))]) : [t.voucher.onlyAt(terms.outlets.map((at) => at.name))]),
    ...(terms.foodOnly ? [t.voucher.foodOnly] : []),
    ...(terms.orderTypes.length === 1 && terms.orderTypes[0] !== undefined ? [t.voucher.orderTypeOnly[terms.orderTypes[0]]] : []),
    ...(terms.minSpendSen === null ? [] : [t.voucher.minSpend(format.money(terms.minSpendSen))]),
    ...(terms.minSpendGrams === undefined ? [] : [t.voucher.minGrams(terms.minSpendGrams)]),
    t.voucher.onePerBill,
  ];
}

export function VoucherCard({ voucher, format, action }: { readonly voucher: VoucherView; readonly format: MarketFormat; readonly action?: ReactNode }) {
  const { value, unit } = valueOf(voucher.terms, format);
  return (
    <TicketCard
      testId="voucher"
      label={`${voucher.campaignName}: ${value} ${unit}`}
      value={value}
      unit={unit}
      title={voucher.campaignName}
      when={whenOf(voucher, format)}
      rules={rulesOf(voucher.terms, format)}
      {...(voucher.terms.conditions !== undefined && voucher.terms.conditions.length > 0 && {
        details: {
          summary: t.voucher.conditions,
          lines: voucher.terms.conditions,
        },
      })}
      {...(voucher.status !== 'usable' && {
        ended: t.voucher.status[voucher.status],
      })}
      action={action}
    />
  );
}

/** A voucher's terms on one line, for a ticket: when it can be used, then its rules. */
export function termsLineOf(voucher: Pick<VoucherView, 'terms' | 'validFrom' | 'expiresAt'>, format: MarketFormat): string {
  return [...whenOf(voucher, format), ...rulesOf(voucher.terms, format)].join(' · ');
}

/** An offer's terms on one line, for the catalogue: what it gives, how long it is good for, when, and its rules but one per bill. */
export function offerTermsOf(terms: VoucherTerms, format: MarketFormat): string {
  const { validity, window } = terms;
  const valid = validity.kind === 'days' ? t.voucher.goodFor(validity.days) : validity.kind === 'until' ? t.voucher.until(format.day(validity.date)) : t.voucher.noEnd;
  const when = window === null ? [] : [window.hours === null ? daysOf(window.weekdays) : `${daysOf(window.weekdays)} ${window.hours.from}–${window.hours.until}`];
  return [summaryOf(terms, format), valid, ...when, ...rulesOf(terms, format).filter((rule) => rule !== t.voucher.onePerBill)].join(' · ');
}
