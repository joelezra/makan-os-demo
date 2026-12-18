import { ids } from './stock-in-fixture.ts';
import { wasteAt } from './waste-and-difference-fixture.ts';

const id = (tail: string) => `0192a1b2-0000-7000-8000-${tail.padStart(12, '0')}`;

/** The corrections the correction projection tests look up. */
export const correctionAt = { market: id('e301'), waste: id('e302') } as const;

const movement = (movementId: string, day: string) => ({ movementId, stockLocationId: ids.trx, outletId: ids.trxOutlet, trading: 'live', legalEntityId: ids.entity, day, proof: [], suggestionId: null, receivedAt: null }) as const;

/**
 * Correction events for the projection tests, after the waste stream. The
 * market delivery of 2 kg chilli at RM 18.00 was 1.5 kg at RM 13.50: TRX goes
 * down 0.5 kg and RM 4.50, landing on 3 February since January is closed
 * there. The 1 kg of spoiled beef was 500 g: the waste list follows, but beef
 * was counted at TRX that day, so the count stands and stock on hand does not
 * move.
 */
export const correctionStream = [
  {
    kind: 'stock movement corrected',
    payload: {
      ...movement(correctionAt.market, '2027-02-03'),
      correctsMovementId: ids.market,
      correctsMovementKind: 'supplier delivery',
      reason: 'Keyed the whole sack, half was turned away',
      lines: [{ lineNumber: 1, stockItemId: ids.chilli, baseUnit: 'gram', was: { baseUnits: 2_000, costSen: 1_800 }, now: { baseUnits: 1_500, costSen: 1_350 }, changeBaseUnits: -500, changeSen: -450, stockChange: 'down' }],
    },
  },
  {
    kind: 'stock movement corrected',
    payload: {
      ...movement(correctionAt.waste, '2027-02-02'),
      correctsMovementId: wasteAt.spoiled,
      correctsMovementKind: 'waste',
      reason: 'Half the bag was still good',
      lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', was: { baseUnits: 1_000, costSen: 3_050 }, now: { baseUnits: 500, costSen: 1_525 }, changeBaseUnits: -500, changeSen: -1_525, stockChange: 'none' }],
    },
  },
];
