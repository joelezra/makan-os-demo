import { describe, expect, it } from 'vitest';
import type { StationContext } from '@makan/contracts';
import { answerAsDemoCloud } from '../demo-cloud.ts';
import { DEMO_SHOP } from '../demo-shop.ts';
import type { FeatureStation } from '../kit/index.ts';

/**
 * The laptop's emulated cloud (`?cloud=emulated`) answers a command with the
 * demo of the feature that owns it, and only for a test outlet: a live kiosk
 * gets no answer from any feature's demo, whatever it asks.
 */
const u1 = DEMO_SHOP['u1'];
if (u1 === undefined) throw new Error('the demo shop has u1');
const open = { businessDay: { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } } as StationContext;
/** A feature whose demo answers every command it owns, and records where it was asked. */
const asked: unknown[] = [];
const answering: FeatureStation = { feature: 'fixture-feature', screens: {}, demoCloud: (request, at) => (asked.push(at), { outcome: 'refused', refusal: `answered ${request.kind}` }) };
const request = { feature: 'fixture-feature', kind: 'fixture command', body: {}, commandId: '0192a1b2-0000-7000-8000-00000000c0de' };
const noAnswer = { outcome: 'failed', cause: 'the emulated cloud gives no answer' };

describe("the laptop's emulated cloud", () => {
  it("answers a test outlet's kiosk with the owning feature's demo, at that station, outlet and day", () => {
    expect(answerAsDemoCloud(u1, open, [answering], request)).toEqual({ outcome: 'refused', refusal: 'answered fixture command' });
    expect(asked.at(-1)).toEqual({ groupId: u1.groupId, stationId: u1.stationId, outletId: u1.outletId, businessDay: open.businessDay });
  });

  it('never answers a live kiosk: no feature demo runs', () => {
    const before = asked.length;
    expect(answerAsDemoCloud({ ...u1, trading: { mode: 'live' } }, open, [answering], request)).toEqual(noAnswer);
    expect(asked.length).toBe(before);
  });

  it('gives no answer for a command no feature demo answers, or before the kiosk opens a day', () => {
    expect(answerAsDemoCloud(u1, open, [answering], { ...request, feature: 'another-fixture' })).toEqual(noAnswer);
    expect(answerAsDemoCloud(u1, { businessDay: null }, [answering], request)).toEqual(noAnswer);
  });
});
