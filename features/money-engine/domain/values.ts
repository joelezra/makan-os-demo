import { defineRoutes } from '@makan/contracts/client';

/**
 * The values entry: the money engine (fnb-pos docs/spec/money-engine.md),
 * pure and bundle-safe (rule R20), so a kiosk page and the bill share one
 * arithmetic. Money has no pages.
 */
export const routes = defineRoutes({});

export { lineAmount, subtotal, type LineAmount, type LineInput } from './line.values.ts';
export { allocate } from './arithmetic.values.ts';
export { MONEY_RULES_VERSION, priceBill, type BillInput, type BillLineInput, type BillMoney, type DiscountInput } from './bill.values.ts';
export { refund, type RefundMoney, type RefundPick } from './refund.values.ts';
