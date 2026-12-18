// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { renderKiosk, rowsOf, stationTime, terminalByHand, type RenderedKiosk } from '@makan/station/testing';
import { menuItems } from '../../../menu-catalogue/domain/index.ts';
import { DraftStarted, issuedReceipts, tenderAttempts } from '../../domain/index.ts';
import { managerAlerts } from '../../domain/values.ts';

type RowOf<P extends { apply: (...args: never[]) => unknown }> = NonNullable<ReturnType<P['apply']>>;

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

/**
 * What the manager is told about a kiosk's card payments (payments 11.8,
 * 11.16, T8a, Q2): an attempt the system abandoned with nothing to void, a
 * void waiting for staff at the terminal, and a void nobody finished. Each
 * names the buzzer, the amount asked and when the payment started. A booted kiosk
 * on the emulated terminal, its clock moved by hand.
 */
type ByHand = ReturnType<typeof terminalByHand>;
/** `wrap`: the terminal the kiosk talks to, around the one by hand (a disk that fills as it answers). */
async function payAt12h05(scenario: Parameters<ByHand['terminal']['arm']>[0], wrap: (terminal: ByHand['terminal'], devices: ByHand['devices']) => ByHand['terminal'] = (terminal) => terminal) {
  const time = stationTime('2026-11-19T12:05:00.000+08:00');
  const { devices, terminal } = terminalByHand();
  kiosk = await renderKiosk(undefined, { devices: { ...devices, 'card terminal': wrap(terminal, devices) }, clock: time.clock, after: time.after });
  const { station } = kiosk;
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
  await kiosk.settle();
  await run('weigh bowl', { draftId });
  await run('review order', { draftId });
  const pay = async (answer: typeof scenario) => {
    terminal.arm(answer);
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    await station.effectsIdle();
  };
  await pay(scenario);
  const alerts = async () => managerAlerts(await rowsOf(station, tenderAttempts), { ago: () => 0 });
  const keep = async () => {
    await station.executor.keepDay();
    await station.effectsIdle();
  };
  return { station, time, terminal, devices, alerts, keep, pay };
}

describe('bill-and-receipt manager alerts for card payments', () => {
  it('a paid order alerts nobody', async () => {
    const { alerts } = await payAt12h05('approve');
    expect(await alerts()).toEqual([]);
  });

  it('a declined card alerts nobody until the third failed payment ends the order: order ended, for the amount asked (T4)', async () => {
    const { alerts, pay } = await payAt12h05('decline');
    await pay('card-not-presented');
    expect(await alerts()).toEqual([]);
    await pay('decline');
    expect((await alerts()).map(({ what, buzzer, amount }) => ({ what, buzzer, amount }))).toEqual([{ what: 'order ended', buzzer: 7, amount: 3400 }]);
  });

  it('a parked order shows while the kiosk waits on the terminal, so a manager can resolve it with a terminal check of the slip (T7a)', async () => {
    const { alerts } = await payAt12h05('timeout');
    expect((await alerts()).map(({ what, buzzer, amount }) => ({ what, buzzer, amount }))).toEqual([{ what: 'parked', buzzer: 7, amount: 3400 }]);
  });

  it('off the kiosk, a payment still in flight 90 s past its rail timeout is an answer the kiosk has not recorded (a full disk, a kiosk gone quiet): the command center shows it with no word from the kiosk', () => {
    const row = { attemptId: 'a1', stationId: 'u1', state: 'in flight', void: 'none', buzzer: 7, approvedGross: null, bill: { due: 3400 }, railTimeoutMs: 90_000, startedAt: '2026-11-19T04:05:00.000Z', terminalInvoice: null, answerRefused: null, orderEndedAt: null, terminalCheck: null } as unknown as RowOf<typeof tenderAttempts>;
    const since = (now: string) => (instant: string) => Date.parse(now) - Date.parse(instant);
    expect(managerAlerts(new Map([['a1', row]]), { ago: since('2026-11-19T04:08:00.000Z') })).toEqual([]);
    expect(managerAlerts(new Map([['a1', row]]), { ago: since('2026-11-19T04:08:00.001Z') }).map(({ what }) => what)).toEqual(['answer not recorded']);
  });

  it('an attempt abandoned with nothing to void: check the terminal, naming the buzzer, the amount and when the payment started', async () => {
    const { station, time, alerts, keep } = await payAt12h05('timeout');
    await time.advance(10 * 60_000 + 1_000, station);
    await keep();
    expect(await alerts()).toEqual([{ attemptId: expect.any(String) as unknown, what: 'check the terminal', outletId: station.binding.outletId, stationId: station.binding.stationId, buzzer: 7, amount: 3400, startedAt: '2026-11-19T04:05:00.000Z', terminalInvoice: null, tries: null }]);
  });

  it('an approval for another amount whose void nobody finishes at the terminal: void not done, for the amount approved', async () => {
    const { terminal, alerts, keep } = await payAt12h05('amount-differs');
    await keep();
    // Voids from the terminal by hand answer as armed: nobody finished this one.
    expect((await alerts()).map(({ what, buzzer, amount }) => ({ what, buzzer, amount }))).toEqual([{ what: 'void not done', buzzer: 7, amount: 3385 }]);
    expect(terminal.observed().filter((sent) => sent.kind === 'void')).toHaveLength(1);
  });

  it('an approval the full disk will not let the kiosk record, with nobody tapping after: the manager is alerted while it waits, and the kiosk records it by itself once there is room, charged once', async () => {
    let asked = 0;
    const { station, time, devices } = await payAt12h05('approve', (terminal, all) => ({
      ...terminal,
      charge: async (request) => {
        asked += 1;
        const answer = await terminal.charge(request);
        all['station event store'].arm('disk-full');
        return answer;
      },
    }));
    const disk = devices['station event store'];
    const stuck = () => station.effects().find((one) => one.effect === 'card charge');
    const alerts = async () => managerAlerts(await rowsOf(station, tenderAttempts), { chargeUnrecorded: stuck()?.unrecorded === true, ago: () => 0 }).map(({ what, buzzer, amount }) => ({ what, buzzer, amount }));
    // Nothing could record the approval: the kiosk says so, and the manager is told, while nobody taps.
    expect(asked).toBe(1);
    expect(stuck()).toMatchObject({ unrecorded: true, held: expect.stringContaining('is not recorded yet: trying again') as unknown });
    expect(await alerts()).toEqual([{ what: 'answer not recorded', buzzer: 7, amount: 3400 }]);
    await time.advance(20_000, station);
    expect(asked).toBe(1);
    // The disk has room again; still nobody taps. The loop's own timer records it: never a second sale.
    disk.arm('healthy');
    await time.advance(20_000, station);
    expect(asked).toBe(1);
    expect(stuck()?.unrecorded).toBe(false);
    const attempt = [...(await rowsOf(station, tenderAttempts)).values()][0];
    // Recovered as a call with no answer (parked, the terminal held), then the late hearing, a read that sends no sale, makes the bill.
    expect(attempt?.state).toBe('confirmed');
    expect(await alerts()).toEqual([]);
  });

  it('an approval recorded whose settled mark the filling disk refuses: the kiosk shows the charge stuck, the retry finds it recorded, and the manager is no longer alerted, charged once and billed once', async () => {
    let asked = 0;
    let staffSawItStuck = false;
    const { station, time } = await payAt12h05('approve', (terminal, all) => ({
      ...terminal,
      charge: async (request) => {
        asked += 1;
        const shown = kiosk;
        shown?.station.changed(() => {
          if (shown.station.effects().find((one) => one.effect === 'card charge')?.unrecorded === true) staffSawItStuck = true;
        });
        const answer = await terminal.charge(request);
        const store = all['station event store'];
        const mark = store.markEffect.bind(store);
        let full = true;
        store.markEffect = (stream, effect, which, to) => {
          if (full && effect === 'card charge' && which === 'settled') {
            full = false;
            return Promise.reject(new Error('station event store: disk full'));
          }
          return mark(stream, effect, which, to);
        };
        return answer;
      },
    }));
    const stuck = () => station.effects().find((one) => one.effect === 'card charge');
    const alerts = async () => managerAlerts(await rowsOf(station, tenderAttempts), { chargeUnrecorded: stuck()?.unrecorded === true, ago: () => 0 }).map(({ what }) => what);
    expect(staffSawItStuck).toBe(true);
    await time.advance(20_000, station);
    expect(asked).toBe(1);
    expect(stuck()?.unrecorded).toBe(false);
    const attempts = [...(await rowsOf(station, tenderAttempts)).values()];
    expect(attempts.map((attempt) => attempt.state)).toEqual(['confirmed']);
    expect([...(await rowsOf(station, issuedReceipts)).values()].map((row) => row.receiptNumber)).toHaveLength(1);
    expect(await alerts()).toEqual([]);
  });

  it('an order its failed payments ended names how many tries it took, and clears by itself 15 minutes after it ended', () => {
    const row = { attemptId: 'a1', stationId: 'u1', state: 'declined', void: 'none', buzzer: 12, approvedGross: null, bill: { due: 3850 }, startedAt: '2026-11-19T04:05:00.000Z', terminalInvoice: null, answerRefused: null, failedPaymentLimit: 2, orderEndedAt: '2026-11-19T12:06:00+08:00', orderEndedAfter: 3 } as unknown as RowOf<typeof tenderAttempts>;
    const rows = new Map([['a1', row]]);
    const since = (now: string) => (instant: string) => Date.parse(now) - Date.parse(instant);
    const ended = { attemptId: 'a1', what: 'order ended', stationId: 'u1', buzzer: 12, amount: 3850, startedAt: '2026-11-19T04:05:00.000Z', terminalInvoice: null, tries: 3 };
    expect(managerAlerts(rows, { ago: since('2026-11-19T04:20:59.000Z') })).toEqual([ended]);
    expect(managerAlerts(rows, { ago: since('2026-11-19T04:21:00.000Z') })).toEqual([]);
  });

  it('a void the terminal made of another sale (another card or amount): check the void, for the amount approved', () => {
    const row = { attemptId: 'a1', stationId: 'u1', state: 'declined', void: 'voided unmatched', buzzer: 7, approvedGross: 3385, bill: { due: 3400 }, startedAt: '2026-11-19T04:05:00.000Z', terminalInvoice: '000004', answerRefused: null } as unknown as RowOf<typeof tenderAttempts>;
    expect(managerAlerts(new Map([['a1', row]]), { ago: () => 0 })).toEqual([{ attemptId: 'a1', what: 'check the void', stationId: 'u1', buzzer: 7, amount: 3385, startedAt: '2026-11-19T04:05:00.000Z', terminalInvoice: '000004', tries: null }]);
  });
});
