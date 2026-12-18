import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { OutletSet, feature as org, outlets } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { ids, stockInStream } from './stock-in-fixture.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const commandId = '0192a1b2-0000-7000-8000-0000000e0001';
const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const countId = '0192a1b2-0000-7000-8000-0000000e0c01';
const staff = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2027-02-03T10:00:00+08:00' };
const outletLegalEntitySet = outlets.consumes.find((event) => event.kind !== OutletSet.kind)?.kind;
const stamp = { stockLocationId: ids.trx, outletId: ids.trxOutlet, trading: 'live', legalEntityId: ids.entity } as const;

const opened = [
  { kind: OutletSet.kind, payload: { outletId: ids.trxOutlet, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 4 } },
  { kind: outletLegalEntitySet, payload: { outletId: ids.trxOutlet, legalEntityId: ids.entity, from: '2027-01-01' } },
  { kind: 'stock location added', payload: { stockLocationId: ids.trx, place: { kind: 'outlet', outletId: ids.trxOutlet }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } },
  { kind: 'stock item added', payload: { stockItemId: ids.chilli, code: 'C1', name: 'Chilli', baseUnit: 'gram', category: 'other', packSizes: [], lotTracked: false, sourceIds: {} } },
  ...stockInStream,
];
const chilliCounted = [
  { kind: 'count started', payload: { countId, stockLocationId: ids.trx, outletId: ids.trxOutlet, trading: 'live', day: '2027-01-20', countScopeId: 'every-item', items: [{ stockItemId: ids.chilli, baseUnit: 'gram' }] } },
  {
    kind: 'count finished',
    payload: {
      ...stamp,
      movementId: '0192a1b2-0000-7000-8000-0000000e0c02',
      day: '2027-01-20',
      proof: [],
      suggestionId: null,
      receivedAt: null,
      countId,
      countScopeId: 'every-item',
      lines: [{ lineNumber: 1, stockItemId: ids.chilli, baseUnit: 'gram', expectedBaseUnits: 2_000, countedBaseUnits: 1_500, differenceBaseUnits: -500, differenceSen: 450, keyed: null }],
    },
  },
];
const januaryClosed = {
  kind: 'stock month closed',
  payload: { ...stamp, month: '2027-01', closingStock: [{ stockItemId: ids.chilli, baseUnits: 2_000, valueSen: 1_800 }], valueSen: 1_800, inTransit: [], inTransitValueSen: 0 },
};

const correct = (lines: readonly object[], movementId: string = ids.market) => ({ movementId, reason: 'Keyed the whole sack, half was turned away', lines });
const decide = (events: readonly object[], body: object) => given(feature, groupId, org).events(events as never).when({ kind: 'correct stock movement', body, commandId }, staff).decision;
const corrected = (events: readonly object[], body: object) => {
  const decision = decide(events, body);
  if (decision.outcome !== 'accepted') throw new Error(`refused: ${decision.refusal}`);
  const [event] = decision.events;
  return event?.payload as { day: string; correctsMovementKind: string; lines: readonly object[] };
};
const refusal = (events: readonly object[], body: object) => {
  const decision = decide(events, body);
  return decision.outcome === 'refused' ? decision.refusal : 'accepted';
};

describe('wms corrections', () => {
  it("corrects a delivery line on the original's day, its cost following the quantity at the line's own unit cost, half up", () => {
    const payload = corrected(opened, correct([{ lineNumber: 1, baseUnits: 1_499 }]));
    expect(payload).toMatchObject({ day: '2027-01-12', correctsMovementKind: 'supplier delivery' });
    expect(payload.lines).toEqual([{ lineNumber: 1, stockItemId: ids.chilli, baseUnit: 'gram', was: { baseUnits: 2_000, costSen: 1_800 }, now: { baseUnits: 1_499, costSen: 1_349 }, changeBaseUnits: -501, changeSen: -451, stockChange: 'down' }]);
  });

  it('lands today when the original is in a closed stock month, and moves no stock where a count since stands', () => {
    expect(corrected([...opened, januaryClosed], correct([{ lineNumber: 1, baseUnits: 1_500 }])).day).toBe('2027-02-03');
    expect(corrected([...opened, ...chilliCounted], correct([{ lineNumber: 1, baseUnits: 1_500 }])).lines).toMatchObject([{ changeBaseUnits: -500, stockChange: 'none' }]);
  });

  it("refuses by the manifest's order", () => {
    expect(refusal(opened, correct([{ lineNumber: 1, baseUnits: 1 }], nowhere))).toBe('unknown stock movement');
    expect(refusal(opened, correct([{ lineNumber: 2, baseUnits: 1 }]))).toBe('not a line of the stock movement');
    expect(refusal(opened, correct([{ lineNumber: 1, baseUnits: 2_000 }]))).toBe('correction changes nothing');
    expect(refusal(opened, correct([{ lineNumber: 1, baseUnits: 2_000, costSen: 1_800 }]))).toBe('correction changes nothing');
    expect(refusal(opened, correct([{ lineNumber: 1, baseUnits: 0, costSen: 0 }]))).toBe('accepted');
  });
});
