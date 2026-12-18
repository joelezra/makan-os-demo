// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { Instant } from '@makan/contracts';
import { renderKiosk, rowsOf, stationTime, terminalByHand, type RenderedKiosk } from '@makan/station/testing';
import { BusinessDayCloseOrdered, openDay } from '../../../business-day/domain/index.ts';
import { menuItems } from '../../../menu-catalogue/domain/index.ts';
import { DraftStarted, draftPayments, drafts, tenderAttempts } from '../../domain/index.ts';
import { managerAlerts } from '../../domain/values.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

type Scenario = Parameters<ReturnType<typeof terminalByHand>['terminal']['arm']>[0];

async function answeredAfterClose(failedBefore: readonly Scenario[], last: Scenario, close: 'manager' | 'midnight' = 'manager') {
  const now = { at: close === 'manager' ? '2026-11-19T12:05:00.000+08:00' : '2026-11-19T23:58:00.000+08:00' };
  const time = stationTime(now.at);
  const hand = terminalByHand();
  const shown = await renderKiosk(undefined, { devices: hand.devices, clock: () => Instant.parse(new Date(now.at).toISOString()), after: time.after });
  kiosk = shown;
  const { station } = shown;
  const device = { kind: 'device', stationId: station.binding.stationId } as const;
  const run = async (kind: string, body: object) => {
    const answer = await station.executor.execute(kind, body, device);
    if (answer.outcome !== 'accepted') throw new Error(`${kind} refused: ${answer.refusal}`);
    return answer;
  };
  const menu = await rowsOf(station, menuItems);
  const pick = (section: string) => [...menu.entries()].find(([, item]) => item.active && item.price?.section === section)?.[0];
  const started = await run('start draft', {});
  const { draftId } = DraftStarted.payload.parse(started.events[0]?.payload);
  await run('pick base', { draftId, itemId: pick('base') });
  const spice = pick('spice');
  if (spice !== undefined) await run('pick spice', { draftId, itemId: spice });
  station.devices.scale.place(486);
  await shown.settle();
  await run('weigh bowl', { draftId });
  await run('review order', { draftId });
  const charge = async (scenario: Scenario) => {
    hand.terminal.arm(scenario);
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    for (let turn = 0; turn < 100 && hand.waiting() === 0; turn += 1) await new Promise((done) => setTimeout(done, 5));
    expect(hand.waiting()).toBe(1);
  };
  const settle = async () => {
    await station.executor.keepDay();
    await station.effectsIdle();
  };
  for (const failed of failedBefore) {
    await charge(failed);
    hand.answer();
    await settle();
  }
  await charge(last);
  if (close === 'manager') shown.hold([{ event: BusinessDayCloseOrdered, payload: { orderId: '0192a1b2-0000-7000-8000-0000000000c1', businessDay: '2026-11-19', reason: 'Ran out of soup base', closingTime: null, early: true }, atStationOutlet: true }]);
  else now.at = '2026-11-20T00:00:30.000+08:00';
  await station.executor.keepDay();
  expect([...(await station.executor.rows(openDay)).values()][0]).toMatchObject(close === 'manager' ? { businessDay: { date: '2026-11-19' }, day: 'closed' } : { businessDay: { date: '2026-11-20' }, day: 'open' });
  expect((await rowsOf(station, drafts)).get(draftId)).toMatchObject({ status: 'locked' });
  hand.answer();
  await settle();
  const attempts = [...(await rowsOf(station, tenderAttempts)).values()].filter((row) => row.draftId === draftId);
  return {
    attempt: attempts.at(-1),
    draft: (await rowsOf(station, drafts)).get(draftId),
    payments: (await rowsOf(station, draftPayments)).get(draftId),
    alerts: managerAlerts(await rowsOf(station, tenderAttempts), { ago: () => 0 }),
  };
}

describe('bill-and-receipt kiosk: a card answer heard in flight after the close (payments section 8)', () => {
  it('approved: the bill is issued on the closed day', async () => {
    const { attempt, payments, alerts } = await answeredAfterClose([], 'approve');
    expect(attempt).toMatchObject({ state: 'confirmed' });
    expect(payments?.bill?.receiptNumber).toBe('A-20261119-0001');
    expect(alerts).toEqual([]);
  });

  it('declined by the host: the draft ends day closed, with no bill', async () => {
    const { attempt, draft, payments, alerts } = await answeredAfterClose([], 'decline');
    expect(attempt).toMatchObject({ state: 'declined', declined: 'declined' });
    expect(payments).toMatchObject({ holding: null, bill: null });
    expect(draft).toMatchObject({ status: 'ended', ended: 'day closed' });
    expect(alerts).toEqual([]);
  });

  it('nothing presented: the draft ends day closed, with no bill', async () => {
    const { attempt, draft, alerts } = await answeredAfterClose([], 'card-not-presented');
    expect(attempt).toMatchObject({ state: 'declined', declined: 'nothing presented' });
    expect(draft).toMatchObject({ status: 'ended', ended: 'day closed' });
    expect(alerts).toEqual([]);
  });

  it('not sent: the draft ends day closed, with no bill', async () => {
    const { draft, payments, alerts } = await answeredAfterClose([], 'check-digit-rejected');
    expect(payments).toMatchObject({ holding: null, bill: null });
    expect(draft).toMatchObject({ status: 'ended', ended: 'day closed' });
    expect(alerts).toEqual([]);
  });

  it('the third failed payment: the draft ends day closed, not payment not completed, and the manager is not alerted', async () => {
    const { attempt, draft, payments, alerts } = await answeredAfterClose(['decline', 'card-not-presented'], 'decline');
    expect(attempt).toMatchObject({ state: 'declined', declined: 'declined' });
    expect(payments).toMatchObject({ holding: null, bill: null, attempts: 3 });
    expect(draft).toMatchObject({ status: 'ended', ended: 'day closed' });
    expect(alerts).toEqual([]);
  });

  it('the third failed payment heard after the auto-close opened the next day: the draft of the closed day ends day closed, and the manager is not alerted', async () => {
    const { attempt, draft, alerts } = await answeredAfterClose(['decline', 'card-not-presented'], 'decline', 'midnight');
    expect(attempt).toMatchObject({ state: 'declined', declined: 'declined' });
    expect(draft).toMatchObject({ status: 'ended', ended: 'day closed' });
    expect(alerts).toEqual([]);
  });
});
