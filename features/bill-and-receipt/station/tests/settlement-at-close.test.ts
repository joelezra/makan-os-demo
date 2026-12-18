// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { Instant } from '@makan/contracts';
import { renderKiosk, rowsOf, stationTime, terminalByHand, type RenderedKiosk } from '@makan/station/testing';
import { BusinessDayCloseOrdered, BusinessDayReopenOrdered, openDay } from '../../../business-day/domain/index.ts';
import { menuItems } from '../../../menu-catalogue/domain/index.ts';
import { DraftStarted, settlements } from '../../domain/index.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

const DAY = '2026-11-19';
const close = (orderId: string) => ({ event: BusinessDayCloseOrdered, payload: { orderId, businessDay: DAY, reason: 'Done for the night', closingTime: null, early: true }, atStationOutlet: true }) as const;
const reopen = (orderId: string) => ({ event: BusinessDayReopenOrdered, payload: { orderId, businessDay: DAY, reason: 'A late group came in' }, atStationOutlet: true }) as const;

async function kioskAt22() {
  const now = { at: `${DAY}T22:00:00.000+08:00` };
  const time = stationTime(now.at);
  const hand = terminalByHand();
  const shown = await renderKiosk(undefined, { devices: hand.devices, clock: () => Instant.parse(new Date(now.at).toISOString()), after: time.after });
  kiosk = shown;
  const { station } = shown;
  const settle = async () => {
    await station.executor.keepDay();
    await station.effectsIdle();
  };
  const settlement = async () => [...(await rowsOf(station, settlements)).values()][0];
  const closesSent = () => hand.terminal.observed().filter((sent) => sent.kind === 'close batch').length;
  return { shown, station, hand, settle, settlement, closesSent };
}

describe('bill-and-receipt kiosk: the card terminal settles once when the business day closes', () => {
  it('a close with nothing open settles once; a reopen and a second close send no second settlement', async () => {
    const { shown, station, settle, settlement, closesSent } = await kioskAt22();
    await settle();
    expect(await settlement()).toBeUndefined();
    shown.hold([close('0192a1b2-0000-7000-8000-0000000000c1')]);
    await settle();
    expect([...(await station.executor.rows(openDay)).values()][0]).toMatchObject({ day: 'closed' });
    expect(await settlement()).toMatchObject({ latest: { businessDay: DAY, answer: { outcome: 'closed', batch: '000001' }, result: 'settled' }, openOnTerminal: [] });
    shown.hold([close('0192a1b2-0000-7000-8000-0000000000c1'), reopen('0192a1b2-0000-7000-8000-0000000000c2')]);
    await settle();
    shown.hold([close('0192a1b2-0000-7000-8000-0000000000c1'), reopen('0192a1b2-0000-7000-8000-0000000000c2'), close('0192a1b2-0000-7000-8000-0000000000c3')]);
    await settle();
    expect([...(await station.executor.rows(openDay)).values()][0]).toMatchObject({ day: 'closed' });
    expect(closesSent()).toBe(1);
    expect(await station.executor.execute('send settlement', { businessDay: DAY }, { kind: 'system', process: 'tender runtime' })).toMatchObject({ outcome: 'refused', refusal: 'settlement already sent' });
  });

  it('a payment in flight at the close settles first, and only then the terminal settles', async () => {
    const { shown, station, hand, settle, settlement, closesSent } = await kioskAt22();
    const device = { kind: 'device', stationId: station.binding.stationId } as const;
    const run = async (kind: string, body: object) => {
      const answer = await station.executor.execute(kind, body, device);
      if (answer.outcome !== 'accepted') throw new Error(`${kind} refused: ${answer.refusal}`);
      return answer;
    };
    const menu = await rowsOf(station, menuItems);
    const pick = (section: string) => [...menu.entries()].find(([, item]) => item.active && item.price?.section === section)?.[0];
    const { draftId } = DraftStarted.payload.parse((await run('start draft', {})).events[0]?.payload);
    await run('pick base', { draftId, itemId: pick('base') });
    const spice = pick('spice');
    if (spice !== undefined) await run('pick spice', { draftId, itemId: spice });
    station.devices.scale.place(486);
    await shown.settle();
    await run('weigh bowl', { draftId });
    await run('review order', { draftId });
    hand.terminal.arm('approve');
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    for (let turn = 0; turn < 100 && hand.waiting() === 0; turn += 1) await new Promise((done) => setTimeout(done, 5));
    shown.hold([close('0192a1b2-0000-7000-8000-0000000000c1')]);
    await station.executor.keepDay();
    expect(await station.executor.execute('send settlement', { businessDay: DAY }, { kind: 'system', process: 'tender runtime' })).toMatchObject({ outcome: 'refused', refusal: 'attempt open' });
    expect(await settlement()).toMatchObject({ latest: null, openOnTerminal: [{ why: 'in flight' }] });
    expect(closesSent()).toBe(0);
    hand.answer();
    await settle();
    await settle();
    expect(await settlement()).toMatchObject({ latest: { businessDay: DAY, result: 'settled' }, openOnTerminal: [] });
    expect(closesSent()).toBe(1);
  });

  it('a terminal that cannot be reached is not settled, and the settlement is never sent again by itself', async () => {
    const { shown, hand, settle, settlement, closesSent } = await kioskAt22();
    hand.terminal.arm('cable-unplugged-before');
    shown.hold([close('0192a1b2-0000-7000-8000-0000000000c1')]);
    await settle();
    expect(await settlement()).toMatchObject({ latest: { businessDay: DAY, answer: { outcome: 'not sent', why: 'link down' }, result: 'not settled' } });
    hand.terminal.arm('approve');
    await settle();
    expect(closesSent()).toBe(0);
    expect(await settlement()).toMatchObject({ latest: { result: 'not settled' } });
  });
});
