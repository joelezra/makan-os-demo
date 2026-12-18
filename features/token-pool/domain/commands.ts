import { z } from 'zod';
import { OUTLET_ID_GATE, OutletId, TokenNumber, defineCommand, type CommandOf } from '@makan/contracts';
import { MOST_NUMBER, NUMBER_RUN_PATTERN, STICKER_OUTPUTS, STICKER_SIDES_MM, TOKEN_CODE_PATTERN, TOKEN_KINDS } from './values.ts';

export const TokenKind = z.enum(TOKEN_KINDS);

export { TokenNumber };

/** A token's code, the text its QR holds after the kind's prefix: made by the decider, never typed. */
export const TokenCode = z.string().regex(TOKEN_CODE_PATTERN).brand<'TokenCode'>();
export type TokenCode = z.infer<typeof TokenCode>;

/** How many tokens one run asks for. Past MOST_PER_RUN the decider refuses `too many at once`, so the page can say the limit; the schema only bounds what a request carries. */
export const TokenCount = z.number().int().min(1).max(MOST_NUMBER);

export const MakeTokens = defineCommand({
  kind: 'make tokens',
  intent: "A manager makes buzzers or clips for an outlet's token pool by how many: each takes the lowest free number of its kind there and a fresh code for its QR. The command id makes a repeated request one run, with the same codes.",
  actorKinds: ['staff'],
  /** An owner, or an outlet manager of the outlet it names (staff-roles R6). */
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, kind: TokenKind, count: TokenCount }),
});

export const DeleteToken = defineCommand({
  kind: 'delete token',
  intent: 'A manager deletes one buzzer or clip, by its number: it leaves the pool, the kiosk refuses its sticker, and its number is free for the next one made.',
  actorKinds: ['staff'],
  /** An owner, or an outlet manager of the outlet it names (staff-roles R6). */
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, kind: TokenKind, number: TokenNumber }),
});

/** One number ("12") or a run of them, both ends included ("1-20"), the lower first: the numbers a print asks for, comma-separated on the CLI ("1-11,13-30"). */
export const NumberRun = z
  .string()
  .regex(NUMBER_RUN_PATTERN)
  .refine((run) => {
    const [from = 0, to = from] = run.split('-').map(Number);
    return to <= MOST_NUMBER && from <= to;
  }, 'a run goes from a lower number to a higher one, 999 at most')
  .brand<'NumberRun'>();

const StickerSide = z.literal(STICKER_SIDES_MM);

/** An A4 sheet (PDF) or one PNG per sticker (ZIP). */
export const StickerOutput = z.enum(STICKER_OUTPUTS);

export const PrintStickers = defineCommand({
  kind: 'print stickers',
  intent: "A manager has the stickers of an outlet's buzzers or clips drawn for printing, among the numbers asked, at the side picked, as an A4 sheet or PNG files. A number with no live token is skipped, never drawn: the event keeps the runs asked beside each token drawn by its number and code, so what was skipped is the numbers asked less those drawn, and the page draws exactly those tokens, so one deleted or made again since the page read the pool never prints with an old code. Whether paper came out is not known.",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, kind: TokenKind, numbers: z.array(NumberRun).min(1).max(MOST_NUMBER), sideMm: StickerSide, output: StickerOutput }),
});

export const commands = [MakeTokens, DeleteToken, PrintStickers] as const;
export type TokenPoolCommand = CommandOf<(typeof commands)[number]>;
