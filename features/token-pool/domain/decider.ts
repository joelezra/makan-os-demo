import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { GROUP_ROW, accept, businessDayAt, deciderFor, marketAt, refuse, row, type Instant } from '@makan/contracts';
import { market, outlets, type OutletRow } from '../../organisation/domain/index.ts';
import type { TokenCode, TokenNumber } from './commands.ts';
import { StickersPrinted, TokenDeleted, TokensMade } from './events.ts';
import type { declared } from './manifest.ts';
import { poolKey, tokenPool } from './projections.ts';
import { MOST_PER_RUN, lowestFree, type TokenKind } from './values.ts';

const { on, define } = deciderFor<typeof declared>();

/** Crockford base32: no I, L, O or U, so a code read aloud or off a worn sticker is never mistaken. */
const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * The code of the token a command makes under `number`: 12 base32 characters
 * (60 bits) of sha256 over the group, the outlet and the command id, which
 * the shell mints from a secure random source. A retried command makes the
 * same codes; a new command, even for a number made before, makes new ones,
 * and the same command id at another group or outlet makes others.
 */
export function tokenCodeOf(at: { readonly groupId: string; readonly outletId: string }, commandId: string, kind: TokenKind, number: number): TokenCode {
  const bytes = sha256(utf8ToBytes(`token:${at.groupId}:${at.outletId}:${commandId}:${kind}:${String(number)}`));
  let code = '';
  for (let at = 0; at < 12; at += 1) code += BASE32.charAt((bytes[at] ?? 0) % 32);
  return code as TokenCode;
}

/** The outlet and the business day an outlet-scoped event belongs to, in the outlet's own market. */
function atOutlet(outlet: OutletRow, at: Instant, groupMarket: Parameters<typeof marketAt>[1]) {
  const local = marketAt(outlet, groupMarket);
  return { outletId: outlet.outletId, businessDay: businessDayAt(at, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: outlet.reportingHour }) };
}

function numbersIn(runs: readonly string[]): ReadonlySet<number> {
  const numbers = new Set<number>();
  for (const run of runs) {
    const [from = 0, to = from] = run.split('-').map(Number);
    for (let number = from; number <= to; number += 1) numbers.add(number);
  }
  return numbers;
}

const load = (command: { body: { outletId: string; kind: TokenKind } }) => ({
  outlet: row(outlets, command.body.outletId),
  pool: row(tokenPool, poolKey(command.body.outletId, command.body.kind)),
  market: row(market, GROUP_ROW),
});

/**
 * Pure: state in through `load`, a decision out (fnb-pos
 * docs/spec/token-pool-page.md round 3, T1 and T2). The pool row holds the
 * live tokens, so the free numbers are the rest of 1 to 999.
 */
export const decider = define({
  'make tokens': on('make tokens', {
    load,
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const { kind, count } = command.body;
      if (count > MOST_PER_RUN) return refuse('too many at once', { most: MOST_PER_RUN });
      const numbers = lowestFree((state.pool?.tokens ?? []).map((token) => token.number), count);
      if (numbers.length < count) return refuse('not enough numbers', { free: numbers.length });
      const at = { groupId: command.groupId, outletId: state.outlet.outletId };
      const tokens = numbers.map((number) => ({ number: number as TokenNumber, code: tokenCodeOf(at, command.commandId, kind, number) }));
      return accept([TokensMade.emit({ kind, tokens }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'delete token': on('delete token', {
    load,
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const { kind, number } = command.body;
      const token = state.pool?.tokens.find((held) => held.number === number);
      if (token === undefined) return refuse('no such token');
      return accept([TokenDeleted.emit({ kind, number, code: token.code }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'print stickers': on('print stickers', {
    load,
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const { kind, numbers, sideMm, output } = command.body;
      const asked = numbersIn(numbers);
      const tokens = (state.pool?.tokens ?? []).filter((token) => asked.has(token.number)).sort((a, b) => a.number - b.number);
      if (tokens.length === 0) return refuse('nothing to print');
      return accept([StickersPrinted.emit({ kind, asked: numbers, tokens, sideMm, output }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),
});
