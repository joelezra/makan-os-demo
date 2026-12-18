import { z } from 'zod';
import { StockLocationId, defineProjection } from '@makan/contracts';
import { CorrectableKind, LineFigures, StockMovementCorrected } from './correction.ts';
import { CalendarDate, LineNumber, ListPage, StockMovementId } from './movement.ts';
import { BaseUnit, StockItemId } from './setup.ts';
import { OpeningBalanceRecorded, SupplierDeliveryRecorded } from './stock-in.ts';
import { WasteRecorded } from './waste.ts';

const FiguresLine = z.object({ lineNumber: LineNumber, stockItemId: StockItemId, baseUnit: BaseUnit, recorded: LineFigures, now: LineFigures });

const kindOf = {
  'opening balance recorded': CorrectableKind.enum['opening balance'],
  'supplier delivery recorded': CorrectableKind.enum['supplier delivery'],
  'waste recorded': CorrectableKind.enum.waste,
} as const;

/**
 * Each movement a correction may name (wms.md 4.7), as it now stands: its
 * lines as recorded and as they are after every correction since, and the
 * corrections that changed it, in order. What `correct stock movement`
 * judges a correction against, one row per movement, so a movement corrected
 * three times reads as one row.
 */
export const stockMovementFigures = defineProjection({
  name: 'stock-movement-figures',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each opening balance, supplier delivery and waste as it stands after its corrections: its kind, stock location and day, each line's stock item and base unit with its quantity in base units and cost in sen as recorded and as it now is, and the corrections that changed it, in order.",
  consumes: [OpeningBalanceRecorded, SupplierDeliveryRecorded, WasteRecorded, StockMovementCorrected],
  row: z.object({ movementId: StockMovementId, kind: CorrectableKind, stockLocationId: StockLocationId, day: CalendarDate, lines: z.array(FiguresLine), correctedBy: z.array(StockMovementId) }),
  query: z.object({ movementId: StockMovementId.optional(), stockLocationId: StockLocationId.optional(), ...ListPage }),
  keyOf: (event) => (event.kind === 'stock movement corrected' ? event.payload.correctsMovementId : event.payload.movementId),
  apply: (row, event) => {
    if (event.kind === 'stock movement corrected') {
      if (row === undefined) throw new Error(`wms: correction of ${event.payload.correctsMovementId}, a movement never recorded`);
      const changed = new Map(event.payload.lines.map((line) => [line.lineNumber, line.now]));
      return { ...row, lines: row.lines.map((line) => ({ ...line, now: changed.get(line.lineNumber) ?? line.now })), correctedBy: [...row.correctedBy, event.payload.movementId] };
    }
    const { movementId, stockLocationId, day, lines } = event.payload;
    return {
      movementId,
      kind: kindOf[event.kind],
      stockLocationId,
      day,
      lines: lines.map(({ lineNumber, stockItemId, baseUnit, baseUnits, costSen }) => ({ lineNumber, stockItemId, baseUnit, recorded: { baseUnits, costSen }, now: { baseUnits, costSen } })),
      correctedBy: [],
    };
  },
});

export const correctionProjections = [stockMovementFigures] as const;
