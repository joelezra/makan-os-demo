import { z } from 'zod';
import { OUTLET_KIND, defineEvent, type EventOf } from '@makan/contracts';
import { NumberRun, StickerOutput, TokenCode, TokenKind, TokenNumber } from './commands.ts';
import { MOST_NUMBER, MOST_PER_RUN } from './values.ts';

/** One token as made: the number printed on its sticker and the code its QR holds. */
export const MadeToken = z.object({ number: TokenNumber, code: TokenCode });

export const TokensMade = defineEvent({
  kind: 'tokens made',
  version: 1,
  intent: "Buzzers or clips joined the outlet's token pool, each with the lowest number that was free and a fresh code; the staff member is the actor.",
  payload: z.object({ kind: TokenKind, tokens: z.array(MadeToken).min(1).max(MOST_PER_RUN) }),
  traits: OUTLET_KIND,
});

export const TokenDeleted = defineEvent({
  kind: 'token deleted',
  version: 1,
  intent: "A buzzer or clip left the outlet's token pool: its code is no longer accepted and its number is free; the staff member is the actor.",
  payload: z.object({ kind: TokenKind, number: TokenNumber, code: TokenCode }),
  traits: OUTLET_KIND,
});

/** A drawn sticker's side in millimetres: its own bound, not today's menu (STICKER_SIDES_MM), so a size dropped from the menu never stops an old event parsing; no square sticker is wider than an A4 sheet. */
export const DrawnSideMm = z.number().int().min(1).max(210);

export const StickersPrinted = defineEvent({
  kind: 'stickers printed',
  version: 1,
  intent: "Stickers of the outlet's live buzzers or clips were drawn for printing, at the side and as the output picked: the runs of numbers asked, and each token drawn by the number on its sticker and the code its QR holds, in number order; a number asked and not drawn was skipped, having no live token. The staff member is the actor. Whether paper came out is not known: PNG files print nothing by themselves, and a sheet may never reach a printer. A token drawn before is drawn again by a later event of its code.",
  payload: z.object({ kind: TokenKind, asked: z.array(NumberRun).min(1).max(MOST_NUMBER), tokens: z.array(MadeToken).min(1).max(MOST_NUMBER), sideMm: DrawnSideMm, output: StickerOutput }),
  traits: OUTLET_KIND,
});

/**
 * Read only: the kinds of the pool's first shape (add, retire, restore),
 * which a store may still hold. No command emits them and no projection
 * folds them: a token added then has no code, so it is never accepted at a
 * kiosk (token-pool-page.md round 3).
 */
/** A run of tokens joined the outlet's pool: every number from `first` to `last`, both included, the next after the highest ever added. */
export const TokensAdded = defineEvent({
  kind: 'tokens added',
  version: 1,
  intent: "Buzzers or clips joined the outlet's token pool: every number from the first to the last, which is now the highest of that kind there.",
  payload: z.object({ kind: TokenKind, first: TokenNumber, last: TokenNumber }),
  traits: OUTLET_KIND,
});

export const TokenRetired = defineEvent({
  kind: 'token retired',
  version: 1,
  intent: "A buzzer or clip of the outlet's pool was taken out of circulation, lost or broken; the staff member is the actor.",
  payload: z.object({ kind: TokenKind, number: TokenNumber }),
  traits: OUTLET_KIND,
});

export const TokenRestored = defineEvent({
  kind: 'token restored',
  version: 1,
  intent: 'A retired buzzer or clip is in use again under the same number; the staff member is the actor.',
  payload: z.object({ kind: TokenKind, number: TokenNumber }),
  traits: OUTLET_KIND,
});

export const events = [TokensMade, TokenDeleted, StickersPrinted, TokensAdded, TokenRetired, TokenRestored] as const;
export type TokenPoolEvent = EventOf<(typeof events)[number]>;
