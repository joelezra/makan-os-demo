import { recipe } from '@makan/cli/kit';
import { locationManagers, locationScopeFiles, locationScopeSetUp } from './location-scope.recipes.ts';

const movementsExport = recipe("every stock movement of a stock location's stock month, line by line and signed in or out, ready to export and join with sales; a manager sees only their own locations' movements", {
  journey: 'wms.movements-export',
  intent:
    "KM TRX opens with 40 kg of beef slices at RM 1,200, and TRX's outlet manager records Ah Seng's DO-5101, 10 kg at RM 320. KM TRX's stock month holds both movements, each with its outlet, day, who recorded it and its line in base units and sen, the delivery with its supplier and document: what the movements export writes out, one row per line. TRX's manager sees KM TRX's movements and none of KM Pavilion's.",
  files: locationScopeFiles,
  steps: [
    ...locationScopeSetUp,
    { line: `wms record-supplier-delivery --from delivery-trx.json ${locationManagers.trx.as}`, expect: 'accepted', events: ['supplier delivery recorded'], capture: { deliveryId: 'events.0.payload.movementId' } },
    {
      line: 'wms show stock-month-movements --stock-location-id {trxId}',
      expect: 'rows',
      row: {
        stockLocationId: '{trxId}',
        movements: [
          { kind: 'opening balance', outletId: '{outletId}', supplierId: null, lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnit: 'gram', baseUnits: 40_000, costSen: 120_000 }] },
          { movementId: '{deliveryId}', kind: 'supplier delivery', outletId: '{outletId}', supplierId: '{supplierId}', documentNumber: 'DO-5101', correctsMovementId: null, recordedBy: { kind: 'staff', staffId: locationManagers.trx.staffId }, lines: [{ lineNumber: 1, baseUnits: 10_000, costSen: 32_000 }] },
        ],
      },
    },
    { line: `wms show stock-month-movements ${locationManagers.trx.as}`, expect: 'rows', row: { stockLocationId: '{trxId}' }, noRow: { stockLocationId: '{pavilionLocationId}' } },
  ],
});

export const movementsExportRecipes = [movementsExport] as const;
