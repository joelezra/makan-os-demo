import { CARD_CODE_PATTERN, RECORD_ID_PATTERN } from '../domain/values.ts';

/** A printed card, by its print run and its code. */
export type PrintedCard = { readonly printRun: string; readonly card: string };

/** What a scanned link claims besides its campaign's source: a voucher station's draw (`?d=`), or a printed card (`?b=` its print run, `?c=` its code). */
export type Claim = { readonly draw: string } | PrintedCard;

/** The printed card a claim is, if it is one. */
export const printedCardOf = (claim: Claim | null): PrintedCard | undefined => (claim !== null && 'card' in claim ? claim : undefined);

export function claimOf(query: URLSearchParams): Claim | null {
  const draw = query.get('d');
  if (draw !== null && RECORD_ID_PATTERN.test(draw)) return { draw };
  const printRun = query.get('b');
  const card = query.get('c')?.toUpperCase() ?? null;
  if (printRun !== null && RECORD_ID_PATTERN.test(printRun) && card !== null && CARD_CODE_PATTERN.test(card)) return { printRun, card };
  return null;
}

/** The voucher a voucher's own QR names beside its campaign's source tag (`?v=`, an offer id); null for the campaign's link. */
export function voucherOf(query: URLSearchParams): string | null {
  const offer = query.get('v');
  return offer !== null && RECORD_ID_PATTERN.test(offer) ? offer : null;
}

/** The same claim as link parameters, to carry it on to another page. */
export const claimQuery = (claim: Claim): Record<string, string> => ('draw' in claim ? { d: claim.draw } : { b: claim.printRun, c: claim.card });

/**
 * The withheld word the join page hands the member page when a sign-in through a campaign's link or a voucher's
 * own QR gave nothing as already entered: only a campaign set to one voucher per member withholds that way.
 */
export const CAMPAIGN_TAKEN = 'campaign taken';

/**
 * A kiosk bill's cashback code, as the paid screen's QR carries it: after `#`,
 * so the code never reaches a server log or a referrer. The join page passes
 * it on to the member page, which adds the cashback (journey crm.cashback-claim).
 */
export function cashbackCodeOf(hash: string): string | null {
  const code = hash.replace(/^#/, '').toUpperCase();
  return CARD_CODE_PATTERN.test(code) ? code : null;
}

/** The address's cashback code as a fragment to carry on, or nothing. */
export function cashbackFragment(): string {
  const code = cashbackCodeOf(location.hash);
  return code === null ? '' : `#${code}`;
}
