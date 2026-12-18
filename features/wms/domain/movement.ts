import { z } from 'zod';
import { Instant, LegalEntityId, MediaId, OutletId, StockLocationId, TRADING_MODES, type KindTraits } from '@makan/contracts';
import { BaseUnit, PackName, StockItemId } from './setup.ts';
import { MOST_LINE_SEN, MOST_LINE_UNITS, MOST_MOVEMENT_LINES, MOST_PACK_COUNT, MOST_PROOF, MOST_PROOF_KEPT, PROOF_KINDS, PROOF_SHOWS } from './stock-in.values.ts';

/**
 * One stock movement: an opening balance or a supplier delivery here, later a
 * transfer, waste or a count. The payload's own id, apart from the envelope's
 * command id: what a correction (#133), a supplier invoice line (#267) and
 * every projection name it by. A command's first movement takes the command's
 * id (recordIdOf), and a command that makes more (a transfer's two sides, an
 * import) derives each from it, so a retried command makes the same ids.
 */
export const StockMovementId = z.uuid().brand<'StockMovementId'>();

const SuggestionId = z.uuid().brand<'SuggestionId'>();

/** A date with no time: the day a movement happened, a supplier document's date, an expiry. */
export const CalendarDate = z.iso.date().brand<'CalendarDate'>();

export const TradingMode = z.enum(TRADING_MODES);

/** A quantity as keyed: whole base units. Zero passes the schema so the decider refuses it in plain words (`quantity of zero`). */
export const BaseUnitsGiven = z.number().int().min(0).max(MOST_LINE_UNITS);
export const BaseUnits = BaseUnitsGiven.min(1);

/** A line's cost: its total in sen before tax, what the supplier charged for it or what the opening stock is worth. RM 0.00 is a free line. The one figure stock value reads. */
export const CostSen = z.number().int().min(0).max(MOST_LINE_SEN);

/** A delivery line's place in its movement, from 1 in the order keyed: what a correction (#133) and a supplier invoice line point at. */
export const LineNumber = z.number().int().min(1).max(MOST_MOVEMENT_LINES);

/** The pack a line was keyed in, as the command gives it: its name on the item, and how many. A count of zero passes the schema so the decider refuses it in plain words (`quantity of zero`). */
export const PackGiven = z.object({ name: PackName, count: z.number().int().min(0).max(MOST_PACK_COUNT) });

/** The base units a pack held as they stood that day: a pack may change size later, and a kept line keeps the size it was keyed at. */
export const PerPack = z.number().int().min(1).max(MOST_LINE_UNITS);

/** The pack a line was keyed in, as kept: its name, its base units as they stood that day, and how many. */
export const Keyed = z.object({ pack: PackName, perPack: PerPack, count: z.number().int().min(1).max(MOST_PACK_COUNT) });

const ProofPiece = z
  .object({ mediaId: MediaId, kind: z.enum(PROOF_KINDS), shows: z.enum(PROOF_SHOWS).nullable(), lineNumber: LineNumber.nullable() })
  .refine((piece) => piece.kind === 'photo' || piece.shows === null, { path: ['shows'], message: 'a voice message shows nothing' });

const eachMediumOnce = (proof: readonly { mediaId: string }[]) => new Set(proof.map((piece) => piece.mediaId)).size === proof.length;

/**
 * A movement's proof as kept, in the order taken: empty until #409 lands.
 * Bounded only for the event's size (MOST_PROOF_KEPT, D-068); how much a
 * person may give is the commands' rule (ProofGiven), so a new rule needs no
 * new event version.
 */
export const Proof = z.array(ProofPiece).max(MOST_PROOF_KEPT).refine(eachMediumOnce, { message: 'each medium once' });

/** A movement's proof as a person gives it: at most 10 photos and one voice message on the movement (Joel, task #409; D-068). */
export const ProofGiven = z
  .array(ProofPiece)
  .max(MOST_PROOF.photo + MOST_PROOF.voice)
  .refine(eachMediumOnce, { message: 'each medium once' })
  .refine((proof) => PROOF_KINDS.every((kind) => proof.filter((piece) => piece.kind === kind).length <= MOST_PROOF[kind]), { message: 'at most 10 photos and one voice message' });

/** Proof of a line names a line of the movement. */
export const proofOfItsLines = (moved: { proof: readonly { lineNumber: number | null }[]; lines: readonly unknown[] }) => moved.proof.every((piece) => piece.lineNumber === null || piece.lineNumber <= moved.lines.length);

/**
 * A line of any movement: its number in the movement, the item, its quantity
 * in base units and the base unit it is in, its cost in sen (the line's total
 * before tax), and the pack it was keyed in, or none. The base unit is
 * stamped from the item when decided (decision D-068): an item's base unit
 * changes through `change stock item` and the stock list import, held only
 * by the decider's `base unit in use` once it has moved, so a kept line never
 * leans on today's item to say what its quantity counts.
 */
export const MovementLine = z.object({ lineNumber: LineNumber, stockItemId: StockItemId, baseUnits: BaseUnits, baseUnit: BaseUnit, costSen: CostSen, keyed: Keyed.nullable() });

/** Lines numbered 1, 2, 3 in the order kept, so a line number names one line. */
export const numbered = (lines: readonly { lineNumber: number }[]) => lines.every((line, index) => line.lineNumber === index + 1);

/**
 * What every stock movement states (see the head of this file).
 * `legalEntityId` is required: the logic waits on PR 495 (board task #371),
 * which gives a location's legal entity on a day (D-054), so no movement is
 * emitted before it lands. Reserved for phone receiving (decision D-067,
 * board task #409; nothing of it built): its photo and voice `proof`; the
 * `suggestionId` the person approved, if any (the actor is who approved);
 * and `receivedAt`, when it was taken in at the door, apart from its day and
 * from when it was keyed. Empty and null until then; a transfer, waste and a
 * count carry them too.
 */
export const MovementFields = z.object({
  movementId: StockMovementId,
  stockLocationId: StockLocationId,
  outletId: OutletId.nullable(),
  trading: TradingMode,
  legalEntityId: LegalEntityId,
  day: CalendarDate,
  proof: Proof,
  suggestionId: SuggestionId.nullable(),
  receivedAt: Instant.nullable(),
});

/**
 * A stock movement's kind: group scope, as every WMS event (a movement names
 * its stock location, and whether it is a test location is its own `trading`
 * stamp, which every report reads to keep a test location's stock out, wms.md
 * 2.8), and a money kind, since it carries sen (ADR 0005 A.3, decision
 * D-068): the store refuses one without the money-rules version it was
 * costed under (ADR 0002 rule 10), which the decider stamps. Every later
 * movement kind takes it.
 */
export const STOCK_MOVEMENT_KIND = { scope: 'group', stationRaised: false, salePath: false, money: true } as const satisfies KindTraits;

/**
 * A list's page: at most `limit` rows (100 when it names none) after the row
 * keyed `after`. Declared on the query, since the cloud reads a query string
 * against it (packages/cloud/src/http/queries.ts): undeclared, `?limit=500`
 * is dropped and a reader stops at 100 rows without knowing (decision D-068;
 * the set-up lists' pattern, PR 513).
 */
export const ListPage = { limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() };

/** An item's running total at a location: whole base units and sen, below zero only when sales used more than was on hand under the `below zero` rule, until a count or a delivery brings it back. */
export const Position = z.object({ baseUnits: z.number().int(), valueSen: z.number().int() });
