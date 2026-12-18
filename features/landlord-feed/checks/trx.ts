/** TRX's card columns but MyDebit's: what an owner who forgot one scheme sends. */
const CARDS_BUT_MYDEBIT = { visa: 'visa', mastercard: 'mastercard', amex: 'amex', diners: 'othersamount', jcb: 'othersamount', unionpay: 'othersamount', unknown: 'othersamount' } as const;

/**
 * TRX's terms (Tangent SalesHourly, design 2026-12-03): Visa, Mastercard and
 * Amex in their own columns, Touch 'n Go in `tng`, every other card scheme,
 * wallet and cashback in `othersamount`; gross turnover is net sales with
 * service charge, without rounding, refunds deducted.
 */
export const TRX_TENDER_CODES = {
  cards: { ...CARDS_BUT_MYDEBIT, mydebit: 'othersamount' } as const,
  wallets: [{ walletName: 'TNGWALLET', code: 'tng' as const }],
  anyOtherWallet: 'othersamount' as const,
  cashback: 'othersamount' as const,
};

/** TRX's tender codes with MyDebit left out: refused `tender code missing`. */
export const TRX_WITHOUT_MYDEBIT = { ...TRX_TENDER_CODES, cards: CARDS_BUT_MYDEBIT };

export const TRX_GROSS_TURNOVER = { from: 'net sales', serviceCharge: 'in', rounding: 'out', refunds: 'deduct' } as const;
