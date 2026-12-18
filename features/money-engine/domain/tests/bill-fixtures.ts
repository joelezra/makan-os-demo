import { sen } from '@makan/contracts/client';
import type { BillInput, BillLineInput, BillMoney, DiscountInput } from '../values.ts';
import { priceBill } from '../values.ts';

/** Builders for the spec's cases (fnb-pos docs/spec/money-engine.md): every line SST 6% and charged unless a case says otherwise. */

const SST6 = { taxClass: 'service tax 6', rateBp: 600 } as const;
const SST8 = { taxClass: 'service tax 8', rateBp: 800 } as const;

type Extra = { readonly parentLineId?: string; readonly taxClass?: BillLineInput['taxClass']; readonly serviceCharge?: boolean };

export function item(lineId: string, unitPrice: number, extra: Extra = {}, count = 1): BillLineInput {
  return {
    lineId,
    parentLineId: extra.parentLineId ?? null,
    quantity: { kind: 'count', count, unitPrice: sen(unitPrice) },
    taxClass: extra.taxClass ?? SST6,
    serviceCharge: extra.serviceCharge ?? true,
  };
}

export function bowl(lineId: string, netGrams: number, senPer100g: number, extra: Extra = {}): BillLineInput {
  return {
    lineId,
    parentLineId: extra.parentLineId ?? null,
    quantity: { kind: 'weighed', netGrams, senPer100g: sen(senPer100g), minimumCharge: null },
    taxClass: extra.taxClass ?? SST6,
    serviceCharge: extra.serviceCharge ?? true,
  };
}

export function bill(lines: readonly BillLineInput[], over: Partial<Omit<BillInput, 'lines'>> = {}): BillInput {
  return {
    lines,
    discounts: over.discounts ?? ([] as readonly DiscountInput[]),
    serviceCharge: over.serviceCharge ?? { rateBp: 0, taxBase: 'outside' },
    tax: over.tax ?? { registered: true, display: 'exclusive' },
    rounding: over.rounding ?? 'nearest 5 sen',
    cashback: over.cashback ?? sen(0),
  };
}

export function priced(input: BillInput): BillMoney {
  const result = priceBill(input);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}

export const pick = <K extends keyof BillMoney['lines'][number]>(money: BillMoney, key: K): BillMoney['lines'][number][K][] => money.lines.map((line) => line[key]);

/** ADR 0002's worked bill, before its discount and charge. */
export const workedLines = [bowl('broth', 440, 690), item('lamb', 990), item('tea', 690), item('beer', 1750, { taxClass: SST8 })];

/** YGF invoice 66978. */
export const ygfLines = [bowl('s01', 440, 690), item('p03', 990), item('cp01', 690)];
