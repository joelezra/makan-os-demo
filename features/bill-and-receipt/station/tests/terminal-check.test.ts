// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { renderKiosk, rowsOf, stationTime, terminalByHand, type RenderedKiosk } from '@makan/station/testing';
import { menuItems } from '../../../menu-catalogue/domain/index.ts';
import { DraftStarted, TerminalCheckRecorded, draftPayments, tenderAttempts } from '../../domain/index.ts';
import { managerAlerts } from '../../domain/values.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

/**
 * A manager's terminal check resolves a stuck card payment from what the
 * terminal shows (payments T7a, T9a, P11), through every layer: the emulated
 * terminal leaves the sale unanswered (adapter), the card charge parks it and
 * holds the terminal (effect runtime), the terminal check comes down from the cloud and the
 * kiosk's tender runtime applies it (reaction, decider), and the alerts the
 * kiosk and the command center show clear (the shared alert list). Bill: one
 * 486 g bowl at RM34.00, buzzer 7, paid by card at 12:05.
 */
async function payAt12h05(scenario: Parameters<ReturnType<typeof terminalByHand>['terminal']['arm']>[0]) {
  const time = stationTime('2026-11-19T12:05:00.000+08:00');
  const { devices, terminal } = terminalByHand();
  const shown = await renderKiosk(undefined, { devices: { ...devices, 'card terminal': terminal }, clock: time.clock, after: time.after });
  kiosk = shown;
  const { hold } = shown;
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
  terminal.arm(scenario);
  await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
  await station.effectsIdle();
  const attempt = async () => {
    const [row] = (await rowsOf(station, tenderAttempts)).values();
    if (row === undefined) throw new Error('no attempt');
    return row;
  };
  const alerts = async () => managerAlerts(await rowsOf(station, tenderAttempts), { ago: () => 0 }).map(({ what, buzzer, amount }) => ({ what, buzzer, amount }));
  const keep = async () => {
    await station.executor.keepDay();
    await station.effectsIdle();
  };
  /** Each manager's terminal check as the cloud sends it down to the kiosk's outlet (its own id), then the kiosk's next round. */
  let checks = 0;
  const recorded = async (finding: object, stationId: string = station.binding.stationId) => {
    checks += 1;
    hold([{ event: TerminalCheckRecorded, payload: { checkId: `0192a1b2-0000-7000-8000-00000000c10${String(checks)}`, stationId, attemptId: (await attempt()).attemptId, finding }, atStationOutlet: true }]);
    await keep();
  };
  const cardHeld = () => station.effects().find((one) => one.effect === 'card charge')?.held ?? null;
  return { station, time, terminal, draftId, run, attempt, alerts, keep, recorded, cardHeld };
}

const byCard = { outcome: 'approved', paidBy: 'card', terminalInvoice: '000004', approvalCode: '770926', seenOn: 'receipt' } as const;
const notCharged = { outcome: 'not charged', seenOn: 'transaction history' } as const;
const voidedByHand = { outcome: 'voided by hand', terminalInvoice: '000004', seenOn: 'receipt' } as const;

describe("bill-and-receipt: a manager's terminal check resolves a stuck card payment", () => {
  it('a parked sale the terminal shows approved: the hold ends, the bill is issued for the amount asked, and nothing is sent to the terminal again', async () => {
    const { station, terminal, draftId, attempt, alerts, recorded, cardHeld } = await payAt12h05('timeout');
    expect((await attempt()).state).toBe('parked');
    expect(cardHeld()).toBe('waiting for the card terminal to be free');
    // Parked, the manager sees it: the diner may be waiting, and the terminal's slip resolves it.
    expect(await alerts()).toEqual([{ what: 'parked', buzzer: 7, amount: 3400 }]);
    await recorded(byCard);
    expect(await attempt()).toMatchObject({ state: 'confirmed', terminalInvoice: '000004', approvedGross: 3400, terminalCheck: { finding: 'approved', seenOn: 'receipt' } });
    expect((await rowsOf(station, draftPayments)).get(draftId)).toMatchObject({ holding: null, bill: { collected: 3400 } });
    expect(cardHeld()).toBeNull();
    expect(await alerts()).toEqual([]);
    expect(terminal.observed().map((sent) => sent.kind)).toEqual(['charge']);
  });

  it('a terminal check for another kiosk is not this one to apply', async () => {
    const { attempt, recorded } = await payAt12h05('timeout');
    await recorded(byCard, 'u2');
    expect((await attempt()).state).toBe('parked');
  });

  it('an abandoned sale the terminal shows approved stays owed to the diner until a void done by hand is recorded; the kiosk never sends a void on a typed invoice', async () => {
    const { station, time, terminal, attempt, alerts, keep, recorded } = await payAt12h05('timeout');
    await time.advance(10 * 60_000 + 1_000, station);
    await keep();
    expect(await alerts()).toEqual([{ what: 'check the terminal', buzzer: 7, amount: 3400 }]);
    await recorded(byCard);
    expect(await alerts()).toEqual([{ what: 'charged, no order', buzzer: 7, amount: 3400 }]);
    expect(terminal.observed().map((sent) => sent.kind)).toEqual(['charge']);
    await recorded(voidedByHand);
    expect(await attempt()).toMatchObject({ state: 'abandoned', void: 'voided by hand' });
    expect(await alerts()).toEqual([]);
    expect(terminal.observed().map((sent) => sent.kind)).toEqual(['charge']);
  });

  it('an abandoned sale the terminal shows not charged: the alert clears', async () => {
    const { station, time, alerts, keep, recorded } = await payAt12h05('timeout');
    await time.advance(10 * 60_000 + 1_000, station);
    await keep();
    await recorded(notCharged);
    expect(await alerts()).toEqual([]);
  });

  it("a void nobody finished at the terminal, done by hand and recorded: the alert clears and the diner's order pays again", async () => {
    const { terminal, draftId, run, attempt, alerts, keep, recorded } = await payAt12h05('amount-differs');
    await keep();
    expect(await alerts()).toEqual([{ what: 'void not done', buzzer: 7, amount: 3385 }]);
    const { terminalInvoice } = await attempt();
    // The void receipt names another sale's invoice: not this one, and the void stays owed.
    await recorded({ ...voidedByHand, terminalInvoice: '999999' });
    expect(await alerts()).toEqual([{ what: 'void not done', buzzer: 7, amount: 3385 }]);
    await recorded({ ...voidedByHand, terminalInvoice });
    expect(await attempt()).toMatchObject({ void: 'voided by hand', terminalCheck: { finding: 'voided by hand' } });
    expect(await alerts()).toEqual([]);
    expect(terminal.observed().map((sent) => sent.kind)).toEqual(['charge', 'void']);
    terminal.arm('approve');
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
  });
});
