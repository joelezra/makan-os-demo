// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { Series, stationStream } from '@makan/contracts';
import { DEMO_SHOP, renderKiosk, rowsOf, stationTime, terminalByHand, type RenderedKiosk } from '@makan/station/testing';
import { menuItems } from '../../../menu-catalogue/domain/index.ts';
import { DraftStarted, drafts, draftPayments, tenderAttempts } from '../../domain/index.ts';


let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

/**
 * What the kiosk does after the terminal (payments T7, T8, T10, 11.6 to 11.8,
 * 11.16): the park window and its abandon, an answer heard late, and the void
 * of an approval it does not keep, which staff finish at the terminal (its
 * host menu, then OK). A booted kiosk on the card terminal's emulator, its
 * clock and timers moved by hand. Never a real terminal.
 */
/** A diner's 486 g bowl on `shown`'s kiosk, reviewed and locked for payment; `run` runs a command as the kiosk device and throws on a refusal. */
async function lockedOrder(shown: RenderedKiosk) {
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
  return { run, draftId };
}

async function parkedOrPaying(scenario: Parameters<ReturnType<typeof terminalByHand>['terminal']['arm']>[0], { staffAtTheTerminal = false, voidsWaitForStaff = false } = {}) {
  const time = stationTime('2026-11-19T12:05:00.000+08:00');
  // The kiosk's emulators; its terminal answers at once.
  const { devices, terminal } = terminalByHand();
  const kept = { ...devices, 'card terminal': terminal };
  kiosk = await renderKiosk(undefined, { devices: kept, clock: time.clock, after: time.after });
  const { station } = kiosk;
  const { run, draftId } = await lockedOrder(kiosk);
  terminal.arm(scenario);
  // Staff will pick the host and press OK on the terminal when a void reaches it.
  if (staffAtTheTerminal) terminal.confirmVoid();
  // As the X990: a void sits on the terminal's host menu until staff finish it.
  if (voidsWaitForStaff) terminal.voidsWaitForStaff();
  await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
  await station.effectsIdle();
  const attempt = async () => [...(await rowsOf(station, tenderAttempts)).values()].find((row) => row.draftId === draftId);
  const payments = async () => (await rowsOf(station, draftPayments)).get(draftId);
  const draft = async () => (await rowsOf(station, drafts)).get(draftId);
  /** The station's own work comes due (its 30 s poll, or the next tap): what the park window's end and an owed void need. */
  const keep = async () => {
    await station.executor.keepDay();
    await station.effectsIdle();
  };
  const stored = async (kind: string) => (await station.store.read(stationStream(station.binding.stationId, station.binding.series), 0, 10_000)).filter((event) => event.kind === kind);
  return { station, time, terminal, devices: kept, draftId, attempt, payments, draft, keep, stored };
}

describe('bill-and-receipt kiosk after the terminal: the park window', () => {
  it('a terminal silent past the park window: the system abandons the attempt, the draft ends, the buzzer is free, and the manager closes it (11.8)', async () => {
    const { station, time, attempt, payments, draft, keep, stored } = await parkedOrPaying('timeout');
    expect(await attempt()).toMatchObject({ state: 'parked' });
    await time.advance(9 * 60_000, station);
    await keep();
    expect(await attempt()).toMatchObject({ state: 'parked' });
    await time.advance(61_000, station);
    await keep();
    expect(await attempt()).toMatchObject({ state: 'abandoned', void: 'none' });
    expect(await payments()).toMatchObject({ holding: null, bill: null });
    expect(await draft()).toMatchObject({ status: 'ended', ended: 'payment not completed' });
    // Closed by the system, never a person, and left to the manager: a parked attempt has no invoice to void.
    const [abandoned] = await stored('tender attempt abandoned');
    expect(abandoned).toMatchObject({ actor: { kind: 'system' }, payload: { closure: 'manager' } });
  });

  it('an approval heard while parked confirms the payment late and issues the bill', async () => {
    const { station, time, terminal, attempt, payments } = await parkedOrPaying('late-answer-after-abandon');
    expect(await attempt()).toMatchObject({ state: 'parked' });
    // The terminal finally answers, within the window: the kiosk hears it on its next ask.
    terminal.releaseLate();
    await time.advance(30_000, station);
    expect(await attempt()).toMatchObject({ state: 'confirmed' });
    expect((await payments())?.bill?.receiptNumber).toMatch(/^A-/);
  });

  it('nobody at the kiosk types an answer: an approval sent as the kiosk device (its screens, a LAN peer) is refused and issues no bill (G71)', async () => {
    const { station, attempt, payments } = await parkedOrPaying('timeout');
    const parked = await attempt();
    expect(parked).toMatchObject({ state: 'parked' });
    const due = parked?.bill.due ?? 0;
    const approval = { terminalId: null, merchantId: null, batch: null, terminalInvoice: '000004', trace: '000006', approvalCode: '770926', payer: { kind: 'card', scheme: 'mastercard', schemeName: 'MASTER', last4: '7973' }, requested: due, gross: due, net: 0, responseCode: '00', frameHash: 'a'.repeat(64) };
    const device = { kind: 'device', stationId: station.binding.stationId } as const;
    for (const kind of ['resolve attempt', 'record rail answer']) {
      expect(await station.executor.execute(kind, { attemptId: parked?.attemptId, answer: { outcome: 'approved', approval } }, device)).toMatchObject({ outcome: 'refused', refusal: 'actor not allowed' });
    }
    expect(await attempt()).toMatchObject({ state: 'parked' });
    expect(await payments()).toMatchObject({ bill: null });
  });
});

describe('bill-and-receipt kiosk after the terminal: voids', () => {
  it('an approval for another amount is declined and voided by its invoice for what was approved, once staff finish it at the terminal (11.16)', async () => {
    const { terminal, attempt, payments, keep, stored } = await parkedOrPaying('amount-differs', { staffAtTheTerminal: true });
    // The void goes to the terminal as soon as the decline is recorded, and staff are alerted to finish it there.
    await keep();
    expect(await attempt()).toMatchObject({ state: 'declined', declined: 'partial approval', void: 'voided' });
    expect(await payments()).toMatchObject({ holding: null, bill: null });
    const voids = terminal.observed().filter((sent) => sent.kind === 'void');
    expect(voids).toEqual([expect.objectContaining({ kind: 'void', amount: 3385 })]);
    // Sent and recorded by the system, never by the kiosk device.
    expect((await stored('tender attempt void sent'))[0]).toMatchObject({ actor: { kind: 'system' } });
    // Never sent twice.
    await keep();
    expect(terminal.observed().filter((sent) => sent.kind === 'void')).toHaveLength(1);
  });

  it('a restart during a void leaves the terminal held for the void\'s whole bound: the void is never sent again, it is recorded unresolved (station restarted), and the draft takes no second payment', async () => {
    const { time, terminal, devices, stored, draftId } = await parkedOrPaying('amount-differs', { voidsWaitForStaff: true });
    // The decline is recorded and the void reaches the terminal, where it waits on the host menu: nobody finishes it.
    if (kiosk === undefined) throw new Error('no kiosk');
    const first = kiosk.station;
    await first.executor.keepDay();
    for (let turn = 0; turn < 50 && terminal.observed().every((sent) => sent.kind !== 'void'); turn += 1) await new Promise((done) => setTimeout(done, 5));
    expect(terminal.observed().filter((sent) => sent.kind === 'void')).toHaveLength(1);
    const voidReached = Date.parse(time.clock());
    // The kiosk loses power mid-void, and boots again on the same store and terminal.
    await kiosk.unmount();
    kiosk = await renderKiosk(undefined, { devices, clock: time.clock, after: time.after });
    const again = kiosk.station;
    await again.effectsIdle();
    expect(terminal.observed().filter((sent) => sent.kind === 'void')).toHaveLength(1);
    const notConfirmed = (await again.store.read(stationStream(again.binding.stationId, again.binding.series), 0, 10_000)).filter((event) => event.kind === 'tender attempt void not confirmed');
    expect(notConfirmed.map((event) => event.payload)).toEqual([expect.objectContaining({ answer: 'unresolved' })]);
    expect(await stored('tender attempt voided')).toEqual([]);
    // The void is not done, so the draft takes no second payment (two charges never stand), and the terminal stays held for the void's 190 s bound from when it reached the terminal, then the 90 s hold, not 90 s after the boot.
    terminal.arm('approve');
    const retried = await again.executor.execute('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } }, { kind: 'device', stationId: again.binding.stationId });
    expect(retried).toMatchObject({ outcome: 'refused', refusal: 'void owed' });
    const holdEnds = voidReached + 190_000 + 90_000;
    await time.advance(holdEnds - Date.parse(time.clock()) - 1_000, again);
    expect(again.effects().find((one) => one.effect === 'card void')).not.toMatchObject({ held: null });
    await time.advance(2_000, again);
    expect(again.effects().find((one) => one.effect === 'card void')).toMatchObject({ held: null });
    expect(terminal.observed().filter((sent) => sent.kind === 'charge')).toHaveLength(1);
  });

  it('an approval heard after the abandon is recorded, never a bill; its void nobody finishes stays owed (T8, 8a)', async () => {
    const { station, time, terminal, attempt, payments, keep, stored } = await parkedOrPaying('late-answer-after-abandon');
    await time.advance(10 * 60_000 + 1_000, station);
    await keep();
    expect(await attempt()).toMatchObject({ state: 'abandoned', void: 'none' });
    terminal.releaseLate();
    await time.advance(30_000, station);
    expect(await stored('late rail answer recorded')).toHaveLength(1);
    await keep();
    expect(await attempt()).toMatchObject({ state: 'abandoned', void: 'not done' });
    expect(await payments()).toMatchObject({ bill: null });
    expect(terminal.observed().filter((sent) => sent.kind === 'void')).toHaveLength(1);
  });

  it('a void the terminal finished after the kiosk stopped waiting is heard voided once, late, and the debt is cleared; it is never sent again (G58)', async () => {
    const { station, time, terminal, attempt, keep, stored } = await parkedOrPaying('amount-differs');
    // Staff finish the void at the terminal only after the kiosk gave up on its answer.
    terminal.voidLate();
    await keep();
    expect((await stored('tender attempt void not confirmed')).map((event) => event.payload)).toEqual([expect.objectContaining({ answer: 'unresolved' })]);
    await time.advance(30_000, station);
    await keep();
    expect(await attempt()).toMatchObject({ state: 'declined', declined: 'partial approval', void: 'voided' });
    expect(await stored('tender attempt voided')).toHaveLength(1);
    expect(terminal.observed().filter((sent) => sent.kind === 'void')).toHaveLength(1);
  });
});

describe('bill-and-receipt kiosk after the terminal: a reset mid-charge', () => {
  it("a card charge in flight on u1@1 when the kiosk is reset settles on series 2: recorded lost, parked, then closed when its window ends, and series 2's own charge is billed A2-...-0001", async () => {
    const u1 = DEMO_SHOP['u1'];
    if (u1 === undefined) throw new Error('the demo shop has u1');
    const time = stationTime('2026-11-19T12:05:00.000+08:00');
    const hand = terminalByHand();
    kiosk = await renderKiosk(undefined, { devices: hand.devices, clock: time.clock, after: time.after });
    const first = await lockedOrder(kiosk);
    await first.run('start tender attempt', { draftId: first.draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    for (let turn = 0; turn < 50 && hand.waiting() === 0; turn += 1) await new Promise((done) => setTimeout(done, 5));
    expect(hand.waiting()).toBe(1);
    // The power is cut while the terminal waits for the card; the manager resets u1, which boots on series 2 over the same store.
    await kiosk.unmount();
    const devices = { ...hand.devices, 'card terminal': hand.terminal };
    kiosk = await renderKiosk({ ...u1, series: Series.parse(2) }, { devices, clock: time.clock, after: time.after });
    const again = kiosk.station;
    await again.effectsIdle();
    const attemptOf = async (draftId: string) => [...(await rowsOf(again, tenderAttempts)).values()].find((row) => row.draftId === draftId);
    // M1: the charge is never sent again; the restart records it lost and parks it, on the new stream, so the effects go on to u1@2.
    expect(hand.terminal.observed()).toEqual([]);
    expect(await attemptOf(first.draftId)).toMatchObject({ state: 'parked' });
    const parked = (await again.store.read(stationStream(u1.stationId, Series.parse(2)), 0, 10_000)).filter((event) => event.kind === 'tender attempt parked');
    expect(parked.map((event) => event.payload)).toEqual([expect.objectContaining({ draftId: first.draftId, why: 'station restarted' })]);
    expect(again.effects().find((one) => one.effect === 'card charge')).toMatchObject({ unrecorded: false, waiting: 0 });
    // The park window ends with the terminal silent: the attempt is closed and its order ended, so no payment of u1@1 stays open.
    await time.advance(11 * 60_000, again);
    await again.executor.keepDay();
    await again.effectsIdle();
    expect(await attemptOf(first.draftId)).toMatchObject({ state: 'abandoned' });
    expect((await rowsOf(again, drafts)).get(first.draftId)).toMatchObject({ status: 'ended', ended: 'payment not completed' });
    // A new order on series 2 is charged and billed in the new series, its counter from 1.
    const second = await lockedOrder(kiosk);
    hand.terminal.arm('approve');
    await second.run('start tender attempt', { draftId: second.draftId, rail: 'card', service: { buzzer: 8, clips: [13], dining: 'dine in' } });
    await time.advance(120_000, again);
    expect(await attemptOf(second.draftId)).toMatchObject({ state: 'confirmed' });
    expect((await rowsOf(again, draftPayments)).get(second.draftId)?.bill?.receiptNumber).toBe('A2-20261119-0001');
  });
});
