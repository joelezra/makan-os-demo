import { z } from 'zod';
import { OPERATIONS_GATE, defineCommand, defineEvent } from '@makan/contracts';
import { CORRECTABLE_KINDS, MOST_CORRECTION_REASON_CHARS } from './correction.values.ts';
import { BaseUnitsGiven, CostSen, LineNumber, MovementFields, STOCK_MOVEMENT_KIND, StockMovementId } from './movement.ts';
import { BaseUnit, StockItemId } from './setup.ts';
import { NO_HIDDEN_CHARACTER } from './setup.values.ts';
import { MOST_MOVEMENT_LINES } from './stock-in.values.ts';
import { STOCK_CHANGES } from './transfer.values.ts';

/** The kind of movement a correction names: one that came in, or waste. */
export const CorrectableKind = z.enum(CORRECTABLE_KINDS);

/** Why a movement was corrected, as the person keyed it: kept with the correction and shown beside it. */
export const CorrectionReason = z.string().trim().min(1).max(MOST_CORRECTION_REASON_CHARS).regex(NO_HIDDEN_CHARACTER, 'no control or invisible characters').brand<'CorrectionReason'>();

/** A line's quantity in base units and its cost in sen, as it was or as it now is. */
export const LineFigures = z.object({ baseUnits: BaseUnitsGiven, costSen: CostSen });

const eachLineOnce = (lines: readonly { lineNumber: number }[]) => new Set(lines.map((line) => line.lineNumber)).size === lines.length;

const CorrectStockMovement = defineCommand({
  kind: 'correct stock movement',
  intent:
    "An owner or an operations manager corrects a stock movement keyed wrong (wms.md 4.7): it names the movement, why, and each line to change with what it should have said, its quantity in base units and, on stock that came in, its cost in sen (none keeps the line's unit cost as recorded, its cost following the quantity, half up). The original stays as it was keyed and readable; the correction is a movement of its own that says what each line was and now is, and stock on hand, the stock months and the waste list follow it. It lands on the original's day, or today when that stock month is closed there. A line keyed against the wrong item is corrected to zero and the right one keyed as a new record. An opening balance, a supplier delivery and waste can be corrected; waste's cost always follows its quantity at the cost it left at, and waste a manager had signed off waits on a sign-off again, the earlier one kept (`waste sign-off reopened`). Where the item was counted there on or after the original's day, the count stands and stock on hand does not move. Refused, with nothing recorded: a movement the group does not have; one of another kind (a transfer, a transfer difference, a count, a correction), or a cost given on waste; a line the movement does not have; a correction that changes nothing; one that takes more than the location has on hand, or more value than it holds; an outlet trading under no legal entity on the day it lands.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({
    movementId: StockMovementId,
    reason: CorrectionReason,
    lines: z
      .array(z.object({ lineNumber: LineNumber, baseUnits: BaseUnitsGiven, costSen: CostSen.nullable().default(null) }))
      .min(1)
      .max(MOST_MOVEMENT_LINES)
      .refine(eachLineOnce, { message: 'each line once' }),
  }),
});

export const correctionCommands = [CorrectStockMovement] as const;

const CorrectionLine = z
  .object({
    lineNumber: LineNumber,
    stockItemId: StockItemId,
    baseUnit: BaseUnit,
    was: LineFigures,
    now: LineFigures,
    changeBaseUnits: z.number().int(),
    changeSen: z.number().int(),
    stockChange: z.enum(STOCK_CHANGES),
  })
  .refine((line) => line.changeBaseUnits === line.now.baseUnits - line.was.baseUnits && line.changeSen === line.now.costSen - line.was.costSen, { message: 'the change is now less was' });

/**
 * A correction, as a movement of its own at the original's stock location:
 * the movement it corrects and its kind, why, and each line changed with
 * what it was and now is and the signed change, now less was. Stock moves by
 * that change on stock that came in, and against it on waste; not at all on
 * a line whose stock change is none, where a count since stands.
 */
export const StockMovementCorrected = defineEvent({
  kind: 'stock movement corrected',
  version: 1,
  intent:
    "A stock movement keyed wrong, corrected: the movement it corrects and its kind, the reason, and each line changed with its stock item, base unit, quantity in base units and cost in sen as it was and as it now is, the change (now less was), and whether stock on hand there goes up, down or not at all (not where the item was counted there since the original's day); on the original's day, or the day it was keyed when that stock month was closed, stamped with the location's outlet, trading mode and legal entity.",
  payload: MovementFields.extend({
    correctsMovementId: StockMovementId,
    correctsMovementKind: CorrectableKind,
    reason: CorrectionReason,
    lines: z.array(CorrectionLine).min(1).max(MOST_MOVEMENT_LINES).refine(eachLineOnce, { message: 'each line once' }),
  }),
  traits: STOCK_MOVEMENT_KIND,
});

export const correctionEvents = [StockMovementCorrected] as const;

/** Every refusal names the rule, and its detail the value that broke it. Nothing of a refused correction lands. */
export const correctionCommandEntries = {
  'correct stock movement': {
    command: CorrectStockMovement,
    emits: ['stock movement corrected', 'waste sign-off reopened'],
    refuses: ['unknown stock movement', 'stock movement cannot be corrected', 'not a line of the stock movement', 'correction changes nothing', 'more than on hand', 'no legal entity'],
  },
} as const;

export const correctionEventEntries = {
  'stock movement corrected': StockMovementCorrected,
} as const;

/** How a correction moves stock on hand: with its change on stock that came in, against it on waste. */
export const correctionSign = (kind: z.infer<typeof CorrectableKind>) => (kind === 'waste' ? -1 : 1);
