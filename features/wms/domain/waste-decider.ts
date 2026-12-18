import { GROUP_ROW, accept, deciderFor, recordIdOf, refuse, row } from '@makan/contracts';
import { market } from '../../organisation/domain/index.ts';
import { EMPTY, take } from './ledger.ts';
import type { declared } from './manifest.ts';
import { correctionLoads, correctionOf } from './correction-decider.ts';
import { gpsFault, gpsReadingRecorded, locationCheckRowOf } from './location-check-decide.ts';
import { STOCK_COSTING, dayFault, itemOf, itemRows, keyedOf, legalEntityFault, lineFault, locationFault, movementAt, outletOf, placeOf, present, stationFault, stationRowOf, todayAt } from './movement-decide.ts';
import { stockLocations } from './setup.ts';
import { nameKey } from './setup.values.ts';
import { stockOnHand } from './stock-in.ts';
import { stockMonths } from './stock-month.ts';
import { StockMovementId } from './movement.ts';
import { WasteFilingRecorded, WasteReasonsSet, WasteRecorded, WasteSignedOff, startingWasteReasons, wasteReasons, wasteRecords } from './waste.ts';

const { on } = deciderFor<typeof declared>();

/**
 * The waste handlers (wms.md 4.4), each judging its refusals in the order
 * the manifest declares them. Waste leaves stock on hand at the weighted
 * average there now, as a transfer sent does; the reasons are the group's
 * setting, the starting list until the owner sets one.
 */
export const wasteDecider = {
  'set waste reasons': on('set waste reasons', {
    load: () => ({ held: row(wasteReasons, GROUP_ROW) }),
    decide(state, command) {
      const { reasons } = command.body;
      if (reasons.length === 0) return refuse('no waste reasons');
      const twice = reasons.find((reason, i) => reasons.findIndex((other) => other.reason === reason.reason || nameKey(other.name) === nameKey(reason.name)) !== i);
      if (twice !== undefined) return refuse('waste reason named twice', { reason: twice.reason });
      const dropped = (state.held?.inUse ?? []).find((used) => !reasons.some((reason) => reason.reason === used));
      if (dropped !== undefined) return refuse('waste reason in use', { reason: dropped });
      return accept([WasteReasonsSet.emit({ reasons }, {})]);
    },
  }),

  'record waste': on('record waste', {
    load: (command) => ({
      ...locationCheckRowOf(),
      station: stationRowOf(command.actor),
      location: row(stockLocations, command.body.stockLocationId),
      held: row(stockOnHand, command.body.stockLocationId),
      months: row(stockMonths, command.body.stockLocationId),
      reasons: row(wasteReasons, GROUP_ROW),
      market: row(market, GROUP_ROW),
      ...itemRows([command.body.stockItemId]),
    }),
    thenLoad: (state) => outletOf(state.location),
    decide(state, command) {
      const { body } = command;
      const away = stationFault(command.actor, state.station, body.stockLocationId);
      if (away !== undefined) return away;
      const places = locationFault([{ stockLocationId: body.stockLocationId, held: state.location }]);
      if (places !== undefined) return places;
      const location = present(state.location, `stock location ${body.stockLocationId}`);
      const gps = gpsFault(command.actor, state.locationCheck, location, body.gpsReading, command.issuedAt);
      if (gps !== undefined) return gps;
      const place = placeOf(location, state.outlet);
      const today = todayAt(place, state.market?.market, command.issuedAt);
      const day = body.day ?? today;
      const days = dayFault(day, today, state.held, state.months);
      if (days !== undefined) return days;
      const owner = legalEntityFault(place, day);
      if (owner !== undefined) return owner;
      const lines = lineFault(state, [body]);
      if (lines !== undefined) return lines;
      if (!(state.reasons?.reasons ?? startingWasteReasons).some((reason) => reason.reason === body.reason)) return refuse('unknown waste reason', { reason: body.reason });
      const position = state.held?.items[body.stockItemId] ?? EMPTY;
      if (body.baseUnits > position.baseUnits) return refuse('more than on hand', { stockItemId: body.stockItemId, baseUnits: body.baseUnits, onHand: position.baseUnits });
      const { costSen } = take(position, body.baseUnits);
      const item = present(itemOf(state, body.stockItemId), body.stockItemId);
      return accept([
        WasteRecorded.emit(
          {
            ...movementAt(place, recordIdOf(command.commandId), day, body.proof),
            reason: body.reason,
            lines: [{ lineNumber: 1, stockItemId: body.stockItemId, baseUnits: body.baseUnits, baseUnit: item.baseUnit, costSen, keyed: keyedOf(item, body.pack) }],
          },
          STOCK_COSTING,
        ),
        ...gpsReadingRecorded(command.actor, state.locationCheck, location, body.gpsReading, recordIdOf(command.commandId), command.issuedAt),
      ]);
    },
  }),

  'sign off waste': on('sign off waste', {
    load: (command) => ({ waste: row(wasteRecords, command.body.movementId), ...correctionLoads.load(command.body.movementId) }),
    thenLoad: (state) => correctionLoads.thenLoad(state.figures),
    lastLoad: (state) => correctionLoads.lastLoad(state.location),
    decide(state, command) {
      const { body } = command;
      const { waste, figures } = state;
      if (waste === undefined || figures === undefined || waste.stockLocationId !== body.stockLocationId) return refuse('unknown waste', { movementId: body.movementId });
      if (waste.signedOff !== null) return refuse('waste signed off already', { movementId: body.movementId });
      if (waste.revision !== body.revision) return refuse('waste changed since reviewed', { movementId: body.movementId, revision: waste.revision });
      const signedOff = (correctionId: string | null) => WasteSignedOff.emit({ movementId: waste.movementId, stockLocationId: waste.stockLocationId, day: waste.day, correctionId: correctionId === null ? null : StockMovementId.parse(correctionId) }, {});
      if (body.baseUnits === null || body.reason === null) return accept([signedOff(null)]);
      const corrected = correctionOf({ ...state, figures }, { reason: body.reason, lines: [{ lineNumber: 1, baseUnits: body.baseUnits, costSen: null }] }, command);
      if ('outcome' in corrected) return corrected;
      return accept([corrected, signedOff(corrected.payload.movementId)]);
    },
  }),

  'record waste filing': on('record waste filing', {
    load: (command) => ({ waste: row(wasteRecords, command.body.movementId) }),
    decide(state, command) {
      if (state.waste === undefined) return refuse('unknown waste', { movementId: command.body.movementId });
      return accept([WasteFilingRecorded.emit(command.body, {})]);
    },
  }),
};
