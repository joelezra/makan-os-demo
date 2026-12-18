import { describe, expect, it } from 'vitest';
import { rebuild, runsIn, type AnyProjection, type GroupId, type StoredEvent } from '@makan/contracts';
import { memoryRecords } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { recordOutletSales } from '../process.ts';
import { baseId, bowlA, closed, fixedA, issuedA, issuedB, outletId, refunded, teaA, teaId } from './fixtures.ts';

const readsOf = (stream: readonly StoredEvent[]) => ({
  get: <P extends AnyProjection>(projection: P, _group: GroupId, key: string) => Promise.resolve(rebuild(projection, stream).get(key) as ReturnType<P['apply']> | undefined),
  list: () => Promise.resolve([]),
});

const react = (stream: readonly StoredEvent[], close = closed('2026-11-18')) => recordOutletSales.react(close, { records: memoryRecords(), projections: readsOf(stream) });

const record = (lines: readonly object[], day = '2026-11-18') => [{ kind: recordOutletSales.issues[0]?.kind, body: { outletId, day, lines } }];

describe(recordOutletSales.name, () => {
  it("a station's close records the outlet's day so far: each bowl once, as grams of its soup base, never its fixed amount as a second sale", async () => {
    expect(await react([issuedA, issuedB])).toEqual(record([{ menuItemId: baseId, sold: { kind: 'grams', grams: 800 } }, { menuItemId: teaId, sold: { kind: 'count', count: 1 } }]));
  });

  it("every station's close of the day asks for the same figures, so WMS records the day once and refuses the rest as unchanged", async () => {
    const stream = [issuedA, issuedB];
    const closes = await Promise.all(['u1', 'u2', 'kds-1'].map((station, n) => react(stream, closed('2026-11-18', station, n))));
    expect(new Set(closes.map((commands) => JSON.stringify(commands))).size).toBe(1);
  });

  it('a close after a reopen and another sale asks for the new total, which replaces the day', async () => {
    expect(await react([issuedA])).toEqual(record([{ menuItemId: baseId, sold: { kind: 'grams', grams: 486 } }, { menuItemId: teaId, sold: { kind: 'count', count: 1 } }]));
    expect(await react([issuedA, issuedB])).toEqual(record([{ menuItemId: baseId, sold: { kind: 'grams', grams: 800 } }, { menuItemId: teaId, sold: { kind: 'count', count: 1 } }]));
  });

  it('a refund moves no stock: what it takes back was already made, so a close asks for the same figures with or without refunds, that day or later', async () => {
    const sold = record([{ menuItemId: baseId, sold: { kind: 'grams', grams: 800 } }, { menuItemId: teaId, sold: { kind: 'count', count: 1 } }]);
    const stream = [issuedA, issuedB, refunded('2026-11-18', [{ lineId: bowlA, quantity: 100 }, { lineId: fixedA, quantity: 1 }, { lineId: teaA, quantity: 1 }]), refunded('2026-11-19', [{ lineId: teaA, quantity: 1 }], 1)];
    expect(await react(stream)).toEqual(sold);
    expect(await react(stream, closed('2026-11-19', 'u1', 1))).toEqual([]);
  });

  it('a day with no sales records nothing, and a close the process could not finish records nothing', async () => {
    expect(await react([])).toEqual([]);
    expect(recordOutletSales.fallback(closed('2026-11-18'))).toEqual([]);
  });

  it('runs only where WMS and POS are both on: a WMS-only group never has it', () => {
    expect(runsIn(feature.pillar, ['WMS'])).toBe(false);
    expect(runsIn(feature.pillar, ['WMS', 'POS'])).toBe(true);
    expect(runsIn(feature.pillar, null)).toBe(true);
  });
});
