import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { rebuild } from '@makan/contracts';
import { fixtureStream, given } from '@makan/contracts/testing';
import { legalEntities, feature as org } from '../../../organisation/domain/index.ts';
import { costingMethod, ledgerAccounts, stockItemCosts, stockItemCostsKey } from '../accounts.ts';
import { feature } from '../index.ts';
import { ids, stockInStream } from './stock-in-fixture.ts';
import { at, transferStream } from './transfer-fixture.ts';
import { wasteAndDifferenceStream, wasteAt } from './waste-and-difference-fixture.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const owner = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2027-01-13T10:00:00+08:00' };
const entity = { registeredName: 'KM Demo Sdn. Bhd.', ssmNumber: '202601000123', oldSsmNumber: null, tin: 'C1000000000', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' } };
const entitySet = { kind: legalEntities.consumes[0]?.kind, payload: { legalEntityId: ids.entity, ...entity, from: '2026-12-08', contactNumberChanged: false } };
const accounts = { stock: '330-000', purchases: '610-000', waste: '615-000', lostInTransit: '616-000' };

const when = (events: readonly object[], kind: string, body: object) => given(feature, groupId, org).events(events as never).when({ kind, body }, owner);

describe('wms accounts decider', () => {
  it('set costing method: weighted average is offered; any other method is refused', () => {
    expect(when([], 'set costing method', { method: 'weighted average' })).toAccept([{ kind: 'costing method set', payload: { method: 'weighted average' } }]);
    expect(when([], 'set costing method', { method: 'FIFO' })).toRefuse('costing method not offered');
  });

  it("set ledger accounts: a legal entity the group has takes its four codes; an unknown one is refused; a code AutoCount would not take fails the schema", () => {
    expect(when([entitySet], 'set ledger accounts', { legalEntityId: ids.entity, accounts })).toAccept([{ kind: 'ledger accounts set', payload: { legalEntityId: ids.entity, accounts } }]);
    expect(when([], 'set ledger accounts', { legalEntityId: ids.entity, accounts })).toRefuse('unknown legal entity');
    expect(() => when([entitySet], 'set ledger accounts', { legalEntityId: ids.entity, accounts: { ...accounts, stock: 'stock account #1' } }).decision).toThrow();
  });
});

describe('wms accounts projections', () => {
  const stream = fixtureStream(feature, groupId, [
    ...stockInStream,
    ...transferStream,
    ...wasteAndDifferenceStream,
    { kind: 'costing method set', payload: { method: 'weighted average' } },
    { kind: 'ledger accounts set', payload: { legalEntityId: ids.entity, accounts } },
    { kind: 'ledger accounts set', payload: { legalEntityId: ids.entity, accounts: { ...accounts, waste: '617-000' } } },
  ]);

  it('costing-method and ledger-accounts hold what was set last', () => {
    expect(rebuild(costingMethod, stream).values().next().value).toMatchObject({ method: 'weighted average' });
    expect(rebuild(ledgerAccounts, stream).get(ids.entity)?.accounts).toEqual({ ...accounts, waste: '617-000' });
  });

  it("stock-item-costs: a location's month holds its movements by day, each line signed in or out, so the month's lines sum to what the month moved", () => {
    const rows = rebuild(stockItemCosts, stream);
    const january = rows.get(stockItemCostsKey(ids.trx, '2027-01'));
    expect(january?.movements.map((movement) => movement.day)).toEqual([...(january?.movements.map((movement) => movement.day) ?? [])].sort());
    const sent = january?.movements.filter((movement) => movement.kind === 'transfer sent') ?? [];
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((movement) => movement.lines.every((line) => line.baseUnits < 0 && line.costSen <= 0))).toBe(true);
    const received = rows.get(stockItemCostsKey(at.pavilion, '2027-01'))?.movements.filter((movement) => movement.kind === 'transfer received') ?? [];
    expect(received.every((movement) => movement.lines.every((line) => line.baseUnits >= 0))).toBe(true);
  });

  it('stock-item-costs: waste is stock out at the cost it left at, in the month of the day it was thrown away', () => {
    const february = rebuild(stockItemCosts, stream).get(stockItemCostsKey(ids.trx, '2027-02'));
    expect(february?.movements.find((movement) => movement.movementId === wasteAt.spoiled)).toEqual({ movementId: wasteAt.spoiled, day: '2027-02-02', kind: 'waste recorded', supplierId: null, lines: [{ stockItemId: ids.beef, baseUnits: -1_000, costSen: -3_050 }] });
  });

  it("stock-item-costs: a correction moves each line by its change, with the stock on a delivery and against it on waste, and a line a count has stood since not at all", () => {
    const corrected = (correctsMovementKind: string) =>
      ({
        kind: 'stock movement corrected',
        payload: {
          movementId: wasteAt.spoiled,
          stockLocationId: ids.trx,
          day: '2027-02-03',
          correctsMovementId: ids.entity,
          correctsMovementKind,
          lines: [
            { stockItemId: ids.beef, changeBaseUnits: 500, changeSen: 1_500, stockChange: 'up' },
            { stockItemId: ids.beef, changeBaseUnits: 900, changeSen: 2_700, stockChange: 'none' },
          ],
        },
      }) as unknown as Parameters<typeof stockItemCosts.apply>[1];
    const nothingYet = undefined;
    const fold = (event: Parameters<typeof stockItemCosts.apply>[1]) => stockItemCosts.apply(nothingYet, event);
    expect(fold(corrected('supplier delivery')).movements[0]).toEqual({ movementId: wasteAt.spoiled, day: '2027-02-03', kind: 'stock movement corrected', supplierId: null, lines: [{ stockItemId: ids.beef, baseUnits: 500, costSen: 1_500 }] });
    expect(fold(corrected('waste')).movements[0]?.lines).toEqual([{ stockItemId: ids.beef, baseUnits: -500, costSen: -1_500 }]);
  });
});
