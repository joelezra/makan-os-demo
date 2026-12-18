import { TOKEN_NUMBER_MOST, defineRoutes } from '@makan/contracts/client';

/**
 * token-pool's values entry: facts code outside the domain reads by value
 * (the page, the checks, the kiosk's scan), with no zod (rule R20).
 * commands.ts builds its schemas on these, so the page, the kiosk and the
 * decider cannot disagree. The route is the command center's Kiosk page
 * (fnb-pos docs/spec/token-pool-page.md section 4).
 */
export const routes = defineRoutes({
  pool: { path: '/kiosk/buzzers-and-clips', access: 'staff', intent: "A manager makes an outlet's buzzers and clips by how many, deletes one by its number, and prints their QR stickers as an A4 sheet or PNG files." },
});

/** What a token is: a buzzer handed to the diner, or a clip on a bowl's rim (CONTEXT.md, order identity token). */
export const TOKEN_KINDS = ['buzzer', 'clip'] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];

/** The highest number a token may carry: the label printed beside its QR is 1 to 3 digits. */
export const MOST_NUMBER = TOKEN_NUMBER_MOST;

/** The most tokens one `make tokens` makes (token-pool-page.md T1). */
export const MOST_PER_RUN = 200;

/** A sticker's side in millimetres, picked on each print (token-pool-page.md section 3): no 20 mm, its number would stand 3 mm, too small to read at arm's length. */
export const STICKER_SIDES_MM = [25, 30, 40, 50] as const;

/** What a print makes: an A4 sheet of stickers (a PDF) or one PNG file per sticker (a ZIP), token-pool-page.md T3. The `stickers printed` event keeps one, so this list only grows: a value removed would stop old events parsing (a label roll later is a new value). */
export const STICKER_OUTPUTS = ['sheet', 'png'] as const;

/** Which numbers a print asks for: one number ("12") or a run from one to another, both included ("1-20"), never a leading zero. */
export const NUMBER_RUN_PATTERN = /^[1-9][0-9]{0,2}(-[1-9][0-9]{0,2})?$/;

/** What a token's QR text starts with, by kind; its code follows (fnb-pos docs/spec/station-scan-codes.md). */
export const TOKEN_QR_PREFIX = { buzzer: 'KM-BZ-', clip: 'KM-CL-' } as const satisfies Readonly<Record<TokenKind, string>>;

/** A token's code: 12 characters of Crockford base32, upper case, made fresh for every new token (token-pool-page.md T1, section 5). */
export const TOKEN_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{12}$/;

/** The `count` lowest numbers of 1 to MOST_NUMBER that `taken` does not hold, in order; fewer when fewer are free. */
export function lowestFree(taken: readonly number[], count: number): readonly number[] {
  const held = new Set(taken);
  const free: number[] = [];
  for (let number = 1; number <= MOST_NUMBER && free.length < count; number += 1) if (!held.has(number)) free.push(number);
  return free;
}

/** A token's QR text: its kind's prefix and its code. */
export const tokenQr = (kind: TokenKind, code: string): string => `${TOKEN_QR_PREFIX[kind]}${code}`;

/** What a scanned text is when it is a token's QR: its kind and its code, read in any case; null for anything else. */
export function readTokenQr(text: string): { readonly kind: TokenKind; readonly code: string } | null {
  const upper = text.trim().toUpperCase();
  for (const kind of TOKEN_KINDS) {
    const prefix = TOKEN_QR_PREFIX[kind];
    if (upper.startsWith(prefix) && TOKEN_CODE_PATTERN.test(upper.slice(prefix.length))) return { kind, code: upper.slice(prefix.length) };
  }
  return null;
}

/** One outlet's tokens of one kind, as the `token-pool` projection holds them. */
export interface PoolTokens {
  readonly outletId: string;
  readonly kind: TokenKind;
  readonly tokens: readonly { readonly number: number; readonly code: string }[];
}

/** The tokens of `kind` live at `outletId`, in number order: none when the outlet has none of that kind. */
export const liveTokens = (pools: readonly PoolTokens[], outletId: string, kind: TokenKind): PoolTokens['tokens'] => pools.find((pool) => pool.outletId === outletId && pool.kind === kind)?.tokens ?? [];

/** Numbers as runs of consecutive ones, for "1 to 11, 13 to 30". */
export function rangesOf(numbers: readonly number[]): readonly { readonly from: number; readonly to: number }[] {
  const runs: { from: number; to: number }[] = [];
  for (const number of [...numbers].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last !== undefined && number === last.to + 1) last.to = number;
    else runs.push({ from: number, to: number });
  }
  return runs;
}
