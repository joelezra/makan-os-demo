import { cliName } from '@makan/contracts';
import { recipe, type RecipeStep } from '@makan/cli/kit';
import { SetMinimumWeight, feature as bill } from '../../bill-and-receipt/domain/index.ts';
import { businessDays, feature as day } from '../../business-day/domain/index.ts';
import { ExportMembers, feature as crm } from '../../crm/domain/index.ts';
import { locationManagers, locationScopeFiles, locationScopeSetUp } from '../../wms/checks/index.ts';
import { SupplierDeliveryRecorded, feature as wms } from '../../wms/domain/index.ts';

const NOBODY = '01a20000-0000-7000-8000-00000000d0b0';
const EXPORT_ID = '01a20000-0000-7000-8000-00000000d0e0';
const { staffId: KEEPER } = locationManagers.warehouse;
const { staffId: TRX_MANAGER } = locationManagers.trx;
const asKeeper = locationManagers.warehouse.as;

type Named = { readonly name: string };
const run = (feature: Named, command: { readonly kind: string }, flags: string) => `${feature.name} ${cliName(command.kind)} ${flags}`.trim();
const deliver = (file: string) => `${wms.name} record-supplier-delivery --from ${file} ${asKeeper}`;

const scope: readonly RecipeStep[] = [
  { line: 'staff show staff-list', expect: 'rows', row: { staffId: KEEPER, role: 'warehouse-manager', stockLocationIds: ['{warehouseId}'] } },
  { line: `staff add-staff --staff-id ${NOBODY} --role warehouse-manager`, expect: { refused: 'no stock locations' } },
  { line: `staff add-staff --staff-id ${NOBODY} --role outlet-manager --outlet-ids {outletId} --stock-location-ids {warehouseId}`, expect: { refused: 'stock locations are for a warehouse manager' } },
  { line: `staff add-staff --staff-id ${NOBODY} --role warehouse-manager --stock-location-ids {warehouseId} --outlet-ids {outletId}`, expect: { refused: 'outlets are for an outlet manager' } },
  { line: `staff set-staff-stock-locations --staff-id ${TRX_MANAGER} --stock-location-ids {warehouseId}`, expect: { refused: 'not a warehouse manager' } },
  { line: `staff set-staff-stock-locations --staff-id ${KEEPER}`, expect: { refused: 'no stock locations' } },
  { line: deliver('delivery-warehouse.json'), expect: 'accepted', events: [SupplierDeliveryRecorded.kind] },
  { line: deliver('delivery-north.json'), expect: { refused: 'outside your stock locations' } },
  { line: `${wms.name} show outlet-orders ${asKeeper}`, expect: 'rows' },
  { line: run(bill, SetMinimumWeight, `--outlet-id {outletId} --grams 250 ${asKeeper}`), expect: 'not allowed' },
  { line: run(crm, ExportMembers, `--member-ids ${NOBODY} --export-id ${EXPORT_ID} ${asKeeper}`), expect: 'not allowed' },
  { line: `${day.name} show ${businessDays.name} ${asKeeper}`, expect: 'not allowed' },
  { line: `staff show staff-list ${asKeeper}`, expect: 'not allowed' },
  { line: `staff set-staff-stock-locations --staff-id ${KEEPER} --stock-location-ids {northId}`, expect: 'accepted', events: ['staff stock locations set'] },
  { line: 'staff show staff-list', expect: 'rows', row: { staffId: KEEPER, stockLocationIds: ['{northId}'] } },
  { line: deliver('delivery-warehouse.json'), expect: { refused: 'outside your stock locations' } },
  { line: deliver('delivery-north.json'), expect: 'accepted', events: [SupplierDeliveryRecorded.kind] },
  { line: `staff end-staff --staff-id ${KEEPER}`, expect: 'accepted', events: ['staff ended'] },
  { line: `staff show staff-list --staff-id ${KEEPER}`, expect: 'rows', noRow: { endedAt: null } },
];

export const warehouseManagerScope = recipe("an owner adds a warehouse manager with their warehouses, changes them and ends the account; at their warehouse they record deliveries and see outlet orders, another warehouse's movement is refused, and sales, members and settings are not allowed", {
  journey: 'staff.warehouse-manager-scope',
  intent:
    "The owner adds a warehouse manager holding the KM warehouse; the staff list shows the role and that one warehouse. Adding a warehouse manager with no warehouse is refused `no stock locations`, warehouses on an outlet manager `stock locations are for a warehouse manager`, outlets on a warehouse manager `outlets are for an outlet manager`, and setting warehouses on TRX's outlet manager `not a warehouse manager`. The warehouse manager records Ah Seng's DO-5103 at their warehouse and reads the outlet orders; DO-5104 at the north warehouse is refused `outside your stock locations`. Minimum weight, a member export, the business days and the staff list are not allowed them. Moved to the north warehouse, DO-5103 is refused and DO-5104 accepted. The owner ends the account, and the staff list shows it ended.",
  files: locationScopeFiles,
  steps: [...locationScopeSetUp, ...scope],
});
