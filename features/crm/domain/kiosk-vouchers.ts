import { z } from 'zod';
import { deriveCommandId, type CommandId } from '@makan/contracts';
import { CardNamed, GiveCardBack, GiveVoucherBack, HoldVoucher, KeepDraftHolds, RedeemCardAtPayment, RedeemVoucherAtPayment, type CardReleaseReason, type VoucherReleaseReason } from './commands.ts';
import { VoucherHeld, type HeldVoucherTerms } from './events.ts';
import type { CloudCommandRun } from './kiosk-identify.ts';
import { MemberVouchersRow, memberVouchers } from './projections.ts';

/**
 * A member's vouchers and the cash voucher cards at the kiosk, as the kiosk
 * asks CRM through its cloud link (fnb-pos docs/spec/kiosk-vouchers.md
 * section 4): every call online only, under the command id the kiosk gives,
 * so a resend is a replay. None throws; no answer is `no answer`.
 */

/** A cloud read a kiosk runs as itself (the cloud link seam's `show`): never throws; `failed` when no rows came. */
export type CloudShowRun = (request: { readonly feature: string; readonly projection: string; readonly query: Readonly<Record<string, string | number | boolean>> }) => Promise<{ readonly outcome: 'rows'; readonly rows: readonly unknown[] } | { readonly outcome: 'failed'; readonly cause: string }>;

/** What CRM answered: done, refused with its reason, or nothing heard. */
export type KioskAnswer = { readonly outcome: 'accepted' } | { readonly outcome: 'refused'; readonly refusal: string } | { readonly outcome: 'no answer' };

/** What the kiosk's draft held: a member's voucher, or a cash voucher card by print run and serial. */
export type KioskHeld = { readonly kind: 'voucher'; readonly voucherId: string } | { readonly kind: 'card'; readonly card: z.input<typeof CardNamed> };

/** Why the draft lets it go, in CRM's words for that kind. */
export type KioskRelease = { readonly kind: 'voucher'; readonly voucherId: string; readonly reason: VoucherReleaseReason } | { readonly kind: 'card'; readonly card: z.input<typeof CardNamed>; readonly reason: CardReleaseReason };

const FEATURE = 'crm';

async function answered(run: CloudCommandRun, kind: string, body: unknown, commandId: string): Promise<KioskAnswer> {
  const answer = await run({ feature: FEATURE, kind, body, commandId });
  if (answer.outcome === 'failed') return { outcome: 'no answer' };
  return answer.outcome === 'refused' ? { outcome: 'refused', refusal: answer.refusal } : { outcome: 'accepted' };
}

/** The draft lets what it holds go (`give voucher back`, `give card back`). Safe to resend and safe to send late. */
export function giveBackAtKiosk(run: CloudCommandRun, draftId: string, held: KioskRelease, commandId: string): Promise<KioskAnswer> {
  return held.kind === 'voucher'
    ? answered(run, GiveVoucherBack.kind, { voucherId: held.voucherId, draftId, reason: held.reason }, commandId)
    : answered(run, GiveCardBack.kind, { card: held.card, draftId, reason: held.reason }, commandId);
}

/**
 * The command id a bill's discount is redeemed under, CRM's to say (D-026
 * addendum 15.3): one per kind, draft and receipt, whoever sends it, the
 * kiosk's own link or the cloud's backstop, so the second to arrive is a
 * replay of the first.
 */
export function redeemAtPaymentCommandId(kind: typeof RedeemVoucherAtPayment.kind | typeof RedeemCardAtPayment.kind, draftId: string, receiptNumber: string): CommandId {
  return deriveCommandId(kind, `${draftId}\n${receiptNumber}`);
}

/** The bill was issued: what the draft held is used, naming the receipt and what it took off before tax, under redeemAtPaymentCommandId. Safe to resend. */
export function redeemAtKiosk(run: CloudCommandRun, draftId: string, held: KioskHeld, bill: { readonly receiptNumber: string; readonly discountSen: number }): Promise<KioskAnswer> {
  const kind = held.kind === 'voucher' ? RedeemVoucherAtPayment.kind : RedeemCardAtPayment.kind;
  const body = held.kind === 'voucher' ? { voucherId: held.voucherId, draftId, ...bill } : { card: held.card, draftId, ...bill };
  return answered(run, kind, body, redeemAtPaymentCommandId(kind, draftId, bill.receiptNumber));
}

/** What a hold came to: held, with the terms the hold fixed (null when the draft already held it, a resend), refused with why, or no answer. */
export type KioskHold = { readonly outcome: 'held'; readonly terms: (HeldVoucherTerms & { readonly voucherId: string }) | null } | { readonly outcome: 'refused'; readonly refusal: string } | { readonly outcome: 'no answer' };

/** Hold one of the scanned member's vouchers for the draft (`hold voucher`), and read back the terms it prices with. */
export async function holdAtKiosk(run: CloudCommandRun, body: z.input<typeof HoldVoucher.schema>, commandId: string): Promise<KioskHold> {
  const answer = await run({ feature: FEATURE, kind: HoldVoucher.kind, body, commandId });
  if (answer.outcome === 'failed') return { outcome: 'no answer' };
  if (answer.outcome === 'refused') return { outcome: 'refused', refusal: answer.refusal };
  const held = answer.events.find((event) => event.kind === VoucherHeld.kind && event.kindVersion === VoucherHeld.kindVersion);
  const read = VoucherHeld.payload.safeParse(held?.payload);
  return { outcome: 'held', terms: read.success ? { voucherId: read.data.voucherId, ...read.data.terms } : null };
}

/** The kiosk's keep-alive for what its draft holds (`keep draft holds`), `paying` once its payment opens: `gone` when CRM says the draft holds nothing now. */
export async function keepAtKiosk(run: CloudCommandRun, draftId: string, paying: boolean, commandId: string): Promise<'kept' | 'gone' | 'no answer'> {
  const answer = await answered(run, KeepDraftHolds.kind, { draftId, paying }, commandId);
  if (answer.outcome === 'no answer') return 'no answer';
  return answer.outcome === 'accepted' ? 'kept' : 'gone';
}

/** One of the member's vouchers as the kiosk lists it: its terms, and whether another order holds it now. */
export interface KioskVoucher {
  readonly terms: HeldVoucherTerms & { readonly voucherId: string };
  readonly heldElsewhere: boolean;
}

/** The vouchers of the member this kiosk scanned for `draftId`, by that scan (`member-vouchers`), oldest first; `no answer` when the cloud gave no rows. */
export async function vouchersAtKiosk(show: CloudShowRun, identificationId: string, draftId: string): Promise<readonly KioskVoucher[] | 'no answer'> {
  const answer = await show({ feature: FEATURE, projection: memberVouchers.name, query: { identificationId } });
  if (answer.outcome === 'failed') return 'no answer';
  const row = MemberVouchersRow.safeParse(answer.rows[0]);
  if (!row.success) return answer.rows.length === 0 ? [] : 'no answer';
  return row.data.vouchers.map((voucher) => ({
    terms: { voucherId: voucher.voucherId, offer: voucher.offer, name: voucher.name, benefit: voucher.terms.benefit, faceSen: null, minSpendSen: voucher.terms.minSpendSen, minSpendGrams: voucher.terms.minSpendGrams ?? null, foodOnly: voucher.terms.foodOnly, orderTypes: voucher.terms.orderTypes },
    heldElsewhere: voucher.hold !== null && voucher.hold.draftId !== draftId,
  }));
}
