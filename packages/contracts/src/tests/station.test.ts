import { describe, expect, it } from 'vitest';
import { authorityOf, checkAdapters, defineCommand, defineSeam, FIRST_TEST_EPOCH, seesTrading, type TestEpoch } from '../index.ts';
import { z } from 'zod';

const epoch2 = 2 as TestEpoch;

describe('seesTrading: the one test/live filter (RATIONALE 3.4)', () => {
  it('a live event is seen by every consumer', () => {
    expect(seesTrading(undefined, { mode: 'live' }, undefined)).toBe(true);
    expect(seesTrading('live', { mode: 'live' }, FIRST_TEST_EPOCH)).toBe(true);
    expect(seesTrading('all', { mode: 'live' }, epoch2)).toBe(true);
  });

  it('a test event is hidden from a consumer that says nothing or says live: reports, points, e-invoice', () => {
    expect(seesTrading(undefined, { mode: 'test', epoch: FIRST_TEST_EPOCH }, FIRST_TEST_EPOCH)).toBe(false);
    expect(seesTrading('live', { mode: 'test', epoch: FIRST_TEST_EPOCH }, FIRST_TEST_EPOCH)).toBe(false);
  });

  it("a test event is seen by an `all` consumer only while its epoch is the outlet's current one", () => {
    expect(seesTrading('all', { mode: 'test', epoch: FIRST_TEST_EPOCH }, FIRST_TEST_EPOCH)).toBe(true);
    expect(seesTrading('all', { mode: 'test', epoch: FIRST_TEST_EPOCH }, epoch2)).toBe(false);
    expect(seesTrading('all', { mode: 'test', epoch: FIRST_TEST_EPOCH }, undefined)).toBe(false);
  });
});

describe('checkAdapters: F16, a live outlet runs only real adapters in their live mode', () => {
  const scale = { seam: defineSeam<object>()('scale', ['stable']), traits: { pays: false, runsOn: 'device' } as const, modeOf: (a: string) => (a === 'emulator' ? 'emulator' : 'live') };
  const card = { seam: defineSeam<object>()('card terminal', ['approve']), traits: { pays: true, runsOn: 'device' } as const, modeOf: (a: string) => (a === 'emulator' ? 'emulator' : a === 'ghl-test' ? 'test' : 'live') };

  it('a test outlet may run any mix', () => {
    expect(checkAdapters('test', { scale: 'imin', 'card terminal': 'emulator' }, [scale, card])).toEqual({ ok: true });
    expect(checkAdapters('test', { scale: 'emulator', 'card terminal': 'ghl-test' }, [scale, card])).toEqual({ ok: true });
  });

  it('a live outlet refuses an emulator, a real adapter in its test mode, and a seam with no adapter chosen', () => {
    expect(checkAdapters('live', { scale: 'imin', 'card terminal': 'ghl' }, [scale, card])).toEqual({ ok: true });
    expect(checkAdapters('live', { scale: 'emulator', 'card terminal': 'ghl-test' }, [scale, card])).toEqual({
      ok: false,
      problems: ['scale runs its emulator on a live outlet', 'card terminal runs ghl-test in its test mode on a live outlet, where a wrong adapter costs money'],
    });
    expect(checkAdapters('live', { scale: 'imin' }, [scale, card])).toEqual({ ok: false, problems: ['card terminal has no adapter chosen'] });
  });

  it('every outlet refuses a seam with no adapter chosen', () => {
    expect(checkAdapters('test', {}, [scale])).toEqual({ ok: false, problems: ['scale has no adapter chosen'] });
  });
});

describe('authorityOf', () => {
  it('a command is decided in the cloud unless it says station', () => {
    const cloud = defineCommand({ kind: 'note thing', intent: 'x', actorKinds: ['staff'], schema: z.object({}) });
    expect(authorityOf(cloud)).toBe('cloud');
    expect(authorityOf({ ...cloud, authority: 'station' })).toBe('station');
  });
});
