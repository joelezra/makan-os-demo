import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';

/** Given events, when a command, then the decision (fnb-pos docs/spec/token-pool-page.md round 3, T1 and T2). */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const manager = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' }, at: '2026-11-17T10:00:00+08:00' };
const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } };

const otherOutlet = '0192a1b2-0000-7000-8000-0000000de302';
const otherSet = { ...outletSet, payload: { ...outletSet.payload, outletId: otherOutlet } };
const day = { date: '2026-11-17', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
type Kind = 'buzzer' | 'clip';
const code = (n: number, tag = 'A') => `${tag.repeat(8)}${String(n).padStart(4, '0')}`;
const made = (kind: Kind, numbers: readonly number[], outlet = outletId, tag = 'A') => ({ kind: 'tokens made', payload: { kind, tokens: numbers.map((number) => ({ number, code: code(number, tag) })) }, outlet: { outletId: outlet, businessDay: day } });
const deleted = (kind: Kind, number: number, tag = 'A') => ({ kind: 'token deleted', payload: { kind, number, code: code(number, tag) }, outlet: { outletId, businessDay: day } });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, at) => from + at);

const decide = (command: { kind: string; body: object }, events: readonly object[] = [], commandId?: string) => given(feature, groupId, organisation).events([outletSet, otherSet, ...events] as never).when({ ...command, ...(commandId !== undefined && { commandId }) }, manager);
const make = (kind: Kind, count: number) => ({ kind: 'make tokens', body: { outletId, kind, count } });
const remove = (kind: Kind, number: number) => ({ kind: 'delete token', body: { outletId, kind, number } });
/** The numbers and codes of the tokens an accepted make emitted. */
const tokensOf = (decision: unknown): readonly { number: number; code: string }[] => (decision as { decision: { events?: readonly { payload: { tokens: { number: number; code: string }[] } }[] } }).decision.events?.[0]?.payload.tokens ?? [];


describe('make tokens', () => {
  it('starts an empty pool at 1, each token with a code of 12 base32 characters', () => {
    const tokens = tokensOf(decide(make('clip', 3)));
    expect(tokens.map((token) => token.number)).toEqual([1, 2, 3]);
    for (const token of tokens) expect(token.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
    expect(new Set(tokens.map((token) => token.code)).size).toBe(3);
  });

  it('takes the lowest free numbers, the gaps a delete left first', () => {
    const events = [made('clip', range(1, 30)), deleted('clip', 3), deleted('clip', 5)];
    expect(tokensOf(decide(make('clip', 3), events)).map((token) => token.number)).toEqual([3, 5, 31]);
  });

  it('gives a number made again a new code', () => {
    const first = tokensOf(decide(make('buzzer', 1), [], '0192a1b2-0000-7000-8000-00000000c001'))[0];
    const again = tokensOf(decide(make('buzzer', 1), [made('buzzer', [1]), deleted('buzzer', 1)], '0192a1b2-0000-7000-8000-00000000c002'))[0];
    expect(again?.number).toBe(1);
    expect(again?.code).not.toBe(first?.code);
  });

  it('makes the same codes for a retried command id', () => {
    const id = '0192a1b2-0000-7000-8000-00000000c003';
    expect(tokensOf(decide(make('clip', 4), [], id))).toEqual(tokensOf(decide(make('clip', 4), [], id)));
  });

  it('keeps each kind and each outlet apart', () => {
    expect(tokensOf(decide(make('buzzer', 2), [made('clip', range(1, 30)), made('buzzer', range(1, 50), otherOutlet)])).map((token) => token.number)).toEqual([1, 2]);
  });

  it('refuses more than 200 at once, saying the most', () => {
    expect(decide(make('buzzer', 201))).toRefuse('too many at once', { most: 200 });
  });

  it('refuses a run that needs more numbers than are free, saying how many are', () => {
    const events = [1, 201, 401, 601, 801].map((from) => made('buzzer', range(from, Math.min(from + 199, 900))));
    expect(decide(make('buzzer', 150), events)).toRefuse('not enough numbers', { free: 99 });
    expect(tokensOf(decide(make('buzzer', 99), events)).map((token) => token.number)).toEqual(range(901, 999));
  });

  it('refuses an outlet the group does not have', () => {
    expect(decide({ kind: 'make tokens', body: { outletId: nowhere, kind: 'clip', count: 1 } })).toRefuse('unknown outlet');
  });
});

describe('delete token', () => {
  it('deletes a live token by its number, naming its code', () => {
    expect(decide(remove('clip', 12), [made('clip', range(1, 30))])).toAccept([{ kind: 'token deleted', payload: { kind: 'clip', number: 12, code: code(12) } }]);
  });

  it('deletes the token now under a number made again, not the deleted one', () => {
    expect(decide(remove('clip', 2), [made('clip', [1, 2]), deleted('clip', 2), made('clip', [2], outletId, 'B')])).toAccept([{ kind: 'token deleted', payload: { kind: 'clip', number: 2, code: code(2, 'B') } }]);
  });

  it('refuses a number that is not live', () => {
    expect(decide(remove('clip', 31), [made('clip', range(1, 30))])).toRefuse('no such token');
    expect(decide(remove('clip', 12), [made('clip', range(1, 30)), deleted('clip', 12)])).toRefuse('no such token');
    expect(decide(remove('buzzer', 1), [made('clip', [1])])).toRefuse('no such token');
  });

  it('refuses an outlet the group does not have', () => {
    expect(decide({ kind: 'delete token', body: { outletId: nowhere, kind: 'clip', number: 1 } })).toRefuse('unknown outlet');
  });
});
