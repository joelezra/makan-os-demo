import type { z } from 'zod';
import { GROUP_ROW, accept, deciderFor, refuse, recordIdOf, row, type CommandId, type Instant, type RowOf } from '@makan/contracts';
import { market, type OutletRow } from '../../organisation/domain/index.ts';
import { EMPTY } from './ledger.ts';
import { StockMovementCorrected, correctionSign, type CorrectionReason } from './correction.ts';
import type { declared } from './manifest.ts';
import { stockMovementFigures } from './movement-figures.ts';
import { NO_ROW, STOCK_COSTING, closedFault, legalEntityFault, movementAt, outletOf, placeOf, present, todayAt, type LocationRow } from './movement-decide.ts';
import { stockLocations } from './setup.ts';
import { stockMovements, stockOnHand } from './stock-in.ts';
import { stockMonths } from './stock-month.ts';
import { WasteSignOffReopened, wasteRecords } from './waste.ts';

const { on } = deciderFor<typeof declared>();

const scaled = (recorded: { baseUnits: number; costSen: number }, baseUnits: number) =>
  recorded.baseUnits === 0 ? null : Number((2n * BigInt(recorded.costSen) * BigInt(baseUnits) + BigInt(recorded.baseUnits)) / (2n * BigInt(recorded.baseUnits)));

/** What a correction loads, in three steps: the movement as it now stands, then its stock location, stock on hand and stock months there, then the outlet it is at. */
export const correctionLoads = {
  load: (movementId: string) => ({ listed: row(stockMovements, movementId), figures: row(stockMovementFigures, movementId), market: row(market, GROUP_ROW) }),
  thenLoad: (figures: RowOf<typeof stockMovementFigures> | undefined) => {
    const stockLocationId = figures?.stockLocationId ?? NO_ROW;
    return { location: row(stockLocations, stockLocationId), held: row(stockOnHand, stockLocationId), months: row(stockMonths, stockLocationId) };
  },
  lastLoad: (location: LocationRow | undefined) => outletOf(location),
};

interface CorrectionState {
  readonly figures: RowOf<typeof stockMovementFigures>;
  readonly market: RowOf<typeof market> | undefined;
  readonly location: LocationRow | undefined;
  readonly held: RowOf<typeof stockOnHand> | undefined;
  readonly months: RowOf<typeof stockMonths> | undefined;
  readonly outlet: OutletRow | undefined;
}

interface CorrectionGiven {
  readonly reason: z.infer<typeof CorrectionReason>;
  readonly lines: readonly { readonly lineNumber: number; readonly baseUnits: number; readonly costSen: number | null }[];
}

/**
 * A correction of a movement as it now stands, after any earlier correction,
 * so a second correction changes what the first left; a count since the
 * original's day stands, as it does for a transfer difference. Its refusals
 * after the movement and its lines are known, in the manifest's order; or
 * the correction to emit, under the command's own id.
 */
export function correctionOf(state: CorrectionState, given: CorrectionGiven, command: { readonly commandId: CommandId; readonly issuedAt: Instant }) {
  const { figures } = state;
  const sign = correctionSign(figures.kind);
  const location = present(state.location, `stock location ${figures.stockLocationId}`);
  const place = placeOf(location, state.outlet);
  const day = closedFault(figures.day, state.months) === undefined ? figures.day : todayAt(place, state.market?.market, command.issuedAt);
  const counted = (stockItemId: (typeof figures.lines)[number]['stockItemId']) => {
    const last = state.held?.countedOn[stockItemId];
    return last !== undefined && String(last) >= String(figures.day);
  };
  const lines = given.lines
    .map((asked) => {
      const line = present(figures.lines.find((kept) => kept.lineNumber === asked.lineNumber), `line ${String(asked.lineNumber)}`);
      const costSen = asked.costSen ?? scaled(line.recorded, asked.baseUnits) ?? line.now.costSen;
      const changeBaseUnits = asked.baseUnits - line.now.baseUnits;
      const changeSen = costSen - line.now.costSen;
      const effect = sign * (changeBaseUnits !== 0 ? changeBaseUnits : changeSen);
      const stockChange = counted(line.stockItemId) ? 'none' : effect > 0 ? 'up' : effect < 0 ? 'down' : 'none';
      return { lineNumber: line.lineNumber, stockItemId: line.stockItemId, baseUnit: line.baseUnit, was: line.now, now: { baseUnits: asked.baseUnits, costSen }, changeBaseUnits, changeSen, stockChange } as const;
    })
    .filter((line) => line.changeBaseUnits !== 0 || line.changeSen !== 0);
  if (lines.length === 0) return refuse('correction changes nothing', { movementId: figures.movementId });
  const items: Record<string, { baseUnits: number; valueSen: number }> = {};
  for (const line of lines) {
    if (line.stockChange === 'none') continue;
    const held = items[line.stockItemId] ?? state.held?.items[line.stockItemId] ?? EMPTY;
    const after = { baseUnits: held.baseUnits + sign * line.changeBaseUnits, valueSen: held.valueSen + sign * line.changeSen };
    if (after.baseUnits < 0 || after.valueSen < 0) return refuse('more than on hand', { stockItemId: line.stockItemId, baseUnits: -sign * line.changeBaseUnits, onHand: held.baseUnits });
    items[line.stockItemId] = after;
  }
  const owner = legalEntityFault(place, day);
  if (owner !== undefined) return owner;
  return StockMovementCorrected.emit(
    { ...movementAt(place, recordIdOf(command.commandId), day, []), correctsMovementId: figures.movementId, correctsMovementKind: figures.kind, reason: given.reason, lines },
    STOCK_COSTING,
  );
}

/** The correction handler (wms.md 4.7). */
export const correctionDecider = {
  'correct stock movement': on('correct stock movement', {
    load: (command) => ({ ...correctionLoads.load(command.body.movementId), waste: row(wasteRecords, command.body.movementId) }),
    thenLoad: (state) => correctionLoads.thenLoad(state.figures),
    lastLoad: (state) => correctionLoads.lastLoad(state.location),
    decide(state, command) {
      const { body } = command;
      if (state.listed === undefined && state.figures === undefined) return refuse('unknown stock movement', { movementId: body.movementId });
      const figures = state.figures;
      if (figures === undefined) return refuse('stock movement cannot be corrected', { movementId: body.movementId, kind: present(state.listed, body.movementId).kind });
      if (correctionSign(figures.kind) < 0 && body.lines.some((line) => line.costSen !== null)) return refuse('stock movement cannot be corrected', { movementId: body.movementId, kind: figures.kind, field: 'costSen' });
      const missing = body.lines.find((given) => !figures.lines.some((line) => line.lineNumber === given.lineNumber));
      if (missing !== undefined) return refuse('not a line of the stock movement', { movementId: body.movementId, lineNumber: missing.lineNumber });
      const corrected = correctionOf({ ...state, figures }, body, command);
      if ('outcome' in corrected) return corrected;
      const signedOff = state.waste?.signedOff === null ? undefined : state.waste;
      if (signedOff === undefined) return accept([corrected]);
      return accept([corrected, WasteSignOffReopened.emit({ movementId: signedOff.movementId, stockLocationId: signedOff.stockLocationId, day: signedOff.day, correctionId: corrected.payload.movementId }, {})]);
    },
  }),
};
