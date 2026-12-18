import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const accounts = { stock: '330-000', purchases: '610-000', waste: '615-000', lostInTransit: '616-000' };

/** They run on any target and change nothing: each asks for a method WMS does not offer, or names a legal entity the group does not have, so each is answered before any change lands. */
export const accountsChecks = defineChecks(feature, (check) => [
  check('a costing method WMS does not offer, or account codes for a legal entity the group does not have, are refused', { writes: true }, async (t) => {
    t.expect(await t.run('set costing method', { method: 'FIFO' })).toBeRefused('costing method not offered');
    t.expect(await t.run('set ledger accounts', { legalEntityId: nowhere, accounts })).toBeRefused('unknown legal entity');
  }),
]);
