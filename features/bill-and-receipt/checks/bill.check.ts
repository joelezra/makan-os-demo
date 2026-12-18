import type { StationId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const kiosk = { kind: 'device', stationId: 'u1' as StationId } as const;
const draftId = '0192a1b2-0000-7000-8000-00000000d0a1';
const itemId = '0192a1b2-0000-7000-8000-0000000017e1';
const offer = { offerId: '0192a1b2-0000-7000-8000-0000000a0f10', revision: 1 };
const terms = { minSpendSen: null, minSpendGrams: null, foodOnly: false };
const voucher = { voucherId: '0192a1b2-0000-7000-8000-0000000a0c10', offer, name: 'RM10 Cash Voucher', benefit: { kind: 'amount off' as const, sen: 1000 }, ...terms };
const card = { printRunId: '0192a1b2-0000-7000-8000-0000000a0e10', serial: 42, serialText: 'KM-CV-0042', offer, faceSen: 5000, ...terms };

/**
 * The first check covers the actor refusals: a draft is the station's own, so
 * staff, the owner included, are not allowed to work one, and a station is
 * not allowed to set an outlet's minimum bowl; all hold by
 * the declaration (actor kinds) before any decider. That an outlet manager
 * may not set it, the owner's alone, is the staff feature's (its recipes and
 * its cloud test of every owner-only command). The second covers the cloud's refusal of a command decided at the
 * station. The recipes prove the station-decided draft logic.
 */
export const billChecks = defineChecks(feature, (check) => [
  check('staff, the owner included, are not allowed to work a draft; a station is not allowed to set the minimum bowl; drafts and minimums show', { writes: true }, async (t) => {
    const reading = { netGrams: 250, stable: true, checksumOk: true, emptiedSinceLastBowl: true };
    t.expect((await t.run('start draft', {})).outcome).toBe('not allowed');
    t.expect((await t.run('pick base', { draftId, itemId })).outcome).toBe('not allowed');
    t.expect((await t.run('pick spice', { draftId, itemId })).outcome).toBe('not allowed');
    t.expect((await t.run('pick options', { draftId, choices: [] })).outcome).toBe('not allowed');
    t.expect((await t.run('set item count', { draftId, itemId, count: 1 })).outcome).toBe('not allowed');
    t.expect((await t.run('weigh bowl', { draftId, reading })).outcome).toBe('not allowed');
    t.expect((await t.run('remove bowl', { draftId, bowlId: draftId })).outcome).toBe('not allowed');
    t.expect((await t.run('review order', { draftId })).outcome).toBe('not allowed');
    t.expect((await t.run('lift weight lock', { draftId })).outcome).toBe('not allowed');
    t.expect((await t.run('end draft', { draftId, reason: 'started over' })).outcome).toBe('not allowed');
    t.expect((await t.run('apply voucher', { draftId, voucher })).outcome).toBe('not allowed');
    t.expect((await t.run('remove voucher', { draftId, reason: 'diner removed' })).outcome).toBe('not allowed');
    t.expect((await t.run('apply card', { draftId, card })).outcome).toBe('not allowed');
    t.expect((await t.run('remove card', { draftId, reason: 'diner removed' })).outcome).toBe('not allowed');
    t.expect((await t.run('set minimum weight', { outletId, grams: 250 }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('set orders without a bowl', { outletId, allowed: true }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('set station idle times', { outletId, askAfterSeconds: 30, countdownSeconds: 10 }, kiosk)).outcome).toBe('not allowed');
    t.expect(Array.isArray(await t.show('drafts'))).toBe(true);
    t.expect(Array.isArray(await t.show('minimum-weights'))).toBe(true);
    t.expect(Array.isArray(await t.show('orders-without-a-bowl'))).toBe(true);
    t.expect(Array.isArray(await t.show('station-idle-times'))).toBe(true);
  }),

  check('a kiosk that sends a draft command to the cloud is refused there, decided at the station, and the cloud writes no draft and holds no open one', { writes: true }, async (t) => {
    const reading = { netGrams: 250, stable: true, checksumOk: true, emptiedSinceLastBowl: true };
    const decidedAtTheStation = { outcome: 'refused', refusal: 'decided at the station' };
    const drafts = await t.show('drafts');
    const open = await t.show('open-drafts');
    t.expect(await t.run('start draft', {}, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('pick base', { draftId, itemId }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('pick spice', { draftId, itemId }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('pick options', { draftId, choices: [] }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('set item count', { draftId, itemId, count: 1 }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('weigh bowl', { draftId, reading }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('remove bowl', { draftId, bowlId: draftId }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('review order', { draftId }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('lift weight lock', { draftId }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('end draft', { draftId, reason: 'started over' }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('apply voucher', { draftId, voucher }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('remove voucher', { draftId, reason: 'no link at checkout' }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('apply card', { draftId, card }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('remove card', { draftId, reason: 'hold refused' }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.show('drafts')).toEqual(drafts);
    t.expect(await t.show('open-drafts')).toEqual(open);
  }),
]);
