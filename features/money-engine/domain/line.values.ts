import { sen, type Sen } from '@makan/contracts/client';
import { halfUp, whole } from './arithmetic.values.ts';

/**
 * Slice 1 of the money engine (fnb-pos docs/spec/money-engine.md rules 3 and
 * 4): what one line costs before any discount, and the subtotal. Pure, so a
 * kiosk page prices a line with the same code the bill is issued with.
 */

type LineQuantity =
  | { readonly kind: 'count'; readonly count: number; readonly unitPrice: Sen }
  | {
      readonly kind: 'weighed';
      /** What the scale gave, never snapped or rounded (register row 9.6). */
      readonly netGrams: number;
      /** The base's tariff in sen per 100 g, the only tariff unit (ADR 0002 rule 1). */
      readonly senPer100g: Sen;
      /** The base's minimum charge, or null when it has none (default off). */
      readonly minimumCharge: Sen | null;
    };

export interface LineInput {
  readonly lineId: string;
  /** A priced choice or a combo component sits under its parent line. */
  readonly parentLineId: string | null;
  readonly quantity: LineQuantity;
}

export interface LineAmount {
  readonly lineId: string;
  readonly menuAmount: Sen;
  /** The weighed amount, kept beside a minimum charge that replaced it; null on a count line. */
  readonly weighedAmount: Sen | null;
  readonly minimumChargeApplied: boolean;
}

export type LineRefusal = { readonly refused: 'weighed line has no tariff'; readonly lineId: string };

/**
 * A count line is `count x unitPrice`. A weighed line is
 * `half_up(netGrams x senPer100g / 100)`, replaced by the minimum charge when
 * that is larger. A weighed line always charges by weight, inside a combo too:
 * a tariff of zero is refused, never priced (the RestoSuite RM0/kg combo bowl).
 */
export function lineAmount(line: LineInput): LineAmount | LineRefusal {
  const quantity = line.quantity;
  switch (quantity.kind) {
    case 'count': {
      const amount = whole(quantity.count, 'a count') * whole(quantity.unitPrice, 'a unit price');
      return { lineId: line.lineId, menuAmount: sen(amount), weighedAmount: null, minimumChargeApplied: false };
    }
    case 'weighed': {
      if (whole(quantity.senPer100g, 'a tariff') === 0) return { refused: 'weighed line has no tariff', lineId: line.lineId };
      const weighedAmount = halfUp(whole(quantity.netGrams, 'a weight in grams') * quantity.senPer100g, 100);
      const minimum = quantity.minimumCharge === null ? null : whole(quantity.minimumCharge, 'a minimum charge');
      const applied = minimum !== null && minimum > weighedAmount;
      return { lineId: line.lineId, menuAmount: applied ? sen(minimum) : weighedAmount, weighedAmount, minimumChargeApplied: applied };
    }
  }
}

/** The sum of the lines' menu amounts, before any discount, charge or tax. */
export function subtotal(lines: readonly LineAmount[]): Sen {
  return sen(lines.reduce((sum, line) => sum + line.menuAmount, 0));
}
