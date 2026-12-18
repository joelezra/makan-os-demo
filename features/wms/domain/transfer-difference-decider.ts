import { GROUP_ROW, accept, deciderFor, recordIdOf, refuse, row, type CommandId, type RowOf } from '@makan/contracts';
import { market, type OutletRow } from '../../organisation/domain/index.ts';
import { EMPTY, take } from './ledger.ts';
import type { declared } from './manifest.ts';
import { NO_ROW, STOCK_COSTING, closedFault, legalEntityFault, movementAt, outletOf, placeOf, present, type Day, type LocationRow, type Place } from './movement-decide.ts';
import { stockLocations } from './setup.ts';
import { stockOnHand } from './stock-in.ts';
import { stockMonths } from './stock-month.ts';
import { TransferDifferenceNamed, TransferDifferenceResolved, transfers } from './transfer.ts';
import { SHORTFALL_OUTCOMES } from './transfer.values.ts';

const { on } = deciderFor<typeof declared>();

type Change = { readonly place: Place; readonly day: Day; readonly stockChange: 'up' | 'down' | 'none' };
type TransferRow = RowOf<typeof transfers>;
type TransferLine = TransferRow['lines'][number];
type Outcome = NonNullable<TransferLine['resolution']>['outcome'];
type Reason = NonNullable<TransferLine['resolution']>['reason'];
type Sides = {
  readonly from: LocationRow | undefined;
  readonly to: LocationRow | undefined;
  readonly fromHeld: RowOf<typeof stockOnHand> | undefined;
  readonly toHeld: RowOf<typeof stockOnHand> | undefined;
  readonly fromMonths: RowOf<typeof stockMonths> | undefined;
  readonly toMonths: RowOf<typeof stockMonths> | undefined;
  readonly fromOutlet: OutletRow | undefined;
  readonly toOutlet: OutletRow | undefined;
};

const AWAITS_AGREEMENT: readonly Outcome[] = ['never left', 'sender sent more'];

const loadTransfer = (command: { readonly body: { readonly transferId: string } }) => ({ transfer: row(transfers, command.body.transferId), market: row(market, GROUP_ROW) });

const loadSides = (state: { readonly transfer: TransferRow | undefined }) => ({
  from: row(stockLocations, state.transfer?.fromStockLocationId ?? NO_ROW),
  to: row(stockLocations, state.transfer?.toStockLocationId ?? NO_ROW),
  fromHeld: row(stockOnHand, state.transfer?.fromStockLocationId ?? NO_ROW),
  toHeld: row(stockOnHand, state.transfer?.toStockLocationId ?? NO_ROW),
  fromMonths: row(stockMonths, state.transfer?.fromStockLocationId ?? NO_ROW),
  toMonths: row(stockMonths, state.transfer?.toStockLocationId ?? NO_ROW),
});

const loadOutlets = (state: { readonly from: LocationRow | undefined; readonly to: LocationRow | undefined }) => ({ fromOutlet: outletOf(state.from).outlet, toOutlet: outletOf(state.to).outlet });

function takeEffect(sides: Sides, transfer: TransferRow, line: TransferLine, outcome: Outcome, reason: Reason, commandId: CommandId) {
  const difference = line.discrepancyBaseUnits ?? 0;
  const { sentDay } = transfer;
  const receivedDay = present(transfer.receivedDay ?? undefined, `received day of ${transfer.transferId}`);
  const sender = placeOf(present(sides.from, `stock location ${transfer.fromStockLocationId}`), sides.fromOutlet);
  const receiver = placeOf(present(sides.to, `stock location ${transfer.toStockLocationId}`), sides.toOutlet);
  const counted = (held: RowOf<typeof stockOnHand> | undefined, day: Day) => (held?.countedOn[line.stockItemId] ?? null) !== null && String(held?.countedOn[line.stockItemId]) >= String(day);
  const named: readonly Change[] =
    outcome === 'lost in transit' || outcome === 'receiving mistake'
      ? [{ place: receiver, day: receivedDay, stockChange: 'none' }]
      : outcome === 'never left'
        ? [{ place: sender, day: sentDay, stockChange: 'up' }]
        : outcome === 'did arrive'
          ? [{ place: receiver, day: receivedDay, stockChange: 'up' }]
          : [
              { place: sender, day: sentDay, stockChange: 'down' },
              { place: receiver, day: receivedDay, stockChange: 'up' },
            ];
  const changes = named.map((change) => (change.stockChange !== 'none' && counted(change.place === sender ? sides.fromHeld : sides.toHeld, change.day) ? { ...change, stockChange: 'none' as const } : change));
  const closed =
    outcome === 'lost in transit' || outcome === 'did arrive'
      ? (closedFault(receivedDay, sides.fromMonths) ?? (outcome === 'did arrive' ? closedFault(receivedDay, sides.toMonths) : undefined))
      : outcome === 'never left'
        ? closedFault(sentDay, sides.fromMonths)
        : outcome === 'sender sent more'
          ? (closedFault(sentDay, sides.fromMonths) ?? closedFault(receivedDay, sides.toMonths))
          : undefined;
  if (closed !== undefined) return closed;
  for (const change of changes) {
    const owner = legalEntityFault(change.place, change.day);
    if (owner !== undefined) return owner;
  }
  const missing = Math.abs(difference);
  let differenceSen = 0;
  if (difference < 0) {
    const received = present(line.baseUnitsReceived ?? undefined, `received quantity of line ${String(line.lineNumber)}`);
    differenceSen = line.costSen - take({ baseUnits: line.baseUnitsSent, valueSen: line.costSen }, received).costSen;
  } else if (outcome === 'sender sent more') {
    const position = sides.fromHeld?.items[line.stockItemId] ?? EMPTY;
    if (changes[0]?.stockChange === 'down' && missing > position.baseUnits) return refuse('more than on hand', { stockItemId: line.stockItemId, baseUnits: missing, onHand: position.baseUnits });
    differenceSen = take(position, Math.min(missing, position.baseUnits)).costSen;
  }
  return accept(
    changes.map((change, index) =>
      TransferDifferenceResolved.emit(
        {
          ...movementAt(change.place, recordIdOf(commandId, index), change.day, []),
          transferId: transfer.transferId,
          fromStockLocationId: transfer.fromStockLocationId,
          toStockLocationId: transfer.toStockLocationId,
          lineNumber: line.lineNumber,
          stockItemId: line.stockItemId,
          baseUnit: line.baseUnit,
          outcome,
          reason,
          differenceBaseUnits: difference,
          differenceSen,
          stockChange: change.stockChange,
        },
        STOCK_COSTING,
      ),
    ),
  );
}

/**
 * The transfer difference handlers (wms.md 4.3, open point C), judging their
 * refusals in the order the manifest declares them. An outcome that changes
 * the sender's stock (never left, the sender sent more) is named first and
 * takes effect once agreed; any other takes effect when named. Who may name
 * and who may agree is granted by staff role; the same person may do both.
 * Taking effect is a movement at each location whose figures the outcome
 * changes, on the day it changes them (the sender on the day it was sent,
 * the receiver on the day it was received); a day in a stock month closed at
 * that location is refused, at the sender too where the outcome changes what
 * it had in transit (lost in transit, did arrive). Where the location
 * finished a count of the item on or after that day, the count's figure
 * stands and the movement there changes no stock (wms.md 4.3).
 */
export const transferDifferenceDecider = {
  'resolve transfer difference': on('resolve transfer difference', {
    load: loadTransfer,
    thenLoad: loadSides,
    lastLoad: loadOutlets,
    decide(state, command) {
      const { transferId, lineNumber, outcome, reason } = command.body;
      const transfer = state.transfer;
      if (transfer === undefined) return refuse('unknown transfer', { transferId });
      const line = transfer.lines.find((each) => each.lineNumber === lineNumber);
      if (line === undefined) return refuse('not a line of the transfer', { lineNumber });
      const difference = line.discrepancyBaseUnits;
      if (difference === null || line.baseUnitsReceived === null || transfer.receivedDay === null) return refuse('no transfer difference on the line', { transferId, lineNumber });
      if (line.resolution !== null) return refuse('transfer difference already resolved', { transferId, lineNumber, outcome: line.resolution.outcome });
      if (line.awaitingAgreement !== null) return refuse('transfer difference awaits agreement', { transferId, lineNumber, outcome: line.awaitingAgreement.outcome });
      if ((SHORTFALL_OUTCOMES as readonly string[]).includes(outcome) !== difference < 0) return refuse('outcome does not fit the transfer difference', { outcome, differenceBaseUnits: difference });
      if (AWAITS_AGREEMENT.includes(outcome)) return accept([TransferDifferenceNamed.emit({ transferId, lineNumber, outcome, reason }, {})]);
      return takeEffect(state, transfer, line, outcome, reason, command.commandId);
    },
  }),
  'agree transfer difference': on('agree transfer difference', {
    load: loadTransfer,
    thenLoad: loadSides,
    lastLoad: loadOutlets,
    decide(state, command) {
      const { transferId, lineNumber } = command.body;
      const transfer = state.transfer;
      if (transfer === undefined) return refuse('unknown transfer', { transferId });
      const line = transfer.lines.find((each) => each.lineNumber === lineNumber);
      if (line === undefined) return refuse('not a line of the transfer', { lineNumber });
      const named = line.awaitingAgreement;
      if (named === null) return refuse('no transfer difference awaiting agreement', { transferId, lineNumber });
      return takeEffect(state, transfer, line, named.outcome, named.reason, command.commandId);
    },
  }),
};
