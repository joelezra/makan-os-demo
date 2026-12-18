import { recipe } from '@makan/cli/kit';
import { files as stockInFiles, setUp } from './stock-in.recipes.ts';

const files = {
  ...stockInFiles,
  'ledger-accounts.json': JSON.stringify({ legalEntityId: '{legalEntityId}', accounts: { stock: '330-000', purchases: '610-000', waste: '615-000', lostInTransit: '616-000' } }),
  'ledger-accounts-unknown.json': JSON.stringify({ legalEntityId: '0192a1b2-0000-7000-8000-00000000dead', accounts: { stock: '330-000', purchases: '610-000', waste: '615-000', lostInTransit: '616-000' } }),
};

const stockValue = recipe("the owner sees the value of stock at each location by the group's costing method, weighted average until the accountant says otherwise, and what each movement did to an item's cost; another method, and account codes for a legal entity the group does not have, are refused", {
  journey: 'wms.stock-value',
  intent:
    "TRX opens with beef slices 60 kg at RM 1,800 (RM 30.00 a kg) and canned soya drink 480 cans at RM 528; Ah Seng's DO-4471 brings 20 kg of beef at RM 640 (RM 32.00 a kg), so TRX's beef is 80 kg worth RM 2,440, RM 30.50 a kg by weighted average. Pavilion holds 5 kg worth RM 150 of its own. The owner costs by weighted average; FIFO is refused, since WMS offers no other method until the accountant answers Q-WMS-6. TRX's month holds both movements, each line signed in, so the cost after each is read movement by movement. The owner sets KM Demo Sdn. Bhd.'s account codes for the month-end pack; codes for a legal entity the group does not have are refused.",
  files,
  steps: [
    ...setUp,
    { line: 'wms record-opening-balance --from opening.json', expect: 'accepted', events: ['opening balance recorded'], capture: { openingId: 'events.0.payload.movementId' } },
    { line: 'wms record-supplier-delivery --from delivery.json', expect: 'accepted', events: ['supplier delivery recorded'], capture: { deliveryId: 'events.0.payload.movementId' } },
    { line: 'wms record-opening-balance --from opening-pavilion.json', expect: 'accepted', events: ['opening balance recorded'] },
    { line: 'wms set-costing-method --method FIFO', expect: { refused: 'costing method not offered', detail: { method: 'FIFO' } } },
    { line: 'wms set-costing-method --method "weighted average"', expect: 'accepted', events: ['costing method set'] },
    { line: 'wms show costing-method', expect: 'rows', row: { method: 'weighted average' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 80_000, valueSen: 244_000 }, '{soyaId}': { baseUnits: 480, valueSen: 52_800 } } } },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 5_000, valueSen: 15_000 } } } },
    { line: 'wms show stock-item-costs --stock-location-id {trxId}', expect: 'rows', row: { stockLocationId: '{trxId}', movements: [{ movementId: '{openingId}', kind: 'opening balance recorded' }, { movementId: '{deliveryId}', kind: 'supplier delivery recorded', supplierId: '{supplierId}', lines: [{ stockItemId: '{beefId}', baseUnits: 20_000, costSen: 64_000 }] }] } },
    { line: 'wms show stock-item-costs --stock-location-id {pavilionLocationId}', expect: 'rows', noRow: { stockLocationId: '{trxId}' } },
    { line: 'wms set-ledger-accounts --from ledger-accounts-unknown.json', expect: { refused: 'unknown legal entity' } },
    { line: 'wms set-ledger-accounts --from ledger-accounts.json', expect: 'accepted', events: ['ledger accounts set'] },
    { line: 'wms show ledger-accounts --legal-entity-id {legalEntityId}', expect: 'rows', row: { legalEntityId: '{legalEntityId}', accounts: { stock: '330-000', purchases: '610-000', waste: '615-000', lostInTransit: '616-000' } } },
  ],
});

export const accountsRecipes = [stockValue];
