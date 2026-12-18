import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const ops = { kind: 'system', process: 'ops' } as const;

/**
 * They run on any target and change nothing: every command names a location,
 * item, supplier, outlet or legal entity the group does not have, gives an empty list, is
 * one only our ops may issue, or carries a body its schema turns away, so
 * each is answered before any change lands; every list shows.
 */
export const setUpChecks = defineChecks(feature, (check) => [
  check('a command about a location, item, supplier, outlet or legal entity the group does not have, or an empty list, is refused; only our ops import; a body missing what it must say is turned away; every list shows', { writes: true }, async (t) => {
    t.expect(await t.run('add outlet stock location', { outletId: nowhere, name: 'KM TRX', address: 'TRX, Kuala Lumpur' })).toBeRefused('unknown outlet');
    t.expect(await t.run('add warehouse', { legalEntityId: nowhere, name: 'KM warehouse', address: 'Shah Alam' })).toBeRefused('unknown legal entity');
    t.expect(await t.run('change stock location', { stockLocationId: nowhere, name: 'KM warehouse', address: 'Shah Alam' })).toBeRefused('unknown stock location');
    t.expect(await t.run('end stock location', { stockLocationId: nowhere })).toBeRefused('unknown stock location');
    t.expect(await t.run('set stock categories', { categories: [] })).toBeRefused('no stock categories');
    t.expect(await t.run('change stock item', { stockItemId: nowhere, name: 'Beef slices', baseUnit: 'gram', category: 'other', packSizes: [], lotTracked: false })).toBeRefused('unknown stock item');
    t.expect(await t.run('end stock item', { stockItemId: nowhere })).toBeRefused('unknown stock item');
    t.expect(await t.run('change supplier', { supplierId: nowhere, name: 'Ah Seng Meat Supply' })).toBeRefused('unknown supplier');
    t.expect(await t.run('end supplier', { supplierId: nowhere })).toBeRefused('unknown supplier');
    t.expect(await t.run('import stock lists', { sourceSystem: 'autocount', items: [], suppliers: [] })).toMatchObject({ outcome: 'not allowed' });
    t.expect(await t.run('import stock lists', { sourceSystem: 'autocount', items: [], suppliers: [] }, ops)).toBeRefused('nothing to import');
    t.expect((await t.run('import stock lists', { sourceSystem: 'autocount', items: [{ Code: '119' }], suppliers: [] } as never, ops)).outcome).toBe('invalid');
    // An item has its item code and is held in grams, millilitres or pieces, a supplier has its supplier code and a name, and an import row holds only its list's columns.
    t.expect((await t.run('add stock item', { name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter' } as never)).outcome).toBe('invalid');
    t.expect((await t.run('add stock item', { code: '119', name: 'Beef slices', baseUnit: 'kilo', category: 'self-serve-counter' } as never)).outcome).toBe('invalid');
    t.expect((await t.run('add supplier', { name: 'Ah Seng Meat Supply' } as never)).outcome).toBe('invalid');
    t.expect((await t.run('add supplier', { code: 'AS01', name: '' })).outcome).toBe('invalid');
    // Every list the manifest declares, the per-system source-id lookups among them (setup.ts sourceIdsBySystem), so a new one cannot be left out.
    for (const projection of feature.projections) t.expect(Array.isArray(await t.show(projection.name, {}))).toBe(true);
  }),
]);
