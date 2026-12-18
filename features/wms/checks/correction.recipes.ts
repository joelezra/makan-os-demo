import { recipe } from '@makan/cli/kit';
import { files as transferFiles, setUp } from './transfer.recipes.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const correct = (movement: string, lines: readonly object[], reason = 'Keyed one zero too many') => JSON.stringify({ movementId: `{${movement}}`, reason, lines });

const files = {
  ...transferFiles,
  'delivery-too-much.json': JSON.stringify({ stockLocationId: '{pavilionLocationId}', supplierId: '{supplierId}', documentKind: 'delivery order', documentNumber: 'DO-4472', documentDate: null, quantitiesFrom: 'document', lines: [{ stockItemId: '{beefId}', baseUnits: 200_000, costSen: 640_000 }] }),
  'waste-spoiled.json': JSON.stringify({ stockLocationId: '{trxId}', stockItemId: '{beefId}', baseUnits: 1_000, reason: 'spoiled' }),
  'correct-delivery.json': correct('deliveryId', [{ lineNumber: 1, baseUnits: 20_000 }]),
  'correct-delivery-again.json': correct('deliveryId', [{ lineNumber: 1, baseUnits: 20_000 }]),
  'correct-delivery-line-2.json': correct('deliveryId', [{ lineNumber: 2, baseUnits: 1_000 }]),
  'correct-correction.json': correct('correctionId', [{ lineNumber: 1, baseUnits: 2_000 }]),
  'correct-nowhere.json': JSON.stringify({ movementId: nowhere, reason: 'Keyed one zero too many', lines: [{ lineNumber: 1, baseUnits: 1 }] }),
  'correct-waste.json': correct('wasteId', [{ lineNumber: 1, baseUnits: 500 }], 'Half the bag was still good'),
  'correct-waste-cost.json': correct('wasteId', [{ lineNumber: 1, baseUnits: 500, costSen: 100 }], 'Half the bag was still good'),
  'correct-waste-too-much.json': correct('wasteId', [{ lineNumber: 1, baseUnits: 9_000 }], 'The whole tray went off'),
};

const correctEntry = recipe("a manager corrects a delivery or waste keyed wrong, with a reason: the original stays readable, the correction is a movement of its own saying what each line was and now is, and stock on hand, its value and the waste list follow; a movement the group does not have, a correction of a correction, a cost on waste, a line the movement lacks, a correction that changes nothing and one that takes more than is on hand are refused", {
  journey: 'wms.correct-entry',
  intent:
    "KM Pavilion holds beef slices 80 kg worth RM 2,440.00. Delivery order 4472 is keyed as 200 kg at RM 6,400.00 when 20 kg came (wms.md 4.7's kind of slip), so Pavilion shows 280 kg. The operations manager corrects line 1 to 20 kg with the reason keyed one zero too many and no cost: the cost follows the line's own unit cost, RM 640.00. Pavilion holds 100 kg worth RM 3,080.00 again; the delivery as recorded still says 200 kg, its figures now say 20 kg and name the correction, and the correction shows among Pavilion's movements, 180 kg and RM 5,760.00, with its reason. At KM TRX, 1 kg of spoiled beef is wasted at RM 30.00 and then corrected to 500 g: TRX gets 500 g and RM 15.00 back, and the waste list shows 500 g at RM 15.00. Refused, with nothing recorded: a movement the group does not have; a correction of the correction; a cost given on waste; line 2 of a one-line delivery; correcting the delivery to 20 kg again, which changes nothing; and the waste corrected to 9 kg, which would take 8.5 kg more than the 4.5 kg TRX holds.",
  files,
  steps: [
    ...setUp,
    { line: 'wms record-supplier-delivery --from delivery-too-much.json', expect: 'accepted', events: ['supplier delivery recorded'], capture: { deliveryId: 'events.0.payload.movementId' } },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 280_000, valueSen: 884_000 } } } },
    { line: 'wms correct-stock-movement --from correct-delivery.json', expect: 'accepted', events: ['stock movement corrected'], capture: { correctionId: 'events.0.payload.movementId' } },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 100_000, valueSen: 308_000 } } } },
    { line: 'wms show stock-movement-figures', expect: 'rows', row: { movementId: '{deliveryId}', kind: 'supplier delivery', lines: [{ lineNumber: 1, recorded: { baseUnits: 200_000, costSen: 640_000 }, now: { baseUnits: 20_000, costSen: 64_000 } }], correctedBy: ['{correctionId}'] } },
    { line: 'wms show stock-movements --stock-location-id {pavilionLocationId}', expect: 'rows', row: { movementId: '{correctionId}', kind: 'correction', correctsMovementId: '{deliveryId}', correctionReason: 'Keyed one zero too many', lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnits: 180_000, costSen: 576_000 }] } },
    { line: 'wms show stock-movements --stock-location-id {pavilionLocationId}', expect: 'rows', row: { movementId: '{deliveryId}', kind: 'supplier delivery', lines: [{ lineNumber: 1, baseUnits: 200_000, costSen: 640_000 }] } },
    { line: 'wms record-waste --from waste-spoiled.json', expect: 'accepted', events: ['waste recorded'], capture: { wasteId: 'events.0.payload.movementId' } },
    { line: 'wms correct-stock-movement --from correct-waste.json', expect: 'accepted', events: ['stock movement corrected'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 4_500, valueSen: 13_500 } } } },
    { line: 'wms show waste-records --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{wasteId}', reason: 'spoiled', baseUnits: 500, costSen: 1_500 } },
    { line: 'wms correct-stock-movement --from correct-nowhere.json', expect: { refused: 'unknown stock movement' } },
    { line: 'wms correct-stock-movement --from correct-correction.json', expect: { refused: 'stock movement cannot be corrected' } },
    { line: 'wms correct-stock-movement --from correct-waste-cost.json', expect: { refused: 'stock movement cannot be corrected' } },
    { line: 'wms correct-stock-movement --from correct-delivery-line-2.json', expect: { refused: 'not a line of the stock movement' } },
    { line: 'wms correct-stock-movement --from correct-delivery-again.json', expect: { refused: 'correction changes nothing' } },
    { line: 'wms correct-stock-movement --from correct-waste-too-much.json', expect: { refused: 'more than on hand' } },
  ],
});

/**
 * The recipe that proves corrections (fnb-pos docs/spec/wms.md 4.7), on the
 * same two locations and stock as the transfer recipes. Who may correct is
 * granted by staff role; a count standing over a later correction is proved
 * in the domain tests.
 */
export const correctionRecipes = [correctEntry];
