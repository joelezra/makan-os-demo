import { describe, expect, it } from 'vitest';
import { rebuild } from '@makan/contracts';
import { fixtureStream, projectionContract } from '@makan/contracts/testing';
import { poolKey, tokenPool } from '../projections.ts';
import { feature } from '../index.ts';

const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const day = { date: '2026-11-17', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
const outlet = { outletId, businessDay: day };

/** Every projection rebuilds to what it maintained incrementally, over a stream that touches every kind it consumes. */
describe('token-pool projections', () => {
  const stream = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
    { kind: 'tokens made', payload: { kind: 'clip', tokens: [{ number: 1, code: '0000000000C1' }, { number: 2, code: '0000000000C2' }, { number: 3, code: '0000000000C3' }] }, outlet },
    { kind: 'tokens made', payload: { kind: 'buzzer', tokens: [{ number: 1, code: '0000000000B1' }] }, outlet },
    { kind: 'token deleted', payload: { kind: 'clip', number: 2, code: '0000000000C2' }, outlet },
    { kind: 'tokens made', payload: { kind: 'clip', tokens: [{ number: 2, code: '0000000000D2' }, { number: 4, code: '0000000000C4' }] }, outlet },
    { kind: 'stickers printed', payload: { kind: 'clip', asked: ['1-4'], tokens: [{ number: 2, code: '0000000000D2' }, { number: 4, code: '0000000000C4' }], sideMm: 40, output: 'sheet' }, outlet },
    { kind: 'token deleted', payload: { kind: 'buzzer', number: 1, code: '0000000000B1' }, outlet },
  ] as never);
  for (const projection of feature.projections) {
    it(`${projection.name}: incremental equals rebuilt`, () => {
      projectionContract(projection, stream);
    });
  }
});

/**
 * The first shape's kinds a store may still hold (tokens added, retired,
 * restored) fold into nothing: a token added then has no code, so no kiosk
 * may accept it, and the page never lists it.
 */
describe('token-pool, the first shape\'s kinds', () => {
  const made = { kind: 'tokens made', payload: { kind: 'buzzer', tokens: [{ number: 1, code: '0000000000B1' }] }, outlet } as const;
  const old = [
    { kind: 'tokens added', payload: { kind: 'buzzer', first: 1, last: 20 }, outlet },
    { kind: 'token retired', payload: { kind: 'buzzer', number: 3 }, outlet },
    { kind: 'token restored', payload: { kind: 'buzzer', number: 3 }, outlet },
    { kind: 'tokens added', payload: { kind: 'clip', first: 1, last: 40 }, outlet },
  ];
  const groupId = '0192a1b2-0000-7000-8000-000000000001';

  it('makes no row of their own, and leaves a pool made since as it is', () => {
    expect(rebuild(tokenPool, fixtureStream(feature, groupId, old as never)).size).toBe(0);
    const rows = rebuild(tokenPool, fixtureStream(feature, groupId, [...old, made] as never));
    expect([...rows.keys()]).toEqual([poolKey(outletId, 'buzzer')]);
    expect(rows.get(poolKey(outletId, 'buzzer'))?.tokens).toEqual([{ number: 1, code: '0000000000B1' }]);
  });
});
