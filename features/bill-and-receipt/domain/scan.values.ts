import { CASH_CARD_QR_PREFIX, MEMBER_PASS_PATTERN } from '../../crm/domain/values.ts';
import { TOKEN_QR_PREFIX } from '../../token-pool/domain/values.ts';

/** A buzzer's or a clip's number, as printed beside its QR or typed: 1 to 999. */
export type TagNumber = number & { readonly __brand: 'TagNumber' };

/**
 * What a code under the kiosk's scanner is. A member pass carries nothing of
 * the pass: the pass is the member's sign-in, so it is never kept or shown.
 */
export type ScanRead =
  | { readonly kind: 'member QR' }
  | { readonly kind: 'voucher card' }
  | { readonly kind: 'buzzer'; readonly code: string }
  | { readonly kind: 'clip'; readonly code: string }
  | { readonly kind: 'unknown' };

/** What follows a buzzer's or a clip's prefix: its code, or an old sticker's number. Whether the outlet holds it is the kiosk's question (its token pool), not the router's. */
const AFTER_PREFIX = /^[0-9A-Z]{1,20}$/;

/** A tag number from its digits (leading zeros allowed), or null outside 1 to 999. */
export function parseTagNumber(digits: string): TagNumber | null {
  if (!/^\d{1,3}$/.test(digits)) return null;
  const number = Number(digits);
  return number >= 1 && number <= 999 ? (number as TagNumber) : null;
}

/** Route a scanned code: the first rule that matches wins, in this order. */
export function readScan(scanned: string): ScanRead {
  const code = scanned.trim();
  if (MEMBER_PASS_PATTERN.test(code)) return { kind: 'member QR' };
  if (code.toUpperCase().startsWith(CASH_CARD_QR_PREFIX)) return { kind: 'voucher card' };
  const upper = code.toUpperCase();
  for (const kind of ['buzzer', 'clip'] as const) {
    const rest = upper.slice(TOKEN_QR_PREFIX[kind].length);
    if (upper.startsWith(TOKEN_QR_PREFIX[kind]) && AFTER_PREFIX.test(rest)) return { kind, code: rest };
  }
  return { kind: 'unknown' };
}
