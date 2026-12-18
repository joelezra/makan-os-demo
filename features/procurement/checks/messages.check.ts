import { CheckFailure, defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import type { WireOutcome } from '@makan/cloud';
import { SetLegalEntity, feature as organisation } from '../../organisation/domain/index.ts';
import { AddStockItem, AddSupplier, AddWarehouse, feature as wms } from '../../wms/domain/index.ts';
import { feature } from '../domain/index.ts';

const idOf = (outcome: WireOutcome, field: string): string => {
  const [kind] = kindsOf(outcome);
  const value = kind === undefined ? undefined : payloadOf(outcome, kind)[field];
  if (typeof value !== 'string') throw new CheckFailure(`expected an accepted answer naming ${field}, got ${JSON.stringify(outcome)}`);
  return value;
};

/** It writes a legal entity, a warehouse, a stock item, a supplier and its contact, and sends a purchase order, which takes the next order number and messages the contact: so it runs on the emulator alone and is skipped on a cloud before it writes. Each is named for the run, so it passes again on a kept emulator. */
export const messageChecks = defineChecks(feature, (check) => [
  check("an order sent on the portal names a message to its supplier's contact, and the log shows it for that order alone", { writes: true, emulator: true }, async (t) => {
    const run = crypto.randomUUID().slice(0, 8);
    const ssmNumber = `202601${String(((crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % 999_999) + 1).padStart(6, '0')}`;
    const legalEntity = await t.alongside(organisation).run(SetLegalEntity.kind, {
      registeredName: `Check ${run} Sdn. Bhd.`,
      ssmNumber,
      oldSsmNumber: null,
      tin: 'C1000000000',
      sst: null,
      msicCode: '56101',
      businessActivity: 'Restaurant',
      address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
      contactNumber: '+60123450100',
    });
    const stock = t.alongside(wms);
    const stockLocationId = idOf(await stock.run(AddWarehouse.kind, { legalEntityId: idOf(legalEntity, 'legalEntityId'), name: `Check warehouse ${run}`, address: 'Shah Alam' }), 'stockLocationId');
    const stockItemId = idOf(await stock.run(AddStockItem.kind, { code: `CK-${run}`, name: `Check beef ${run}`, baseUnit: 'gram', category: 'self-serve-counter' }), 'stockItemId');
    const supplierId = idOf(await stock.run(AddSupplier.kind, { code: `CK-${run}`, name: `Check supplier ${run}` }), 'supplierId');
    const supplierContactId = idOf(await t.run('add supplier contact', { supplierId, name: 'Mei Ling', email: `orders-${run}@supplier.example.com`, whatsapp: null }), 'supplierContactId');
    const purchaseOrderId = idOf(await t.run('raise purchase order', { stockLocationId, supplierId, wantedBy: '2099-02-01', lines: [{ stockItemId, baseUnits: 1_000, pack: null, costSen: 3_200 }] }), 'purchaseOrderId');
    t.expect(await t.show('supplier-notices', { purchaseOrderId })).toEqual([]);
    t.expect((await t.run('send purchase order', { purchaseOrderId, way: 'portal' })).outcome).toBe('accepted');
    await t.eventually(async () => {
      const rows = await t.show('supplier-notices', { purchaseOrderId });
      t.expect(rows.some((row) => row['purchaseOrderId'] === purchaseOrderId && row['message'] === 'new order' && row['supplierContactId'] === supplierContactId && row['channel'] === 'email')).toBe(true);
      t.expect(rows.every((row) => row['purchaseOrderId'] === purchaseOrderId)).toBe(true);
    });
  }),
]);
