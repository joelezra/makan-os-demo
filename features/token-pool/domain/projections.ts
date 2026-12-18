import { z } from 'zod';
import { Instant, OutletId, StaffId, defineProjection } from '@makan/contracts';
import { NumberRun, StickerOutput, TokenKind } from './commands.ts';
import { DrawnSideMm, MadeToken, StickersPrinted, TokenDeleted, TokensMade } from './events.ts';
import type { TokenKind as Kind } from './values.ts';

/** The row key of one kind at one outlet. */
export const poolKey = (outletId: string, kind: Kind): string => `${outletId}:${kind}`;

/**
 * One row per outlet and kind: its live tokens, each its number and code, in
 * number order. A deleted token leaves the list, so its number is free and
 * its code is no longer accepted. The kiosk checks a scanned code against
 * this row (token-pool-page.md section 5).
 */
export const tokenPool = defineProjection({
  name: 'token-pool',
  // A test outlet sets up its own pool; rows are per outlet, so none reaches a live one.
  trading: 'all',
  intent: "Each outlet's live buzzers and clips: the number on each sticker and the code its QR holds.",
  // An outlet manager reads their own outlets' pools: they make, delete and print there too (staff-roles R6).
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  consumes: [TokensMade, TokenDeleted],
  row: z.object({ outletId: OutletId, kind: TokenKind, tokens: z.array(MadeToken) }),
  keyOf: (event) => poolKey(event.outletId, event.payload.kind),
  apply: (row, event) => {
    const { kind } = event.payload;
    const tokens = row?.tokens ?? [];
    switch (event.kind) {
      case 'tokens made':
        return { outletId: event.outletId, kind, tokens: [...tokens, ...event.payload.tokens].sort((a, b) => a.number - b.number) };
      case 'token deleted':
        return { outletId: event.outletId, kind, tokens: tokens.filter((token) => token.code !== event.payload.code) };
    }
  },
});

const stickerPrints = defineProjection({
  name: 'sticker-prints',
  trading: 'all',
  intent: 'Every print of stickers at an outlet: the runs of numbers asked, the tokens drawn by number and code, the side, the output, who printed and when.',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  consumes: [StickersPrinted],
  row: z.object({ outletId: OutletId, kind: TokenKind, asked: z.array(NumberRun), tokens: z.array(MadeToken), sideMm: DrawnSideMm, output: StickerOutput, by: StaffId.nullable(), at: Instant }),
  keyOf: (event) => event.eventId,
  apply: (_row, event) => ({
    outletId: event.outletId,
    kind: event.payload.kind,
    asked: event.payload.asked,
    tokens: event.payload.tokens,
    sideMm: event.payload.sideMm,
    output: event.payload.output,
    by: event.actor.kind === 'staff' ? event.actor.staffId : null,
    at: event.eventTime,
  }),
});

export const projections = [tokenPool, stickerPrints] as const;
